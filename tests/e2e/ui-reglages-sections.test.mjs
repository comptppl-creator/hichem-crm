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
  await adminSet('clients/cli_sans_tel', {
    nom: 'Client Sans Tel', nomRecherche: 'client sans tel', telephone: '12 34', telKey: '', instagram: '', notes: '', studio: false, archive: false,
    soldeOuvertureDzd: 0, soldeDzd: 15000, detteDepuis: today, creditMaxDzd: null, promesse: null, derniereRelance: null, source: 'app', ...meta,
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
    await page.locator('#message-whatsapp').waitFor();
    assert.match(norm(await page.locator('#message-whatsapp').inputValue()), /^Salut Client Dette, il reste .*30.*DA chez /);

    // ----- Anciens réglages inchangés -----
    r = await adminGet('settings/general');
    assert.equal(r.tauxAchat, 255);
    assert.equal(r.margeMinDzdParUsd, 40);
    assert.equal(r.relanceEcartJours, 3);
    assert.deepEqual(r.passation, { debut: '16:00', fin: '16:30' });
    assert.deepEqual(erreurs.filter((e) => !/favicon/.test(e)), []);
    await contexte.close();
  });

  it('lot 26 : modèles WhatsApp (admin), message modifiable, wa.me sans appel externe, bouton désactivé sans numéro', async () => {
    const { page, contexte, erreurs, aller } = await nouvellePage(navigateur, base, { width: 390, height: 844 });
    const externes = [];
    contexte.on('request', (r) => {
      const u = new URL(r.url());
      if (!['127.0.0.1', 'localhost'].includes(u.hostname) && !['www.gstatic.com', 'wa.me', 'fonts.googleapis.com', 'fonts.gstatic.com'].includes(u.hostname)) externes.push(r.url());
    });
    await contexte.route('https://wa.me/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: 'ok' }));
    await aller('#/reglages/modeles_wa');
    await seConnecter(page, 'admin@test.dz');
    await page.locator('#form-modeles-wa').waitFor();
    assert.equal(await page.locator('#form-modeles-wa textarea').count(), 5); // 4 modèles + résultats (lot 31)
    await page.locator('#form-modeles-wa [name="rappel"]').fill('Cher {client}, rappel : {montant} le {date}.');
    await page.locator('#form-modeles-wa [name="bienvenue"]').fill('Bienvenue {client} !');
    await enregistrer(page, '#form-modeles-wa');
    const r = await adminGet('settings/general');
    assert.equal(r.modelesWhatsApp.rappel, 'Cher {client}, rappel : {montant} le {date}.');
    assert.equal(r.modelesWhatsApp.finSponsor, '');
    assert.equal(r.messages.relanceDouce.startsWith('Salut'), true, 'anciens messages de relance intacts');

    // Fiche d'un client avec dette : modèle de rappel de l'admin, message modifiable, modèle « Bienvenue » (ne note rien)
    await page.evaluate(() => { location.hash = '#/clients/cli_dette'; });
    await page.locator('#btn-relancer').waitFor();
    await page.locator('#btn-relancer').click();
    const zone = page.locator('#message-whatsapp');
    await zone.waitFor();
    assert.match(norm(await zone.inputValue()), /^Cher Client Dette, rappel : .*30.*DA le \d{2}\/\d{2}\/\d{4}\.$/);
    const bouton = page.getByRole('button', { name: 'Relancer sur WhatsApp' });
    assert.equal(await bouton.isDisabled(), false);
    assert.ok((await bouton.boundingBox()).height >= 48, 'bouton ≥ 48 px');
    assert.ok((await zone.boundingBox()).x + (await zone.boundingBox()).width <= 390, 'tient dans 390 px');
    await capture(page, 'wa-01-modele');
    await page.locator('select[name="modeleWa"]').selectOption('bienvenue');
    assert.equal(await zone.inputValue(), 'Bienvenue Client Dette !');
    await zone.fill('Bienvenue Client Dette ! 100% à vous & à bientôt ?');
    let [popup] = await Promise.all([contexte.waitForEvent('page'), bouton.click()]);
    await popup.waitForLoadState('domcontentloaded');
    assert.equal(popup.url(), 'https://wa.me/213555123456?text=' + encodeURIComponent('Bienvenue Client Dette ! 100% à vous & à bientôt ?'));
    await popup.close();
    assert.equal((await adminGet('clients/cli_dette')).derniereRelance, null, 'un modèle autre que le rappel ne note pas de relance');

    // Rappel de paiement : message modifié par l'employé, URL encodée, derniereRelance notée
    await page.locator('#btn-relancer').waitFor();
    await page.locator('#btn-relancer').click();
    await zone.waitFor();
    await zone.fill('Merci de régler 30 000 DA avant demain.\nCordialement');
    [popup] = await Promise.all([contexte.waitForEvent('page'), page.getByRole('button', { name: 'Relancer sur WhatsApp' }).click()]);
    await popup.waitForLoadState('domcontentloaded');
    assert.equal(popup.url(), 'https://wa.me/213555123456?text=' + encodeURIComponent('Merci de régler 30 000 DA avant demain.\nCordialement'));
    await popup.close();
    await page.getByText('Relance notée.').waitFor();
    assert.equal((await adminGet('clients/cli_dette')).derniereRelance, today);

    // Sans téléphone valide : message clair, bouton désactivé
    await page.evaluate(() => { location.hash = '#/clients/cli_sans_tel'; });
    await page.locator('#btn-relancer').waitFor();
    await page.locator('#btn-relancer').click();
    await page.locator('#relance-sans-numero').waitFor();
    assert.match(norm(await page.locator('#relance-sans-numero').textContent()), /Pas de numéro WhatsApp valide/);
    assert.equal(await page.getByRole('button', { name: 'Relancer sur WhatsApp' }).isDisabled(), true);
    await capture(page, 'wa-02-sans-numero');
    await page.getByRole('button', { name: 'Annuler' }).click();
    assert.equal((await adminGet('clients/cli_sans_tel')).derniereRelance, null);

    assert.deepEqual(externes, [], 'aucun appel réseau externe (seul wa.me, après clic, est ouvert dans un nouvel onglet)');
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

  it('réglages : relus juste après un enregistrement, même quand une autre lecture est en route', async () => {
    const { page, contexte, aller } = await nouvellePage(navigateur, base, { width: 390, height: 844 });
    await aller('#/reglages/taux');
    await seConnecter(page, 'admin@test.dz');
    await page.getByRole('heading', { level: 1, name: /Taux/ }).waitFor();
    const perimes = await page.evaluate(async () => {
      const d = await import('/src/data/reglages.js');
      let n = 0;
      let fini = false;
      const fond = (async () => { while (!fini) { d.lireReglages().catch(() => {}); await new Promise((r) => setTimeout(r, Math.random() * 4)); } })();
      for (let i = 0; i < 60; i++) {
        await d.ecrireReglages({ nomEntreprise: `Essai ${i}` });
        if ((await d.lireReglages()).nomEntreprise !== `Essai ${i}`) n++;
      }
      await d.ecrireReglages({ nomEntreprise: 'Hichem Sponsor' });
      fini = true;
      await fond;
      return n;
    });
    assert.equal(perimes, 0);
    await contexte.close();
  });
});
