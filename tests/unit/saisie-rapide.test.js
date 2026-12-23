// Lot 25 — logique pure : pré-remplissage d'après le dernier sponsor, doublons de noms de clients.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dernierSponsor, reprendreDernier, reprisesAEcrire, distanceEdition, nomsProches } from '../../src/core/saisie-rapide.js';

const offres = [{ id: 'off_7', nom: 'Pack 7 jours' }];
const comptes = [{ id: 'cpt_1', nom: 'Compte A' }];
const PLATEFORMES = ['meta', 'tiktok'];
const ctx = { offres, comptes, plateformes: PLATEFORMES };

test('dernierSponsor : date puis createdAt décroissants, tolère les données incomplètes', () => {
  const ops = [
    { id: 'a', date: '2026-12-01', createdAt: 5 }, { id: 'b', date: '2026-12-10', createdAt: 1 },
    { id: 'c', date: '2026-12-10', createdAt: 9 }, null, { id: 'd' },
  ];
  assert.equal(dernierSponsor(ops).id, 'c');
  assert.equal(dernierSponsor([]), null);
  assert.equal(dernierSponsor(null), null);
});

test('reprendreDernier : offre connue, budget en $, durée, plateforme, compte pub', () => {
  const r = reprendreDernier({ offreId: 'off_7', libelle: 'Pack 7 jours', plateforme: 'tiktok', comptePubId: 'cpt_1', prixDzd: 30000, budgetUsdCents: 12050, dureeJours: 10 }, ctx);
  assert.deepEqual(r, { offre: 'off_7', plateforme: 'tiktok', comptePub: 'cpt_1', prix: '30000', budget: '120,5', duree: '10' });
});
test('reprendreDernier : offre disparue ou personnalisée → « perso » + libellé', () => {
  const r = reprendreDernier({ offreId: 'off_x', libelle: 'Spécial Ramadan', prixDzd: 1000 }, ctx);
  assert.equal(r.offre, 'perso');
  assert.equal(r.libelle, 'Spécial Ramadan');
  assert.equal(reprendreDernier({ offreId: null, libelle: 'Perso' }, ctx).offre, 'perso');
});
test('reprendreDernier : valeurs invalides ignorées (jamais de NaN), compte pub inconnu ignoré', () => {
  const r = reprendreDernier({ offreId: 'off_7', plateforme: 'myspace', comptePubId: 'cpt_zzz', prixDzd: 'x', budgetUsdCents: -5, dureeJours: 0 }, ctx);
  assert.deepEqual(r, { offre: 'off_7' });
  assert.equal(reprendreDernier(null, ctx), null);
  assert.equal(reprendreDernier({}, ctx), null);
});

test('reprisesAEcrire : ne remplace jamais ce que l\'employé a déjà saisi', () => {
  const r = { offre: 'off_7', plateforme: 'tiktok', prix: '30000', budget: '100', duree: '7', comptePub: 'cpt_1' };
  assert.deepEqual(reprisesAEcrire(r, new Set()), r);
  assert.deepEqual(reprisesAEcrire(r, new Set(['prix', 'duree'])), { offre: 'off_7', plateforme: 'tiktok', budget: '100', comptePub: 'cpt_1' });
  assert.deepEqual(reprisesAEcrire(r, new Set(['offre', 'plateforme', 'prix', 'budget', 'duree', 'comptePub'])), {});
  assert.deepEqual(reprisesAEcrire(null, new Set()), {});
  // le libellé suit l'offre : si l'offre est saisie, le libellé n'est pas écrit
  assert.deepEqual(reprisesAEcrire({ offre: 'perso', libelle: 'X' }, new Set(['offre'])), {});
});

test('distanceEdition : Levenshtein', () => {
  assert.equal(distanceEdition('darkom', 'darkoum'), 1);
  assert.equal(distanceEdition('', 'abc'), 3);
  assert.equal(distanceEdition('abc', 'abc'), 0);
  assert.equal(distanceEdition('kitten', 'sitting'), 3);
});

const clients = [
  { id: '1', nom: 'Darkoum Meuble' },
  { id: '2', nom: 'Boutique Nour' },
  { id: '3', nom: 'Boutique Amel' },
  { id: '4', nom: 'Éléonore  Beauté', archive: true },
  { id: '5', nom: 'Darkoum' },
];
test('nomsProches : « darkom meuble » ↔ « Darkoum Meuble » (casse, accents, espaces)', () => {
  const r = nomsProches('  darkom   MEUBLE ', clients);
  assert.equal(r[0].client.id, '1');
  assert.equal(r[0].distance, 1);
  assert.equal(r.length, 1, 'Darkoum seul est trop différent de « darkom meuble »');
});
test('nomsProches : accents/casse seuls = identique (distance 0), archivés inclus', () => {
  const r = nomsProches('eleonore beaute', clients);
  assert.equal(r.length, 1);
  assert.equal(r[0].distance, 0);
  assert.equal(r[0].client.archive, true);
});
test('nomsProches : mots communs ne suffisent pas (Boutique Nour ≠ Boutique Amel)', () => {
  assert.deepEqual(nomsProches('Boutique Karim', clients), []);
  assert.deepEqual(nomsProches('Boutique Nour', clients).map((x) => x.client.id), ['2']);
});
test('nomsProches : préfixe, courts noms prudents, entrées vides, limite', () => {
  assert.deepEqual(nomsProches('Darkoum Meuble Salon', clients).map((x) => x.client.id), ['1', '5']);
  assert.deepEqual(nomsProches('ab', [{ id: 'z', nom: 'ac' }]), []);
  assert.deepEqual(nomsProches('', clients), []);
  assert.deepEqual(nomsProches('   ', clients), []);
  assert.deepEqual(nomsProches('darkoum', null), []);
  const beaucoup = Array.from({ length: 12 }, (_, i) => ({ id: `n${i}`, nom: `Darkoum ${i}` }));
  assert.equal(nomsProches('Darkoum', beaucoup, { limite: 5 }).length, 5);
});
