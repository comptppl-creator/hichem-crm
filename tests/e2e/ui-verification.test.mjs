// =============================================================================
// tests/e2e/ui-verification.test.mjs — « Ciblage attendu » (D56) + « Demande de vérification » d'un sponsor lancé (D57).
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test --test-concurrency=1 tests/e2e/ui-verification.test.mjs"
// La réponse de l'assistante est SIMULÉE : écrite par l'API admin des tests (compte de rôle assistant). Noms inventés.
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  SAUTER, playwright, adminSet, adminGet, adminList, viderEmulateurs, semerBase, serveurStatique, ouvrirEcran, controlesMiseEnPage, creerCompte,
} from './lot-ui-c-outils.mjs';
import { ajouterJours } from '../../src/core/dates.js';

let S;
let urlBase;
let uidAssistante;
const dlg = (page) => page.locator('dialog.modale').last();
/** Les sponsors d'un client se lisent dans l'onglet « Sponsors » de la fiche. */
const ouvrirSponsors = async (page) => { await page.locator('#onglet-sponsors').click(); };
/** Ouvre le détail d'un sponsoring (onglet Sponsors rouvert si la fiche a été redessinée). */
async function ouvrirDetail(page, id) {
  await page.waitForFunction(() => !document.querySelector('dialog.modale[open]'));
  if (!(await page.locator(`#fsp-${id}`).isVisible().catch(() => false))) await page.locator('#onglet-sponsors').click();
  await page.locator(`#fsp-${id} .carte-res-lien`).click();
}
const fermee = (page) => page.waitForFunction(() => !document.querySelector('dialog.modale[open]'));
const CIB = { ageMin: 18, ageMax: 45, genre: 'femmes', placements: ['facebook', 'instagram'] };
const CRIT_OK = { budget: { ok: true, crm: 10000, plateforme: 10000, ecart: 0 }, dates: { ok: true }, ciblage: { ok: true, ecarts: [] } };
const CRIT_KO = {
  budget: { ok: false, crm: 10000, plateforme: 12000, ecart: 2000 }, dates: { ok: true },
  ciblage: { ok: false, attendu: CIB, reel: { ...CIB, genre: 'tous' }, ecarts: ['genre femmes attendu, tous réel'] },
};

async function semer() {
  S = await semerBase();
  const { meta, uids, now, today } = S;
  uidAssistante = await creerCompte('assistante@test.dz');
  await adminSet(`users/${uidAssistante}`, { nom: 'Assistante', email: 'assistante@test.dz', role: 'assistant', membre: null, actif: true, langue: 'fr', ...meta });
  const client = (id, nom, o = {}) => adminSet(`clients/${id}`, {
    nom, nomRecherche: nom.toLowerCase(), telephone: '0555 12 34 56', telKey: '555123456', instagram: '', notes: '', studio: false, archive: false,
    soldeOuvertureDzd: 0, soldeDzd: 0, detteDepuis: null, creditMaxDzd: null, promesse: null, derniereRelance: null, source: 'app', ...meta, ...o,
  });
  await client('cli_a', '3amo Lahcen');
  await client('cli_b', 'Client Beta');
  const op = (id, clientId, clientNom, o = {}) => adminSet(`operations/${id}`, {
    clientId, clientNom, offreId: null, libelle: 'Pack', plateforme: 'meta', comptePubId: null, prixDzd: 10000, budgetUsdCents: 10000, tauxAchat: 255,
    dureeJours: 7, date: today, commandeLe: now - 3_600_000, statut: 'lance', executePar: 'douaa', enregistrePar: uids.admin, dateExecution: now - 3_600_000,
    jourExecution: today, verifiePar: null, verifieParUid: null, verifieLe: null, erreur: null, nbErreurs: 0, termineLe: null, stockUsd: true, note: '',
    source: 'app', createdAt: now - 3_600_000, createdBy: uids.admin, updatedAt: now, updatedBy: uids.admin, ...o,
  });
  await op('ope_1', 'cli_a', '3amo Lahcen', { libelle: 'Pack un', createdAt: now });
  await op('ope_2', 'cli_a', '3amo Lahcen', { libelle: 'Pack deux', createdAt: now - 1000 });
  await op('ope_3', 'cli_b', 'Client Beta', { libelle: 'Pack trois' });
  await op('ope_att', 'cli_b', 'Client Beta', { libelle: 'Pack attente', statut: 'en_attente', dateExecution: null, jourExecution: null, createdAt: now - 5000 });
  await adminSet('sponsorsOuverts/so_vivant00000001', {
    clientId: 'cli_b', clientNom: 'Client Beta', plateforme: 'tiktok', comptePubId: null, executePar: 'douaa', enregistrePar: uids.admin,
    debut: today, fin: null, statut: 'actif', paliers: [{ du: today, budgetUsdCents: 500, tauxVente: 360, parUid: uids.admin, le: now }],
    tauxAchat: 255, note: '', arreteLe: null, arreteJour: null, arreteParUid: null, recapOperationId: null, recap: null, clotureLe: null, clotureParUid: null,
    ...meta,
  });
}

/** Réponse simulée de l'assistante : document complet réécrit par l'API admin des tests. */
async function repondre(chemin, over) {
  const d = await adminGet(chemin);
  const { id, ...doc } = d;
  await adminSet(chemin, { ...doc, ...over });
}

describe('Ciblage attendu + demande de vérification (navigateur + émulateurs)', { skip: SAUTER, timeout: 900_000 }, () => {
  let navigateur, serveur;
  before(async () => {
    await viderEmulateurs();
    await semer();
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  it('alerte « ciblage attendu manquant » : discrète, visible équipe et admin, pour les clients avec sponsor actif', async () => {
    for (const email of ['douaa@test.dz', 'admin@test.dz']) {
      const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email, hash: '#/alertes', titre: 'Alertes et suivi' });
      await page.locator('#filtre-source').selectOption('auto');          // l'admin voit aussi les alertes de contrôle : on isole les automatiques
      await page.getByText('Ciblage attendu manquant : 3amo Lahcen').first().waitFor();
      await page.getByText('Ciblage attendu manquant : Client Beta').first().waitFor();
      assert.deepEqual(erreurs, []);
      await contexte.close();
    }
  });

  it('fiche client : saisie du ciblage attendu (équipe), une ligne affichée, boutons ≥ 48 px ; l\'alerte disparaît', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/clients/cli_a', titre: 'Fiche client' });
    await page.locator('#fiche-pages summary').click();
    await page.locator('#btn-ciblage-client').click();
    await dlg(page).locator('#ciblage-ageMin').selectOption('18');
    await dlg(page).locator('#ciblage-ageMax').selectOption('45');
    await dlg(page).locator('#ciblage-genre').selectOption('femmes');
    await dlg(page).locator('label[for="ciblage-pl-facebook"]').click();
    await dlg(page).locator('label[for="ciblage-pl-instagram"]').click();
    await dlg(page).locator('#ciblage-note').fill('Alger et Blida');
    for (const sel of ['label[for="ciblage-pl-facebook"]', '#ciblage-ageMin']) assert.ok((await dlg(page).locator(sel).boundingBox()).height >= 47.5, sel);
    await dlg(page).getByRole('button', { name: 'Enregistrer' }).click();
    await page.locator('#fiche-ciblage-ligne').first().waitFor();
    assert.match(await page.locator('#fiche-coordonnees').textContent(), /18–45 ans · Femmes · Facebook, Instagram · Alger et Blida/);
    const c = await adminGet('clients/cli_a');
    assert.deepEqual(c.ciblageAttendu, { ageMin: 18, ageMax: 45, genre: 'femmes', placements: ['facebook', 'instagram'], note: 'Alger et Blida' });
    await controlesMiseEnPage(page);
    assert.deepEqual(erreurs, []);
    await contexte.close();
    const o = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/alertes', titre: 'Alertes et suivi' });
    await o.page.locator('#filtre-source').selectOption('auto');
    await o.page.getByText('Ciblage attendu manquant : Client Beta').first().waitFor();
    assert.equal(await o.page.getByText('Ciblage attendu manquant : 3amo Lahcen').count(), 0);
    await o.contexte.close();
  });

  it('fiche client : ciblage invalide refusé (âge max < âge min), rien d\'écrit', async () => {
    const { page, contexte } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/clients/cli_b', titre: 'Fiche client' });
    await page.locator('#fiche-pages summary').click();
    await page.locator('#btn-ciblage-client').click();
    await dlg(page).locator('#ciblage-ageMin').selectOption('40');
    await dlg(page).locator('#ciblage-ageMax').selectOption('20');
    await dlg(page).getByRole('button', { name: 'Enregistrer' }).click();
    await dlg(page).getByText(/L’âge maximum doit être au moins égal/).waitFor();
    assert.equal((await adminGet('clients/cli_b')).ciblageAttendu, undefined);
    await contexte.close();
  });

  it('sponsoring lancé : « Demander la vérification » (équipe) → demande en_attente, badge, bouton désactivé + message ; jamais de bouton « Vérifié »', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/clients/cli_a', titre: 'Fiche client' });
    await ouvrirDetail(page, 'ope_1');
    assert.equal(await dlg(page).locator('#btn-verification').isDisabled(), false);
    assert.equal(await dlg(page).locator('#btn-verification').textContent(), 'Demander la vérification');
    assert.match(await dlg(page).locator('#ver-etat').textContent(), /Pas encore demandée/);
    assert.match(await dlg(page).textContent(), /18–45 ans · Femmes · Facebook, Instagram/, 'ciblage du client affiché dans le détail');
    await dlg(page).locator('#btn-verification').click();
    // 2e fenêtre : ciblage PRÉ-REMPLI depuis la fiche client
    assert.equal(await dlg(page).locator('#ciblage-ageMin').inputValue(), '18');
    assert.equal(await dlg(page).locator('#ciblage-genre').inputValue(), 'femmes');
    assert.equal(await dlg(page).locator('#ciblage-pl-facebook').isChecked(), true);
    await dlg(page).getByRole('button', { name: 'Envoyer la demande' }).click();
    await fermee(page);
    const d = await adminGet('demandesVerification/ver_ope_1');
    assert.ok(d, 'demande créée');
    assert.equal(d.etat, 'en_attente');
    assert.equal(d.demandePar, S.uids.douaa);
    assert.equal(d.type, 'operation');
    assert.equal(d.budgetCrmUsdCents, 10000);
    assert.deepEqual(d.ciblageAttendu, CIB);
    assert.equal(d.source, 'crm');
    assert.equal('verdict' in d, false);
    // Détail : badge d'attente, bouton désactivé, message de délai
    await ouvrirDetail(page, 'ope_1');
    assert.match(await dlg(page).locator('#ver-etat').textContent(), /En attente de l’assistante/);
    assert.equal(await dlg(page).locator('#btn-verification').isDisabled(), true);
    assert.match(await dlg(page).textContent(), /Déjà demandée : l’assistante répond en quelques minutes si son poste est allumé, sinon au prochain passage\./);
    assert.equal(await dlg(page).getByRole('button', { name: /^Vérifié/ }).count(), 0, 'aucun bouton pour se déclarer vérifié');
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('l\'assistante prend en charge puis valide : « l\'assistante vérifie… » puis « Vérifié par l\'assistante ✓ »', async () => {
    await repondre('demandesVerification/ver_ope_1', { etat: 'en_cours', priseEnChargeLe: Date.now() });
    let o = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/clients/cli_a', titre: 'Fiche client' });
    await ouvrirDetail(o.page, 'ope_1');
    assert.match(await dlg(o.page).locator('#ver-etat').textContent(), /L’assistante vérifie…/);
    assert.equal(await dlg(o.page).locator('#btn-verification').isDisabled(), true);
    await o.contexte.close();
    await repondre('demandesVerification/ver_ope_1', { etat: 'verifie', verifieLe: Date.now(), verifiePar: uidAssistante, criteres: CRIT_OK, verdict: 'ok', note: 'Tout est conforme.' });
    o = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/clients/cli_a', titre: 'Fiche client' });
    await ouvrirDetail(o.page, 'ope_1');
    assert.match(await dlg(o.page).locator('#ver-etat').textContent(), /Vérifié par l’assistante ✓/);
    assert.match(await dlg(o.page).textContent(), /Tout est conforme\./);
    await o.contexte.close();
  });

  it('réponse « écart » : alerte « À corriger » (auteur + admin, pas un autre), détail par critère, « Redemander » → nouvelle demande ver_…_2, alerte effacée', async () => {
    let { page, contexte } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/clients/cli_a', titre: 'Fiche client' });
    await ouvrirDetail(page, 'ope_2');
    await dlg(page).locator('#btn-verification').click();
    await dlg(page).getByRole('button', { name: 'Envoyer la demande' }).click();
    await fermee(page);
    await contexte.close();
    assert.equal((await adminGet('demandesVerification/ver_ope_2')).etat, 'en_attente');
    await repondre('demandesVerification/ver_ope_2', { etat: 'ecart', verifieLe: Date.now(), verifiePar: uidAssistante, criteres: CRIT_KO, verdict: 'a_corriger', note: 'Budget et genre à revoir.' });

    for (const email of ['douaa@test.dz', 'admin@test.dz']) {
      const o = await ouvrirEcran(navigateur, urlBase, { email, hash: '#/alertes', titre: 'Alertes et suivi' });
      await o.page.locator('#filtre-source').selectOption('auto');
      await o.page.getByText('À corriger : 3amo Lahcen (Meta)').first().waitFor();
      assert.deepEqual(o.erreurs, []);
      await o.contexte.close();
    }
    ({ page, contexte } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/clients/cli_a', titre: 'Fiche client' }));
    await ouvrirDetail(page, 'ope_2');
    assert.match(await dlg(page).locator('#ver-etat').textContent(), /À corriger/);
    assert.match(await dlg(page).locator('#ver-ecart-budget').textContent(), /CRM : .*100.* · plateforme : .*120/);
    assert.match(await dlg(page).locator('#ver-ecart-ciblage').textContent(), /genre femmes attendu, tous réel/);
    assert.equal(await dlg(page).locator('#ver-ecart-dates').count(), 0, 'seuls les critères en écart sont détaillés');
    assert.equal(await dlg(page).locator('#btn-verification').textContent(), 'Redemander la vérification');
    assert.equal(await dlg(page).locator('#btn-verification').isDisabled(), false);
    await dlg(page).locator('#btn-verification').click();
    await dlg(page).getByRole('button', { name: 'Envoyer la demande' }).click();
    await fermee(page);
    await contexte.close();
    const d2 = await adminGet('demandesVerification/ver_ope_2_2');
    assert.equal(d2.etat, 'en_attente');
    assert.equal((await adminGet('demandesVerification/ver_ope_2')).etat, 'ecart', 'le verdict précédent est conservé (rien n\'est écrasé)');
    const o = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/alertes', titre: 'Alertes et suivi' });
    await o.page.locator('#filtre-source').selectOption('auto');
    await o.page.getByText('Ciblage attendu manquant : Client Beta').first().waitFor();
    assert.equal(await o.page.getByText('À corriger : 3amo Lahcen (Meta)').count(), 0, 'redemandée : l\'alerte disparaît');
    await o.contexte.close();
  });

  it('sponsor ouvert : demande de vérification depuis son écran (TikTok), badge, bouton désactivé ; sponsoring non lancé : pas de bouton', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/sponsor-ouvert/so_vivant00000001', titre: 'Sponsor ouvert' });
    await page.locator('#btn-verification').waitFor();
    assert.equal(await page.locator('#btn-verification').isDisabled(), false);
    await page.locator('#btn-verification').click();
    await dlg(page).locator('#ciblage-genre').selectOption('hommes');
    await dlg(page).getByRole('button', { name: 'Envoyer la demande' }).click();
    await page.locator('#so-ver-message').waitFor();
    assert.equal(await page.locator('#btn-verification').isDisabled(), true);
    assert.match(await page.locator('#so-ver-badge').textContent(), /En attente de l’assistante/);
    const d = await adminGet('demandesVerification/ver_so_vivant00000001');
    assert.equal(d.type, 'sponsorOuvert');
    assert.equal(d.plateforme, 'tiktok');
    assert.equal(d.dateFin, null);
    assert.equal(d.ciblageAttendu.genre, 'hommes');
    assert.equal((await adminGet('sponsorsOuverts/so_vivant00000001')).ciblageAttendu.genre, 'hommes', 'ciblage mémorisé sur le sponsor');
    await controlesMiseEnPage(page);
    assert.deepEqual(erreurs, []);
    await contexte.close();
    const o = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/clients/cli_b', titre: 'Fiche client' });
    await ouvrirDetail(o.page, 'ope_att');
    assert.equal(await dlg(o.page).locator('#btn-verification').count(), 0);
    await o.contexte.close();
  });

  it('sponsoring : le ciblage du sponsor est modifiable (chemin léger) et s\'affiche dans son détail ; admin aussi', async () => {
    const { page, contexte } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/clients/cli_b', titre: 'Fiche client' });
    await ouvrirDetail(page, 'ope_3');
    await dlg(page).locator('#btn-ciblage-sponsor').click();
    await dlg(page).locator('#ciblage-ageMin').selectOption('25');
    await dlg(page).locator('#ciblage-ageMax').selectOption('35');
    await dlg(page).locator('label[for="ciblage-pl-tiktok"]').click();
    await dlg(page).getByRole('button', { name: 'Enregistrer' }).click();
    await fermee(page);
    const op = await adminGet('operations/ope_3');
    assert.equal(op.ciblageAttendu.ageMin, 25);
    assert.deepEqual(op.ciblageAttendu.placements, ['tiktok']);
    await ouvrirDetail(page, 'ope_3');
    assert.match(await dlg(page).textContent(), /25–35 ans · Tous · TikTok/);
    await contexte.close();
  });

  it('création d\'un sponsoring : ciblage suggéré depuis la fiche client, modifiable, posé après l\'enregistrement', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/nouveau-sponsoring?client=cli_a', titre: 'Nouveau sponsoring' });
    await page.locator('#ciblage-form-resume').waitFor();
    assert.match(await page.locator('#ciblage-form-resume').textContent(), /Suggestion : 18–45 ans · Femmes · Facebook, Instagram/);
    assert.equal(await page.locator('#btn-ciblage-form').isVisible(), true);
    assert.ok((await page.locator('#btn-ciblage-form').boundingBox()).height >= 47.5);
    // Enregistrement : le ciblage suggéré est posé APRÈS la création (chemin léger), sans alourdir la création elle-même
    const f = page.locator('#form-sponsoring');
    await f.locator('select[name="offre"]').selectOption('perso');
    await f.locator('input[name="libelle"]').fill('Pack ciblé');
    await f.locator('input[name="prix"]').fill('30000');
    await f.locator('input[name="budget"]').fill('100');
    await f.locator('input[name="duree"]').fill('7');
    await f.locator('label.choix', { hasText: 'Douaa' }).click();
    await f.getByRole('button', { name: 'Enregistrer le sponsoring' }).click();
    const quand = page.getByRole('button', { name: 'Enregistrer quand même' });
    const h = page.getByRole('heading', { level: 1, name: 'Fiche client' });
    await Promise.race([quand.waitFor({ timeout: 15_000 }), h.waitFor({ timeout: 15_000 })]).catch(() => null);
    if (await quand.isVisible().catch(() => false)) await quand.click();
    await h.waitFor();
    const cree = await (async () => { for (let i = 0; i < 40; i += 1) { const l = (await adminList('operations')).find((o) => o.libelle === 'Pack ciblé' && o.ciblageAttendu); if (l) return l; await page.waitForTimeout(250); } return null; })();
    assert.ok(cree, 'sponsoring créé avec son ciblage');
    assert.deepEqual(cree.ciblageAttendu, { ageMin: 18, ageMax: 45, genre: 'femmes', placements: ['facebook', 'instagram'], note: 'Alger et Blida' });
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  describe('BUG G : demande précédente d\'un COLLÈGUE (illisible pour l\'employé)', () => {
    let uidAli;
    const opColl = async (id) => {
      const { now, today, uids, meta } = S;
      await adminSet(`operations/${id}`, {
        clientId: 'cli_a', clientNom: '3amo Lahcen', offreId: null, libelle: `Pack ${id}`, plateforme: 'meta', comptePubId: null, prixDzd: 10000, budgetUsdCents: 10000,
        tauxAchat: 255, dureeJours: 7, date: today, commandeLe: now - 3_600_000, statut: 'lance', executePar: 'douaa', enregistrePar: uids.admin, dateExecution: now - 3_600_000,
        jourExecution: today, verifiePar: null, verifieParUid: null, verifieLe: null, erreur: null, nbErreurs: 0, termineLe: null, stockUsd: true, note: '',
        source: 'app', createdAt: now - 10 * Number(id.slice(-1)), createdBy: uids.admin, updatedAt: now, updatedBy: uids.admin,
      });
      void meta;
    };
    const demande = (id, sponsorId, par, etat, extra = {}) => adminSet(`demandesVerification/${id}`, {
      sponsorId, type: 'operation', clientId: 'cli_a', clientNom: '3amo Lahcen', plateforme: 'meta', dateDebut: S.today, dateFin: ajouterJours(S.today, 6),
      ciblageAttendu: CIB, etat, demandePar: par, demandeLe: S.now - 600_000, source: 'crm', budgetCrmUsdCents: 10000, ...extra,
    });
    const juge = { verifieLe: Date.now() - 300_000, verifiePar: 'x', criteres: CRIT_OK, verdict: 'ok' };
    const envoyer = async (page, op) => {
      await ouvrirDetail(page, op);
      await dlg(page).locator('#btn-verification').click();
      await dlg(page).getByRole('button', { name: 'Envoyer la demande' }).click();
    };

    before(async () => {
      uidAli = await creerCompte('ali@test.dz');
      await adminSet(`users/${uidAli}`, { nom: 'Ali', email: 'ali@test.dz', role: 'equipe', membre: 'ali', actif: true, langue: 'fr', ...S.meta });
      for (const id of ['ope_g1', 'ope_g2', 'ope_g3']) await opColl(id);
    });

    it('demande du collègue DÉJÀ JUGÉE : l\'employé peut en refaire une → ver_…_2 (rien d\'écrasé), toast de succès', async () => {
      await demande('ver_ope_g1', 'ope_g1', uidAli, 'verifie', juge);
      const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/clients/cli_a', titre: 'Fiche client' });
      await envoyer(page, 'ope_g1');
      await page.locator('.toast', { hasText: 'Demande envoyée à l’assistante.' }).waitFor();
      await fermee(page);
      const d2 = await adminGet('demandesVerification/ver_ope_g1_2');
      assert.ok(d2, 'ver_ope_g1_2 créée');
      assert.equal(d2.demandePar, S.uids.douaa);
      assert.equal(d2.etat, 'en_attente');
      assert.equal((await adminGet('demandesVerification/ver_ope_g1')).demandePar, uidAli, 'la demande du collègue est intacte');
      assert.deepEqual(erreurs, []);
      await contexte.close();
    });

    it('demande du collègue ACTIVE : « déjà demandée », rien d\'écrit', async () => {
      await demande('ver_ope_g2', 'ope_g2', uidAli, 'en_attente');
      const { page, contexte } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/clients/cli_a', titre: 'Fiche client' });
      await envoyer(page, 'ope_g2');
      await page.locator('.toast', { hasText: 'Une demande de vérification est déjà en cours pour ce sponsor.' }).waitFor();
      assert.equal(await adminGet('demandesVerification/ver_ope_g2_2'), null);
      assert.equal((await adminGet('demandesVerification/ver_ope_g2')).demandePar, uidAli);
      await contexte.close();
    });

    it('alerte « À corriger » de l\'employé : « Redemander » alors qu\'un collègue a déjà pris ver_…_2 → ver_…_3, l\'alerte disparaît', async () => {
      await demande('ver_ope_g3', 'ope_g3', S.uids.douaa, 'ecart', { ...juge, verdict: 'a_corriger', criteres: CRIT_KO });
      await demande('ver_ope_g3_2', 'ope_g3', uidAli, 'verifie', juge);       // le collègue a déjà relancé et été jugé
      let o = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/alertes', titre: 'Alertes et suivi' });
      await o.page.locator('#filtre-source').selectOption('auto');
      await o.page.getByText('À corriger : 3amo Lahcen (Meta)').first().waitFor();
      await o.contexte.close();
      o = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/clients/cli_a', titre: 'Fiche client' });
      await envoyer(o.page, 'ope_g3');
      await o.page.locator('.toast', { hasText: 'Demande envoyée à l’assistante.' }).waitFor();
      await fermee(o.page);
      assert.equal((await adminGet('demandesVerification/ver_ope_g3_3')).demandePar, S.uids.douaa);
      await o.contexte.close();
      o = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/alertes', titre: 'Alertes et suivi' });
      await o.page.locator('#filtre-source').selectOption('auto');
      await o.page.getByText('Ciblage attendu manquant : Client Beta').first().waitFor();
      assert.equal(await o.page.getByText('À corriger : 3amo Lahcen (Meta)').count(), 0, 'nouvelle demande : plus d\'alerte à corriger');
      await o.contexte.close();
    });
  });

  it('arabe : libellés de la vérification traduits, RTL, 390 px', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/clients/cli_a', titre: 'Fiche client' });
    await page.locator('#btn-langue').click();
    await page.waitForFunction(() => document.documentElement.dir === 'rtl');
    await ouvrirDetail(page, 'ope_1');
    assert.match(await dlg(page).locator('#ver-etat').textContent(), /تحقّقت منه المساعدة ✓/);
    assert.equal(await dlg(page).locator('#btn-verification').textContent(), 'طلب التحقق');
    assert.deepEqual(erreurs, []);
    await dlg(page).getByRole('button').last().click();
    await page.locator('#btn-langue').click();
    await page.waitForFunction(() => document.documentElement.dir === 'ltr');
    await page.waitForTimeout(500);
    await contexte.close();
  });
});
