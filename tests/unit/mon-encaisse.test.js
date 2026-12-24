import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PERIODES_ENCAISSE, bornesPeriodeEncaisse, debutChargementEncaisse, encaissementsDe, monEncaisse,
} from '../../src/core/mon-encaisse.js';

const enc = (id, createdBy, date, caisse, montantDzd, extra = {}) => ({ id, createdBy, date, caisse, montantDzd,
  montantUsdCents: caisse === 'usdt' ? 1000 : 0, createdAt: Date.parse(`${date}T10:00:00Z`), ...extra });
const liste = [
  enc('e1', 'u_douaa', '2026-12-18', 'baridimob', 12000),
  enc('e2', 'u_douaa', '2026-12-18', 'liquide', 5000),
  enc('e3', 'u_wissem', '2026-12-18', 'liquide', 90000),        // un autre employé
  enc('e4', 'u_douaa', '2026-12-14', 'usdt', 2500),              // semaine (dimanche 13 → samedi 19)
  enc('e5', 'u_douaa', '2026-12-02', 'liquide', 1000),           // mois
  enc('e6', 'u_douaa', '2026-11-30', 'liquide', 7777),           // hors mois
  enc('e7', 'u_douaa', '2026-12-18', 'liquide', 1.5),            // montant invalide : ignoré dans les totaux
  null,
];

test('périodes : jour, semaine (dimanche → samedi), mois', () => {
  assert.deepEqual(PERIODES_ENCAISSE, ['jour', 'semaine', 'mois']);
  assert.deepEqual(bornesPeriodeEncaisse('jour', '2026-12-18'), { du: '2026-12-18', au: '2026-12-18' });
  assert.deepEqual(bornesPeriodeEncaisse('semaine', '2026-12-18'), { du: '2026-12-13', au: '2026-12-18' });
  assert.deepEqual(bornesPeriodeEncaisse('mois', '2026-12-18'), { du: '2026-12-01', au: '2026-12-18' });
  assert.deepEqual(bornesPeriodeEncaisse('inconnu', '2026-12-18'), { du: '2026-12-18', au: '2026-12-18' });
});
test('chargement : depuis le plus ancien du début de semaine et du début de mois', () => {
  assert.equal(debutChargementEncaisse('2026-12-18'), '2026-12-01');
  assert.equal(debutChargementEncaisse('2026-12-02'), '2026-11-29');
});
test('seulement les encaissements de ce compte (createdBy)', () => {
  assert.deepEqual(encaissementsDe(liste, 'u_douaa').map((e) => e.id), ['e1', 'e2', 'e4', 'e5', 'e6', 'e7']);
  assert.deepEqual(encaissementsDe(liste, null), []);
  assert.deepEqual(encaissementsDe(null, 'u_douaa'), []);
});
test('mon encaissé du jour : total et par mode, jamais l’argent des autres', () => {
  const r = monEncaisse(liste, { uid: 'u_douaa', ...bornesPeriodeEncaisse('jour', '2026-12-18') });
  assert.equal(r.totalDzd, 17000);
  assert.equal(r.n, 3);
  assert.deepEqual(r.parMode.map((m) => [m.caisse, m.totalDzd, m.n]), [['liquide', 5000, 2], ['baridimob', 12000, 1], ['usdt', 0, 0]]);
  assert.ok(r.lignes.every((e) => e.createdBy === 'u_douaa'));
  assert.ok(Number.isSafeInteger(r.totalDzd));
});
test('semaine et mois ; dollars comptés à part ; lignes du plus récent au plus ancien', () => {
  const s = monEncaisse(liste, { uid: 'u_douaa', ...bornesPeriodeEncaisse('semaine', '2026-12-18') });
  assert.equal(s.totalDzd, 19500);
  assert.equal(s.parMode.find((m) => m.caisse === 'usdt').totalUsdCents, 1000);
  const m = monEncaisse(liste, { uid: 'u_douaa', ...bornesPeriodeEncaisse('mois', '2026-12-18') });
  assert.equal(m.totalDzd, 20500);
  assert.deepEqual(m.lignes.map((e) => e.id).slice(-2), ['e4', 'e5']);
  const autre = monEncaisse(liste, { uid: 'u_wissem', du: '2026-12-01', au: '2026-12-18' });
  assert.equal(autre.totalDzd, 90000);
  assert.equal(monEncaisse([], { uid: 'x', du: '2026-12-01', au: '2026-12-18' }).totalDzd, 0);
});

const rmb = (id, createdBy, date, caisse, montantDzd, extra = {}) => ({ id, createdBy, date, caisse, montantDzd, type: 'remboursement',
  annuleId: null, createdAt: Date.parse(`${date}T11:00:00Z`), ...extra });

test('les remboursements payés par ce compte sont déduits, par mode', () => {
  const remboursements = [
    rmb('r1', 'u_douaa', '2026-12-18', 'liquide', 2000),
    rmb('r2', 'u_wissem', '2026-12-18', 'liquide', 40000),       // payé par un autre compte
    rmb('r3', 'u_douaa', '2026-12-14', 'baridimob', 500),        // cette semaine, pas aujourd'hui
    rmb('r4', 'u_douaa', '2026-12-18', 'liquide', 900),          // annulé : l'argent est revenu
    rmb('a4', 'u_admin', '2026-12-18', 'liquide', 900, { type: 'annulation', annuleId: 'r4' }),
  ];
  const jour = monEncaisse(liste, { uid: 'u_douaa', ...bornesPeriodeEncaisse('jour', '2026-12-18'), remboursements });
  assert.equal(jour.totalDzd, 15000);
  assert.equal(jour.renduDzd, 2000);
  assert.equal(jour.n, 3, 'le nombre reste celui des encaissements');
  assert.deepEqual(jour.parMode.map((m) => [m.caisse, m.totalDzd, m.n]), [['liquide', 3000, 2], ['baridimob', 12000, 1], ['usdt', 0, 0]]);
  assert.deepEqual(jour.lignes.filter((l) => l.rendu).map((l) => l.id), ['r1']);
  const semaine = monEncaisse(liste, { uid: 'u_douaa', ...bornesPeriodeEncaisse('semaine', '2026-12-18'), remboursements });
  assert.equal(semaine.renduDzd, 2500);
});

test('un remboursement sans encaissement donne un total négatif ; sans uid, rien', () => {
  const remboursements = [rmb('r1', 'u_douaa', '2026-12-18', 'liquide', 2000)];
  assert.equal(monEncaisse([], { uid: 'u_douaa', du: '2026-12-18', au: '2026-12-18', remboursements }).totalDzd, -2000);
  assert.equal(monEncaisse([], { uid: null, du: '2026-12-18', au: '2026-12-18', remboursements }).totalDzd, 0);
});
