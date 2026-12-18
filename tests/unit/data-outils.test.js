// Lecture avec repli quand l'index composé Firestore n'est pas publié (fiche client / « Nouveau sponsoring »).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { traduireErreur, estIndexManquant, lireAvecRepli } from '../../src/data/outils.js';

const echecIndex = () => { const e = new Error('The query requires an index.'); e.code = 'failed-precondition'; return traduireErreur(e); };

test('failed-precondition (index manquant) est reconnu après traduction', () => {
  assert.equal(estIndexManquant(echecIndex()), true);
  assert.equal(estIndexManquant(traduireErreur(Object.assign(new Error('x'), { code: 'permission-denied' }))), false);
  assert.equal(estIndexManquant(new Error('autre')), false);
});

test('lireAvecRepli : index manquant → relecture sans tri serveur, tri local (dates absentes en dernier)', async () => {
  const lu = await lireAvecRepli(
    async () => { throw echecIndex(); },
    async () => [{ id: 'a', date: '2026-01-02' }, { id: 'b' }, { id: 'c', date: '2026-03-01' }],
    (l) => [...l].sort((x, y) => String(y.date ?? '').localeCompare(String(x.date ?? ''))));
  assert.deepEqual(lu.map((d) => d.id), ['c', 'a', 'b']);
});

test('lireAvecRepli : succès → pas de repli ; autre erreur (refus) → remontée telle quelle', async () => {
  let repli = 0;
  assert.deepEqual(await lireAvecRepli(async () => [1], async () => { repli++; return []; }, (l) => l), [1]);
  assert.equal(repli, 0);
  const refus = traduireErreur(Object.assign(new Error('x'), { code: 'permission-denied' }));
  await assert.rejects(lireAvecRepli(async () => { throw refus; }, async () => [], (l) => l), (e) => e.code === 'refuse');
});
