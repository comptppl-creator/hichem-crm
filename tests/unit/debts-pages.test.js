import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ligneHistorique, soldesDepuisFin, historiqueClient } from '../../src/core/debts.js';

const client = { id: 'c1', soldeOuvertureDzd: 1000, soldeDzd: 0 };
const ops = [{ id: 'o1', clientId: 'c1', date: '2026-12-01', createdAt: 1, prixDzd: 30000, statut: 'lance', libelle: 'Pack' },
  { id: 'o2', clientId: 'c1', date: '2026-12-02', createdAt: 2, prixDzd: 9000, statut: 'probleme', libelle: 'Raté' }];
const ventes = [{ id: 'v1', clientId: 'c1', date: '2026-12-03', createdAt: 3, prixDzd: 5000, libelle: 'Studio' }];
const enc = [{ id: 'e1', clientId: 'c1', date: '2026-12-04', createdAt: 4, montantDzd: 36000, note: 'cash' }];

test('ligneHistorique : même forme que historiqueClient', () => {
  const h = historiqueClient(client, ops, ventes, enc).filter((l) => l.type !== 'ouverture');
  const p = [ligneHistorique(ops[0], 'operations'), ligneHistorique(ops[1], 'operations'), ligneHistorique(ventes[0], 'ventes'), ligneHistorique(enc[0], 'encaissements')];
  assert.deepEqual(p, h.map(({ soldeDzd, ...l }) => l));
  assert.equal(ligneHistorique(ops[1], 'operations').debitDzd, 0, 'un sponsoring en problème ne compte pas');
  assert.equal(ligneHistorique(null, 'operations'), null);
  assert.equal(ligneHistorique({ id: 'x' }, 'inconnue'), null);
});

test('soldesDepuisFin : solde après chaque ligne (récente d’abord), en partant du solde actuel', () => {
  const h = historiqueClient({ ...client, soldeDzd: 0 }, ops, ventes, enc).filter((l) => l.type !== 'ouverture');
  const recentes = [...h].reverse().map(({ soldeDzd, ...l }) => l);
  const s = soldesDepuisFin(recentes, 0);
  assert.deepEqual(s.map((l) => l.soldeDzd), [...h].reverse().map((l) => l.soldeDzd));
  assert.deepEqual(s.map((l) => l.soldeDzd), [0, 36000, 31000, 31000]);
});

test('soldesDepuisFin : liste vide, montants invalides comptent pour 0', () => {
  assert.deepEqual(soldesDepuisFin([], 500), []);
  assert.deepEqual(soldesDepuisFin([{ debitDzd: 'x', creditDzd: 10 }, { debitDzd: 5, creditDzd: 0 }], 100).map((l) => l.soldeDzd), [100, 110]);
});
