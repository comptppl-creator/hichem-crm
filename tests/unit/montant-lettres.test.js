import test from 'node:test';
import assert from 'node:assert/strict';
import { montantEnLettres, nombreEnLettresFr, nombreEnLettresAr } from '../../src/core/montant-lettres.js';

const FR = (n, o) => montantEnLettres(n, 'fr', o);
const AR = (n, o) => montantEnLettres(n, 'ar', o);

test('français : cas limites demandés (0, 1, 21, 71, 80, 81, 91, 100, 101, 1 000, 1 000 000, 2 500 000)', () => {
  assert.equal(FR(0), 'zéro dinar algérien');
  assert.equal(FR(1), 'un dinar algérien');
  assert.equal(FR(21), 'vingt et un dinars algériens');
  assert.equal(FR(71), 'soixante et onze dinars algériens');
  assert.equal(FR(80), 'quatre-vingts dinars algériens');
  assert.equal(FR(81), 'quatre-vingt-un dinars algériens');
  assert.equal(FR(91), 'quatre-vingt-onze dinars algériens');
  assert.equal(FR(100), 'cent dinars algériens');
  assert.equal(FR(101), 'cent un dinars algériens');
  assert.equal(FR(1000), 'mille dinars algériens');
  assert.equal(FR(1000000), 'un million de dinars algériens');
  assert.equal(FR(2500000), 'deux millions cinq cent mille dinars algériens');
  assert.equal(FR(1250), 'mille deux cent cinquante dinars algériens');
});

test('français : accords de « cent » et « vingt », « mille » invariable, « de » devant les dinars', () => {
  assert.equal(FR(200), 'deux cents dinars algériens');
  assert.equal(FR(201), 'deux cent un dinars algériens');
  assert.equal(FR(200000), 'deux cent mille dinars algériens');       // cent ne prend pas de s devant « mille »
  assert.equal(FR(80000), 'quatre-vingt mille dinars algériens');
  assert.equal(FR(80000000), 'quatre-vingts millions de dinars algériens');
  assert.equal(FR(200000000), 'deux cents millions de dinars algériens');
  assert.equal(FR(2000), 'deux mille dinars algériens');
  assert.equal(FR(21000), 'vingt et un mille dinars algériens');
  assert.equal(FR(1001), 'mille un dinars algériens');
  assert.equal(FR(1080), 'mille quatre-vingts dinars algériens');
  assert.equal(FR(1000000000), 'un milliard de dinars algériens');
  assert.equal(FR(3000001), 'trois millions un dinars algériens');
  assert.equal(FR(2), 'deux dinars algériens');
  assert.equal(FR(16), 'seize dinars algériens');
  assert.equal(FR(77), 'soixante-dix-sept dinars algériens');
  assert.equal(FR(99), 'quatre-vingt-dix-neuf dinars algériens');
  assert.equal(nombreEnLettresFr(999999), 'neuf cent quatre-vingt-dix-neuf mille neuf cent quatre-vingt-dix-neuf');
});

test('français : centimes seulement sur demande', () => {
  assert.equal(FR(1250.5), 'mille deux cent cinquante dinars algériens');
  assert.equal(FR(1250.5, { centimes: true }), 'mille deux cent cinquante dinars algériens et cinquante centimes');
  assert.equal(FR(1250.01, { centimes: true }), 'mille deux cent cinquante dinars algériens et un centime');
  assert.equal(FR(0.75, { centimes: true }), 'soixante-quinze centimes');
  assert.equal(FR(1250, { centimes: true }), 'mille deux cent cinquante dinars algériens');
  assert.equal(FR(0, { centimes: true }), 'zéro dinar algérien');
});

test('arabe : cas limites', () => {
  assert.equal(AR(0), 'صفر دينار جزائري');
  assert.equal(AR(1), 'دينار جزائري واحد');
  assert.equal(AR(2), 'ديناران جزائريان');
  assert.equal(AR(3), 'ثلاثة دنانير جزائرية');
  assert.equal(AR(21), 'واحد وعشرون دينارا جزائريا');
  assert.equal(AR(71), 'واحد وسبعون دينارا جزائريا');
  assert.equal(AR(80), 'ثمانون دينارا جزائريا');
  assert.equal(AR(81), 'واحد وثمانون دينارا جزائريا');
  assert.equal(AR(91), 'واحد وتسعون دينارا جزائريا');
  assert.equal(AR(100), 'مائة دينار جزائري');
  assert.equal(AR(101), 'مائة وواحد دينار جزائري');
  assert.equal(AR(1000), 'ألف دينار جزائري');
  assert.equal(AR(1250), 'ألف ومائتان وخمسون دينارا جزائريا');
  assert.equal(AR(1000000), 'مليون دينار جزائري');
  assert.equal(AR(2500000), 'مليونان وخمسمائة ألف دينار جزائري');
  // Devant le nom compté, le duel perd son « ن » (état construit) : ألفا دينار, مائتا دينار.
  assert.equal(AR(2000), 'ألفا دينار جزائري');
  assert.equal(AR(200), 'مائتا دينار جزائري');
  assert.equal(AR(5200), 'خمسة آلاف ومائتا دينار جزائري');
  assert.equal(AR(2_000_000), 'مليونا دينار جزائري');
  assert.equal(AR(200_000), 'مائتا ألف دينار جزائري');
  assert.equal(AR(202), 'مائتان واثنان دينار جزائري');
  assert.equal(nombreEnLettresAr(2000), 'ألفان', 'seul, le duel garde son ن');
  assert.equal(nombreEnLettresAr(3000), 'ثلاثة آلاف');
  assert.equal(AR(1250.5, { centimes: true }), 'ألف ومائتان وخمسون دينارا جزائريا وخمسون سنتيما');
  assert.equal(AR(1250.5), 'ألف ومائتان وخمسون دينارا جزائريا');
});

test('montant invalide : chaîne vide, jamais d\'exception ; langue inconnue = français', () => {
  for (const v of [-1, NaN, Infinity, '12', null, undefined, 1e12, 1e15]) {
    assert.equal(FR(v), '');
    assert.equal(AR(v), '');
  }
  assert.equal(montantEnLettres(5, 'xx'), 'cinq dinars algériens');
  assert.equal(nombreEnLettresFr(1.5), '');
  assert.equal(nombreEnLettresAr(-3), '');
});

test('plafond du CRM (10⁹ DA) et valeurs proches ne produisent jamais de texte vide', () => {
  assert.ok(FR(1_000_000_000).startsWith('un milliard'));
  assert.ok(FR(999_999_999).length > 20);
  assert.ok(AR(999_999_999).length > 20);
});
