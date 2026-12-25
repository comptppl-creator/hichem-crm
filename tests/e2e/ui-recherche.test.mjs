// =============================================================================
// tests/e2e/ui-recherche.test.mjs — Recherche de client (Argent › Reçu, Nouveau sponsoring, Réclamations)
// et sélection multiple dans « À vérifier » (Playwright + émulateurs).
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/ui-recherche.test.mjs"
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  SAUTER, playwright, adminSet, adminGet, viderEmulateurs, semerBase, serveurStatique, ouvrirEcran, controlesMiseEnPage, choisirClient,
} from './lot-ui-c-outils.mjs';
import { ajouterJours } from '../../src/core/dates.js';

let S;
let urlBase;

async function semer() {
  S = await semerBase();
  const { now, today, meta, uids } = S;
  const client = (id, nom) => adminSet(`clients/${id}`, {
    nom, nomRecherche: nom.toLowerCase(), telephone: '0555 12 34 56', telKey: '555123456', instagram: '', notes: '',
    studio: false, archive: false, soldeOuvertureDzd: 0, soldeDzd: 0, detteDepuis: null,
    creditMaxDzd: null, promesse: null, derniereRelance: null, source: 'app', ...meta,
  });
  await client('cli_a', 'Client Alpha');
  await client('cli_b', 'Client Beta');
  await client('cli_g', 'Client Gamma');
  await client('cli_e', 'Éléonore Beauté');
  const op = (id, clientId, clientNom, executePar) => adminSet(`operations/${id}`, {
    clientId, clientNom, offreId: null, libelle: 'Pack', plateforme: 'meta', comptePubId: null,
    prixDzd: 30000, budgetUsdCents: 10000, tauxAchat: 255, dureeJours: 7, date: today, commandeLe: now - 3_600_000, statut: 'lance',
    executePar, enregistrePar: uids.admin, dateExecution: now - 3_600_000, jourExecution: today, verifiePar: null,
    verifieParUid: null, verifieLe: null, erreur: null, nbErreurs: 0, termineLe: null, stockUsd: true, note: '', source: 'app',
    createdAt: now - 3_600_000, createdBy: uids.admin, updatedAt: now, updatedBy: uids.admin,
  });
  await op('ope_1', 'cli_a', 'Client Alpha', 'douaa');
  await op('ope_2', 'cli_b', 'Client Beta', 'wissem');
  await op('ope_3', 'cli_g', 'Client Gamma', 'ryma');
  void ajouterJours;
}

const options = (zone) => zone.getByRole('option');

describe('Recherche de client et sélection multiple (navigateur + émulateurs)', { skip: SAUTER, timeout: 600_000 }, () => {
  let navigateur, serveur;
  before(async () => {
    await viderEmulateurs();
    await semer();
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  it('Argent › Reçu : UN seul champ, taper réduit la liste, le client choisi est conservé', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/argent/recus', titre: 'Argent' });
    await page.locator('#btn-recu-ajouter').click();
    const zone = page.locator('#form-recu [data-champ="clientId"]');
    const rech = zone.getByRole('combobox');
    await rech.waitFor();
    assert.equal(await page.locator('#form-recu select[name="clientId"], #form-recu [name="clientId_recherche"]').count(), 0, 'plus de double champ');
    assert.equal(await zone.locator('input:visible').count(), 1, 'un seul champ visible');
    await rech.focus();
    await options(zone).nth(3).waitFor();                     // liste lue au premier toucher du champ (quota)
    assert.equal(await rech.getAttribute('aria-expanded'), 'true');
    assert.equal(await options(zone).count(), 4, '4 clients (moins de 7 : pas de « Voir plus »)');
    await rech.fill('eleo');                                  // sans accent ni majuscule
    assert.equal(await options(zone).count(), 1);
    await rech.press('ArrowDown');
    assert.ok(await rech.getAttribute('aria-activedescendant'));
    await rech.press('Enter');                                // clavier : Entrée choisit
    assert.equal(await rech.getAttribute('aria-expanded'), 'false');
    assert.equal(await rech.inputValue(), 'Éléonore Beauté');
    assert.equal(await page.locator('#form-recu input[name="clientId"]').inputValue(), 'cli_e');
    await rech.press('ArrowDown');                            // rouvre : le choix est marqué
    assert.equal(await zone.locator('[role="option"][aria-selected="true"]').textContent(), 'Éléonore Beauté');
    await rech.press('Escape');                               // Échap ferme
    assert.equal(await rech.getAttribute('aria-expanded'), 'false');
    await zone.getByRole('button', { name: /Changer/ }).click();     // « Changer » efface
    assert.equal(await page.locator('#form-recu input[name="clientId"]').inputValue(), '');
    assert.equal(await rech.inputValue(), '');
    await rech.fill('zzz');
    await page.getByText('Aucun client trouvé avec ce nom.').waitFor();
    await rech.fill('');
    assert.equal(await options(zone).count(), 4);
    await page.locator('#form-recu button[type="submit"]').click();   // requis : message clair
    await zone.getByText('Choisissez un client').waitFor();
    await controlesMiseEnPage(page);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('Nouveau sponsoring : taper puis toucher le client dans le même champ (390 px)', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/nouveau-sponsoring', titre: 'Nouveau sponsoring' });
    assert.equal(page.viewportSize().width, 390);
    const zone = page.locator('#form-sponsoring [data-champ="client"]');
    await zone.getByRole('combobox').fill('beta');
    assert.equal(await options(zone).count(), 1);
    const opt = zone.getByRole('option', { name: 'Client Beta' });
    const boite = await opt.boundingBox();
    assert.ok(boite.height >= 47.5, 'option ≥ 48 px');
    await opt.tap().catch(() => opt.click());               // toucher l'option la choisit
    assert.equal(await page.locator('#form-sponsoring input[name="client"]').inputValue(), 'cli_b');
    assert.equal(await zone.getByRole('combobox').inputValue(), 'Client Beta');
    assert.equal(await zone.locator('[role="listbox"]').isVisible(), false);
    await zone.getByRole('combobox').fill('a');               // toucher hors du champ ferme la liste
    assert.equal(await zone.locator('[role="listbox"]').isVisible(), true);
    await page.locator('h1').first().click();
    assert.equal(await zone.locator('[role="listbox"]').isVisible(), false);
    await controlesMiseEnPage(page);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('Réclamations : la recherche filtre les clients', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/equipe/reclamations', titre: 'Réclamations' });
    await page.locator('details.details summary').first().click();
    const zone = page.locator('#form-reclamation [data-champ="clientId"]');
    await zone.getByRole('combobox').fill('alpha');
    assert.equal(await options(zone).count(), 1);
    await choisirClient(page.locator('#form-reclamation'), 'clientId', 'alpha', 'Client Alpha');
    assert.equal(await page.locator('#form-reclamation input[name="clientId"]').inputValue(), 'cli_a');
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('Plus de 7 clients : 7 options puis « Voir 7 de plus » ; arabe (RTL)', async () => {
    for (let i = 0; i < 12; i += 1) {
      await adminSet(`clients/cli_x${i}`, { nom: `Zed ${String(i).padStart(2, '0')}`, nomRecherche: `zed ${String(i).padStart(2, '0')}`,
        telephone: '', telKey: '', instagram: '', notes: '', studio: false, archive: false, soldeOuvertureDzd: 0, soldeDzd: 0,
        detteDepuis: null, creditMaxDzd: null, promesse: null, derniereRelance: null, source: 'app', ...S.meta });
    }
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/nouveau-sponsoring', titre: 'Nouveau sponsoring' });
    const zone = page.locator('#form-sponsoring [data-champ="client"]');
    await zone.getByRole('combobox').fill('zed');
    assert.equal(await options(zone).count(), 8, '7 clients + « Voir 5 de plus »');
    await zone.getByRole('option', { name: 'Voir 5 de plus' }).click();
    assert.equal(await options(zone).count(), 12);
    await zone.getByRole('option', { name: 'Zed 11' }).click();
    assert.equal(await page.locator('#form-sponsoring input[name="client"]').inputValue(), 'cli_x11');
    await controlesMiseEnPage(page);
    await page.locator('#btn-langue').click();                // arabe : même champ, de droite à gauche
    await page.waitForFunction(() => document.documentElement.dir === 'rtl');
    const zoneAr = page.locator('#form-sponsoring [data-champ="client"]');
    await zoneAr.getByRole('combobox').fill('zed');
    assert.equal(await options(zoneAr).count(), 8);
    await controlesMiseEnPage(page);
    await page.locator('#btn-langue').click();                // retour au français pour la suite
    await page.waitForFunction(() => document.documentElement.dir !== 'rtl');
    for (let i = 0; i < 50 && (await adminGet(`users/${S.uids.admin}`)).langue !== 'fr'; i += 1) await page.waitForTimeout(100);
    assert.equal((await adminGet(`users/${S.uids.admin}`)).langue, 'fr', 'langue remise en français (enregistrée)');
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('À vérifier : Sélectionner, Tout sélectionner, vérifier la sélection', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/equipe/verifier', titre: 'À vérifier' });
    await page.locator('#verif-ope_1').waitFor();
    assert.equal(await page.locator('.ver-case:visible').count(), 0, 'cases cachées tant qu’on n’a pas cliqué Sélectionner');
    await page.locator('#btn-selectionner').click();
    assert.equal(await page.locator('.ver-case:visible').count(), 3);
    await page.locator('#btn-tout-selectionner').click();
    assert.equal(await page.locator('.ver-case:checked').count(), 3);
    await page.getByRole('button', { name: 'Vérifier la sélection (3)' }).waitFor();
    await controlesMiseEnPage(page);
    await page.locator('#btn-tout-selectionner').click();      // bascule : tout décocher
    assert.equal(await page.locator('.ver-case:checked').count(), 0);
    assert.equal(await page.locator('#btn-verifier-selection').isDisabled(), true);
    await page.locator('#btn-tout-selectionner').click();
    await page.locator('#btn-verifier-selection').click();
    await page.locator('dialog.modale').getByRole('button', { name: 'Vérifier' }).click();
    await page.getByText('3 sponsoring(s) vérifié(s).').waitFor();
    for (const id of ['ope_1', 'ope_2', 'ope_3']) {
      const o = await adminGet(`operations/${id}`);
      assert.equal(o.statut, 'verifie', id);
      assert.equal(o.verifiePar, 'dirigeant');
      assert.notEqual(o.verifiePar, o.executePar);
    }
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });
});
