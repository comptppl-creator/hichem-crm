// Sauvegarde de contrôle complète (lot 3) : liste des collections et encodage fidèle.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { COLLECTIONS_SAUVEGARDE, COLLECTIONS_HORS_SAUVEGARDE, construireSauvegarde } from '../../src/core/sauvegarde.js';

/** Timestamp Firestore factice (même forme que le SDK). */
const ts = (seconds, nanoseconds) => ({ seconds, nanoseconds, toMillis: () => seconds * 1000 + Math.floor(nanoseconds / 1e6) });

test('la sauvegarde couvre exactement les collections de firestore.rules', () => {
  const regles = readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8');
  const dansRegles = [...regles.matchAll(/^\s*match \/([A-Za-z0-9]+)\/\{/gm)].map((m) => m[1]).filter((n) => n !== 'databases');
  assert.ok(dansRegles.includes('remboursements'));
  assert.deepEqual([...COLLECTIONS_SAUVEGARDE, ...COLLECTIONS_HORS_SAUVEGARDE].sort(), [...new Set(dansRegles)].sort());
});

test('les règles n’ont pas de sous-collection (la sauvegarde ne les lirait pas)', () => {
  const regles = readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8');
  const chemins = [...regles.matchAll(/^\s*match (\/\S+)\s*\{\s*$/gm)].map((m) => m[1]);
  assert.deepEqual(chemins.filter((c) => c.split('/').length > 3 && !c.startsWith('/databases/')), []);
});

test('horodatages : millisecondes dans le document, valeur exacte à part', () => {
  const s = construireSauvegarde({
    relances: [{ id: 'r1', data: { montant: 5, creeLe: ts(1767000000, 123456789), x: [{ le: ts(1, 2000) }] } }],
    clients: [],
  }, 42);
  assert.equal(s.format, 'hichem-crm');
  assert.equal(s.version, 1);
  assert.equal(s.exporteLe, 42);
  assert.deepEqual(s.collections.relances, [{ montant: 5, creeLe: 1767000000123, x: [{ le: 1000 }], id: 'r1' }]);
  assert.deepEqual(s.horodatages, { 'relances/r1': [[['creeLe'], 1767000000, 123456789], [['x', 0, 'le'], 1, 2000]] });
  assert.deepEqual(s.controle, { total: 1, parCollection: { relances: 1, clients: 0 } });
});

test('un type inconnu arrête la sauvegarde au lieu de l’abîmer', () => {
  class GeoPoint { constructor() { this.latitude = 1; } }
  assert.throws(() => construireSauvegarde({ clients: [{ id: 'c', data: { p: new GeoPoint() } }] }, 1), /clients\/c/);
  assert.throws(() => construireSauvegarde({ clients: [{ id: 'c', data: { n: NaN } }] }, 1), /clients\/c/);
});
