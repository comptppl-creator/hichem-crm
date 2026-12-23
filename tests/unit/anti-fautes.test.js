// Lot 28 — anti-fautes de frappe : budget TOTAL vs par jour, offre inconnue, taux (module pur, jamais bloquant).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diviserCents, analyserSaisie, signatureSaisie, TOLERANCE_DEFAUT_PCT } from '../../src/core/anti-fautes.js';

const offres = [
  { id: 'o14', nom: 'Pack 5 jours', prixDzd: 5000, budgetUsdCents: 1400, dureeJours: 5, actif: true },
  { id: 'o25', nom: 'Pack 10 jours', prixDzd: 9000, budgetUsdCents: 2500, dureeJours: 10, actif: true },
  { id: 'off', nom: 'Ancienne', prixDzd: 3000, budgetUsdCents: 800, dureeJours: 3, actif: false },
];
const ok = { prixDzd: 5000, budgetUsdCents: 1400, dureeJours: 5, taux: 255 };
const codes = (s, o = {}) => analyserSaisie(s, { offres, ...o }).map((a) => a.code);

test('diviserCents : division entière en centimes, arrondi demi vers le haut, jamais de flottant', () => {
  assert.equal(diviserCents(1400, 5), 280);          // 14 $ ÷ 5 = 2,80 $
  assert.equal(diviserCents(1000, 3), 333);          // 3,333… → 3,33
  assert.equal(diviserCents(1001, 2), 501);          // 5,005 → 5,01 (demi vers le haut)
  assert.equal(diviserCents(2, 4), 1);               // 0,5 centime → 1
  assert.equal(diviserCents(1, 4), 0);
  assert.equal(diviserCents(0, 5), 0);
  assert.equal(diviserCents(1400, 0), null);
  assert.equal(diviserCents(1400.5, 5), null);
  assert.equal(diviserCents(-1400, 5), null);
  assert.equal(diviserCents(NaN, 5), null);
});

test('saisie conforme à une offre active : aucun avertissement', () => {
  assert.deepEqual(codes(ok), []);
  assert.deepEqual(codes({ prixDzd: 9000, budgetUsdCents: 2500, dureeJours: 10, taux: 255 }), []);
});

test('cas réel : offre 14 $ pour 5 jours, l\'employé tape 14 $ PAR JOUR = 70 $ → budget_par_jour (sens div), correction 14 $', () => {
  const r = analyserSaisie({ prixDzd: 5000, budgetUsdCents: 7000, dureeJours: 5, taux: 255 }, { offres });
  assert.deepEqual(r.map((a) => a.code), ['budget_par_jour']);   // ni offre_inconnue, ni taux : un seul avertissement, avec correction
  assert.equal(r[0].sens, 'div');
  assert.equal(r[0].offre.id, 'o14');
  assert.equal(r[0].offre.budgetUsdCents, 1400);
});

test('budget par jour (sens mult) : 14 $ saisis pour 5 jours alors que l\'offre est à 70 $ au total (14 × 5 = 70)', () => {
  const o = [{ id: 'o70', nom: 'Pack 70', prixDzd: 20000, budgetUsdCents: 7000, dureeJours: 5, actif: true }];
  const r = analyserSaisie({ prixDzd: 20000, budgetUsdCents: 1400, dureeJours: 5, taux: 255 }, { offres: o });
  assert.deepEqual(r.map((a) => a.code), ['budget_par_jour']);
  assert.equal(r[0].sens, 'mult');
  assert.equal(r[0].offre.budgetUsdCents, 7000);
});

test('budget par jour : exige durée ≥ 2 et le même prix OU la même durée que l\'offre', () => {
  const o = [{ id: 'o70', nom: 'Pack 70', prixDzd: 20000, budgetUsdCents: 7000, dureeJours: 5, actif: true }];
  // durée 7 et prix différent : 10 $ × 7 = 70 $ mais rien d'autre ne colle → simple offre inconnue.
  assert.deepEqual(analyserSaisie({ prixDzd: 12345, budgetUsdCents: 1000, dureeJours: 7, taux: 255 }, { offres: o }).map((a) => a.code), ['offre_inconnue']);
  // même prix, autre durée : accepté.
  assert.deepEqual(analyserSaisie({ prixDzd: 20000, budgetUsdCents: 1000, dureeJours: 7, taux: 255 }, { offres: o }).map((a) => a.code), ['budget_par_jour']);
  // durée 1 : jamais.
  assert.equal(analyserSaisie({ prixDzd: 20000, budgetUsdCents: 7000, dureeJours: 1, taux: 255 }, { offres: o }).some((a) => a.code === 'budget_par_jour'), false);
});

test('13 au lieu de 14 : offre inconnue, l\'offre la plus proche est suggérée', () => {
  const r = analyserSaisie({ ...ok, budgetUsdCents: 1300 }, { offres });
  const a = r.find((x) => x.code === 'offre_inconnue');
  assert.ok(a);
  assert.equal(a.offre.id, 'o14');
  assert.equal(a.offre.budgetUsdCents, 1400);
});

test('prix ou durée erronés : suggestion = offre qui partage le plus de valeurs', () => {
  assert.equal(analyserSaisie({ ...ok, prixDzd: 5500 }, { offres }).find((a) => a.code === 'offre_inconnue').offre.id, 'o14');
  assert.equal(analyserSaisie({ ...ok, dureeJours: 6 }, { offres }).find((a) => a.code === 'offre_inconnue').offre.id, 'o14');
  assert.equal(analyserSaisie({ prixDzd: 9000, budgetUsdCents: 2500, dureeJours: 9, taux: 255 }, { offres }).find((a) => a.code === 'offre_inconnue').offre.id, 'o25');
});

test('offres désactivées, invalides ou catalogue vide : pas d\'avertissement d\'offre', () => {
  // L'offre inactive (3000 / 8 $ / 3 j) n'est pas une référence.
  assert.equal(codes({ prixDzd: 3000, budgetUsdCents: 800, dureeJours: 3, taux: 255 }).includes('offre_inconnue'), true);
  assert.deepEqual(codes(ok, { offres: [] }), []);
  assert.deepEqual(codes(ok, { offres: null }), []);
  assert.deepEqual(codes(ok, { offres: [{ id: 'x', prixDzd: 'a', budgetUsdCents: 1, dureeJours: 1 }, null] }), []);
});

test('saisie incomplète ou illisible : aucun avertissement (le formulaire gère déjà ses erreurs)', () => {
  assert.deepEqual(codes({ prixDzd: null, budgetUsdCents: 1400, dureeJours: 5, taux: 255 }), []);
  assert.deepEqual(codes({ prixDzd: 5000, budgetUsdCents: NaN, dureeJours: 5, taux: 255 }), []);
  assert.deepEqual(codes({ prixDzd: 5000, budgetUsdCents: 1400, dureeJours: 0, taux: 255 }), []);
  assert.deepEqual(codes(undefined), []);
});

test('taux : le coût de la pub au taux du CRM dépasse le prix de plus de la tolérance (±8 %)', () => {
  // 14 $ × 255 = 3 570 DA pour 5 000 DA : normal.
  assert.equal(codes(ok, { offres: [] }).includes('taux_incoherent'), false);
  // 70 $ × 255 = 17 850 DA pour 5 000 DA : budget manifestement trop grand.
  const r = analyserSaisie({ prixDzd: 5000, budgetUsdCents: 7000, dureeJours: 5, taux: 255 }, { offres: [] });
  assert.deepEqual(r.map((a) => a.code), ['taux_incoherent']);
  assert.equal(r[0].vars.coutDzd, 17850);
  // Limite : coût = prix × 1,08 exactement → pas d'avertissement ; 1 DA de plus → avertissement.
  const limite = (cents) => analyserSaisie({ prixDzd: 10000, budgetUsdCents: cents, dureeJours: 5, taux: 100 }, { offres: [] }).map((a) => a.code);
  assert.deepEqual(limite(10800), []);               // 108 $ × 100 = 10 800 DA = 10 000 × 1,08
  assert.deepEqual(limite(10801), ['taux_incoherent']);
});

test('taux : budget minuscule face au prix (virgule oubliée) est signalé ; tolérance configurable', () => {
  // 1,40 $ × 255 = 357 DA pour 5 000 DA (< 25 %).
  assert.deepEqual(analyserSaisie({ prixDzd: 5000, budgetUsdCents: 140, dureeJours: 5, taux: 255 }, { offres: [] }).map((a) => a.code), ['taux_incoherent']);
  assert.equal(TOLERANCE_DEFAUT_PCT, 8);
  // Tolérance 50 % : 70 $ × 255 = 17 850 reste hors tolérance ; 25 $ × 255 = 6 375 (×1,275) passe à 50 % mais pas à 8 %.
  const s = { prixDzd: 5000, budgetUsdCents: 2500, dureeJours: 5, taux: 255 };
  assert.deepEqual(analyserSaisie(s, { offres: [] }).map((a) => a.code), ['taux_incoherent']);
  assert.deepEqual(analyserSaisie(s, { offres: [], tolerancePct: 50 }), []);
  // Taux absent ou invalide : pas de contrôle de taux.
  assert.deepEqual(analyserSaisie({ ...s, taux: null }, { offres: [] }), []);
  assert.deepEqual(analyserSaisie({ ...s, taux: NaN }, { offres: [] }), []);
});

test('taux : sur une saisie exactement égale à une offre, aucun avertissement même si la pub coûte plus que le prix', () => {
  const o = [{ id: 'p', nom: 'Perte', prixDzd: 1000, budgetUsdCents: 1000, dureeJours: 2, actif: true }];
  assert.deepEqual(analyserSaisie({ prixDzd: 1000, budgetUsdCents: 1000, dureeJours: 2, taux: 255 }, { offres: o }), []);
});

test('signatureSaisie : change dès qu\'une valeur change (le « c\'est voulu » ne vaut que pour cette saisie)', () => {
  assert.equal(signatureSaisie(ok), signatureSaisie({ ...ok }));
  assert.notEqual(signatureSaisie(ok), signatureSaisie({ ...ok, budgetUsdCents: 1300 }));
  assert.notEqual(signatureSaisie(ok), signatureSaisie({ ...ok, dureeJours: 6 }));
});
