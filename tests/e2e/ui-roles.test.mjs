// =============================================================================
// tests/e2e/ui-roles.test.mjs — Rôle par rôle : ce que chaque écran montre et permet.
// Équipe : aucun « accès refusé », aucune paie, aucune marge ni coût d'achat. Comptable : lecture seule, sans paie.
// Compte assistant : un seul écran, sans CRM.
// Client (tracking.html) : aucun montant en dollars. Données inventées. 390 px.
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  SAUTER, playwright, adminSet, adminList, viderEmulateurs, semerBase, creerCompte, serveurStatique, nouvellePage,
  seConnecter,
} from './lot-ui-c-outils.mjs';

const TEL = { width: 390, height: 844 };
const PAIE = /Paie secrète|45[\s\u00a0\u202f]?000/;
const MARGE = /marge|bénéfice|vente à perte|taux d[’']achat|par dollar/i;
const DOLLARS = /\$|USD|dollar/i;

let S;
let urlBase;

async function semer() {
  S = await semerBase();
  const { now, today, meta, uids } = S;
  uids.compta = await creerCompte('compta@test.dz');
  await adminSet(`users/${uids.compta}`, { nom: 'Compta', email: 'compta@test.dz', role: 'comptable', membre: null, actif: true, langue: 'fr', ...meta });
  uids.assistant = await creerCompte('assistant@test.dz');
  await adminSet(`users/${uids.assistant}`, { nom: 'Assistant', email: 'assistant@test.dz', role: 'assistant', membre: null, actif: true, langue: 'fr', ...meta });
  await adminSet('clients/cli_r', {
    nom: 'Client Rôles', nomRecherche: 'client roles', telephone: '0555123456', telKey: '555123456', instagram: '', notes: '', studio: false, archive: false,
    soldeOuvertureDzd: 0, soldeDzd: 26000, detteDepuis: today, creditMaxDzd: null, promesse: null, derniereRelance: null, source: 'app', ...meta,
  });
  await adminSet('offres/off_r', { nom: 'Pack 7 jours', prixDzd: 30000, budgetUsdCents: 10000, dureeJours: 7, actif: true, ...meta });
  // Sponsoring à marge faible (prix 26 000 pour 100 $ à 255) : « cas à décider » de l'admin seul.
  await adminSet('operations/op_r', {
    clientId: 'cli_r', clientNom: 'Client Rôles', offreId: null, libelle: 'Offre basse', plateforme: 'meta', comptePubId: null, prixDzd: 26000,
    budgetUsdCents: 10000, tauxAchat: 255, dureeJours: 7, date: today, commandeLe: now - 1000, statut: 'en_attente', executePar: 'douaa',
    enregistrePar: uids.admin, dateExecution: null, jourExecution: null, verifiePar: null, verifieParUid: null, verifieLe: null, erreur: null,
    nbErreurs: 0, termineLe: null, stockUsd: true, note: '', source: 'app', ...meta,
  });
  await adminSet('depenses/dep_sal', { date: today, categorie: 'salaire', libelle: 'Paie secrète', caisse: 'liquide', montantDzd: 45000,
    montantUsdCents: 0, employeId: 'emp1', periode: today.slice(0, 7), chargeFixeId: null, avanceId: null, note: '', source: 'app', ...meta });
}

async function ouvrir(navigateur, email) {
  const o = await nouvellePage(navigateur, urlBase, TEL);
  await o.aller('#/aujourdhui');
  await seConnecter(o.page, email);
  return o;
}

/** Change de route dans l'application déjà ouverte et attend la fin du chargement. */
async function voir(page, hash) {
  await page.evaluate((h) => { location.hash = h; }, hash);
  await page.locator('#contenu .ecran h1').first().waitFor();
  await page.waitForFunction(() => ![...document.querySelectorAll('#contenu .etat-chargement')].some((n) => n.offsetParent !== null && !n.closest('details:not([open])')), null, { timeout: 15_000 })
    .catch(async () => assert.fail(`chargement sans fin sur ${hash} : ${await page.evaluate(() => [...document.querySelectorAll('#contenu .etat-chargement')].filter((n) => n.offsetParent !== null && !n.closest('details:not([open])')).map((n) => { const ids = []; for (let p = n; p; p = p.parentElement) if (p.id) ids.push(p.id); return ids.join(' < '); }).join(' | '))}`));
  await page.waitForTimeout(250);
  return page.locator('body').innerText();
}

describe('Rôles : chaque écran (navigateur + émulateurs)', { skip: SAUTER, timeout: 600_000 }, () => {
  let navigateur, serveur;
  before(async () => {
    await viderEmulateurs();
    await semer();
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  it('équipe : tous ses écrans s’ouvrent sans refus, sans paie ni marge', async () => {
    const { page, contexte, erreurs } = await ouvrir(navigateur, 'douaa@test.dz');
    await page.locator('.coquille').waitFor();
    for (const h of ['#/aujourdhui', '#/clients', '#/clients/cli_r', '#/argent/recus', '#/argent/depenses', '#/argent/paiements', '#/pub',
      '#/equipe', '#/equipe/service', '#/equipe/indicateurs', '#/equipe/verifier', '#/equipe/reclamations', '#/equipe/performance',
      '#/reglages', '#/alertes', '#/journee', '#/problemes', '#/planning', '#/controle']) {
      const texte = await voir(page, h);
      assert.equal(await page.locator('#contenu .etat-erreur').count(), 0, `erreur sur ${h} : ${texte.slice(0, 400)}`);
      assert.doesNotMatch(texte, PAIE, h);
      assert.doesNotMatch(texte, MARGE, h);
    }
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('équipe : les écrans du responsable sont fermés', async () => {
    const { page, contexte, erreurs } = await ouvrir(navigateur, 'douaa@test.dz');
    await page.locator('.coquille').waitFor();
    for (const h of ['#/equipe/paie', '#/equipe/primes', '#/equipe/evaluation', '#/equipe/rh', '#/argent/dollars', '#/argent/caisses',
      '#/argent/resultat', '#/argent/frais', '#/reglages/taux', '#/reglages/utilisateurs', '#/reglages/journal', '#/alertes/supervision',
      '#/alertes/a-valider', '#/tableau', '#/cloture']) {
      const texte = await voir(page, h);
      assert.match(texte, /Réservé au responsable/, h);
    }
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('équipe : saisie d’un sponsor à prix bas — averti sans marge, coût ni taux ; l’enregistrement marche', async () => {
    const { page, contexte, erreurs } = await ouvrir(navigateur, 'douaa@test.dz');
    await page.locator('.coquille').waitFor();
    await voir(page, '#/nouveau-sponsoring?client=cli_r');
    const f = page.locator('#form-sponsoring');
    await f.locator('select[name="offre"]').selectOption('perso');
    await f.locator('input[name="libelle"]').fill('Offre test');
    await f.locator('input[name="prix"]').fill('20000');
    await f.locator('input[name="budget"]').fill('100');
    await f.locator('label.choix').first().click();
    assert.equal(await f.locator('input[name="taux"]').isVisible(), false, 'taux d’achat caché à l’équipe');
    assert.doesNotMatch(await f.innerText(), MARGE);
    await f.getByRole('button', { name: 'Enregistrer le sponsoring' }).click();
    const dlg = page.locator('dialog.modale').last();
    await dlg.locator('#liste-avertissements').waitFor();
    assert.match(await dlg.innerText(), /Prix bas/);
    assert.doesNotMatch(await dlg.innerText(), MARGE);
    await dlg.getByRole('button', { name: 'Enregistrer quand même' }).click();
    await page.getByRole('heading', { level: 1, name: 'Fiche client' }).waitFor();
    const creee = (await adminList('operations')).find((o) => o.libelle === 'Offre test');
    assert.equal(creee?.tauxAchat, 255);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('comptable : une seule page en lecture seule, quelle que soit l’adresse, sans paie', async () => {
    const { page, contexte, erreurs } = await ouvrir(navigateur, 'compta@test.dz');
    await page.locator('#page-comptable').waitFor();
    for (const h of ['#/equipe/paie', '#/reglages', '#/argent/resultat']) {
      await page.evaluate((x) => { location.hash = x; }, h);
      await page.waitForTimeout(400);
      assert.equal(await page.locator('#page-comptable button').count(), 1, h);
      assert.doesNotMatch(await page.locator('body').innerText(), PAIE, h);
    }
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('compte assistant : un seul écran sans CRM, quelle que soit l’adresse', async () => {
    const { page, contexte, erreurs } = await ouvrir(navigateur, 'assistant@test.dz');
    await page.locator('#page-assistant').waitFor();
    for (const h of ['#/clients', '#/equipe/paie', '#/argent/resultat']) {
      await page.evaluate((x) => { location.hash = x; }, h);
      await page.waitForTimeout(400);
      assert.equal(await page.locator('button').count(), 1, h);
      assert.equal(await page.locator('.coquille').count(), 0, h);
      assert.doesNotMatch(await page.locator('body').innerText(), PAIE, h);
    }
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('client en suivi : aucun dollar, même sur un lien publié avant la correction', async () => {
    const code = 'A'.repeat(22);
    const now = Date.now();
    const vide = { resultats: 3, typeResultat: 'messages', depensePlateforme: 4200, budgetPlateforme: 10000, devisePlateforme: 'USD',
      periodeDu: null, periodeAu: null, fraicheur: 'a_jour', observeLe: now };
    const base = { ref: '', plateforme: 'meta', statut: 'en_cours', debut: S.today, fin: S.today, dureeJours: 7, budgetType: 'total',
      depense: 4200, depenseEstimee: false, restant: 5800, ...vide };
    await adminSet(`trackingPublic/${code}`, { v: 1, actif: true, client: 'Client Rôles', autres: 0, publieLe: now,
      sponsors: [{ ...base, devise: 'USD', budget: 10000, tauxDzd: null }, { ...base, devise: 'USD', budget: 10000, tauxDzd: 360 }] });
    const o = await nouvellePage(navigateur, urlBase, TEL);
    await o.page.goto(`${urlBase}/tracking.html?emu#${code}`);
    await o.page.locator('article.carte-res').first().waitFor();
    assert.equal(await o.page.locator('article.carte-res').count(), 2);
    const texte = await o.page.locator('#track').innerText();
    assert.doesNotMatch(texte, DOLLARS, texte);
    assert.match(texte, /36[\s\u00a0\u202f]000[\s\u00a0]DA/); // 100 $ au taux de cette offre (360)
    for (let i = 0; i < 2; i += 1) {
      await o.page.locator('article.carte-res').nth(i).locator('.carte-res-lien').click();
      const detail = await o.page.locator('#track-detail').innerText();
      assert.doesNotMatch(detail, DOLLARS, detail);
      await o.page.locator('dialog').getByRole('button', { name: 'Fermer' }).click();
    }
    assert.deepEqual(o.erreurs, []);
    await o.contexte.close();
  });
});
