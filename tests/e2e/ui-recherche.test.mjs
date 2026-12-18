// =============================================================================
// tests/e2e/ui-recherche.test.mjs — Recherche de client (Argent › Reçu, Nouveau sponsoring, Réclamations)
// et sélection multiple dans « À vérifier » (Playwright + émulateurs).
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/ui-recherche.test.mjs"
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  SAUTER, playwright, adminSet, adminGet, viderEmulateurs, semerBase, serveurStatique, ouvrirEcran, controlesMiseEnPage,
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

const nbOptions = (page, sel) => page.locator(`${sel} option`).count();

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

  it('Argent › Reçu : taper le nom réduit la liste, le client choisi est conservé', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/argent/recus', titre: 'Argent' });
    await page.locator('#btn-recu-ajouter').click();
    const rech = page.locator('#form-recu [name="clientId_recherche"]');
    await rech.waitFor();
    assert.equal(await nbOptions(page, '#form-recu [name="clientId"]'), 5, 'choisir + 4 clients');
    await rech.fill('eleo');                                  // sans accent ni majuscule
    assert.equal(await nbOptions(page, '#form-recu [name="clientId"]'), 2);
    await page.locator('#form-recu [name="clientId"]').selectOption({ label: 'Éléonore Beauté' });
    await rech.fill('gam');                                   // le client choisi reste dans la liste
    assert.equal(await nbOptions(page, '#form-recu [name="clientId"]'), 3);
    assert.equal(await page.locator('#form-recu [name="clientId"]').inputValue(), 'cli_e');
    await rech.fill('zzz');
    await page.getByText('Aucun client trouvé avec ce nom.').waitFor();
    await rech.fill('');
    assert.equal(await nbOptions(page, '#form-recu [name="clientId"]'), 5);
    await controlesMiseEnPage(page);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('Nouveau sponsoring : la recherche filtre les clients', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/nouveau-sponsoring', titre: 'Nouveau sponsoring' });
    const rech = page.locator('#form-sponsoring [name="client_recherche"]');
    await rech.fill('beta');
    assert.equal(await nbOptions(page, '#form-sponsoring [name="client"]'), 2);
    await page.locator('#form-sponsoring [name="client"]').selectOption({ label: 'Client Beta' });
    assert.equal(await page.locator('#form-sponsoring [name="client"]').inputValue(), 'cli_b');
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('Réclamations : la recherche filtre les clients', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/equipe/reclamations', titre: 'Réclamations' });
    await page.locator('details.details summary').first().click();
    await page.locator('#form-reclamation [name="clientId_recherche"]').fill('alpha');
    assert.equal(await nbOptions(page, '#form-reclamation [name="clientId"]'), 2);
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
