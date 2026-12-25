// Le bouton « retour » du navigateur ferme la fenêtre ouverte (sans rien enregistrer). Données FICTIVES.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { SAUTER, playwright, viderEmulateurs, semerBase, serveurStatique, ouvrirEcran, adminList } from './lot-ui-c-outils.mjs';

describe('Retour du navigateur (navigateur + émulateurs)', { skip: SAUTER, timeout: 600_000 }, () => {
  let navigateur, serveur, urlBase;
  before(async () => {
    await viderEmulateurs();
    await semerBase();
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  it('fenêtre « Client » ouverte puis retour : fermée, rien d’écrit', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/aujourdhui', titre: 'Aujourd’hui' });
    await page.evaluate(() => { location.hash = '#/clients'; });
    await page.getByRole('heading', { level: 1, name: 'Clients' }).waitFor();
    await page.getByRole('button', { name: 'Client', exact: true }).click();
    await page.locator('dialog.modale').waitFor();
    await page.goBack();
    await page.locator('dialog.modale').waitFor({ state: 'detached', timeout: 5000 });
    assert.equal((await adminList('clients')).length, 0);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });
});
