// =============================================================================
// tests/e2e/ui-reglages-sections.test.mjs — Réglages complétés : groupes courts, Infos légales, Paiements,
// Messages de relance (utilisés dans Clients › À relancer), Alertes clients ; anciens réglages intacts.
//
// Lancement : flock /tmp/emulateurs.lock npx firebase emulators:exec --only firestore,auth --project demo-crm \
//   "node --test tests/e2e/ui-reglages-sections.test.mjs"
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { fusionnerReglages } from '../../src/core/constants.js';
import {
  SAUTER, playwright, adminSet, adminGet, creerCompte, viderEmulateurs, definirRegles, jourAlger, serveurStatique,
  nouvellePage, capture, seConnecter, allerA, norm, controlesMiseEnPage,
} from './ui-aide-lot-d.mjs';

const now = Date.now();
const today = jourAlger(now);
const UIDS = {};

/** Clique « Enregistrer » et attend le NOUVEAU message de confirmation (les anciens sont effacés avant). */
async function enregistrer(page, formulaire) {
  await page.evaluate(() => document.getElementById('toasts')?.replaceChildren());
  await page.locator(formulaire).getByRole('button', { name: 'Enregistrer' }).click();
  await page.getByText('Réglages enregistrés.').waitFor();
}

async function semer() {
  UIDS.admin = await creerCompte('admin@test.dz');
  UIDS.douaa = await creerCompte('douaa@test.dz');
  const meta = { createdAt: now, createdBy: UIDS.admin, updatedAt: now, updatedBy: UIDS.admin };
  await adminSet(`users/${UIDS.admin}`, { nom: 'Hichem', email: 'admin@test.dz', role: 'admin', membre: 'dirigeant', actif: true, langue: 'fr', ...meta });
  await adminSet(`users/${UIDS.douaa}`, { nom: 'Douaa', email: 'douaa@test.dz', role: 'equipe', membre: 'douaa', actif: true, langue: 'fr', ...meta });
  // Ancien document : SANS les nouvelles sections (doit rester valide et s'enrichir de défauts).
  const ancien = fusionnerReglages({ caisses: { depuis: `${today.slice(0, 7)}-01`, liquideDzd: 0, baridimobDzd: 0, usdtCents: 0 } });
  delete ancien.paiements; delete ancien.alertes; delete ancien.messages;
  await adminSet('settings/general', { ...ancien, updatedAt: now, updatedBy: UIDS.admin });
  await adminSet('clients/cli_dette', {
    nom: 'Client Dette', nomRecherche: 'client dette', telephone: '0555123456', telKey: '555123456', instagram: '', notes: '', studio: false, archive: false,
    soldeOuvertureDzd: 0, soldeDzd: 30000, detteDepuis: today, creditMaxDzd: null, promesse: null, derniereRelance: null, source: 'app', ...meta,
  });
}

describe('Réglages complétés (navigateur + émulateurs)', { skip: SAUTER, timeout: 600_000 }, () => {
  let navigateur, serveur, base;
  before(async () => {
    await viderEmulateurs();
    await definirRegles(null);
    await semer();
    serveur = await serveurStatique();
    base = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => {
    try { await definirRegles(null); } catch { /* ignoré */ }
    await navigateur?.close();
    serveur?.close();
  });

  it('admin : groupes courts, sections, anciens réglages intacts, message de relance utilisé', async () => {
    const { page, contexte, erreurs, aller } = await nouvellePage(navigateur, base, { width: 390, height: 844 });
    await aller('#/reglages');
    await seConnecter(page, 'admin@test.dz');
    await page.getByRole('heading', { level: 1, name: 'Réglages' }).waitFor();
    await page.locator('#reglages-groupe-entreprise').waitFor();
    assert.equal(await page.locator('[id^="reglages-groupe-"]').count(), 5);
    for (const g of ['entreprise', 'argent', 'clients', 'equipe', 'donnees']) {
      assert.ok(await page.locator(`#reglages-groupe-${g} [id^="reglages-lien-"]`).count() <= 7, `groupe ${g} ≤ 7 lignes`);
    }
    for (const cle of ['legal', 'paiements', 'relances', 'alertes']) await page.locator(`#reglages-lien-${cle}`).waitFor();
    await controlesMiseEnPage(page);
    await capture(page, 'sections-01-accueil');

    // ----- Infos légales -----
    await page.locator('#reglages-lien-legal').click();
    await page.locator('#form-legal').waitFor();
    await page.locator('#form-legal [name="email"]').fill('contact@agence.dz');
    await page.locator('#form-legal [name="nif"]').fill('123456');
    await page.locator('#form-legal [name="mentionLegale"]').fill('Merci de votre confiance');
    await enregistrer(page, '#form-legal');
    let r = await adminGet('settings/general');
    assert.equal(r.entreprise.email, 'contact@agence.dz');
    assert.equal(r.entreprise.nif, '123456');
    await controlesMiseEnPage(page);
    await capture(page, 'sections-02-legal');

    // ----- Paiements -----
    await allerA(page, '#/reglages/paiements', 'Paiements');
    await page.locator('#form-paiements').waitFor();
    await page.locator('#form-paiements [name="ccp"]').fill('0044032948 clé 28');
    await page.locator('#form-paiements [name="redotpay"]').fill('RDP-777');
    await page.locator('#form-paiements [name="afficherSurDocuments"]').selectOption('oui');
    await enregistrer(page, '#form-paiements');
    r = await adminGet('settings/general');
    assert.equal(r.paiements.ccp, '0044032948 clé 28');
    assert.equal(r.paiements.afficherSurDocuments, true);
    assert.equal(r.paiements.baridimob, '');
    await capture(page, 'sections-03-paiements');

    // ----- Alertes : refus puis succès -----
    await allerA(page, '#/reglages/alertes', 'Alertes clients');
    await page.locator('#form-alertes').waitFor();
    assert.equal(await page.locator('[name="clientInactifJours"]').inputValue(), '30');
    assert.equal(await page.locator('[name="priseEnChargeH"]').inputValue(), '12');
    await page.locator('[name="livraisonH"]').fill('abc');
    await page.locator('#form-alertes').getByRole('button', { name: 'Enregistrer' }).click();
    await page.locator('#form-alertes [role="alert"], #form-alertes .champ-erreur').first().waitFor();
    assert.equal((await adminGet('settings/general')).alertes?.livraisonH, 48, 'rien d’enregistré sur erreur (défaut conservé)');
    await page.locator('[name="livraisonH"]').fill('0');
    await page.locator('[name="clientInactifJours"]').fill('45');
    await enregistrer(page, '#form-alertes');
    r = await adminGet('settings/general');
    assert.deepEqual(r.alertes, { clientInactifJours: 45, priseEnChargeH: 12, livraisonH: 0 });

    // ----- Messages de relance : utilisés dans Clients › À relancer -----
    await allerA(page, '#/reglages/relances', 'Messages de relance');
    await page.locator('#form-relances').waitFor();
    await page.locator('#form-relances [name="relanceDouce"]').fill('Salut {client}, il reste {montant} chez {agence}.');
    await enregistrer(page, '#form-relances');
    r = await adminGet('settings/general');
    assert.equal(r.messages.relanceDouce, 'Salut {client}, il reste {montant} chez {agence}.');
    await page.evaluate(() => { location.hash = '#/clients?filtre=dettes'; });
    await page.locator('#relancer-cli_dette').waitFor();
    await page.locator('#relancer-cli_dette').getByRole('button', { name: 'Relancer' }).click();
    await page.locator('.message-relance').waitFor();
    assert.match(norm(await page.locator('.message-relance').textContent()), /^Salut Client Dette, il reste .*30.*DA chez /);

    // ----- Anciens réglages inchangés -----
    r = await adminGet('settings/general');
    assert.equal(r.tauxAchat, 255);
    assert.equal(r.margeMinDzdParUsd, 40);
    assert.equal(r.relanceEcartJours, 3);
    assert.deepEqual(r.passation, { debut: '16:00', fin: '16:30' });
    assert.deepEqual(erreurs.filter((e) => !/favicon/.test(e)), []);
    await contexte.close();
  });

  it('équipe : sections refusées', async () => {
    const { page, contexte, aller } = await nouvellePage(navigateur, base, { width: 390, height: 844 });
    await aller('#/reglages/paiements');
    await seConnecter(page, 'douaa@test.dz');
    await page.getByText('Réservé').first().waitFor();
    assert.equal(await page.locator('#form-paiements').count(), 0);
    await contexte.close();
  });
});
