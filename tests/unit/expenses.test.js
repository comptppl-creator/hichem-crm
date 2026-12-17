import test from 'node:test';
import assert from 'node:assert/strict';
import { estCategoriePaie, totalParCategorie, depensesChargesFixes, valeurDepenseUsdt } from '../../src/core/expenses.js';
import { ErreurMetier } from '../../src/core/erreurs.js';
import { CATEGORIES } from '../../src/core/constants.js';

function leveCode(fn, code) {
  assert.throws(fn, (e) => e instanceof ErreurMetier && e.code === code);
}

test('estCategoriePaie : les 4 catégories de paie seulement', () => {
  for (const c of ['salaire', 'acompte', 'prime', 'avance_salaire']) assert.equal(estCategoriePaie(c), true);
  for (const c of ['loyer', 'internet_telephone', 'transport', 'materiel', 'pub_interne', 'autre', '', null, undefined, 'Salaire']) {
    assert.equal(estCategoriePaie(c), false);
  }
});

test('totalParCategorie : période incluse, tri par total décroissant', () => {
  const deps = [
    { date: '2026-12-01', categorie: 'loyer', montantDzd: 30000 },
    { date: '2026-12-31', categorie: 'transport', montantDzd: 1000 },
    { date: '2026-12-15', categorie: 'transport', montantDzd: 2500 },
    { date: '2026-12-10', categorie: 'salaire', montantDzd: 40000 },
    { date: '2026-11-30', categorie: 'loyer', montantDzd: 99999 },
    { date: '2027-01-01', categorie: 'loyer', montantDzd: 99999 },
    { date: '2026-12-12', categorie: 'pub_interne', montantDzd: 2550, montantUsdCents: 1000, caisse: 'usdt' },
  ];
  assert.deepEqual(totalParCategorie(deps, '2026-12-01', '2026-12-31'), [
    { categorie: 'salaire', totalDzd: 40000, n: 1 },
    { categorie: 'loyer', totalDzd: 30000, n: 1 },
    { categorie: 'transport', totalDzd: 3500, n: 2 },
    { categorie: 'pub_interne', totalDzd: 2550, n: 1 },
  ]);
});

test('totalParCategorie : catégorie inconnue → autre, montant invalide → 0 mais compté, égalité → ordre CATEGORIES', () => {
  const deps = [
    { date: '2026-12-01', categorie: 'bizarre', montantDzd: 100 },
    { date: '2026-12-01', categorie: 'autre', montantDzd: 50 },
    { date: '2026-12-01', categorie: 'materiel', montantDzd: NaN },
    { date: '2026-12-01', categorie: 'transport', montantDzd: 150 },
    { date: 'pas-une-date', categorie: 'loyer', montantDzd: 1 },
    null,
  ];
  assert.deepEqual(totalParCategorie(deps, null, null), [
    { categorie: 'transport', totalDzd: 150, n: 1 },
    { categorie: 'autre', totalDzd: 150, n: 2 },
    { categorie: 'materiel', totalDzd: 0, n: 1 },
  ]);
  assert.deepEqual(totalParCategorie([], '2026-12-01', '2026-12-31'), []);
  assert.deepEqual(totalParCategorie(undefined), []);
});

test('totalParCategorie : la somme des totaux = Σ dépenses de la période (propriété)', () => {
  const deps = Array.from({ length: 100 }, (_, i) => ({
    date: `2026-12-${String(1 + (i % 28)).padStart(2, '0')}`, categorie: CATEGORIES[i % CATEGORIES.length], montantDzd: 100 + i * 37,
  }));
  const r = totalParCategorie(deps, '2026-12-05', '2026-12-20');
  const attendu = deps.filter((d) => d.date >= '2026-12-05' && d.date <= '2026-12-20').reduce((s, d) => s + d.montantDzd, 0);
  assert.equal(r.reduce((s, g) => s + g.totalDzd, 0), attendu);
  for (let i = 1; i < r.length; i++) assert.ok(r[i - 1].totalDzd >= r[i].totalDzd);
});

const CHARGES = [
  { id: 'loyer1', libelle: 'Loyer local', categorie: 'loyer', caisse: 'liquide', montantDzd: 30000, jour: 5, actif: true },
  { id: 'net', libelle: 'Internet', categorie: 'internet_telephone', caisse: 'baridimob', montantDzd: 3500, jour: 28, actif: true },
  { id: 'vieux', libelle: 'Ancien', categorie: 'autre', caisse: 'liquide', montantDzd: 100, jour: 1, actif: false },
];

test('depensesChargesFixes : une dépense par charge active, id déterministe, document complet', () => {
  const r = depensesChargesFixes(CHARGES, '2027-02', []);
  assert.deepEqual(r, [
    { id: 'cf_loyer1_2027-02', date: '2027-02-05', categorie: 'loyer', libelle: 'Loyer local', caisse: 'liquide', montantDzd: 30000,
      montantUsdCents: 0, employeId: null, periode: null, chargeFixeId: 'loyer1', avanceId: null, note: '' },
    { id: 'cf_net_2027-02', date: '2027-02-28', categorie: 'internet_telephone', libelle: 'Internet', caisse: 'baridimob', montantDzd: 3500,
      montantUsdCents: 0, employeId: null, periode: null, chargeFixeId: 'net', avanceId: null, note: '' },
  ]);
});

test('depensesChargesFixes : idempotence (ids existants omis), jour sur 2 chiffres', () => {
  const premier = depensesChargesFixes(CHARGES, '2026-12', []);
  assert.equal(premier.length, 2);
  assert.deepEqual(depensesChargesFixes(CHARGES, '2026-12', premier), []);
  assert.deepEqual(depensesChargesFixes(CHARGES, '2026-12', [{ id: 'cf_net_2026-12' }]).map((d) => d.id), ['cf_loyer1_2026-12']);
  assert.equal(premier[0].date, '2026-12-05');
  // une même charge listée deux fois ne produit qu'une dépense
  assert.equal(depensesChargesFixes([CHARGES[0], CHARGES[0]], '2026-12', null).length, 1);
  assert.deepEqual(depensesChargesFixes([], '2026-12', []), []);
  assert.deepEqual(depensesChargesFixes(null, '2026-12', null), []);
});

test('depensesChargesFixes : ne modifie pas ses arguments', () => {
  const avant = JSON.stringify(CHARGES);
  const ex = [{ id: 'x' }];
  depensesChargesFixes(CHARGES, '2026-12', ex);
  assert.equal(JSON.stringify(CHARGES), avant);
  assert.deepEqual(ex, [{ id: 'x' }]);
});

test('depensesChargesFixes : rejets (mois, montant 0/négatif/NaN/flottant, jour, catégorie de paie, caisse usdt)', () => {
  const c = CHARGES[0];
  leveCode(() => depensesChargesFixes([c], '2026-13', []), 'mois_invalide');
  leveCode(() => depensesChargesFixes([c], '2026-1', []), 'mois_invalide');
  leveCode(() => depensesChargesFixes([c], null, []), 'mois_invalide');
  leveCode(() => depensesChargesFixes([{ ...c, montantDzd: 0 }], '2026-12', []), 'positif_attendu');
  leveCode(() => depensesChargesFixes([{ ...c, montantDzd: -100 }], '2026-12', []), 'positif_attendu');
  leveCode(() => depensesChargesFixes([{ ...c, montantDzd: NaN }], '2026-12', []), 'montant_invalide');
  leveCode(() => depensesChargesFixes([{ ...c, montantDzd: 100.5 }], '2026-12', []), 'montant_invalide');
  leveCode(() => depensesChargesFixes([{ ...c, montantDzd: 2_000_000_000 }], '2026-12', []), 'trop_grand');
  leveCode(() => depensesChargesFixes([{ ...c, jour: 29 }], '2026-12', []), 'date_invalide');
  leveCode(() => depensesChargesFixes([{ ...c, jour: 0 }], '2026-12', []), 'date_invalide');
  leveCode(() => depensesChargesFixes([{ ...c, jour: 1.5 }], '2026-12', []), 'date_invalide');
  leveCode(() => depensesChargesFixes([{ ...c, categorie: 'salaire' }], '2026-12', []), 'valeur_inconnue');
  leveCode(() => depensesChargesFixes([{ ...c, categorie: 'inconnue' }], '2026-12', []), 'valeur_inconnue');
  leveCode(() => depensesChargesFixes([{ ...c, caisse: 'usdt' }], '2026-12', []), 'valeur_inconnue');
  leveCode(() => depensesChargesFixes([{ ...c, id: '' }], '2026-12', []), 'requis');
  // une charge inactive invalide n'est pas vérifiée
  assert.deepEqual(depensesChargesFixes([{ ...c, montantDzd: -1, actif: false }], '2026-12', []), []);
  // une charge déjà générée n'est pas revalidée
  assert.deepEqual(depensesChargesFixes([{ ...c, montantDzd: -1 }], '2026-12', [{ id: 'cf_loyer1_2026-12' }]), []);
});

test('depensesChargesFixes : bornes du jour 1 et 28', () => {
  const r = depensesChargesFixes([{ ...CHARGES[0], jour: 1 }, { ...CHARGES[1], jour: 28 }], '2027-02', []);
  assert.deepEqual(r.map((d) => d.date), ['2027-02-01', '2027-02-28']);
  for (const d of r) assert.equal(d.date.slice(0, 7), '2027-02');
});

test('valeurDepenseUsdt : exemples et arrondi unique', () => {
  assert.equal(valeurDepenseUsdt(1000, 255), 2550); // exemple §7.8
  assert.equal(valeurDepenseUsdt(1000, 250), 2500); // exemple §7.9
  assert.equal(valeurDepenseUsdt(1006, 255), 2565); // reçu Meta 10,06 $
  assert.equal(valeurDepenseUsdt(1, 250), 3); // 2,5 → 3
  assert.equal(valeurDepenseUsdt(1, 252.5), 3); // 2,525 → 3
  assert.equal(valeurDepenseUsdt(10000, 252.5), 25250);
});

test('valeurDepenseUsdt : rejets', () => {
  leveCode(() => valeurDepenseUsdt(0, 250), 'positif_attendu');
  leveCode(() => valeurDepenseUsdt(-100, 250), 'positif_attendu');
  leveCode(() => valeurDepenseUsdt(NaN, 250), 'montant_invalide');
  leveCode(() => valeurDepenseUsdt(10.06, 250), 'montant_invalide');
  leveCode(() => valeurDepenseUsdt(100_000_001, 250), 'trop_grand');
  leveCode(() => valeurDepenseUsdt(100, 0), 'taux_invalide');
  leveCode(() => valeurDepenseUsdt(100, -1), 'taux_invalide');
  leveCode(() => valeurDepenseUsdt(100, NaN), 'taux_invalide');
  leveCode(() => valeurDepenseUsdt(100, '250'), 'taux_invalide');
});
