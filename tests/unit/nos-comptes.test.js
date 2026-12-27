// Comptes à nous : un sponsor facturé 0 DA est une CHARGE (pub), pas un coût des ventes ; retour sur investissement (données fictives).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resultatPeriode } from '../../src/core/resultat.js';
import { retourPub, coutPubNous } from '../../src/core/nos-comptes.js';

const op = (o) => ({ clientId: 'c', statut: 'lance', jourExecution: '2026-12-10', prixDzd: 0, budgetUsdCents: 1000, tauxAchat: 240, ...o });

test('résultat : le coût d\'un sponsor à 0 DA passe dans les charges, le résultat ne change pas', () => {
  const r = resultatPeriode({ operations: [op(), op({ clientId: 'k', prixDzd: 5000 })], depenses: [{ date: '2026-12-02', montantDzd: 100 }] }, '2026-12-01', '2026-12-31');
  assert.equal(r.caDzd, 5000);
  assert.equal(r.coutDzd, 2400);
  assert.equal(r.depensesDzd, 2500);
  assert.equal(r.resultatDzd, 5000 - 2400 - 2500);
  assert.equal(r.nbSponsoring, 1);
});

test('retour sur investissement : ce mois contre les mêmes jours du mois dernier', () => {
  const nous = new Set(['c']);
  const data = {
    operations: [op(), op({ jourExecution: '2026-11-05', budgetUsdCents: 500 }), op({ jourExecution: '2026-11-28' }), op({ clientId: 'k', prixDzd: 8000 })],
    ventes: [{ clientId: 'k', date: '2026-12-03', prixDzd: 1600 }],
    clients: [{ id: 'k', createdAt: Date.parse('2026-12-04T10:00:00Z') }, { id: 'vieux', createdAt: Date.parse('2026-01-01T10:00:00Z') }, { id: 'c', compteNous: true, createdAt: Date.parse('2026-12-04T10:00:00Z') }],
  };
  assert.equal(coutPubNous(data.operations, nous, '2026-12-01', '2026-12-15').usdCents, 1000);
  const [mois, avant] = retourPub(data, '2026-12-15');
  assert.deepEqual(mois, { du: '2026-12-01', au: '2026-12-15', pubUsdCents: 1000, pubDzd: 2400, ventesDzd: 9600, nouveaux: 1, ratio: 4 });
  assert.deepEqual(avant, { du: '2026-11-01', au: '2026-11-15', pubUsdCents: 500, pubDzd: 1200, ventesDzd: 0, nouveaux: 0, ratio: 0 });
});
