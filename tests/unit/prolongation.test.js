// Lot 11 — prolonger (payant, même sponsor) et mettre en pause un sponsoring à date fixe.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { campagne, campagnesARenouveler } from '../../src/core/operations.js';
import { peutProlonger, peutPauser, cumulProlongation } from '../../src/core/prolongation.js';
import { etatOperation } from '../../src/core/etat-fin.js';
import { sponsorsSuivis, projeterPourClient } from '../../src/core/tracking.js';
import { sponsorDeOperation } from '../../src/core/verification.js';

const racine = { id: 'ope_1', clientId: 'c1', offreId: 'o1', libelle: 'Offre 7 j', plateforme: 'meta', statut: 'lance', date: '2026-12-10',
  jourExecution: '2026-12-10', dureeJours: 7, prixDzd: 3000, budgetUsdCents: 1000 };
const prolonge = { ...racine, id: 'pro_ope_1_a', date: '2026-12-15', jourExecution: '2026-12-15', dureeJours: 3, prixDzd: 1500, budgetUsdCents: 500 };
const racineProlongee = { ...racine, suite: cumulProlongation(racine, prolonge) };

test('la prolongation s\'ajoute au même sponsor : jours, prix et budget cumulés', () => {
  assert.deepEqual(cumulProlongation(racine, prolonge), { jours: 3, dzd: 1500, usd: 500, derniere: 'pro_ope_1_a' });
  assert.equal(cumulProlongation(racineProlongee, { ...prolonge, id: 'pro_ope_1_b' }).jours, 6);
});
test('la fin du sponsor recule ; la ligne de prolongation n\'est pas une campagne à part', () => {
  assert.equal(campagne(racine, '2026-12-12').dernierJour, '2026-12-16');
  assert.equal(campagne(racineProlongee, '2026-12-12').dernierJour, '2026-12-19');
  assert.equal(campagne(prolonge, '2026-12-16'), null);
  assert.equal(etatOperation(prolonge, '2026-12-16').clef, 'prolongation');
});
test('renouvellement, suivi client et contrôle voient UN seul sponsor, avec la nouvelle fin', () => {
  const r = campagnesARenouveler([racineProlongee, prolonge], '2026-12-19', { joursAvant: 1, joursApres: 1 });
  assert.deepEqual(r.map((x) => [x.operation.id, x.dernierJour]), [['ope_1', '2026-12-19']]);
  assert.deepEqual(sponsorsSuivis({ operations: [racineProlongee, prolonge], today: '2026-12-18' }).suivis.map((s) => s.doc.id), ['ope_1']);
  const [s] = projeterPourClient({ client: { id: 'c1', nom: 'X' }, operations: [racineProlongee, prolonge], now: Date.parse('2026-12-18T10:00:00Z') }).sponsors;
  assert.equal(s.fin, '2026-12-19');
  assert.equal(s.dureeJours, 10);
  assert.equal(s.budget, 4500);
  assert.equal(sponsorDeOperation(racineProlongee).dateFin, '2026-12-19');
  assert.equal(sponsorDeOperation(racineProlongee).budgetCrmUsdCents, 1500);
  assert.equal(sponsorDeOperation(prolonge), null);
});
test('pause : la date de fin ne bouge pas ; l\'état affiché est « en pause »', () => {
  const p = { ...racine, suite: { pause: true } };
  assert.equal(campagne(p, '2026-12-12').dernierJour, '2026-12-16');
  assert.equal(etatOperation(p, '2026-12-12').clef, 'pause');
  assert.equal(etatOperation({ ...p, statut: 'termine' }, '2026-12-12').clef, 'termine');
});
test('seul un sponsor lancé ou vérifié (pas une prolongation) se prolonge ou se met en pause', () => {
  for (const f of [peutProlonger, peutPauser]) {
    assert.equal(f(racine), true);
    assert.equal(f({ ...racine, statut: 'verifie' }), true);
    for (const statut of ['en_attente', 'probleme', 'termine']) assert.equal(f({ ...racine, statut }), false);
    assert.equal(f(prolonge), false);
  }
});

test('suivi client : un sponsor en pause se lit « pause », la date de fin ne change pas, aucun montant en USD', () => {
  const op = { id: 'ope_9', clientId: 'c1', statut: 'lance', plateforme: 'meta', offreId: null, prixDzd: 10000, budgetUsdCents: 2000,
    dureeJours: 7, date: '2026-12-18', jourExecution: '2026-12-18', dateExecution: Date.parse('2026-12-18T09:00:00Z') };
  const voir = (o, jour) => projeterPourClient({ client: { id: 'c1', nom: 'X' }, operations: [o], now: Date.parse(`${jour}T10:00:00Z`) }).sponsors[0];
  const actif = voir(op, '2026-12-19');
  const pause = voir({ ...op, suite: { pause: true } }, '2026-12-19');
  assert.equal(pause.statut, 'pause');
  assert.equal(pause.fin, actif.fin);
  assert.deepEqual([pause.devise, pause.budget, pause.budgetPlateforme], ['DZD', 10000, null]);
  assert.equal(voir({ ...op, suite: { pause: true } }, '2026-12-26').statut, 'termine');
});
