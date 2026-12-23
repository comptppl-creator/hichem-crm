// =============================================================================
// src/data/bilans-jour.js — « Fin de journée » (ARCHITECTURE §34, D41) côté CRM.
//
// bilansJour/{uid}_{AAAA-MM-JJ} (jour d'Alger) : l'employé écrit SEULEMENT le sien, du jour ; jamais de suppression (règles).
// Les entrées sont stockées en un texte (core/bilan-jour.encoderLignes) : `lignes`.
//
// lireBilansProches(uid, today)   → { hier, aujourdhui } (documents ou null) ; ne lève JAMAIS (l'accueil ne casse pas)
// enregistrerBilan({ entrees, today })  → document écrit (employé ; refus clair sinon)
// chargerBilansDuJour(jour)       → bilans du jour (admin / assistant), au plus 100, une seule lecture (égalité sur `jour`)
// =============================================================================
import * as S from './sdk.js';
import { db } from './firebase.js';
import { sessionRequise } from './session.js';
import { traduireErreur } from './outils.js';
import { ErreurMetier } from '../core/erreurs.js';
import { idBilan, jourPrecedent, validerEntrees, encoderLignes } from '../core/bilan-jour.js';

export const COL_BILANS = 'bilansJour';
export const MAX_BILANS = 100;

const lireUn = async (uid, jour) => {
  const s = await S.getDoc(S.doc(db, COL_BILANS, idBilan(uid, jour)));
  return s.exists() ? { id: s.id, ...s.data() } : null;
};

export async function lireBilansProches(uid, today) {
  if (!uid) return { hier: null, aujourdhui: null };
  const [hier, aujourdhui] = await Promise.all([lireUn(uid, jourPrecedent(today)).catch(() => null), lireUn(uid, today).catch(() => null)]);
  return { hier, aujourdhui };
}

export async function enregistrerBilan({ entrees, today }) {
  const s = sessionRequise();
  const v = validerEntrees(entrees);
  if (!v.ok) throw new ErreurMetier('valeur_inconnue', { erreurs: v.erreurs });
  const doc = { uid: s.uid, nom: String(s.nom ?? '').slice(0, 60), jour: today, lignes: encoderLignes(entrees), majLe: S.serverTimestamp() };
  try {
    await S.setDoc(S.doc(db, COL_BILANS, idBilan(s.uid, today)), doc);
  } catch (e) { throw traduireErreur(e); }
  return { id: idBilan(s.uid, today), ...doc };
}

export async function chargerBilansDuJour(jour) {
  try {
    const snap = await S.getDocs(S.query(S.collection(db, COL_BILANS), S.where('jour', '==', jour), S.limit(MAX_BILANS)));
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (e) { throw traduireErreur(e); }
}
