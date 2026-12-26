// Sponsors ouverts dans l'Historique : quels sponsors apparaissent selon la période et les filtres (données fictives).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lignesOuvertes } from '../../src/core/historique.js';

const so = (id, o = {}) => ({ id, clientId: 'c1', clientNom: 'Alpha', plateforme: 'meta', executePar: 'ryma', debut: '2026-10-01', fin: null, statut: 'actif', createdAt: 1, ...o });
const clients = [{ id: 'c1', nom: 'Alpha', soldeDzd: 0 }];
const ids = (l) => l.map((x) => x.id);

test('seuls les sponsors vivants ; un clôturé est déjà là par son récapitulatif', () => {
  const l = lignesOuvertes([so('a'), so('b', { statut: 'arrete', fin: '2026-12-20' }), so('c', { statut: 'cloture' }), so('d', { statut: 'annule' })], clients, {});
  assert.deepEqual(ids(l).sort(), ['a', 'b']);
  assert.equal(l[0].type, 'ouvert');
  assert.equal(l[0].date, '2026-10-01');
});

test('période : un sponsor encore en cours pendant la période est listé, même lancé avant', () => {
  const liste = [so('a'), so('vieux', { statut: 'arrete', fin: '2026-11-15' })];
  assert.deepEqual(ids(lignesOuvertes(liste, clients, { du: '2026-12-01' })), ['a']);
});

test('filtres : statut (en cours = lancé, arrêté = terminé), plateforme, recherche', () => {
  const liste = [so('a'), so('b', { statut: 'arrete', fin: '2026-12-20', plateforme: 'tiktok' })];
  assert.deepEqual(ids(lignesOuvertes(liste, clients, { statut: 'lance' })), ['a']);
  assert.deepEqual(ids(lignesOuvertes(liste, clients, { statut: 'termine' })), ['b']);
  assert.deepEqual(ids(lignesOuvertes(liste, clients, { statut: 'probleme' })), []);
  assert.deepEqual(ids(lignesOuvertes(liste, clients, { plateforme: 'tiktok' })), ['b']);
  assert.deepEqual(ids(lignesOuvertes(liste, clients, { recherche: 'zzz' })), []);
});
