// Export JSON complet (§8.9), admin. Lot 3 : TOUTES les collections, lues sur le SERVEUR
// (jamais le cache du téléphone, qui peut être incomplet). Restauration : tools/restaurer-sauvegarde.mjs.
import { db } from './firebase.js';
import * as S from './sdk.js';
import { sessionRequise } from './session.js';
import { traduireErreur } from './outils.js';
import { ErreurMetier } from '../core/erreurs.js';
import { COLLECTIONS_SAUVEGARDE, construireSauvegarde } from '../core/sauvegarde.js';

const enLu = (d) => ({ id: d.id, data: d.data() });
const lister = async (n) => (await S.getDocsFromServer(S.collection(db, n))).docs.map(enLu);
const unParUn = async (n, ids) => (await Promise.all(ids.map((id) => S.getDocFromServer(S.doc(db, n, id))))).filter((d) => d.exists()).map(enLu);

export async function exporterTout() {
  const s = sessionRequise();
  if (!s.estAdmin) throw new ErreurMetier('refuse');
  // Les règles ne laissent l'admin lister ni compteursAssistant ni trackingPublic : lecture par identifiant.
  // trackingPublic : les codes viennent de trackingLiens (les anciens codes révoqués, morts, ne sont pas repris).
  const lus = {};
  try {
    await Promise.all(COLLECTIONS_SAUVEGARDE.filter((n) => !['compteursAssistant', 'trackingPublic'].includes(n))
      .map(async (n) => { lus[n] = await lister(n); }));
    lus.compteursAssistant = await unParUn('compteursAssistant', ['propositions']);
    const codes = lus.trackingLiens.map((d) => d.data.code).filter((c) => typeof c === 'string' && c);
    lus.trackingPublic = await unParUn('trackingPublic', [...new Set(codes)]);
  } catch (e) { throw traduireErreur(e); }
  // `nonLues` : l'écran de sauvegarde l'affiche ; ici tout est lu sur le serveur (une collection refusée arrête l'export), donc toujours vide.
  return { ...construireSauvegarde(Object.fromEntries(COLLECTIONS_SAUVEGARDE.map((n) => [n, lus[n]])), Date.now()), nonLues: [] };
}
