// =============================================================================
// tests/e2e/ui-fusion-clients.test.mjs — « Fusion de doublons clients » non destructive (D59) + « Nouveau client » en ligne du studio (D60).
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test --test-concurrency=1 tests/e2e/ui-fusion-clients.test.mjs"
// Noms et montants inventés.
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  SAUTER, playwright, adminSet, adminGet, adminList, viderEmulateurs, semerBase, serveurStatique, ouvrirEcran, controlesMiseEnPage,
} from './lot-ui-c-outils.mjs';
import { ajouterJours } from '../../src/core/dates.js';

let S;
let urlBase;
const dlg = (page) => page.locator('dialog.modale').last();
const SOMME = (n) => new RegExp(String(n).replace(/(\d)(?=(\d{3})+$)/, '$1[\\s\\u00a0\\u202f]?'));

async function semer() {
  S = await semerBase();
  const { meta, today, now } = S;
  const client = (id, nom, o = {}) => adminSet(`clients/${id}`, {
    nom, nomRecherche: nom.toLowerCase(), telephone: '', telKey: '', instagram: '', notes: '', studio: false, archive: false,
    soldeOuvertureDzd: 0, soldeDzd: 0, detteDepuis: null, creditMaxDzd: null, promesse: null, derniereRelance: null, source: 'app', ...meta, ...o,
  });
  await client('cli_a', 'Élodie Benali', { telephone: '0555 11 22 33', telKey: '555112233', soldeDzd: 3000, detteDepuis: ajouterJours(today, -10), createdAt: now - 2000 });
  await client('cli_b', 'ELODIE BENALI', { soldeDzd: 1000, detteDepuis: ajouterJours(today, -3), createdAt: now - 9000 });
  await client('cli_c', 'Zoubir Unique', { soldeDzd: 0 });
  await client('cli_d', 'Nadia Un', { telephone: '0661 00 00 00', telKey: '661000000', studio: true, createdAt: now - 5000 });
  await client('cli_e', 'Nadia Deux', { telephone: '+213 661 00 00 00', telKey: '661000000', studio: true, createdAt: now - 4000 });
  const op = (id, clientId, clientNom, prix, libelle) => adminSet(`operations/${id}`, {
    clientId, clientNom, offreId: null, libelle, plateforme: 'meta', comptePubId: null, prixDzd: prix, budgetUsdCents: 1000, tauxAchat: 255,
    dureeJours: 7, date: ajouterJours(today, -10), commandeLe: now - 9_000_000, statut: 'termine', executePar: 'douaa', enregistrePar: S.uids.admin,
    dateExecution: now - 9_000_000, jourExecution: ajouterJours(today, -10), verifiePar: null, verifieParUid: null, verifieLe: null, erreur: null, nbErreurs: 0,
    termineLe: now - 8_000_000, stockUsd: true, note: '', source: 'app', ...meta,
  });
  await op('ope_a', 'cli_a', 'Élodie Benali', 5000, 'Pack ancien dossier');
  await op('ope_b', 'cli_b', 'ELODIE BENALI', 1000, 'Pack nouveau dossier');
  await adminSet('encaissements/enc_a', {
    clientId: 'cli_a', clientNom: 'Élodie Benali', date: ajouterJours(today, -5), caisse: 'liquide', montantDzd: 2000, montantUsdCents: 0, operationId: null, note: '',
    source: 'app', ...meta,
  });
}

describe('Fusion de doublons clients + Nouveau client en ligne (navigateur + émulateurs)', { skip: SAUTER, timeout: 900_000 }, () => {
  let navigateur, serveur;
  before(async () => {
    await viderEmulateurs();
    await semer();
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  it('équipe : pas de bouton « Doublons », l\'écran est réservé au dirigeant', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/clients', titre: 'Clients' });
    assert.equal(await page.locator('#btn-doublons').count(), 0);
    await contexte.close();
    const o = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/clients?vue=doublons', titre: 'Doublons de clients' });
    await o.page.getByText('Réservé au dirigeant.').waitFor();
    assert.equal(await o.page.locator('[id^="btn-fusionner-"]').count(), 0);
    assert.deepEqual(erreurs, []);
    await o.contexte.close();
  });

  it('admin : détection (nom sans accents/casse, même téléphone), fusion A dans B sans rien supprimer, solde et historique de B, défusion', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/clients', titre: 'Clients' });
    await page.locator('#btn-doublons').click();
    await page.getByRole('heading', { level: 1, name: 'Doublons de clients' }).waitFor();
    await page.locator('#doublon-groupe-0').waitFor();
    assert.equal(await page.locator('[id^="doublon-groupe-"]').count(), 2, 'un groupe par nom, un groupe par téléphone ; Zoubir hors groupe');
    assert.equal(await page.getByText('Zoubir Unique').count(), 0);
    await controlesMiseEnPage(page);
    // La cible proposée = le plus ancien (ELODIE BENALI) : « Fusionner Élodie Benali dans ELODIE BENALI »
    const bouton = page.locator('#btn-fusionner-cli_a');
    await bouton.waitFor();
    assert.ok((await bouton.boundingBox()).height >= 47.5);
    const avant = { a: await adminGet('clients/cli_a'), b: await adminGet('clients/cli_b'), opA: await adminGet('operations/ope_a'), encA: await adminGet('encaissements/enc_a') };
    await bouton.click();
    await dlg(page).getByText(/Rien n’est supprimé/).waitFor();
    assert.match(await dlg(page).textContent(), /3[\s\u00a0\u202f]?000.*1[\s\u00a0\u202f]?000.*4[\s\u00a0\u202f]?000/s, 'soldes avant / après annoncés');
    // 390 px : le bouton de confirmation dit « Fusionner » (pas « Doublons »), ≥ 48 px
    assert.equal(await dlg(page).getByRole('button', { name: 'Doublons' }).count(), 0);
    assert.ok((await dlg(page).getByRole('button', { name: 'Fusionner', exact: true }).boundingBox()).height >= 47.5);
    await dlg(page).getByRole('button', { name: 'Fusionner', exact: true }).click();
    await page.locator('#fusion-faite-cli_a').waitFor();
    // Aucune suppression, aucune réécriture
    const a = await adminGet('clients/cli_a');
    assert.equal(a.archive, true);
    assert.equal(a.fusionneDans, 'cli_b');
    assert.ok(Number.isSafeInteger(a.fusionneLe));
    assert.equal(a.soldeDzd, avant.a.soldeDzd, 'solde stocké de A intact');
    assert.equal((await adminGet('clients/cli_b')).soldeDzd, avant.b.soldeDzd, 'solde stocké de B intact');
    assert.deepEqual(await adminGet('operations/ope_a'), avant.opA, 'sponsoring de A non réécrit');
    assert.deepEqual(await adminGet('encaissements/enc_a'), avant.encA, 'paiement de A non réécrit');
    assert.ok((await adminList('journal')).some((j) => j.action === 'client.fusionner' && j.refId === 'cli_a'), 'trace dans le journal');
    // Fiche de B : solde cumulé, historique des deux dossiers, rappel du regroupement
    await page.evaluate(() => { location.hash = '#/clients/cli_b'; });
    await page.locator('#fiche-solde').waitFor();
    assert.match(await page.locator('#fiche-solde').textContent(), SOMME(4000));
    await page.locator('#fiche-fusionnes').waitFor();
    assert.match(await page.locator('#fiche-fusionnes').textContent(), /Élodie Benali/);
    await page.locator('#fiche-historique').getByText('Pack ancien dossier').waitFor();
    await page.locator('#fiche-historique').getByText('Pack nouveau dossier').waitFor();
    // Fiche de A : bandeau, pas de « Réactiver »
    await page.evaluate(() => { location.hash = '#/clients/cli_a'; });
    await page.locator('#fiche-fusion').waitFor();
    assert.equal(await page.locator('#btn-archiver').count(), 0);
    // Liste « Tous » (lue page par page) : la ligne de B porte aussi le solde cumulé et les sponsors des deux dossiers
    await page.evaluate(() => { location.hash = '#/clients'; });
    await page.locator('#client-cli_b [data-stats] >> text=/sponsor/i').waitFor();
    assert.match(await page.locator('#client-cli_b').textContent(), SOMME(4000));
    assert.match(await page.locator('#client-cli_b [data-stats]').textContent(), SOMME(6000));
    // Filtre Dettes : B porte 4 000, A n'apparaît plus ; la recherche par l'ancien nom retrouve B
    await page.evaluate(() => { location.hash = '#/clients?filtre=dettes'; });
    await page.locator('#client-cli_b').waitFor();
    assert.match(await page.locator('#client-cli_b').textContent(), SOMME(4000));
    assert.equal(await page.locator('#client-cli_a').count(), 0);
    assert.deepEqual(erreurs, []);
    // Défusionner depuis la fiche de A
    await page.evaluate(() => { location.hash = '#/clients/cli_a'; });
    await page.locator('#btn-defusionner').click();
    await dlg(page).getByRole('button', { name: 'Défusionner' }).click();
    await page.locator('#fiche-fusion').waitFor({ state: 'detached' });
    const apres = await adminGet('clients/cli_a');
    assert.deepEqual([apres.archive, apres.fusionneDans, apres.fusionneLe, apres.soldeDzd], [false, null, null, 3000]);
    await page.evaluate(() => { location.hash = '#/clients/cli_b'; });
    await page.locator('#fiche-solde').waitFor();
    assert.match(await page.locator('#fiche-solde').textContent(), SOMME(1000));
    assert.ok((await adminList('journal')).some((j) => j.action === 'client.defusionner'));
    await contexte.close();
  });

  it('admin : fusion du groupe « même téléphone », « Fusions faites » et défusion depuis l\'écran Doublons ; arabe', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/clients?vue=doublons', titre: 'Doublons de clients' });
    await page.locator('#btn-fusionner-cli_e').click();                // cible proposée : Nadia Un (la plus ancienne)
    await dlg(page).getByRole('button', { name: 'Fusionner', exact: true }).click();
    await page.locator('#fusion-faite-cli_e').waitFor();
    assert.match(await page.locator('#fusion-faite-cli_e').textContent(), /fusionné dans Nadia Un/);
    await page.locator('#fusion-faite-cli_e').getByRole('button', { name: 'Défusionner' }).click();
    await dlg(page).getByRole('button', { name: 'Défusionner' }).click();
    await page.locator('#fusion-faite-cli_e').waitFor({ state: 'detached' });
    assert.equal((await adminGet('clients/cli_e')).fusionneDans, null);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('studio : « Nouveau client » en ligne dans le rendez-vous, sans quitter le formulaire ; le rendez-vous est enregistré', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/clients?vue=studio&onglet=rdv', titre: 'Studio' });
    await page.locator('#btn-rdv-nouveau').click();
    const m = dlg(page);
    const bouton = m.locator('#btn-nouveau-client');
    assert.ok((await bouton.boundingBox()).height >= 47.5);
    await bouton.click();
    // nom invalide : refusé, rien d'écrit
    await m.locator('#btn-nouveau-client-creer').click();
    assert.equal((await adminList('clients')).filter((c) => c.nom.includes('Nouvelle')).length, 0);
    await m.locator('[data-champ="nouveauClientNom"] input').fill('Samia Nouvelle');
    await m.locator('[data-champ="nouveauClientTel"] input').fill('0770 12 34 56');
    await m.locator('#btn-nouveau-client-creer').click();
    await page.getByText('Client « Samia Nouvelle » créé et choisi.').waitFor();
    const cree = (await adminList('clients')).find((c) => c.nom === 'Samia Nouvelle');
    assert.ok(cree, 'client créé');
    assert.deepEqual([cree.studio, cree.telephone, cree.archive, cree.soldeDzd], [true, '0770 12 34 56', false, 0]);
    assert.equal(await m.locator('[data-champ="clientId"] input[type="hidden"]').inputValue(), cree.id, 'client choisi dans le champ');
    assert.equal(await m.locator('[name="telephone"]').inputValue(), '0770 12 34 56', 'téléphone du formulaire pré-rempli');
    await m.locator('[name="date"]').fill(ajouterJours(S.today, 2));
    await m.locator('[name="heure"]').fill('09:00');
    await m.locator('[name="duree"]').fill('1');
    await m.locator('[name="prix"]').fill('4000');
    await m.getByRole('button', { name: 'Réserver le créneau' }).click();
    await page.getByText('Rendez-vous enregistré.').waitFor();
    const rdv = (await adminList('rdvStudio')).find((r) => r.clientId === cree.id);
    assert.ok(rdv, 'rendez-vous lié au nouveau client');
    await controlesMiseEnPage(page);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('studio : « Nouveau client » en ligne dans le shooting ; annuler ne crée rien', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/clients?vue=studio&onglet=shooting', titre: 'Studio' });
    await page.locator('#btn-shooting-nouveau').click();
    const m = dlg(page);
    const avant = (await adminList('clients')).length;
    await m.locator('#btn-nouveau-client').click();
    await m.locator('[data-champ="nouveauClientNom"] input').fill('Brouillon Annulé');
    await m.locator('#btn-nouveau-client-annuler').click();
    assert.equal((await adminList('clients')).length, avant, 'annuler : rien d\'écrit');
    await m.locator('[name="produit"]').fill('Montre');
    await m.locator('#btn-nouveau-client').click();
    await m.locator('[data-champ="nouveauClientNom"] input').fill('Karim Neuf');
    await m.locator('[data-champ="nouveauClientNom"] input').press('Enter');          // Entrée crée le client, n'envoie pas le formulaire
    await page.getByText('Client « Karim Neuf » créé et choisi.').waitFor();
    const cree = (await adminList('clients')).find((c) => c.nom === 'Karim Neuf');
    assert.ok(cree);
    assert.equal((await adminList('shootingsStudio')).filter((x) => x.produit === 'Montre' && x.clientId === cree.id).length, 0, 'formulaire pas encore envoyé');
    await m.locator('[name="dateShooting"]').fill(S.today);
    await m.locator('[name="dateRemise"]').fill(ajouterJours(S.today, 3));
    await m.locator('[name="prix"]').fill('2500');
    await m.getByRole('button', { name: 'Créer la fiche' }).click();
    await page.getByText('Fiche enregistrée.').waitFor();
    assert.equal((await adminList('shootingsStudio')).filter((x) => x.clientId === cree.id).length, 1);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('client fusionné : son remboursement est sur la fiche principale et dans le relevé', async () => {
    const meta = { createdAt: S.now, createdBy: S.uids.admin, updatedAt: S.now, updatedBy: S.uids.admin };
    const client = (id, nom, soldeDzd, plus = {}) => adminSet(`clients/${id}`, { nom, nomRecherche: nom.toLowerCase(), telephone: '', telKey: '', instagram: '', notes: '',
      studio: false, archive: false, soldeOuvertureDzd: 0, soldeDzd, detteDepuis: null, creditMaxDzd: null, promesse: null, derniereRelance: null, source: 'app', ...meta, ...plus });
    await client('cli_m', 'Fiche Principale', 0);
    await client('cli_n', 'Fiche Absorbée', -600, { archive: true, fusionneDans: 'cli_m', fusionneLe: S.now });
    await adminSet('encaissements/enc_n', { clientId: 'cli_n', clientNom: 'Fiche Absorbée', date: ajouterJours(S.today, -2), caisse: 'liquide', montantDzd: 1000, montantUsdCents: 0, operationId: null, note: '', source: 'app', ...meta });
    await adminSet('remboursements/rmb_n', { clientId: 'cli_n', clientNom: 'Fiche Absorbée', type: 'remboursement', date: S.today, caisse: 'liquide', montantDzd: 400, motif: 'Trop perçu', annuleId: null, source: 'app', ...meta });
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/clients/cli_m', titre: 'Fiche client' });
    await page.locator('#h-rmb_n').waitFor();
    const det = page.locator('details.details', { has: page.locator('#btn-releve') });
    if (!(await det.evaluate((n) => n.open))) await det.locator('summary').click();
    await page.locator('#btn-releve').click();
    await dlg(page).getByRole('button', { name: 'Voir le relevé' }).click();
    await page.locator('#document-feuille').waitFor();
    assert.match(await page.locator('#document-feuille').textContent(), /Trop perçu/);
    assert.match(await page.locator('#releve-solde-fin').textContent(), SOMME(600));
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  // D59 : « Rendre l'avance » sur une fiche fusionnée = somme des avances du principal et des absorbés ; un remboursement PAR client d'origine
  for (const [role, email, pre, motif] of [['admin', 'admin@test.dz', 'ra', ''], ['équipe', 'douaa@test.dz', 'rb', 'Client parti']]) {
    it(`${role} : « Rendre l'avance » d'une fiche fusionnée — plafond = somme, un remboursement par client d'origine, soldes et journal`, async () => {
      const meta = { createdAt: S.now, createdBy: S.uids.admin, updatedAt: S.now, updatedBy: S.uids.admin };
      const client = (id, nom, soldeDzd, plus = {}) => adminSet(`clients/${id}`, { nom, nomRecherche: nom.toLowerCase(), telephone: '', telKey: '', instagram: '', notes: '',
        studio: false, archive: false, soldeOuvertureDzd: soldeDzd, soldeDzd, detteDepuis: null, creditMaxDzd: null, promesse: null, derniereRelance: null, source: 'app', ...meta, ...plus });
      const P = `cli_${pre}p`, A = `cli_${pre}a`, B = `cli_${pre}b`;
      await client(P, `Principal ${pre}`, -200);
      await client(A, `Absorbé ${pre} un`, -600, { archive: true, fusionneDans: P, fusionneLe: S.now });
      await client(B, `Absorbé ${pre} deux`, 300, { archive: true, fusionneDans: P, fusionneLe: S.now });   // débiteur : ne compte pas dans l'avance
      const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email, hash: `#/clients/${P}`, titre: 'Fiche client' });
      await page.locator('#btn-rendre-avance').click();
      await page.locator('#rb-avance').waitFor();
      assert.match(await page.locator('#rb-avance').textContent(), SOMME(800), 'avance = 200 + 600 (le débiteur ne compte pas)');
      const enregistrer = () => dlg(page).getByRole('button', { name: 'Enregistrer le remboursement' }).click();
      if (motif) await page.getByLabel('Motif (obligatoire)').fill(motif);
      await page.getByLabel('Montant rendu', { exact: false }).fill('801');
      await enregistrer();
      await page.getByText('Le montant dépasse l’avance du client', { exact: false }).waitFor();
      assert.equal((await adminList('remboursements')).filter((x) => [P, A, B].includes(x.clientId)).length, 0);
      await page.getByLabel('Montant rendu', { exact: false }).fill('700');
      await enregistrer();
      await page.locator('.toast', { hasText: 'Avance rendue' }).waitFor();
      const l = (await adminList('remboursements')).filter((x) => [P, A, B].includes(x.clientId));
      const parClient = Object.fromEntries(l.map((x) => [x.clientId, x]));
      assert.equal(l.length, 2);
      assert.deepEqual([parClient[P]?.montantDzd, parClient[A]?.montantDzd, parClient[B]], [200, 500, undefined]);
      for (const x of l) assert.deepEqual([x.type, x.caisse, x.source, x.annuleId], ['remboursement', 'liquide', 'app', null]);
      assert.equal((await adminGet(`clients/${P}`)).soldeDzd, 0);
      assert.equal((await adminGet(`clients/${A}`)).soldeDzd, -100);
      assert.equal((await adminGet(`clients/${B}`)).soldeDzd, 300, 'le client débiteur n\'est pas touché');
      const jrn = (await adminList('journal')).filter((x) => x.action === 'remboursement.creer' && l.some((r) => r.id === x.refId));
      assert.equal(jrn.length, 2);
      await page.locator(`#h-${parClient[A].id}`).waitFor();   // historique de la fiche principale
      await page.locator('#btn-rendre-avance').waitFor();     // reste 100 d'avance (client absorbé)
      assert.deepEqual(erreurs, []);
      await contexte.close();
    });
  }

  it('liste « Tous » triée par ancienneté : la dette d’une fiche absorbée place la fiche principale', async () => {
    const meta = { createdAt: S.now, createdBy: S.uids.admin, updatedAt: S.now, updatedBy: S.uids.admin };
    const client = (id, nom, soldeDzd, jours, plus = {}) => adminSet(`clients/${id}`, { nom, nomRecherche: nom.toLowerCase(), telephone: '', telKey: '', instagram: '', notes: '',
      studio: false, archive: false, soldeOuvertureDzd: soldeDzd, soldeDzd, detteDepuis: jours ? ajouterJours(S.today, -jours) : null, creditMaxDzd: null, promesse: null,
      derniereRelance: null, source: 'app', ...meta, ...plus });
    await client('cli_tp', 'Tri Principal', 0, 0);
    await client('cli_ta', 'Tri Absorbé', 700, 400, { archive: true, fusionneDans: 'cli_tp', fusionneLe: S.now });
    await client('cli_tm', 'Tri Moyen', 500, 200);
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/clients', titre: 'Clients' });
    await page.locator('#tri-clients').selectOption('anciennete');
    await page.locator('#client-cli_tm').waitFor();
    const ids = await page.locator('#zone-clients [id^="client-cli_"]').evaluateAll((n) => n.map((x) => x.id));
    assert.deepEqual(ids.slice(0, 2), ['client-cli_tp', 'client-cli_tm']);
    assert.equal(ids.filter((id) => id === 'client-cli_tp').length, 1);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('arabe : écran Doublons traduit (RTL), aucune clé affichée', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/clients?vue=doublons', titre: 'Doublons de clients' });
    await page.locator('#btn-langue').click();
    await page.waitForFunction(() => document.documentElement.dir === 'rtl');
    await page.getByRole('heading', { level: 1, name: 'زبائن مكرَّرون' }).waitFor();
    assert.equal(await page.getByText(/fusion\.|studio\.nouveau/).count(), 0, 'aucune clé affichée');
    await controlesMiseEnPage(page);
    assert.deepEqual(erreurs, []);
    await page.locator('#btn-langue').click();
    await page.waitForFunction(() => document.documentElement.dir === 'ltr');
    await contexte.close();
  });
});
