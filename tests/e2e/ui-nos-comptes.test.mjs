// =============================================================================
// tests/e2e/ui-nos-comptes.test.mjs — « Nos comptes à sponsoriser » : l'admin ajoute un compte ; un employé le sponsorise
// (durée fixe et ouvert) sans prix : rien n'est dû, rien n'est encaissé. Données FICTIVES, Playwright + émulateurs.
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/ui-nos-comptes.test.mjs"
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { SAUTER, playwright, adminList, viderEmulateurs, semerBase, serveurStatique, ouvrirEcran, controlesMiseEnPage } from './lot-ui-c-outils.mjs';
import { ajouterJours } from '../../src/core/dates.js';

describe('Nos comptes à sponsoriser (navigateur + émulateurs)', { skip: SAUTER, timeout: 300_000 }, () => {
  let navigateur, serveur, url, S;
  before(async () => {
    await viderEmulateurs();
    S = await semerBase();
    serveur = await serveurStatique();
    url = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  it('ajouter un compte, le sponsoriser en employé : aucun prix, aucune dette ; historique et retour sur investissement', async () => {
    const admin = await ouvrirEcran(navigateur, url, { email: 'admin@test.dz', hash: '#/clients', titre: 'Clients' });
    await admin.page.locator('#btn-nos-comptes').click();
    await admin.page.locator('#nc-ajouter').click();
    const modale = admin.page.locator('dialog.modale').last();
    await modale.locator('input[name="nom"]').fill('Page Fictive');
    await modale.getByRole('button', { name: 'Enregistrer' }).click();
    await admin.page.getByRole('link', { name: 'Sponsoriser' }).waitFor();
    await admin.page.locator('#nc-roi').waitFor();
    const [compte] = await adminList('clients');
    assert.equal(compte.compteNous, true);

    const equipe = await ouvrirEcran(navigateur, url, { email: 'douaa@test.dz', hash: `#/nouveau-sponsoring?client=${compte.id}`, titre: 'Nouveau sponsoring' });
    const page = equipe.page;
    await page.locator('input[name="budget"]').waitFor();
    assert.equal(await page.locator('input[name="prix"]').isVisible(), false, 'pas de prix');
    await page.locator('input[name="budget"]').fill('12,50');
    await page.locator('.choix', { hasText: 'Douaa' }).click();
    await page.getByRole('button', { name: /Enregistrer/ }).last().click();
    await page.waitForURL(/#\/clients\//);
    const [op] = await adminList('operations');
    assert.equal(op.prixDzd, 0);
    assert.equal(op.budgetUsdCents, 1250);
    assert.equal((await adminList('encaissements')).length, 0);
    assert.equal((await adminList('clients'))[0].soldeDzd, 0, 'aucune dette');

    // Sponsor ouvert sur le même compte : pas de taux client, lignes à 0 DA
    await page.evaluate((id) => { location.hash = `#/nouveau-sponsoring?client=${id}`; }, compte.id);
    await page.locator('#btn-type-ouvert').click();
    await page.locator('#form-sponsor-ouvert').waitFor();
    assert.equal(await page.locator('#form-sponsor-ouvert input[name="taux"]').isVisible(), false);
    await page.locator('#form-sponsor-ouvert input[name="budget"]').fill('5');
    await page.locator('#form-sponsor-ouvert input[name="debut"]').fill(ajouterJours(S.today, -2));
    await page.locator('#form-sponsor-ouvert .choix', { hasText: 'Douaa' }).click();
    await page.locator('#form-sponsor-ouvert button[type="submit"]').click();
    await page.waitForURL(/#\/sponsor-ouvert\/so_/);
    await page.waitForTimeout(1500);
    const lignes = await adminList('lignesSponsorOuvert');
    assert.equal(lignes.length, 2);
    assert.ok(lignes.every((l) => l.dzd === 0 && l.usdCents === 500));
    assert.equal((await adminList('clients'))[0].soldeDzd, 0, 'toujours aucune dette');

    await page.evaluate(() => { location.hash = '#/clients?vue=nos-comptes'; });
    await page.locator('[id^="nc-total-"]').waitFor();
    assert.equal(await page.locator('#nc-roi, #nc-ajouter').count(), 0, 'réservé à l\'admin');
    assert.doesNotMatch(await page.locator(`#nc-${compte.id}`).textContent(), /DA/);
    await controlesMiseEnPage(page);
    assert.deepEqual([...admin.erreurs, ...equipe.erreurs], []);
    await admin.contexte.close();
    await equipe.contexte.close();
  });
});
