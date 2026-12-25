import test from 'node:test';
import assert from 'node:assert/strict';
import {
  soldeClient, soldesClients, nouveauSolde, ecartsSoldes, resteAEncaisser, ancienneteJours, tranche,
  estARelancer, clientsARelancer, controleEncaissement, historiqueClient, messageRelance,
} from '../../src/core/debts.js';
import { ErreurMetier } from '../../src/core/erreurs.js';

const NB = '\u00A0';

function leveCode(fn, code) {
  assert.throws(fn, (e) => e instanceof ErreurMetier && e.code === code && e.message === code);
}

// --- Exemple du §7.7 (et inv-rules §3.1) -----------------------------------------------------
const C = { id: 'cli_a', nom: 'Amine', soldeOuvertureDzd: 5000 };
const OPS = [
  { id: 'ope_a', clientId: 'cli_a', prixDzd: 30000, statut: 'lance', date: '2026-12-01', createdAt: 1, libelle: 'A' },
  { id: 'ope_b', clientId: 'cli_a', prixDzd: 10000, statut: 'verifie', date: '2026-12-02', createdAt: 2, libelle: 'B' },
  { id: 'ope_c', clientId: 'cli_a', prixDzd: 8000, statut: 'termine', date: '2026-12-03', createdAt: 3, libelle: 'C' },
  { id: 'ope_d', clientId: 'cli_a', prixDzd: 4000, statut: 'probleme', date: '2026-12-04', createdAt: 4, libelle: 'D' },
  { id: 'ope_x', clientId: 'cli_autre', prixDzd: 99999, statut: 'lance', date: '2026-12-01', createdAt: 1 },
];
const ENCS = [
  { id: 'enc_b', clientId: 'cli_a', montantDzd: 10000, date: '2026-12-02', createdAt: 5, operationId: 'ope_b' },
  { id: 'enc_2', clientId: 'cli_a', montantDzd: 12000, date: '2026-12-05', createdAt: 6 },
  { id: 'enc_x', clientId: 'cli_autre', montantDzd: 777, date: '2026-12-05', createdAt: 6 },
];

test('soldeClient : exemple chiffré du §7.7 = 31 000', () => {
  assert.equal(soldeClient(C, OPS, [], ENCS), 31000);
});

test('soldeClient : en_attente compte dans la dette (D11), probleme non', () => {
  const c = { id: 'c', soldeOuvertureDzd: 0 };
  assert.equal(soldeClient(c, [{ clientId: 'c', prixDzd: 1000, statut: 'en_attente' }], [], []), 1000);
  assert.equal(soldeClient(c, [{ clientId: 'c', prixDzd: 1000, statut: 'probleme' }], [], []), 0);
});

test('soldeClient : ventes ajoutées, avance (négatif), problème payé → avance (D1)', () => {
  const c = { id: 'c', soldeOuvertureDzd: -3000 };
  assert.equal(soldeClient(c, [], [{ clientId: 'c', prixDzd: 10000 }], []), 7000); // inv-rules §3.3
  // opération payée puis passée en problème : le client a une avance
  const ops = [{ clientId: 'c', prixDzd: 5000, statut: 'probleme' }];
  const encs = [{ clientId: 'c', montantDzd: 5000 }];
  assert.equal(soldeClient({ id: 'c', soldeOuvertureDzd: 0 }, ops, [], encs), -5000);
});

test('soldeClient : paiement supérieur à la dette → avance (inv-rules §3.2)', () => {
  const c = { id: 'c', soldeOuvertureDzd: 20000 };
  assert.equal(soldeClient(c, [], [], [{ clientId: 'c', montantDzd: 25000 }]), -5000);
});

test('soldeClient : montants imparfaits comptent pour 0 (NaN, flottant, chaîne, null)', () => {
  const c = { id: 'c', soldeOuvertureDzd: '5000' };
  const ops = [
    { clientId: 'c', prixDzd: NaN, statut: 'lance' },
    { clientId: 'c', prixDzd: 12.5, statut: 'lance' },
    { clientId: 'c', prixDzd: '300', statut: 'lance' },
    { clientId: 'c', prixDzd: 100, statut: 'lance' },
  ];
  assert.equal(soldeClient(c, ops, [{ clientId: 'c', prixDzd: null }], [{ clientId: 'c', montantDzd: Infinity }]), 100);
});

test('soldeClient : client nul, listes absentes', () => {
  assert.equal(soldeClient(null, OPS, [], ENCS), 0);
  assert.equal(soldeClient({ id: 'c', soldeOuvertureDzd: 42 }, null, undefined, null), 42);
  assert.equal(soldeClient({ id: 'c' }, [null, undefined], [null], [null]), 0);
});

test('soldeClient : ne modifie pas ses arguments', () => {
  const avant = JSON.stringify([C, OPS, ENCS]);
  soldeClient(C, OPS, [], ENCS);
  historiqueClient(C, OPS, [], ENCS);
  soldesClients([C], OPS, [], ENCS);
  assert.equal(JSON.stringify([C, OPS, ENCS]), avant);
});

test('soldesClients = soldeClient pour chaque client (propriété)', () => {
  const clients = [C, { id: 'cli_autre', soldeOuvertureDzd: -100 }, { id: 'cli_vide', soldeOuvertureDzd: 0 }];
  const ventes = [{ clientId: 'cli_vide', prixDzd: 2500 }, { clientId: 'cli_inconnu', prixDzd: 1 }];
  const m = soldesClients(clients, OPS, ventes, ENCS);
  assert.ok(m instanceof Map);
  assert.equal(m.size, 3);
  for (const c of clients) assert.equal(m.get(c.id), soldeClient(c, OPS, ventes, ENCS));
  assert.equal(m.get('cli_a'), 31000);
  assert.equal(m.get('cli_autre'), -100 + 99999 - 777);
  assert.equal(m.get('cli_vide'), 2500);
  assert.equal(m.has('cli_inconnu'), false);
});

test('propriété : solde = ouverture + dû − encaissé sur données aléatoires', () => {
  let graine = 12345;
  const alea = (n) => { graine = (graine * 1103515245 + 12345) % 2147483648; return graine % n; };
  const statuts = ['en_attente', 'lance', 'verifie', 'probleme', 'termine'];
  const clients = Array.from({ length: 8 }, (_, i) => ({ id: `c${i}`, soldeOuvertureDzd: alea(20001) - 10000 }));
  const ops = Array.from({ length: 200 }, (_, i) => ({
    id: `o${i}`, clientId: `c${alea(8)}`, prixDzd: alea(50000), statut: statuts[alea(5)],
    date: `2026-12-${String(1 + alea(28)).padStart(2, '0')}`, createdAt: alea(1e6),
  }));
  const ventes = Array.from({ length: 50 }, (_, i) => ({
    id: `v${i}`, clientId: `c${alea(8)}`, prixDzd: 1 + alea(9000), date: '2026-12-10', createdAt: alea(1e6),
  }));
  const encs = Array.from({ length: 120 }, (_, i) => ({
    id: `e${i}`, clientId: `c${alea(8)}`, montantDzd: 1 + alea(40000), date: '2026-12-11', createdAt: alea(1e6),
  }));
  const m = soldesClients(clients, ops, ventes, encs);
  for (const c of clients) {
    const du = ops.filter((o) => o.clientId === c.id && o.statut !== 'probleme').reduce((s, o) => s + o.prixDzd, 0)
      + ventes.filter((v) => v.clientId === c.id).reduce((s, v) => s + v.prixDzd, 0);
    const encaisse = encs.filter((e) => e.clientId === c.id).reduce((s, e) => s + e.montantDzd, 0);
    const attendu = c.soldeOuvertureDzd + du - encaisse;
    assert.equal(soldeClient(c, ops, ventes, encs), attendu);
    assert.equal(m.get(c.id), attendu);
    const h = historiqueClient(c, ops, ventes, encs);
    assert.equal(h.at(-1)?.soldeDzd ?? 0, attendu);
    // Σ débits − Σ crédits = solde final
    assert.equal(h.reduce((s, l) => s + l.debitDzd - l.creditDzd, 0), attendu);
  }
});

// --- nouveauSolde ------------------------------------------------------------------------------
test('nouveauSolde : exemple du §7.7 (0 → 20 000 → −5 000)', () => {
  const a = nouveauSolde({ soldeDzd: 0, detteDepuis: null }, 20000, '2026-12-17');
  assert.deepEqual(a, { soldeDzd: 20000, detteDepuis: '2026-12-17' });
  const b = nouveauSolde(a, -25000, '2026-12-18');
  assert.deepEqual(b, { soldeDzd: -5000, detteDepuis: null });
});

test('nouveauSolde : la date de début ne change pas tant que la dette reste > 0', () => {
  assert.deepEqual(nouveauSolde({ soldeDzd: 10000, detteDepuis: '2026-11-01' }, 5000, '2026-12-17'),
    { soldeDzd: 15000, detteDepuis: '2026-11-01' });
  assert.deepEqual(nouveauSolde({ soldeDzd: 10000, detteDepuis: '2026-11-01' }, -4000, '2026-12-17'),
    { soldeDzd: 6000, detteDepuis: '2026-11-01' });
});

test('nouveauSolde : paiement partiel, solde exactement 0, avance puis dette', () => {
  assert.deepEqual(nouveauSolde({ soldeDzd: 10000, detteDepuis: '2026-11-01' }, -10000, '2026-12-17'),
    { soldeDzd: 0, detteDepuis: null });
  // avance −3 000, vente 10 000 payée avec l'avance → reste 7 000 en dette (inv-rules §3.3)
  assert.deepEqual(nouveauSolde({ soldeDzd: -3000, detteDepuis: null }, 10000, '2026-12-17'),
    { soldeDzd: 7000, detteDepuis: '2026-12-17' });
  // avance qui absorbe entièrement le prix : pas de dette
  assert.deepEqual(nouveauSolde({ soldeDzd: -10000, detteDepuis: null }, 8000, '2026-12-17'),
    { soldeDzd: -2000, detteDepuis: null });
  // de 0 à 0 (delta nul)
  assert.deepEqual(nouveauSolde({ soldeDzd: 0, detteDepuis: null }, 0, '2026-12-17'),
    { soldeDzd: 0, detteDepuis: null });
});

test('nouveauSolde : dette sans date de début reçoit today (réparation)', () => {
  assert.deepEqual(nouveauSolde({ soldeDzd: 500, detteDepuis: null }, 100, '2026-12-17'),
    { soldeDzd: 600, detteDepuis: '2026-12-17' });
});

test('nouveauSolde : rejette delta non entier, NaN, today invalide ; ne modifie pas le client', () => {
  const c = { soldeDzd: 100, detteDepuis: '2026-12-01' };
  leveCode(() => nouveauSolde(c, NaN, '2026-12-17'), 'montant_invalide');
  leveCode(() => nouveauSolde(c, 12.5, '2026-12-17'), 'montant_invalide');
  leveCode(() => nouveauSolde(c, '100', '2026-12-17'), 'montant_invalide');
  leveCode(() => nouveauSolde(c, undefined, '2026-12-17'), 'montant_invalide');
  leveCode(() => nouveauSolde(c, Infinity, '2026-12-17'), 'montant_invalide');
  leveCode(() => nouveauSolde(c, 10, '2026-02-30'), 'date_invalide');
  leveCode(() => nouveauSolde(c, 10, null), 'date_invalide');
  leveCode(() => nouveauSolde({ soldeDzd: Number.MAX_SAFE_INTEGER }, 1, '2026-12-17'), 'trop_grand');
  assert.deepEqual(c, { soldeDzd: 100, detteDepuis: '2026-12-01' });
});

test('nouveauSolde : cache corrompu (non entier) part de 0', () => {
  assert.deepEqual(nouveauSolde({ soldeDzd: 'abc', detteDepuis: null }, 300, '2026-12-17'),
    { soldeDzd: 300, detteDepuis: '2026-12-17' });
});

// --- ecartsSoldes ------------------------------------------------------------------------------
test('ecartsSoldes : seuls les écarts, triés par |écart| décroissant', () => {
  const clients = [
    { id: 'a', soldeDzd: 100 },
    { id: 'b', soldeDzd: 0 },
    { id: 'c', soldeDzd: 500 },
    { id: 'd', soldeDzd: -50 },
  ];
  const soldes = new Map([['a', 100], ['b', 30], ['c', -1000], ['d', 0]]);
  assert.deepEqual(ecartsSoldes(clients, soldes), [
    { clientId: 'c', stocke: 500, recalcule: -1000, ecart: 1500 },
    { clientId: 'd', stocke: -50, recalcule: 0, ecart: -50 },
    { clientId: 'b', stocke: 0, recalcule: 30, ecart: -30 },
  ]);
});

test('ecartsSoldes : cache non entier toujours signalé ; client absent de la Map → ouverture', () => {
  const r = ecartsSoldes([{ id: 'x', soldeDzd: 12.5 }, { id: 'y', soldeDzd: 'z' }, { id: 'z', soldeDzd: 7, soldeOuvertureDzd: 7 }], new Map([['x', 0], ['y', 0]]));
  assert.deepEqual(r.map((e) => e.clientId), ['x', 'y']);
  assert.equal(r[0].ecart, 0);
  assert.deepEqual(ecartsSoldes([], new Map()), []);
  assert.deepEqual(ecartsSoldes(null, null), []);
});

test('ecartsSoldes avec soldesClients : cache juste = aucun écart', () => {
  const clients = [{ ...C, soldeDzd: 31000 }];
  assert.deepEqual(ecartsSoldes(clients, soldesClients(clients, OPS, [], ENCS)), []);
  const faux = [{ ...C, soldeDzd: 30000 }];
  assert.deepEqual(ecartsSoldes(faux, soldesClients(faux, OPS, [], ENCS)),
    [{ clientId: 'cli_a', stocke: 30000, recalcule: 31000, ecart: -1000 }]);
});

// --- resteAEncaisser ---------------------------------------------------------------------------
test('resteAEncaisser : Σ soldes positifs, avances et archivés exclus', () => {
  const clients = [
    { soldeDzd: 1000 }, { soldeDzd: -5000 }, { soldeDzd: 2500, archive: false },
    { soldeDzd: 9999, archive: true }, { soldeDzd: NaN }, { soldeDzd: 0 }, null,
  ];
  assert.equal(resteAEncaisser(clients), 3500);
  assert.equal(resteAEncaisser([]), 0);
  assert.equal(resteAEncaisser(undefined), 0);
});

// --- ancienneté et tranches --------------------------------------------------------------------
test('ancienneteJours : jours depuis le début de la dette, null sans dette', () => {
  assert.equal(ancienneteJours({ soldeDzd: 100, detteDepuis: '2026-12-10' }, '2026-12-17'), 7);
  assert.equal(ancienneteJours({ soldeDzd: 100, detteDepuis: '2026-12-30' }, '2027-01-02'), 3);
  assert.equal(ancienneteJours({ soldeDzd: 100, detteDepuis: '2026-12-17' }, '2026-12-17'), 0);
  assert.equal(ancienneteJours({ soldeDzd: 100, detteDepuis: '2026-12-20' }, '2026-12-17'), 0); // futur → 0
  assert.equal(ancienneteJours({ soldeDzd: 0, detteDepuis: '2026-12-10' }, '2026-12-17'), null);
  assert.equal(ancienneteJours({ soldeDzd: -10, detteDepuis: null }, '2026-12-17'), null);
  assert.equal(ancienneteJours({ soldeDzd: 100, detteDepuis: null }, '2026-12-17'), null);
  assert.equal(ancienneteJours({ soldeDzd: 100, detteDepuis: '2026-12-10' }, 'xx'), null);
  assert.equal(ancienneteJours(null, '2026-12-17'), null);
});

test('tranche : bornes 0/7/8/30/31 (inv-rules §9)', () => {
  assert.equal(tranche(0), 'douce');
  assert.equal(tranche(7), 'douce');
  assert.equal(tranche(8), 'ferme');
  assert.equal(tranche(30), 'ferme');
  assert.equal(tranche(31), 'urgente');
  assert.equal(tranche(400), 'urgente');
  assert.equal(tranche(NaN), 'douce');
  assert.equal(tranche(null), 'douce');
});

// --- relances ----------------------------------------------------------------------------------
const T = '2026-12-17';
test('estARelancer : dette, archive, promesse, écart de relance', () => {
  const base = { soldeDzd: 1000, archive: false, promesse: null, derniereRelance: null };
  assert.equal(estARelancer(base, T, 3), true);
  assert.equal(estARelancer({ ...base, soldeDzd: 0 }, T, 3), false);
  assert.equal(estARelancer({ ...base, soldeDzd: -10 }, T, 3), false);
  assert.equal(estARelancer({ ...base, archive: true }, T, 3), false);
  // promesse en cours (aujourd'hui ou plus tard) → non ; dépassée → oui
  assert.equal(estARelancer({ ...base, promesse: { date: T, montantDzd: 500 } }, T, 3), false);
  assert.equal(estARelancer({ ...base, promesse: { date: '2026-12-20', montantDzd: 500 } }, T, 3), false);
  assert.equal(estARelancer({ ...base, promesse: { date: '2026-12-16', montantDzd: 500 } }, T, 3), true);
  // relance il y a 2 jours (< 3) → non ; 3 jours → oui
  assert.equal(estARelancer({ ...base, derniereRelance: '2026-12-15' }, T, 3), false);
  assert.equal(estARelancer({ ...base, derniereRelance: '2026-12-14' }, T, 3), true);
  assert.equal(estARelancer({ ...base, derniereRelance: T }, T, 0), true);
  assert.equal(estARelancer({ ...base, derniereRelance: '2026-12-31' }, T, 3), false); // relance future
  // écart illisible → défaut 3
  assert.equal(estARelancer({ ...base, derniereRelance: '2026-12-15' }, T, undefined), false);
  assert.equal(estARelancer(null, T, 3), false);
  assert.equal(estARelancer(base, 'pas-un-jour', 3), false);
});

test('clientsARelancer : tri, tranche, promesse dépassée, plafond', () => {
  const clients = [
    { id: '1', nom: 'Zoé', soldeDzd: 5000, detteDepuis: '2026-12-15', promesse: null, derniereRelance: null, creditMaxDzd: null },
    { id: '2', nom: 'Ali', soldeDzd: 5000, detteDepuis: '2026-11-01', promesse: { date: '2026-12-10', montantDzd: 1000 }, creditMaxDzd: 4000 },
    { id: '3', nom: 'Bob', soldeDzd: 90000, detteDepuis: '2026-12-01', creditMaxDzd: 90000 },
    { id: '4', nom: 'Archivé', soldeDzd: 99999, archive: true, detteDepuis: '2026-01-01' },
    { id: '5', nom: 'Promis', soldeDzd: 99999, promesse: { date: '2026-12-25', montantDzd: 1 } },
    { id: '6', nom: 'Avance', soldeDzd: -100 },
    { id: '7', nom: 'Sans date', soldeDzd: 100, detteDepuis: null, creditMaxDzd: 0 },
  ];
  const r = clientsARelancer(clients, T, 3);
  assert.deepEqual(r.map((x) => x.client.id), ['3', '2', '1', '7']);
  assert.deepEqual(r.map((x) => x.tranche), ['ferme', 'urgente', 'douce', 'douce']);
  assert.deepEqual(r.map((x) => x.jours), [16, 46, 2, null]);
  assert.deepEqual(r.map((x) => x.promesseDepassee), [false, true, false, false]);
  assert.deepEqual(r.map((x) => x.plafondDepasse), [false, true, false, false]);
  assert.equal(r[0].soldeDzd, 90000);
  assert.equal(r[0].client, clients[2]);
});

// --- controleEncaissement ----------------------------------------------------------------------
test('controleEncaissement : paiement partiel, exact, supérieur, avance', () => {
  assert.deepEqual(controleEncaissement({ soldeDzd: 20000 }, 5000), { confirmations: [], avanceDzd: 0 });
  assert.deepEqual(controleEncaissement({ soldeDzd: 20000 }, 20000), { confirmations: [], avanceDzd: 0 });
  // inv-rules §3.2 : dette 20 000, paiement 25 000 → confirmation, avance 5 000
  assert.deepEqual(controleEncaissement({ soldeDzd: 20000 }, 25000), { confirmations: ['depasse_dette'], avanceDzd: 5000 });
  assert.deepEqual(controleEncaissement({ soldeDzd: 0 }, 1000), { confirmations: ['avance'], avanceDzd: 1000 });
  assert.deepEqual(controleEncaissement({ soldeDzd: -3000 }, 1000), { confirmations: ['avance'], avanceDzd: 1000 });
  assert.deepEqual(controleEncaissement({ soldeDzd: 1 }, 2), { confirmations: ['depasse_dette'], avanceDzd: 1 });
  assert.deepEqual(controleEncaissement(null, 10), { confirmations: ['avance'], avanceDzd: 10 });
});

test('controleEncaissement : montants zéro, négatifs, NaN, flottants rejetés', () => {
  leveCode(() => controleEncaissement({ soldeDzd: 100 }, 0), 'positif_attendu'); // inv-rules §14 : pay(…, 0) lève
  leveCode(() => controleEncaissement({ soldeDzd: 100 }, -50), 'positif_attendu');
  leveCode(() => controleEncaissement({ soldeDzd: 100 }, NaN), 'montant_invalide');
  leveCode(() => controleEncaissement({ soldeDzd: 100 }, 10.5), 'montant_invalide');
  leveCode(() => controleEncaissement({ soldeDzd: 100 }, '100'), 'montant_invalide');
  leveCode(() => controleEncaissement({ soldeDzd: 100 }, null), 'montant_invalide');
});

test('scénario studio (inv-rules §14) : 14 000, paie 10 000 puis 4 000 → 0, date null', () => {
  let c = { soldeDzd: 0, detteDepuis: null };
  c = nouveauSolde(c, 14000, '2026-12-12');
  assert.deepEqual(c, { soldeDzd: 14000, detteDepuis: '2026-12-12' });
  assert.deepEqual(controleEncaissement(c, 10000).confirmations, []);
  c = nouveauSolde(c, -10000, '2026-12-13');
  assert.deepEqual(c, { soldeDzd: 4000, detteDepuis: '2026-12-12' });
  c = nouveauSolde(c, -4000, '2026-12-14');
  assert.deepEqual(c, { soldeDzd: 0, detteDepuis: null });
});

// --- historiqueClient --------------------------------------------------------------------------
test('historiqueClient : exemple du §7.7, dernier solde = soldeClient', () => {
  const h = historiqueClient(C, OPS, [], ENCS);
  assert.equal(h.length, 1 + 4 + 2);
  assert.deepEqual(h[0], { date: '', ts: 0, type: 'ouverture', ref: null, libelle: '', debitDzd: 5000, creditDzd: 0, soldeDzd: 5000 });
  assert.deepEqual(h.map((l) => l.ref?.id ?? null), [null, 'ope_a', 'ope_b', 'enc_b', 'ope_c', 'ope_d', 'enc_2']);
  assert.deepEqual(h.map((l) => l.soldeDzd), [5000, 35000, 45000, 35000, 43000, 43000, 31000]);
  const d = h.find((l) => l.ref?.id === 'ope_d');
  assert.equal(d.debitDzd, 0);
  assert.equal(d.statut, 'probleme');
  assert.equal(h.at(-1).soldeDzd, soldeClient(C, OPS, [], ENCS));
  assert.deepEqual(h[1].ref, { col: 'operations', id: 'ope_a' });
  assert.equal(h[3].type, 'encaissement');
  assert.equal(h[3].creditDzd, 10000);
});

test('historiqueClient : ouverture négative = crédit ; pas de ligne si ouverture 0', () => {
  const h = historiqueClient({ id: 'c', soldeOuvertureDzd: -2000 }, [], [{ id: 'v1', clientId: 'c', prixDzd: 500, date: '2026-12-01', createdAt: 1, libelle: 'Studio' }], []);
  assert.deepEqual(h.map((l) => [l.type, l.debitDzd, l.creditDzd, l.soldeDzd]), [['ouverture', 0, 2000, -2000], ['vente', 500, 0, -1500]]);
  assert.equal(h[1].libelle, 'Studio');
  assert.deepEqual(h[1].ref, { col: 'ventes', id: 'v1' });
  assert.deepEqual(historiqueClient({ id: 'c', soldeOuvertureDzd: 0 }, [], [], []), []);
  assert.deepEqual(historiqueClient(null, [], [], []), []);
});

test('historiqueClient : tri par date, puis ts, puis id', () => {
  const ops = [
    { id: 'o2', clientId: 'c', prixDzd: 1, statut: 'lance', date: '2026-12-02', createdAt: 10 },
    { id: 'o1', clientId: 'c', prixDzd: 1, statut: 'lance', date: '2026-12-02', createdAt: 10 },
    { id: 'o0', clientId: 'c', prixDzd: 1, statut: 'lance', date: '2026-12-02', createdAt: 5 },
    { id: 'o9', clientId: 'c', prixDzd: 1, statut: 'lance', date: '2026-11-30', createdAt: 99 },
  ];
  const h = historiqueClient({ id: 'c', soldeOuvertureDzd: 0 }, ops, [], []);
  assert.deepEqual(h.map((l) => l.ref.id), ['o9', 'o0', 'o1', 'o2']);
});

// --- messageRelance ----------------------------------------------------------------------------
test('messageRelance : gabarit selon la tranche et variables', () => {
  const gabarits = {
    douce: 'Bonjour {client}, reste {montant} ({jours} j). {agence}',
    ferme: 'FERME {client} {montant} {jours}',
    urgente: 'URGENT {client} {montant} {jours} {inconnue}',
  };
  const ctx = { today: T, nomEntreprise: 'Hichem Sponsor', gabarits };
  assert.equal(messageRelance({ nom: 'Sami', soldeDzd: 12000, detteDepuis: '2026-12-15' }, ctx),
    `Bonjour Sami, reste 12${NB}000${NB}DA (2 j). Hichem Sponsor`);
  assert.equal(messageRelance({ nom: 'Sami', soldeDzd: 12000, detteDepuis: '2026-12-09' }, ctx), `FERME Sami 12${NB}000${NB}DA 8`);
  assert.equal(messageRelance({ nom: 'Sami', soldeDzd: 500, detteDepuis: '2026-11-16' }, ctx), `URGENT Sami 500${NB}DA 31 `);
  // clés i18n complètes acceptées
  assert.equal(messageRelance({ nom: 'A', soldeDzd: 1, detteDepuis: T }, { today: T, nomEntreprise: 'X', gabarits: { 'relance.douce': '{agence}:{client}' } }), 'X:A');
  assert.equal(messageRelance({ nom: 'A', soldeDzd: 1, detteDepuis: T }, { today: T, gabarits: {} }), '');
});

test('saisie avec paiement (même date, même instant) : la dette passe avant le paiement, le reçu dit le bon reste dû', async () => {
  const { comparerRecentsDabord } = await import('../../src/core/pagination-curseur.js');
  const client = { id: 'c1', soldeDzd: 3000, soldeOuvertureDzd: 0 };
  const op = { id: 'ope_b', clientId: 'c1', date: '2026-12-20', createdAt: 5, prixDzd: 5000, statut: 'lance' };
  const enc = { id: 'enc_a', clientId: 'c1', date: '2026-12-20', createdAt: 5, montantDzd: 2000, caisse: 'liquide' };
  assert.deepEqual(historiqueClient(client, [op], [], [enc]).map((l) => l.soldeDzd), [5000, 3000]);
  assert.deepEqual([op, enc].sort(comparerRecentsDabord).map((x) => x.id), ['enc_a', 'ope_b']);   // plus récent d'abord
});
