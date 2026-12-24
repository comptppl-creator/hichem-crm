// =============================================================================
// src/data/activite.js — Compteurs d'activité légers (ARCHITECTURE §52). Jamais bloquant : une panne est ignorée en silence.
//
// demarrerSuivi({ document })  → arrêter()   (rôle « equipe » seulement ; écoute les clics et les touches, sans rien lire d'eux)
// noterSaisie(action)          → une saisie de plus (appelé par le journal des actions ; les générations automatiques ne comptent pas)
// chargerActiviteDuJour(jour)  → documents du jour (admin)
// =============================================================================
import * as S from './sdk.js';
import { db } from './firebase.js';
import { sessionCourante } from './session.js';
import { traduireErreur } from './outils.js';
import { jourDe } from '../core/dates.js';
import { etatInitial, interaction, saisie, aEcrire, prelever, idActivite } from '../core/activite.js';

export const COL_ACTIVITE = 'activiteJour';
const AUTOMATIQUES = new Set(['sponsor_ouvert.lignes', 'sponsor_ouvert.cloturer']);

let etat = etatInitial();
let jourEtat = null;
let file = Promise.resolve();

export function noterSaisie(action) {
  if (!AUTOMATIQUES.has(action)) etat = saisie(etat);
}

async function ecrire(uid, jour, delta) {
  const ref = S.doc(db, COL_ACTIVITE, idActivite(uid, jour));
  await S.runTransaction(db, async (tx) => {
    const s = await tx.get(ref);
    const maintenant = S.serverTimestamp();
    if (!s.exists()) {
      tx.set(ref, { uid, jour, premiereLe: maintenant, derniereLe: maintenant, actifMin: 0, saisies: delta.saisies });
    } else {
      const d = s.data();
      tx.update(ref, { derniereLe: maintenant, actifMin: Math.min(1440, d.actifMin + delta.actifMin), saisies: d.saisies + delta.saisies });
    }
  });
}

function vider(now) {
  const s = sessionCourante();
  if (s?.role !== 'equipe') return;
  const jour = jourDe(now);
  const p = prelever(etat, now);
  etat = p.etat;
  file = file.then(() => ecrire(s.uid, jour, p.delta)).catch(() => { /* compteur perdu, jamais bloquant */ });
}

export function demarrerSuivi({ document }) {
  const geste = () => {
    const now = Date.now();
    if (jourDe(now) !== jourEtat) { jourEtat = jourDe(now); etat = { ...etatInitial(), saisies: etat.saisies }; }
    etat = interaction(etat, now);
    if (aEcrire(etat, now)) vider(now);
  };
  const cache = () => { if (document.visibilityState === 'hidden' && etat.ecritLe !== null) vider(Date.now()); };
  document.addEventListener('pointerdown', geste, true);
  document.addEventListener('keydown', geste, true);
  document.addEventListener('visibilitychange', cache);
  geste();                                            // ouvrir l'application est une activité
  return () => {
    document.removeEventListener('pointerdown', geste, true);
    document.removeEventListener('keydown', geste, true);
    document.removeEventListener('visibilitychange', cache);
    etat = etatInitial();
    jourEtat = null;
  };
}

export async function chargerActiviteDuJour(jour) {
  try {
    const snap = await S.getDocs(S.query(S.collection(db, COL_ACTIVITE), S.where('jour', '==', jour), S.limit(100)));
    const ms = (v) => (v && typeof v.toMillis === 'function' ? v.toMillis() : null);
    return snap.docs.map((d) => ({ ...d.data(), premiereLe: ms(d.data().premiereLe), derniereLe: ms(d.data().derniereLe) }));
  } catch (e) { throw traduireErreur(e); }
}
