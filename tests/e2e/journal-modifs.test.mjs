// Lot 5 — journal des modifications (montants, statuts) : écritures réelles contre les émulateurs, puis l'écran.
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/journal-modifs.test.mjs"
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  FS, PROJET, MDP, SAUTER, playwright, adminList, viderEmulateurs, semerBase, serveurStatique, ouvrirEcran, controlesMiseEnPage, capture,
} from './lot-ui-c-outils.mjs';

const RULES = readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8');
async function chargerRegles(content) {
  const r = await fetch(`http://${FS}/emulator/v1/projects/${PROJET}:securityRules`, {
    method: 'PUT', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ rules: { files: [{ name: 'firestore.rules', content }] } }),
  });
  assert.ok(r.ok, `règles : ${r.status} ${await r.text()}`);
}
const valeurs = async (refId) => (await adminList('journal'))
  .filter((e) => e.action === 'valeurs' && (!refId || e.refId === refId)).sort((a, b) => a.ts - b.ts);
const de = (e, champ) => e.changements.find((c) => c.champ === champ);

describe('journal des modifications', { skip: SAUTER, timeout: 600_000 }, () => {
  let M; let session; let reglages; let repos; let S; let app; let B; let cli; let ope;

  before(async () => {
    await viderEmulateurs();
    B = await semerBase();
    globalThis.__HICHEM_EMU__ = true;
    S = await import('../../src/data/sdk.js');
    ({ app } = await import('../../src/data/firebase.js'));
    session = await import('../../src/data/session.js');
    M = await import('../../src/data/metier.js');
    reglages = await import('../../src/data/reglages.js');
    ({ repos } = await import('../../src/data/repo.js'));
    await session.connexion('douaa@test.dz', MDP);
  });
  after(async () => {
    if (!S) return;
    await chargerRegles(RULES);
    await session.deconnexion().catch(() => {});
    await S.deleteApp(app);
  });

  const saisie = () => ({
    clientId: cli, offreId: null, libelle: 'Pack', plateforme: 'meta', comptePubId: null, prixDzd: 30000,
    budgetUsdCents: 10000, tauxAchat: 250, dureeJours: 7, executePar: 'douaa', lanceMaintenant: false,
  });

  it('création : montants et statut, auteur et heure', async () => {
    cli = await M.creerClient({ nom: 'Client Journal', telephone: '0555 12 34 56' });
    ope = await M.enregistrerOperation(saisie());
    const [e] = await valeurs(ope);
    assert.equal(e.col, 'operations');
    assert.equal(e.uid, B.uids.douaa);
    assert.ok(e.ts >= B.now);
    assert.equal(e.details.op, 'creation');
    assert.deepEqual(de(e, 'prixDzd'), { champ: 'prixDzd', avant: null, apres: 30000 });
    assert.equal(typeof de(e, 'statut').apres, 'string');
    const solde = (await valeurs(cli)).at(-1);
    assert.deepEqual(de(solde, 'soldeDzd'), { champ: 'soldeDzd', avant: 0, apres: 30000 });
  });

  it('modification par l’admin : avant et après ; suppression', async () => {
    await session.connexion('admin@test.dz', MDP);
    await M.modifierOperation(ope, { prixDzd: 28000 });
    let e = (await valeurs(ope)).at(-1);
    assert.equal(e.uid, B.uids.admin);
    assert.deepEqual(e.changements, [{ champ: 'prixDzd', avant: 30000, apres: 28000 }]);
    await M.supprimerOperation(ope);
    e = (await valeurs(ope)).at(-1);
    assert.equal(e.details.op, 'suppression');
    assert.deepEqual(de(e, 'prixDzd'), { champ: 'prixDzd', avant: 28000, apres: null });
  });

  it('réglages et dépôt générique (charges fixes) sont suivis', async () => {
    await reglages.ecrireReglages({ tauxAchat: 260 });
    assert.deepEqual((await valeurs('general')).at(-1).changements, [{ champ: 'tauxAchat', avant: 255, apres: 260 }]);
    const id = await repos.chargesFixes.create({ libelle: 'Loyer test', categorie: 'loyer', caisse: 'liquide', montantDzd: 1000, jour: 1, actif: true });
    await repos.chargesFixes.update(id, { actif: false });
    await repos.chargesFixes.update(id, { libelle: 'Loyer' });
    const l = await valeurs(id);
    assert.equal(l.length, 2);                                   // le libellé seul n'est pas journalisé
    assert.deepEqual(l[1].changements, [{ champ: 'actif', avant: true, apres: false }]);
  });

  it('le journal refusé n’empêche jamais l’enregistrement', async () => {
    const refus = RULES.replace("allow create: if estEquipe() && nouv().uid", "allow create: if nouv().action != 'valeurs' && estEquipe() && nouv().uid");
    assert.notEqual(refus, RULES);
    await chargerRegles(refus);
    const n = (await valeurs()).length;
    const id = await M.enregistrerOperation(saisie());
    await M.modifierOperation(id, { prixDzd: 31000 });
    assert.equal((await repos.operations.get(id)).prixDzd, 31000);
    assert.equal((await valeurs()).length, n);
    await chargerRegles(RULES);
  });

  describe('écran (navigateur)', { skip: !playwright }, () => {
    let navigateur; let serveur; let url;
    before(async () => {
      serveur = await serveurStatique();
      url = `http://127.0.0.1:${serveur.address().port}`;
      navigateur = await playwright.chromium.launch();
    });
    after(async () => { await navigateur?.close(); serveur?.close(); });

    it('admin : liste et filtres ; équipe : réservé', async () => {
      const { page, erreurs } = await ouvrirEcran(navigateur, url, { email: 'admin@test.dz', hash: '#/reglages/journal', titre: 'Journal des modifications' });
      const lignes = page.locator('#journal-liste .journal-entree');
      await lignes.filter({ hasText: 'Charge fixe' }).first().waitFor();
      const total = await lignes.count();
      assert.ok(total > 3);
      await page.locator('#journal-col').selectOption('settings');
      await lignes.filter({ hasText: 'Taux d’achat' }).waitFor();
      assert.equal(await lignes.count(), 1);
      await page.locator('#journal-col').selectOption('');
      await page.locator('#journal-auteur').selectOption(B.uids.douaa);
      assert.ok((await lignes.count()) < total);
      await page.locator('#journal-auteur').selectOption('');
      await page.locator('#journal-recherche').fill('client journal');
      await page.waitForFunction((n) => document.querySelectorAll('#journal-liste .journal-entree').length < n, total);
      await controlesMiseEnPage(page);
      await capture(page, 'journal-modifications');
      // Non-régression 390 px (arabe) : la flèche « avant → après » regarde dans le sens de lecture (← en RTL), sans débordement.
      await page.locator('#btn-langue').click();
      await page.waitForFunction(() => document.documentElement.dir === 'rtl');
      await page.locator('#journal-liste .journal-entree p').filter({ hasText: '←' }).first().waitFor();
      assert.equal(await page.locator('#journal-liste').getByText('→').count(), 0, 'pas de flèche → en arabe');
      await controlesMiseEnPage(page);
      assert.deepEqual(erreurs, []);
      const equipe = await ouvrirEcran(navigateur, url, { email: 'douaa@test.dz', hash: '#/reglages/journal', titre: 'Réglages' });
      await equipe.page.getByText('Réservé au responsable').waitFor();
      assert.equal(await equipe.page.locator('#journal-liste').count(), 0);
    });
  });
});
