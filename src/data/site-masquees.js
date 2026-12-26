// =============================================================================
// src/data/site-masquees.js — Annulations du site dont UN compte a supprimé l'alerte (siteMasquees/{uid}).
// Masquage d'affichage seulement, propre au compte et suivi en direct sur tous ses appareils : aucune commande, aucun
// encaissement n'est touché, et rien n'est écrit dans la base du site.
//   ecouter(uid, cb)          cb(Set des commandes masquées) tout de suite et à chaque changement ; renvoie « arrêter ».
//   masquer(uid, id, deja)    ajoute la commande à la liste du compte.
// =============================================================================
import { db } from './firebase.js';
import * as S from './sdk.js';

export const MAX_MASQUEES = 500;                  // même borne que firestore.rules
const ref = (uid) => S.doc(db, 'siteMasquees', uid);

export function ecouter(uid, cb) {
  return S.onSnapshot(ref(uid),
    (snap) => cb(new Set(Object.keys((snap.exists() ? snap.data().commandes : null) ?? {}))),
    () => cb(new Set()));                          // liste illisible : on montre tout plutôt que de cacher
}

export async function masquer(uid, id) {
  const snap = await S.getDoc(ref(uid));
  const anciennes = (snap.exists() ? snap.data().commandes : null) ?? {};
  // Les plus anciennes sortent quand la liste est pleine (leur annulation est alors passée depuis longtemps).
  const gardees = Object.entries(anciennes).sort((a, b) => b[1] - a[1]).slice(0, MAX_MASQUEES - 1);
  await S.setDoc(ref(uid), { commandes: { ...Object.fromEntries(gardees), [id]: Date.now() }, majLe: S.serverTimestamp() });
}
