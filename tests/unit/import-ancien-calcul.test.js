import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nettoyer } from '../../src/import/nettoyer.js';
import {
  anciennesCaisses, anciennesCaissesTheoriques, ouvertureDepuisAnciennes, anciennesDettes,
  compteAncienPaiement, compteAncienCaisse, fabriquerInLedger, tauxRedotpay,
} from '../../src/import/ancien-calcul.js';

const base = (d) => nettoyer(d, 'B').base;

test('exemple du §10.3 (taux 250, pas de départ) → {28000, −110000, 390}', () => {
  const b = base({
    clients: [],
    payments: [{ id: 'p1', amount: 10000, method: 'ccp', date: '2026-12-01' }],
    transactions: [
      { id: 't1', priceDzd: 30000, amount: 100, paid: true, paidAccount: 'liquide', status: 'active', date: '2026-12-01' },
      { id: 't2', priceDzd: 5000, amount: 20, paid: false, status: 'problem', date: '2026-12-01' },
    ],
    expenses: [{ id: 'e1', amount: 2000, account: 'liquide', date: '2026-12-01' }],
    usdPurchases: [{ id: 'u1', amount: 500, rate: 240, totalDzd: 120000, dzdAccount: 'baridimob', date: '2026-12-01' }],
    usdtExpenses: [{ id: 'x1', amount: 10, date: '2026-12-01' }],
    globalConfig: { redotpay: { rate: 250 } },
  });
  assert.deepEqual(anciennesCaisses(b), { liquide: 28000, baridimob: -110000, usdt: 390 });
  assert.deepEqual(ouvertureDepuisAnciennes(anciennesCaisses(b), Date.UTC(2026, 11, 17, 10)),
    { depuis: '2026-12-17', liquideDzd: 28000, baridimobDzd: -110000, usdtCents: 39000 });
});

test('routage de l\'ancien CRM : payAccount connaît ccp, cashAccount non (incohérence D2 reproduite)', () => {
  assert.equal(compteAncienPaiement({ method: 'CCP ' }), 'baridimob');
  assert.equal(compteAncienPaiement({ account: 'usdt', method: 'ccp' }), 'usdt');
  assert.equal(compteAncienPaiement({ method: 'cheque' }), 'liquide');
  assert.equal(compteAncienPaiement({ method: 'redotpay' }), 'liquide');
  assert.equal(compteAncienCaisse('ccp'), 'liquide');
  assert.equal(compteAncienCaisse(undefined), 'liquide');
  assert.equal(compteAncienCaisse('usdt'), 'usdt');
});

test('vente problème payée : argent en caisse, pas d\'USDT ; completed : pas d\'USDT ; tâches ignorées', () => {
  const b = base({
    transactions: [
      { id: 't1', priceDzd: 6000, amount: 20, paid: true, paidAccount: 'baridimob', status: 'problem' },
      { id: 't2', priceDzd: 8000, amount: 20, paid: true, paidAccount: 'liquide', status: 'completed' },
      { id: 't3', priceDzd: 1000, amount: 5, paid: true, paidAccount: 'avance' },
      { id: 'tx-emp-1-0', priceDzd: 999, amount: 999, paid: true },
    ],
  });
  assert.deepEqual(anciennesCaissesTheoriques(b), { liquide: 8000, baridimob: 6000, usdt: -5 });
});

test('USDT : montant DZD divisé par usdtRate ou redotpay.rate', () => {
  const b = base({
    clients: [],
    payments: [{ id: 'p1', amount: 25000, method: 'USDT' }, { id: 'p2', amount: 26000, account: 'usdt', usdtRate: 260 }],
    globalConfig: { redotpay: { rate: 250 } },
  });
  assert.equal(anciennesCaissesTheoriques(b).usdt, 200);
  assert.equal(tauxRedotpay({}), 250);
  assert.equal(tauxRedotpay({ globalConfig: { redotpay: { rate: 0 } } }), 250);
});

test('salaires : jamais comptés deux fois (frais lié) ; non payés ignorés ; studio compté', () => {
  const b = base({
    clients: [],
    expenses: [{ id: 'exp_pay_pp1', amount: 40000, account: 'liquide' }],
    employeePayments: [
      { id: 'pp1', amount: 40000, paid: true, method: 'liquide' },
      { id: 'pp2', amount: 10000, paid: true, method: 'virement' },
      { id: 'pp3', amount: 5000, paid: false, method: 'liquide' },
    ],
    globalConfig: { ext: { studioBookings: [{ id: 'stu_1', payments: [{ amount: 3000, account: 'baridimob', date: '2026-12-01' }] }] } },
  });
  assert.deepEqual(anciennesCaissesTheoriques(b), { liquide: -40000, baridimob: -7000, usdt: 0 });
});

test('ajustements manuels ajoutés au théorique', () => {
  const b = base({ clients: [], manualBalances: { liquide: 500, baridimob: '-200', usdt: 1.5 } });
  assert.deepEqual(anciennesCaisses(b), { liquide: 500, baridimob: -200, usdt: 1.5 });
});

test('nouveau départ (ledgerStart) : ouverture + seules les lignes inLedger', () => {
  const at = Date.UTC(2026, 11, 10, 9);
  const inL = fabriquerInLedger({ date: '2026-12-01', at, atDay: '2026-12-10' });
  assert.equal(inL({ date: '2026-12-05', createdAt: at - 1 }), true);
  assert.equal(inL({ date: '2026-11-30', createdAt: at - 1 }), false);
  assert.equal(inL({ date: '2026-11-30', createdAt: at + 1 }), true);
  assert.equal(inL({ date: '2026-12-15', createdAt: at - 1 }), false);
  const b = base({
    clients: [],
    payments: [
      { id: 'p1', amount: 1000, method: 'Cash', date: '2026-12-05', createdAt: at - 1 },
      { id: 'p2', amount: 7000, method: 'Cash', date: '2026-11-30', createdAt: at - 1 },
    ],
    globalConfig: { ext: { ledgerStart: { date: '2026-12-01', at, atDay: '2026-12-10', opening: { liquide: 500, baridimob: -100, usdt: 2 } } } },
  });
  assert.deepEqual(anciennesCaissesTheoriques(b), { liquide: 1500, baridimob: -100, usdt: 2 });
});

test('anciennesDettes : formule §3.1 (avance, problème, sponsors ouverts, studio)', () => {
  const b = nettoyer({
    clients: [{ id: 'c1' }],
    transactions: [
      { id: 't1', clientId: 'c1', priceDzd: 30000, paid: false },
      { id: 't2', clientId: 'c1', priceDzd: 10000, paid: true, paidAccount: 'liquide' },
      { id: 't3', clientId: 'c1', priceDzd: 8000, paid: true, paidAccount: 'avance' },
      { id: 't4', clientId: 'c1', priceDzd: 4000, paid: false, status: 'problem' },
      { id: 'tx-os-os_2', clientId: 'c1', priceDzd: 0, paid: false },
    ],
    payments: [{ id: 'p1', clientId: 'c1', amount: 12000 }],
    openSponsorDays: [{ id: 'osd_os_1_20261201', clientId: 'c1', sponsorId: 'os_1', dzd: 2000 }, { id: 'osd_os_2_20261201', clientId: 'c1', sponsorId: 'os_2', dzd: 9999 }],
    studioSiteLinks: [{ id: 'sso_1', clientId: 'c1', charge: 1500 }],
  }, 'A').base;
  assert.equal(anciennesDettes(b).get('c1'), 30000 + 8000 - 12000 + 2000 + 1500);
});

test('robuste : base vide ou incomplète', () => {
  assert.deepEqual(anciennesCaisses({}), { liquide: 0, baridimob: 0, usdt: 0 });
  assert.deepEqual(anciennesCaisses(undefined), { liquide: 0, baridimob: 0, usdt: 0 });
});
