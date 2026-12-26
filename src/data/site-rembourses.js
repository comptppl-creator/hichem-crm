// =============================================================================
// src/data/site-rembourses.js — Alertes d'argent du site fermées par « Remboursé » : siteRembourses/{commande} (§39).
// Partagé par TOUS les comptes. Les écritures passent par metier.js (même transaction que « Rendre l'avance »).
// =============================================================================
import * as S from './sdk.js';
import { db } from './firebase.js';

/** Suit les fermetures ; `cb(Map commande → fiche)`. Lecture refusée (règles non publiées) → vide : les alertes restent. */
export function ecouter(cb) {
  return S.onSnapshot(S.collection(db, 'siteRembourses'),
    (snap) => cb(new Map(snap.docs.map((d) => [d.id, d.data()]))), () => cb(new Map()));
}

export async function lire(commande) {
  const snap = await S.getDoc(S.doc(db, 'siteRembourses', commande));
  return snap.exists() ? snap.data() : null;
}

/** Remboursements déjà rattachés à une fermeture (un même remboursement ne sert qu'à une commande). */
export async function remboursementsPris() {
  const snap = await S.getDocs(S.collection(db, 'siteRembourses'));
  return new Set(snap.docs.map((d) => d.data().remboursementId).filter(Boolean));
}
