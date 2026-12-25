// Les ids `inv_…` (écritures inverses) et `ann_…` (annulations) ne peuvent pas être réservés d'avance par l'équipe.
import { test } from 'node:test';
import { env, U, nid, creer, ok, ko } from './helpers.mjs';
import { encaissement, vente, depense } from './fabriques.mjs';

await env();

test('équipe : aucune écriture ordinaire sous un id réservé', async () => {
  for (const [col, fab] of [['encaissements', encaissement], ['ventes', vente], ['depenses', depense]]) {
    await ok(creer(U.douaa, `${col}/${nid('x')}`, fab(U.douaa)));
    await ko(creer(U.douaa, `${col}/inv_${nid('x')}`, fab(U.douaa)));
  }
});
