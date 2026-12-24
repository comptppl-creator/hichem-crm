import { test } from 'node:test';
import assert from 'node:assert/strict';
import { etatInitial, interaction, saisie, aEcrire, prelever, idActivite, resumeActivite, PAUSE_MS } from '../../src/core/activite.js';

const MIN = 60_000;
const T = 1_800_000_000_000;

test('temps actif : seuls les intervalles de 5 minutes au plus entre deux gestes comptent', () => {
  let e = interaction(etatInitial(), T);
  e = interaction(e, T + 2 * MIN);
  e = interaction(e, T + 4 * MIN);
  e = interaction(e, T + 60 * MIN);                 // longue pause : non comptée
  e = interaction(e, T + 61 * MIN);
  assert.equal(prelever(e, T + 61 * MIN).delta.actifMin, 5);
  assert.equal(PAUSE_MS, 5 * MIN);
});
test('écriture au premier geste, puis au plus toutes les 5 minutes ; le reste est gardé', () => {
  let e = interaction(etatInitial(), T);
  assert.equal(aEcrire(e, T), true);
  ({ etat: e } = prelever(e, T));
  e = interaction(e, T + 90_000);
  assert.equal(aEcrire(e, T + 90_000), false);
  assert.equal(aEcrire(e, T + 5 * MIN), true);
  const p = prelever(e, T + 5 * MIN);
  assert.equal(p.delta.actifMin, 1);
  assert.equal(p.etat.resteMs, 30_000);
});
test('saisies comptées et plafonds par écriture (mêmes bornes que les règles)', () => {
  let e = etatInitial();
  for (let i = 0; i < 250; i += 1) e = saisie(e);
  e = { ...e, resteMs: 10 * MIN };
  const p = prelever(e, T);
  assert.deepEqual(p.delta, { actifMin: 6, saisies: 200 });
  assert.equal(p.etat.saisies, 50);
});
test('résumé du jour : chaque employé actif, même sans activité ; trié par nom', () => {
  const u = [{ id: 'b', nom: 'B', role: 'equipe', actif: true }, { id: 'a', nom: 'A', role: 'equipe', actif: true },
    { id: 'x', nom: 'X', role: 'admin', actif: true }, { id: 'y', nom: 'Y', role: 'equipe', actif: false }];
  const r = resumeActivite([{ uid: 'b', premiereLe: T, derniereLe: T + MIN, actifMin: 1, saisies: 3 }], u);
  assert.deepEqual(r.map((l) => [l.nom, l.premiereLe, l.actifMin, l.saisies]), [['A', null, 0, 0], ['B', T, 1, 3]]);
  assert.equal(idActivite('u1', '2026-12-24'), 'u1_2026-12-24');
});
