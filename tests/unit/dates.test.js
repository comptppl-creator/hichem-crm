import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  jourDe, heureDe, msDe, estJour, estMois, estHeure, ajouterJours, joursEntre, moisDe,
  bornesMois, decalerMois, joursDansMois, bornesSemaine, dansPeriode, minutesEntre,
} from '../../src/core/dates.js';

test('jourDe : exemple du document (UTC+1)', () => {
  assert.equal(jourDe(Date.UTC(2026, 11, 16, 23, 30)), '2026-12-17');
  assert.equal(jourDe(Date.UTC(2026, 11, 16, 22, 59, 59, 999)), '2026-12-16');
  assert.equal(jourDe(Date.UTC(2026, 11, 16, 23, 0, 0, 0)), '2026-12-17');
  assert.equal(jourDe(0), '1970-01-01');
  assert.equal(jourDe(-3_600_001), '1969-12-31');
  assert.equal(jourDe(Date.UTC(2026, 11, 31, 23, 30)), '2027-01-01');
});

test('jourDe : instant absurde → date_invalide', () => {
  for (const v of [NaN, Infinity, null, undefined, '1700000000000', {}, 8.64e15 + 1])
    assert.throws(() => jourDe(v), { code: 'date_invalide' }, String(v));
});

test('heureDe', () => {
  assert.equal(heureDe(Date.UTC(2026, 11, 17, 15, 5)), '16:05');
  assert.equal(heureDe(Date.UTC(2026, 11, 17, 23, 0)), '00:00');
  assert.equal(heureDe(Date.UTC(2026, 11, 17, 22, 59)), '23:59');
  assert.equal(heureDe(0), '01:00');
  assert.throws(() => heureDe(NaN), { code: 'date_invalide' });
});

test('msDe : aller-retour et valeurs', () => {
  assert.equal(msDe('2026-12-17'), Date.UTC(2026, 11, 16, 23, 0));
  assert.equal(msDe('2026-12-17', '16:05'), Date.UTC(2026, 11, 17, 15, 5));
  assert.equal(jourDe(msDe('2026-12-17', '00:00')), '2026-12-17');
  assert.equal(heureDe(msDe('2026-12-17', '23:59')), '23:59');
  assert.equal(jourDe(msDe('2026-12-17', '23:59')), '2026-12-17');
  assert.equal(msDe('2024-02-29', '12:00'), Date.UTC(2024, 1, 29, 11, 0));
});

test('msDe : erreurs', () => {
  assert.throws(() => msDe('2026-02-30'), { code: 'date_invalide' });
  assert.throws(() => msDe('abc'), { code: 'date_invalide' });
  assert.throws(() => msDe(null), { code: 'date_invalide' });
  assert.throws(() => msDe(undefined), { code: 'date_invalide' });
  assert.throws(() => msDe('2026-12-17', '24:00'), { code: 'heure_invalide' });
  assert.throws(() => msDe('2026-12-17', '12:60'), { code: 'heure_invalide' });
  assert.throws(() => msDe('2026-12-17', '9:00'), { code: 'heure_invalide' });
  assert.throws(() => msDe('2026-12-17', null), { code: 'heure_invalide' });
  assert.throws(() => msDe('2026-12-17', 1200), { code: 'heure_invalide' });
});

test('estJour : format et date réelle', () => {
  for (const s of ['2026-12-17', '2024-02-29', '2000-02-29', '2026-01-01', '2026-12-31']) assert.equal(estJour(s), true, s);
  for (const s of ['2026-02-30', '2025-02-29', '1900-02-29', '2026-13-01', '2026-00-10', '2026-12-00', '2026-12-32',
    '2026-4-1', '26-12-17', '2026/12/17', '2026-12-17 ', ' 2026-12-17', '2026-12-17T00:00', '', 'abc',
    null, undefined, 20261217, {}, NaN])
    assert.equal(estJour(s), false, String(s));
});

test('estMois / estHeure', () => {
  for (const s of ['2026-01', '2026-12']) assert.equal(estMois(s), true);
  for (const s of ['2026-00', '2026-13', '2026-1', '2026', '2026-12-01', '', null, undefined, 202612])
    assert.equal(estMois(s), false, String(s));
  for (const s of ['00:00', '23:59', '16:05', '09:30']) assert.equal(estHeure(s), true);
  for (const s of ['24:00', '12:60', '9:30', '12:5', '12h30', '', null, undefined, 1230, '12:30:00'])
    assert.equal(estHeure(s), false, String(s));
});

test('ajouterJours', () => {
  assert.equal(ajouterJours('2026-12-30', 3), '2027-01-02');
  assert.equal(ajouterJours('2026-12-17', 0), '2026-12-17');
  assert.equal(ajouterJours('2027-01-02', -3), '2026-12-30');
  assert.equal(ajouterJours('2026-02-28', 1), '2026-03-01');
  assert.equal(ajouterJours('2024-02-28', 1), '2024-02-29');
  assert.equal(ajouterJours('2024-02-29', 1), '2024-03-01');
  assert.equal(ajouterJours('2026-12-10', 6), '2026-12-16');
  assert.equal(ajouterJours('2026-01-01', -1), '2025-12-31');
  assert.equal(ajouterJours('2026-01-01', 365), '2027-01-01');
  assert.equal(ajouterJours('2026-12-31', 1), '2027-01-01');
});

test('ajouterJours : erreurs', () => {
  assert.throws(() => ajouterJours('2026-02-30', 1), { code: 'date_invalide' });
  assert.throws(() => ajouterJours(null, 1), { code: 'date_invalide' });
  assert.throws(() => ajouterJours('2026-12-17', 1.5), { code: 'entier_attendu' });
  assert.throws(() => ajouterJours('2026-12-17', NaN), { code: 'entier_attendu' });
  assert.throws(() => ajouterJours('2026-12-17', '1'), { code: 'entier_attendu' });
});

test('joursEntre : exemple, changement d’année, février, signe', () => {
  assert.equal(joursEntre('2026-12-10', '2026-12-17'), 7);
  assert.equal(joursEntre('2026-12-17', '2026-12-10'), -7);
  assert.equal(joursEntre('2026-12-17', '2026-12-17'), 0);
  assert.equal(joursEntre('2026-12-31', '2027-01-01'), 1);
  assert.equal(joursEntre('2026-02-28', '2026-03-01'), 1);
  assert.equal(joursEntre('2024-02-28', '2024-03-01'), 2);
  assert.equal(joursEntre('2026-01-01', '2027-01-01'), 365);
  assert.equal(joursEntre('2024-01-01', '2025-01-01'), 366);
  assert.ok(Object.is(joursEntre('2026-12-17', '2026-12-17'), 0));
  assert.throws(() => joursEntre('x', '2026-12-17'), { code: 'date_invalide' });
  assert.throws(() => joursEntre('2026-12-17', null), { code: 'date_invalide' });
});

test('moisDe', () => {
  assert.equal(moisDe('2026-12-17'), '2026-12');
  assert.equal(moisDe('2027-01-01'), '2027-01');
  assert.throws(() => moisDe('2026-12'), { code: 'date_invalide' });
  assert.throws(() => moisDe(null), { code: 'date_invalide' });
});

test('bornesMois et joursDansMois', () => {
  assert.deepEqual(bornesMois('2027-02'), { du: '2027-02-01', au: '2027-02-28' });
  assert.deepEqual(bornesMois('2028-02'), { du: '2028-02-01', au: '2028-02-29' });
  assert.deepEqual(bornesMois('2026-12'), { du: '2026-12-01', au: '2026-12-31' });
  assert.deepEqual(bornesMois('2026-04'), { du: '2026-04-01', au: '2026-04-30' });
  assert.equal(joursDansMois('2026-01'), 31);
  assert.equal(joursDansMois('2026-02'), 28);
  assert.equal(joursDansMois('2024-02'), 29);
  assert.equal(joursDansMois('1900-02'), 28);
  assert.equal(joursDansMois('2000-02'), 29);
  assert.equal(joursDansMois('2026-06'), 30);
  assert.throws(() => bornesMois('2026-13'), { code: 'mois_invalide' });
  assert.throws(() => bornesMois(null), { code: 'mois_invalide' });
  assert.throws(() => joursDansMois('2026-12-01'), { code: 'mois_invalide' });
});

test('decalerMois', () => {
  assert.equal(decalerMois('2026-12', 1), '2027-01');
  assert.equal(decalerMois('2026-01', -1), '2025-12');
  assert.equal(decalerMois('2026-12', 0), '2026-12');
  assert.equal(decalerMois('2026-06', 12), '2027-06');
  assert.equal(decalerMois('2026-06', -18), '2024-12');
  assert.equal(decalerMois('2026-01', -12), '2025-01');
  assert.equal(decalerMois('2026-11', 25), '2028-12');
  assert.throws(() => decalerMois('2026-13', 1), { code: 'mois_invalide' });
  assert.throws(() => decalerMois('2026-12', 0.5), { code: 'entier_attendu' });
});

test('bornesSemaine : dimanche → samedi', () => {
  // 2026-12-17 est un jeudi
  assert.deepEqual(bornesSemaine('2026-12-17'), { du: '2026-12-13', au: '2026-12-19' });
  assert.deepEqual(bornesSemaine('2026-12-13'), { du: '2026-12-13', au: '2026-12-19' }); // dimanche
  assert.deepEqual(bornesSemaine('2026-12-19'), { du: '2026-12-13', au: '2026-12-19' }); // samedi
  assert.deepEqual(bornesSemaine('2026-12-20'), { du: '2026-12-20', au: '2026-12-26' });
  assert.deepEqual(bornesSemaine('2027-01-01'), { du: '2026-12-27', au: '2027-01-02' }); // changement d'année
  assert.throws(() => bornesSemaine('2026-02-30'), { code: 'date_invalide' });
});

test('dansPeriode : bornes incluses et non bornées', () => {
  assert.equal(dansPeriode('2026-12-17', '2026-12-17', '2026-12-17'), true);
  assert.equal(dansPeriode('2026-12-16', '2026-12-17', '2026-12-20'), false);
  assert.equal(dansPeriode('2026-12-21', '2026-12-17', '2026-12-20'), false);
  assert.equal(dansPeriode('2026-12-20', '2026-12-17', '2026-12-20'), true);
  assert.equal(dansPeriode('2026-12-17', null, '2026-12-20'), true);
  assert.equal(dansPeriode('2026-12-17', '2026-12-01', null), true);
  assert.equal(dansPeriode('2026-12-17', null, null), true);
  assert.equal(dansPeriode('2026-12-17', undefined, undefined), true);
  assert.equal(dansPeriode('2026-12-25', null, '2026-12-20'), false);
  assert.equal(dansPeriode('2026-11-25', '2026-12-01', null), false);
  assert.equal(dansPeriode(null, null, null), false);
  assert.equal(dansPeriode('', '2026-01-01', null), false);
  assert.equal(dansPeriode(undefined, null, null), false);
});

test('minutesEntre', () => {
  assert.equal(minutesEntre(0, 600_000), 10);
  assert.equal(minutesEntre(600_000, 0), -10);
  assert.equal(minutesEntre(0, 0), 0);
  assert.equal(minutesEntre(0, 90_000), 2);      // 1,5 min → 2 (demi s'éloignant de zéro)
  assert.equal(minutesEntre(0, -90_000), -2);
  assert.equal(minutesEntre(0, 89_999), 1);
  assert.equal(minutesEntre(0, 29_999), 0);
  assert.equal(minutesEntre(msDe('2026-12-17', '10:00'), msDe('2026-12-17', '11:40')), 100);
});
