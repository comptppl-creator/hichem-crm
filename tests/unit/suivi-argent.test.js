import test from 'node:test';
import assert from 'node:assert/strict';
import { periodeSuivi, dettesFiltrees, encaissementsFiltres, fraisFiltres, PERIODES_SUIVI } from '../../src/core/suivi-argent.js';

const T = '2026-12-18';
const clients = [
  { id: 'a', nom: 'Alpha', nomRecherche: 'alpha', soldeDzd: 50000, detteDepuis: '2026-10-01', promesse: null },
  { id: 'b', nom: 'Beta', nomRecherche: 'beta', soldeDzd: 120000, detteDepuis: '2026-12-10', promesse: { date: '2026-12-25', montantDzd: 50000 } },
  { id: 'c', nom: 'Gamma', nomRecherche: 'gamma', soldeDzd: 30000, detteDepuis: '2026-12-15', promesse: { date: '2026-12-01', montantDzd: 30000 } },
  { id: 'd', nom: 'Delta', nomRecherche: 'delta', soldeDzd: -8000, detteDepuis: null },
  { id: 'e', nom: 'Epsilon', nomRecherche: 'epsilon', soldeDzd: 0 },
  { id: 'f', nom: 'Zeta', nomRecherche: 'zeta', soldeDzd: 900000, detteDepuis: '2026-01-01', archive: true },
];

test('periodeSuivi : mois, mois précédent, 30 j, 90 j', () => {
  assert.deepEqual(periodeSuivi('mois', T), { du: '2026-12-01', au: '2026-12-31' });
  assert.deepEqual(periodeSuivi('mois_prec', T), { du: '2026-11-01', au: '2026-11-30' });
  assert.deepEqual(periodeSuivi('30j', T), { du: '2026-11-19', au: T });
  assert.deepEqual(periodeSuivi('90j', T), { du: '2026-09-20', au: T });
  assert.deepEqual(periodeSuivi('inconnu', T), periodeSuivi('mois', T));
  assert.deepEqual(PERIODES_SUIVI, ['mois', 'mois_prec', '30j', '90j']);
});

test('dettes : classées du plus grand au plus petit, archivés exclus, totaux sur l’ensemble', () => {
  const r = dettesFiltrees(clients, { today: T, mode: 'dettes' });
  assert.deepEqual(r.lignes.map((l) => l.client.id), ['b', 'a', 'c']);
  assert.equal(r.totalDzd, 200000);
  assert.equal(r.lignes[1].jours, 78);
  assert.equal(r.lignes[1].tranche, 'urgente');
  assert.deepEqual(r.compteurs, { dettes: 3, retards: 2, promesses: 2, avances: 1 });
});

test('retards : > 30 jours ou promesse dépassée', () => {
  const r = dettesFiltrees(clients, { today: T, mode: 'retards' });
  assert.deepEqual(r.lignes.map((l) => l.client.id), ['a', 'c']);
  assert.equal(r.lignes[1].promesseDepassee, true);
});

test('promesses : en cours ou dépassées, par date', () => {
  const r = dettesFiltrees(clients, { today: T, mode: 'promesses' });
  assert.deepEqual(r.lignes.map((l) => l.client.id), ['c', 'b']);
  assert.equal(r.lignes[1].promesseEnCours, true);
  assert.equal(r.totalDzd, 150000);
});

test('avances : soldes négatifs', () => {
  const r = dettesFiltrees(clients, { today: T, mode: 'avances' });
  assert.deepEqual(r.lignes.map((l) => l.client.id), ['d']);
  assert.equal(r.totalDzd, 8000);
});

test('recherche client sans accent ni casse', () => {
  const r = dettesFiltrees(clients, { today: T, mode: 'dettes', recherche: 'ALP' });
  assert.deepEqual(r.lignes.map((l) => l.client.id), ['a']);
  assert.equal(r.totalDzd, 50000);
});

test('encaissements : période, caisse, recherche, tri, total', () => {
  const e = [
    { id: '1', date: '2026-12-02', caisse: 'liquide', montantDzd: 1000, clientNom: 'Alpha' },
    { id: '2', date: '2026-12-10', caisse: 'baridimob', montantDzd: 5000, clientNom: 'Beta' },
    { id: '3', date: '2026-11-30', caisse: 'liquide', montantDzd: 700, clientNom: 'Alpha' },
    { id: '4', date: '2026-12-10', caisse: 'liquide', montantDzd: 300, clientNom: 'Bêta' },
  ];
  const tout = encaissementsFiltres(e, { du: '2026-12-01', au: '2026-12-31' });
  assert.deepEqual(tout.lignes.map((x) => x.id), ['2', '4', '1']);
  assert.equal(tout.totalDzd, 6300);
  assert.equal(encaissementsFiltres(e, { du: '2026-12-01', au: '2026-12-31', caisse: 'liquide' }).totalDzd, 1300);
  assert.equal(encaissementsFiltres(e, { du: '2026-12-01', au: '2026-12-31', recherche: 'beta' }).n, 2);
});

test('frais : filtres, total, parts par catégorie, paie exclue si demandé', () => {
  const d = [
    { id: '1', date: '2026-12-02', categorie: 'loyer', caisse: 'liquide', montantDzd: 30000, libelle: 'Loyer décembre' },
    { id: '2', date: '2026-12-05', categorie: 'transport', caisse: 'liquide', montantDzd: 10000, libelle: 'Taxi' },
    { id: '3', date: '2026-12-06', categorie: 'salaire', caisse: 'liquide', montantDzd: 60000, libelle: 'Paie' },
    { id: '4', date: '2026-11-06', categorie: 'loyer', caisse: 'liquide', montantDzd: 99, libelle: 'Vieux' },
  ];
  const p = { du: '2026-12-01', au: '2026-12-31' };
  const a = fraisFiltres(d, { ...p, inclurePaie: false });
  assert.equal(a.totalDzd, 40000);
  assert.deepEqual(a.parCategorie.map((c) => [c.categorie, c.pct]), [['loyer', 75], ['transport', 25]]);
  assert.equal(fraisFiltres(d, { ...p, inclurePaie: true }).totalDzd, 100000);
  assert.deepEqual(fraisFiltres(d, { ...p, inclurePaie: true, categorie: 'transport' }).lignes.map((x) => x.id), ['2']);
  assert.equal(fraisFiltres(d, { ...p, inclurePaie: true, recherche: 'LOYER' }).n, 1);
  assert.equal(fraisFiltres(d, { ...p, inclurePaie: true, caisse: 'usdt' }).n, 0);
  assert.deepEqual(fraisFiltres(d, { ...p, inclurePaie: true }).lignes.map((x) => x.id), ['3', '2', '1']);
});
