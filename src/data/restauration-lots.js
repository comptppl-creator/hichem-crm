// Écrit les données des lots 9, 10 et du planning d'une sauvegarde (admin). Un document déjà présent n'est jamais écrasé.
import * as S from './sdk.js';
import { db } from './firebase.js';
import { sessionRequise } from './session.js';
import { traduireErreur } from './outils.js';
import { ErreurMetier } from '../core/erreurs.js';
import { ecrituresRestauration } from '../core/restauration-lots.js';

export async function restaurerLots(sauvegarde) {
  const s = sessionRequise();
  if (!s.estAdmin) throw new ErreurMetier('refuse');
  const bilan = { ecrits: 0, presents: 0, refuses: [] };
  for (const { col, id, data, heure, auteur } of ecrituresRestauration(sauvegarde)) {
    const ref = S.doc(db, col, id);
    try {
      if ((await S.getDoc(ref)).exists()) { bilan.presents += 1; continue; }
      await S.setDoc(ref, { ...data, ...(heure ? { majLe: S.serverTimestamp() } : {}), ...(auteur ? { majPar: s.uid } : {}) });
      bilan.ecrits += 1;
    } catch (e) {
      const erreur = traduireErreur(e);
      if (erreur.code !== 'refuse') throw erreur;
      bilan.refuses.push(`${col}/${id}`);
    }
  }
  return bilan;
}
