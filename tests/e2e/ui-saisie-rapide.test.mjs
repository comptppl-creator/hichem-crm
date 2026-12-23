// =============================================================================
// tests/e2e/ui-saisie-rapide.test.mjs — Lot 25 « Saisie d'un sponsor en 3 clics » (navigateur 390 px + émulateurs) :
//   1) Nouveau sponsoring : le choix d'un client pré-remplit d'après SON dernier sponsor (badge), n'écrase jamais ce
//      qui est déjà saisi, se vide si on change de client, n'écrit rien, laisse le bouton « lien de campagne » intact ;
//   2) Nouveau client : noms proches listés avec « C'est lui », création toujours possible.
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/ui-saisie-rapide.test.mjs"
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  SAUTER, playwright, adminSet, adminList, viderEmulateurs, semerBase, serveurStatique, ouvrirEcran, controlesMiseEnPage, choisirClient,
} from './lot-ui-c-outils.mjs';

let S;
let urlBase;
const dlg = (page) => page.locator('dialog.modale').last();

async function semer() {
  S = await semerBase();
  const { uids, now, meta } = S;
  const client = (id, nom, extra = {}) => adminSet(`clients/${id}`, {
    nom, nomRecherche: nom.toLowerCase(), telephone: '', telKey: '', instagram: '', notes: '', studio: false, archive: false,
    soldeOuvertureDzd: 0, soldeDzd: 0, detteDepuis: null, creditMaxDzd: null, promesse: null, derniereRelance: null, source: 'app', ...meta, ...extra,
  });
  await client('cli_dark', 'Darkoum Meuble');
  await client('cli_nour', 'Boutique Nour');
  await client('cli_vide', 'Client Sans Sponsor');
  await adminSet('offres/off_pack7', { nom: 'Pack 7 jours', prixDzd: 30000, budgetUsdCents: 10000, dureeJours: 7, actif: true, source: 'app', ...meta });
  await adminSet('comptesPub/cp1', { nom: 'Compte Un', plateforme: 'meta', idExterne: 'act_1', seuilUsdCents: 10000, soldeDuUsdCents: 0, soldeMisAJourLe: now, actif: true, ...meta });
  const op = (id, clientId, extra) => adminSet(`operations/${id}`, {
    clientId, clientNom: 'X', offreId: null, libelle: 'Pack', plateforme: 'meta', comptePubId: null,
    prixDzd: 10000, budgetUsdCents: 2000, tauxAchat: 255, dureeJours: 7, date: S.today, commandeLe: now, statut: 'termine',
    executePar: 'douaa', enregistrePar: uids.admin, dateExecution: null, jourExecution: null, verifiePar: null,
    verifieParUid: null, verifieLe: null, erreur: null, nbErreurs: 0, termineLe: null, stockUsd: true, note: '', source: 'app',
    createdAt: now, createdBy: uids.admin, updatedAt: now, updatedBy: uids.admin, ...extra,
  });
  // Darkoum : un ancien sponsor (offre connue) et un plus récent (personnalisé) → c'est le plus récent qui est repris.
  await op('ope_vieux', 'cli_dark', { offreId: 'off_pack7', libelle: 'Pack 7 jours', date: '2026-01-05', createdAt: now - 9e9 });
  await op('ope_recent', 'cli_dark', { libelle: 'Pack Ramadan', plateforme: 'tiktok', comptePubId: 'cp1', prixDzd: 45000, budgetUsdCents: 15050, dureeJours: 14, date: '2026-02-10', createdAt: now - 8e9 });
  await op('ope_nour', 'cli_nour', { offreId: 'off_pack7', libelle: 'Pack 7 jours', prixDzd: 30000, budgetUsdCents: 10000, dureeJours: 7, date: '2026-03-01' });
}

describe('Saisie en 3 clics et doublon de client (navigateur + émulateurs)', { skip: SAUTER, timeout: 600_000 }, () => {
  let navigateur, serveur;
  before(async () => {
    await viderEmulateurs();
    await semer();
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  it('pré-remplit d\'après le dernier sponsor du client, badge, sans écriture ; changer de client ; client sans sponsor', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/nouveau-sponsoring', titre: 'Nouveau sponsoring' });
    const f = page.locator('#form-sponsoring');
    const avant = (await adminList('operations')).length;
    assert.equal(await page.locator('#badge-repris').isVisible(), false);
    await choisirClient(f, 'client', 'darkoum', 'Darkoum Meuble');
    await page.locator('#badge-repris').waitFor();
    await page.getByText('Repris du dernier sponsor').waitFor();
    assert.equal(await f.locator('select[name="offre"]').inputValue(), 'perso');
    assert.equal(await f.locator('input[name="libelle"]').inputValue(), 'Pack Ramadan');
    assert.equal(await f.locator('select[name="plateforme"]').inputValue(), 'tiktok');
    assert.equal(await f.locator('select[name="comptePub"]').inputValue(), 'cp1');
    assert.equal(await f.locator('input[name="prix"]').inputValue(), '45000');
    assert.equal(await f.locator('input[name="budget"]').inputValue(), '150,5');
    assert.equal(await f.locator('input[name="duree"]').inputValue(), '14');
    assert.equal(await f.locator('input[type="radio"]:checked').count(), 0, '« Exécuté par » reste à choisir');
    assert.equal((await adminList('operations')).length, avant, 'aucune écriture');
    await controlesMiseEnPage(page);
    // Le bouton « Confirmer le lien de la campagne » (lot 23) fonctionne toujours
    await page.locator('#btn-lien-campagne').click();
    await dlg(page).getByRole('heading', { name: 'Lien de la campagne' }).waitFor();
    await dlg(page).getByRole('button', { name: 'Passer', exact: true }).click();
    await page.locator('dialog.modale').waitFor({ state: 'detached' });
    // Autre client sans sponsor : les valeurs reprises sont retirées, badge masqué
    await f.getByRole('button', { name: 'Changer' }).click();
    await choisirClient(f, 'client', 'sans sponsor', 'Client Sans Sponsor');
    await page.locator('#badge-repris').waitFor({ state: 'hidden' });
    assert.equal(await f.locator('input[name="prix"]').inputValue(), '');
    assert.equal(await f.locator('select[name="plateforme"]').inputValue(), 'meta');
    assert.equal(await f.locator('input[name="duree"]').inputValue(), '7');
    assert.equal(await f.locator('select[name="offre"]').inputValue(), '');
    assert.equal(await f.locator('input[name="libelle"]').isVisible(), false);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('n\'écrase jamais ce que l\'employé a déjà saisi ; offre connue reprise', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/nouveau-sponsoring', titre: 'Nouveau sponsoring' });
    const f = page.locator('#form-sponsoring');
    await f.locator('input[name="prix"]').fill('777');
    await f.locator('select[name="plateforme"]').selectOption('meta');
    await choisirClient(f, 'client', 'darkoum', 'Darkoum Meuble');
    await page.locator('#badge-repris').waitFor();
    assert.equal(await f.locator('input[name="prix"]').inputValue(), '777', 'prix saisi conservé');
    assert.equal(await f.locator('select[name="plateforme"]').inputValue(), 'meta', 'plateforme choisie conservée');
    assert.equal(await f.locator('input[name="duree"]').inputValue(), '14', 'le reste est repris');
    assert.equal(await f.locator('input[name="budget"]').inputValue(), '150,5');
    // Lien direct depuis la fiche (client dans l'URL) : reprise dès l'ouverture, offre connue
    await page.evaluate(() => { location.hash = '#/nouveau-sponsoring?client=cli_nour'; });
    await page.locator('#badge-repris').waitFor();
    assert.equal(await page.locator('#form-sponsoring select[name="offre"]').inputValue(), 'off_pack7');
    assert.equal(await page.locator('#form-sponsoring input[name="prix"]').inputValue(), '30000');
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('nouveau client : noms proches avec « C\'est lui » (ne bloque jamais), 390 px', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/clients', titre: 'Clients' });
    await page.locator('#btn-client-nouveau').click();
    const d = dlg(page);
    await d.locator('input[name="nom"]').fill('darkom meuble');
    await d.locator('#doublon-client').getByText('Darkoum Meuble').waitFor();
    await d.locator('#doublon-client').getByText('Un client au nom très proche existe déjà').waitFor();
    assert.equal(await d.locator('#doublon-client .doublon-ligne').count(), 1);
    const h = (await d.locator('#btn-cest-lui-cli_dark').boundingBox()).height;
    assert.ok(h >= 47.5, `C'est lui : ${h}px`);
    await controlesMiseEnPage(page);
    // Nom sans rapport : l'avertissement disparaît
    await d.locator('input[name="nom"]').fill('Zoubida Cosmétiques');
    await d.locator('#doublon-client').waitFor({ state: 'hidden' });
    // « C'est lui » : ouvre la fiche existante, rien n'est créé
    const nb = (await adminList('clients')).length;
    await d.locator('input[name="nom"]').fill('darkom meuble');
    await d.locator('#btn-cest-lui-cli_dark').click();
    await page.getByRole('heading', { level: 1, name: 'Fiche client' }).waitFor();
    await page.locator('dialog.modale').waitFor({ state: 'detached' });
    assert.equal((await adminList('clients')).length, nb);
    // Créer quand même : jamais bloqué
    await page.evaluate(() => { location.hash = '#/clients'; });
    await page.locator('#btn-client-nouveau').click();
    await dlg(page).locator('input[name="nom"]').fill('darkom meuble');
    await dlg(page).locator('#doublon-client').waitFor();
    await dlg(page).getByRole('button', { name: 'Créer le client' }).click();
    await page.getByRole('heading', { level: 1, name: 'Fiche client' }).waitFor();
    assert.equal((await adminList('clients')).length, nb + 1, 'créé malgré l\'avertissement');
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });
});
