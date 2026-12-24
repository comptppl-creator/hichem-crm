// La remise à zéro du CRM de test vide TOUTES les collections des règles, sauf celles qu'elle garde exprès.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const lire = (f) => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8');
const GARDEES = ['users', 'settings', 'studioReglages', 'offres', 'comptesPub', 'employes'];

test('chaque collection des règles est soit vidée, soit gardée exprès', () => {
  const regles = [...lire('firestore.rules').matchAll(/^\s*match \/([A-Za-z0-9]+)\/\{/gm)].map((m) => m[1]).filter((n) => n !== 'databases');
  const videes = /COLLECTIONS: >-\n([\s\S]*?)\n    steps:/.exec(lire('.github/workflows/remise-a-zero.yml'))[1].split(/\s+/).filter(Boolean);
  assert.deepEqual(videes.filter((n) => GARDEES.includes(n)), [], 'une collection gardée ne doit jamais être vidée');
  assert.deepEqual([...videes, ...GARDEES].sort(), [...new Set(regles)].sort());
});
