// Contact direct (WhatsApp, Appeler, Instagram) sur la fiche client et les listes. Données FICTIVES.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { SAUTER, playwright, adminSet, viderEmulateurs, semerBase, serveurStatique, ouvrirEcran, controlesMiseEnPage, capture } from './lot-ui-c-outils.mjs';

describe('Contact direct (navigateur + émulateurs)', { skip: SAUTER, timeout: 600_000 }, () => {
  let navigateur, serveur, urlBase;
  before(async () => {
    await viderEmulateurs();
    const { meta, today } = await semerBase();
    const client = (id, o) => adminSet(`clients/${id}`, { nom: id, nomRecherche: id, telephone: '', telKey: '', instagram: '', notes: '', studio: false, archive: false,
      soldeOuvertureDzd: 0, soldeDzd: 0, detteDepuis: null, creditMaxDzd: null, promesse: null, derniereRelance: null, source: 'app', ...meta, ...o });
    await client('complet', { telephone: '+213 (0)555 12 34 56', telKey: '555123456', instagram: 'ma.boutique', soldeDzd: 5000, detteDepuis: today });
    await client('vide', {});
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  const attendus = ['https://wa.me/213555123456', 'tel:+213555123456', 'https://www.instagram.com/ma.boutique/'];
  const liens = (zone) => zone.locator('.contacts a').evaluateAll((l) => l.map((a) => a.getAttribute('href')));

  it('fiche : trois boutons pour l’équipe ; aucun sans coordonnées', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/clients/complet', titre: 'Fiche client' });
    await page.locator('#fiche-contacts').waitFor();
    assert.deepEqual(await liens(page.locator('#contenu')), attendus);
    assert.equal(await page.locator('#fiche-contacts a').first().getAttribute('rel'), 'noopener');
    await controlesMiseEnPage(page);
    await page.evaluate(() => { location.hash = '#/clients/vide'; });
    await page.locator('#fiche-coordonnees').getByText('—').first().waitFor();
    assert.equal(await page.locator('.contacts').count(), 0);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('liste des clients : boutons sous la ligne, à 360 px', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/clients', titre: 'Clients' });
    await page.setViewportSize({ width: 360, height: 740 });
    await page.locator('#client-complet').waitFor();
    assert.deepEqual(await liens(page.locator('#client-complet')), attendus);
    assert.equal(await page.locator('#client-vide .contacts').count(), 0);
    await capture(page, 'contact-liste');
    await controlesMiseEnPage(page);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });
});
