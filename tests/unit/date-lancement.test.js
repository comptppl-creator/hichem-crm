import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lancementParDefaut, lireDateLancement } from '../../src/core/date-lancement.js';
import { msDe, jourDe } from '../../src/core/dates.js';

const now = msDe('2027-01-02', '00:30');           // 2 janvier, 00 h 30 (Alger)
const opts = { now, depuis: '2027-01-01', verrou: null };

test('par défaut : maintenant (jour et heure d\'Alger)', () => {
  assert.deepEqual(lancementParDefaut(now), { jour: '2027-01-02', heure: '00:30' });
});

test('maintenant et une date passée après le départ des caisses sont acceptés', () => {
  assert.deepEqual(lireDateLancement({ jour: '2027-01-02', heure: '00:30' }, opts), { ms: now });
  const r = lireDateLancement({ jour: '2027-01-01', heure: '14:00' }, opts);
  assert.equal(jourDe(r.ms), '2027-01-01');
  assert.equal(r.ms, msDe('2027-01-01', '14:00'));
});

test('le jour même du départ des caisses est accepté, la veille est refusée', () => {
  assert.ok(lireDateLancement({ jour: '2027-01-01', heure: '00:00' }, opts).ms);
  assert.deepEqual(lireDateLancement({ jour: '2026-12-31', heure: '23:59' }, opts),
    { erreur: 'lancement_avant_caisses', champ: 'jour', vars: { depuis: '2027-01-01' } });
});

test('le futur est refusé (5 minutes de marge d\'horloge)', () => {
  assert.ok(lireDateLancement({ jour: '2027-01-02', heure: '00:34' }, opts).ms);
  assert.equal(lireDateLancement({ jour: '2027-01-02', heure: '00:40' }, opts).erreur, 'lancement_futur');
  assert.equal(lireDateLancement({ jour: '2027-01-03', heure: '00:00' }, opts).erreur, 'lancement_futur');
});

test('un mois clôturé est refusé', () => {
  const r = lireDateLancement({ jour: '2027-01-05', heure: '10:00' },
    { now: msDe('2027-02-03', '10:00'), depuis: '2027-01-01', verrou: '2027-02-01' });
  assert.deepEqual(r, { erreur: 'lancement_mois_clos', champ: 'jour', vars: { verrou: '2027-02-01' } });
});

test('saisie vide ou invalide', () => {
  assert.equal(lireDateLancement({ jour: null, heure: '10:00' }, opts).erreur, 'date_execution_requise');
  assert.equal(lireDateLancement({ jour: '2027-01-02', heure: '' }, opts).erreur, 'heure_invalide');
  assert.equal(lireDateLancement({ jour: '2027-02-30', heure: '10:00' }, opts).erreur, 'date_execution_requise');
});

test('sans départ des caisses ni verrou : seule la date future est bornée', () => {
  assert.ok(lireDateLancement({ jour: '2026-06-01', heure: '10:00' }, { now }).ms);
});
