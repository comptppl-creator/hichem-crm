// Choix des tests de `npm run test:rapide` : ciblé quand c'est sûr, tout au moindre doute.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { choisir } from '../selection.mjs';

const sources = {
  'src/ui/app.js': "import('./alertes.js')",
  'src/ui/alertes.js': "C.bouton({ id: 'btn-alerte' })",
  'src/ui/orphelin.js': '',
  'src/core/money.js': '',
  ...Object.fromEntries(['a', 'b', 'c', 'd'].map((n) => [`src/core/${n}.js`, "import { x } from './money.js';"])),
  'tests/e2e/outils.mjs': '',
  'tests/e2e/ui-alertes.test.mjs': "import './outils.mjs';",
  'tests/e2e/ui-base.test.mjs': "page.locator('#btn-alerte')",
  'tests/e2e/ui-rh.test.mjs': "page.locator('#btn-alerte-rh')",
};

test('un écran : les e2e à son nom ou qui utilisent ses identifiants', () => {
  assert.deepEqual(choisir(['src/ui/alertes.js'], sources).e2e, ['tests/e2e/ui-alertes.test.mjs', 'tests/e2e/ui-base.test.mjs']);
});

test('documentation et unitaires : aucun e2e', () => {
  assert.deepEqual(choisir(['docs/A.md', 'README.md', 'tests/unit/x.test.js'], sources), { regles: false, e2e: [], raisons: [] });
});

test('au moindre doute : tout', () => {
  for (const f of ['index.html', 'package.json', 'src/core/money.js', 'src/ui/app.js', 'src/ui/orphelin.js', 'src/ui/supprime.js']) {
    assert.equal(choisir([f], sources).e2e, 'tous', f);
  }
});

test('règles : tests de règles + tous les e2e ; test de règles seul : règles seulement', () => {
  const r = choisir(['firestore.rules'], sources);
  assert.equal(r.regles, true);
  assert.equal(r.e2e, 'tous');
  assert.deepEqual(choisir(['tests/rules/x.test.mjs'], sources), { regles: true, e2e: [], raisons: [] });
});

test('outil e2e : les tests qui l’importent', () => {
  assert.deepEqual(choisir(['tests/e2e/outils.mjs'], sources).e2e, ['tests/e2e/ui-alertes.test.mjs']);
});
