// Lot 3 : écran Sauvegarde (noms des collections) et clé de la vraie base.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, createVerify } from 'node:crypto';
import { COLLECTIONS_SAUVEGARDE } from '../../src/core/sauvegarde.js';
import frReglages from '../../src/i18n/fr.reglages.js';
import arReglages from '../../src/i18n/ar.reglages.js';
import { jetonDeCle } from '../../tools/restaurer-sauvegarde.mjs';

const COLLECTIONS_LOTS = ['planningSemaines', 'planningHoraires', 'planningConges', 'planningFeries', 'problemes', 'rapportsMidi', 'passationsSoir', 'fichesJour'];

test('chaque collection sauvegardée a un nom en français et en arabe', () => {
  // Lots 9, 10 et planning : leurs noms sont sous la clé `coll.<nom>` (organisation-textes.js).
  const manquants = (d) => COLLECTIONS_SAUVEGARDE.filter((n) => !d[`import.coll.${n}`] && !d[`coll.${n}`] && !COLLECTIONS_LOTS.includes(n));
  assert.deepEqual(manquants(frReglages), []);
  assert.deepEqual(manquants(arReglages), []);
});

test('jeton de la vraie base : demande signée avec la clé du compte de service', async (ctx) => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  let envoye;
  ctx.mock.method(globalThis, 'fetch', async (url, o) => {
    envoye = { url, corps: o.body };
    return { json: async () => ({ access_token: 'jeton-test' }) };
  });
  const jeton = await jetonDeCle({ client_email: 'robot@exemple.test', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) });
  assert.equal(jeton, 'jeton-test');
  assert.equal(envoye.url, 'https://oauth2.googleapis.com/token');
  const [h, p, sig] = envoye.corps.get('assertion').split('.');
  assert.ok(createVerify('RSA-SHA256').update(`${h}.${p}`).verify(publicKey, sig, 'base64url'));
  const corps = JSON.parse(Buffer.from(p, 'base64url'));
  assert.equal(corps.iss, 'robot@exemple.test');
  assert.equal(corps.scope, 'https://www.googleapis.com/auth/datastore');
});
