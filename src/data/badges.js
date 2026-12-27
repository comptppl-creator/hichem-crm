// =============================================================================
// src/data/badges.js — Badges de gamification gardés PAR COMPTE (badges/{uid}), pour suivre la personne d'un appareil à l'autre.
// Une lecture par jour et par appareil au plus ; une écriture seulement quand un badge manque au compte.
//   synchroniserBadges(uid, locaux) → Promise<{id: jour}>   (union ; le jour déjà enregistré au compte l'emporte)
// =============================================================================
import { db } from './firebase.js';
import * as S from './sdk.js';
import { fusionnerBadges } from '../core/fete.js';

export async function synchroniserBadges(uid, locaux) {
  const ref = S.doc(db, 'badges', uid);
  const snap = await S.getDoc(ref);
  const distants = snap.exists() ? snap.data().badges : {};
  const { badges, aEcrire } = fusionnerBadges(distants, locaux);
  if (aEcrire) await S.setDoc(ref, { badges, majLe: S.serverTimestamp() });
  return badges;
}
