// =============================================================================
// tests/e2e/ui-pagination-curseur.test.mjs — Lot 15 : listes à curseur (Playwright + émulateurs).
// Preuve par le compteur de lectures (src/data/pagination-curseur.statsLectures, exposé sur window.__hichemLectures) :
// pour une liste de 30, l'ouverture ne lit que 9 documents (8 + 1 pour savoir s'il en reste ; 5 affichés sur téléphone) ;
// la page suivante n'est lue qu'au clic sur son numéro (pagination numérotée, D42) ; atteindre la page N lit celles d'avant.
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/ui-pagination-curseur.test.mjs"
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  SAUTER, playwright, adminSet, viderEmulateurs, semerBase, serveurStatique, ouvrirEcran, controlesMiseEnPage,
} from './lot-ui-c-outils.mjs';
import { ajouterJours } from '../../src/core/dates.js';

let S;
let urlBase;
const N = 30;
const lectures = (page) => page.evaluate(() => JSON.parse(JSON.stringify(window.__hichemLectures?.parCollection ?? {})));
const items = (page, id) => page.locator(`#${id}-liste .liste-item`).count();

async function semer() {
  S = await semerBase();
  const { now, today, meta, uids } = S;
  const client = (id, nom, soldeDzd = 0) => adminSet(`clients/${id}`, {
    nom, nomRecherche: nom.toLowerCase(), telephone: '', telKey: '', instagram: '', notes: '',
    studio: false, archive: false, soldeOuvertureDzd: 0, soldeDzd, detteDepuis: soldeDzd > 0 ? today : null,
    creditMaxDzd: null, promesse: null, derniereRelance: null, source: 'app', ...meta,
  });
  // Client P : 30 sponsorings de 1 000 DA → doit 30 000 DA. 29 autres clients à jour.
  await client('cli_p', 'Client Paginé', N * 1000);
  for (let i = 1; i < N; i += 1) await client(`cli_${String(i).padStart(2, '0')}`, `Client ${String(i).padStart(2, '0')}`);
  for (let i = 0; i < N; i += 1) {
    await adminSet(`operations/ope_p${String(i).padStart(2, '0')}`, {
      clientId: 'cli_p', clientNom: 'Client Paginé', offreId: null, libelle: `Pack ${i}`, plateforme: 'meta', comptePubId: null,
      prixDzd: 1000, budgetUsdCents: 1000, tauxAchat: 255, dureeJours: 7, date: ajouterJours(today, -(i % 10)), commandeLe: now - i * 1000,
      statut: 'lance', executePar: 'douaa', enregistrePar: uids.admin, dateExecution: now - i * 1000, jourExecution: today, verifiePar: null,
      verifieParUid: null, verifieLe: null, erreur: null, nbErreurs: 0, termineLe: null, stockUsd: true, note: '', source: 'app',
      createdAt: now - i * 1000, createdBy: uids.admin, updatedAt: now, updatedBy: uids.admin,
    });
  }
}

describe('Pagination à curseur (navigateur + émulateurs)', { skip: SAUTER, timeout: 600_000 }, () => {
  let navigateur, serveur;
  before(async () => {
    await viderEmulateurs();
    await semer();
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  it('Clients, fiche client, historique : 9 lus à l’ouverture, la suite seulement quand on ouvre la page', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/clients', titre: 'Clients' });

    // -- Clients : 30 fiches, 8 lues ------------------------------------------------------------
    await page.locator('#clients-liste .liste-item').first().waitFor();
    assert.equal(await items(page, 'clients'), 5);
    let l = await lectures(page);
    assert.equal(l.clients, 9, `clients lus à l’ouverture : ${l.clients}`);
    assert.equal(await page.locator('#clients-page-6').count(), 1, '30 clients / 5 par page = 6 pages (total du compteur serveur)');
    assert.match(await page.locator('#resume-clients').textContent(), /30/, 'le nombre total vient du compteur serveur');
    await page.locator('#clients-page-2').click();
    await page.waitForFunction(() => document.querySelector('#clients-pages [aria-current="page"]')?.textContent === '2');
    assert.equal(await items(page, 'clients'), 5);
    assert.match(await page.locator('#clients-compteur').textContent(), /6–10 sur 30/);
    l = await lectures(page);
    assert.equal(l.clients, 18, 'la page 2 n’est lue qu’au clic (9 de plus)');
    await controlesMiseEnPage(page);

    // -- Fiche client : 30 sponsorings, 8 lus ; réclamations et reçus pas lus tant que « Détails » est fermé --------
    const avant = await lectures(page);
    await page.evaluate(() => { location.hash = '#/clients/cli_p'; });
    await page.locator('#histo-fiche-liste .liste-item').first().waitFor();
    assert.equal(await items(page, 'histo-fiche'), 5);
    l = await lectures(page);
    assert.equal((l.operations ?? 0) - (avant.operations ?? 0), 9, `sponsorings lus à l’ouverture de la fiche : ${l.operations}`);
    assert.equal(l.reclamations ?? 0, 0, 'réclamations pas encore lues');
    const soldes = await page.locator('#histo-fiche-liste .ligne').allTextContents();
    const solde = (txt) => Number(txt.match(/solde\s\u2066?(-?[\d\s\u00A0]+)\sDA/)[1].replace(/[\s\u00A0]/g, ''));
    assert.deepEqual(soldes.slice(0, 3).map(solde), [30000, 29000, 28000], 'solde cumulé calculé depuis le solde actuel');
    await page.locator('#histo-fiche-page-2').click();
    await page.waitForFunction(() => document.querySelector('#histo-fiche-pages [aria-current="page"]')?.textContent === '2');
    const apres = await lectures(page);
    assert.equal(apres.operations - l.operations, 9, 'la page 2 de l’historique n’est lue qu’au clic');
    assert.equal(solde((await page.locator('#histo-fiche-liste .ligne').allTextContents())[4]), 21000, 'page 2 = sponsorings 6 à 10');
    // « Détails » ouvert → les reçus se lisent (une page)
    await page.locator('details.details summary').last().click();
    await page.locator('#docs-liste .liste-item').first().waitFor();
    assert.equal(await items(page, 'docs'), 5);
    // Lot 16 : les réclamations ont leur onglet, lues seulement à son ouverture
    assert.equal((await lectures(page)).reclamations ?? 0, 0);
    await page.locator('#onglet-reclamations').click();
    await page.locator('#recl-liste').getByText('Aucune', { exact: false }).waitFor();

    // -- Historique des sponsors : 30 sponsorings de la période, 8 lus -----------------------------
    const avantHisto = await lectures(page);
    await page.evaluate(() => { location.hash = '#/clients?vue=historique'; });
    await page.getByRole('heading', { level: 1, name: 'Historique des sponsors' }).waitFor();
    await page.locator('#histo-liste .liste-item').first().waitFor();
    await page.locator('#histo-nombre').getByText('30').waitFor();
    l = await lectures(page);
    assert.equal(l.operations - avantHisto.operations, 9, `historique : ${l.operations - avantHisto.operations} sponsorings lus`);
    await page.locator('#histo-page-2').click();
    await page.waitForFunction(() => document.querySelector('#histo-pages [aria-current="page"]')?.textContent === '2');
    assert.equal((await lectures(page)).operations - avantHisto.operations, 18);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });
});
