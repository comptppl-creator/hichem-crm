import { test } from 'node:test';
import assert from 'node:assert/strict';
import { debutPeriode, filtrerHistorique, totauxHistorique, trierHistorique, PERIODES_HISTORIQUE } from '../../src/core/historique.js';

const aujourdhui = '2026-12-18';
const clients = [
  { id: 'c1', nom: 'Amine Boutique', nomRecherche: 'amine boutique', soldeDzd: 5000 },
  { id: 'c2', nom: 'Éléonore Beauté', soldeDzd: 0 },
];
const ops = [
  { id: 'o1', clientId: 'c1', clientNom: 'Amine Boutique', date: '2026-12-10', createdAt: 5, statut: 'termine', plateforme: 'meta', executePar: 'douaa', prixDzd: 10000 },
  { id: 'o2', clientId: 'c2', clientNom: 'Éléonore Beauté', date: '2026-12-17', createdAt: 9, statut: 'lance', plateforme: 'tiktok', executePar: 'ryma', prixDzd: 7000 },
  { id: 'o3', clientId: 'c2', clientNom: 'Éléonore Beauté', date: '2026-12-17', createdAt: 12, statut: 'probleme', plateforme: 'meta', executePar: 'douaa', prixDzd: 3000 },
  { id: 'o4', clientId: 'c1', clientNom: 'Amine Boutique', date: '2026-10-01', createdAt: 1, statut: 'verifie', plateforme: 'meta', executePar: 'ali', prixDzd: 2000 },
];

test('périodes : début par défaut = 1er du mois, 30 j, 90 j, tout', () => {
  assert.deepEqual(PERIODES_HISTORIQUE, ['mois', '30j', '90j', 'tout']);
  assert.equal(debutPeriode('mois', aujourdhui), '2026-12-01');
  assert.equal(debutPeriode('30j', aujourdhui), '2026-11-18');
  assert.equal(debutPeriode('90j', aujourdhui), '2026-09-19');
  assert.equal(debutPeriode('tout', aujourdhui), null);
  assert.equal(debutPeriode('bidon', aujourdhui), '2026-12-01');
});

test('tri : du plus récent au plus ancien (date puis createdAt)', () => {
  assert.deepEqual(trierHistorique(ops).map((o) => o.id), ['o3', 'o2', 'o1', 'o4']);
});

test('filtres : recherche client, statut, plateforme, exécutant, dette', () => {
  const f = (x) => filtrerHistorique(ops, clients, x).map((o) => o.id);
  assert.deepEqual(f({}), ['o3', 'o2', 'o1', 'o4']);
  assert.deepEqual(f({ recherche: 'eleonore' }), ['o3', 'o2']);
  assert.deepEqual(f({ statut: 'lance' }), ['o2']);
  assert.deepEqual(f({ plateforme: 'meta' }), ['o3', 'o1', 'o4']);
  assert.deepEqual(f({ executant: 'douaa' }), ['o3', 'o1']);
  assert.deepEqual(f({ dette: 'avec' }), ['o1', 'o4']);
  assert.deepEqual(f({ dette: 'sans' }), ['o3', 'o2']);
  assert.deepEqual(f({ du: '2026-12-01' }), ['o3', 'o2', 'o1']);
  assert.deepEqual(f({ recherche: 'amine', statut: 'termine' }), ['o1']);
});

test('recherche : utilise clientNom si le client est inconnu', () => {
  const o = [{ id: 'x', clientId: 'zz', clientNom: 'Fantôme', date: '2026-12-01', statut: 'lance', prixDzd: 100 }];
  assert.equal(filtrerHistorique(o, clients, { recherche: 'fantome' }).length, 1);
});

test('totaux sur l’ensemble filtré : nombre, CA (hors problème), encaissé', () => {
  const enc = [
    { clientId: 'c1', date: '2026-12-11', montantDzd: 4000 },
    { clientId: 'c2', date: '2026-12-12', montantDzd: 1000 },
    { clientId: 'c9', date: '2026-12-12', montantDzd: 777 },
  ];
  const t = totauxHistorique(ops, enc);
  assert.equal(t.nombre, 4);
  assert.equal(t.caDzd, 19000);
  assert.equal(t.problemes, 1);
  assert.equal(t.encaisseDzd, 5000); // seulement les clients présents dans la liste
  assert.deepEqual(totauxHistorique([], enc), { nombre: 0, caDzd: 0, problemes: 0, encaisseDzd: 0 });
});

import { clientsFiltres } from '../../src/core/historique.js';
test('clientsFiltres : null sans filtre client, ids sinon', () => {
  const cl = [{ id: 'a', nom: 'Client Alpha', soldeDzd: 500 }, { id: 'b', nom: 'Beta Shop', nomRecherche: 'beta shop', soldeDzd: 0 }];
  assert.equal(clientsFiltres(cl, {}), null);
  assert.deepEqual(clientsFiltres(cl, { recherche: 'ALPHA' }), ['a']);
  assert.deepEqual(clientsFiltres(cl, { dette: 'avec' }), ['a']);
  assert.deepEqual(clientsFiltres(cl, { dette: 'sans' }), ['b']);
  assert.deepEqual(clientsFiltres(cl, { recherche: 'zzz' }), []);
});
