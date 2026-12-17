import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ratioSeuil, etatCompte, pourcentAffiche, comptesEnAlerte, apresPaiement, centimesMeta, lirePixels,
} from '../../src/core/ad-accounts.js';
import { ErreurMetier } from '../../src/core/erreurs.js';

function leveCode(fn, code) {
  assert.throws(fn, (e) => e instanceof ErreurMetier && e.code === code);
}

test('exemple du §7.11 : 8 500 / 10 000 → 0,85, proche, 85 %', () => {
  const c = { soldeDuUsdCents: 8500, seuilUsdCents: 10000 };
  assert.equal(ratioSeuil(c), 0.85);
  assert.equal(etatCompte(c), 'proche');
  assert.equal(pourcentAffiche(ratioSeuil(c)), 85);
});

test('ratioSeuil : null si seuil absent/≤ 0 ou dû absent', () => {
  assert.equal(ratioSeuil({ soldeDuUsdCents: 100, seuilUsdCents: null }), null);
  assert.equal(ratioSeuil({ soldeDuUsdCents: 100, seuilUsdCents: 0 }), null);
  assert.equal(ratioSeuil({ soldeDuUsdCents: 100, seuilUsdCents: -5 }), null);
  assert.equal(ratioSeuil({ soldeDuUsdCents: null, seuilUsdCents: 1000 }), null);
  assert.equal(ratioSeuil({ seuilUsdCents: 1000 }), null);
  assert.equal(ratioSeuil({ soldeDuUsdCents: NaN, seuilUsdCents: 1000 }), null);
  assert.equal(ratioSeuil({ soldeDuUsdCents: '500', seuilUsdCents: 1000 }), null);
  assert.equal(ratioSeuil(null), null);
  assert.equal(ratioSeuil({ soldeDuUsdCents: 0, seuilUsdCents: 1000 }), 0);
  assert.equal(ratioSeuil({ soldeDuUsdCents: 15000, seuilUsdCents: 10000 }), 1.5);
});

test('etatCompte : 0,79 / 0,8 / 1 et seuil personnalisé', () => {
  const c = (du) => ({ soldeDuUsdCents: du, seuilUsdCents: 10000 });
  assert.equal(etatCompte(c(7900)), 'ok');
  assert.equal(etatCompte(c(7999)), 'ok');
  assert.equal(etatCompte(c(8000)), 'proche');
  assert.equal(etatCompte(c(9999)), 'proche');
  assert.equal(etatCompte(c(10000)), 'a_payer');
  assert.equal(etatCompte(c(25000)), 'a_payer');
  assert.equal(etatCompte(c(0)), 'ok');
  assert.equal(etatCompte({ soldeDuUsdCents: 5, seuilUsdCents: null }), 'seuil_absent');
  assert.equal(etatCompte(c(8500), 0.9), 'ok');
  assert.equal(etatCompte(c(9000), 0.9), 'proche');
  assert.equal(etatCompte(c(4000), 0.4), 'proche');
  // seuil d'alerte invalide → 0,8
  assert.equal(etatCompte(c(8000), 0), 'proche');
  assert.equal(etatCompte(c(7900), NaN), 'ok');
  assert.equal(etatCompte(c(8000), 1.5), 'proche');
  // seuils non ronds : 4 000 / 5 000 = 0,8 exactement
  assert.equal(etatCompte({ soldeDuUsdCents: 4000, seuilUsdCents: 5000 }), 'proche');
  assert.equal(etatCompte({ soldeDuUsdCents: 2399, seuilUsdCents: 3000 }), 'ok');
  assert.equal(etatCompte({ soldeDuUsdCents: 2400, seuilUsdCents: 3000 }), 'proche');
});

test('pourcentAffiche : floor, jamais négatif, sans erreur binaire', () => {
  assert.equal(pourcentAffiche(0.85), 85);
  assert.equal(pourcentAffiche(1), 100);
  assert.equal(pourcentAffiche(1.5), 150); // la jauge borne elle-même à 100
  assert.equal(pourcentAffiche(0.999), 99);
  assert.equal(pourcentAffiche(0), 0);
  assert.equal(pourcentAffiche(-0.5), 0);
  assert.equal(pourcentAffiche(0.29), 29); // 0,29 × 100 = 28,999… en binaire
  assert.equal(pourcentAffiche(0.57), 57);
  assert.equal(pourcentAffiche(2900 / 10000), 29);
  assert.equal(pourcentAffiche(null), 0);
  assert.equal(pourcentAffiche(NaN), 0);
  for (let du = 0; du <= 10000; du += 1) {
    assert.equal(pourcentAffiche(du / 10000), Math.floor(du / 100), `du=${du}`);
  }
});

test('comptesEnAlerte : actifs, ratio ≥ seuil, tri par ratio décroissant', () => {
  const comptes = [
    { id: 'a', nom: 'A', actif: true, soldeDuUsdCents: 7900, seuilUsdCents: 10000 },
    { id: 'b', nom: 'B', actif: true, soldeDuUsdCents: 8000, seuilUsdCents: 10000 },
    { id: 'c', nom: 'C', actif: true, soldeDuUsdCents: 10000, seuilUsdCents: 10000 },
    { id: 'd', nom: 'D', actif: false, soldeDuUsdCents: 20000, seuilUsdCents: 10000 },
    { id: 'e', nom: 'E', actif: true, soldeDuUsdCents: 9000, seuilUsdCents: null },
    { id: 'f', nom: 'F', actif: true, soldeDuUsdCents: 1800, seuilUsdCents: 2000 },
  ];
  const r = comptesEnAlerte(comptes);
  assert.deepEqual(r.map((x) => [x.compte.id, x.ratio, x.etat]), [['c', 1, 'a_payer'], ['f', 0.9, 'proche'], ['b', 0.8, 'proche']]);
  assert.equal(r[0].compte, comptes[2]);
  assert.deepEqual(comptesEnAlerte(comptes, 0.95).map((x) => x.compte.id), ['c']);
  assert.deepEqual(comptesEnAlerte([]), []);
  assert.deepEqual(comptesEnAlerte(null), []);
});

test('apresPaiement : max(0, dû − payé), paiement partiel / total / supérieur', () => {
  assert.equal(apresPaiement({ soldeDuUsdCents: 10000 }, 4000), 6000);
  assert.equal(apresPaiement({ soldeDuUsdCents: 10000 }, 10000), 0);
  assert.equal(apresPaiement({ soldeDuUsdCents: 10000 }, 15000), 0);
  assert.equal(apresPaiement({ soldeDuUsdCents: null }, 100), 0);
  assert.equal(apresPaiement({}, 100), 0);
  assert.equal(apresPaiement({ soldeDuUsdCents: 1006 }, 1), 1005);
});

test('apresPaiement : montant 0, négatif, NaN, flottant rejetés', () => {
  leveCode(() => apresPaiement({ soldeDuUsdCents: 1000 }, 0), 'positif_attendu');
  leveCode(() => apresPaiement({ soldeDuUsdCents: 1000 }, -100), 'positif_attendu');
  leveCode(() => apresPaiement({ soldeDuUsdCents: 1000 }, NaN), 'montant_invalide');
  leveCode(() => apresPaiement({ soldeDuUsdCents: 1000 }, 10.06), 'montant_invalide');
  leveCode(() => apresPaiement({ soldeDuUsdCents: 1000 }, '100'), 'montant_invalide');
});

test('centimesMeta : unités mineures, devises sans centimes ×100, illisible → null', () => {
  assert.equal(centimesMeta('8500', 'USD'), 8500);
  assert.equal(centimesMeta('8500', 'JPY'), 850000);
  assert.equal(centimesMeta(8500, 'usd'), 8500);
  assert.equal(centimesMeta('8500', ' jpy '), 850000);
  for (const d of ['CLP', 'COP', 'CRC', 'HUF', 'ISK', 'IDR', 'JPY', 'KRW', 'PYG', 'TWD', 'VND']) assert.equal(centimesMeta('12', d), 1200, d);
  assert.equal(centimesMeta('8500', 'EUR'), 8500);
  assert.equal(centimesMeta('0', 'USD'), 0);
  assert.equal(centimesMeta(' 120 ', 'USD'), 120);
  assert.equal(centimesMeta('8500', null), 8500);
  assert.equal(centimesMeta('abc', 'USD'), null);
  assert.equal(centimesMeta('', 'USD'), null);
  assert.equal(centimesMeta('85,00', 'USD'), null);
  assert.equal(centimesMeta(null, 'USD'), null);
  assert.equal(centimesMeta(undefined, 'USD'), null);
  assert.equal(centimesMeta(NaN, 'USD'), null);
  assert.equal(centimesMeta(Infinity, 'USD'), null);
  assert.equal(centimesMeta('-500', 'USD'), null);
  assert.equal(centimesMeta('1e400', 'USD'), null);
  assert.equal(centimesMeta('99999999999999999999', 'USD'), null);
});

test('lirePixels : formats, plateforme, doublons, erreurs (inv-rules §7.2)', () => {
  const texte = [
    'Pixel boutique ; 123456789012345 ; meta',
    '',
    'Pixel TT\tC1ABCDEF2345\ttiktok',
    'TT sans colonne ; CABCDEFGH12',
    'Num TikTok ; 1234567890 ; TikTok Ads',
    'Doublon ; 123456789012345 ; Meta',
    '   ',
    'Trop court ; 1234567',
    'Caractères ; 12345-67890',
    'une seule colonne',
    ' ; 99999999',
    'Long ; ' + '1'.repeat(33),
    'Pile 32 ; ' + '2'.repeat(32),
  ].join('\n');
  const r = lirePixels(texte);
  assert.deepEqual(r.pixels, [
    { nom: 'Pixel boutique', idPixel: '123456789012345', plateforme: 'meta' },
    { nom: 'Pixel TT', idPixel: 'C1ABCDEF2345', plateforme: 'tiktok' },
    { nom: 'TT sans colonne', idPixel: 'CABCDEFGH12', plateforme: 'tiktok' },
    { nom: 'Num TikTok', idPixel: '1234567890', plateforme: 'tiktok' },
    { nom: '99999999', idPixel: '99999999', plateforme: 'meta' },
    { nom: 'Pile 32', idPixel: '2'.repeat(32), plateforme: 'meta' },
  ]);
  assert.deepEqual(r.erreurs, [
    { ligne: 8, texte: 'Trop court ; 1234567' },
    { ligne: 9, texte: 'Caractères ; 12345-67890' },
    { ligne: 10, texte: 'une seule colonne' },
    { ligne: 12, texte: 'Long ; ' + '1'.repeat(33) },
  ]);
});

test('lirePixels : même ID sur deux plateformes = deux pixels ; CRLF ; entrée vide', () => {
  const r = lirePixels('A ; 12345678 ; meta\r\nB ; 12345678 ; tiktok\r\n');
  assert.deepEqual(r.pixels.map((p) => p.plateforme), ['meta', 'tiktok']);
  assert.deepEqual(r.erreurs, []);
  assert.deepEqual(lirePixels(''), { pixels: [], erreurs: [] });
  assert.deepEqual(lirePixels(null), { pixels: [], erreurs: [] });
});
