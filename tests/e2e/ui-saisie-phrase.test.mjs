// =============================================================================
// tests/e2e/ui-saisie-phrase.test.mjs — Lot 30 « Saisie rapide par phrase » (navigateur 390 px + émulateurs) :
//   pré-remplissage depuis une phrase, récapitulatif « J'ai compris », candidats cliquables si ambigu (rien deviné),
//   champs déjà saisis jamais écrasés, Entrée n'enregistre jamais, aucune écriture, micro masqué sans Web Speech API,
//   micro simulé (langue choisie), texte affiché en textContent.
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/ui-saisie-phrase.test.mjs"
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  SAUTER, playwright, adminSet, adminList, viderEmulateurs, semerBase, serveurStatique, ouvrirEcran, controlesMiseEnPage,
} from './lot-ui-c-outils.mjs';

let S;
let urlBase;

async function semer() {
  S = await semerBase();
  const { now, meta } = S;
  const client = (id, nom) => adminSet(`clients/${id}`, {
    nom, nomRecherche: nom.toLowerCase(), telephone: '', telKey: '', instagram: '', notes: '', studio: false, archive: false,
    soldeOuvertureDzd: 0, soldeDzd: 0, detteDepuis: null, creditMaxDzd: null, promesse: null, derniereRelance: null, source: 'app', ...meta,
  });
  await client('cli_dark', 'Darkoum Meuble');
  await client('cli_nour', 'Boutique Nour');
  await client('cli_nour2', 'Nour Coiffure');
  await adminSet('offres/off_pack7', { nom: 'Pack 7 jours', prixDzd: 30000, budgetUsdCents: 10000, dureeJours: 7, actif: true, source: 'app', ...meta });
  void now;
}

const FAUX_MICRO = `
  window.__micro = { lang: null, demarre: 0 };
  class FauxMicro {
    start() {
      window.__micro.lang = this.lang; window.__micro.demarre += 1;
      setTimeout(() => { this.onresult?.({ results: [[{ transcript: 'darkom 30000 100 7 jours' }]] }); this.onend?.(); }, 20);
    }
    stop() { this.onend?.(); }
  }
  window.SpeechRecognition = FauxMicro; window.webkitSpeechRecognition = FauxMicro;`;
const SANS_MICRO = `
  Object.defineProperty(window, 'SpeechRecognition', { value: undefined, configurable: true });
  Object.defineProperty(window, 'webkitSpeechRecognition', { value: undefined, configurable: true });`;

async function ouvrirFormulaire(navigateur, scriptMicro) {
  const o = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/clients', titre: 'Clients' });
  await o.page.evaluate((s) => { new Function(s)(); location.hash = '#/nouveau-sponsoring'; }, scriptMicro);
  await o.page.getByRole('heading', { level: 1, name: 'Nouveau sponsoring' }).waitFor();
  await o.page.locator('#bloc-saisie-phrase').waitFor();
  return o;
}

describe('Saisie rapide par phrase (navigateur + émulateurs)', { skip: SAUTER, timeout: 600_000 }, () => {
  let navigateur, serveur;
  before(async () => {
    await viderEmulateurs();
    await semer();
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  it('phrase → client, offre, prix, budget, durée ; récapitulatif ; Entrée n\'enregistre rien ; micro masqué sans API', async () => {
    const { page, contexte, erreurs } = await ouvrirFormulaire(navigateur, SANS_MICRO);
    const f = page.locator('#form-sponsoring');
    const avant = (await adminList('operations')).length;
    assert.equal(await page.locator('#btn-phrase-micro').count(), 0, 'pas de micro sans Web Speech API');
    await page.locator('#saisie-phrase').fill('darkom 30000 100 7 jours');
    await page.locator('#saisie-phrase').press('Enter');
    await page.locator('#phrase-compris').waitFor();
    const txt = await page.locator('#phrase-compris').textContent();
    for (const m of ['Darkoum Meuble', '30', 'au total', '7 jours', 'offre Pack 7 jours']) assert.ok(txt.includes(m), `récap : ${m} dans « ${txt} »`);
    assert.equal(await f.locator('[data-champ="client"] input[type="hidden"]').inputValue(), 'cli_dark');
    assert.equal(await f.locator('select[name="offre"]').inputValue(), 'off_pack7');
    assert.equal(await f.locator('input[name="prix"]').inputValue(), '30000');
    assert.equal(await f.locator('input[name="budget"]').inputValue(), '100');
    assert.equal(await f.locator('input[name="duree"]').inputValue(), '7');
    assert.equal(await f.locator('input[type="radio"]:checked').count(), 0, '« Exécuté par » reste à choisir');
    assert.ok(page.url().includes('nouveau-sponsoring'), 'Entrée n\'a pas soumis le formulaire');
    assert.equal((await adminList('operations')).length, avant, 'aucune écriture');
    await controlesMiseEnPage(page);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('ne remplace jamais ce que l\'employé a déjà saisi', async () => {
    const { page, contexte, erreurs } = await ouvrirFormulaire(navigateur, SANS_MICRO);
    const f = page.locator('#form-sponsoring');
    await f.locator('input[name="prix"]').fill('777');
    await page.locator('#saisie-phrase').fill('darkoum 30000 100 7 jours');
    await page.locator('#btn-phrase-comprendre').click();
    await page.locator('#phrase-deja').waitFor();
    assert.equal(await f.locator('input[name="prix"]').inputValue(), '777');
    assert.equal(await f.locator('input[name="budget"]').inputValue(), '100');
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('client ambigu : candidats cliquables, rien deviné ; chiffre ambigu : candidats cliquables', async () => {
    const { page, contexte, erreurs } = await ouvrirFormulaire(navigateur, SANS_MICRO);
    const f = page.locator('#form-sponsoring');
    await page.locator('#saisie-phrase').fill('nour 8000 14 20 3 jours');
    await page.locator('#btn-phrase-comprendre').click();
    await page.locator('#phrase-cand-client').waitFor();
    assert.equal(await page.locator('#phrase-cand-client .btn').count(), 2);
    assert.equal(await f.locator('[data-champ="client"] input[type="hidden"]').inputValue(), '', 'client non deviné');
    assert.equal(await f.locator('input[name="budget"]').inputValue(), '', 'budget non deviné (14 ou 20 ?)');
    assert.equal(await f.locator('input[name="prix"]').inputValue(), '8000');
    assert.equal(await f.locator('input[name="duree"]').inputValue(), '3');
    await controlesMiseEnPage(page);
    await page.locator('#phrase-cand-client').getByRole('button', { name: 'Nour Coiffure' }).click();
    await page.locator('#phrase-cand-client').waitFor({ state: 'detached' });
    assert.equal(await f.locator('[data-champ="client"] input[type="hidden"]').inputValue(), 'cli_nour2');
    await page.locator('#phrase-cand-budget .btn').nth(1).click();
    assert.equal(await f.locator('input[name="budget"]').inputValue(), '20');
    assert.equal((await adminList('operations')).length, 0, 'aucune écriture');
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('texte hostile affiché comme du texte ; phrase vide / incomprise', async () => {
    const { page, contexte, erreurs } = await ouvrirFormulaire(navigateur, SANS_MICRO);
    await page.locator('#saisie-phrase').fill('<img src=x onerror=window.__pwn=1> 5000');
    await page.locator('#btn-phrase-comprendre').click();
    await page.locator('#phrase-client-aucun').waitFor();
    assert.equal(await page.locator('#phrase-recap img').count(), 0);
    assert.equal(await page.evaluate(() => window.__pwn ?? null), null);
    await page.locator('#saisie-phrase').fill('???');
    await page.locator('#btn-phrase-comprendre').click();
    await page.locator('#phrase-recap').getByText('Je n’ai rien reconnu').waitFor();
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('micro (simulé) : bouton visible ≥ 48 px, langue choisie transmise, phrase dictée analysée', async () => {
    const { page, contexte, erreurs } = await ouvrirFormulaire(navigateur, FAUX_MICRO);
    const f = page.locator('#form-sponsoring');
    const h = (await page.locator('#btn-phrase-micro').boundingBox()).height;
    assert.ok(h >= 47.5, `micro : ${h}px`);
    await page.locator('#phrase-langue').selectOption('ar-DZ');
    await page.locator('#btn-phrase-micro').click();
    await page.locator('#phrase-compris').waitFor();
    assert.equal(await page.evaluate(() => window.__micro.lang), 'ar-DZ');
    assert.equal(await page.locator('#saisie-phrase').inputValue(), 'darkom 30000 100 7 jours');
    assert.equal(await f.locator('input[name="prix"]').inputValue(), '30000');
    assert.equal((await adminList('operations')).length, 0);
    await controlesMiseEnPage(page);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('arabe : phrase en lettres arabes comprise', async () => {
    const { page, contexte, erreurs } = await ouvrirFormulaire(navigateur, SANS_MICRO);
    await page.locator('#saisie-phrase').fill('داركوم 30000 100 7 ايام');
    await page.locator('#btn-phrase-comprendre').click();
    await page.locator('#phrase-recap p').first().waitFor();
    assert.equal(await page.locator('#form-sponsoring input[name="prix"]').inputValue(), '30000');
    assert.equal(await page.locator('#form-sponsoring input[name="duree"]').inputValue(), '7');
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });
});
