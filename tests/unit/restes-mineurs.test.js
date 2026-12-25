import { test } from 'node:test';
import assert from 'node:assert/strict';
import { numeroCherche } from '../../src/core/text.js';
import { formatVariationDzd } from '../../src/core/money.js';
import { filtrerParNom } from '../../src/core/recherche.js';

test('recherche « +213… » : retrouve le numéro national', () => {
  for (const s of ['+213 555 12 34 56', '00213 555123456', '+213 (0)555 12', '213555123456', '0555 12']) assert.ok('555123456'.includes(numeroCherche(s)) && numeroCherche(s).startsWith('555'), s);
  assert.equal(numeroCherche('213'), '213', 'un bout de numéro « 213 » reste tel quel');
  const clients = [{ nom: 'A', tel: '0555123456' }, { nom: 'B', tel: '0661000000' }];
  assert.deepEqual(filtrerParNom(clients, '+213555').map((c) => c.nom), ['A']);
});

test('variation : un seul signe, même pour un montant négatif', () => {
  assert.match(formatVariationDzd(500), /^\+500/);
  assert.match(formatVariationDzd(-500), /^−500/);
});
