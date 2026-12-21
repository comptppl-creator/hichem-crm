// =============================================================================
// src/data/campagnes-pub.js — Lecture de `campagnesPub` (lot 23, « Confirmer le lien de la campagne »).
// AUCUNE écriture ici : la liste des campagnes de chaque compte pub est écrite par l'agent externe (compte « assistant »,
// API REST). Le navigateur ne contacte jamais Meta ni TikTok.
// chargerComptesCampagnes() → comptes prêts pour l'écran (core/campagnes.comptesDepuisDocs) ; { comptes, erreur } :
//   refus des règles (pas encore publiées) ou réseau → liste vide + erreur, jamais bloquant.
// =============================================================================
import * as S from './sdk.js';
import { db } from './firebase.js';
import { versDoc } from './outils.js';
import { comptesDepuisDocs } from '../core/campagnes.js';

export const COL_CAMPAGNES_PUB = 'campagnesPub';
/** Le nombre de comptes pub reste petit (quelques dizaines) : une seule lecture, bornée. */
export const MAX_COMPTES_LUS = 100;

export async function chargerComptesCampagnes() {
  try {
    const snap = await S.getDocs(S.query(S.collection(db, COL_CAMPAGNES_PUB), S.limit(MAX_COMPTES_LUS)));
    // versDoc : id + Timestamp `maj` converti en millisecondes
    return { comptes: comptesDepuisDocs(snap.docs.map(versDoc)), erreur: null };
  } catch (e) {
    return { comptes: [], erreur: e };
  }
}
