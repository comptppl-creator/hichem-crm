// Parcours d'une journée à 390 px : points qui bloquaient ou prêtaient à confusion. Données inventées.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  SAUTER, playwright, viderEmulateurs, semerBase, serveurStatique, ouvrirEcran, controlesMiseEnPage,
} from './lot-ui-c-outils.mjs';

describe('Journée à 390 px (navigateur + émulateurs)', { skip: SAUTER, timeout: 600_000 }, () => {
  let navigateur, serveur, urlBase;
  const ouvrir = (email, hash, titre) => ouvrirEcran(navigateur, urlBase, { email, hash, titre });
  before(async () => {
    await viderEmulateurs();
    await semerBase();
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  it('Argent : aucun bouton d’en-tête vide', async () => {
    const o = await ouvrir('admin@test.dz', '#/argent', 'Argent');
    for (const id of ['lien-suivi-paiements', 'lien-suivi-frais', 'lien-cloture']) {
      // L'en-tête est redessiné quand les données arrivent : une mesure unique peut tomber sur un bouton déjà retiré.
      await o.page.waitForFunction((x) => document.querySelector(`#${x} .btn-libelle`)?.getBoundingClientRect().width > 20, id, { timeout: 15_000 })
        .catch(() => assert.fail(`${id} : libellé invisible`));
    }
    await controlesMiseEnPage(o.page);
    await o.contexte.close();
  });

  it('employé sans planning : la fiche dit pourquoi elle manque ; la journée ne renvoie pas vers elle-même', async () => {
    const o = await ouvrir('douaa@test.dz', '#/aujourdhui', 'Aujourd’hui');
    await o.page.locator('#accueil-onglet-journee').click();
    await o.page.locator('#fiche-absente').waitFor();
    await o.page.locator('#accueil-onglet-plus').click();
    await o.page.locator('#lien-journee').click();
    await o.page.getByRole('heading', { level: 1, name: 'Ma journée' }).waitFor();
    await o.page.locator('#lien-problemes').waitFor();
    assert.equal(await o.page.locator('#lien-journee').count(), 0);
    assert.match(await o.page.locator('#lien-planning').getAttribute('class'), /btn-secondaire/);
    await o.contexte.close();
  });

  it('admin : le lien s’appelle « Journée de l’équipe »', async () => {
    const o = await ouvrir('admin@test.dz', '#/aujourdhui', 'Aujourd’hui');
    assert.equal((await o.page.locator('#lien-journee').textContent()).trim(), 'Journée de l\'équipe');
    await o.contexte.close();
  });
});
