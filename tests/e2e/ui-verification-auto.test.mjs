// =============================================================================
// tests/e2e/ui-verification-auto.test.mjs — « Création automatique de l'entrée de contrôle » (D58).
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test --test-concurrency=1 tests/e2e/ui-verification-auto.test.mjs"
// Lancer un sponsor (Aujourd'hui › Lancer, ou démarrer un sponsor ouvert) crée SANS CLIC la demande ver_{sponsorId} ; NON BLOQUANT :
// une écriture refusée laisse le sponsor enregistré. Données inventées.
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  SAUTER, playwright, adminSet, adminGet, adminList, viderEmulateurs, semerBase, serveurStatique, ouvrirEcran,
} from './lot-ui-c-outils.mjs';
import { ajouterJours } from '../../src/core/dates.js';

let S;
let urlBase;
const dlg = (page) => page.locator('dialog.modale').last();

async function semer() {
  S = await semerBase();
  const { meta, uids, now, today } = S;
  const client = (id, nom, o = {}) => adminSet(`clients/${id}`, {
    nom, nomRecherche: nom.toLowerCase(), telephone: '0555 12 34 56', telKey: '555123456', instagram: '', notes: '', studio: false, archive: false,
    soldeOuvertureDzd: 0, soldeDzd: 0, detteDepuis: null, creditMaxDzd: null, promesse: null, derniereRelance: null, source: 'app', ...meta, ...o,
  });
  await client('cli_a', 'Client Alpha', { ciblageAttendu: { ageMin: 20, ageMax: 40, genre: 'femmes', placements: ['facebook'], note: '' } });
  await client('cli_c', 'Client Gamma');
  await client('cli_d', 'Client Delta');
  await client('cli_e', 'Client Epsilon');
  const op = (id, clientId, clientNom, o = {}) => adminSet(`operations/${id}`, {
    clientId, clientNom, offreId: null, libelle: 'Pack', plateforme: 'meta', comptePubId: null, prixDzd: 10000, budgetUsdCents: 10000, tauxAchat: 255,
    dureeJours: 7, date: today, commandeLe: now - 7_200_000, statut: 'en_attente', executePar: 'douaa', enregistrePar: uids.admin, dateExecution: null,
    jourExecution: null, verifiePar: null, verifieParUid: null, verifieLe: null, erreur: null, nbErreurs: 0, termineLe: null, stockUsd: true, note: '',
    source: 'app', createdAt: now - 7_200_000, createdBy: uids.admin, updatedAt: now, updatedBy: uids.admin, ...o,
  });
  await op('ope_auto', 'cli_a', 'Client Alpha', { libelle: 'Pack auto' });
  await op('ope_ko', 'cli_c', 'Client Gamma', { libelle: 'Pack panne', createdAt: now - 7_000_000 });
  await op('ope_dbl', 'cli_d', 'Client Delta', { libelle: 'Pack doublon', createdAt: now - 6_900_000, plateforme: 'tiktok' });
  await op('ope_pf', 'cli_e', 'Client Epsilon', { libelle: 'Pack autre plateforme', createdAt: now - 6_800_000, plateforme: 'google' });
  const demande = (sid, type, clientId, uid, o = {}) => adminSet(`demandesVerification/ver_${sid}`, {
    sponsorId: sid, type, clientId, clientNom: 'X', plateforme: 'meta', dateDebut: today, dateFin: null,
    ciblageAttendu: { ageMin: null, ageMax: null, genre: 'tous', placements: [] }, etat: 'en_attente', demandePar: uid, demandeLe: now - 1000, source: 'crm', ...o,
  });
  // Panne simulée : la demande ver_ope_ko appartient à un COLLÈGUE (invisible pour Douaa) → l'écriture de Douaa est refusée par les règles.
  await demande('ope_ko', 'operation', 'cli_c', 'uid_collegue');
  // Anti-doublon : une demande ACTIVE de Douaa existe déjà.
  await demande('ope_dbl', 'operation', 'cli_d', uids.douaa, { plateforme: 'tiktok' });
}

describe('Création automatique de l\'entrée de contrôle (navigateur + émulateurs)', { skip: SAUTER, timeout: 900_000 }, () => {
  let navigateur, serveur;
  before(async () => {
    await viderEmulateurs();
    await semer();
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  async function lancer(page, client) {
    await page.locator('#a-faire .ligne', { hasText: `À lancer : ${client}` }).getByRole('button', { name: 'Lancer' }).click();
    await dlg(page).getByRole('button', { name: 'Lancer' }).click();
  }

  it('Lancer un sponsoring (employé) → demande ver_… créée SANS clic : en_attente, crm, contrôleur assistant, exécutant = auteur, ciblage de la fiche', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/aujourdhui', titre: 'Aujourd’hui' });
    await lancer(page, 'Client Alpha');
    await page.getByText('Sponsoring lancé.').waitFor();
    await page.waitForFunction(() => !document.querySelector('dialog.modale[open]'));
    const o = await adminGet('operations/ope_auto');
    assert.equal(o.statut, 'lance');
    const d = await (async () => { for (let i = 0; i < 40; i += 1) { const x = await adminGet('demandesVerification/ver_ope_auto'); if (x) return x; await page.waitForTimeout(250); } return null; })();
    assert.ok(d, 'demande créée automatiquement');
    assert.deepEqual([d.etat, d.source, d.type, d.plateforme, d.demandePar, d.controleur, d.executant], ['en_attente', 'crm', 'operation', 'meta', S.uids.douaa, 'assistant', S.uids.douaa]);
    assert.equal(d.budgetCrmUsdCents, 10000);
    assert.equal(d.dateDebut, o.jourExecution);
    assert.equal(d.dateFin, ajouterJours(o.jourExecution, 6));
    assert.deepEqual(d.ciblageAttendu, { ageMin: 20, ageMax: 40, genre: 'femmes', placements: ['facebook'] });
    assert.equal('verdict' in d, false);
    assert.deepEqual(erreurs, []);
    await contexte.close();
    // Le bouton manuel reste là, désactivé tant que la demande est active
    const f = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/clients/cli_a', titre: 'Fiche client' });
    await f.page.locator('#onglet-sponsors').click();
    await f.page.locator('#fsp-ope_auto .carte-res-lien').click();
    assert.equal(await dlg(f.page).locator('#btn-verification').isDisabled(), true);
    assert.match(await dlg(f.page).locator('#ver-etat').textContent(), /En attente de l’assistante/);
    await f.contexte.close();
  });

  it('écriture refusée (simulée) : le sponsoring reste LANCÉ, aucune alerte bruyante, trace discrète en console', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/aujourdhui', titre: 'Aujourd’hui' });
    const avertissements = [];
    page.on('console', (m) => { if (m.type() === 'warning') avertissements.push(m.text()); });
    await lancer(page, 'Client Gamma');
    await page.getByText('Sponsoring lancé.').waitFor();
    await page.waitForFunction(() => !document.querySelector('dialog.modale[open]'));
    assert.equal((await adminGet('operations/ope_ko')).statut, 'lance', 'le sponsor est enregistré malgré la panne');
    assert.equal((await adminGet('demandesVerification/ver_ope_ko')).demandePar, 'uid_collegue', 'la demande du collègue n\'est pas touchée');
    assert.equal(await page.locator('.toast.alerte, .toast.erreur, [role="alert"]').count(), 0, 'pas d\'alerte bruyante');
    await page.waitForTimeout(500);
    assert.ok(avertissements.some((x) => x.includes('[verification auto]')), `trace en console : ${JSON.stringify(avertissements)}`);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('anti-doublon : une demande ACTIVE existe déjà → rien de créé ; sponsoring d\'une autre plateforme → aucune demande', async () => {
    const avant = await adminGet('demandesVerification/ver_ope_dbl');
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/aujourdhui', titre: 'Aujourd’hui' });
    await lancer(page, 'Client Delta');
    await page.getByText('Sponsoring lancé.').waitFor();
    await page.waitForFunction(() => !document.querySelector('dialog.modale[open]'));
    await lancer(page, 'Client Epsilon');
    await page.getByText('Sponsoring lancé.').waitFor();
    await page.waitForFunction(() => !document.querySelector('dialog.modale[open]'));
    await page.waitForTimeout(800);
    assert.equal((await adminGet('operations/ope_dbl')).statut, 'lance');
    assert.equal((await adminGet('operations/ope_pf')).statut, 'lance');
    assert.deepEqual(await adminGet('demandesVerification/ver_ope_dbl'), avant, 'demande active inchangée');
    assert.equal(await adminGet('demandesVerification/ver_ope_dbl_2'), null);
    assert.equal(await adminGet('demandesVerification/ver_ope_pf'), null, 'hors Meta/TikTok : pas de demande');
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('sponsor ouvert activé (admin) → demande ver_{id} créée sans clic ; type sponsorOuvert, exécutant = admin', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/nouveau-sponsoring', titre: 'Nouveau sponsoring' });
    await page.locator('#btn-type-ouvert').click();
    const f = page.locator('#form-sponsor-ouvert');
    await f.waitFor();
    await f.locator('[data-champ="client"] [role="combobox"]').fill('alpha');
    await f.getByRole('option', { name: 'Client Alpha', exact: true }).click();
    await f.locator('input[name="debut"]').fill(S.today);
    await f.locator('input[name="budget"]').fill('10');
    await f.locator('input[name="taux"]').fill('357');
    await f.locator('label.choix', { hasText: 'Douaa' }).click();
    await f.getByRole('button', { name: 'Démarrer le sponsor ouvert' }).click();
    await page.getByRole('heading', { level: 1, name: 'Sponsor ouvert' }).waitFor();
    const so = (await adminList('sponsorsOuverts')).find((x) => x.clientId === 'cli_a');
    assert.ok(so);
    const d = await (async () => { for (let i = 0; i < 40; i += 1) { const x = await adminGet(`demandesVerification/ver_${so.id}`); if (x) return x; await page.waitForTimeout(250); } return null; })();
    assert.ok(d, 'demande créée automatiquement');
    assert.deepEqual([d.etat, d.type, d.source, d.demandePar, d.controleur, d.executant, d.dateFin], ['en_attente', 'sponsorOuvert', 'crm', S.uids.admin, 'assistant', S.uids.admin, null]);
    assert.equal(d.budgetCrmUsdCents, 1000);
    assert.deepEqual(d.ciblageAttendu, { ageMin: 20, ageMax: 40, genre: 'femmes', placements: ['facebook'] });
    assert.equal(await page.locator('#btn-verification').isDisabled(), true);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });
});
