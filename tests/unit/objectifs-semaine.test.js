// Objectifs de la semaine (D54, §47) : semaine ISO d'Alger, validation, progression. Données inventées.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  semaineIso, semaineDeMs, estIdSemaine, bornesDeId, idDocument, validerObjectifs, construireObjectifs, objectifsDe,
  realise, progression, semainePrecedente, semaineSuivante, PLAFONDS, TYPES_OBJECTIF,
} from '../../src/core/objectifs-semaine.js';
import { msDe } from '../../src/core/dates.js';

test('semaine ISO : lundi → dimanche, année ISO (31/12/2026 est en S53, 04/01/2027 en 2027-S01)', () => {
  assert.deepEqual(semaineIso('2026-12-24'), { id: '2026-S52', annee: 2026, numero: 52, du: '2026-12-21', au: '2026-12-27' });
  assert.equal(semaineIso('2026-12-27').id, '2026-S52');               // dimanche : fin de semaine
  assert.equal(semaineIso('2026-12-28').id, '2026-S53');               // lundi
  assert.equal(semaineIso('2027-01-01').id, '2026-S53');               // vendredi : encore l'année ISO 2026
  assert.equal(semaineIso('2027-01-03').id, '2026-S53');
  assert.equal(semaineIso('2027-01-04').id, '2027-S01');
  assert.equal(semaineIso('2024-12-30').id, '2025-S01');               // lundi de l'an ISO 2025
  assert.equal(semaineIso('2026-01-01').id, '2026-S01');
  assert.throws(() => semaineIso('2026-02-30'), (e) => e.code === 'date_invalide');
  assert.throws(() => semaineIso(null));
});

test('semaine d\'Alger (UTC+1) : dimanche 23:30 UTC est déjà lundi à Alger', () => {
  assert.equal(semaineDeMs(msDe('2026-12-27', '23:30')).id, '2026-S52');      // dimanche soir Alger
  assert.equal(semaineDeMs(msDe('2026-12-27', '23:30') + 40 * 60_000).id, '2026-S53'); // 00:10 lundi Alger
});

test('identifiants : forme, existence, bornes, voisines, document', () => {
  assert.ok(estIdSemaine('2026-S52') && estIdSemaine('2026-S53') && estIdSemaine('2027-S01'));
  for (const m of ['2027-S53', '2026-S54', '2026-S00', '2026-52', '2026-s52', '', null, 12]) assert.equal(estIdSemaine(m), false, String(m));
  assert.deepEqual(bornesDeId('2026-S52'), { du: '2026-12-21', au: '2026-12-27' });
  assert.deepEqual(bornesDeId('2027-S01'), { du: '2027-01-04', au: '2027-01-10' });
  assert.throws(() => bornesDeId('2027-S53'));
  assert.equal(semainePrecedente('2027-S01').id, '2026-S53');
  assert.equal(semaineSuivante('2026-S52').id, '2026-S53');
  assert.equal(idDocument('2026-S52'), '2026-S52');
  assert.equal(idDocument('2026-S52', 'u_x'), '2026-S52_u_x');
  assert.throws(() => idDocument('nimporte'));
});

test('validation : entiers ≥ 0, plafonds, textes de chiffres, type inconnu', () => {
  assert.deepEqual(validerObjectifs({}).valeurs, { sponsors: 0, encaisseDzd: 0, relances: 0, clients: 0 });
  const v = validerObjectifs({ sponsors: '5', encaisseDzd: '120 000', relances: 3, clients: '' });
  assert.ok(v.ok);
  assert.deepEqual(v.valeurs, { sponsors: 5, encaisseDzd: 120000, relances: 3, clients: 0 });
  for (const [champ, val, code] of [['sponsors', 1.5, 'entier_attendu'], ['sponsors', '2,5', 'entier_attendu'], ['relances', -1, 'positif_attendu'],
    ['sponsors', PLAFONDS.sponsors + 1, 'trop_grand'], ['encaisseDzd', 'abc', 'entier_attendu'], ['clients', PLAFONDS.clients + 1, 'trop_grand']]) {
    const r = validerObjectifs({ [champ]: val });
    assert.equal(r.ok, false);
    assert.deepEqual(r.erreurs[0], { champ, code });
  }
  assert.equal(validerObjectifs({ sponsors: PLAFONDS.sponsors }).ok, true);
  assert.equal(validerObjectifs({ primes: 3 }).ok, false);                 // type hors liste fixe
  assert.equal(validerObjectifs(null).ok, true);
});

test('document : global (uid null) et par employé ; auteur obligatoire', () => {
  assert.deepEqual(construireObjectifs({ semaine: '2026-S52', valeurs: { sponsors: 4 }, auteur: 'u_admin' }),
    { semaine: '2026-S52', uid: null, sponsors: 4, encaisseDzd: 0, relances: 0, clients: 0, majPar: 'u_admin' });
  assert.equal(construireObjectifs({ semaine: '2026-S52', uid: 'u_a', valeurs: {}, auteur: 'u_admin' }).uid, 'u_a');
  assert.throws(() => construireObjectifs({ semaine: '2026-S52', valeurs: { sponsors: -2 }, auteur: 'u' }));
  assert.throws(() => construireObjectifs({ semaine: '2026-S52', valeurs: {}, auteur: '' }));
  assert.deepEqual(objectifsDe({ sponsors: 3, relances: 'x', clients: 99999 }), { sponsors: 3, encaisseDzd: 0, relances: 0, clients: 0 });
});

const du = '2026-12-21';
const au = '2026-12-27';
const dans = (j, h = '10:00') => msDe(j, h);
const donnees = {
  du, au,
  operations: [
    { id: 'o1', createdBy: 'u_a', createdAt: dans('2026-12-21', '00:00'), statut: 'lance' },          // lundi 00:00 : compté
    { id: 'o2', createdBy: 'u_a', createdAt: dans('2026-12-27', '23:59'), statut: 'en_attente' },     // dimanche 23:59 : compté
    { id: 'o3', createdBy: 'u_a', createdAt: dans('2026-12-20', '23:59'), statut: 'lance' },          // dimanche d'avant : non
    { id: 'o4', createdBy: 'u_a', createdAt: dans('2026-12-28', '00:00'), statut: 'lance' },          // lundi suivant : non
    { id: 'o5', createdBy: 'u_b', createdAt: dans('2026-12-22'), statut: 'lance' },                   // autre employé
    { id: 'o6', createdBy: 'u_a', createdAt: dans('2026-12-22'), statut: 'annule' },                  // annulé : non
    { id: 'o7', createdBy: 'u_a', createdAt: dans('2026-12-22'), statut: 'lance', source: 'import' }, // importé : non
  ],
  sponsorsOuverts: [
    { id: 's1', createdBy: 'u_a', createdAt: dans('2026-12-23'), statut: 'actif' },
    { id: 's2', createdBy: 'u_b', createdAt: dans('2026-12-23'), statut: 'actif' },
  ],
  encaissements: [
    { id: 'e1', createdBy: 'u_a', date: '2026-12-21', montantDzd: 10000 },
    { id: 'e2', createdBy: 'u_a', date: '2026-12-27', montantDzd: 2500 },
    { id: 'e3', createdBy: 'u_a', date: '2026-12-20', montantDzd: 9999 },
    { id: 'e4', createdBy: 'u_b', date: '2026-12-24', montantDzd: 7000 },
    { id: 'e5', createdBy: 'u_a', date: '2026-12-24', montantDzd: 0, montantUsdCents: 500, caisse: 'usdt' },
  ],
  relances: [
    { id: 'r1', uid: 'u_a', clientId: 'c1', type: 'paiement', jour: '2026-12-22' },
    { id: 'r2', uid: 'u_a', clientId: 'c1', type: 'paiement', jour: '2026-12-23' },
    { id: 'r3', uid: 'u_a', clientId: 'c2', type: 'resultats', jour: '2026-12-23' },
    { id: 'r4', uid: 'u_b', clientId: 'c3', type: 'paiement', jour: '2026-12-23' },
    { id: 'r5', uid: 'u_a', clientId: 'c9', type: 'paiement', jour: '2026-12-28' },
  ],
};

test('réalisé par employé : sponsors, encaissé DA, relances, clients distincts ; bornes lundi 00:00 → dimanche 23:59', () => {
  assert.deepEqual(realise({ uid: 'u_a', ...donnees }), { sponsors: 3, encaisseDzd: 12500, relances: 2, clients: 2 });
  assert.deepEqual(realise({ uid: 'u_b', ...donnees }), { sponsors: 2, encaisseDzd: 7000, relances: 1, clients: 1 });
  assert.deepEqual(realise({ uid: 'u_zz', ...donnees }), { sponsors: 0, encaisseDzd: 0, relances: 0, clients: 0 });
});

test('réalisé global (uid null) : toute l\'équipe', () => {
  assert.deepEqual(realise({ uid: null, ...donnees }), { sponsors: 5, encaisseDzd: 19500, relances: 3, clients: 3 });
});

test('progression : lignes des seuls objectifs > 0, reste, pourcentage plafonné, atteint', () => {
  const l = progression({ objectifs: { sponsors: 4, encaisseDzd: 10000, relances: 0, clients: 2 }, uid: 'u_a', ...donnees });
  assert.deepEqual(l.map((x) => x.type), ['sponsors', 'encaisseDzd', 'clients']);
  assert.deepEqual(l[0], { type: 'sponsors', objectif: 4, fait: 3, reste: 1, pct: 75, atteint: false });
  assert.deepEqual(l[1], { type: 'encaisseDzd', objectif: 10000, fait: 12500, reste: 0, pct: 100, atteint: true });
  assert.deepEqual(l[2], { type: 'clients', objectif: 2, fait: 2, reste: 0, pct: 100, atteint: true });
  assert.deepEqual(progression({ objectifs: null, uid: 'u_a', ...donnees }), []);
  assert.equal(progression({ objectifs: { sponsors: 3 }, uid: 'u_a', ...donnees })[0].pct, 100);
  assert.equal(progression({ objectifs: { sponsors: 7 }, uid: 'u_a', ...donnees })[0].pct, 42);   // 3/7 arrondi vers le bas
  assert.ok(TYPES_OBJECTIF.length <= 5);
});

test('la progression ne modifie pas ses entrées et tolère des données absentes ou abîmées', () => {
  const copie = JSON.stringify(donnees);
  progression({ objectifs: { sponsors: 1 }, uid: 'u_a', ...donnees });
  assert.equal(JSON.stringify(donnees), copie);
  assert.deepEqual(realise({ uid: 'u_a', du, au, operations: [null, {}, { createdBy: 'u_a', createdAt: 'x' }], encaissements: [{ createdBy: 'u_a', date: du, montantDzd: 1.5 }], relances: [null] }),
    { sponsors: 0, encaisseDzd: 0, relances: 0, clients: 0 });
});
