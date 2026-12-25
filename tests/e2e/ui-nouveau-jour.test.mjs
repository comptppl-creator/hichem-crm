// =============================================================================
// tests/e2e/ui-nouveau-jour.test.mjs — passage de minuit, application restée ouverte. Données FICTIVES.
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/ui-nouveau-jour.test.mjs"
// L'horloge de la page est avancée d'un jour puis l'application reprend le premier plan.
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { SAUTER, playwright, jourAlger, viderEmulateurs, semerBase, serveurStatique, ouvrirEcran } from './lot-ui-c-outils.mjs';

// L'horloge de la page est avancée à la main : Firestore peut alors signaler « update time … in the future » (effet du test).
const sansHorloge = (l) => l.filter((e) => !e.includes('update time that is in the future'));

describe('Passage de minuit (navigateur + émulateurs)', { skip: SAUTER, timeout: 300_000 }, () => {
  let navigateur, serveur, url;
  before(async () => {
    await viderEmulateurs();
    await semerBase();
    serveur = await serveurStatique();
    url = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  const ouvrirDepense = async () => {
    const o = await ouvrirEcran(navigateur, url, { email: 'admin@test.dz', hash: '#/argent/depenses', titre: 'Argent' });
    await o.page.locator('#btn-depense-ajouter').click();
    return o;
  };
  const lendemain = async (page) => {
    const ms = Date.now() + 86_400_000;
    await page.clock.setFixedTime(ms);
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    return jourAlger(ms);
  };

  it('aucune saisie : l\'écran est rechargé et la date proposée est celle du nouveau jour', async () => {
    const { page, contexte, erreurs } = await ouvrirDepense();
    assert.equal(await page.locator('#form-depense [name="date"]').inputValue(), jourAlger(Date.now()));
    const jour = await lendemain(page);
    await page.locator('#btn-depense-ajouter').waitFor();
    await page.waitForFunction((j) => document.querySelector('#form-depense [name="date"]')?.value === j, jour);
    assert.deepEqual(sansHorloge(erreurs), []);
    await contexte.close();
  });

  it('saisie en cours : rien n\'est effacé, la date avance et on est prévenu ; une date choisie à la main reste', async () => {
    const { page, contexte, erreurs } = await ouvrirDepense();
    const date = page.locator('#form-depense [name="date"]');
    await page.locator('#form-depense [name="libelle"]').fill('Taxi de nuit');
    const jour = await lendemain(page);
    await page.locator('#toasts .toast', { hasText: 'Nouveau jour' }).waitFor();
    assert.equal(await page.locator('#form-depense [name="libelle"]').inputValue(), 'Taxi de nuit');
    assert.equal(await date.inputValue(), jour);
    assert.equal(await date.getAttribute('max'), jour);
    const choisie = jourAlger(Date.now() - 3 * 86_400_000);
    await date.fill(choisie);
    await page.clock.setFixedTime(Date.now() + 2 * 86_400_000);
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    assert.equal(await date.inputValue(), choisie);
    assert.deepEqual(sansHorloge(erreurs), []);
    await contexte.close();
  });
});
