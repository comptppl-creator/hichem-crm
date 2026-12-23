import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MODELES_WA, gabaritsModeles, messageModele, preparerWhatsApp } from '../../src/core/modeles-wa.js';
import { DEFAUTS_REGLAGES, fusionnerReglages } from '../../src/core/constants.js';
import { validerReglages } from '../../src/core/validation.js';

const DEF = { rappel: 'R {client}', finSponsor: 'F {client}', bienvenue: 'B {client}', renouvellement: 'N {client}' };

test('quatre modèles, défauts du code si réglage absent ou vide', () => {
  assert.deepEqual(MODELES_WA, ['rappel', 'finSponsor', 'bienvenue', 'renouvellement']);
  assert.deepEqual(gabaritsModeles(undefined, DEF), DEF);
  assert.deepEqual(gabaritsModeles({}, DEF), DEF);
  assert.deepEqual(gabaritsModeles({ modelesWhatsApp: null }, DEF), DEF);
  assert.deepEqual(gabaritsModeles({ modelesWhatsApp: { rappel: '   ', bienvenue: '' } }, DEF), DEF);
});

test('le texte de l\'admin remplace le défaut, modèle par modèle', () => {
  const g = gabaritsModeles({ modelesWhatsApp: { rappel: '  Salut {client}  ' } }, DEF);
  assert.equal(g.rappel, 'Salut {client}');
  assert.equal(g.finSponsor, 'F {client}');
});

test('messageModele : {client} {montant} {date}, montant entier en DA', () => {
  const m = messageModele('Bonjour {client}, {montant} au {date}.', { client: 'Karim', montant: 20000, date: '23/12/2026' });
  assert.match(m, /^Bonjour Karim, 20\D000\DDA au 23\/12\/2026\.$/);
  assert.match(messageModele('{montant}', { montant: -5 }), /^0\D/);
  assert.equal(messageModele('{client}{inconnu}', { client: 'A' }), 'A');
});

test('preparerWhatsApp : URL wa.me normalisée et encodée', () => {
  const r = preparerWhatsApp('0661 00 00 00', 'Bonjour Élodie & Co ?\n100 DA = 50%');
  assert.equal(r.valide, true);
  assert.ok(r.lien.startsWith('https://wa.me/213661000000?text='));
  assert.equal(r.lien, 'https://wa.me/213661000000?text=' + encodeURIComponent('Bonjour Élodie & Co ?\n100 DA = 50%'));
  assert.equal(decodeURIComponent(r.lien.split('?text=')[1]), 'Bonjour Élodie & Co ?\n100 DA = 50%');
  assert.ok(!r.lien.includes(' ') && !r.lien.includes('&C'));
});

test('preparerWhatsApp : numéro invalide ou absent → désactivé, aucun lien', () => {
  for (const tel of ['', null, undefined, '12345', '+33 6 12 34 56 78', 'abc']) {
    const r = preparerWhatsApp(tel, 'x');
    assert.equal(r.valide, false); assert.equal(r.lien, null);
  }
});

test('preparerWhatsApp : message trop long coupé', () => {
  assert.equal(preparerWhatsApp('0661000000', 'a'.repeat(5000)).message.length, 1500);
});

test('réglage modelesWhatsApp : facultatif, validé', () => {
  assert.equal(DEFAUTS_REGLAGES.modelesWhatsApp, undefined, 'champ optionnel : pas de défaut stocké');
  assert.deepEqual(validerReglages(fusionnerReglages({})), { ok: true, erreurs: [] });
  assert.equal(validerReglages(fusionnerReglages({ modelesWhatsApp: { rappel: 'ok {client}' } })).ok, true);
  assert.equal(validerReglages(fusionnerReglages({ modelesWhatsApp: { rappel: 'x'.repeat(501) } })).ok, false);
  assert.equal(validerReglages(fusionnerReglages({ modelesWhatsApp: 'texte' })).ok, false);
});
