// Contrôle 100 % (lot 7) côté CRM : lecture des demandesVerification qui ont un `controleur`, écriture des actions.
import * as S from './sdk.js';
import { db } from './firebase.js';
import { sessionRequise } from './session.js';
import { versDoc, versFirestore, traduireErreur } from './outils.js';
import { preparerAction } from '../core/controle-sponsor.js';
import { COL_VERIF, MAX_DEMANDES } from './verifications.js';

/** Admin : les plus récentes ; équipe : celles qu'elle contrôle et celles qu'elle a demandées. */
export async function chargerControles() {
  const s = sessionRequise();
  const lire = async (...contraintes) => (await S.getDocs(S.query(S.collection(db, COL_VERIF), ...contraintes, S.limit(MAX_DEMANDES)))).docs.map(versDoc);
  try {
    const listes = s.estAdmin
      ? [await lire(S.orderBy('demandeLe', 'desc'))]
      : await Promise.all([lire(S.where('controleur', '==', s.uid)), lire(S.where('demandePar', '==', s.uid))]);
    const parId = new Map(listes.flat().filter((d) => d.controleur).map((d) => [d.id, d]));
    return [...parId.values()].sort((a, b) => (b.demandeLe ?? 0) - (a.demandeLe ?? 0));
  } catch (e) { throw traduireErreur(e); }
}

export async function agirControle(d, action, { criteres, note } = {}) {
  const s = sessionRequise();
  const patch = preparerAction(d, { action, uid: s.uid, role: s.role, now: Date.now(), criteres, note });
  try { await S.updateDoc(S.doc(db, COL_VERIF, d.id), versFirestore(patch)); } catch (e) { throw traduireErreur(e); }
}

export async function confierAssistante(d) {
  try { await S.updateDoc(S.doc(db, COL_VERIF, d.id), { controleur: 'assistant' }); } catch (e) { throw traduireErreur(e); }
}
