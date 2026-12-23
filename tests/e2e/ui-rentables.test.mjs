// =============================================================================
// tests/e2e/ui-rentables.test.mjs — Clients › Clients rentables (Playwright + émulateurs).
//   flock /tmp/emulateurs.lock npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/ui-rentables.test.mjs"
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
  const client = (id, nom) => adminSet(`clients/${id}`, {
    nom, nomRecherche: nom.toLowerCase(), telephone: '0555 12 34 56', telKey: '555123456', instagram: '', notes: '',
    studio: false, archive: false, soldeOuvertureDzd: 0, soldeDzd: 0, detteDepuis: null,
    creditMaxDzd: null, promesse: null, derniereRelance: null, source: 'app', ...meta,
  });
  const op = (id, clientId, clientNom, prixDzd, budgetUsdCents, jour) => adminSet(`operations/${id}`, {
    clientId, clientNom, offreId: null, libelle: 'Pack', plateforme: 'meta', comptePubId: null,
    prixDzd, budgetUsdCents, tauxAchat: 250, dureeJours: 7, date: jour, commandeLe: now - 3_600_000, statut: 'termine',
    executePar: 'douaa', enregistrePar: uids.admin, dateExecution: now - 3_600_000, jourExecution: jour, verifiePar: 'wissem',
    verifieParUid: uids.admin, verifieLe: now, erreur: null, nbErreurs: 0, termineLe: now, stockUsd: true, note: '', source: 'app',
    createdAt: now - 3_600_000, createdBy: uids.admin, updatedAt: now, updatedBy: uids.admin,
  });
  for (let i = 0; i < 10; i++) {
    await client(`cli_${i}`, `Client ${String.fromCharCode(65 + i)}`);
    // coût 25 000 (100 $ × 250). Client A : à perte (prix 20 000) ; client B : marge faible (prix 26 000 → 3,8 %) ; les autres 30 000 + 1 000 × i.
    const prix = i === 0 ? 20000 : i === 1 ? 26000 : 30000 + i * 1000;
    await op(`ope_${i}`, `cli_${i}`, `Client ${String.fromCharCode(65 + i)}`, prix, 10000, today);
  }
  // une vieille vente (hors des 90 jours) du client J : visible seulement avec « Depuis le début »
  await op('ope_vieille', 'cli_9', 'Client J', 50000, 10000, ajouterJours(today, -150));
}

describe('Clients rentables (navigateur + émulateurs)', { skip: SAUTER, timeout: 600_000 }, () => {
  let navigateur, serveur;
  before(async () => {
    await viderEmulateurs();
    await semer();
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  it('classement en pages numérotées (5 par page), totaux sur tout, filtres, tap vers la fiche', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/clients', titre: 'Clients' });
    await page.locator('#btn-rentables').click();
    await page.locator('#rent-cl-liste').waitFor();
    // 10 clients : 5 dessinés, 2 pages
    assert.equal(await page.locator('#rent-cl-liste .liste-item').count(), 5);
    await page.locator('#rent-cl-page-2').waitFor();
    // totaux calculés sur les 10 clients (CA 20 000 + 26 000 + 30 000×… ) et non sur les 7 visibles
    const ca = 20000 + 26000 + [2, 3, 4, 5, 6, 7, 8, 9].reduce((s, i) => s + 30000 + i * 1000, 0);
    const benefice = ca - 10 * 25000;
    const nb = (s) => s.replace(/\D/g, '');
    assert.equal(nb(await page.locator('#rent-tot-ca .chiffre-valeur').innerText()), String(ca));
    assert.equal(nb((await page.locator('#rent-tot-benefice .chiffre-valeur').innerText()).replace(/[−-]/, '')), String(benefice));
    assert.equal(nb(await page.locator('#rent-tot-perte .chiffre-valeur').innerText()), '1');
    assert.equal(nb(await page.locator('#rent-tot-faible .chiffre-valeur').innerText()), '2');
    // le meilleur client (J) est en tête ; la page 2 montre les 5 derniers
    assert.match(await page.locator('#rent-cl-liste .liste-item').first().innerText(), /Client J/);
    await page.locator('#rent-cl-page-2').click();
    assert.equal(await page.locator('#rent-cl-liste .liste-item').count(), 5);
    // filtres
    await page.locator('#rent-filtre-perte').click();
    assert.equal(await page.locator('#rent-cl-liste .liste-item').count(), 1);
    assert.match(await page.locator('#rent-cl-liste .liste-item').first().innerText(), /Client A/);
    await page.locator('#rent-filtre-perte').click();
    await page.locator('#rent-filtre-faible').click();
    assert.equal(await page.locator('#rent-cl-liste .liste-item').count(), 2);
    await page.locator('#rent-filtre-faible').click();
    await page.locator('#rent-recherche').fill('j');
    assert.equal(await page.locator('#rent-cl-liste .liste-item').count(), 1);
    await page.locator('#rent-recherche').fill('');
    // tri par marge % : la plus forte marge d'abord (Client J)
    await page.locator('#rent-tri').selectOption('marge');
    assert.match(await page.locator('#rent-cl-liste .liste-item').first().innerText(), /Client J/);
    // ventes à marge faible : A (perte) puis B
    assert.equal(await page.locator('#rent-fb-liste .liste-item').count(), 2);
    assert.match(await page.locator('#rent-fb-liste .liste-item').first().innerText(), /Client A/);
    assert.match(await page.locator('#rent-fb-liste .liste-item').first().innerText(), /Perte/);
    // période « depuis le début » : la vieille vente de J s'ajoute (CA de J 50 000 en plus)
    await page.locator('#rent-periode').selectOption('tout');
    await page.locator('#rent-tot-ca').waitFor();
    await page.waitForFunction((v) => document.querySelector('#rent-tot-ca .chiffre-valeur')?.innerText.replace(/\D/g, '') === v, String(ca + 50000));
    await controlesMiseEnPage(page);
    // tap sur un client = sa fiche
    await page.locator('#rent-cl-liste .liste-item a').first().click();
    await page.waitForFunction(() => location.hash.startsWith('#/clients/cli_'));
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('réservé au responsable : l\'équipe ne voit ni le bouton ni les chiffres', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/clients', titre: 'Clients' });
    assert.equal(await page.locator('#btn-rentables').count(), 0);
    await page.goto(`${urlBase}/index.html?emu#/clients?vue=rentables`);
    await page.getByText('Réservé au responsable').first().waitFor();
    assert.equal(await page.locator('#rent-cl-liste').count(), 0);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });
});
