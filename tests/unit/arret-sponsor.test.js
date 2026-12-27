import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prixProrata, peutArreter, planArret } from '../../src/core/arret-sponsor.js';
import { campagne, campagnesARenouveler } from '../../src/core/operations.js';
import { projeterPourClient } from '../../src/core/tracking.js';

const op = (o = {}) => ({ id: 'ope_a', clientId: 'c1', clientNom: 'X', libelle: 'Offre', offreId: 'of1', plateforme: 'meta', statut: 'lance',
  prixDzd: 10000, budgetUsdCents: 3000, dureeJours: 5, jourExecution: '2026-12-20', date: '2026-12-20', commandeLe: 1, ...o });

test('prix au prorata : arrondi au dinar le plus proche, jamais plus que le prix', () => {
  assert.equal(prixProrata(10000, 1000, 3000), 3333);
  assert.equal(prixProrata(10000, 2000, 3000), 6667);
  assert.equal(prixProrata(5, 1, 2), 3, 'la moitié monte');
  assert.equal(prixProrata(10000, 3000, 3000), 10000);
  assert.equal(prixProrata(100_000_000_000, 99_999_999, 100_000_000), 99_999_999_000);
});

test('on arrête un sponsoring lancé ou vérifié, une seule fois, jamais une ligne de prolongation', () => {
  assert.equal(peutArreter(op()), true);
  assert.equal(peutArreter(op({ statut: 'verifie' })), true);
  for (const o of [{ statut: 'en_attente' }, { statut: 'termine' }, { statut: 'probleme' }, { arret: { le: 1 } }, { id: 'pro_ope_a_x' }]) assert.equal(peutArreter(op(o)), false);
});

test('plan : nouveau prix, baisse de la dette ; bornes', () => {
  const p = planArret(op(), [], 1200);
  assert.deepEqual([p.totalAncien, p.totalNouveau, p.delta, p.totalBudget], [10000, 4000, -6000, 3000]);
  assert.deepEqual(p.lignes.map((l) => [l.id, l.prix, l.consomme]), [['ope_a', 4000, 1200]]);
  assert.throws(() => planArret(op(), [], 0), (e) => e.code === 'montant_invalide');
  assert.throws(() => planArret(op(), [], 3001), (e) => e.code === 'consomme_trop_grand');
});

test('prolongations : le consommé remplit l’origine puis les lignes, chacune à son prix', () => {
  const o = op({ suite: { jours: 6, dzd: 9000, usd: 4000 } });
  const l1 = { id: 'pro_ope_a_1', statut: 'lance', prixDzd: 3000, budgetUsdCents: 1000, createdAt: 1 };
  const l2 = { id: 'pro_ope_a_2', statut: 'en_attente', prixDzd: 6000, budgetUsdCents: 3000, createdAt: 2 };
  const annulee = { id: 'pro_ope_a_3', statut: 'probleme', prixDzd: 1, budgetUsdCents: 1, createdAt: 3 };
  const p = planArret(o, [l2, annulee, l1], 3500);
  assert.deepEqual(p.lignes.map((l) => [l.id, l.consomme, l.prix]), [['ope_a', 3000, 10000], ['pro_ope_a_1', 500, 1500], ['pro_ope_a_2', 0, 0]]);
  assert.deepEqual([p.totalBudget, p.totalAncien, p.totalNouveau, p.suite.dzd, p.suite.usd], [7000, 19000, 11500, 1500, 500]);
});

test('une ligne de prolongation déjà terminée reste due', () => {
  const l1 = { id: 'pro_ope_a_1', statut: 'termine', prixDzd: 3000, budgetUsdCents: 1000, createdAt: 1 };
  const p = planArret(op({ suite: { jours: 3, dzd: 3000, usd: 1000 } }), [l1], 2500);
  assert.deepEqual([p.lignes.length, p.lignes[0].consomme, p.totalNouveau, p.suite.dzd], [1, 1500, 8000, 3000]);
  assert.throws(() => planArret(op(), [l1], 1000), (e) => e.code === 'consomme_trop_petit');
});

test('après l’arrêt : la campagne finit le jour de l’arrêt, pas de relance, le client voit « arrêté » sans dollars', () => {
  const le = Date.UTC(2026, 11, 22, 10);
  const o = op({ statut: 'termine', prixDzd: 4000, budgetUsdCents: 1200, offreId: null, arret: { le, par: 'u', prixAvantDzd: 10000, budgetAvantUsdCents: 3000, statutAvant: 'lance' } });
  assert.deepEqual(campagne(o, '2026-12-23'), { debut: '2026-12-20', dernierJour: '2026-12-22', etat: 'finie', joursRestants: 0 });
  assert.deepEqual(campagnesARenouveler([o], '2026-12-23'), []);
  const s = projeterPourClient({ client: { nom: 'X' }, operations: [o], now: le + 3600_000 }).sponsors;
  assert.deepEqual([s.length, s[0].statut, s[0].devise, s[0].budget, s[0].fin], [1, 'arrete', 'DZD', 4000, '2026-12-22']);
  assert.equal(projeterPourClient({ client: { nom: 'X' }, operations: [o], now: le + 9 * 86_400_000 }).sponsors.length, 0);
});
