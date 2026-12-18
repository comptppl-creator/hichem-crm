// =============================================================================
// tests/e2e/ui-signalements.test.mjs — Passation › « Signaler un problème » (Client / Compte) puis suivi et
// « Régler » dans Équipe › Réclamations (Playwright + émulateurs).
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/ui-signalements.test.mjs"
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  SAUTER, playwright, adminSet, adminGet, adminList, viderEmulateurs, semerBase, serveurStatique, ouvrirEcran, controlesMiseEnPage,
} from './lot-ui-c-outils.mjs';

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
  await adminSet('operations/ope_b', {
    clientId: 'cli_b', clientNom: 'Client Beta', offreId: null, libelle: 'Pack Beta', plateforme: 'meta', comptePubId: null,
    prixDzd: 30000, budgetUsdCents: 10000, tauxAchat: 255, dureeJours: 7, date: today, commandeLe: now - 3_600_000, statut: 'lance',
    executePar: 'ryma', enregistrePar: uids.admin, dateExecution: now - 3_600_000, jourExecution: today, verifiePar: null,
    verifieParUid: null, verifieLe: null, erreur: null, nbErreurs: 0, termineLe: null, stockUsd: true, note: '', source: 'app',
    createdAt: now - 3_600_000, createdBy: uids.admin, updatedAt: now, updatedBy: uids.admin,
  });
  const pub = (id, nom, plateforme) => adminSet(`comptesPub/${id}`, {
    nom, plateforme, idExterne: `act_${id}`, seuilUsdCents: 10000, soldeDuUsdCents: 1000, soldeMisAJourLe: now, actif: true, ...meta,
  });
  await pub('pub_m', 'Compte Meta 1', 'meta');
  await pub('pub_t', 'Compte TikTok 1', 'tiktok');
  // Ancienne réclamation, sans cible ni type : doit rester affichée comme avant.
  await adminSet('reclamations/rcl_ancien', {
    clientId: 'cli_a', date: today, operationId: null, executePar: 'douaa', motif: 'Ancienne réclamation',
    statut: 'ouverte', resolution: '', resolueLe: null, resolueParUid: null, ...meta,
  });
}

const nbOptions = (page, sel) => page.locator(`${sel} option`).count();

describe('Signalements : passation › Client / Compte › suivi › Régler (navigateur + émulateurs)', { skip: SAUTER, timeout: 600_000 }, () => {
  let navigateur, serveur;
  before(async () => {
    await viderEmulateurs();
    await semer();
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  it('compte équipe : signaler un client (recherche, type, note) puis le régler', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/equipe/service', titre: 'Fin de service' });
    await page.locator('#carte-signaler').waitFor();
    // Notes et liquide compté restent visibles ; le reste est replié
    await page.locator('#form-service [name="notesPassation"]').waitFor({ state: 'visible' });
    await page.locator('#form-service [name="caisseLiquide"]').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#form-service [name="compteRendu"]').isVisible(), false, 'compte rendu replié dans « Plus de détails »');
    // Choix d'abord : Client ou Compte
    assert.equal(await page.locator('#form-signal-client').count(), 0);
    assert.equal(await page.locator('#form-signal-compte').count(), 0);
    await page.locator('#sig-cible-client').click();
    const f = page.locator('#form-signal-client');
    await f.waitFor();
    // recherche client
    await f.locator('[data-champ="clientId"] [role="combobox"]').fill('beta');
    assert.equal(await f.locator('[data-champ="clientId"] [role="option"]').count(), 1);
    await f.getByRole('option', { name: 'Client Beta', exact: true }).click();
    // enregistrer sans note : erreur
    await f.getByRole('button', { name: 'Enregistrer' }).click();
    await page.getByText('Ce champ est obligatoire.').first().waitFor();
    // type + sponsoring concerné (seulement pour « Sponsor avec erreur »)
    assert.equal(await f.locator('[name="operationId"]').isVisible(), false);
    await f.locator('[name="type"]').selectOption('sponsor');
    await f.locator('[name="operationId"] option', { hasText: 'Pack Beta' }).first().waitFor({ state: 'attached' });
    await f.locator('[name="operationId"]').selectOption({ index: 1 });
    await f.locator('[name="motif"]').fill('Mauvaise page ciblée');
    await controlesMiseEnPage(page);
    await f.getByRole('button', { name: 'Enregistrer' }).click();
    await page.getByText('Signalement enregistré.').waitFor();
    const sig = (await adminList('reclamations')).find((r) => r.motif === 'Mauvaise page ciblée');
    assert.ok(sig);
    assert.equal(sig.cible, 'client');
    assert.equal(sig.type, 'sponsor');
    assert.equal(sig.clientId, 'cli_b');
    assert.equal(sig.statut, 'ouverte');
    assert.ok(sig.operationId);

    // Reste ouvert et visible dans Réclamations, avec « Régler »
    await page.evaluate(() => { location.hash = '#/equipe/reclamations'; });
    await page.getByRole('heading', { level: 1, name: 'Réclamations' }).waitFor();
    const ligne = page.locator(`#recl-${sig.id}`);
    await ligne.waitFor();
    assert.match(await ligne.textContent(), /Client Beta/);
    assert.match(await ligne.textContent(), /Sponsor avec erreur/);
    assert.match(await ligne.textContent(), /Mauvaise page ciblée/);
    // l'ancienne réclamation (sans type) reste affichée comme avant
    assert.match(await page.locator('#recl-rcl_ancien').textContent(), /Client Alpha/);
    assert.equal(await page.getByRole('button', { name: 'Résoudre' }).count(), 0, 'plus de « Résoudre »');
    await page.locator(`#btn-resoudre-${sig.id}`).filter({ hasText: 'Régler' }).click();
    await page.locator('dialog.modale [name="resolution"]').fill('Page corrigée');
    await page.locator('dialog.modale').getByRole('button', { name: 'Régler' }).click();
    await page.getByText('Signalement réglé.').waitFor();
    assert.equal(await page.locator(`#recl-${sig.id}`).count(), 0, 'sorti de la liste des ouverts');
    const apres = await adminGet(`reclamations/${sig.id}`);
    assert.equal(apres.statut, 'resolue');
    assert.equal(apres.resolution, 'Page corrigée');
    assert.equal(apres.resolueParUid, S.uids.douaa);
    assert.equal((await adminGet('reclamations/rcl_ancien')).statut, 'ouverte', 'rien d’autre n’est modifié');
    await controlesMiseEnPage(page);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('compte équipe : signaler un compte (plateforme, compte pub, note) puis le régler', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/equipe/service', titre: 'Fin de service' });
    await page.locator('#sig-cible-compte').click();
    const f = page.locator('#form-signal-compte');
    await f.waitFor();
    assert.equal(await page.locator('#form-signal-client').count(), 0);
    await f.getByRole('button', { name: 'Enregistrer' }).click();
    await page.getByText('Ce champ est obligatoire.').first().waitFor();
    // comptes pub filtrés par plateforme
    await f.locator('[name="plateforme"]').selectOption('tiktok');
    assert.equal(await nbOptions(page, '#form-signal-compte [name="comptePubId"]'), 2, 'choisir + compte TikTok');
    await f.locator('[name="plateforme"]').selectOption('meta');
    assert.equal(await nbOptions(page, '#form-signal-compte [name="comptePubId"]'), 2, 'choisir + compte Meta');
    await f.locator('[name="comptePubId"]').selectOption({ label: 'Compte Meta 1' });
    await f.locator('[name="motif"]').fill('Compte restreint par Meta');
    await controlesMiseEnPage(page);
    await f.getByRole('button', { name: 'Enregistrer' }).click();
    await page.getByText('Signalement enregistré.').waitFor();
    const sig = (await adminList('reclamations')).find((r) => r.motif === 'Compte restreint par Meta');
    assert.ok(sig);
    assert.equal(sig.cible, 'compte');
    assert.equal(sig.plateforme, 'meta');
    assert.equal(sig.comptePubId, 'pub_m');
    assert.equal(sig.comptePubNom, 'Compte Meta 1');
    assert.equal(sig.clientId, undefined, 'pas de client pour un signalement de compte');
    assert.equal(sig.statut, 'ouverte');

    await page.evaluate(() => { location.hash = '#/equipe/reclamations'; });
    await page.getByRole('heading', { level: 1, name: 'Réclamations' }).waitFor();
    const ligne = page.locator(`#recl-${sig.id}`);
    await ligne.waitFor();
    assert.match(await ligne.textContent(), /Compte Meta/);
    assert.match(await ligne.textContent(), /Compte restreint par Meta/);
    await page.locator(`#btn-resoudre-${sig.id}`).click();
    await page.locator('dialog.modale [name="resolution"]').fill('Appel passé à Meta');
    await page.locator('dialog.modale').getByRole('button', { name: 'Régler' }).click();
    await page.getByText('Signalement réglé.').waitFor();
    assert.equal((await adminGet(`reclamations/${sig.id}`)).statut, 'resolue');
    // visible dans « Résolues »
    await page.locator('#carte-reclamations [name="filtre"]').selectOption('resolue');
    await page.locator(`#recl-${sig.id}`).waitFor();
    await controlesMiseEnPage(page);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });
});
