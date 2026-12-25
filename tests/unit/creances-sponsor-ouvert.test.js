// Créances à la fin d'un mois passé : la clôture tardive d'un sponsor ouvert (récapitulatif daté du mois suivant) ne doit
// pas effacer la dette née pendant le mois.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { creancesFinPeriode } from '../../src/core/resultat.js';
import { totauxMois } from '../../src/core/cloture-mois.js';

const clients = [{ id: 'c1', soldeDzd: 8100, soldeOuvertureDzd: 0 }];
const ligne = (jour, dzd) => ({ sponsorId: 'so_1', clientId: 'c1', jour, dzd });
const lignesSo = [ligne('2026-11-29', 2700), ligne('2026-11-30', 2700), ligne('2026-12-01', 2700)];
const recap = { id: 'ope_so_1', clientId: 'c1', prixDzd: 8100, statut: 'lance', date: '2026-12-08', jourExecution: '2026-12-01' };

test('après la clôture du sponsor : la dette de novembre reste due à fin novembre', () => {
  const base = { clients, operations: [recap], lignesSo, lignesOuvertes: [] };
  assert.equal(creancesFinPeriode(base, '2026-11-30').creancesDzd, 5400);
  assert.equal(creancesFinPeriode(base, '2026-12-31').creancesDzd, 8100);
  assert.equal(totauxMois({ mois: '2026-11', ...base, ouverture: { liquide: 0, baridimob: 0, usdt: 0 } }).totaux.creancesDzd, 5400);
});

test('avant la clôture : même chiffre', () => {
  const base = { clients, operations: [], lignesSo, lignesOuvertes: lignesSo };
  assert.equal(creancesFinPeriode(base, '2026-11-30').creancesDzd, 5400);
});

test('récapitulatif sans lignes chargées : daté de la fin du sponsor, pas du jour de clôture', () => {
  assert.equal(creancesFinPeriode({ clients, operations: [{ ...recap, jourExecution: '2026-11-30' }] }, '2026-11-30').creancesDzd, 8100);
});
