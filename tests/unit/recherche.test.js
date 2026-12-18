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

// --- Combobox « Client » : un seul champ, 7 options à la fois ---------------------------------------------------
import { optionsCombobox, deplacerActif } from '../../src/core/recherche.js';

const beaucoup = Array.from({ length: 20 }, (_, i) => ({ id: `c${i}`, nom: `Client ${String(i).padStart(2, '0')}` }));

test('combobox : au plus 7 options, puis « Voir 7 de plus »', () => {
  const r = optionsCombobox(beaucoup, '');
  assert.equal(r.visibles.length, 7);
  assert.equal(r.total, 20);
  assert.equal(r.reste, 13);
  assert.equal(r.suivant, 7);
  const r2 = optionsCombobox(beaucoup, '', 14);
  assert.equal(r2.visibles.length, 14);
  assert.equal(r2.suivant, 6);
  const r3 = optionsCombobox(beaucoup, '', 21);
  assert.equal(r3.visibles.length, 20);
  assert.equal(r3.reste, 0);
  assert.equal(r3.suivant, 0);
});
test('combobox : filtre avec filtrerParNom, ignore les entrées vides', () => {
  const r = optionsCombobox([...clients, null], 'eleo');
  assert.deepEqual(r.visibles.map((c) => c.id), ['b']);
  assert.equal(r.reste, 0);
  assert.deepEqual(optionsCombobox(null, 'x').visibles, []);
  assert.equal(optionsCombobox(beaucoup, 'client 1').total, 11); // 01 et 10 à 19
});
test('combobox : déplacement clavier haut/bas, boucle, liste vide', () => {
  assert.equal(deplacerActif(-1, 5, 1), 0);
  assert.equal(deplacerActif(0, 5, 1), 1);
  assert.equal(deplacerActif(4, 5, 1), 0);
  assert.equal(deplacerActif(-1, 5, -1), 4);
  assert.equal(deplacerActif(0, 5, -1), 4);
  assert.equal(deplacerActif(2, 0, 1), -1);
  assert.equal(deplacerActif(9, 3, 1), 0);
});
