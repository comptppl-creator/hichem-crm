// =============================================================================
// tests/e2e/ui-anti-fautes.test.mjs — Lot 28 « Anti-fautes de frappe » (navigateur 390 px + émulateurs) :
//   Nouveau sponsoring : libellé « Budget TOTAL en USD (pas par jour) », ligne « 14 $ ÷ 5 jours = 2,80 $/jour » en direct,
//   avertissements NON BLOQUANTS (13 au lieu de 14, 70 = 14 × 5, offre inconnue), « Corriger » / « C'est voulu »,
//   enregistrement toujours possible ; taux sans offre active ; modification d'un sponsoring (admin) ; contrôle interne a posteriori.
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/ui-anti-fautes.test.mjs"
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  SAUTER, playwright, adminSet, adminList, viderEmulateurs, semerBase, serveurStatique, ouvrirEcran, controlesMiseEnPage, choisirClient,
} from './lot-ui-c-outils.mjs';
import { controlerPeriode } from '../../src/core/controle-interne.js';

let S;
let urlBase;
const net = (x) => String(x).replace(/[\u2066-\u2069]/g, '').replace(/[\u00A0\u202F]/g, ' ').replace(/\s+/g, ' ').trim();   // sans marques d'isolation ni espaces insécables
const dlg = (page) => page.locator('dialog.modale').last();

async function semer() {
  S = await semerBase();
  const { meta, uids, now } = S;
  await adminSet('clients/cli_a', { nom: 'Client Anti', nomRecherche: 'client anti', telephone: '', telKey: '', instagram: '', notes: '', studio: false, archive: false,
    soldeOuvertureDzd: 0, soldeDzd: 0, detteDepuis: null, creditMaxDzd: null, promesse: null, derniereRelance: null, source: 'app', ...meta });
  await adminSet('offres/off_14', { nom: 'Pack 5 jours', prixDzd: 5000, budgetUsdCents: 1400, dureeJours: 5, actif: true, source: 'app', ...meta });
  await adminSet('operations/ope_faute', {
    clientId: 'cli_a', clientNom: 'Client Anti', offreId: null, libelle: 'Pack', plateforme: 'meta', comptePubId: null,
    prixDzd: 5000, budgetUsdCents: 7000, tauxAchat: 255, dureeJours: 5, date: S.today, commandeLe: now, statut: 'termine',
    executePar: 'douaa', enregistrePar: uids.admin, dateExecution: null, jourExecution: null, verifiePar: null,
    verifieParUid: null, verifieLe: null, erreur: null, nbErreurs: 0, termineLe: null, stockUsd: true, note: '', source: 'app',
    createdAt: now, createdBy: uids.admin, updatedAt: now, updatedBy: uids.admin });
}

describe('Anti-fautes de frappe (navigateur + émulateurs)', { skip: SAUTER, timeout: 600_000 }, () => {
  let navigateur, serveur;
  before(async () => {
    await viderEmulateurs();
    await semer();
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  it('libellé « TOTAL », ligne par jour, 13 vs 14, 70 = 14 × 5, Corriger, C\'est voulu, enregistrement jamais bloqué', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/nouveau-sponsoring', titre: 'Nouveau sponsoring' });
    const f = page.locator('#form-sponsoring');
    await f.getByText('Budget TOTAL en USD (pas par jour)').first().waitFor();
    const avant = (await adminList('operations')).length;
    await f.locator('input[name="prix"]').fill('5000');
    await f.locator('input[name="budget"]').fill('14');
    await f.locator('input[name="duree"]').fill('5');
    const ligne = page.locator('#ligne-par-jour');
    assert.match(net(await ligne.textContent()), /^14,00 \$ ÷ 5 jours = 2,80 \$\/jour$/);
    assert.equal(await page.locator('#anti-fautes .af-carte').count(), 0, 'saisie conforme à l\'offre : aucun avertissement');
    // 13 au lieu de 14 : offre inconnue, non bloquant
    await f.locator('input[name="budget"]').fill('13');
    await page.locator('#af-offre_inconnue').waitFor();
    assert.match(await page.locator('#af-offre_inconnue').textContent(), /Pack 5 jours/);
    assert.match(net(await ligne.textContent()), /13,00 \$ ÷ 5 jours = 2,60 \$\/jour/);
    await controlesMiseEnPage(page);
    // Corriger → budget 14, avertissement disparu
    await page.locator('#af-corriger-offre_inconnue').click();
    assert.equal(await f.locator('input[name="budget"]').inputValue(), '14');
    assert.equal(await f.locator('select[name="offre"]').inputValue(), 'off_14');
    assert.equal(await page.locator('#anti-fautes .af-carte').count(), 0);
    // 14 $ par jour = 70 $ saisis : « budget par jour », un seul avertissement
    await f.locator('input[name="budget"]').fill('70');
    await page.locator('#af-budget_par_jour').waitFor();
    assert.equal(await page.locator('#anti-fautes .af-carte').count(), 1);
    assert.match(net(await ligne.textContent()), /70,00 \$ ÷ 5 jours = 14,00 \$\/jour/);
    // « C'est voulu » masque pour cette saisie ; un autre chiffre le fait réapparaître
    await page.locator('#af-voulu-budget_par_jour').click();
    assert.equal(await page.locator('#anti-fautes .af-carte').count(), 0);
    await f.locator('input[name="budget"]').fill('71');
    await page.locator('#af-offre_inconnue').waitFor();
    // Jamais bloquant : on enregistre avec 13 $ (hors offre) en disant « c'est voulu »
    await f.locator('input[name="budget"]').fill('13');
    await page.locator('#af-voulu-offre_inconnue').click();
    await choisirClient(f, 'client', 'client anti', 'Client Anti');
    await f.locator('label.choix', { hasText: 'Douaa' }).click();
    await f.getByRole('button', { name: 'Enregistrer le sponsoring' }).click();
    await page.getByRole('heading', { level: 1, name: 'Fiche client' }).waitFor();
    const ops = await adminList('operations');
    assert.equal(ops.length, avant + 1, 'le sponsoring est enregistré malgré l\'écart');
    assert.ok(ops.some((o) => o.budgetUsdCents === 1300 && o.dureeJours === 5));
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('arabe : libellé et avertissement traduits, sens droite-gauche', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/nouveau-sponsoring', titre: 'Nouveau sponsoring' });
    await page.locator('#btn-langue').click();
    await page.waitForFunction(() => document.documentElement.dir === 'rtl');
    const f = page.locator('#form-sponsoring');
    await f.getByText('الميزانية الإجمالية بالدولار').first().waitFor();
    await f.locator('input[name="prix"]').fill('5000');
    await f.locator('input[name="budget"]').fill('13');
    await f.locator('input[name="duree"]').fill('5');
    await page.locator('#af-offre_inconnue').waitFor();
    assert.match(await page.locator('#af-offre_inconnue').textContent(), /أقرب عرض/);
    assert.equal(await page.locator('html').getAttribute('dir'), 'rtl');
    await controlesMiseEnPage(page);
    await page.locator('#btn-langue').click();   // la langue est mémorisée sur le compte : on la remet en français
    await page.waitForFunction(() => document.documentElement.dir === 'ltr');
    // Le retour au français est enregistré en tâche de fond : on l'attend, sinon le test suivant (même compte) s'ouvrirait en arabe.
    for (let i = 0; i < 50 && (await adminList('users')).some((u) => u.langue === 'ar'); i += 1) await new Promise((r) => setTimeout(r, 200));
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('modification d\'un sponsoring (admin) : ligne par jour + avertissement + Corriger ; contrôle interne a posteriori', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/clients/cli_a', titre: 'Fiche client' });
    await page.locator('#h-ope_faute').getByRole('button', { name: 'Gérer' }).click();
    await dlg(page).getByRole('button', { name: 'Corriger' }).click();
    const m = dlg(page);
    await m.locator('input[name="prix"]').waitFor();
    await m.locator('#af-budget_par_jour').waitFor();
    assert.match(net(await m.locator('#ligne-par-jour').textContent()), /70,00 \$ ÷ 5 jours = 14,00 \$\/jour/);
    await m.locator('#af-corriger-budget_par_jour').click();
    assert.equal(await m.locator('input[name="budget"]').inputValue(), '14');
    assert.equal(await m.locator('#anti-fautes .af-carte').count(), 0);
    await m.getByRole('button', { name: 'Annuler' }).click();   // rien n'est écrit
    assert.equal((await adminList('operations')).find((o) => o.id === 'ope_faute').budgetUsdCents, 7000);
    assert.deepEqual(erreurs, []);
    await contexte.close();
    // Contrôle interne : même écart détecté a posteriori, clé stable, sans écriture de règle.
    const ops = await adminList('operations');
    const offres = await adminList('offres');
    const constats = controlerPeriode({ today: S.today, operations: ops, historiqueParClient: {}, clients: [{ id: 'cli_a' }], offres, encaissements: [] });
    assert.ok(constats.some((c) => c.code === 'budget_par_jour' && c.operationId === 'ope_faute'));
  });

  it('sans offre active : contrôle de taux (budget trop grand pour le prix au taux du CRM), toujours non bloquant', async () => {
    await adminSet('offres/off_14', { nom: 'Pack 5 jours', prixDzd: 5000, budgetUsdCents: 1400, dureeJours: 5, actif: false, source: 'app', ...S.meta });
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/nouveau-sponsoring', titre: 'Nouveau sponsoring' });
    const f = page.locator('#form-sponsoring');
    await f.locator('input[name="prix"]').fill('5000');
    await f.locator('input[name="budget"]').fill('70');
    await f.locator('input[name="duree"]').fill('5');
    await page.locator('#af-taux_incoherent').waitFor();
    assert.equal(await page.locator('#af-corriger-taux_incoherent').count(), 0, 'pas d\'offre à proposer');
    await page.locator('#af-voulu-taux_incoherent').click();
    assert.equal(await page.locator('#anti-fautes .af-carte').count(), 0);
    await f.locator('input[name="budget"]').fill('14');
    assert.equal(await page.locator('#anti-fautes .af-carte').count(), 0, '14 $ × taux ≈ 3 570 DA pour 5 000 DA : cohérent');
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });
});
