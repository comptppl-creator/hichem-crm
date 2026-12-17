import test from 'node:test';
import assert from 'node:assert/strict';
import { totalDzdAchat, tauxActuel, tauxMoyen, controleTaux, avertissementsAchat } from '../../src/core/usd-purchases.js';
import { ErreurMetier } from '../../src/core/erreurs.js';

function leveCode(fn, code) {
  assert.throws(fn, (e) => e instanceof ErreurMetier && e.code === code);
}

test('totalDzdAchat : exemples (§7.10, §7.8, inv-rules §5)', () => {
  assert.equal(totalDzdAchat(50000, 255), 127500);
  assert.equal(totalDzdAchat(50000, 240), 120000);
  assert.equal(totalDzdAchat(50000, 252), 126000); // 500 $ corrigé à 252 → 126 000
  assert.equal(totalDzdAchat(1006, 255), 2565);
  assert.equal(totalDzdAchat(100, 252.5), 253); // 252,5 → 253 (demi s'éloignant de zéro)
  assert.equal(totalDzdAchat(1, 250), 3);
  assert.equal(totalDzdAchat(100_000_000, 1000), 1_000_000_000);
});

test('totalDzdAchat : rejets montant (0, négatif, NaN, flottant, trop grand) et taux', () => {
  leveCode(() => totalDzdAchat(0, 255), 'positif_attendu');
  leveCode(() => totalDzdAchat(-500, 255), 'positif_attendu');
  leveCode(() => totalDzdAchat(NaN, 255), 'montant_invalide');
  leveCode(() => totalDzdAchat(500.5, 255), 'montant_invalide');
  leveCode(() => totalDzdAchat('50000', 255), 'montant_invalide');
  leveCode(() => totalDzdAchat(null, 255), 'montant_invalide');
  leveCode(() => totalDzdAchat(100_000_001, 255), 'trop_grand');
  leveCode(() => totalDzdAchat(50000, 0), 'taux_invalide');
  leveCode(() => totalDzdAchat(50000, -255), 'taux_invalide');
  leveCode(() => totalDzdAchat(50000, NaN), 'taux_invalide');
  leveCode(() => totalDzdAchat(50000, Infinity), 'taux_invalide');
  leveCode(() => totalDzdAchat(50000, null), 'taux_invalide');
});

test('tauxActuel : dernier achat par date puis createdAt ; défaut sinon', () => {
  const achats = [
    { date: '2026-12-10', createdAt: 100, taux: 250 },
    { date: '2026-12-15', createdAt: 50, taux: 252.5 },
    { date: '2026-12-15', createdAt: 40, taux: 260 },
    { date: '2026-12-01', createdAt: 999, taux: 240 },
  ];
  assert.equal(tauxActuel(achats, 255), 252.5);
  assert.equal(tauxActuel([...achats].reverse(), 255), 252.5); // indépendant de l'ordre
  assert.equal(tauxActuel([], 255), 255);
  assert.equal(tauxActuel(null, 255), 255);
  // taux ≤ 0 ou illisible ignoré
  assert.equal(tauxActuel([{ date: '2026-12-20', taux: 0 }, { date: '2026-12-19', taux: NaN }, { date: '2026-12-18', taux: '300' }, { date: '2026-12-01', taux: 245 }], 255), 245);
  assert.equal(tauxActuel([{ date: '2026-12-20', taux: -1 }], 255), 255);
  // date illisible = plus ancien
  assert.equal(tauxActuel([{ date: null, createdAt: 9e12, taux: 300 }, { date: '2026-01-01', createdAt: 0, taux: 249 }], 255), 249);
  // ne modifie pas la liste
  const copie = JSON.stringify(achats);
  tauxActuel(achats, 1);
  assert.equal(JSON.stringify(achats), copie);
});

test('tauxMoyen : pondéré par les dollars, période incluse, taux hors limites exclus', () => {
  const achats = [
    { date: '2026-12-01', usdCents: 50000, taux: 240, totalDzd: 120000 },
    { date: '2026-12-31', usdCents: 50000, taux: 260, totalDzd: 130000 },
    { date: '2026-12-15', usdCents: 50000, taux: 2400, totalDzd: 1200000 }, // extrême (inv-rules §5)
    { date: '2026-12-15', usdCents: 50000, taux: 99, totalDzd: 49500 },
    { date: '2027-01-01', usdCents: 50000, taux: 300, totalDzd: 150000 },
  ];
  assert.equal(tauxMoyen(achats, '2026-12-01', '2026-12-31'), 250);
  assert.equal(tauxMoyen(achats, '2026-12-01', '2026-12-01'), 240);
  assert.equal(tauxMoyen(achats, null, null), 266.67); // 400 000 DA / 1 500 $ = 266,666… → 266,67
  assert.equal(tauxMoyen(achats, '2026-12-02', '2026-12-30'), null);
  assert.equal(tauxMoyen([], null, null), null);
});

test('tauxMoyen : arrondi à 2 décimales et bornes de TAUX_LIMITES incluses', () => {
  const achats = [
    { date: '2026-12-01', usdCents: 30000, taux: 250, totalDzd: 75000 },
    { date: '2026-12-02', usdCents: 70000, taux: 255.55, totalDzd: 178885 },
  ];
  // 253 885 × 100 / 100 000 = 253,885 → 253,89
  assert.equal(tauxMoyen(achats, null, null), 253.89);
  assert.equal(tauxMoyen([{ date: '2026-12-01', usdCents: 100, taux: 100, totalDzd: 100 }], null, null), 100);
  assert.equal(tauxMoyen([{ date: '2026-12-01', usdCents: 100, taux: 1000, totalDzd: 1000 }], null, null), 1000);
  // montants invalides ignorés
  assert.equal(tauxMoyen([{ date: '2026-12-01', usdCents: 0, taux: 250, totalDzd: 100 }, { date: '2026-12-01', usdCents: 100, taux: 250, totalDzd: NaN }], null, null), null);
});

test('controleTaux : bornes', () => {
  assert.equal(controleTaux(255), 'ok');
  assert.equal(controleTaux(240), 'ok');
  assert.equal(controleTaux(265), 'ok');
  assert.equal(controleTaux(239.99), 'inhabituel');
  assert.equal(controleTaux(265.01), 'inhabituel');
  assert.equal(controleTaux(200), 'inhabituel');
  assert.equal(controleTaux(400), 'inhabituel');
  assert.equal(controleTaux(100), 'inhabituel');
  assert.equal(controleTaux(1000), 'inhabituel');
  assert.equal(controleTaux(99.99), 'impossible');
  assert.equal(controleTaux(1000.01), 'impossible');
  assert.equal(controleTaux(2400), 'impossible');
  assert.equal(controleTaux(0), 'impossible');
  assert.equal(controleTaux(-255), 'impossible');
  assert.equal(controleTaux(NaN), 'impossible');
  assert.equal(controleTaux(null), 'impossible');
  assert.equal(controleTaux('255'), 'impossible');
});

test('avertissementsAchat', () => {
  assert.deepEqual(avertissementsAchat({ usdCents: 50000, taux: 255 }), []);
  assert.deepEqual(avertissementsAchat({ usdCents: 50000, taux: 150 }), ['taux_inhabituel']);
  assert.deepEqual(avertissementsAchat({ usdCents: 500000, taux: 255 }), []); // 5 000 $ pile : pas gros
  assert.deepEqual(avertissementsAchat({ usdCents: 500001, taux: 255 }), ['gros_montant']);
  assert.deepEqual(avertissementsAchat({ usdCents: 600000, taux: 450 }), ['taux_inhabituel', 'gros_montant']);
  assert.deepEqual(avertissementsAchat({ usdCents: 100, taux: 2400 }), []); // impossible : bloqué par la validation
  assert.deepEqual(avertissementsAchat(null), []);
});
