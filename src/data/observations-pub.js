// =============================================================================
// src/data/observations-pub.js — Lectures de `observationsPub` (lot 18, mode observation). AUCUNE écriture ici :
// les observations sont créées par l'agent externe (compte « assistant ») via l'API REST Firestore.
//
// paginateurObservations(sponsorId) : historique d'un sponsor, plus récent d'abord, 7 par 7 (8 documents lus à
//   l'ouverture, la suite seulement au clic). Index (sponsorId ↑, collecteLe ↓) ; sans lui, repli : lecture simple
//   (sponsorId ==) triée ici.
// observationsRecentes(now) : observations des dernières 26 h (≤ 300, filtre d'intervalle sur un seul champ, sans index
//   composé) pour les alertes automatiques. Refus des règles (pas encore publiées) ou erreur : liste vide, jamais bloquant.
// =============================================================================
import * as S from './sdk.js';
import { db } from './firebase.js';
import { versDoc } from './outils.js';
import { fluxFirestore } from './pagination-curseur.js';
import { creerPaginateur } from '../core/pagination-curseur.js';
import { trierObservations } from '../core/observations-pub.js';

export const COL_OBS = 'observationsPub';
export const FENETRE_RECENTES_MS = 26 * 3_600_000;
export const MAX_RECENTES_OBS = 300;

export function paginateurObservations(sponsorId) {
  return creerPaginateur({ flux: fluxFirestore(COL_OBS, {
    where: [['sponsorId', '==', sponsorId]],
    orderBy: [['collecteLe', 'desc']],
    repli: { trier: trierObservations },
  }) });
}

export async function observationsRecentes(now = Date.now()) {
  try {
    const snap = await S.getDocs(S.query(S.collection(db, COL_OBS), S.where('collecteLe', '>=', now - FENETRE_RECENTES_MS), S.limit(MAX_RECENTES_OBS)));
    return snap.docs.map(versDoc);
  } catch {
    return [];
  }
}

/**
 * Dernières observations d'un sponsor (≤ 8, plus récentes d'abord) pour « Envoyer les résultats » (lot 31).
 * Lecture seule ; index (sponsorId, collecteLe ↓) sinon repli : lecture simple triée ici. Erreur ou refus : liste vide.
 */
export async function observationsDuSponsor(sponsorId) {
  try {
    const p = paginateurObservations(sponsorId);
    await p.suivante();
    return p.erreur ? [] : trierObservations(p.items);
  } catch {
    return [];
  }
}
