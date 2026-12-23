// Lot 11bis (D37) — « Mot de passe oublié » : message neutre, anti-clics, envoi injectable (faux).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emailValide, classerResultat, creerLimiteur, DELAI_ANTI_CLICS_MS } from '../../src/core/mot-de-passe-oublie.js';

test('emailValide : contrôle local seulement', () => {
  for (const ok of ['a@b.dz', ' Ali@Test.Com ']) assert.equal(emailValide(ok), true, ok);
  for (const ko of ['', '   ', 'abc', 'a@b', 'a b@c.dz', null, undefined, 'a@'.padEnd(300, 'x') + '.dz']) assert.equal(emailValide(ko), false, String(ko));
});

test('classerResultat : user-not-found et succès → même état neutre « envoye »', () => {
  assert.equal(classerResultat(null), 'envoye');
  assert.equal(classerResultat({ code: 'auth/user-not-found' }), 'envoye');
  assert.equal(classerResultat({ code: 'auth/too-many-requests' }), 'trop_de_demandes');
  assert.equal(classerResultat({ code: 'auth/network-request-failed' }), 'reseau');
  assert.equal(classerResultat({ code: 'auth/invalid-email' }), 'invalide');
  assert.equal(classerResultat({ code: 'auth/internal-error' }), 'echec');
  assert.equal(classerResultat({}), 'echec');
});

test('limiteur : 30 s par adresse, insensible à la casse, indépendant entre adresses', () => {
  let t = 1000;
  const l = creerLimiteur(DELAI_ANTI_CLICS_MS, () => t);
  assert.equal(DELAI_ANTI_CLICS_MS, 30_000);
  assert.equal(l.peut('a@b.dz'), true);
  l.marquer('A@b.dz');
  assert.equal(l.peut('a@b.dz'), false);
  assert.equal(l.restantMs('a@b.dz'), 30_000);
  assert.equal(l.peut('autre@b.dz'), true);
  t += 29_999; assert.equal(l.peut('a@b.dz'), false); assert.equal(l.restantMs('a@b.dz'), 1);
  t += 1; assert.equal(l.peut('a@b.dz'), true);
});

test('data : envoi via faux, message neutre, anti-clics, jamais de levée', async () => {
  // le module data importe firebase.js (config) : import dynamique, sans réseau (aucun envoi réel : faux injecté)
  process.env.GCLOUD_PROJECT ??= 'demo-crm';
  const m = await import('../../src/data/mot-de-passe.js');
  const appels = [];
  let panne = null;
  let t = 0;
  m.definirEnvoyeur({ envoyer: async (e) => { appels.push(e); if (panne) throw panne; } }, creerLimiteur(30_000, () => t));
  assert.equal(await m.demander('inconnu@x.dz'), 'envoye');
  assert.deepEqual(appels, ['inconnu@x.dz']);
  assert.equal(await m.demander('inconnu@x.dz'), 'patience');
  assert.equal(appels.length, 1, 'anti-clics : rien de plus envoyé');
  assert.equal(await m.demander('pasuneadresse'), 'invalide');
  assert.equal(appels.length, 1);
  panne = { code: 'auth/user-not-found' };
  assert.equal(await m.demander('b@x.dz'), 'envoye', 'user-not-found = neutre');
  panne = { code: 'auth/too-many-requests' };
  assert.equal(await m.demander('c@x.dz'), 'trop_de_demandes');
  panne = { code: 'auth/network-request-failed' };
  assert.equal(await m.demander('d@x.dz'), 'reseau');
  t = 31_000; panne = null;
  assert.equal(await m.demander('inconnu@x.dz'), 'envoye');
  assert.equal(appels.length, 5);
  m.definirEnvoyeur(null);
});
