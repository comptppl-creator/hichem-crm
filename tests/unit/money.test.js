import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  entier, arrondi, round1, round2, somme, usdCentsVersDzd, dzdVersUsdCents,
  lireDzd, lireUsdCents, lireTaux, formatDzd, formatUsd, formatTaux, margeParDollar,
} from '../../src/core/money.js';

const N = '\u00A0';

test('entier', () => {
  assert.equal(entier(12), 12);
  assert.equal(entier(-7), -7);
  assert.equal(entier(0), 0);
  assert.equal(entier(12.5), 0);
  assert.equal(entier('3'), 0);
  for (const v of [NaN, Infinity, -Infinity, null, undefined, {}, [], true, 2 ** 53, Number.MAX_VALUE, 1n])
    assert.equal(entier(v), 0, String(v));
  assert.equal(entier(Number.MAX_SAFE_INTEGER), Number.MAX_SAFE_INTEGER);
});

test('arrondi : demi s’éloignant de zéro', () => {
  assert.equal(arrondi(2.5), 3);
  assert.equal(arrondi(-2.5), -3);
  assert.equal(arrondi(2666.67), 2667);
  assert.equal(arrondi(0.5), 1);
  assert.equal(arrondi(-0.5), -1);
  assert.equal(arrondi(1.4999), 1);
  assert.equal(arrondi(-1.4999), -1);
  assert.equal(arrondi(-0.4), 0);
  assert.ok(Object.is(arrondi(-0.4), 0), 'pas de -0');
  assert.ok(Object.is(arrondi(-0), 0));
  assert.equal(arrondi(0), 0);
  assert.equal(arrondi(7), 7);
  assert.equal(arrondi(1e15 + 0.5), 1e15 + 1);
  assert.ok(Number.isNaN(arrondi(NaN)));
  assert.equal(arrondi(Infinity), Infinity);
});

test('round1 / round2', () => {
  assert.equal(round1(33.333), 33.3);
  assert.equal(round1(-2.25), -2.3);
  assert.equal(round2(2.345), 2.35);
  assert.equal(round2(252.5), 252.5);
  assert.equal(round2(-1.006), -1.01);
});

test('somme ignore les valeurs non entières', () => {
  assert.equal(somme([1, 2, 3]), 6);
  assert.equal(somme([1, 2.5, '3', null, undefined, NaN, 4]), 5);
  assert.equal(somme([]), 0);
  assert.equal(somme(null), 0);
  assert.equal(somme(undefined), 0);
  assert.equal(somme([-5, 5]), 0);
});

test('usdCentsVersDzd : exemples', () => {
  assert.equal(usdCentsVersDzd(10000, 250), 25000);
  assert.equal(usdCentsVersDzd(1006, 255), 2565);
  assert.equal(usdCentsVersDzd(0, 250), 0);
  assert.equal(usdCentsVersDzd(-1006, 255), -2565);
  assert.equal(usdCentsVersDzd(1000, 252.5), 2525);
  assert.equal(usdCentsVersDzd(10000000, 1000), 100000000);
});

test('dzdVersUsdCents : exemples', () => {
  assert.equal(dzdVersUsdCents(25000, 250), 10000);
  assert.equal(dzdVersUsdCents(25000, 260), 9615);
  assert.equal(dzdVersUsdCents(0, 250), 0);
  assert.equal(dzdVersUsdCents(-25000, 250), -10000);
});

test('conversions : taux invalide → taux_invalide', () => {
  for (const t of [0, -1, NaN, Infinity, -Infinity, null, undefined, '250', {}]) {
    assert.throws(() => usdCentsVersDzd(100, t), { code: 'taux_invalide' }, String(t));
    assert.throws(() => dzdVersUsdCents(100, t), { code: 'taux_invalide' }, String(t));
  }
});

test('lireDzd : tableau du document', () => {
  assert.equal(lireDzd('12 000'), 12000);
  assert.equal(lireDzd('12.000'), 12000);
  assert.equal(lireDzd('12,5'), 13);
  assert.equal(lireDzd('1.5'), 2);
  assert.equal(lireDzd('12 000 DA'), 12000);
  assert.equal(lireDzd('abc'), null);
  assert.equal(lireDzd('-500'), null);
  assert.equal(lireDzd('-500', { negatif: true }), -500);
  assert.equal(lireDzd(''), null);
});

test('lireDzd : unités, espaces, séparateurs', () => {
  assert.equal(lireDzd('12\u00A0000\u00A0DA'), 12000);
  assert.equal(lireDzd('12\u202F000'), 12000);
  assert.equal(lireDzd('5000 dzd'), 5000);
  assert.equal(lireDzd('5000 Da'), 5000);
  assert.equal(lireDzd('5000 د.ج'), 5000);
  assert.equal(lireDzd('  300  '), 300);
  assert.equal(lireDzd('1.234.567'), 1234567);
  assert.equal(lireDzd('1,234,567'), 1234567);
  assert.equal(lireDzd('1.500'), 1500);
  assert.equal(lireDzd('0'), 0);
  assert.equal(lireDzd('0,5'), 1);
  assert.equal(lireDzd('2,5'), 3);
  assert.equal(lireDzd('12,345'), 12345);
  assert.equal(lireDzd('007'), 7);
  assert.equal(lireDzd('1000000000'), 1_000_000_000);
});

test('lireDzd : négatifs', () => {
  assert.equal(lireDzd('-2,5', { negatif: true }), -3);
  assert.equal(lireDzd('-1.500', { negatif: true }), -1500);
  assert.equal(lireDzd('-0'), 0);
  assert.equal(lireDzd('-0', { negatif: true }), 0);
  assert.ok(Object.is(lireDzd('-0', { negatif: true }), 0));
  assert.equal(lireDzd('-1 000', { negatif: false }), null);
});

test('lireDzd : entrées absurdes → null', () => {
  for (const v of ['abc', '12abc', '12..5', '1,2,3', '1.234,5', '--5', '+5', '5-', '1e5', '0x10', 'NaN', 'Infinity',
    '12.3456', ' ', 'DA', '.', ',', '1 2 . 5 .', null, undefined, 12, NaN, {}, []])
    assert.equal(lireDzd(v), null, String(v));
  // trop grand pour un entier sûr
  assert.equal(lireDzd('9'.repeat(30)), null);
  assert.equal(lireDzd('9007199254740993'), null);
});

test('lireUsdCents : exemples', () => {
  assert.equal(lireUsdCents('10.06'), 1006);
  assert.equal(lireUsdCents('10,5'), 1050);
  assert.equal(lireUsdCents('1 000'), 100000);
  assert.equal(lireUsdCents('1,000.50'), null);
  assert.equal(lireUsdCents('0'), 0);
});

test('lireUsdCents : calcul exact sur la chaîne', () => {
  assert.equal(lireUsdCents('0.29'), 29);       // 0.29*100 = 28.999… en flottant
  assert.equal(lireUsdCents('1.15'), 115);
  assert.equal(lireUsdCents('4.35'), 435);
  assert.equal(lireUsdCents('19.99'), 1999);
  assert.equal(lireUsdCents('$10.06'), 1006);
  assert.equal(lireUsdCents('10 USD'), 1000);
  assert.equal(lireUsdCents('10.5 usdt'), 1050);
  assert.equal(lireUsdCents('10.5 $'), 1050);
  assert.equal(lireUsdCents('0,07'), 7);
  assert.equal(lireUsdCents('0.5'), 50);
  assert.equal(lireUsdCents('1000000'), 100_000_000);
});

test('lireUsdCents : absurdes → null', () => {
  for (const v of ['', ' ', 'abc', '-5', '+5', '10.123', '1,000.50', '1.000,50', '10.', '.5', '1e3', '$', null, undefined, 10, NaN])
    assert.equal(lireUsdCents(v), null, String(v));
  assert.equal(lireUsdCents('9'.repeat(30)), null);
});

test('lireTaux', () => {
  assert.equal(lireTaux('252,5'), 252.5);
  assert.equal(lireTaux('255'), 255);
  assert.equal(lireTaux('252.55'), 252.55);
  assert.equal(lireTaux(' 252 '), 252);
  for (const v of ['0', '0,00', '-5', '252,555', 'abc', '', null, undefined, 255, '1e3', '2 5 2,5x'])
    assert.equal(lireTaux(v), null, String(v));
});

test('formatDzd : exemples', () => {
  assert.equal(formatDzd(12000), `12${N}000${N}DA`);
  assert.equal(formatDzd(-5000), `-5${N}000${N}DA`);
  assert.equal(formatDzd(0), `0${N}DA`);
});

test('formatDzd : limites', () => {
  assert.equal(formatDzd(999), `999${N}DA`);
  assert.equal(formatDzd(1000), `1${N}000${N}DA`);
  assert.equal(formatDzd(1_000_000_000), `1${N}000${N}000${N}000${N}DA`);
  assert.equal(formatDzd(-1), `-1${N}DA`);
  assert.equal(formatDzd(12.5), `13${N}DA`);
  assert.equal(formatDzd(NaN), `0${N}DA`);
  assert.equal(formatDzd(null), `0${N}DA`);
  assert.equal(formatDzd(undefined), `0${N}DA`);
  assert.equal(formatDzd(-0), `0${N}DA`);
  assert.ok(!formatDzd(12000).includes(' '), 'aucune espace ordinaire');
});

test('formatUsd : exemples', () => {
  assert.equal(formatUsd(1006), `10,06${N}$`);
  assert.equal(formatUsd(100050), `1${N}000,50${N}$`);
  assert.equal(formatUsd(-150), `-1,50${N}$`);
});

test('formatUsd : limites', () => {
  assert.equal(formatUsd(0), `0,00${N}$`);
  assert.equal(formatUsd(5), `0,05${N}$`);
  assert.equal(formatUsd(-5), `-0,05${N}$`);
  assert.equal(formatUsd(100_000_000), `1${N}000${N}000,00${N}$`);
  assert.equal(formatUsd(NaN), `0,00${N}$`);
  assert.equal(formatUsd(null), `0,00${N}$`);
});

test('formatTaux', () => {
  assert.equal(formatTaux(252.5), '252,5');
  assert.equal(formatTaux(255), '255');
  assert.equal(formatTaux(252.55), '252,55');
  assert.equal(formatTaux(255.1), '255,1');
  assert.equal(formatTaux(255.0), '255');
  assert.equal(formatTaux(NaN), '');
  assert.equal(formatTaux(null), '');
  assert.equal(formatTaux('250'), '');
});

test('margeParDollar : exemples', () => {
  assert.equal(margeParDollar(30000, 10000, 260), 40);
  assert.equal(margeParDollar(29000, 10000, 260), 30);
});

test('margeParDollar : null et négatifs', () => {
  assert.equal(margeParDollar(0, 10000, 260), null);
  assert.equal(margeParDollar(30000, 0, 260), null);
  assert.equal(margeParDollar(30000, 10000, 0), null);
  assert.equal(margeParDollar(-1, 10000, 260), null);
  assert.equal(margeParDollar(30000, -5, 260), null);
  assert.equal(margeParDollar(30000, 10000, -1), null);
  assert.equal(margeParDollar(null, 10000, 260), null);
  assert.equal(margeParDollar(30000, undefined, 260), null);
  assert.equal(margeParDollar(NaN, 10000, 260), null);
  assert.equal(margeParDollar(30000, 10000, Infinity), null);
  assert.equal(margeParDollar(20000, 10000, 260), -60);       // marge négative = vente à perte
  assert.equal(margeParDollar(10000, 3000, 255), round2(10000 * 100 / 3000 - 255));
  assert.equal(margeParDollar(10000, 3000, 255), 78.33);
});

test('aller-retour dzd ↔ cents sur de grands nombres', () => {
  const dzd = 999_999_999;
  const c = dzdVersUsdCents(dzd, 250);
  assert.ok(Number.isSafeInteger(c));
  assert.ok(Math.abs(usdCentsVersDzd(c, 250) - dzd) <= 3);
});

test('montants saisis au clavier arabe', () => {
  assert.equal(lireDzd('٥٠٠٠'), 5000);
  assert.equal(lireDzd('۲۵ ۰۰۰ دج'.replace('دج', 'د.ج')), 25000);
});
