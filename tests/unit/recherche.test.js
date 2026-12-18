import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filtrerParNom } from '../../src/core/recherche.js';

const clients = [
  { id: 'a', nom: 'Amine Boutique', tel: '0555 12 34 56', instagram: '@amine.shop' },
  { id: 'b', nom: 'Éléonore Beauté' },
  { id: 'c', nom: 'Karim Auto', nomRecherche: 'karim auto' },
  { id: 'd', nom: null },
];

test('requête vide : tout est renvoyé, ordre conservé', () => {
  assert.deepEqual(filtrerParNom(clients, '').map((c) => c.id), ['a', 'b', 'c', 'd']);
  assert.deepEqual(filtrerParNom(clients, '   ').map((c) => c.id), ['a', 'b', 'c', 'd']);
});
test('insensible à la casse et aux accents', () => {
  assert.deepEqual(filtrerParNom(clients, 'eleonore').map((c) => c.id), ['b']);
  assert.deepEqual(filtrerParNom(clients, 'AMINE').map((c) => c.id), ['a']);
});
test('plusieurs mots : tous doivent être présents, dans n’importe quel ordre', () => {
  assert.deepEqual(filtrerParNom(clients, 'auto kar').map((c) => c.id), ['c']);
});
test('téléphone et Instagram', () => {
  assert.deepEqual(filtrerParNom(clients, '0555').map((c) => c.id), ['a']);
  assert.deepEqual(filtrerParNom(clients, 'amine.shop').map((c) => c.id), ['a']);
});
test('aucun résultat et données incomplètes sans erreur', () => {
  assert.deepEqual(filtrerParNom(clients, 'zzz'), []);
  assert.deepEqual(filtrerParNom(null, 'a'), []);
});
