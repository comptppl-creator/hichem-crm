import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tranche, TAILLE_PAGE } from '../../src/core/pagination.js';

const n = (k) => Array.from({ length: k }, (_, i) => i);

test('7 par défaut', () => { assert.equal(TAILLE_PAGE, 7); });
test('100 éléments : 7 visibles, 93 restants, prochain clic +7', () => {
  const r = tranche(n(100));
  assert.equal(r.visibles.length, 7);
  assert.deepEqual([r.reste, r.total, r.suivant], [93, 100, 7]);
});
test('dernière page : le prochain clic n’ajoute que le reste', () => {
  const r = tranche(n(10), 7);
  assert.deepEqual([r.visibles.length, r.reste, r.suivant], [7, 3, 3]);
  const f = tranche(n(10), 14);
  assert.deepEqual([f.visibles.length, f.reste, f.suivant], [10, 0, 0]);
});
test('liste vide ou invalide : aucune erreur', () => {
  assert.deepEqual(tranche([]).visibles, []);
  assert.equal(tranche(null).total, 0);
  assert.equal(tranche(n(3), -5).visibles.length, 0);
  assert.equal(tranche(n(20), NaN).visibles.length, 7);
  assert.equal(tranche(n(20), 7, 0).suivant, 7);
});
