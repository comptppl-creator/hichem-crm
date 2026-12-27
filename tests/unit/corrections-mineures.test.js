import test from 'node:test';
import assert from 'node:assert/strict';
import { statsClient, initiales } from '../../src/core/etat-fin.js';
import { budgetCourant } from '../../src/core/sponsors-ouverts.js';
import { joursArabes } from '../../src/i18n/index.js';

test('statsClient : contre-passation déduite, prolongation pas comptée comme un sponsor créé', () => {
  const st = statsClient({ operations: { n: 3 }, realises: { prixDzd: 50000 }, prolongations: { n: 1 }, inverses: [{ prixDzd: -20000 }] });
  assert.equal(st.totalDzd, 30000);
  assert.equal(st.nbSponsors, 2);
});

test('initiales : un tiret n’est pas un mot', () => assert.equal(initiales('Pack — 7 jours'), 'P7'));

test('budgetCourant : après l’arrêt, un palier jamais appliqué n’est pas annoncé', () => {
  const sp = { fin: '2026-12-26', paliers: [{ du: '2026-12-01', budgetUsdCents: 500, tauxVente: 300 }, { du: '2026-12-27', budgetUsdCents: 900, tauxVente: 300 }] };
  assert.equal(budgetCourant(sp, '2026-12-26').budgetUsdCents, 500);
  assert.equal(budgetCourant({ ...sp, fin: null }, '2026-12-26').budgetUsdCents, 900);
});

test('arabe : accord du mot « jour » après un nombre', () => {
  assert.equal(joursArabes('باقي 3 أيام'), 'باقي 3 أيام');
  assert.equal(joursArabes('باقي 14 أيام'), 'باقي 14 يوما');
  assert.equal(joursArabes('100 أيام'), '100 يوم');
  assert.equal(joursArabes('103 أيام'), '103 أيام');
});
