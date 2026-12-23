import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { tableauDuJour, JOURS_AVANT_FIN } from '../../src/core/mon-tableau.js';
import { DEFAUTS_REGLAGES } from '../../src/core/constants.js';

const TODAY = '2026-12-23';
const cli = (id, extra = {}) => ({ id, nom: id, soldeDzd: 0, archive: false, detteDepuis: null, creditMaxDzd: null, promesse: null, derniereRelance: null, ...extra });
const ope = (id, extra = {}) => ({ id, clientId: 'c1', clientNom: 'Client 1', libelle: 'Pack', statut: 'lance', executePar: 'douaa',
  plateforme: 'autre', dureeJours: 7, jourExecution: '2026-12-20', createdAt: 1, ...extra });
const alerte = (id, extra = {}) => ({ id, titre: id, categorie: 'rappel', niveau: 'info', statut: 'nouvelle', visibilite: 'equipe', date: TODAY, lien: null, ...extra });
const base = { today: TODAY, reglages: DEFAUTS_REGLAGES, operations: [], clients: [], alertes: [] };
const groupe = (r, type) => r.groupes.find((g) => g.type === type);

describe('tableauDuJour — sponsors qui se terminent', () => {
  // jourExecution 12-20 + 7 jours → dernier jour 12-26
  const ops = [
    ope('fin0', { jourExecution: '2026-12-17' }),             // dernier jour 12-23 (aujourd'hui)
    ope('fin2', { jourExecution: '2026-12-19' }),             // 12-25 (dans 2 jours)
    ope('fin3', { jourExecution: '2026-12-20' }),             // 12-26 : trop loin
    ope('passee', { jourExecution: '2026-12-10' }),           // finie : pas « se termine »
    ope('avenir', { jourExecution: '2026-12-24', dureeJours: 1 }), // pas commencée
    ope('attente', { statut: 'en_attente', jourExecution: null }),
    ope('autre', { jourExecution: '2026-12-17', executePar: 'ali' }),
    ope('verifie', { jourExecution: '2026-12-18', statut: 'verifie' }), // 12-24
  ];
  test('employé : seulement ses sponsors, dans la fenêtre [aujourd\'hui, +2 jours], triés par fin', () => {
    const g = groupe(tableauDuJour({ ...base, membre: 'douaa', estAdmin: false, operations: ops }), 'fins');
    assert.deepEqual(g.lignes.map((l) => l.ref.id), ['fin0', 'verifie', 'fin2']);
    assert.equal(g.total, 3);
    assert.equal(JOURS_AVANT_FIN, 2);
    assert.deepEqual(g.lignes[0].lien, '#/clients/c1');
  });
  test('admin : tous les sponsors', () => {
    const g = groupe(tableauDuJour({ ...base, membre: 'dirigeant', estAdmin: true, operations: ops }), 'fins');
    assert.deepEqual(g.lignes.map((l) => l.ref.id).sort(), ['autre', 'fin0', 'fin2', 'verifie']);
  });
  test('employé sans membre lié : aucun sponsor (jamais ceux des autres)', () => {
    const r = tableauDuJour({ ...base, membre: null, estAdmin: false, operations: ops });
    assert.equal(groupe(r, 'fins'), undefined);
  });
});

describe('tableauDuJour — liens de campagne à confirmer', () => {
  const ops = [
    ope('m1', { plateforme: 'meta' }), ope('t1', { plateforme: 'tiktok', statutLien: 'propose' }),
    ope('ok', { plateforme: 'meta', statutLien: 'confirme' }), ope('autre', { plateforme: 'autre' }),
    ope('fini', { plateforme: 'meta', statut: 'termine' }), ope('att', { plateforme: 'meta', statut: 'en_attente' }),
    ope('lien', { plateforme: 'autre', lienPlateforme: 'tiktok' }),
    ope('pasmoi', { plateforme: 'meta', executePar: 'ali' }),
  ];
  test('meta/tiktok actifs sans statutLien confirmé, ses sponsors seulement', () => {
    const g = groupe(tableauDuJour({ ...base, membre: 'douaa', estAdmin: false, operations: ops }), 'liens');
    assert.deepEqual(g.lignes.map((l) => l.ref.id).sort(), ['att', 'lien', 'm1', 't1']);
  });
});

describe('tableauDuJour — clients à relancer', () => {
  const clients = [
    cli('a', { nom: 'A', soldeDzd: 20000, detteDepuis: '2026-12-01' }),
    cli('b', { nom: 'B', soldeDzd: 50000, detteDepuis: '2026-11-01' }),
    cli('c', { soldeDzd: 0 }), cli('d', { soldeDzd: 9000, detteDepuis: '2026-12-22', derniereRelance: '2026-12-22' }),
  ];
  test('visibles par l\'employé comme par l\'admin ; dette la plus lourde d\'abord ; porte le client', () => {
    for (const estAdmin of [false, true]) {
      const g = groupe(tableauDuJour({ ...base, membre: 'douaa', estAdmin, clients }), 'relances');
      assert.deepEqual(g.lignes.map((l) => l.ref.id), ['b', 'a']);
      assert.equal(g.lignes[0].client.id, 'b');
      assert.equal(g.lignes[0].vars.soldeDzd, 50000);
    }
  });
});

describe('tableauDuJour — rappels', () => {
  const alertes = [
    alerte('mien', { lien: { type: 'employe', id: 'douaa', nom: '' } }),
    alerte('autre', { lien: { type: 'employe', id: 'ali', nom: '' } }),
    alerte('cree', { createdBy: 'uid1' }),
    alerte('compte', { categorie: 'compte', lien: { type: 'employe', id: 'douaa', nom: '' } }),
    alerte('close', { statut: 'resolue', lien: { type: 'employe', id: 'douaa', nom: '' } }),
    alerte('ancien', { statut: 'ouvert', lien: { type: 'employe', id: 'douaa', nom: '' } }),
    alerte('admin', { visibilite: 'admin', lien: { type: 'employe', id: 'douaa', nom: '' } }),
    alerte('client', { lien: { type: 'client', id: 'c9', nom: 'X' }, createdBy: 'uid1', niveau: 'urgent' }),
  ];
  test('employé : rappels actifs qui le visent ou qu\'il a créés, jamais ceux réservés à l\'admin ; urgent d\'abord', () => {
    const g = groupe(tableauDuJour({ ...base, membre: 'douaa', uid: 'uid1', estAdmin: false, alertes }), 'rappels');
    assert.deepEqual(g.lignes.map((l) => l.ref.id), ['client', 'ancien', 'cree', 'mien']);
    assert.equal(g.lignes[0].lien, '#/clients/c9');
    assert.equal(g.lignes[3].lien, '#/alertes');
  });
  test('admin : tous les rappels actifs, y compris réservés admin', () => {
    const g = groupe(tableauDuJour({ ...base, membre: 'dirigeant', uid: 'u0', estAdmin: true, alertes }), 'rappels');
    assert.deepEqual(g.lignes.map((l) => l.ref.id).sort(), ['admin', 'ancien', 'autre', 'client', 'cree', 'mien']);
  });
});

describe('tableauDuJour — forme générale', () => {
  test('groupes vides omis, total, ordre fixe, entrées nulles ou absentes tolérées', () => {
    const r = tableauDuJour({ today: TODAY, membre: 'douaa' });
    assert.deepEqual(r, { groupes: [], total: 0 });
    const r2 = tableauDuJour({ ...base, membre: 'douaa', operations: [null, ope('m', { plateforme: 'meta' })], clients: [null], alertes: [null] });
    assert.deepEqual(r2.groupes.map((g) => g.type), ['liens']);
    assert.equal(r2.total, 1);
  });
  test('ordre : fins, relances, liens, rappels ; aucune donnée de paie/RH dans les lignes', () => {
    const r = tableauDuJour({ ...base, membre: 'douaa', operations: [ope('f', { jourExecution: '2026-12-17', plateforme: 'meta' })],
      clients: [cli('a', { soldeDzd: 1000, detteDepuis: '2026-12-01' })], alertes: [alerte('r', { lien: { type: 'employe', id: 'douaa' } })] });
    assert.deepEqual(r.groupes.map((g) => g.type), ['fins', 'relances', 'liens', 'rappels']);
    assert.ok(!/paie|salaire|prime|conge/i.test(JSON.stringify(r)));
  });
  test('toutes les lignes sont rendues (la coupe à 7 est faite par l\'écran)', () => {
    const ops = Array.from({ length: 12 }, (_, i) => ope(`o${i}`, { plateforme: 'meta' }));
    const g = groupe(tableauDuJour({ ...base, membre: 'douaa', operations: ops }), 'liens');
    assert.equal(g.total, 12);
    assert.equal(g.lignes.length, 12);
  });
});

describe('tableauDuJour — retours après une relance de paiement (D43)', () => {
  const NOW = Date.parse('2026-12-23T09:00:00Z');
  const H = 3_600_000;
  const rel = (id, over = {}) => ({ id, uid: 'u1', nom: 'Douaa', clientId: 'a', clientNom: 'a', type: 'paiement', montantDzd: 5000, jour: '2026-12-21',
    issue: '', promesse: '', note: '', creeLe: NOW - 50 * H, issueLe: null, ...over });
  const args = { ...base, now: NOW, membre: 'douaa', uid: 'u1', clients: [cli('a', { soldeDzd: 5000, detteDepuis: '2026-12-01' }), cli('b', { soldeDzd: 7000, detteDepuis: '2026-12-01' })] };
  test('une relance de 50 h sans encaissement : groupe « retours » avec badge, avant « relances »', () => {
    const r = tableauDuJour({ ...args, relances: [rel('r1')] });
    assert.deepEqual(r.groupes.map((g) => g.type), ['retours', 'relances']);
    const l = groupe(r, 'retours').lignes[0];
    assert.equal(l.id, 'retours:r1');
    assert.deepEqual(l.ref, { col: 'clients', id: 'a' });
    assert.equal(l.client.id, 'a');
    assert.equal(l.relance.id, 'r1');
    assert.deepEqual(l.vars.badge, { cle: 'sans_reponse', vars: { n: 2 } });
    assert.equal(l.vars.soldeDzd, 5000);
    assert.equal(l.lien, '#/clients/a');
  });
  test('le client qui revient n\'est pas listé deux fois dans « Clients à relancer »', () => {
    const r = tableauDuJour({ ...args, relances: [rel('r1')] });
    assert.deepEqual(groupe(r, 'relances').lignes.map((l) => l.ref.id), ['b']);
    assert.equal(r.total, 2);
  });
  test('promesse : revient à la date promise, pas avant', () => {
    const r = rel('r2', { issue: 'promis', promesse: '2026-12-24' });
    assert.equal(groupe(tableauDuJour({ ...args, relances: [r] }), 'retours'), undefined);
    assert.equal(groupe(tableauDuJour({ ...args, now: Date.parse('2026-12-24T09:00:00Z'), today: '2026-12-24', relances: [r] }), 'retours').lignes.length, 1);
  });
  test('résolue (solde couvert), relance d\'un autre employé, relance de résultats : rien', () => {
    const soldes0 = [cli('a', { soldeDzd: 0 }), cli('b', { soldeDzd: 7000, detteDepuis: '2026-12-01' })];
    assert.equal(groupe(tableauDuJour({ ...args, clients: soldes0, relances: [rel('r1')] }), 'retours'), undefined);
    assert.equal(groupe(tableauDuJour({ ...args, relances: [rel('r1', { uid: 'u2' })] }), 'retours'), undefined);
    assert.equal(groupe(tableauDuJour({ ...args, relances: [rel('r1', { type: 'resultats', montantDzd: 0 })] }), 'retours'), undefined);
  });
  test('admin : retours de toute l\'équipe ; sans `now` ni relances : comme avant', () => {
    assert.equal(groupe(tableauDuJour({ ...args, estAdmin: true, uid: 'ua', relances: [rel('r1', { uid: 'u2' })] }), 'retours').lignes.length, 1);
    assert.equal(groupe(tableauDuJour({ ...args, now: undefined, relances: [rel('r1')] }), 'retours'), undefined);
    assert.deepEqual(tableauDuJour({ ...args, relances: undefined }).groupes.map((g) => g.type), ['relances']);
  });
});
