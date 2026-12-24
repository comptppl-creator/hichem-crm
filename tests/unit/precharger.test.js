// La liste de préchargement d'assets/demarrage.js doit suivre les imports réels.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { appliquer } from '../../tools/precharger.mjs';

test('assets/demarrage.js : préchargements à jour (sinon : npm run precharger)', () => {
  const source = readFileSync(new URL('../../assets/demarrage.js', import.meta.url), 'utf8');
  assert.equal(source, appliquer(source), 'lancez `npm run precharger` puis commitez assets/demarrage.js');
});
