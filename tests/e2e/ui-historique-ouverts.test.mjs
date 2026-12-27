// =============================================================================
// tests/e2e/ui-historique-ouverts.test.mjs — Historique des sponsors : les sponsors OUVERTS y figurent aussi (lecture seule,
// marqués « Ouvert », lien vers la fiche du sponsor), sans entrer dans les totaux ; un sponsor clôturé n'apparaît qu'une fois
// (son opération récapitulative). Données FICTIVES, Playwright + émulateurs.
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/ui-historique-ouverts.test.mjs"
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { SAUTER, playwright, adminSet, viderEmulateurs, semerBase, serveurStatique, ouvrirEcran, controlesMiseEnPage } from './lot-ui-c-outils.mjs';
import { ajouterJours } from '../../src/core/dates.js';

describe('Historique des sponsors : sponsors ouverts (navigateur + émulateurs)', { skip: SAUTER, timeout: 300_000 }, () => {
  let navigateur, serveur, url;
  before(async () => {
    await viderEmulateurs();
    const S = await semerBase();
    const { now, today, meta, uids } = S;
    await adminSet('clients/cli_a', {
      nom: 'Client Alpha', nomRecherche: 'client alpha', telephone: '0555 12 34 56', telKey: '555123456', instagram: '', notes: '', studio: false,
      archive: false, soldeOuvertureDzd: 0, soldeDzd: 0, detteDepuis: null, creditMaxDzd: null, promesse: null, derniereRelance: null, source: 'app', ...meta,
    });
    const op = (id, o = {}) => adminSet(`operations/${id}`, {
      clientId: 'cli_a', clientNom: 'Client Alpha', offreId: null, libelle: 'Pack', plateforme: 'meta', comptePubId: null,
      prixDzd: 10000, budgetUsdCents: 10000, tauxAchat: 255, dureeJours: 7, date: today, commandeLe: now - 3_600_000, statut: 'lance',
      executePar: 'douaa', enregistrePar: uids.admin, dateExecution: now - 3_600_000, jourExecution: today, verifiePar: null,
      verifieParUid: null, verifieLe: null, erreur: null, nbErreurs: 0, termineLe: null, stockUsd: true, note: '', source: 'app',
      createdAt: now - 3_600_000, createdBy: uids.admin, updatedAt: now, updatedBy: uids.admin, ...o,
    });
    const so = (id, o = {}) => adminSet(`sponsorsOuverts/${id}`, {
      clientId: 'cli_a', clientNom: 'Client Alpha', plateforme: 'meta', comptePubId: null, executePar: 'ryma', enregistrePar: uids.admin,
      debut: ajouterJours(today, -40), fin: null, statut: 'actif',
      paliers: [{ du: ajouterJours(today, -40), budgetUsdCents: 500, tauxVente: 250, parUid: uids.admin, le: now }],
      tauxAchat: 240, note: '', arreteLe: null, arreteJour: null, arreteParUid: null, recapOperationId: null, recap: null, clotureLe: null, clotureParUid: null,
      source: 'app', createdAt: now - 7_200_000, createdBy: uids.admin, updatedAt: now, updatedBy: uids.admin, ...o,
    });
    await op('ope_1');
    await op('ope_so_clos', { libelle: 'Sponsor ouvert', createdAt: now - 4_000_000 });       // récap d'un sponsor clôturé
    await so('so_actif');                                                                      // lancé il y a 40 jours, toujours en cours
    await so('so_clos', { statut: 'cloture', recapOperationId: 'ope_so_clos' });
    await so('so_annule', { statut: 'annule' });
    serveur = await serveurStatique();
    url = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  it('listé une fois, « Ouvert », lecture seule avec lien ; totaux inchangés ; filtres appliqués', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, url, { email: 'admin@test.dz', hash: '#/clients?vue=historique', titre: 'Historique des sponsors' });
    await page.locator('#histo-so_actif').waitFor();
    const lignes = () => page.locator('#histo-liste .liste-item');
    const compter = async (n) => page.waitForFunction((v) => document.querySelectorAll('#histo-liste .liste-item').length === v, n);
    await compter(3);                                                                          // 2 sponsorings + 1 ouvert vivant
    const ouvert = page.locator('#histo-so_actif');
    assert.match(await ouvert.textContent(), /Ouvert/);
    assert.match(await ouvert.textContent(), /Client Alpha/);
    assert.equal(await ouvert.locator('button, input, select').count(), 0, 'lecture seule');
    assert.equal(await page.locator('#histo-so_clos, #histo-so_annule').count(), 0, 'clôturé = son récapitulatif seulement ; annulé absent');
    // totaux : les seuls sponsorings ; les ouverts sont annoncés à part
    assert.match(await page.locator('#histo-nombre .chiffre-valeur').textContent(), /^\s*2\s*$/);
    assert.match(await page.locator('#histo-ca').textContent(), /20\s?000/);
    assert.match(await page.locator('#histo-ouverts-note').textContent(), /1 sponsor ouvert/);
    await controlesMiseEnPage(page);
    // recherche (autre chemin de lecture) : toujours une seule fois
    await page.locator('#histo-recherche').fill('alpha');
    await page.locator('#histo-nombre').getByText('2', { exact: true }).waitFor();
    await compter(3);
    // filtres : plateforme et exécutant s'appliquent aussi aux ouverts
    await page.locator('#histo-recherche').fill('');
    await page.getByText('Plus de filtres').click();
    await page.locator('#histo-plateforme').selectOption('tiktok');
    await compter(0);
    await page.locator('#histo-plateforme').selectOption('');
    await page.locator('#histo-executant').selectOption('ryma');
    await compter(1);
    assert.equal(await lignes().locator('#histo-so_actif').count(), 1);
    await page.locator('#histo-so_actif a').or(page.locator('a#histo-so_actif')).first().click();
    await page.waitForURL(/#\/sponsor-ouvert\/so_actif/);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });
});
