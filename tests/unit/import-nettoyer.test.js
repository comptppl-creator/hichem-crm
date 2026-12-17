import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nettoyer, caisseDepuisMoyen, jourValide, msValide, nombre, sansSensibles, moisValide } from '../../src/import/nettoyer.js';

test('caisseDepuisMoyen (décision D2)', () => {
  assert.equal(caisseDepuisMoyen('CCP '), 'baridimob');
  assert.equal(caisseDepuisMoyen('BaridiMob'), 'baridimob');
  assert.equal(caisseDepuisMoyen('Virement'), 'baridimob');
  assert.equal(caisseDepuisMoyen('USDT'), 'usdt');
  assert.equal(caisseDepuisMoyen('RedotPay'), 'usdt');
  assert.equal(caisseDepuisMoyen('Espèces'), 'liquide');
  assert.equal(caisseDepuisMoyen('avance'), 'liquide');
  assert.equal(caisseDepuisMoyen(undefined), 'liquide');
  assert.equal(caisseDepuisMoyen(42), 'liquide');
});

test('nombre : règle num() de l\'ancien CRM', () => {
  assert.equal(nombre('1500'), 1500);
  assert.equal(nombre('abc'), 0);
  assert.equal(nombre(NaN), 0);
  assert.equal(nombre(Infinity), 0);
  assert.equal(nombre(null), 0);
  assert.equal(nombre({}), 0);
  assert.equal(nombre(-3.5), -3.5);
});

test('jourValide, msValide, moisValide', () => {
  assert.equal(jourValide('2026-12-17T23:30:00Z'), '2026-12-17');
  assert.equal(jourValide('2026-02-30'), null);
  assert.equal(jourValide('17/12/2026'), '2026-12-17');
  assert.equal(jourValide(Date.UTC(2026, 11, 16, 23, 30)), '2026-12-17'); // heure d'Alger
  assert.equal(jourValide('hier'), null);
  assert.equal(jourValide({}), null);
  assert.equal(msValide('2026-12-17T10:00:00Z'), Date.UTC(2026, 11, 17, 10));
  assert.equal(msValide(1765000000), 1765000000000); // secondes
  assert.equal(msValide({ seconds: 1765000000, nanoseconds: 0 }), 1765000000000);
  assert.equal(msValide(-1), null);
  assert.equal(msValide('n/a'), null);
  assert.equal(moisValide('2026-11'), '2026-11');
  assert.equal(moisValide('2026-13'), null);
});

test('sansSensibles retire mots de passe, jetons et images base64 à toute profondeur', () => {
  const r = sansSensibles({
    a: 1, password: 'x', passwordHash: 'h', passwordSalt: 's', clientToken: 't',
    paymentProof: 'data:image/png;base64,' + 'A'.repeat(500),
    photo: 'data:image/jpeg;base64,' + 'B'.repeat(500),
    nested: { token: 'y', ok: 'garde', l: [{ secret: 'z', v: 2 }] },
  });
  assert.deepEqual(r, { a: 1, nested: { ok: 'garde', l: [{ v: 2 }] } });
});

test('exclusions : supprimé, démo, id dangereux, sans id, suppression en attente, doublon', () => {
  const { base, ignores } = nettoyer({
    clients: [
      { id: 'c1', name: 'Un', updatedAt: 1765000010000 },
      { id: 'c1', name: 'Un bis', updatedAt: 1765000020000 },
      { id: 'c1', name: 'Un ancien', updatedAt: 1765000005000 },
      { id: 'demo_client_1', name: 'Démo' },
      { id: 'c2', _deleted: true },
      { id: 'c"3', name: 'Piège' },
      { id: 'a\nb' },
      { name: 'sans id' },
      null, 7,
    ],
    payments: [{ id: 'p1', amount: 10 }, { id: 'p2', amount: 20 }],
    sync: { pendingDeletions: [{ col: 'payments', id: 'p2' }] },
  }, 'A');
  assert.deepEqual(base.clients.map((c) => c.name), ['Un bis']);
  assert.deepEqual(base.payments.map((p) => p.id), ['p1']);
  const raisons = ignores.map((i) => i.raison).sort();
  assert.deepEqual(raisons, ['demo', 'doublon_id', 'doublon_id', 'id_dangereux', 'id_dangereux', 'sans_id', 'sans_id', 'sans_id', 'supprime', 'suppression_en_attente'].sort());
});

test('to-do déjà validée (clientId|createdAt présent dans transactions) → todo_validee', () => {
  const { base, ignores } = nettoyer({
    transactions: [{ id: 'tx_1', clientId: 'c1', createdAt: 1765000000000 }],
    todoTransactions: [
      { id: 'todo_1', clientId: 'c1', createdAt: 1765000000000 },
      { id: 'todo_2', clientId: 'c1', createdAt: 1765000000001 },
    ],
  }, 'B');
  assert.deepEqual(base.todoTransactions.map((t) => t.id), ['todo_2']);
  assert.deepEqual(ignores, [{ collection: 'todoTransactions', id: 'todo_1', raison: 'todo_validee' }]);
});

test('normalisations : price, username, note, account déduit, statut absent, dates, montants', () => {
  const { base, avertissements } = nettoyer({
    offers: [{ id: 'o1', price: '8000' }],
    employees: [{ id: 'e1', username: 'yanis', password: 'clair' }],
    clients: [{ id: 'c1', note: 'n', unpaid: 'abc', uid: 'U', _syncAt: { seconds: 1 } }],
    payments: [{ id: 'p1', method: 'CCP', amount: '100' }, { id: 'p2', account: 'usdt', method: 'ccp' }],
    transactions: [{ id: 't1', paid: true, date: 1765000000000 }, { id: 't2', status: 'problem', date: 'n/a' }],
  }, 'B');
  assert.equal(base.offers[0].priceDzd, 8000);
  assert.equal(base.employees[0].login, 'yanis');
  assert.equal('password' in base.employees[0], false);
  assert.equal(base.clients[0].notes, 'n');
  assert.equal(base.clients[0].unpaid, 0);
  assert.equal('uid' in base.clients[0], false);
  assert.equal('_syncAt' in base.clients[0], false);
  assert.equal(base.payments[0].caisse, 'baridimob');
  assert.equal(base.payments[0].amount, 100);
  assert.equal(base.payments[1].caisse, 'usdt');
  assert.equal(base.transactions[0].paidAccountNormalise, 'liquide');
  assert.equal(base.transactions[0].statusNormalise, 'active');
  assert.equal(base.transactions[0].date, '2025-12-06');
  assert.equal(base.transactions[1].date, null);
  assert.ok(avertissements.some((a) => a.code === 'date_invalide_corrigee' && a.id === 't2'));
});

test('absences : racine, sinon globalConfig.ext.absences ; F : _ext tient lieu de ext', () => {
  const r1 = nettoyer({ clients: [], globalConfig: { ext: { absences: [{ id: 'a1', employeeId: 'e', date: '2026-12-01' }] } } }, 'A');
  assert.equal(r1.base.absences.length, 1);
  const r2 = nettoyer({ clients: [], absences: [{ id: 'a2' }], globalConfig: { ext: { absences: [{ id: 'a1' }] } } }, 'B');
  assert.deepEqual(r2.base.absences.map((a) => a.id), ['a2']);
  const r3 = nettoyer({ clients: [], periode: {}, _ext: { advances: [{ id: 'adv-1', amount: 1 }], legacyBuyRate: 240 } }, 'F');
  assert.equal(r3.base.advances.length, 1);
  assert.equal(r3.base.ext.legacyBuyRate, 240);
});

test('collections de type faux : objet {id: doc} accepté, le reste ignoré avec avertissement', () => {
  const { base, avertissements, lu } = nettoyer({ clients: { c1: { name: 'A' } }, payments: 'x', expenses: 12 }, 'B');
  assert.deepEqual(base.clients.map((c) => c.id), ['c1']);
  assert.equal(base.payments.length, 0);
  assert.equal(avertissements.filter((a) => a.code === 'collection_illisible').length, 2);
  assert.equal(lu.clients, 1);
});

test('montant absurde → 0 avec avertissement', () => {
  const { base, avertissements } = nettoyer({ clients: [], expenses: [{ id: 'e1', amount: 1e15 }] }, 'B');
  assert.equal(base.expenses[0].amount, 0);
  assert.ok(avertissements.some((a) => a.code === 'montant_invalide'));
});

test('non repris : seulement comptés (dont demandes en ligne), coordonnées bancaires jamais reprises', () => {
  const { base } = nettoyer({
    clients: [], clientRequests: [{ id: 'REQ-1' }, { id: 'REQ-2' }], activityLog: [{}],
    globalConfig: { ccp: { number: '1' }, redotpay: { id: 'r', rate: 250 }, adminEmails: ['a@b'], ext: { quotes: [{}], hrFiles: { e: {} } } },
  }, 'A');
  assert.deepEqual(base.nonRepris, { clientRequests: 2, activityLog: 1, quotes: 1, hrFiles: 1 });
  assert.equal(JSON.stringify(base).includes('"ccp"'), false);
  assert.equal(JSON.stringify(base).includes('adminEmails'), false);
  assert.equal(base.globalConfig.redotpay.rate, 250);
  assert.equal('id' in base.globalConfig.redotpay, false);
  assert.equal('clientRequests' in base, false);
});

test('nettoyer ne plante jamais sur une entrée quelconque', () => {
  for (const v of [null, undefined, 1, 'x', [], {}, { clients: null }, { globalConfig: 'x', manualBalances: 3 }]) {
    const r = nettoyer(v, 'B');
    assert.ok(Array.isArray(r.base.clients));
  }
});
