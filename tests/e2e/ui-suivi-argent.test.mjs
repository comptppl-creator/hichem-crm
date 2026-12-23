// =============================================================================
// tests/e2e/ui-suivi-argent.test.mjs — Suivi des paiements et des frais (lecture seule), Argent › Paiements / Frais.
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/ui-suivi-argent.test.mjs"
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
  S = await semerBase({ reglages: { budgetsDepenses: { transport: 20000 } } });
  const { today, meta } = S;
  const client = (id, nom, solde, extra = {}) => adminSet(`clients/${id}`, {
    nom, nomRecherche: nom.toLowerCase(), telephone: '', telKey: '', instagram: '', notes: '', studio: false, archive: false,
    soldeOuvertureDzd: 0, soldeDzd: solde, detteDepuis: solde > 0 ? ajouterJours(today, -5) : null,
    creditMaxDzd: null, promesse: null, derniereRelance: null, source: 'app', ...meta, ...extra,
  });
  for (let i = 1; i <= 10; i++) await client(`cli_${i}`, `Client ${String(i).padStart(2, '0')}`, i * 10000);
  await client('cli_vieux', 'Vieux Payeur', 5000, { detteDepuis: ajouterJours(today, -60) });
  await client('cli_avance', 'Avance Client', -7000);
  await client('cli_promesse', 'Promesse Client', 3000, { promesse: { date: ajouterJours(today, 3), montantDzd: 3000 } });
  const enc = (id, nom, montantDzd, caisse = 'liquide') => adminSet(`encaissements/${id}`, {
    clientId: 'cli_1', clientNom: nom, date: today, caisse, montantDzd, montantUsdCents: 0, operationId: null, note: '', source: 'app', ...meta,
  });
  for (let i = 1; i <= 9; i++) await enc(`enc_${i}`, `Payeur ${i}`, 1000);
  await enc('enc_bar', 'Payeur Barid', 2500, 'baridimob');
  const dep = (id, champs) => adminSet(`depenses/${id}`, {
    date: today, categorie: 'transport', libelle: '', caisse: 'liquide', montantDzd: 0, montantUsdCents: 0, employeId: null,
    periode: null, chargeFixeId: null, avanceId: null, note: '', source: 'app', ...meta, ...champs,
  });
  for (let i = 1; i <= 9; i++) await dep(`dep_${i}`, { libelle: `Course ${i}`, montantDzd: 1000 });
  await dep('dep_loyer', { categorie: 'loyer', libelle: 'Loyer local', montantDzd: 31000 });
  await dep('dep_paie', { categorie: 'salaire', libelle: 'Salaire Douaa', montantDzd: 40000, employeId: 'douaa' });
}

const nbLignes = (page, sel) => page.locator(`${sel} li.liste-item`).count();

describe('Suivi des paiements et des frais (navigateur + émulateurs)', { skip: SAUTER, timeout: 600_000 }, () => {
  let navigateur, serveur;
  before(async () => {
    await viderEmulateurs();
    await semer();
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  it('Argent : un bouton mène aux paiements', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/argent/recus', titre: 'Argent' });
    await page.locator('#lien-suivi-paiements').click();
    await page.getByRole('heading', { level: 1, name: 'Suivi des paiements' }).waitFor();
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('Paiements : 5 par page, pages numérotées, classés, totaux sur l’ensemble, filtres', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/argent/paiements', titre: 'Suivi des paiements' });
    await page.locator('#dette-cli_10').waitFor();
    assert.equal(await nbLignes(page, '#dettes-liste'), 5);
    assert.match(await page.locator('#dettes-liste li').first().textContent(), /Client 10/, 'plus grande dette en premier');
    const totalDu = 550000 + 5000 + 3000;               // 10 clients (10k…100k) + vieux + promesse
    const txt = (await page.locator('#total-du').textContent()).replace(/\D/g, '');
    assert.ok(txt.startsWith(String(totalDu)), `total dû sur l’ensemble : ${txt}`);
    await page.locator('#dettes-page-3').click(); // 12 dettes → pages de 5, 5, 2
    assert.equal(await nbLignes(page, '#dettes-liste'), 2);
    assert.equal(await nbLignes(page, '#encaissements-liste'), 5);
    await page.locator('#mode-retards').click();
    assert.equal(await nbLignes(page, '#dettes-liste'), 1);
    await page.locator('#mode-promesses').click();
    assert.equal(await nbLignes(page, '#dettes-liste'), 1);
    await page.locator('#mode-avances').click();
    assert.match(await page.locator('#dettes-liste').textContent(), /Avance Client/);
    await page.locator('#mode-dettes').click();
    await page.locator('[name="rechercheClient"]').fill('promesse');
    assert.equal(await nbLignes(page, '#dettes-liste'), 1);
    await page.locator('[name="rechercheClient"]').fill('');
    await page.locator('#paiements-filtres [name="caisse"]').selectOption('baridimob');
    assert.equal(await nbLignes(page, '#encaissements-liste'), 1);
    assert.ok((await page.locator('#total-encaisse').textContent()).replace(/\D/g, '').startsWith('2500'));
    await controlesMiseEnPage(page);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('Frais : liste de 5 par page, catégories, budget, filtres, paie visible pour l’admin seulement', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/argent/frais', titre: 'Suivi des frais' });
    await page.locator('#frais-total').waitFor();
    assert.equal(await nbLignes(page, '#frais-liste'), 5);
    assert.ok((await page.locator('#frais-total').textContent()).replace(/\D/g, '').startsWith('80000'), '9×1000 + 31000 + 40000');
    await page.locator('#cat-loyer').waitFor();
    await page.locator('#budget-transport').waitFor();
    await page.locator('#frais-filtres [name="categorie"]').selectOption('transport');
    assert.ok((await page.locator('#frais-total').textContent()).replace(/\D/g, '').startsWith('9000'));
    await page.locator('[name="rechercheFrais"]').fill('course 3');
    assert.equal(await nbLignes(page, '#frais-liste'), 1);
    await controlesMiseEnPage(page);
    assert.deepEqual(erreurs, []);
    await contexte.close();

    // Équipe (D21) : le total des dépenses de la société lui est réservé.
    const eq = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/argent/frais', titre: 'Suivi des frais' });
    await eq.page.getByText('Réservé au responsable').waitFor();
    assert.equal(await eq.page.locator('#frais-total, #partie-frais').count(), 0);
    assert.deepEqual(eq.erreurs, []);
    await eq.contexte.close();
  });
});
