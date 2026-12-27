// Comptes à nous : seul l'admin marque une fiche ; un sponsor ouvert à 0 DA n'est accepté que pour eux.
import { test } from 'node:test';
import { env, U, TODAY, SETTINGS, nid, seed, ok, ko, creer, modifier, maj } from './helpers.mjs';
import * as F from './fabriques.mjs';

await env();
await seed('settings/general', SETTINGS);

test('marquer un compte à nous : admin seulement, à la création comme ensuite', async () => {
  const id = nid('cli');
  await ko(creer(U.douaa, `clients/${nid('cli')}`, F.client(U.douaa, { compteNous: true })));
  await ok(creer(U.douaa, `clients/${id}`, F.client(U.douaa)));
  await ko(modifier(U.douaa, `clients/${id}`, { compteNous: true, ...maj(U.douaa) }));
  await ok(modifier(U.admin, `clients/${id}`, { compteNous: true, ...maj(U.admin) }));
  await ko(modifier(U.douaa, `clients/${id}`, { compteNous: false, ...maj(U.douaa) }));
});
