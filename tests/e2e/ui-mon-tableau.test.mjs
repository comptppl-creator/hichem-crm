// =============================================================================
// tests/e2e/ui-mon-tableau.test.mjs — Lot 27 « Mon tableau du jour » (navigateur 390 px + émulateurs) :
//   employé (Douaa) : ses sponsors seulement, lignes cliquables vers la fiche, 5 par page + pages numérotées, relance WhatsApp,
//   rappels qui la visent ; admin : toute l'équipe ; aucun chiffre de plus en tête (≤ 5) ; arabe RTL ; rien d'écrit.
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/ui-mon-tableau.test.mjs"
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  SAUTER, playwright, adminSet, adminList, viderEmulateurs, semerBase, serveurStatique, ouvrirEcran, controlesMiseEnPage,
} from './lot-ui-c-outils.mjs';

let S;
let urlBase;
const ajouter = (jour, n) => new Date(Date.parse(`${jour}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

async function semer() {
  S = await semerBase();
  const { uids, now, today, meta } = S;
  const client = (id, nom, extra = {}) => adminSet(`clients/${id}`, {
    nom, nomRecherche: nom.toLowerCase(), telephone: '', telKey: '', instagram: '', notes: '', studio: false, archive: false,
    soldeOuvertureDzd: 0, soldeDzd: 0, detteDepuis: null, creditMaxDzd: null, promesse: null, derniereRelance: null, source: 'app', ...meta, ...extra,
  });
  await client('cli_fin', 'Client Fin');
  await client('cli_lien', 'Client Lien');
  await client('cli_autre', 'Client Autre');
  await client('cli_dette', 'Client Dette', { soldeDzd: 25000, detteDepuis: ajouter(today, -20), telephone: '0555123456', telKey: '555123456' });
  const op = (id, clientId, extra) => adminSet(`operations/${id}`, {
    clientId, clientNom: 'X', offreId: null, libelle: 'Pack', plateforme: 'autre', comptePubId: null,
    prixDzd: 10000, budgetUsdCents: 2000, tauxAchat: 255, dureeJours: 7, date: today, commandeLe: now, statut: 'lance',
    executePar: 'douaa', enregistrePar: uids.admin, dateExecution: now, jourExecution: ajouter(today, -6), verifiePar: null,
    verifieParUid: null, verifieLe: null, erreur: null, nbErreurs: 0, termineLe: null, stockUsd: true, note: '', source: 'app',
    createdAt: now, createdBy: uids.admin, updatedAt: now, updatedBy: uids.admin, ...extra,
  });
  // dernier jour = jourExecution + 6 : −6 → aujourd'hui ; −4 → dans 2 jours ; −3 → dans 3 jours (hors fenêtre)
  await op('ope_fin0', 'cli_fin', { clientNom: 'Client Fin', libelle: 'Fin zéro' });
  await op('ope_fin2', 'cli_fin', { clientNom: 'Client Fin', libelle: 'Fin deux', jourExecution: ajouter(today, -4) });
  await op('ope_fin3', 'cli_fin', { clientNom: 'Client Fin', libelle: 'Fin trois', jourExecution: ajouter(today, -3) });
  await op('ope_ali', 'cli_autre', { clientNom: 'Client Autre', libelle: 'Sponsor Ali', executePar: 'ali' });
  for (let i = 0; i < 9; i++) await op(`ope_lien${i}`, 'cli_lien', { clientNom: 'Client Lien', libelle: `Campagne ${i}`, plateforme: i % 2 ? 'tiktok' : 'meta', jourExecution: ajouter(today, -1) });
  await op('ope_ok', 'cli_lien', { clientNom: 'Client Lien', libelle: 'Déjà lié', plateforme: 'meta', statutLien: 'confirme', jourExecution: ajouter(today, -1) });
  const alerte = (id, extra) => adminSet(`alertes/${id}`, { titre: id, texte: '', source: 'equipe', niveau: 'attention', categorie: 'rappel', lien: null, cle: null,
    statut: 'nouvelle', visibilite: 'equipe', date: today, auteurNom: 'Hichem', ...meta, ...extra });
  await alerte('alr_douaa', { titre: 'Rappel pour Douaa', lien: { type: 'employe', id: 'douaa', nom: '' } });
  await alerte('alr_ali', { titre: 'Rappel pour Ali', lien: { type: 'employe', id: 'ali', nom: '' } });
  await alerte('alr_close', { titre: 'Rappel résolu', statut: 'resolue', lien: { type: 'employe', id: 'douaa', nom: '' } });
}

const lignesDe = (page, g) => page.locator(`#tableau-${g} ul.liste > li`);

describe('Mon tableau du jour (navigateur + émulateurs)', { skip: SAUTER, timeout: 600_000 }, () => {
  let navigateur, serveur;
  before(async () => {
    await viderEmulateurs();
    await semer();
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  it('employé : ses sponsors seulement, lignes cliquables, 5 par page + pages numérotées, relance, rappels, ≤ 5 chiffres, arabe', async () => {
    const avant = (await adminList('operations')).length + (await adminList('alertes')).length + (await adminList('clients')).length;
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/', titre: 'Aujourd’hui', ongletAccueil: 'journee' });
    await page.locator('#mon-tableau').waitFor();
    assert.match(await page.locator('#mon-tableau h2').textContent(), /Mon tableau du jour/);
    assert.ok(await page.locator('.chiffre').count() <= 5, 'plus de 5 chiffres en tête');

    // Sponsors qui se terminent : aujourd'hui + dans 2 jours ; pas « dans 3 jours », pas ceux d'Ali
    assert.equal(await lignesDe(page, 'fins').count(), 2);
    const fins = await page.locator('#tableau-fins').textContent();
    assert.ok(fins.includes('Fin zéro') && fins.includes('Fin deux') && !fins.includes('Fin trois') && !fins.includes('Sponsor Ali'));
    assert.ok((await page.locator('#tableau-fins h3').textContent()).includes('(2)'));

    // Liens à confirmer : 9 → 5 puis page 2 (4) ; « Déjà lié » absent ; sponsor d'Ali absent
    assert.equal(await lignesDe(page, 'liens').count(), 5);
    await page.locator('#tableau-liens-page-2').click();
    assert.equal(await lignesDe(page, 'liens').count(), 4);
    assert.equal(await page.locator('#tableau-liens-suiv').isDisabled(), true);
    assert.ok(!(await page.locator('#tableau-liens').textContent()).includes('Déjà lié'));

    // Rappels : celui qui la vise seulement (ni Ali, ni résolu)
    const rappels = await page.locator('#tableau-rappels').textContent();
    assert.ok(rappels.includes('Rappel pour Douaa') && !rappels.includes('Rappel pour Ali') && !rappels.includes('résolu'));

    // Clients à relancer : bouton relance → message WhatsApp existant (rien n'est ouvert ni écrit sans clic final)
    assert.equal(await lignesDe(page, 'relances').count(), 1);
    await page.locator('#tableau-relances').getByRole('button', { name: 'Relancer' }).click();
    await page.locator('#message-whatsapp').waitFor();
    assert.ok((await page.locator('#message-whatsapp').inputValue()).includes('Client Dette'));
    await page.locator('dialog.modale').getByRole('button', { name: /Annuler|Fermer/ }).first().click();
    await page.locator('#message-whatsapp').waitFor({ state: 'detached' });

    await controlesMiseEnPage(page);

    // Ligne cliquable → fiche du client
    await page.locator('#tableau-fins a.ligne-principal').first().click();
    await page.waitForURL(/#\/clients\/cli_fin/);
    await page.goBack();
    await page.locator('#mon-tableau').waitFor();

    // Arabe (RTL) : mêmes groupes, pas de défilement horizontal, pas de clé visible
    await page.locator('#btn-langue').click();
    await page.waitForFunction(() => document.documentElement.dir === 'rtl');
    await page.locator('#tableau-fins').waitFor();
    assert.ok((await page.locator('#tableau-fins h3').textContent()).includes('سبونسورات تنتهي'));
    assert.equal(await lignesDe(page, 'fins').count(), 2);
    await controlesMiseEnPage(page);
    await page.locator('#btn-langue').click();
    await page.waitForFunction(() => document.documentElement.dir !== 'rtl');
    await page.waitForTimeout(1500);

    assert.equal((await adminList('operations')).length + (await adminList('alertes')).length + (await adminList('clients')).length, avant, 'aucune écriture');
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('admin : tout le monde (sponsors d\'Ali, rappel d\'Ali), titre « toute l\'équipe »', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/', titre: 'Aujourd’hui', ongletAccueil: 'journee' });
    await page.locator('#mon-tableau').waitFor();
    assert.match(await page.locator('#mon-tableau h2').textContent(), /toute l’équipe/);
    assert.equal(await lignesDe(page, 'fins').count(), 3); // + Sponsor Ali (fin aujourd'hui)
    assert.ok((await page.locator('#tableau-rappels').textContent()).includes('Rappel pour Ali'));
    assert.ok(await page.locator('.chiffre').count() <= 5);
    await controlesMiseEnPage(page);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });
});
