// =============================================================================
// src/data/objectifs.js — « Objectifs de la semaine » (ARCHITECTURE §47, D54) côté CRM.
//
// objectifsSemaine/{AAAA-Sww} (global, admin seul en lecture) et objectifsSemaine/{AAAA-Sww}_{uid} (par employé) :
// écriture admin seule, jamais de suppression (règles). Tout est lu À L'OUVERTURE de l'accueil ; aucune tâche de fond.
//
// lireObjectifsDe(semaine, uid|null)  → document ou null ; ne lève JAMAIS (l'accueil ne casse pas)
// chargerObjectifsSemaine(semaine)    → tous les documents de la semaine (admin), au plus 60 ; ne lève jamais
// enregistrerObjectifs({semaine, uid, valeurs}) → document écrit (admin ; refus clair sinon)
// REPRISE (passage lundi→dimanche ISO à dimanche→samedi) : lireObjectifsAvecReprise / chargerObjectifsAvecReprise, quand il
//   n'existe aucun document pour la nouvelle semaine, affichent celui de l'ancienne semaine ISO qui couvre `jour` — en lecture
//   seule : rien n'est réécrit ni supprimé (un réglage enregistré ensuite crée le document de la nouvelle semaine).
// chargerRealise({du, au})            → données déjà bornées à la semaine (opérations, sponsors ouverts, encaissements)
// =============================================================================
import * as S from './sdk.js';
import { db } from './firebase.js';
import { repos } from './repo.js';
import { sessionRequise } from './session.js';
import { traduireErreur } from './outils.js';
import { ErreurMetier } from '../core/erreurs.js';
import { construireObjectifs, idDocument, idIsoHerite } from '../core/objectifs-semaine.js';
import { ajouterJours, msDe } from '../core/dates.js';

export const COL_OBJECTIFS = 'objectifsSemaine';
export const MAX_OBJECTIFS = 60;

export async function lireObjectifsDe(semaine, uid = null) {
  try {
    const s = await S.getDoc(S.doc(db, COL_OBJECTIFS, idDocument(semaine, uid)));
    return s.exists() ? { id: s.id, ...s.data() } : null;
  } catch { return null; }
}

export async function chargerObjectifsSemaine(semaine) {
  try {
    const snap = await S.getDocs(S.query(S.collection(db, COL_OBJECTIFS), S.where('semaine', '==', semaine), S.limit(MAX_OBJECTIFS)));
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch { return []; }
}

/** Id d'un document de l'ANCIENNE semaine ISO (pas validé comme id de la nouvelle définition : lecture seule). */
const idHerite = (ancienneSemaine, uid) => (uid ? `${ancienneSemaine}_${uid}` : ancienneSemaine);

/** Document de la semaine, sinon celui de l'ancienne semaine ISO du `jour` (marqué `reprisDe`) ; ne lève jamais. */
export async function lireObjectifsAvecReprise(semaine, uid, jour) {
  const doc = await lireObjectifsDe(semaine, uid);
  if (doc) return doc;
  try {
    const ancienne = idIsoHerite(jour);
    if (ancienne === semaine) return null;
    const s = await S.getDoc(S.doc(db, COL_OBJECTIFS, idHerite(ancienne, uid)));
    return s.exists() ? { id: s.id, ...s.data(), reprisDe: ancienne } : null;
  } catch { return null; }
}

/** Documents de la semaine (admin) ; pour chaque personne (ou le global) sans document, celui de l'ancienne semaine ISO du `jour`. */
export async function chargerObjectifsAvecReprise(semaine, jour) {
  const docs = await chargerObjectifsSemaine(semaine);
  let ancienne = null;
  try { ancienne = idIsoHerite(jour); } catch { return docs; }
  if (ancienne === semaine) return docs;
  const cle = (d) => d.uid || '__global';
  const presents = new Set(docs.map(cle));
  const vieux = await chargerObjectifsSemaine(ancienne);
  return [...docs, ...vieux.filter((d) => !presents.has(cle(d))).map((d) => ({ ...d, reprisDe: ancienne }))];
}

export async function enregistrerObjectifs({ semaine, uid = null, valeurs }) {
  const s = sessionRequise();
  const doc = construireObjectifs({ semaine, uid, valeurs, auteur: s.uid });
  if (s.estAdmin === false) throw new ErreurMetier('refuse');
  const id = idDocument(semaine, uid);
  try {
    await S.setDoc(S.doc(db, COL_OBJECTIFS, id), { ...doc, majLe: S.serverTimestamp() });
  } catch (e) { throw traduireErreur(e); }
  return { id, ...doc };
}

/**
 * Lectures bornées à la semaine (du dimanche au samedi) : opérations et sponsors ouverts par `createdAt` (un seul champ,
 * aucun index composé), encaissements par `date`. Une lecture refusée ou en panne donne une liste vide (jamais bloquant).
 */
export async function chargerRealise({ du, au }) {
  const debut = msDe(du);
  const fin = msDe(ajouterJours(au, 1));
  const lire = (p) => p.catch(() => []);
  const [operations, sponsorsOuverts, encaissements] = await Promise.all([
    lire(repos.operations.list({ where: [['createdAt', '>=', debut], ['createdAt', '<', fin]] })),
    lire(repos.sponsorsOuverts.list({ where: [['createdAt', '>=', debut], ['createdAt', '<', fin]] })),
    lire(repos.encaissements.list({ where: [['date', '>=', du], ['date', '<=', au]] })),
  ]);
  return { operations, sponsorsOuverts, encaissements };
}
