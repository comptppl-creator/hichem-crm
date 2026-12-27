import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normaliser, chiffres, telKey, noteAffichable, numeroWhatsApp, lienWhatsApp, remplir, instagramPropre, liensContact,
} from '../../src/core/text.js';

test('normaliser', () => {
  assert.equal(normaliser(' Élodie  BEN '), 'elodie ben');
  assert.equal(normaliser('Crème Brûlée'), 'creme brulee');
  assert.equal(normaliser('a\t\n b'), 'a b');
  assert.equal(normaliser(''), '');
  assert.equal(normaliser(null), '');
  assert.equal(normaliser(undefined), '');
  assert.equal(normaliser(123), '123');
  assert.equal(normaliser('   '), '');
  assert.equal(normaliser('Ünïcödé'), 'unicode');
});

test('chiffres', () => {
  assert.equal(chiffres('+213 (555) 12-34.56'), '213555123456');
  assert.equal(chiffres('abc'), '');
  assert.equal(chiffres(null), '');
  assert.equal(chiffres(undefined), '');
  assert.equal(chiffres(0o17), '15');
});

test('telKey : exemples du document', () => {
  assert.equal(telKey('+213 555 12 34 56'), '555123456');
  assert.equal(telKey('0555123456'), '555123456');
  assert.equal(telKey('12345'), '');
});

test('telKey : variantes', () => {
  assert.equal(telKey('00213555123456'), '555123456');
  assert.equal(telKey('213555123456'), '555123456');
  assert.equal(telKey('555123456'), '555123456');
  assert.equal(telKey('0555 12 34 56'), '555123456');
  assert.equal(telKey('+213 (0)555123456'), '555123456'); // « (0) » recopié d'une carte de visite : accepté
  assert.equal(telKey('05551234567'), '');             // 11 chiffres
  assert.equal(telKey('0021355512345'), '');           // 11 chiffres après 00
  assert.equal(telKey(''), '');
  assert.equal(telKey(null), '');
  assert.equal(telKey(undefined), '');
  assert.equal(telKey('abc'), '');
  assert.equal(telKey(555123456), '555123456');
});

test('numeroWhatsApp / lienWhatsApp', () => {
  assert.equal(numeroWhatsApp('0555123456'), '213555123456');
  assert.equal(numeroWhatsApp('12345'), null);
  assert.equal(numeroWhatsApp(null), null);
  assert.equal(lienWhatsApp('0555123456', 'Bonjour é & 1+1'),
    'https://wa.me/213555123456?text=' + encodeURIComponent('Bonjour é & 1+1'));
  assert.equal(lienWhatsApp('xx', 'Bonjour'), null);
  assert.equal(lienWhatsApp('0555123456', null), 'https://wa.me/213555123456?text=');
  assert.equal(lienWhatsApp('0555123456', ''), 'https://wa.me/213555123456?text=');
});

test('remplir', () => {
  assert.equal(remplir('Bonjour {client}, vous devez {montant}.', { client: 'Ali', montant: '5 000 DA' }),
    'Bonjour Ali, vous devez 5 000 DA.');
  assert.equal(remplir('{a} et {b}', { a: 1 }), '1 et ');
  assert.equal(remplir('{a}{a}', { a: 'x' }), 'xx');
  assert.equal(remplir('{a}', { a: 0 }), '0');
  assert.equal(remplir('{a}', { a: null }), '');
  assert.equal(remplir('{constructor}', {}), '');
  assert.equal(remplir('sans clé', { a: 1 }), 'sans clé');
  assert.equal(remplir('{a}', null), '');
  assert.equal(remplir('{a}', undefined), '');
  assert.equal(remplir(null, { a: 1 }), '');
  assert.equal(remplir(undefined, {}), '');
  assert.equal(remplir(12, {}), '');
  assert.equal(remplir('{a}', { a: '$&' }), '$&');
});

test('instagramPropre', () => {
  assert.equal(instagramPropre('@hichem.sponsor'), 'hichem.sponsor');
  assert.equal(instagramPropre(' @ hichem '), 'hichem');
  assert.equal(instagramPropre('https://www.instagram.com/hichem.sponsor/'), 'hichem.sponsor');
  assert.equal(instagramPropre('instagram.com/hichem?igsh=abc'), 'hichem');
  assert.equal(instagramPropre('http://instagram.com/@x'), 'x');
  assert.equal(instagramPropre('plain'), 'plain');
  assert.equal(instagramPropre(''), '');
  assert.equal(instagramPropre(null), '');
  assert.equal(instagramPropre(undefined), '');
});

test('telKey : chiffres d’un clavier arabe', () => {
  assert.equal(telKey('٠٥٥٥ ١٢ ٣٤ ٥٦'), '555123456');
  assert.equal(telKey('۰۵۵۵۱۲۳۴۵۶'), '555123456');
});

test('numéro incomplet commençant par 0 : pas de lien WhatsApp ; anciennes notes techniques masquées', () => {
  assert.equal(telKey('055512345'), '');
  assert.equal(telKey('021 23 45 67'), '');
  assert.equal(noteAffichable('vente ven_910ab-2'), '');
  assert.equal(noteAffichable('vente du flyer'), 'vente du flyer');
});

test('contacts : mobile incomplet non appelable, fixe en international appelable, deux comptes Instagram non collés', () => {
  assert.equal(liensContact({ telephone: '0550 12 34 5' }).appel, null);
  for (const t of ['021 12 34 56', '+213 21 12 34 56', '00213 (0)21 12 34 56']) assert.equal(liensContact({ telephone: t }).appel, 'tel:021123456', t);
  assert.equal(liensContact({ instagram: '@boutique1 @boutique2' }).instagram, null);
  assert.equal(liensContact({ instagram: 'boutique test' }).instagram, null);
  assert.equal(liensContact({ instagram: '\u200f@boutique' }).instagram, 'https://www.instagram.com/boutique/');
});
