// =============================================================================
// src/data/comptages-caisse.js — « Clôture de caisse » (ARCHITECTURE §48, D55) côté CRM.
//
// comptagesCaisse/{AAAA-MM-JJ}_{16h|fin} : création par l'équipe et l'admin, UNE correction de l'auteur dans les 10 minutes,
// jamais de suppression (règles). Aucune écriture d'argent, aucun solde, aucun `caisses.depuis` n'est touché ici.
//
// lireComptagesDuJour(jour)                  → [doc | {id, date, creneau, autre:true}] (les créneaux déjà pris) ; ne lève JAMAIS
//   `autre: true` = comptage d'un collègue : l'employé n'a pas le droit de lire ses chiffres (théorique caché).
// theoriqueLiquide({reglages, jour, instant}) → solde calculé de la caisse LIQUIDE (lecture du livre de caisse, une fois)
// enregistrerComptage({jour, creneau, montant, note, reglages, now}) → document écrit (théorique calculé AU MOMENT de l'enregistrement)
// corrigerComptage({comptage, montant, note, now}) → champs corrigés (une fois, 10 minutes, auteur)
// chargerComptages({du, au})                 → historique (admin), au plus 400, récents d'abord ; ne lève jamais
// =============================================================================
// >>> LOT 5 : journal des modifications
import { ecritureSuivie } from './journal-modifs.js';
// <<< LOT 5
import * as S from './sdk.js';
import { db } from './firebase.js';
import { sessionRequise } from './session.js';
import { traduireErreur } from './outils.js';
import { chargerCaisses } from './chargements.js';
import { ErreurMetier } from '../core/erreurs.js';
import { lignesCaisse, ouvertureDepuisReglages } from '../core/ledger.js';
import { estJour } from '../core/dates.js';
import {
  CRENEAUX, idComptage, heureFermeture, etatCreneaux, theorique, validerSaisie, construireComptage, corrigerComptage as corrigerCore,
} from '../core/cloture-caisse.js';

export const COL_COMPTAGES = 'comptagesCaisse';
export const MAX_COMPTAGES = 400;

const enMs = (v) => (v && typeof v.toMillis === 'function' ? v.toMillis() : (typeof v === 'number' ? v : null));
const normaliser = (id, d) => ({ id, ...d, creeLe: enMs(d.creeLe), corrigeLe: enMs(d.corrigeLe) });

export async function lireComptagesDuJour(jour) {
  const lire = async (creneau) => {
    const id = idComptage(jour, creneau);
    try {
      const s = await S.getDoc(S.doc(db, COL_COMPTAGES, id));
      return s.exists() ? normaliser(s.id, s.data()) : null;
    } catch (e) {
      // Comptage d'un collègue : l'employé ne peut pas le lire (théorique caché) ; on sait seulement qu'il existe.
      return e?.code === 'permission-denied' ? { id, date: jour, creneau, autre: true } : null;
    }
  };
  return (await Promise.all(CRENEAUX.map(lire))).filter(Boolean);
}

export async function theoriqueLiquide({ reglages, jour, instant }) {
  const depuis = reglages?.caisses?.depuis ?? null;
  if (!estJour(depuis) || jour < depuis) throw new ErreurMetier('refuse', { raison: 'avant_depuis' });
  // D61 : si une source d'argent (encaissements, dépenses, remboursements…) ne se lit pas, PAS de théorique : un écart faux est pire qu'aucun
  const caisses = await chargerCaisses(reglages).catch((e) => { throw new ErreurMetier('refuse', { raison: 'lecture_caisses', cause: String(e?.code ?? e?.message ?? '').slice(0, 60) }); });
  const lignes = lignesCaisse(caisses, { depuis });
  return theorique({ lignes, ouvertureLiquide: ouvertureDepuisReglages(reglages.caisses).liquide, jour, instant });
}

export async function enregistrerComptage({ jour, creneau, montant, note = '', reglages, now }) {
  const s = sessionRequise();
  const v = validerSaisie({ montant, note });
  if (!v.ok) throw new ErreurMetier(v.erreurs[0].code, { champ: v.erreurs[0].champ });
  const etat = etatCreneaux({ now, heureFermeture: heureFermeture(reglages), comptages: [] }).find((c) => c.creneau === creneau);
  if (!etat || etat.jour !== jour || !etat.ouvert) throw new ErreurMetier('refuse', { raison: 'creneau_pas_ouvert' });
  const depuis = reglages?.caisses?.depuis ?? null;
  if (!estJour(depuis) || jour < depuis) throw new ErreurMetier('refuse', { raison: 'avant_depuis' });
  const theoriqueDzd = await theoriqueLiquide({ reglages, jour, instant: now });
  const { id, doc } = construireComptage({ jour, creneau, uid: s.uid, nom: s.nom, montant: v.valeurs.montantDzd, note: v.valeurs.note, theoriqueDzd });
  try {
    await ecritureSuivie(COL_COMPTAGES, id, doc, () => S.setDoc(S.doc(db, COL_COMPTAGES, id), { ...doc, creeLe: S.serverTimestamp() }), { creation: true });   // LOT 5
  } catch (e) { throw traduireErreur(e); }
  return { id, ...doc, creeLe: now };
}

export async function corrigerComptage({ comptage, montant, note = '', now }) {
  const s = sessionRequise();
  const patch = corrigerCore(comptage, { montant, note, uid: s.uid, now });
  try {
    await ecritureSuivie(COL_COMPTAGES, comptage.id, patch, () => S.updateDoc(S.doc(db, COL_COMPTAGES, comptage.id), { ...patch, corrigeLe: S.serverTimestamp() }));   // LOT 5
  } catch (e) { throw traduireErreur(e); }
  return patch;
}

export async function chargerComptages({ du, au }) {
  try {
    const snap = await S.getDocs(S.query(S.collection(db, COL_COMPTAGES), S.where('date', '>=', du), S.where('date', '<=', au),
      S.orderBy('date', 'desc'), S.limit(MAX_COMPTAGES)));
    return snap.docs.map((d) => normaliser(d.id, d.data()));
  } catch { return []; }
}
