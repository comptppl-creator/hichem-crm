// =============================================================================
// tests/e2e/ui-actualisation.test.mjs — rechargement après une saisie (C.actualiser) : l'écran reste affiché, mais
// l'ancien montant n'est jamais visible ni rien de cliquable. Données FICTIVES.
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { SAUTER, playwright, viderEmulateurs, semerBase, serveurStatique, ouvrirEcran } from './lot-ui-c-outils.mjs';

describe('Actualisation d\'un écran (navigateur)', { skip: SAUTER, timeout: 300_000 }, () => {
  let navigateur, serveur, url;
  before(async () => {
    await viderEmulateurs();
    await semerBase();
    serveur = await serveurStatique();
    url = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  it('premier chargement : attente ; ensuite : écran gardé, montant masqué, rien de cliquable ; lenteur signalée', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, url, { email: 'admin@test.dz', hash: '#/clients', titre: 'Clients' });
    const r = await page.evaluate(async () => {
      const C = await import('/src/ui/composants.js');
      const zone = C.el('div', { id: 'essai' });
      document.body.append(zone);
      const premier = C.actualiser(zone, () => C.chargement());
      const attente = !!zone.querySelector('.etat-chargement');
      C.vider(zone).append(C.el('div', {}, C.el('span', { class: 'chiffre-valeur', text: '1 000 DA' }), C.el('button', { text: 'Encaisser' })));
      const second = C.actualiser(zone, () => C.chargement(), { delai: 100 });
      C.actualiser(zone, () => C.chargement(), { delai: 100 });
      return { premier, attente, second };
    });
    assert.deepEqual(r, { premier: false, attente: true, second: true });
    assert.equal(await page.locator('#essai .etat-actualisation').count(), 1);
    assert.equal(await page.locator('#essai .chiffre-valeur').isVisible(), false);
    assert.equal(await page.locator('#essai > div:not(.etat-actualisation)').evaluate((n) => n.inert), true);
    await page.locator('#essai').getByRole('button', { name: 'Recharger la page' }).waitFor();
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });
});
