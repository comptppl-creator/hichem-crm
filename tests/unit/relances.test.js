import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  TYPES_RELANCE, ISSUES, DELAI_RETOUR_MS, FENETRE_JOURS, PROMESSE_MAX_JOURS, NOTE_MAX, MONTANT_MAX,
  instantDe, construireRelance, validerIssue, etatRelance, retoursDuJour, trierRelances, badgeRetour, joursFenetre,
  peutMarquerIssue, descriptionRelance,
} from '../../src/core/relances.js';
import { msDe, jourDe } from '../../src/core/dates.js';
import { ErreurMetier } from '../../src/core/erreurs.js';

const TODAY = '2026-12-23';
const H = 3_600_000;
const NOW = msDe(TODAY, '10:00');
const cli = (id, soldeDzd, extra = {}) => ({ id, nom: `Client ${id}`, soldeDzd, archive: false, ...extra });
const rel = (id, over = {}) => ({ id, uid: 'u1', nom: 'Douaa', clientId: 'c1', clientNom: 'Client c1', type: 'paiement', montantDzd: 30000,
  jour: '2026-12-21', issue: '', promesse: '', note: '', creeLe: NOW - 49 * H, issueLe: null, ...over });

describe('constantes', () => {
  test('listes fermées et bornes', () => {
    assert.deepEqual(TYPES_RELANCE, ['paiement', 'resultats']);
    assert.deepEqual(ISSUES, ['repondu', 'promis', 'sans_reponse']);
    assert.equal(DELAI_RETOUR_MS, 48 * H);
    assert.equal(NOTE_MAX, 140);
    assert.equal(MONTANT_MAX, 100000000);
    assert.ok(PROMESSE_MAX_JOURS < FENETRE_JOURS);
  });
});

describe('instantDe', () => {
  test('entier, objet Timestamp, rien', () => {
    assert.equal(instantDe(1700000000000), 1700000000000);
    assert.equal(instantDe({ toMillis: () => 1700000000000 }), 1700000000000);
    assert.equal(instantDe(null), null);
    assert.equal(instantDe('x'), null);
    assert.equal(instantDe(NaN), null);
    assert.equal(instantDe({ toMillis: () => 'x' }), null);
  });
});

describe('construireRelance', () => {
  test('paiement : montant restant (entier ≥ 0), champs vides pour l\'issue', () => {
    const d = construireRelance({ type: 'paiement', client: cli('c1', 30000), uid: 'u1', nom: 'Douaa', today: TODAY });
    assert.deepEqual(d, { uid: 'u1', nom: 'Douaa', clientId: 'c1', clientNom: 'Client c1', type: 'paiement', montantDzd: 30000,
      jour: TODAY, issue: '', promesse: '', note: '', issueLe: null });
  });
  test('résultats : montant 0 même si le client doit de l\'argent', () => {
    assert.equal(construireRelance({ type: 'resultats', client: cli('c1', 99), uid: 'u', nom: 'x', today: TODAY }).montantDzd, 0);
  });
  test('solde négatif, décimal, absurde ou énorme → entier borné [0, 100 000 000]', () => {
    const m = (s) => construireRelance({ type: 'paiement', client: cli('c1', s), uid: 'u', nom: 'x', today: TODAY }).montantDzd;
    assert.equal(m(-500), 0);
    assert.equal(m(1250.7), 0, 'non entier sûr : 0 (jamais de centimes inventés)');
    assert.equal(m(undefined), 0);
    assert.equal(m(10 ** 12), MONTANT_MAX);
  });
  test('noms coupés (auteur 60, client 120)', () => {
    const d = construireRelance({ type: 'paiement', client: cli('c1', 1, { nom: 'n'.repeat(300) }), uid: 'u', nom: 'a'.repeat(100), today: TODAY });
    assert.equal(d.nom.length, 60);
    assert.equal(d.clientNom.length, 120);
  });
  test('type inconnu, client ou auteur absent, jour invalide : erreur métier', () => {
    const ok = { type: 'paiement', client: cli('c1', 1), uid: 'u', nom: 'x', today: TODAY };
    for (const m of [{ type: 'autre' }, { client: null }, { client: { nom: 'sans id' } }, { uid: '' }, { today: '23/12/2026' }]) {
      assert.throws(() => construireRelance({ ...ok, ...m }), ErreurMetier);
    }
  });
});

describe('validerIssue', () => {
  test('a répondu / pas de réponse : promesse vidée, note nettoyée et coupée', () => {
    const r = validerIssue({ issue: 'repondu', promesse: '2026-12-25', note: `  ${'x'.repeat(200)}  ` }, TODAY);
    assert.equal(r.ok, true);
    assert.equal(r.valeurs.promesse, '');
    assert.equal(r.valeurs.note.length, NOTE_MAX);
    assert.equal(validerIssue({ issue: 'sans_reponse' }, TODAY).valeurs.note, '');
  });
  test('promis : date obligatoire, aujourd\'hui à +14 jours', () => {
    assert.equal(validerIssue({ issue: 'promis', promesse: TODAY }, TODAY).ok, true);
    assert.equal(validerIssue({ issue: 'promis', promesse: '2027-01-06' }, TODAY).ok, true);
    for (const p of ['', '2026-12-22', '2027-01-07', '31/12/2026', null]) {
      const r = validerIssue({ issue: 'promis', promesse: p }, TODAY);
      assert.equal(r.ok, false, String(p));
      assert.equal(r.erreurs[0].champ, 'promesse');
    }
  });
  test('issue inconnue ou absente refusée', () => {
    for (const i of ['', 'payé', undefined, null]) assert.equal(validerIssue({ issue: i }, TODAY).ok, false);
  });
});

describe('etatRelance', () => {
  test('moins de 48 h : en attente ; 48 h pile : à reprendre', () => {
    const c = cli('c1', 30000);
    assert.equal(etatRelance(rel('a', { creeLe: NOW - 47 * H }), c, NOW).etat, 'en_attente');
    assert.equal(etatRelance(rel('a', { creeLe: NOW - 48 * H }), c, NOW).etat, 'a_reprendre');
    assert.equal(etatRelance(rel('a', { creeLe: NOW - 80 * H }), c, NOW).etat, 'a_reprendre');
  });
  test('le reste dû est couvert (solde ≤ 0) : résolue, même avant 48 h', () => {
    assert.equal(etatRelance(rel('a', { creeLe: NOW - H }), cli('c1', 0), NOW).etat, 'resolue');
    assert.equal(etatRelance(rel('a'), cli('c1', -200), NOW).etat, 'resolue');
  });
  test('encaissement partiel depuis (solde < montant relancé) : pas de retour, pas résolue', () => {
    assert.equal(etatRelance(rel('a'), cli('c1', 12000), NOW).etat, 'paiement_partiel');
    assert.equal(etatRelance(rel('a'), cli('c1', 30000), NOW).etat, 'a_reprendre');
    assert.equal(etatRelance(rel('a'), cli('c1', 45000), NOW).etat, 'a_reprendre', 'dette en hausse : toujours rien payé');
  });
  test('promesse : revient à la date promise (minuit d\'Alger), pas avant ; les 48 h ne comptent plus', () => {
    const r = rel('a', { issue: 'promis', promesse: '2026-12-24', creeLe: NOW - 49 * H });
    assert.equal(etatRelance(r, cli('c1', 30000), NOW).etat, 'en_attente');
    assert.equal(etatRelance(r, cli('c1', 30000), msDe('2026-12-24', '00:00') - 1).etat, 'en_attente');
    assert.equal(etatRelance(r, cli('c1', 30000), msDe('2026-12-24', '00:00')).etat, 'a_reprendre');
    assert.equal(etatRelance(r, cli('c1', 30000), msDe('2026-12-24', '00:00')).retourLe, msDe('2026-12-24', '00:00'));
    // promesse d'aujourd'hui, relance d'hier : revient aujourd'hui
    assert.equal(etatRelance(rel('b', { issue: 'promis', promesse: TODAY, creeLe: NOW - 5 * H }), cli('c1', 30000), NOW).etat, 'a_reprendre');
  });
  test('a répondu / pas de réponse : retour à 48 h', () => {
    assert.equal(etatRelance(rel('a', { issue: 'repondu' }), cli('c1', 30000), NOW).etat, 'a_reprendre');
    assert.equal(etatRelance(rel('a', { issue: 'sans_reponse', creeLe: NOW - 10 * H }), cli('c1', 30000), NOW).etat, 'en_attente');
  });
  test('trop ancienne (> 21 jours) : expirée ; résolue prime', () => {
    const vieille = rel('a', { jour: '2026-11-20', creeLe: NOW - 33 * 24 * H });
    assert.equal(etatRelance(vieille, cli('c1', 30000), NOW).etat, 'expiree');
    assert.equal(etatRelance(vieille, cli('c1', 0), NOW).etat, 'resolue');
  });
  test('résultats, client absent, relance illisible : sans objet', () => {
    assert.equal(etatRelance(rel('a', { type: 'resultats', montantDzd: 0 }), cli('c1', 30000), NOW).etat, 'sans_objet');
    assert.equal(etatRelance(rel('a'), null, NOW).etat, 'sans_objet');
    assert.equal(etatRelance(rel('a', { creeLe: null }), cli('c1', 5), NOW).etat, 'sans_objet');
    assert.equal(etatRelance(null, cli('c1', 5), NOW).etat, 'sans_objet');
  });
  test('Timestamp Firestore accepté', () => {
    const r = rel('a', { creeLe: { toMillis: () => NOW - 50 * H } });
    assert.equal(etatRelance(r, cli('c1', 30000), NOW).etat, 'a_reprendre');
  });
});

describe('retoursDuJour', () => {
  const clients = [cli('c1', 30000), cli('c2', 20000), cli('c3', 0), cli('c4', 8000)];
  test('employé : seulement ses relances de paiement à reprendre, tri par date de retour puis dette', () => {
    const relances = [
      rel('r1', { clientId: 'c1', creeLe: NOW - 50 * H }),
      rel('r2', { clientId: 'c2', montantDzd: 20000, creeLe: NOW - 60 * H }),
      rel('r3', { clientId: 'c3', creeLe: NOW - 60 * H }),                 // résolue
      rel('r4', { clientId: 'c4', creeLe: NOW - 10 * H }),                 // trop tôt
      rel('r5', { clientId: 'c1', uid: 'u2', creeLe: NOW - 70 * H }),      // une autre personne
      rel('r6', { clientId: 'c2', type: 'resultats', montantDzd: 0 }),     // résultats
    ];
    const r = retoursDuJour({ relances, clients, now: NOW, uid: 'u1', estAdmin: false });
    assert.deepEqual(r.map((x) => x.relance.id), ['r2', 'r1']);
    assert.equal(r[0].client.id, 'c2');
    assert.equal(r[0].jours, 3);
  });
  test('admin : toute l\'équipe', () => {
    const relances = [rel('r1', { clientId: 'c1' }), rel('r5', { clientId: 'c2', montantDzd: 20000, uid: 'u2' })];
    assert.equal(retoursDuJour({ relances, clients, now: NOW, uid: 'ua', estAdmin: true }).length, 2);
  });
  test('seule la DERNIÈRE relance de paiement d\'un client compte (la plus ancienne est remplacée)', () => {
    const relances = [rel('vieille', { creeLe: NOW - 100 * H }), rel('recente', { creeLe: NOW - 5 * H })];
    assert.deepEqual(retoursDuJour({ relances, clients, now: NOW, uid: 'u1' }), [], 'la dernière est trop récente');
    const r = retoursDuJour({ relances: [rel('vieille', { creeLe: NOW - 100 * H }), rel('recente', { creeLe: NOW - 49 * H })], clients, now: NOW, uid: 'u1' });
    assert.deepEqual(r.map((x) => x.relance.id), ['recente']);
  });
  test('client archivé ou inconnu : écarté ; entrées dégénérées sans erreur', () => {
    assert.deepEqual(retoursDuJour({ relances: [rel('a', { clientId: 'zz' })], clients, now: NOW, uid: 'u1' }), []);
    assert.deepEqual(retoursDuJour({ relances: [rel('a')], clients: [cli('c1', 5, { archive: true })], now: NOW, uid: 'u1' }), []);
    assert.deepEqual(retoursDuJour({}), []);
    assert.deepEqual(retoursDuJour({ relances: [null, 3, {}], clients: [null], now: NOW, uid: 'u1' }), []);
    assert.deepEqual(retoursDuJour({ relances: [rel('a')], clients, now: NOW, uid: null }), [], 'sans uid : rien (jamais celles des autres)');
  });
  test('ne modifie pas ses arguments', () => {
    const relances = [rel('a'), rel('b', { clientId: 'c2' })];
    const copie = JSON.parse(JSON.stringify(relances));
    retoursDuJour({ relances, clients, now: NOW, uid: 'u1' });
    assert.deepEqual(relances, copie);
  });
});

describe('trierRelances, badgeRetour, joursFenetre, peutMarquerIssue, descriptionRelance', () => {
  test('plus récente d\'abord, égalité par id décroissant, sans modifier l\'entrée', () => {
    const l = [rel('a', { creeLe: 1 }), rel('b', { creeLe: 3 }), rel('c', { creeLe: 3 }), rel('d', { creeLe: { toMillis: () => 2 } })];
    assert.deepEqual(trierRelances(l).map((x) => x.id), ['c', 'b', 'd', 'a']);
    assert.deepEqual(l.map((x) => x.id), ['a', 'b', 'c', 'd']);
  });
  test('badge : « relancé il y a N jours » + issue', () => {
    const item = (over) => ({ relance: rel('a', over), jours: 2 });
    assert.deepEqual(badgeRetour(item({}), TODAY), { cle: 'sans_reponse', vars: { n: 2 } });
    assert.deepEqual(badgeRetour(item({ issue: 'sans_reponse' }), TODAY), { cle: 'sans_reponse', vars: { n: 2 } });
    assert.deepEqual(badgeRetour(item({ issue: 'repondu' }), TODAY), { cle: 'repondu', vars: { n: 2 } });
    assert.deepEqual(badgeRetour(item({ issue: 'promis', promesse: '2026-12-22' }), TODAY), { cle: 'promis', vars: { n: 2, date: '2026-12-22' } });
  });
  test('fenêtre de lecture : aujourd\'hui et les 21 jours d\'avant (≤ 30 valeurs pour `in`)', () => {
    const j = joursFenetre(TODAY);
    assert.equal(j.length, FENETRE_JOURS + 1);
    assert.ok(j.length <= 30);
    assert.equal(j[0], TODAY);
    assert.equal(j.at(-1), jourDe(msDe(TODAY) - FENETRE_JOURS * 24 * H));
    assert.deepEqual(joursFenetre('nimporte'), []);
  });
  test('qui peut marquer l\'issue : l\'auteur ou l\'admin, une seule fois', () => {
    assert.equal(peutMarquerIssue(rel('a'), { uid: 'u1', estAdmin: false }), true);
    assert.equal(peutMarquerIssue(rel('a'), { uid: 'u2', estAdmin: false }), false);
    assert.equal(peutMarquerIssue(rel('a'), { uid: 'ua', estAdmin: true }), true);
    assert.equal(peutMarquerIssue(rel('a', { issue: 'repondu' }), { uid: 'u1', estAdmin: true }), false, 'déjà marquée');
    assert.equal(peutMarquerIssue(null, { uid: 'u1' }), false);
  });
  test('description : jour de la relance (jour d\'Alger du serveur), état, issue', () => {
    const d = descriptionRelance(rel('a', { creeLe: msDe('2026-12-20', '23:30') }), cli('c1', 30000), NOW);
    assert.equal(d.jour, '2026-12-20');
    assert.equal(d.etat, 'a_reprendre');
    assert.equal(d.type, 'paiement');
    assert.equal(d.montantDzd, 30000);
    assert.equal(descriptionRelance(rel('a', { creeLe: null }), null, NOW).jour, '2026-12-21', 'repli sur le champ jour');
  });
});
