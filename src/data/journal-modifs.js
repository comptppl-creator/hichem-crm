// Lot 5 — journal des modifications : branchement Firestore (les calculs sont dans core/journal-modifs.js).
// Règle : l'écriture métier passe D'ABORD ; le journal est écrit ensuite, à part, et un échec est ignoré.
import { db } from './firebase.js';
import * as S from './sdk.js';
import { sessionRequise } from './session.js';
import { versDoc, versFirestore } from './outils.js';
import { nouvelId } from '../core/ids.js';
import { consigner, observer, appliquerPatch, natureDe } from '../core/journal-modifs.js';
import { lecteurFirestore } from './pagination-curseur.js';

const ecrire = (entree) => S.setDoc(S.doc(db, 'journal', nouvelId('jrn')), { ...versFirestore(entree), recuLe: S.serverTimestamp() });

/** Consigne des écritures [{col, id, avant, apres}]. Ne lève jamais. */
export async function consignerEcritures(ecritures) {
  try {
    const { uid } = sessionRequise();
    await consigner(ecritures, { uid, ts: Date.now() }, ecrire);
  } catch { /* le journal ne bloque jamais */ }
}

/**
 * `S.runTransaction` suivie du journal : `await transactionSuivie(corps, options)`. Le corps reçoit la même transaction
 * (observée) ; les notes repartent de zéro à chaque rejeu ; rien n'est consigné si la transaction échoue.
 */
export async function transactionSuivie(corps, options) {
  const notes = new Map();
  const resultat = await S.runTransaction(db, (tx) => { notes.clear(); return corps(observer(tx, notes)); }, options);
  await consignerEcritures(notes.values());
  return resultat;
}

/**
 * Écriture directe (hors transaction) suivie du journal : `patch` = champs écrits (null = suppression), `ecriture()` =
 * l'écriture métier. La valeur « avant » est lue en plus seulement si le patch touche un montant ou un statut.
 */
export async function ecritureSuivie(col, id, patch, ecriture, { creation = false } = {}) {
  let avant = null;
  let suivi = false;
  try {
    suivi = patch === null || Object.entries(patch).some(([k, v]) => natureDe(k) || (v !== null && typeof v === 'object'));
    if (suivi && !creation) {
      let minuterie;
      const snap = await Promise.race([S.getDoc(S.doc(db, col, id)), new Promise((r) => { minuterie = setTimeout(r, 2000); })]);
      clearTimeout(minuterie);
      avant = snap?.exists() ? versDoc(snap) : undefined;
    }
  } catch { avant = undefined; }
  const resultat = await ecriture();
  if (suivi) {
    const inconnu = avant === undefined;
    const apres = patch === null ? null : appliquerPatch(avant ?? {}, patch);
    await consignerEcritures([{ col, id, avant: avant ?? null, apres, inconnu }]);
  }
  return resultat;
}

/** Lecture (admin) des entrées entre deux instants, les plus récentes d'abord, par lots : `lire(n)` → {docs, fin}. */
export function lecteurJournal({ du = null, au = null } = {}) {
  const where = [];
  if (du !== null) where.push(['ts', '>=', du]);
  if (au !== null) where.push(['ts', '<=', au]);
  return lecteurFirestore('journal', { where, orderBy: [['ts', 'desc']] });
}
