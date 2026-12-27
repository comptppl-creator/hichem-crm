// « Nos comptes à sponsoriser » : un employé peut lancer (dépense pub en dollars) ; seul l'admin annule, par écriture inverse, sans effacer.
import { test } from 'node:test';
import { env, U, TODAY, SETTINGS, nid, seed, ok, ko, creer, supprimer, meta } from './helpers.mjs';
import * as F from './fabriques.mjs';

await env();
await seed('settings/general', SETTINGS);

const lancement = (u) => F.depense(u, { categorie: 'pub_interne', libelle: 'Pub pour nous — Page', caisse: 'usdt', montantDzd: 2400, montantUsdCents: 1000, note: 'compte:nc_1' });
const inverse = (u, id, d, over = {}) => ({ ...d, ...meta(u), inverseDe: id, note: 'erreur de saisie', montantDzd: -d.montantDzd, montantUsdCents: -d.montantUsdCents, ...over });

test('lancement : un employé peut ; il n\'annule pas, l\'admin annule une fois sans effacer', async () => {
  const id = nid('dep');
  const d = lancement(U.douaa);
  await ok(creer(U.douaa, `depenses/${id}`, d));
  await ko(creer(U.douaa, `depenses/inv_${id}`, inverse(U.douaa, id, d)));
  await ko(creer(U.admin, `depenses/inv_${id}`, inverse(U.admin, id, d, { montantDzd: -1 })));
  await ko(creer(U.admin, `depenses/inv_${id}`, inverse(U.admin, id, d, { note: '' })));
  await ok(creer(U.admin, `depenses/inv_${id}`, inverse(U.admin, id, d)));
  await ko(supprimer(U.admin, `depenses/${id}`));
  await ko(supprimer(U.admin, `depenses/inv_${id}`));
});

test('l\'annulation sans clôture reste réservée à « nos comptes » : une autre dépense du mois ouvert ne s\'inverse pas', async () => {
  const id = nid('dep');
  const d = F.depense(U.admin, { categorie: 'loyer' });
  await ok(creer(U.admin, `depenses/${id}`, d));
  await ko(creer(U.admin, `depenses/inv_${id}`, inverse(U.admin, id, d)));
  await ok(supprimer(U.admin, `depenses/${id}`));
});
