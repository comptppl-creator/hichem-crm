import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { chiffresAccueil, casADecider, aFaire } from '../../src/core/dashboard.js';
import { msDe } from '../../src/core/dates.js';
import { DEFAUTS_REGLAGES } from '../../src/core/constants.js';

const TODAY = '2026-12-17';
const reglages = DEFAUTS_REGLAGES;
const cli = (id, extra = {}) => ({ id, nom: id, soldeDzd: 0, archive: false, detteDepuis: null, creditMaxDzd: null, promesse: null, derniereRelance: null, ...extra });
const ope = (id, extra = {}) => ({ id, clientId: 'c1', clientNom: 'Client 1', libelle: 'Pack', statut: 'en_attente', executePar: 'douaa',
  prixDzd: 30000, budgetUsdCents: 10000, tauxAchat: 255, dureeJours: 7, date: TODAY, commandeLe: msDe(TODAY, '09:00'),
  createdAt: msDe(TODAY, '09:00'), dateExecution: null, jourExecution: null, nbErreurs: 0, erreur: null, ...extra });
const compte = (id, du, seuil = 10000, extra = {}) => ({ id, nom: id, actif: true, soldeDuUsdCents: du, seuilUsdCents: seuil, ...extra });

describe('chiffresAccueil', () => {
  const encaissements = [
    { date: '2026-12-17', montantDzd: 10000 }, { date: '2026-12-17', montantDzd: 5000 },
    { date: '2026-12-01', montantDzd: 2000 }, { date: '2026-11-30', montantDzd: 99999 },
    { date: '2027-12-17', montantDzd: 77777 }, { date: '2025-12-17', montantDzd: 1 },
    { date: '2026-12-16', montantDzd: 12.5 },
  ];
  const clients = [
    cli('a', { soldeDzd: 20000, detteDepuis: '2026-12-01' }), cli('b', { soldeDzd: -5000 }),
    cli('c', { soldeDzd: 3000, detteDepuis: '2026-12-16', derniereRelance: '2026-12-16' }),
    cli('d', { soldeDzd: 50000, archive: true }),
  ];
  const operations = [
    ope('1', { statut: 'lance', jourExecution: TODAY }), ope('2', { statut: 'verifie', jourExecution: TODAY }),
    ope('3', { statut: 'probleme', jourExecution: TODAY }), ope('4', { statut: 'lance', jourExecution: '2026-12-16' }),
    ope('5'), ope('6'),
  ];
  const comptesPub = [compte('p1', 7900), compte('p2', 8000), compte('p3', 12000), compte('p4', 9000, 10000, { actif: false })];

  test('les 5 chiffres', () => {
    const r = chiffresAccueil({ today: TODAY, encaissements, clients, operations, comptesPub, reglages, aDecider: [{}, {}, {}] });
    assert.deepEqual(r, {
      encaisse: { jourDzd: 15000, moisDzd: 17000 },
      aEncaisser: { totalDzd: 23000, nbARelancer: 1 },
      sponsoring: { lancesAujourdhui: 3, enAttente: 2 },
      pub: { nbAlerte: 2 },
      aDecider: { nb: 3 },
    });
  });
  test('jour sans données : tout à 0', () => {
    assert.deepEqual(chiffresAccueil({ today: TODAY, encaissements: [], clients: [], operations: [], comptesPub: [], reglages, aDecider: [] }), {
      encaisse: { jourDzd: 0, moisDzd: 0 }, aEncaisser: { totalDzd: 0, nbARelancer: 0 },
      sponsoring: { lancesAujourdhui: 0, enAttente: 0 }, pub: { nbAlerte: 0 }, aDecider: { nb: 0 },
    });
  });
  test('arguments absents, réglages absents', () => {
    const r = chiffresAccueil({ today: TODAY });
    assert.equal(r.aDecider.nb, 0);
    assert.equal(r.encaisse.moisDzd, 0);
  });
  test('1er du mois : jour = mois', () => {
    const r = chiffresAccueil({ today: '2026-12-01', encaissements, clients: [], operations: [], comptesPub: [], reglages, aDecider: [] });
    assert.deepEqual(r.encaisse, { jourDzd: 2000, moisDzd: 17000 });
  });
  test('seuil pub réglable (0,9)', () => {
    const r = chiffresAccueil({ today: TODAY, comptesPub, reglages: { ...reglages, seuilAlertePub: 0.9 } });
    assert.equal(r.pub.nbAlerte, 1);
  });
  test('compteur ≤ 5 chiffres : 5 clés', () => {
    assert.equal(Object.keys(chiffresAccueil({ today: TODAY })).length, 5);
  });
});

describe('casADecider', () => {
  const base = { today: TODAY, operations: [], clients: [], reclamations: [], services: [], reglages };

  test('aucun cas', () => assert.deepEqual(casADecider(base), []));

  test('ordre des types et tri par ancienneté', () => {
    const r = casADecider({
      ...base,
      operations: [
        ope('pb2', { statut: 'probleme', erreur: { motif: 'refus Meta', le: msDe('2026-12-16', '10:00'), parUid: 'u' }, nbErreurs: 1 }),
        ope('pb1', { statut: 'probleme', erreur: { motif: 'visuel', le: msDe('2026-12-10', '10:00'), parUid: 'u' }, nbErreurs: 1 }),
        ope('mf', { prixDzd: 29000, tauxAchat: 260 }),
        ope('ok', { prixDzd: 30000, tauxAchat: 260 }),
        ope('mf_lance', { statut: 'lance', prixDzd: 20000, jourExecution: TODAY }),
      ],
      clients: [cli('c1', { nom: 'Sami', soldeDzd: -30000 }), cli('c2', { nom: 'Lina', soldeDzd: 80000, creditMaxDzd: 50000, detteDepuis: '2026-11-01' }),
        cli('c3', { soldeDzd: 50000, creditMaxDzd: 50000 }), cli('c4', { soldeDzd: 90000, creditMaxDzd: 0 })],
      reclamations: [{ id: 'r2', clientId: 'c1', date: '2026-12-15', statut: 'ouverte', motif: 'pas de résultats' },
        { id: 'r1', clientId: 'c2', date: '2026-12-12', statut: 'ouverte', motif: 'retard' },
        { id: 'r0', clientId: 'c2', date: '2026-12-01', statut: 'resolue', motif: 'x' }],
      services: [{ id: '2026-12-16_douaa', jour: '2026-12-16', membre: 'douaa', ecart: { liquideDzd: -500, baridimobDzd: null }, ecartTraite: false },
        { id: '2026-12-15_ryma', jour: '2026-12-15', membre: 'ryma', ecart: { liquideDzd: -500, baridimobDzd: 0 }, ecartTraite: true },
        { id: '2026-12-14_wissem', jour: '2026-12-14', membre: 'wissem', ecart: { liquideDzd: 0, baridimobDzd: 0 }, ecartTraite: false },
        { id: '2026-12-13_ryma', jour: '2026-12-13', membre: 'ryma', ecart: { liquideDzd: null, baridimobDzd: 200 }, ecartTraite: false }],
    });
    assert.deepEqual(r.map((c) => `${c.type}:${c.ref.id}`), [
      'operation_probleme:pb1', 'operation_probleme:pb2',
      'reclamation_ouverte:r1', 'reclamation_ouverte:r2',
      'credit_depasse:c2',
      'marge_faible:mf',
      'ecart_caisse:2026-12-13_ryma', 'ecart_caisse:2026-12-16_douaa',
    ]);
    const pb = r[0];
    assert.deepEqual(pb, { type: 'operation_probleme', ref: { col: 'operations', id: 'pb1' }, cle: 'decider.operation_probleme',
      vars: { client: 'Client 1', libelle: 'Pack', prixDzd: 30000, motif: 'visuel', executePar: 'douaa', soldeClientDzd: -30000 }, date: '2026-12-10' });
    assert.deepEqual(r[4].vars, { client: 'Lina', soldeDzd: 80000, creditMaxDzd: 50000, depassementDzd: 30000 });
    assert.equal(r[4].date, '2026-11-01');
    assert.deepEqual(r[5].vars, { client: 'Client 1', libelle: 'Pack', margeParDollar: 30, min: 40 });
    assert.deepEqual(r[7].ref, { col: 'services', id: '2026-12-16_douaa' });
    assert.equal(r[7].cle, 'decider.ecart_caisse');
    for (const c of r) assert.equal('ts' in c, false);
  });
  test('client archivé au-delà du plafond : non signalé', () => {
    assert.deepEqual(casADecider({ ...base, clients: [cli('x', { soldeDzd: 9, creditMaxDzd: 1, archive: true })] }), []);
  });
  test('marge faible réglable', () => {
    const operations = [ope('m', { prixDzd: 30000, tauxAchat: 260 })]; // marge 40
    assert.deepEqual(casADecider({ ...base, operations }), []);
    assert.equal(casADecider({ ...base, operations, reglages: { ...reglages, margeMinDzdParUsd: 50 } }).length, 1);
  });
  test('marge non calculable (budget 0) : pas de cas', () => {
    assert.deepEqual(casADecider({ ...base, operations: [ope('x', { budgetUsdCents: 0 })] }), []);
  });
  test('problème sans date d\'erreur : date de l\'opération', () => {
    const r = casADecider({ ...base, operations: [ope('p', { statut: 'probleme', date: '2026-12-02', erreur: null })] });
    assert.equal(r[0].date, '2026-12-02');
    assert.equal(r[0].vars.motif, '');
    assert.equal(r[0].vars.soldeClientDzd, null);
  });
  test('service sans id : id déterministe', () => {
    const r = casADecider({ ...base, services: [{ jour: '2026-12-16', membre: 'ryma', ecart: { liquideDzd: 100 }, ecartTraite: false }] });
    assert.deepEqual(r[0].ref, { col: 'services', id: '2026-12-16_ryma' });
  });
  test('arguments absents', () => assert.deepEqual(casADecider({ today: TODAY }), []));
});

describe('aFaire', () => {
  const now = msDe(TODAY, '16:10');
  const base = { now, today: TODAY, membre: null, operations: [], clients: [], comptesPub: [], servicesDuJour: [], reglages };

  test('vide', () => assert.deepEqual(aFaire(base), []));

  test('passation : membre donné, 16h-16h30 et après, sans rapport', () => {
    assert.deepEqual(aFaire({ ...base, membre: 'douaa' }), [
      { type: 'passation', priorite: 1, ref: null, cle: 'afaire.passation', vars: { etat: 'maintenant', debut: '16:00', fin: '16:30' } },
    ]);
    assert.equal(aFaire({ ...base, membre: 'douaa', now: msDe(TODAY, '18:00') })[0].vars.etat, 'en_retard');
    assert.deepEqual(aFaire({ ...base, membre: 'douaa', now: msDe(TODAY, '15:59') }), []);
    assert.deepEqual(aFaire({ ...base, membre: 'douaa', servicesDuJour: [{ jour: TODAY, membre: 'douaa' }] }), []);
    assert.equal(aFaire({ ...base, membre: 'douaa', servicesDuJour: [{ jour: TODAY, membre: 'ryma' }] }).length, 1);
    assert.deepEqual(aFaire({ ...base, membre: null }), []); // compte partagé : pas de passation
  });

  test('toutes les priorités, dans l\'ordre', () => {
    const operations = [
      ope('att2', { commandeLe: msDe(TODAY, '11:00') }), ope('att1', { commandeLe: msDe(TODAY, '08:00') }),
      ope('l2', { statut: 'lance', executePar: 'ryma', dateExecution: msDe(TODAY, '12:00'), jourExecution: TODAY }),
      ope('l1', { statut: 'lance', executePar: 'wissem', dateExecution: msDe(TODAY, '10:00'), jourExecution: '2026-12-11' }), // fin aujourd'hui
      ope('v1', { statut: 'verifie', executePar: 'ryma', dateExecution: msDe('2026-12-12', '10:00'), jourExecution: '2026-12-12' }), // fin demain
      ope('v2', { statut: 'verifie', executePar: 'ryma', dateExecution: msDe('2026-12-01', '10:00'), jourExecution: '2026-12-01' }), // finie
      ope('t1', { statut: 'termine', jourExecution: '2026-12-01' }),
    ];
    const clients = [cli('c1', { nom: 'Sami', soldeDzd: 10000, detteDepuis: '2026-12-01' })];
    const comptesPub = [compte('p1', 10000), compte('p2', 8500), compte('p3', 15000)];
    const r = aFaire({ ...base, membre: 'douaa', operations, clients, comptesPub });
    assert.deepEqual(r.map((t) => `${t.priorite}:${t.type}:${t.ref?.id ?? '-'}`), [
      '1:passation:-',
      '2:lancer:att1', '2:lancer:att2',
      '3:verifier:l1', '3:verifier:l2',
      '4:payer_pub:p3', '4:payer_pub:p1',
      '5:relancer:c1',
      '6:fin_campagne:l1', '6:fin_campagne:v1',
      '7:cloturer:v2',
    ]);
    const lancer = r[1];
    assert.deepEqual(lancer, { type: 'lancer', priorite: 2, ref: { col: 'operations', id: 'att1' }, cle: 'afaire.lancer',
      vars: { client: 'Client 1', libelle: 'Pack', executePar: 'douaa', attenteMin: 490 } });
    assert.deepEqual(r[5].vars, { compte: 'p3', soldeDuUsdCents: 15000, pct: 150 });
    assert.deepEqual(r[7].vars, { client: 'Sami', soldeDzd: 10000, jours: 16, tranche: 'ferme' });
    assert.deepEqual(r[8].vars, { client: 'Client 1', libelle: 'Pack', dernierJour: TODAY, joursRestants: 0 });
    assert.deepEqual(r[9].vars.dernierJour, '2026-12-18');
  });

  test('un membre ne se voit pas proposer de vérifier son propre travail', () => {
    const operations = [ope('a', { statut: 'lance', executePar: 'douaa', dateExecution: now, jourExecution: TODAY }),
      ope('b', { statut: 'lance', executePar: 'ryma', dateExecution: now, jourExecution: TODAY })];
    const ids = (m) => aFaire({ ...base, now: msDe(TODAY, '09:00'), membre: m, operations }).filter((t) => t.type === 'verifier').map((t) => t.ref.id);
    assert.deepEqual(ids('douaa'), ['b']);
    assert.deepEqual(ids(null), ['a', 'b']);
  });

  test('relancer : 5 premiers seulement, par solde décroissant', () => {
    const clients = Array.from({ length: 8 }, (_, i) => cli(`c${i}`, { soldeDzd: (i + 1) * 1000, detteDepuis: '2026-12-10' }));
    const r = aFaire({ ...base, clients }).filter((t) => t.type === 'relancer');
    assert.deepEqual(r.map((t) => t.ref.id), ['c7', 'c6', 'c5', 'c4', 'c3']);
  });

  test('compte pub inactif ou proche (pas encore à payer) : pas de tâche', () => {
    const comptesPub = [compte('p1', 12000, 10000, { actif: false }), compte('p2', 9999), compte('p3', 5000, null)];
    assert.deepEqual(aFaire({ ...base, comptesPub }), []);
  });

  test('fin de campagne : après-demain non, hier non ; statut en_attente/termine non', () => {
    const operations = [
      ope('a', { statut: 'lance', jourExecution: '2026-12-13', dateExecution: 1 }), // dernierJour 19
      ope('b', { statut: 'lance', jourExecution: '2026-12-10', dateExecution: 1 }), // dernierJour 16 : finie, lance → ni fin ni clôture
      ope('c', { statut: 'termine', jourExecution: '2026-12-11', dateExecution: 1 }),
    ];
    assert.deepEqual(aFaire({ ...base, operations }).filter((t) => t.type !== 'verifier' && t.type !== 'renouveler'), []);
  });

  test('tronqué à max ; max 0', () => {
    const operations = Array.from({ length: 30 }, (_, i) => ope(`o${String(i).padStart(2, '0')}`, { commandeLe: now - (30 - i) * 60_000 }));
    const r = aFaire({ ...base, operations });
    assert.equal(r.length, 20);
    assert.equal(r[0].ref.id, 'o00');
    assert.equal(aFaire({ ...base, operations, max: 5 }).length, 5);
    assert.deepEqual(aFaire({ ...base, operations, max: 0 }), []);
  });

  test('réglages de passation personnalisés', () => {
    const r = aFaire({ ...base, membre: 'douaa', now: msDe(TODAY, '17:05'), reglages: { ...reglages, passation: { debut: '17:00', fin: '17:30' } } });
    assert.equal(r[0].vars.etat, 'maintenant');
  });

  test('ne modifie pas ses arguments', () => {
    const operations = [ope('b', { commandeLe: 5 }), ope('a', { commandeLe: 1 })];
    const copie = structuredClone(operations);
    aFaire({ ...base, operations });
    assert.deepEqual(operations, copie);
  });
});

describe('aFaire : campagnes à renouveler', () => {
  const baseR = { now: msDe(TODAY, '10:00'), today: TODAY, membre: null, operations: [], clients: [], comptesPub: [], servicesDuJour: [], reglages };
  test('UNE seule ligne récapitulative, en dernier, quel que soit le nombre de campagnes', () => {
    const operations = [
      ope('r1', { statut: 'lance', clientId: 'c1', jourExecution: '2026-12-11', dateExecution: 1 }),
      ope('r2', { statut: 'verifie', clientId: 'c2', clientNom: 'Karim', jourExecution: '2026-12-09', dateExecution: 1 }),
      ope('r3', { statut: 'lance', clientId: 'c3', jourExecution: '2026-12-12', dateExecution: 1 }),
    ];
    const r = aFaire({ ...baseR, operations }).filter((t) => t.type === 'renouveler');
    assert.equal(r.length, 1);
    assert.equal(r[0].vars.n, 3);
    assert.equal(r[0].cle, 'afaire.renouveler');
    assert.equal(r[0].priorite, 8);
    assert.equal(r[0].ref, null);
    assert.equal(aFaire({ ...baseR, operations }).at(-1).type, 'renouveler');
  });
  test('aucune campagne à renouveler : pas de ligne', () => {
    assert.deepEqual(aFaire({ ...baseR, operations: [ope('x', { statut: 'lance', jourExecution: TODAY, dateExecution: 1 })] }).filter((t) => t.type === 'renouveler'), []);
  });
});

