import { test } from 'node:test';
import assert from 'node:assert/strict';
import { telKey, liensContact } from '../../src/core/text.js';

test('« +213 (0)5… » et « 00213 05… » sont normalisés', () => {
  for (const s of ['+213 (0)555 12 34 56', '00213 0555123456', '+213 555 12 34 56', '0555-12-34-56', '555123456']) assert.equal(telKey(s), '555123456', s);
  assert.equal(telKey('+213 (0)555 12 34'), '');
});

test('liens : WhatsApp sans message, appel, Instagram', () => {
  assert.deepEqual(liensContact({ telephone: '+213 (0)555 12 34 56', instagram: '@ma.boutique_1' }), {
    whatsapp: 'https://wa.me/213555123456', appel: 'tel:+213555123456', instagram: 'https://www.instagram.com/ma.boutique_1/' });
});

test('numéro fixe : appel seul ; compte saisi en lien ; rien d’inventé', () => {
  assert.deepEqual(liensContact({ telephone: '021 23 45 67', instagram: 'https://instagram.com/abc/?hl=fr' }),
    { whatsapp: null, appel: 'tel:021234567', instagram: 'https://www.instagram.com/abc/' });
  assert.deepEqual(liensContact({ telephone: '0555', instagram: 'pas un/compte' }), { whatsapp: null, appel: null, instagram: null });
  assert.deepEqual(liensContact({}), { whatsapp: null, appel: null, instagram: null });
});
