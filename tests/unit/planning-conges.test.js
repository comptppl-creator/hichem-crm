import { test } from 'node:test';
import assert from 'node:assert/strict';
import { absentsDuJour, ecartsConges } from '../../src/core/planning.js';

const conges = [{ id: 'c1', employeId: 'douaa', du: '2027-01-04', au: '2027-01-06', type: 'maladie', note: 'x' }, { id: 'c2', employeId: 'emp_1', du: '2027-01-06', au: '2027-01-06' }];

test('absents du jour : bornes comprises', () => {
  assert.deepEqual(['2027-01-03', '2027-01-04', '2027-01-06', '2027-01-07'].map((j) => absentsDuJour(conges, j)), [[], ['douaa'], ['douaa', 'emp_1'], []]);
});

test('copie pour l’équipe : ni type ni note ; les manquants sont écrits, les annulés retirés', () => {
  const e = ecartsConges(conges, [{ id: 'c2', employeId: 'emp_1', du: '2027-01-06', au: '2027-01-06' }, { id: 'c9', employeId: 'x', du: '2027-01-01', au: '2027-01-01' }]);
  assert.deepEqual(e, { aEcrire: [{ id: 'c1', employeId: 'douaa', du: '2027-01-04', au: '2027-01-06' }], aSupprimer: ['c9'] });
});
