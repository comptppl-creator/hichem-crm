// =============================================================================
// src/data/paie-employe.js — « Mon salaire, ma prime » : projection par employé (paieEmploye/{employeId}).
// L'ADMIN publie (depuis l'écran Paie) ; chaque employé ne lit QUE son propre document (règles Firestore, testées).
// Sans serveur : la prime affichée à l'employé est celle de la DERNIÈRE publication par l'admin (pas de mise à jour automatique).
// =============================================================================
import { db } from './firebase.js';
import * as S from './sdk.js';
import { sessionRequise } from './session.js';
import { ErreurMetier } from '../core/erreurs.js';
import { traduireErreur, versDoc } from './outils.js';
import { lignePaieEmploye } from '../core/paie-pro.js';

/**
 * Publie net + prime du mois pour chaque employé de `fiches` (écran Paie). `primes` : Map employeId → { primeDzd }.
 * Écrase le document de l'employé (un seul par employé : le mois publié y figure). Retourne le nombre publié.
 */
export async function publierPaieEmployes({ mois, fiches, primes, minDzd, maxDzd }) {
  const s = sessionRequise();
  if (!s.estAdmin) throw new ErreurMetier('refuse', { raison: 'admin_requis' });
  try {
    const b = S.writeBatch(db);
    let n = 0;
    for (const f of fiches ?? []) {
      if (!f?.employeId) continue;
      const l = lignePaieEmploye({ employeId: f.employeId, mois, netDzd: f.netDzd, primeDzd: primes?.get(f.employeId)?.primeDzd ?? 0, primeMinDzd: minDzd, primeMaxDzd: maxDzd });
      b.set(S.doc(db, 'paieEmploye', f.employeId), { ...l, publieLe: S.serverTimestamp(), publiePar: s.uid });
      n += 1;
    }
    if (n) await b.commit();
    return n;
  } catch (e) { throw traduireErreur(e); }
}

/** Mon document (un seul `get`) : null si rien n'est publié ou si le compte n'est rattaché à aucun membre. */
export async function lireMaPaie() {
  const s = sessionRequise();
  if (!s.membre) return null;
  try {
    const snap = await S.getDoc(S.doc(db, 'paieEmploye', s.membre));
    return snap.exists() ? versDoc(snap) : null;
  } catch (e) { throw traduireErreur(e); }
}
