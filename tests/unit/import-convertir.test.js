import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nettoyer } from '../../src/import/nettoyer.js';
import {
  convertir, executantDepuisNom, executantAncien, employeAncien, categorieAncienne, hex16, baremeValide,
  ID_CLIENT_INCONNU, ID_CLIENT_COMPTOIR, CREE_LE_INCONNU,
} from '../../src/import/convertir.js';
import { soldeClient } from '../../src/core/debts.js';
import { msDe } from '../../src/core/dates.js';

const NOW = Date.UTC(2026, 11, 17, 9); // 17/12/2026 10:00 à Alger
const UID = 'uid_admin_test';
const conv = (d, fmt = 'B') => convertir(nettoyer(d, fmt).base, { now: NOW, uid: UID });
const parId = (l) => Object.fromEntries(l.map((d) => [d.id, d]));

test('executantDepuisNom : mots entiers, accents et casse ignorés', () => {
  assert.equal(executantDepuisNom('Douaa'), 'douaa');
  assert.equal(executantDepuisNom('ali harhouz'), 'ali');
  assert.equal(executantDepuisNom('Harhouz Ali'), 'ali');
  assert.equal(executantDepuisNom('DOUA B.'), 'douaa');
  assert.equal(executantDepuisNom('Rima'), 'ryma');
  assert.equal(executantDepuisNom('wissam'), 'wissem');
  assert.equal(executantDepuisNom('Admin'), 'dirigeant');
  assert.equal(executantDepuisNom('Hichem'), 'dirigeant');
  assert.equal(executantDepuisNom('Karima'), null);
  assert.equal(executantDepuisNom(''), null);
  assert.equal(executantDepuisNom(null), null);
});

test('executantAncien : employeeId, puis launchedByName, employeeName, handledByName ; sinon inconnu', () => {
  const m = new Map([['emp_1', 'douaa'], ['emp_2', 'emp_2']]);
  assert.equal(executantAncien({ employeeId: 'emp_1', launchedByName: 'Ryma' }, m), 'douaa');
  assert.equal(executantAncien({ employeeId: 'emp_2', launchedByName: 'Ryma' }, m), 'ryma');
  assert.equal(executantAncien({ employeeName: 'Wissem' }, m), 'wissem');
  assert.equal(executantAncien({ handledByName: 'Admin' }, m), 'dirigeant');
  assert.equal(executantAncien({ launchedById: null, launchedByName: 'Admin' }, m), 'dirigeant');
  assert.equal(executantAncien({ employeeName: 'Yanis' }, m), 'inconnu');
  assert.equal(executantAncien(null), 'inconnu');
  assert.equal(employeAncien('emp_1', m), 'douaa');
  assert.equal(employeAncien('ryma'), 'ryma');
  assert.equal(employeAncien('emp_x', m), null);
  assert.equal(employeAncien('', m), null);
});

test('categorieAncienne', () => {
  assert.equal(categorieAncienne('Loyer'), 'loyer');
  assert.equal(categorieAncienne('Téléphone'), 'internet_telephone');
  assert.equal(categorieAncienne('INTERNET'), 'internet_telephone');
  assert.equal(categorieAncienne('Taxi'), 'transport');
  assert.equal(categorieAncienne('Matériel'), 'materiel');
  assert.equal(categorieAncienne('Pub interne'), 'pub_interne');
  assert.equal(categorieAncienne('Salaire'), 'autre');
  assert.equal(categorieAncienne(undefined), 'autre');
});

test('hex16 déterministe', () => {
  assert.equal(hex16('client disparu'), hex16('client disparu'));
  assert.match(hex16('x'), /^[0-9a-f]{16}$/);
  assert.notEqual(hex16('a'), hex16('b'));
});

test('client : champs complets, clientMeta, alignement du solde d\'ouverture', () => {
  const { collections } = conv({
    clients: [{ id: 'c1', name: '  Atelier  Test ', phone: '0555 12 34 56', social: { instagram: ['@atelier.test'] }, notes: 'a', debtNote: 'b', unpaid: 12000.4, debtStartDate: '2026-12-01', studio: 1, createdAt: NOW - 1e9 }],
    transactions: [{ id: 'tx1', clientId: 'c1', priceDzd: 30000, amount: 100, paid: false, date: '2026-12-10', buyRate: 250 }],
    payments: [{ id: 'p1', clientId: 'c1', amount: 20000, method: 'Cash', date: '2026-12-11' }],
    globalConfig: { ext: { clientMeta: { c1: { creditLimit: 50000, promiseDate: '2026-12-20', promiseAmount: 15000.6, lastReminder: '2026-12-14T09:00:00.000Z' } } } },
  });
  const c = collections.clients[0];
  assert.deepEqual(c, {
    id: 'c1', nom: 'Atelier  Test', nomRecherche: 'atelier test', telephone: '0555 12 34 56', telKey: '555123456',
    instagram: 'atelier.test', notes: 'a\nb', studio: true, archive: false,
    soldeOuvertureDzd: 12000 - (30000 - 20000), soldeDzd: 12000, detteDepuis: '2026-12-01', creditMaxDzd: 50000,
    promesse: { date: '2026-12-20', montantDzd: 15001 }, derniereRelance: '2026-12-14',
    source: 'import', createdAt: NOW - 1e9, createdBy: UID, updatedAt: NOW, updatedBy: UID,
  });
  assert.equal(soldeClient(c, collections.operations, collections.ventes, collections.encaissements), 12000);
});

test('client sans debtStartDate en dette → detteDepuis = jour de l\'import ; avance → null', () => {
  const { collections } = conv({ clients: [{ id: 'c1', name: 'A', unpaid: 100 }, { id: 'c2', name: 'B', unpaid: -100, debtStartDate: '2026-01-01' }] });
  const c = parId(collections.clients);
  assert.equal(c.c1.detteDepuis, '2026-12-17');
  assert.equal(c.c2.detteDepuis, null);
  assert.equal(c.c1.createdAt, CREE_LE_INCONNU); // déterministe (relance idempotente)
});

test('opérations : statuts, dateExecution, stockUsd, taux, durée, ancien, verifs à null', () => {
  const { collections } = conv({
    clients: [{ id: 'c1', name: 'A' }],
    offers: [{ id: 'o1', name: 'Pack', priceDzd: 1, costPerUnit: 1, duration: '7' }],
    transactions: [
      { id: 'tx_fini', clientId: 'c1', offerId: 'o1', offerName: 'Pack', priceDzd: 30000, amount: 100.25, paid: false, status: 'active', date: '2026-12-01', customDurationDays: 7, buyRate: 250.555, createdAt: msDe('2026-12-01', '10:00'), completedAt: msDe('2026-12-01', '11:00'), employeeName: 'Douaa' },
      { id: 'tx_encours', clientId: 'c1', priceDzd: 1000, amount: 5, date: '2026-12-11', duration: '7', createdAt: msDe('2026-12-11', '10:00') },
      { id: 'tx_pb', clientId: 'c1', priceDzd: 2000, amount: 5, status: 'problem', date: '2026-12-15' },
      { id: 'tx_old', clientId: 'c1', priceDzd: 8000, amount: 20, status: 'completed', date: '2024-04-05', offerId: null },
    ],
    todoTransactions: [
      { id: 'todo_1', clientId: 'c1', priceDzd: 5000, amount: 10, status: 'pending', date: '2026-12-16', createdAt: msDe('2026-12-16', '09:00') },
      { id: 'todo_ocr', clientId: 'c1', priceDzd: 4000, amount: 1, status: 'completed', date: '2026-12-16' },
    ],
    globalConfig: { rates: { buy: 255 }, ext: { legacyBuyRate: 240 } },
  });
  const o = parId(collections.operations);
  assert.equal(o.tx_fini.statut, 'termine');
  assert.equal(o.tx_fini.termineLe, NOW);
  assert.equal(o.tx_fini.dateExecution, msDe('2026-12-01', '11:00'));
  assert.equal(o.tx_fini.jourExecution, '2026-12-01');
  assert.equal(o.tx_fini.commandeLe, msDe('2026-12-01', '10:00'));
  assert.equal(o.tx_fini.budgetUsdCents, 10025);
  assert.equal(o.tx_fini.tauxAchat, 250.56);
  assert.equal(o.tx_fini.offreId, 'o1');
  assert.equal(o.tx_fini.executePar, 'douaa');
  assert.equal(o.tx_fini.enregistrePar, UID);
  assert.equal(o.tx_fini.stockUsd, true);
  assert.equal(o.tx_fini.verifiePar, null);
  assert.equal(o.tx_fini.plateforme, 'meta');
  assert.deepEqual(o.tx_fini.ancien, { id: 'tx_fini', collection: 'transactions', status: 'active', paid: false, paidAccount: null, employeeName: 'Douaa' });
  // 11 + 7 − 1 = 17 : se termine aujourd'hui → encore lancé (décision D3)
  assert.equal(o.tx_encours.statut, 'lance');
  assert.equal(o.tx_encours.tauxAchat, 240); // legacyBuyRate
  assert.equal(o.tx_encours.executePar, 'inconnu');
  assert.equal(o.tx_pb.statut, 'probleme');
  assert.equal(o.tx_pb.nbErreurs, 1);
  assert.equal(o.tx_pb.erreur.motif, 'Importé : problème');
  assert.equal(o.tx_old.stockUsd, false);
  assert.equal(o.tx_old.statut, 'termine');
  assert.equal(o.tx_old.dureeJours, 7);
  assert.equal(o.todo_1.statut, 'en_attente');
  assert.equal(o.todo_1.dateExecution, null);
  assert.equal(o.todo_1.jourExecution, null);
  assert.equal(o.todo_1.commandeLe, msDe('2026-12-16', '09:00'));
  assert.equal(o.todo_ocr.statut, 'lance');
  for (const op of collections.operations) {
    for (const k of ['clientId', 'clientNom', 'offreId', 'libelle', 'plateforme', 'comptePubId', 'prixDzd', 'budgetUsdCents',
      'tauxAchat', 'dureeJours', 'date', 'commandeLe', 'statut', 'executePar', 'enregistrePar', 'dateExecution',
      'jourExecution', 'verifiePar', 'verifieParUid', 'verifieLe', 'erreur', 'nbErreurs', 'termineLe', 'stockUsd', 'note',
      'source', 'createdAt', 'createdBy', 'updatedAt', 'updatedBy']) assert.ok(k in op && op[k] !== undefined, `${op.id}.${k}`);
    assert.ok(Number.isSafeInteger(op.prixDzd) && Number.isSafeInteger(op.budgetUsdCents) && Number.isSafeInteger(op.createdAt));
  }
});

test('vente payée → encaissement enc_{id} (y compris en problème, D1) ; avance → rien ; usdt → cents', () => {
  const { collections } = conv({
    clients: [{ id: 'c1', name: 'A' }],
    transactions: [
      { id: 't1', clientId: 'c1', priceDzd: 30000, paid: true, paidAccount: 'ccp', date: '2026-12-01' },
      { id: 't2', clientId: 'c1', priceDzd: 6000, paid: true, paidAccount: 'baridimob', status: 'problem', date: '2026-12-02' },
      { id: 't3', clientId: 'c1', priceDzd: 8000, paid: true, paidAccount: 'avance', date: '2026-12-03' },
      { id: 't4', clientId: 'c1', priceDzd: 26000, paid: true, paidAccount: 'usdt', usdtRate: 260, date: '2026-12-04' },
      { id: 't5', clientId: 'c1', priceDzd: 25000, paid: true, paidAccount: 'usdt', date: '2026-12-04' },
      { id: 't6', clientId: 'c1', priceDzd: 1000, paid: true, date: '2026-12-04' },
    ],
    globalConfig: { redotpay: { rate: 250 } },
  });
  const e = parId(collections.encaissements);
  assert.deepEqual(Object.keys(e).sort(), ['enc_t1', 'enc_t2', 'enc_t4', 'enc_t5', 'enc_t6']);
  assert.equal(e.enc_t1.caisse, 'baridimob');
  assert.equal(e.enc_t1.operationId, 't1');
  assert.equal(e.enc_t2.montantDzd, 6000);
  assert.equal(e.enc_t4.montantUsdCents, 10000);
  assert.equal(e.enc_t5.montantUsdCents, 10000);
  assert.equal(e.enc_t6.caisse, 'liquide');
  assert.equal(e.enc_t6.montantUsdCents, 0);
  // problème payé → avance du client
  const c = collections.clients[0];
  assert.equal(soldeClient(c, collections.operations, collections.ventes, collections.encaissements), 0);
});

test('tx-emp-* → tachesPerf tp_{id}, jamais une opération', () => {
  const { collections } = conv({
    clients: [],
    employees: [{ id: 'emp_1', name: 'Wissem' }],
    transactions: [{ id: 'tx-emp-1765000000000-0', date: '2026-12-01', employeeId: 'emp_1', createdAt: 1765000000000 }],
  });
  assert.equal(collections.operations.length, 0);
  assert.deepEqual(collections.tachesPerf.map((t) => [t.id, t.employeId, t.nombre, t.date]), [['tp_tx-emp-1765000000000-0', 'wissem', 1, '2026-12-01']]);
});

test('client introuvable : rattaché par nom, sinon créé cli_imp_…, sinon cli_inconnu (signalés)', () => {
  const { collections, rapport } = conv({
    clients: [{ id: 'c1', name: 'Atelier Rose' }],
    transactions: [
      { id: 't1', clientId: 'disparu', clientName: 'ATELIER ROSE', priceDzd: 1000, date: '2026-12-01' },
      { id: 't2', clientId: 'disparu2', clientName: 'Client Effacé', priceDzd: 2000, date: '2026-12-01' },
      { id: 't3', clientName: 'Client Effacé', priceDzd: 500, date: '2026-12-01' },
      { id: 't4', priceDzd: 700, date: '2026-12-01' },
    ],
  });
  const o = parId(collections.operations);
  assert.equal(o.t1.clientId, 'c1');
  const cree = 'cli_imp_' + hex16('client efface');
  assert.equal(o.t2.clientId, cree);
  assert.equal(o.t3.clientId, cree);
  assert.equal(o.t4.clientId, ID_CLIENT_INCONNU);
  const cl = parId(collections.clients);
  assert.equal(cl[cree].nom, 'Client Effacé');
  // un client créé n'avait plus de dette dans l'ancien CRM : solde 0, aligné
  assert.equal(cl[cree].soldeDzd, 0);
  assert.equal(soldeClient(cl[cree], collections.operations, collections.ventes, collections.encaissements), 0);
  assert.ok(rapport.avertissements.filter((a) => a.code === 'client_cree').length >= 3);
});

test('paiements : montant ≤ 0 ignoré, caisse déduite, note avec moyen, usdt en cents', () => {
  const { collections, rapport } = conv({
    clients: [{ id: 'c1', name: 'A' }],
    payments: [
      { id: 'p1', clientId: 'c1', amount: 10000, method: 'CCP', note: 'acompte', date: '2026-12-01' },
      { id: 'p2', clientId: 'c1', amount: 0, method: 'Cash' },
      { id: 'p3', clientId: 'c1', amount: -50, method: 'Cash' },
      { id: 'p4', clientId: 'c1', amount: 5000, method: 'RedotPay', date: '2026-12-01' },
      { id: 'p5', clientId: 'c1', amount: 1500.5, method: 'Cash', date: '2026-12-01' },
    ],
  });
  const e = parId(collections.encaissements);
  assert.deepEqual(Object.keys(e).sort(), ['p1', 'p4', 'p5']);
  assert.equal(e.p1.caisse, 'baridimob');
  assert.equal(e.p1.note, 'acompte · CCP');
  assert.equal(e.p4.caisse, 'usdt');
  assert.equal(e.p4.montantUsdCents, 2000);
  assert.equal(e.p5.montantDzd, 1501);
  assert.equal(rapport.ignores.filter((i) => i.raison === 'montant_invalide').length, 2);
});

test('frais : exp_pay_ lié à une paie payée ignoré, usdt sans dollars → liquide, catégories', () => {
  const { collections, rapport } = conv({
    clients: [],
    expenses: [
      { id: 'exp_pay_pp1', amount: 40000, date: '2026-12-05', category: 'Salaires' },
      { id: 'exp_pay_orphelin', amount: 1000, date: '2026-12-05', category: 'Salaires' },
      { id: 'exp_2', amount: 3000, account: 'usdt', date: '2026-12-06', category: 'Internet' },
      { id: 'exp_3', amount: 2500, account: 'usdt', usdtRate: 250, date: '2026-12-06', category: 'pub' },
      { id: 'exp_4', amount: 0, date: '2026-12-06' },
    ],
    employeePayments: [{ id: 'pp1', employeeId: 'e', amount: 40000, paid: true, date: '2026-12-05' }],
  });
  const d = parId(collections.depenses);
  assert.equal(d.exp_pay_pp1, undefined);
  assert.ok(d.pp1);
  assert.ok(d.exp_pay_orphelin, 'frais lié à une paie absente : gardé');
  assert.equal(d.exp_2.caisse, 'liquide');
  assert.equal(d.exp_2.categorie, 'internet_telephone');
  assert.equal(d.exp_3.caisse, 'usdt');
  assert.equal(d.exp_3.montantUsdCents, 1000);
  assert.equal(d.exp_3.categorie, 'pub_interne');
  assert.ok(rapport.avertissements.some((a) => a.code === 'frais_usdt_converti' && a.id === 'exp_2'));
  assert.ok(rapport.ignores.some((i) => i.raison === 'frais_paie_lie'));
});

test('dépenses USDT : cents, coût DZD, date du mois', () => {
  const { collections } = conv({
    clients: [],
    usdtExpenses: [
      { id: 'u1', amount: 25, month: '2026-11', buyRate: 255, costDzd: 6375, note: 'Abonnement' },
      { id: 'u2', amount: 10, date: '2026-12-02', note: 'pub interne' },
    ],
    globalConfig: { ext: { legacyBuyRate: 250 } },
  });
  const d = parId(collections.depenses);
  assert.deepEqual([d.u1.date, d.u1.montantUsdCents, d.u1.montantDzd, d.u1.caisse, d.u1.categorie], ['2026-11-01', 2500, 6375, 'usdt', 'autre']);
  assert.deepEqual([d.u2.date, d.u2.montantDzd, d.u2.categorie], ['2026-12-02', 2500, 'pub_interne']);
});

test('achats USD : total corrigé, taux impossible signalé, caisse', () => {
  const { collections, rapport } = conv({
    clients: [],
    usdPurchases: [
      { id: 'a1', amount: 500, rate: 255, totalDzd: 127500, dzdAccount: 'baridimob', date: '2026-12-01', source: 'Fournisseur' },
      { id: 'a2', amount: 100, rate: 250, totalDzd: 20000, date: '2026-12-01' },
      { id: 'a3', amount: 100, rate: 2500, totalDzd: 25000, date: '2026-12-01' },
      { id: 'a4', amount: 0, rate: 250, date: '2026-12-01' },
    ],
  });
  const a = parId(collections.achatsUsd);
  assert.deepEqual([a.a1.usdCents, a.a1.taux, a.a1.totalDzd, a.a1.caisseDzd, a.a1.fournisseur], [50000, 255, 127500, 'baridimob', 'Fournisseur']);
  assert.equal(a.a2.totalDzd, 25000);
  assert.equal(a.a2.caisseDzd, 'liquide');
  assert.ok(a.a3.taux > 0 && a.a3.taux <= 1000);
  assert.equal(a.a4, undefined);
  const codes = rapport.avertissements.map((x) => `${x.code}:${x.id}`);
  assert.ok(codes.includes('achat_total_corrige:a2'));
  assert.ok(codes.includes('taux_impossible:a3'));
});

test('employés, contrats, avances, paie, absences', () => {
  const { collections, rapport } = conv({
    clients: [],
    employees: [
      { id: 'emp_d', name: 'Douaa', salary: 40000, managerId: 'emp_r' },
      { id: 'emp_r', name: 'Ryma', salary: 45000 },
      { id: 'emp_y', name: 'Yanis', salary: 30000, active: false },
    ],
    employeePayments: [
      { id: 'pp1', employeeId: 'emp_d', amount: 40000, paid: true, type: 'salaire', period: '2026-11', method: 'ccp', date: '2026-12-05' },
      { id: 'pp2', employeeId: 'emp_r', amount: 3000, paid: true, type: 'frais', date: '2026-12-06' },
      { id: 'pp3', employeeId: 'emp_d', amount: 30000, paid: true, type: 'autre', note: 'avance adv-1', date: '2026-12-01' },
      { id: 'pp4', employeeId: 'emp_d', amount: 1000, paid: false, date: '2026-12-01' },
      { id: 'pp5', employeeId: 'emp_y', amount: 500, paid: true, method: 'usdt', date: '2026-12-02' },
    ],
    absences: [{ id: 'abs1', employeeId: 'emp_d', date: '2026-12-09' }, { id: 'abs2', employeeId: 'emp_d', date: '2026-12-09' }],
    globalConfig: { redotpay: { rate: 250 }, ext: {
      goals: { emp_d: 120 }, absenceMeta: { abs1: { justified: true } },
      advances: [{ id: 'adv-1', employeeId: 'emp_d', amount: 30000, months: 3, startMonth: '2026-12' }],
    } },
  });
  const e = parId(collections.employes);
  assert.deepEqual(Object.keys(e).sort(), ['dirigeant', 'douaa', 'emp_y', 'ryma']);
  assert.equal(e.douaa.chefId, 'ryma');
  assert.equal(e.douaa.objectifMensuel, 120);
  assert.equal(e.emp_y.actif, false);
  assert.equal(e.dirigeant.sansPrime, true);
  assert.equal(parId(collections.contratsPaie).douaa.salaireBaseDzd, 40000);
  assert.deepEqual(collections.avancesSalaire.map((a) => [a.id, a.employeId, a.montantDzd, a.mois, a.debut]), [['adv-1', 'douaa', 30000, 3, '2026-12']]);
  const d = parId(collections.depenses);
  assert.deepEqual([d.pp1.categorie, d.pp1.periode, d.pp1.caisse, d.pp1.employeId], ['salaire', '2026-11', 'baridimob', 'douaa']);
  assert.deepEqual([d.pp2.categorie, d.pp2.employeId], ['autre', 'ryma']);
  assert.deepEqual([d.pp3.categorie, d.pp3.avanceId, d.pp3.periode], ['avance_salaire', 'adv-1', '2026-12']);
  assert.equal(d.pp4, undefined);
  assert.equal(d.pp5.montantUsdCents, 200);
  assert.ok(rapport.ignores.some((i) => i.id === 'pp4' && i.raison === 'paie_planifiee'));
  assert.deepEqual(collections.absences.map((a) => [a.id, a.justifiee]), [['douaa_2026-12-09', true]]);
  assert.ok(rapport.ignores.some((i) => i.id === 'abs2' && i.raison === 'doublon_id'));
});

test('comptes pub, suivi pub, pixels', () => {
  const { collections, rapport } = conv({
    clients: [],
    adAccounts: [{ id: 'acc_1', name: 'BM', platform: 'meta', balance: 120, metaAdAccountId: 'act_1' }],
    globalConfig: { ext: { pubSuivi: {
      accounts: { acc_1: { threshold: 100, due: 85.5 }, act_2: { name: 'TT', platform: 'tiktok', threshold: 0 } },
      pixels: { a: { name: 'P', id: '1234567890', plat: 'meta' }, b: { name: 'Q', id: 'bad', plat: 'tiktok' }, c: { id: 'ABCDEF12345', plat: 'tiktok' } },
    } } },
  });
  const c = parId(collections.comptesPub);
  assert.deepEqual([c.acc_1.seuilUsdCents, c.acc_1.soldeDuUsdCents, c.acc_1.idExterne], [10000, 8550, 'act_1']);
  assert.equal(c.pub_act_2.plateforme, 'tiktok');
  assert.equal(c.pub_act_2.seuilUsdCents, null);
  assert.deepEqual(collections.pixels.map((p) => p.id).sort(), ['pix_meta_1234567890', 'pix_tiktok_ABCDEF12345']);
  assert.ok(rapport.avertissements.some((a) => a.code === 'solde_interne_ignore'));
});

test('studio et shooting : ventes + encaissements, effet nul sur la dette, client par tel ou comptoir', () => {
  const { collections } = conv({
    clients: [{ id: 'c1', name: 'A', phone: '0555 12 34 56', unpaid: 0 }],
    globalConfig: { ext: {
      studioBookings: [{ id: 'stu_1', clientName: 'A', phone: '+213555123456', kind: 'Portrait', payments: [{ amount: 3000, account: 'baridimob', date: '2026-12-07' }, { amount: 0 }] }],
      productShoots: [{ id: 'sht_1', product: 'Bougies', phone: '0600', payments: [{ amount: 4000, account: 'usdt', date: '2026-12-08' }] }],
    } },
  });
  const v = parId(collections.ventes);
  assert.equal(v.ven_stu_1_0.clientId, 'c1');
  assert.equal(v.ven_stu_1_0.type, 'studio');
  assert.equal(v.ven_stu_1_0.libelle, 'Studio — Portrait');
  assert.equal(v.ven_sht_1_0.clientId, ID_CLIENT_COMPTOIR);
  const e = parId(collections.encaissements);
  assert.equal(e.enc_stu_1_0.caisse, 'baridimob');
  assert.equal(e.enc_sht_1_0.montantUsdCents, 1600);
  for (const c of collections.clients) assert.equal(soldeClient(c, collections.operations, collections.ventes, collections.encaissements), c.soldeDzd);
  assert.equal(parId(collections.clients)[ID_CLIENT_COMPTOIR].studio, true);
});

test('réglages : taux, barème en points valide', () => {
  const { reglages } = conv({
    clients: [],
    globalConfig: { rates: { buy: 252.5, sell: 357 }, redotpay: { rate: 2500 }, ext: { primeRules: { mode: 'lead', scale: [{ min: 200, bonus: 8000 }, { min: 130, bonus: 5000 }], minPct: 40, maxPct: 90 } } },
  });
  assert.deepEqual(reglages, { tauxAchat: 252.5, tauxVente: 357, primes: { bareme: [{ min: 130, primeDzd: 5000 }, { min: 200, primeDzd: 8000 }], pctMin: 40, pctMax: 90 } });
  assert.equal(baremeValide([{ min: 150000, bonus: 5000 }]), null);
  assert.equal(baremeValide([]), null);
  assert.equal(baremeValide([{ min: 1, bonus: 1 }, { min: 1, bonus: 2 }]), null);
  assert.equal(baremeValide('x'), null);
});

test('écarts anciens, doublons de clients, totaux', () => {
  const { rapport } = conv({
    clients: [
      { id: 'c1', name: 'Rose', phone: '0555 12 34 56', unpaid: 5000 },
      { id: 'c2', name: 'rose ', unpaid: -2000 },
      { id: 'c3', name: 'Autre', phone: '+213 555 123 456', unpaid: 0 },
    ],
    transactions: [{ id: 't1', clientId: 'c1', priceDzd: 5000, date: '2026-12-01' }],
  });
  assert.deepEqual(rapport.ecartsAnciens, [{ clientId: 'c2', nom: 'rose', unpaid: -2000, recalcule: 0 }]);
  assert.deepEqual(rapport.doublonsClients, [{ ids: ['c1', 'c3'], raison: 'meme_telephone' }, { ids: ['c1', 'c2'], raison: 'meme_nom' }]);
  assert.deepEqual(rapport.totaux, { detteTotaleDzd: 5000, avancesTotalesDzd: 2000, nbClientsEnDette: 1 });
});

test('aucun mot de passe, jeton ni preuve dans les documents produits', () => {
  const { collections } = conv({
    clients: [{ id: 'c1', name: 'A', password: 'secret-fictif', passwordHash: 'h', clientToken: 't' }],
    employees: [{ id: 'e1', name: 'Douaa', password: 'secret-fictif', passwordSalt: 's' }],
  });
  const t = JSON.stringify(collections);
  assert.equal(/secret-fictif|password|clientToken/i.test(t), false);
});

test('un document pathologique n\'arrête pas la conversion', () => {
  const r = conv({
    clients: [{ id: 'c1', name: { objet: true }, unpaid: {}, social: 'x', phone: 12 }],
    transactions: [{ id: 't1', clientId: 'c1', priceDzd: -5, amount: 'x', customDurationDays: 9999, date: '2026-99-99', offerId: {}, adAccountId: [] }],
    offers: [{ id: 'o1', duration: {}, priceDzd: -1 }],
  });
  const o = r.collections.operations[0];
  assert.equal(o.prixDzd, 0);
  assert.equal(o.dureeJours, 365);
  assert.equal(r.collections.offres[0].prixDzd, 0);
  assert.ok(r.rapport.avertissements.some((a) => a.code === 'montant_invalide'));
});

test('detteDepuis sans debtStartDate : jour de updatedAt (déterministe), sinon jour de l\'import', () => {
  const { collections } = conv({ clients: [{ id: 'c1', name: 'A', unpaid: 100, updatedAt: Date.UTC(2026, 10, 30, 23, 30) }] });
  assert.equal(collections.clients[0].detteDepuis, '2026-12-01'); // heure d'Alger
});
