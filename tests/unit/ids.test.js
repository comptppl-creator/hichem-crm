import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nouvelId, idSur } from '../../src/core/ids.js';

test('nouvelId : préfixe + 16 hexadécimaux', () => {
  const id = nouvelId('cli');
  assert.match(id, /^cli_[0-9a-f]{16}$/);
  assert.match(nouvelId('jrn'), /^jrn_[0-9a-f]{16}$/);
});

test('nouvelId : unique sur 5000 tirages', () => {
  const s = new Set();
  for (let i = 0; i < 5000; i++) s.add(nouvelId('x'));
  assert.equal(s.size, 5000);
});

test('nouvelId : le résultat est un idSur', () => {
  assert.equal(idSur(nouvelId('ope')), true);
});

test('nouvelId : préfixe absurde → ErreurMetier', () => {
  assert.throws(() => nouvelId(''), { code: 'requis' });
  assert.throws(() => nouvelId(null), { code: 'requis' });
  assert.throws(() => nouvelId(undefined), { code: 'requis' });
  assert.throws(() => nouvelId(42), { code: 'requis' });
  assert.throws(() => nouvelId('a/b'), { code: 'valeur_inconnue' });
});

test('idSur : cas valides', () => {
  for (const id of ['a', 'cli_0123456789abcdef', 'A-b_9', 'x'.repeat(120)]) assert.equal(idSur(id), true, id);
});

test('idSur : cas invalides', () => {
  for (const id of ['', 'x'.repeat(121), 'a/b', 'a b', 'é', 'a.b', '../x', null, undefined, 12, {}, [], 'a\n'])
    assert.equal(idSur(id), false, String(id));
});
