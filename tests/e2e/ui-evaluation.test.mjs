// =============================================================================
// tests/e2e/ui-evaluation.test.mjs — Équipe › Évaluation des primes (Playwright + émulateurs).
// Données FICTIVES. Vérifie : budget (plafond 15 % du bénéfice), récapitulatif des 4 employés (pas le dirigeant),
// recalcul en direct (erreur non imputable), justification obligatoire, validation (mois figé), réouverture tracée,
// historique, réglages de la grille (validation stricte, autres réglages intacts), option paie, accès refusé à l'équipe.
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/ui-evaluation.test.mjs"
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  SAUTER, playwright, adminSet, adminGet, adminList, viderEmulateurs, semerBase, serveurStatique, ouvrirEcran, controlesMiseEnPage, texte, capture,
} from './lot-ui-c-outils.mjs';

let S;
let urlBase;
const chiffres = (s) => Number(String(s).replace(/[^\d-]/g, ''));

async function semer() {
  S = await semerBase();
  const { now, today, meta, uids } = S;
  const emp = (id, nom, extra = {}) => adminSet(`employes/${id}`, { nom, actif: true, chefId: null, objectifMensuel: 0, sansPrime: false, source: 'app', ...meta, ...extra });
  await emp('wissem', 'Wissem');
  await emp('douaa', 'Douaa');
  await emp('ryma', 'Ryma');
  await emp('ali', 'Ali');
  await emp('dirigeant', 'Hichem', { sansPrime: true });
  await adminSet('clients/cli_a', {
    nom: 'Client Alpha', nomRecherche: 'client alpha', telephone: '', telKey: '', instagram: '', notes: '', studio: false, archive: false,
    soldeOuvertureDzd: 0, soldeDzd: 0, detteDepuis: null, creditMaxDzd: null, promesse: null, derniereRelance: null, source: 'app', ...meta,
  });
  const op = (id, executePar, extra = {}) => adminSet(`operations/${id}`, {
    clientId: 'cli_a', clientNom: 'Client Alpha', offreId: null, libelle: 'Pack', plateforme: 'meta', comptePubId: null,
    prixDzd: 30000, budgetUsdCents: 0, tauxAchat: 255, dureeJours: 7, date: today, commandeLe: now - 7_200_000, statut: 'verifie',
    executePar, enregistrePar: uids.admin, dateExecution: now - 3_600_000, jourExecution: today, verifiePar: 'wissem',
    verifieParUid: uids.admin, verifieLe: now - 1_800_000, erreur: null, nbErreurs: 0, termineLe: null, stockUsd: true, note: '', source: 'app',
    createdAt: now - 7_200_000, createdBy: uids.admin, updatedAt: now, updatedBy: uids.admin, ...extra,
  });
  await op('ope_d1', 'douaa');
  await op('ope_d2', 'douaa');
  await op('ope_d3', 'douaa', { nbErreurs: 1, erreur: { motif: 'Panne Meta', le: now - 3_000_000, parUid: uids.admin } });
  await op('ope_r1', 'ryma');
  await op('ope_r2', 'ryma', { verifiePar: 'douaa' });
  // CA 150 000 − loyer 50 000 = bénéfice 100 000 → plafond 15 % = 15 000.
  await adminSet('depenses/dep_loyer', { date: today, categorie: 'loyer', libelle: 'Loyer', caisse: 'liquide', montantDzd: 50000, montantUsdCents: 0,
    employeId: null, periode: null, chargeFixeId: null, avanceId: null, note: '', source: 'app', ...meta });
}

describe('Évaluation des primes (navigateur + émulateurs)', { skip: SAUTER, timeout: 600_000 }, () => {
  let navigateur, serveur;
  before(async () => {
    await viderEmulateurs();
    await semer();
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  const ouvrir = (email = 'admin@test.dz', hash = '#/equipe/evaluation', titre = 'Évaluation des primes') =>
    ouvrirEcran(navigateur, urlBase, { email, hash, titre });

  it('budget, récapitulatif des 4 employés, recalcul en direct, mise en page mobile', async () => {
    const { page, contexte, erreurs } = await ouvrir();
    await page.locator('#eval-budget').waitFor();
    assert.equal(chiffres(await texte(page, '#eval-benefice dd')), 100000);
    assert.equal(chiffres(await texte(page, '#eval-plafond dd')), 15000);
    const final = chiffres(await texte(page, '#eval-total-final dd'));
    assert.ok(final <= 15000, `total après plafond ${final} ≤ 15 000`);
    for (const id of ['wissem', 'douaa', 'ryma', 'ali']) await page.locator(`#eval-recap-${id}`).waitFor();
    assert.equal(await page.locator('#eval-recap-dirigeant').count(), 0, 'le dirigeant n\'a pas de prime');
    await page.getByText('Plafond respecté').waitFor();
    // Erreur « Panne Meta » cochée non imputable : la note de Douaa monte, sans rechargement.
    const avant = chiffres(await texte(page, '#eval-total-douaa dd'));
    await page.locator('#excl-douaa-ope_d3').check();
    await page.waitForFunction((a) => Number(document.querySelector('#eval-total-douaa dd').textContent.replace(/[^\d]/g, '')) > a, avant);
    await controlesMiseEnPage(page);
    await capture(page, 'evaluation-primes');
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('justification obligatoire, validation (mois figé), historique, réouverture tracée', async () => {
    const { page, contexte, erreurs } = await ouvrir();
    await page.locator('#btn-eval-valider').waitFor();
    await page.locator('#btn-eval-valider').click();
    await page.getByText('4 justification(s) manquante(s).').waitFor();
    const mois = S.today.slice(0, 7);
    assert.equal(await adminGet(`evaluationsPrimes/${mois}`), null, 'rien n\'est écrit sans justification');

    await page.locator('[name="eval-retards-ali"]').fill('2');
    await page.locator('#excl-douaa-ope_d3').check();
    for (const id of ['wissem', 'douaa', 'ryma', 'ali']) await page.locator(`[name="eval-justif-${id}"]`).fill(`Évaluation du mois pour ${id} : données du CRM.`);
    await page.locator('#btn-eval-enregistrer').click();
    await page.getByText('Brouillon enregistré.').waitFor();
    let doc = await adminGet(`evaluationsPrimes/${mois}`);
    assert.equal(doc.etat, 'brouillon');
    assert.equal(doc.saisies.ali.retards, 2);
    assert.deepEqual(doc.saisies.douaa.exclusionsOps, ['ope_d3']);
    assert.equal(doc.saisies.ali.justifieParUid, S.uids.admin);

    await page.locator('#btn-eval-valider').click();
    await page.locator('dialog.modale').getByRole('button', { name: 'Valider le mois' }).click();
    await page.getByText('Mois validé et figé.').waitFor();
    doc = await adminGet(`evaluationsPrimes/${mois}`);
    assert.equal(doc.etat, 'valide');
    assert.equal(doc.valideParUid, S.uids.admin);
    assert.equal(doc.resultat.budgetDzd, 15000);
    assert.ok(doc.resultat.totalFinalDzd <= doc.resultat.budgetDzd);
    assert.deepEqual(Object.keys(doc.resultat.lignes).sort(), ['ali', 'douaa', 'ryma', 'wissem']);
    for (const l of Object.values(doc.resultat.lignes)) assert.ok(Number.isInteger(l.primeFinaleDzd) && l.primeFinaleDzd <= 18000);
    assert.equal(doc.resultat.lignes.ali.mesures.retards, 2);
    // Figé : plus de champs de saisie, historique présent.
    await page.locator('#btn-eval-rouvrir').waitFor();
    assert.equal(await page.locator('[name="eval-justif-ali"]').count(), 0);
    await page.locator(`#eval-hist-${mois}`).waitFor();
    assert.ok((await adminList('journal')).some((j) => j.action === 'primes.valider' && j.refId === mois));
    await controlesMiseEnPage(page);

    // Réouverture : motif obligatoire, tracé.
    await page.locator('#btn-eval-rouvrir').click();
    await page.locator('dialog.modale [name="motif"]').fill('Absence de Ali justifiée après coup');
    await page.locator('dialog.modale').getByRole('button', { name: 'Rouvrir le mois' }).click();
    await page.getByText('Mois rouvert.').waitFor();
    doc = await adminGet(`evaluationsPrimes/${mois}`);
    assert.equal(doc.etat, 'brouillon');
    assert.equal(doc.resultat, null);
    assert.equal(doc.rouverture.motif, 'Absence de Ali justifiée après coup');
    assert.equal(doc.rouverture.parUid, S.uids.admin);
    assert.equal(doc.saisies.ali.justification, 'Évaluation du mois pour ali : données du CRM.', 'les saisies sont gardées');
    await page.locator('#btn-eval-valider').waitFor();
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('réglages de la grille : plafond > 15 % refusé ; 10 % enregistré sans toucher aux autres réglages', async () => {
    const { page, contexte, erreurs } = await ouvrir();
    const avant = await adminGet('settings/general');
    await page.locator('#eval-reglages summary').click();
    const pct = page.locator('#form-eval-reglages [name="pe_pctBudget"]');
    await pct.fill('16');
    await page.locator('#form-eval-reglages button[type="submit"]').click();
    await page.locator('#form-eval-reglages .champ-invalide [name="pe_pctBudget"]').waitFor();
    assert.equal((await adminGet('settings/general')).primesEvaluees.pctBudget, 15);
    await page.locator('#form-eval-reglages [name="pe_poids_media_buyer_qualite"]').fill('50');
    await pct.fill('10');
    await page.locator('#form-eval-reglages button[type="submit"]').click();
    await page.getByText('La somme des poids doit faire 100.').first().waitFor();
    await page.locator('#form-eval-reglages [name="pe_poids_media_buyer_qualite"]').fill('45');
    await page.locator('#form-eval-reglages button[type="submit"]').click();
    await page.getByText('Réglages de la grille enregistrés.').waitFor();
    const apres = await adminGet('settings/general');
    assert.equal(apres.primesEvaluees.pctBudget, 10);
    assert.equal(apres.tauxAchat, avant.tauxAchat);
    assert.deepEqual(apres.primes, avant.primes, 'les modes de primes existants ne changent pas');
    assert.deepEqual(apres.caisses, avant.caisses);
    await page.waitForFunction(() => document.querySelector('#eval-plafond dd')?.textContent.replace(/[^\d]/g, '') === '10000');
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('paie : option désactivée par défaut ; activée, la paie annonce la source (mois non validé → 0)', async () => {
    let o = await ouvrir('admin@test.dz', '#/equipe/paie', 'Paie de l’équipe');
    await o.page.locator('#paie-resume').waitFor();
    assert.equal(await o.page.locator('#paie-source-eval').count(), 0);
    await o.contexte.close();
    const s = await adminGet('settings/general');
    const { id: _id, ...reglages } = s;
    await adminSet('settings/general', { ...reglages, primesEvaluees: { ...s.primesEvaluees, utiliserPourPaie: true } });
    o = await ouvrir('admin@test.dz', '#/equipe/paie', 'Paie de l’équipe');
    await o.page.locator('#paie-resume').waitFor();
    await o.page.getByText('Primes à 0 : l’évaluation de ce mois n’est pas encore validée.').waitFor();
    assert.deepEqual(o.erreurs, []);
    await o.contexte.close();
    // L'écran Primes (calcul automatique) prévient que ce ne sont pas les montants payés
    o = await ouvrir('admin@test.dz', '#/equipe/primes', 'Primes de l’équipe');
    await o.page.locator('#primes-non-payees').waitFor();
    assert.deepEqual(o.erreurs, []);
    await o.contexte.close();
  });

  it('accès : Équipe › Primes mène à l\'évaluation (admin) ; l\'équipe voit « Réservé au responsable »', async () => {
    let o = await ouvrir('admin@test.dz', '#/equipe/primes', 'Primes de l’équipe');
    await o.page.locator('#lien-evaluation').click();
    await o.page.getByRole('heading', { level: 1, name: 'Évaluation des primes' }).waitFor();
    await o.page.locator('#eval-budget').waitFor();
    assert.deepEqual(o.erreurs, []);
    await o.contexte.close();
    o = await ouvrir('douaa@test.dz', '#/equipe', 'Équipe');
    await o.page.locator('#equipe-lien-service').waitFor();
    assert.equal(await o.page.locator('#equipe-lien-primes').count(), 0);
    await o.page.evaluate(() => { location.hash = '#/equipe/evaluation'; });
    await o.page.getByText('Réservé au responsable').first().waitFor();
    assert.equal(await o.page.locator('#eval-budget').count(), 0);
    await o.contexte.close();
  });
});
