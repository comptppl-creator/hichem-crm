import { test } from 'node:test';
import assert from 'node:assert/strict';
import { historiqueAbsences } from '../../src/core/rh.js';

const a = (employeId, date, justifiee = false, motif = '') => ({ id: `${employeId}_${date}`, employeId, date, justifiee, motif });
const toutes = [a('e1', '2026-02-03', true, 'Médecin'), a('e1', '2026-11-20'), a('e1', '2025-06-01'), a('e2', '2026-03-03')];

test('année demandée, un seul salarié, plus récente d’abord, totaux', () => {
  const h = historiqueAbsences(toutes, 'e1', '2026');
  assert.deepEqual(h.lignes.map((l) => l.date), ['2026-11-20', '2026-02-03']);
  assert.deepEqual([h.total, h.justifiees, h.nonJustifiees], [2, 1, 1]);
});

test('année sans absence, liste vide ou absente', () => {
  assert.equal(historiqueAbsences(toutes, 'e1', '2024').total, 0);
  assert.equal(historiqueAbsences(undefined, 'e1', '2026').total, 0);
});
