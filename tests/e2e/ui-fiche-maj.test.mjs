// =============================================================================
// tests/e2e/ui-fiche-maj.test.mjs — fiche client : après une saisie on ne relit que la fiche et la liste changée ;
// le solde affiché reste celui du serveur, même si un autre appareil a écrit entre-temps. Données FICTIVES.
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { SAUTER, playwright, adminSet, adminList, viderEmulateurs, semerBase, serveurStatique, ouvrirEcran } from './lot-ui-c-outils.mjs';


describe('Fiche client : mise à jour après saisie (navigateur + émulateurs)', { skip: SAUTER, timeout: 300_000 }, () => {
  let navigateur, serveur, url, S;
  const fiche = () => ({
    nom: 'Client Maj', nomRecherche: 'client maj', telephone: '0555 00 00 00', telKey: '555000000', instagram: '', notes: '', studio: false,
    archive: false, soldeOuvertureDzd: 90000, soldeDzd: 90000, detteDepuis: S.today, creditMaxDzd: null, promesse: null, derniereRelance: null, source: 'app', ...S.meta,
  });
  before(async () => {
    await viderEmulateurs();
    S = await semerBase();
    await adminSet('clients/c1', fiche());
    serveur = await serveurStatique();
    url = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  it('paiement : solde et historique à jour ; écriture d\'un autre appareil : tout est relu', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, url, { email: 'admin@test.dz', hash: '#/clients/c1', titre: 'Fiche client' });
    await page.locator('#fiche-historique').waitFor();
    const solde = async (attendu) => page.waitForFunction((v) => Number(document.querySelector('#fiche-solde .chiffre-valeur')?.textContent.replace(/[^\d]/g, '')) === v, attendu);
    const encaisser = async (montant) => {
      await page.locator('#btn-encaisser').click();
      const dlg = page.locator('dialog.modale').last();
      await dlg.locator('input[name="encMontant"]').fill(String(montant));
      await dlg.getByRole('button', { name: 'Enregistrer le paiement' }).click();
    };
    await solde(90000);
    await encaisser(10000);
    await solde(80000);
    await page.waitForFunction(() => document.querySelectorAll('#fiche-historique [id^="h-enc"]').length === 1);
    // Un autre appareil encaisse 5 000 DA pendant que la fiche est ouverte
    await adminSet('encaissements/enc_autre', { clientId: 'c1', clientNom: 'Client Maj', date: S.today, caisse: 'liquide', montantDzd: 5000, montantUsdCents: 0, operationId: null, note: '', source: 'app', ...S.meta });
    await adminSet('clients/c1', { ...fiche(), soldeDzd: 75000 });
    await encaisser(1000);
    await solde(74000);
    await page.waitForFunction(() => document.querySelectorAll('#fiche-historique [id^="h-enc"]').length === 3);
    assert.equal((await adminList('encaissements')).length, 3);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });
});
