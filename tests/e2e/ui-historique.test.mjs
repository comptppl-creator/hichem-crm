// =============================================================================
// tests/e2e/ui-historique.test.mjs — Historique des sponsors (Clients › Historique), Playwright + émulateurs.
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/ui-historique.test.mjs"
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  SAUTER, playwright, adminSet, viderEmulateurs, semerBase, serveurStatique, ouvrirEcran, controlesMiseEnPage,
} from './lot-ui-c-outils.mjs';
import { ajouterJours } from '../../src/core/dates.js';

let S;
let urlBase;

async function semer() {
  S = await semerBase();
  const { now, today, meta, uids } = S;
  const client = (id, nom, soldeDzd = 0) => adminSet(`clients/${id}`, {
    nom, nomRecherche: nom.toLowerCase(), telephone: '0555 12 34 56', telKey: '555123456', instagram: '', notes: '',
    studio: false, archive: false, soldeOuvertureDzd: 0, soldeDzd, detteDepuis: null,
    creditMaxDzd: null, promesse: null, derniereRelance: null, source: 'app', ...meta,
  });
  await client('cli_a', 'Client Alpha', 30000);
  await client('cli_b', 'Client Beta');
  const op = (id, clientId, clientNom, o = {}) => adminSet(`operations/${id}`, {
    clientId, clientNom, offreId: null, libelle: 'Pack', plateforme: 'meta', comptePubId: null,
    prixDzd: 10000, budgetUsdCents: 10000, tauxAchat: 255, dureeJours: 7, date: today, commandeLe: now - 3_600_000, statut: 'lance',
    executePar: 'douaa', enregistrePar: uids.admin, dateExecution: now - 3_600_000, jourExecution: today, verifiePar: null,
    verifieParUid: null, verifieLe: null, erreur: null, nbErreurs: 0, termineLe: null, stockUsd: true, note: '', source: 'app',
    createdAt: now - 3_600_000, createdBy: uids.admin, updatedAt: now, updatedBy: uids.admin, ...o,
  });
  for (let i = 1; i <= 10; i += 1) await op(`ope_a${i}`, 'cli_a', 'Client Alpha', { createdAt: now - i * 1000 });
  await op('ope_b1', 'cli_b', 'Client Beta', { plateforme: 'tiktok', executePar: 'ryma', statut: 'termine', verifiePar: 'dirigeant', createdAt: now });
  await op('ope_b2', 'cli_b', 'Client Beta', { statut: 'probleme', createdAt: now - 500 });
  await op('ope_vieux', 'cli_b', 'Client Beta', { date: ajouterJours(today, -100), jourExecution: ajouterJours(today, -100), createdAt: now - 9_000_000 });
}

describe('Historique des sponsors (navigateur + émulateurs)', { skip: SAUTER, timeout: 600_000 }, () => {
  let navigateur, serveur;
  before(async () => {
    await viderEmulateurs();
    await semer();
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  it('depuis Clients : 5 lignes par page (téléphone), pages numérotées, totaux sur tout le filtré', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/clients', titre: 'Clients' });
    await page.locator('#btn-historique').click();
    await page.getByRole('heading', { level: 1, name: 'Historique des sponsors' }).waitFor();
    await page.locator('#histo-nombre').waitFor();
    assert.equal(await page.locator('#histo-liste .liste-item').count(), 5);
    assert.match(await page.locator('#histo-nombre').textContent(), /12/, '12 ce mois-ci (le vieux est hors période)');
    assert.equal(await page.locator('#histo-liste .liste-item').first().locator('.carte-res-titre').textContent(), 'Client Beta', 'le plus récent d’abord');
    // lot 15 : la page suivante est LUE quand on l'ouvre (curseur) ; la page 3 (dernière) lit aussi la 2 → 2 lignes
    await page.locator('#histo-page-3').click();
    await page.waitForFunction(() => document.querySelectorAll('#histo-liste .liste-item').length === 2);
    assert.equal(await page.locator('#histo-suiv').isDisabled(), true, 'dernière page : suivant désactivé');
    assert.equal(await page.locator('#histo-page-3').getAttribute('aria-current'), 'page');
    await controlesMiseEnPage(page);
    // période élargie
    await page.locator('#histo-periode-tout').click();
    await page.locator('#histo-nombre').getByText('13').waitFor();
    assert.equal(await page.locator('#histo-liste .liste-item').count(), 5, 'retour à la page 1');
    // filtres
    await page.locator('#histo-recherche').fill('alpha');
    await page.locator('#histo-nombre').getByText('10').waitFor();
    await page.locator('#histo-recherche').fill('');
    await page.locator('#histo-statut').selectOption('probleme');
    await page.locator('#histo-nombre').getByText('1', { exact: true }).waitFor();
    assert.equal(await page.locator('#histo-liste .liste-item').count(), 1);
    await page.locator('#histo-statut').selectOption('');
    await page.locator('#histo-recherche').fill('zzz');
    await page.getByText('Aucun sponsor pour ces filtres').waitFor();
    await page.locator('#histo-recherche').fill('beta');
    await page.locator('#histo-liste .liste-item a').first().click();
    await page.waitForURL(/#\/clients\/cli_b/);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });
});
