// =============================================================================
// tests/e2e/ui-nos-comptes.test.mjs — « Nos comptes à sponsoriser » : l'admin ajoute un compte, un employé lance (dollars + date),
// ne voit ni DA ni taux ; l'admin annule sans effacer. Données FICTIVES, Playwright + émulateurs.
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/ui-nos-comptes.test.mjs"
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { SAUTER, playwright, adminList, viderEmulateurs, semerBase, serveurStatique, ouvrirEcran, controlesMiseEnPage } from './lot-ui-c-outils.mjs';

describe('Nos comptes à sponsoriser (navigateur + émulateurs)', { skip: SAUTER, timeout: 300_000 }, () => {
  let navigateur, serveur, url;
  before(async () => {
    await viderEmulateurs();
    await semerBase();
    serveur = await serveurStatique();
    url = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  it('ajouter, lancer en employé (dollars seuls), annuler en admin', async () => {
    const admin = await ouvrirEcran(navigateur, url, { email: 'admin@test.dz', hash: '#/clients', titre: 'Clients' });
    await admin.page.locator('#btn-nos-comptes').click();
    await admin.page.locator('#nc-ajouter').click();
    const modale = (p) => p.locator('dialog.modale').last();
    await modale(admin.page).locator('input[name="nom"]').fill('Page Fictive');
    await modale(admin.page).locator('input[name="instagram"]').fill('@fictive');
    await modale(admin.page).getByRole('button', { name: 'Enregistrer' }).click();
    await admin.page.getByText('@fictive').waitFor();

    const equipe = await ouvrirEcran(navigateur, url, { email: 'douaa@test.dz', hash: '#/clients?vue=nos-comptes', titre: 'Nos comptes à sponsoriser' });
    const page = equipe.page;
    assert.equal(await page.locator('#nc-ajouter').count(), 0);
    await page.getByRole('button', { name: 'Lancer un sponsor' }).click();
    await modale(page).locator('input[name="montant"]').fill('12,50');
    await modale(page).getByRole('button', { name: 'Enregistrer' }).click();
    await page.getByText('Sponsor enregistré.').waitFor();
    await page.locator('[id^="nc-total-"]').getByText(/12,50/).waitFor();
    const [dep] = await adminList('depenses');
    assert.equal(dep.categorie, 'pub_interne');
    assert.equal(dep.caisse, 'usdt');
    assert.equal(dep.montantUsdCents, 1250);
    assert.ok(dep.montantDzd > 0);
    assert.doesNotMatch(await page.locator('main').textContent(), new RegExp(`${String(dep.montantDzd).replace(/(\d)(?=\d{3}$)/, '$1\\s?')}\\s?DA`));
    assert.equal(await page.getByRole('button', { name: 'Annuler' }).count(), 0, 'annulation réservée à l\'admin');
    await controlesMiseEnPage(page);
    await page.evaluate(() => { location.hash = '#/argent/depenses'; });
    await page.locator('#dep-' + dep.id).waitFor();
    assert.match(await page.locator('#dep-' + dep.id).textContent(), /12,50/);
    assert.doesNotMatch(await page.locator('#onglet-depenses-contenu').textContent(), /[1-9][\d\s]*DA/, 'aucun DA pour l\'équipe');

    await admin.page.evaluate(() => { location.hash = '#/clients'; });
    await admin.page.locator('#btn-nos-comptes').click();
    await admin.page.getByRole('button', { name: 'Annuler' }).click();
    await modale(admin.page).locator('[name="motif"]').fill('erreur');
    await modale(admin.page).getByRole('button', { name: 'Oui, annuler ce lancement' }).click();
    await admin.page.getByText('Lancement annulé.').waitFor();
    const apres = await adminList('depenses');
    assert.equal(apres.length, 2);
    assert.equal(apres.reduce((s, x) => s + x.montantUsdCents, 0), 0);
    assert.deepEqual([...admin.erreurs, ...equipe.erreurs], []);
    await admin.contexte.close();
    await equipe.contexte.close();
  });
});
