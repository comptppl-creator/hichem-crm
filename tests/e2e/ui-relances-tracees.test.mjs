// =============================================================================
// tests/e2e/ui-relances-tracees.test.mjs — « Relances tracées + retour après 48 h » (D43) : navigateur 390 px + émulateurs.
//   Retour dans Mon tableau du jour (badge, promesse), marquer l'issue après coup, section « Relances » de la fiche client,
//   trace écrite à l'ouverture de WhatsApp (paiement et résultats), échec de la trace sans blocage, admin + arabe.
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/ui-relances-tracees.test.mjs"
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  SAUTER, FS, PROJET, playwright, adminSet, adminList, viderEmulateurs, semerBase, serveurStatique, ouvrirEcran, controlesMiseEnPage, jourAlger,
} from './lot-ui-c-outils.mjs';
import { ajouterJours } from '../../src/core/dates.js';

let S;
let urlBase;
const H = 3_600_000;

async function semer() {
  S = await semerBase();
  const { now, today, meta, uids } = S;
  const client = (id, nom, solde, tel = '0555123456') => adminSet(`clients/${id}`, {
    nom, nomRecherche: nom.toLowerCase(), telephone: tel, telKey: tel.replace(/^0/, ''), instagram: '', notes: '', studio: false, archive: false,
    soldeOuvertureDzd: solde, soldeDzd: solde, detteDepuis: solde > 0 ? ajouterJours(today, -20) : null, creditMaxDzd: null, promesse: null,
    derniereRelance: null, source: 'app', ...meta,
  });
  await client('cli_a', 'Client Retour', 30000);
  await client('cli_b', 'Client Promis', 20000);
  await client('cli_c', 'Client Payé', 0);
  await client('cli_d', 'Client Récent', 9000, '0555111222');
  await client('cli_e', 'Client Autre', 7000);
  await client('cli_v', 'Client Résultats', 0, '0555987654');
  const relance = (id, over) => adminSet(`relances/${id}`, {
    uid: uids.douaa, nom: 'Douaa', clientId: 'cli_a', clientNom: 'Client Retour', type: 'paiement', montantDzd: 30000, jour: jourAlger(now - 50 * H),
    issue: '', promesse: '', note: '', creeLe: now - 50 * H, issueLe: null, ...over,
  });
  await relance('rel_a', {});
  await relance('rel_b', { clientId: 'cli_b', clientNom: 'Client Promis', montantDzd: 20000, issue: 'promis', promesse: today, creeLe: now - 20 * H, jour: jourAlger(now - 20 * H), issueLe: now - 19 * H });
  await relance('rel_c', { clientId: 'cli_c', clientNom: 'Client Payé', montantDzd: 5000, creeLe: now - 60 * H, jour: jourAlger(now - 60 * H) });
  await relance('rel_d', { clientId: 'cli_d', clientNom: 'Client Récent', montantDzd: 9000, creeLe: now - 10 * H, jour: jourAlger(now - 10 * H) });
  await relance('rel_e', { uid: 'uid_autre', nom: 'Ryma', clientId: 'cli_e', clientNom: 'Client Autre', montantDzd: 7000, creeLe: now - 60 * H, jour: jourAlger(now - 60 * H) });
  await adminSet('operations/ope_res', {
    clientId: 'cli_v', clientNom: 'Client Résultats', offreId: null, libelle: 'Pack résultats', plateforme: 'meta', comptePubId: null,
    prixDzd: 10000, budgetUsdCents: 1400, tauxAchat: 255, dureeJours: 7, date: ajouterJours(today, -2), commandeLe: now, statut: 'lance',
    executePar: 'douaa', enregistrePar: uids.admin, dateExecution: now, jourExecution: ajouterJours(today, -2), verifiePar: null,
    verifieParUid: null, verifieLe: null, erreur: null, nbErreurs: 0, termineLe: null, stockUsd: true, note: '', source: 'app',
    createdAt: now, createdBy: uids.admin, updatedAt: now, updatedBy: uids.admin,
  });
}

/** Document brut (REST) : permet de vérifier que `creeLe` / `issueLe` sont de VRAIS horodatages serveur (timestampValue). */
async function champsBruts(id) {
  const r = await fetch(`http://${FS}/v1/projects/${PROJET}/databases/(default)/documents/relances/${id}`, { headers: { authorization: 'Bearer owner' } });
  return (await r.json()).fields;
}
const lignes = (page, g) => page.locator(`#tableau-${g} ul.liste > li`);
async function attendreRelance(filtre) {
  for (let i = 0; i < 40; i += 1) {
    const x = (await adminList('relances')).find(filtre);
    if (x) return x;
    await new Promise((r) => setTimeout(r, 250));
  }
  return null;
}

describe('Relances tracées (navigateur + émulateurs)', { skip: SAUTER, timeout: 600_000 }, () => {
  let navigateur, serveur;
  before(async () => {
    await viderEmulateurs();
    await semer();
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  it('employé : retour à 48 h avec badge, promesse du jour, résolue/trop récente/autre employé absentes, marquer l\'issue une fois', async () => {
    const { today, uids } = S;
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/', titre: 'Aujourd’hui', ongletAccueil: 'journee' });
    await page.locator('#tableau-retours').waitFor();
    assert.ok((await page.locator('#tableau-retours h3').textContent()).includes('(2)'));
    assert.equal(await lignes(page, 'retours').count(), 2);
    const txt = await page.locator('#tableau-retours').textContent();
    assert.match(txt, /Client Retour/);
    assert.match(txt, /Relancé il y a [23] jours, pas de réponse/);
    assert.match(txt, /Client Promis/);
    assert.match(txt, /avait promis de payer le \d{2}\/\d{2}\/\d{4}/);
    assert.ok(!/Client Payé|Client Récent|Client Autre/.test(txt), 'résolue, trop récente et autre employé absentes');
    // Un client qui revient n'est plus listé deux fois dans « Clients à relancer »
    const relances = (await page.locator('#tableau-relances').textContent());
    assert.ok(!/Client Retour|Client Promis/.test(relances), relances);
    assert.ok(!/\$|USD/.test(await page.locator('#mon-tableau').textContent()), 'aucun dollar');
    await controlesMiseEnPage(page);

    // Marquer l'issue : a promis de payer demain + note
    const bouton = page.locator('#tableau-issue-rel_a');
    assert.ok((await bouton.boundingBox()).height >= 48, 'bouton ≥ 48 px');
    await bouton.click();
    await page.locator('#relance-issue').waitFor();
    assert.equal(await page.locator('#relance-promesse').isVisible(), false, 'date cachée tant que « a promis » n\'est pas choisi');
    await page.locator('#relance-issue').selectOption('promis');
    await page.locator('#relance-promesse').waitFor();
    await controlesMiseEnPage(page);
    const demain = ajouterJours(today, 1);
    await page.locator('#relance-promesse').fill(demain);
    await page.locator('#relance-note').fill('Paiera en liquide');
    await page.getByRole('button', { name: 'Enregistrer' }).click();
    await page.locator('.toast', { hasText: 'Issue enregistrée' }).waitFor();
    const doc = (await adminList('relances')).find((r) => r.id === 'rel_a');
    assert.equal(doc.issue, 'promis');
    assert.equal(doc.promesse, demain);
    assert.equal(doc.note, 'Paiera en liquide');
    assert.ok((await champsBruts('rel_a')).issueLe.timestampValue, 'issueLe = horodatage serveur');
    assert.equal(doc.montantDzd, 30000, 'rien d\'autre ne change');
    assert.equal(doc.uid, uids.douaa);
    // Il a promis demain : il quitte « Mon tableau » aujourd'hui
    await page.locator('#tableau-retours h3', { hasText: '(1)' }).waitFor();
    assert.ok(!(await page.locator('#tableau-retours').textContent()).includes('Client Retour'));

    // Fiche du client : onglet « Relances », issue visible, plus de bouton (une seule fois)
    await page.evaluate(() => { location.hash = '#/clients/cli_a'; });
    await page.locator('#onglet-relances').click();
    await page.locator('#relances-liste').waitFor();
    const fiche = await page.locator('#relances-liste').textContent();
    assert.match(fiche, /Relance de paiement/);
    assert.match(fiche, /A promis de payer le \d{2}\/\d{2}\/\d{4}/);
    assert.match(fiche, /Paiera en liquide/);
    assert.equal(await page.locator('#relance-rel_a').getByRole('button', { name: 'Marquer l’issue' }).count(), 0);
    await controlesMiseEnPage(page);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('relance de paiement : la trace s\'écrit à l\'ouverture de WhatsApp (montant restant, auteur, issue vide) et apparaît dans la fiche', async () => {
    const { today, uids } = S;
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/clients/cli_d', titre: 'Fiche client' });
    await contexte.route('https://wa.me/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: 'ok' }));
    await page.locator('#btn-relancer').click();
    await page.locator('#message-whatsapp').waitFor();
    const [popup] = await Promise.all([contexte.waitForEvent('page'), page.locator('#btn-relance-whatsapp').click()]);
    await popup.waitForLoadState('domcontentloaded');
    assert.match(popup.url(), /^https:\/\/wa\.me\/213555111222\?text=/);
    await popup.close();
    const trace = await attendreRelance((r) => r.clientId === 'cli_d' && r.id !== 'rel_d');
    assert.ok(trace, 'trace écrite');
    assert.equal(trace.type, 'paiement');
    assert.equal(trace.montantDzd, 9000);
    assert.equal(trace.uid, uids.douaa);
    assert.equal(trace.nom, 'Douaa');
    assert.equal(trace.jour, today);
    assert.equal(trace.issue, '');
    assert.equal(trace.promesse, '');
    assert.equal(trace.note, '');
    assert.equal(trace.issueLe, null);
    assert.ok((await champsBruts(trace.id)).creeLe.timestampValue, 'creeLe = horodatage serveur');
    await page.locator('#onglet-relances').click();
    await page.locator('#relances-liste').waitFor();
    assert.equal(await page.locator('#relances-liste ul.liste > li').count(), 2);
    const premiere = await page.locator('#relances-liste ul.liste > li').first().textContent();
    assert.match(premiere, /Relance de paiement · .*9\s?000\s?DA.* restant/);
    assert.match(premiere, /Issue pas encore notée/);
    assert.ok(await page.locator('#relances-liste').getByRole('button', { name: 'Marquer l’issue' }).first().isVisible());
    await controlesMiseEnPage(page);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('« Envoyer les résultats » trace aussi (type résultats, montant 0) ; hors ligne WhatsApp s\'ouvre quand même', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/clients/cli_v', titre: 'Fiche client' });
    await contexte.route('https://wa.me/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: 'ok' }));
    await page.locator('#onglet-sponsors').click();
    await page.locator('#fsp-ope_res .carte-res-lien').click();
    await page.locator('#btn-envoyer-resultats').click();
    await page.locator('#message-resultats').waitFor();
    const [popup] = await Promise.all([contexte.waitForEvent('page'), page.getByRole('button', { name: 'Ouvrir WhatsApp' }).click()]);
    await popup.close();
    const trace = await attendreRelance((r) => r.clientId === 'cli_v');
    assert.ok(trace, 'trace écrite');
    assert.equal(trace.type, 'resultats');
    assert.equal(trace.montantDzd, 0);
    await page.locator('#message-resultats').waitFor({ state: 'detached' });
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('échec de la trace : WhatsApp s\'ouvre quand même, avertissement discret, rien de bloqué', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/clients/cli_v', titre: 'Fiche client' });
    await contexte.route('https://wa.me/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: 'ok' }));
    // Le module de données est remplacé par un module dont l'écriture échoue (réseau coupé / règles refusées)
    await contexte.route('**/src/data/relances.js', (r) => r.fulfill({ status: 200, contentType: 'text/javascript',
      body: 'export const MAX_RELANCES_CLIENT = 100; export async function tracerRelance() { throw new Error("refusé"); }'
        + ' export async function chargerRelancesClient() { return []; } export async function chargerRelancesRecentes() { return []; } export async function marquerIssue() {}' }));
    await page.locator('#onglet-sponsors').click();
    await page.locator('#fsp-ope_res .carte-res-lien').click();
    await page.locator('#btn-envoyer-resultats').click();
    await page.locator('#message-resultats').waitFor();
    const [popup] = await Promise.all([contexte.waitForEvent('page'), page.getByRole('button', { name: 'Ouvrir WhatsApp' }).click()]);
    assert.match(popup.url(), /wa\.me/);
    await popup.close();
    await page.locator('.toast', { hasText: 'n’a pas pu être tracée' }).waitFor();
    await page.locator('#message-resultats').waitFor({ state: 'detached' });
    assert.equal((await adminList('relances')).filter((r) => r.clientId === 'cli_v').length, 1, 'aucune trace de plus');
    assert.deepEqual(erreurs.filter((e) => !/refusé/.test(e)), []);
    await contexte.close();
  });

  it('admin : retours de toute l\'équipe, bouton d\'issue sur la relance d\'une collègue, arabe RTL', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/', titre: 'Aujourd’hui', ongletAccueil: 'journee' });
    await page.locator('#tableau-retours').waitFor();
    const txt = await page.locator('#tableau-retours').textContent();
    assert.match(txt, /Client Autre/);
    assert.match(txt, /Client Promis/);
    assert.ok(!/Client Retour/.test(txt), 'promesse de demain : pas encore');
    assert.equal(await page.locator('#tableau-issue-rel_e').count(), 1, 'l\'admin peut marquer l\'issue');
    await controlesMiseEnPage(page);
    await page.locator('#btn-langue').click();
    await page.waitForFunction(() => document.documentElement.dir === 'rtl');
    await page.locator('#tableau-retours').waitFor();
    assert.ok((await page.locator('#tableau-retours h3').textContent()).includes('زبائن للمتابعة بعد التذكير'));
    assert.ok((await page.locator('#tableau-retours').textContent()).includes('تم التذكير قبل'));
    await controlesMiseEnPage(page);
    await page.locator('#btn-langue').click();
    await page.waitForFunction(() => document.documentElement.dir !== 'rtl');
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });
});
