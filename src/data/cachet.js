// =============================================================================
// src/data/cachet.js — Cachet de l'entreprise (cachets/entreprise) : lu et écrit par l'ADMIN seul (règles Firestore).
// Un seul document ; retirer = supprimer ce document. Une panne de lecture n'empêche jamais d'imprimer (null).
// =============================================================================
import { db } from './firebase.js';
import * as S from './sdk.js';
import { sessionRequise } from './session.js';
import { ErreurMetier } from '../core/erreurs.js';
import { traduireErreur } from './outils.js';
import { cachetValide, cachetImprimable } from '../core/cachet.js';

function admin() {
  const s = sessionRequise();
  if (!s.estAdmin) throw new ErreurMetier('refuse', { raison: 'admin_requis' });
  return s;
}

/** Cachet à imprimer (data URL) ou null : absent, illisible ou compte non admin. Ne lève jamais. */
export async function lireCachet() {
  try {
    if (!sessionRequise().estAdmin) return null;
    const snap = await S.getDoc(S.doc(db, 'cachets', 'entreprise'));
    return snap.exists() ? cachetImprimable(snap.data().image) : null;
  } catch { return null; }
}

export async function enregistrerCachet(dataUrl) {
  const s = admin();
  if (!cachetValide(dataUrl)) throw new ErreurMetier('valeur_inconnue', { champ: 'cachet' });
  try { await S.setDoc(S.doc(db, 'cachets', 'entreprise'), { image: dataUrl, majLe: S.serverTimestamp(), majPar: s.uid }); } catch (e) { throw traduireErreur(e); }
}

export async function retirerCachet() {
  admin();
  try { await S.deleteDoc(S.doc(db, 'cachets', 'entreprise')); } catch (e) { throw traduireErreur(e); }
}
