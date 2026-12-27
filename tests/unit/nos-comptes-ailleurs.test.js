// Comptes à nous ailleurs dans l'application : ni anomalie de prix, ni « marge faible », ni classement clients ; l'import les marque.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { controlerOperation } from '../../src/core/controle-interne.js';
import { classementClients, ventesMargeFaible } from '../../src/core/clients-rentables.js';
import { nettoyer } from '../../src/import/nettoyer.js';
import { convertir } from '../../src/import/convertir.js';

const op = { id: 'o', clientId: 'nous', statut: 'lance', jourExecution: '2026-12-10', date: '2026-12-10', prixDzd: 0, budgetUsdCents: 1000, tauxAchat: 240, dureeJours: 7 };
const clients = [{ id: 'nous', nom: 'Page', compteNous: true }];

test('prix 0 : anomalie pour un client, normal pour un compte à nous', () => {
  const codes = (ctx) => controlerOperation(op, ctx).map((c) => c.code);
  assert.ok(codes({}).includes('prix_invalide'));
  assert.ok(!codes({ client: clients[0] }).includes('prix_invalide'));
});

test('classement et marges faibles : sans nos comptes', () => {
  assert.deepEqual(ventesMargeFaible({ operations: [op], clients }), []);
  assert.deepEqual(classementClients({ operations: [op], clients, inclureSansVente: true }), []);
});

test('import : une fiche ownAccount devient un compte à nous ; sa vente à 0 DA reste sans dépense en double', () => {
  const plan = convertir(nettoyer({
    clients: [{ id: 'nous', name: 'Page Fictive', ownAccount: true }, { id: 'k', name: 'Client Fictif' }],
    todos: [], tasks: [{ id: 't1', clientId: 'nous', clientName: 'Page Fictive', priceDzd: 0, amount: 10, buyRate: 240, date: '2026-12-10', ownAccount: true, status: 'done' }],
  }, 'B').base, { now: Date.parse('2026-12-27T10:00:00Z'), uid: 'u' });
  const cl = [...plan.collections.clients];
  assert.equal(cl.find((c) => c.id === 'nous').compteNous, true);
  assert.equal('compteNous' in cl.find((c) => c.id === 'k'), false);
  assert.equal((plan.collections.depenses ?? []).length, 0);
});

test('import au format réel de l\'ancien : amount × buyRate arrive en charges, ni coût des ventes, ni 0, ni dette', async () => {
  const { resultatPeriode } = await import('../../src/core/resultat.js');
  const tx = (id, extra) => ({ id, clientId: 'nous', clientName: 'Page Fictive', ownAccount: true, priceDzd: 0, buyRate: 240, date: '2026-12-10', status: 'done', ...extra });
  const plan = convertir(nettoyer({
    clients: [{ id: 'nous', name: 'Page Fictive', ownAccount: true }],
    transactions: [tx('t1', { amount: 10 }), tx('tx-os-s1', { amount: 25 })],
    todoTransactions: [tx('t2', { amount: 2, date: '2026-12-11', status: 'completed' })],
  }, 'B').base, { now: Date.parse('2026-12-27T10:00:00Z'), uid: 'u' });
  const operations = [...plan.collections.operations];
  assert.equal(operations.length, 3);
  const r = resultatPeriode({ operations }, '2026-12-01', '2026-12-31');
  assert.equal(r.depensesDzd, 37 * 240);
  assert.deepEqual([r.coutDzd, r.caDzd, r.nbSponsoring], [0, 0, 0]);
  assert.equal([...plan.collections.clients][0].soldeDzd, 0);
  assert.equal((plan.collections.encaissements ?? []).length, 0);
});
