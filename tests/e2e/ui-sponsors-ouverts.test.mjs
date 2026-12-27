// =============================================================================
// tests/e2e/ui-sponsors-ouverts.test.mjs — Sponsor ouvert dans le navigateur (D20) : création depuis
// « Nouveau sponsoring › Ouvert », écran du sponsor (confirmer un jour), fiche client, tâche « À faire »,
// vue « Confirmer les dépenses » (Autre montant, Tout sélectionner), filtre Clients › Ouverts, arabe. 360 et 390 px.
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/ui-sponsors-ouverts.test.mjs"
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  SAUTER, playwright, adminSet, adminGet, adminList, viderEmulateurs, semerBase, serveurStatique, ouvrirEcran, controlesMiseEnPage,
} from './lot-ui-c-outils.mjs';
import { ajouterJours } from '../../src/core/dates.js';

let S;
let urlBase;
const J = (n) => ajouterJours(S.today, n);
const dlg = (page) => page.locator('dialog.modale').last();

async function attendre(cond, { ms = 20_000, pas = 250, quoi = 'condition' } = {}) {
  const fin = Date.now() + ms;
  for (;;) {
    const v = await cond();
    if (v) return v;
    if (Date.now() > fin) throw new Error(`délai dépassé : ${quoi}`);
    await new Promise((r) => setTimeout(r, pas));
  }
}

async function semer() {
  S = await semerBase();
  const { meta, uids, now } = S;
  const client = (id, nom) => adminSet(`clients/${id}`, {
    nom, nomRecherche: nom.toLowerCase(), telephone: '0555 12 34 56', telKey: '555123456', instagram: '', notes: '',
    studio: false, archive: false, soldeOuvertureDzd: 0, soldeDzd: 0, detteDepuis: null,
    creditMaxDzd: null, promesse: null, derniereRelance: null, source: 'app', ...meta,
  });
  await client('cli_a', 'Client Alpha');
  await client('cli_b', 'Client Beta');
  // Sponsor déjà démarré il y a 3 jours, SANS ligne : la génération en arrière-plan (ouverture de session) les crée.
  await adminSet('sponsorsOuverts/so_seme0000000001', {
    clientId: 'cli_b', clientNom: 'Client Beta', plateforme: 'meta', comptePubId: null, executePar: 'douaa', enregistrePar: uids.admin,
    debut: J(-3), fin: null, statut: 'actif',
    paliers: [{ du: J(-3), budgetUsdCents: 500, tauxVente: 360, parUid: uids.admin, le: now - 3 * 86_400_000 }],
    tauxAchat: 255, note: '', arreteLe: null, arreteJour: null, arreteParUid: null, recapOperationId: null, recap: null,
    clotureLe: null, clotureParUid: null, ...meta,
  });
}

describe('Sponsor ouvert (navigateur + émulateurs)', { skip: SAUTER, timeout: 600_000 }, () => {
  let navigateur, serveur;
  before(async () => {
    await viderEmulateurs();
    await semer();
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  it('taux proposé = dernier taux du client (modifiable), taux du réglage sans historique', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase,
      { email: 'admin@test.dz', hash: '#/nouveau-sponsoring', titre: 'Nouveau sponsoring', viewport: { width: 360, height: 800 } });
    await page.locator('#btn-type-ouvert').click();
    const f = page.locator('#form-sponsor-ouvert');
    await f.waitFor();
    const taux = f.locator('input[name="taux"]');
    const defaut = await taux.inputValue();
    await f.locator('[data-champ="client"] [role="combobox"]').fill('beta');
    await f.getByRole('option', { name: 'Client Beta', exact: true }).click();
    await attendre(async () => (await taux.inputValue()) === '360', { quoi: 'taux 360 proposé pour Beta' });
    await f.getByText('Dernier taux utilisé pour ce client').waitFor();
    assert.equal(await taux.evaluate((n) => n.readOnly), false, 'admin : taux modifiable');
    // L'admin le change : un nouveau choix de client ne l'écrase plus
    await taux.fill('365');
    await f.locator('[data-champ="client"] [role="combobox"]').fill('alpha');
    await f.getByRole('option', { name: 'Client Alpha', exact: true }).click();
    await new Promise((r) => setTimeout(r, 800));
    assert.ok(['365', defaut].includes(await taux.inputValue()), 'jamais écrasé après modification, ni 360 d\'un autre client');
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('admin 360 px : créer un sponsor ouvert, confirmer un jour, le voir sur la fiche', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase,
      { email: 'admin@test.dz', hash: '#/nouveau-sponsoring', titre: 'Nouveau sponsoring', viewport: { width: 360, height: 800 } });
    await page.locator('#form-sponsoring').waitFor();               // le formulaire « Date fixe » reste le défaut
    await page.locator('#btn-type-ouvert').click();
    const f = page.locator('#form-sponsor-ouvert');
    await f.waitFor();
    await controlesMiseEnPage(page);
    await f.locator('[data-champ="client"] [role="combobox"]').fill('alpha');
    await f.getByRole('option', { name: 'Client Alpha', exact: true }).click();
    await f.locator('input[name="debut"]').fill(J(-2));
    await f.locator('input[name="budget"]').fill('10');
    assert.equal(await f.locator('input[name="taux"]').evaluate((n) => n.readOnly), false, 'admin : taux modifiable');
    await f.locator('input[name="taux"]').fill('357');
    await page.locator('#apercu-ouvert').getByText('par jour ajoutés à la dette').waitFor();
    await page.locator('#apercu-ouvert').getByText('2 jour(s)').waitFor();
    // Sans « Exécuté par » : refusé, rien d'écrit
    await f.getByRole('button', { name: 'Démarrer le sponsor ouvert' }).click();
    await f.locator('[data-champ="executePar"] .champ-erreur').waitFor();
    assert.equal((await adminList('sponsorsOuverts')).length, 1);
    await f.locator('label.choix', { hasText: 'Douaa' }).click();
    await f.getByRole('button', { name: 'Démarrer le sponsor ouvert' }).click();
    // Début dans le passé → avertissement « rattrapage » à confirmer
    await dlg(page).locator('#liste-avertissements').getByText('jour(s) passés').waitFor();
    await dlg(page).getByRole('button', { name: 'Enregistrer quand même' }).click();
    await page.getByRole('heading', { level: 1, name: 'Sponsor ouvert' }).waitFor();
    await page.locator('#so-ligne-' + J(-1)).waitFor();
    await page.locator('#so-ligne-' + J(-2)).waitFor();
    assert.equal(await page.locator('#so-jours .ligne').count(), 2);
    const so = (await adminList('sponsorsOuverts')).find((x) => x.clientId === 'cli_a');
    assert.ok(so, 'sponsor créé');
    assert.equal(so.executePar, 'douaa');
    assert.equal((await adminGet('clients/cli_a')).soldeDzd, 7140, '2 × 10 $ × 357');
    await controlesMiseEnPage(page);

    // Confirmer la dépense réelle d'hier : 12 $
    await page.locator('#so-ligne-' + J(-1)).getByRole('button', { name: 'Confirmer' }).click();
    await dlg(page).locator('input[name="usd"]').fill('12');
    await dlg(page).getByRole('button', { name: 'Confirmer' }).click();
    await page.locator('#so-ligne-' + J(-1)).getByRole('button', { name: 'Modifier' }).waitFor();
    const ligne = await adminGet(`lignesSponsorOuvert/${so.id}_${J(-1)}`);
    assert.equal(ligne.statut, 'confirme');
    assert.equal(ligne.dzd, 4284);
    assert.equal((await adminGet('clients/cli_a')).soldeDzd, 3570 + 4284);
    await page.locator('#btn-so-budget').waitFor();
    await page.locator('#btn-so-arreter').waitFor();
    await controlesMiseEnPage(page);

    // Fiche client : carte « Sponsors ouverts » + ligne d'historique
    await page.evaluate(() => { location.hash = '#/clients/cli_a'; });
    await page.getByRole('heading', { level: 1, name: 'Fiche client' }).waitFor();
    await page.locator('#fiche-ouverts .carte-res-sous').getByText(/^Actif •/).waitFor();
    await page.locator(`#h-${so.id}`).getByText('Sponsor ouvert').waitFor();
    await controlesMiseEnPage(page);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('équipe 390 px : jours générés en arrière-plan, tâche « À faire », Tout sélectionner, filtre Ouverts', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/aujourdhui', titre: 'Aujourd’hui' });
    // Génération silencieuse à l'ouverture de session : 3 jours terminés (J-3, J-2, J-1)
    await attendre(async () => (await adminList('lignesSponsorOuvert')).filter((l) => l.sponsorId === 'so_seme0000000001').length === 3,
      { quoi: 'lignes générées en arrière-plan' });
    assert.equal((await adminGet('clients/cli_b')).soldeDzd, 3 * 1800, '3 × 5 $ × 360');
    await page.locator('#btn-actualiser').click();
    const tache = page.locator('#a-faire .ligne', { hasText: 'Sponsors ouverts à mettre à jour' });
    await tache.waitFor();
    await controlesMiseEnPage(page);
    await tache.getByRole('button', { name: 'Voir' }).click();
    await page.getByRole('heading', { level: 1, name: 'Confirmer les dépenses' }).waitFor();
    // « Autre montant » (dépense réelle saisie dans la liste, comme l'ancien CRM) : 6 $ au lieu de 5 $ → +360 DA
    await page.locator(`#confirmer-so_seme0000000001_${J(-3)}`).getByRole('button', { name: 'Autre montant' }).click();
    await dlg(page).locator('input[name="usd"]').fill('6');
    await dlg(page).getByRole('button', { name: 'Confirmer' }).click();
    await page.locator(`#confirmer-so_seme0000000001_${J(-3)}`).waitFor({ state: 'detached' });
    assert.equal((await adminGet('clients/cli_b')).soldeDzd, 3 * 1800 + 360);
    const bouton = page.locator('#btn-confirmer-selection');
    assert.equal(await bouton.isDisabled(), true);
    await page.locator('#btn-tout-selectionner').click();
    const n = await page.locator('input.ver-case').count();
    assert.equal(n, 3, '2 jours restants du sponsor semé + 1 jour du sponsor créé par l\'admin');
    await bouton.getByText(`(${n})`).waitFor();
    await controlesMiseEnPage(page);
    await bouton.click();
    await dlg(page).getByRole('button', { name: 'Confirmer' }).click();
    await page.getByText('Toutes les dépenses sont confirmées').waitFor();
    const estimees = (await adminList('lignesSponsorOuvert')).filter((l) => l.statut === 'estime');
    assert.equal(estimees.length, 0);
    assert.equal((await adminGet('clients/cli_b')).soldeDzd, 3 * 1800 + 360, 'confirmé au montant prévu : dette inchangée');

    // Clients › Ouverts
    await page.evaluate(() => { location.hash = '#/clients?filtre=ouverts'; });
    await page.locator('#sponsors-ouverts').waitFor();
    assert.equal(await page.locator('#sponsors-ouverts .carte-res').count(), 2, 'lot 22 : une carte résultat par sponsor ouvert');
    await controlesMiseEnPage(page);

    // Formulaire « Ouvert » côté équipe : taux proposé MODIFIABLE, changement tracé dans le journal (jamais le taux d'achat)
    await page.evaluate(() => { location.hash = '#/nouveau-sponsoring?type=ouvert'; });
    const fo = page.locator('#form-sponsor-ouvert');
    await fo.waitFor();
    const tauxEq = fo.locator('input[name="taux"]');
    assert.equal(await tauxEq.evaluate((x) => x.readOnly), false, 'équipe : taux modifiable');
    await controlesMiseEnPage(page);
    await fo.locator('[data-champ="client"] [role="combobox"]').fill('alpha');
    await fo.getByRole('option', { name: 'Client Alpha', exact: true }).click();
    await fo.locator('input[name="debut"]').fill(S.today);
    await fo.locator('input[name="budget"]').fill('10');
    await attendre(async () => (await tauxEq.inputValue()) === '357', { quoi: 'taux proposé 357 pour Alpha' });
    await tauxEq.fill('370');
    await fo.locator('label.choix', { hasText: 'Douaa' }).click();
    await fo.getByRole('button', { name: 'Démarrer le sponsor ouvert' }).click();
    const quandMeme = dlg(page).getByRole('button', { name: 'Enregistrer quand même' });
    const texteErreurs = async () => (await page.evaluate(() => [...document.querySelectorAll('.champ-erreur, dialog.modale')].map((n) => n.innerText).join(' | ')));
    await Promise.race([
      page.getByRole('heading', { level: 1, name: 'Sponsor ouvert' }).waitFor(),
      quandMeme.waitFor().then(() => quandMeme.click()),
    ]).catch(async (e) => { throw new Error(`${e.message} :: ${await texteErreurs()}`); });
    await page.getByRole('heading', { level: 1, name: 'Sponsor ouvert' }).waitFor();
    const nouveau = (await adminList('sponsorsOuverts')).filter((x) => x.clientId === 'cli_a').sort((a, b) => b.createdAt - a.createdAt)[0];
    assert.equal(nouveau.paliers[0].tauxVente, 370, 'taux saisi par l\'équipe enregistré');
    const trace = (await adminList('journal')).find((j) => j.action === 'sponsor_ouvert.creer' && j.refId === nouveau.id);
    assert.ok(trace, 'trace dans le journal');
    assert.equal(trace.uid, S.uids.douaa, 'qui a changé le taux');
    assert.equal(trace.details.tauxPropose, 357, 'ancienne valeur proposée');
    assert.equal(trace.details.taux, 370);
    assert.equal(trace.details.tauxModifie, true);
    assert.ok(!('tauxAchat' in trace.details), 'aucun taux d\'achat dans la trace');
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('admin : change le taux — globalité (lignes et dette suivent) puis jours à venir', async () => {
    const id = 'so_seme0000000001';
    const lignes = async () => (await adminList('lignesSponsorOuvert')).filter((l) => l.sponsorId === id);
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase,
      { email: 'admin@test.dz', hash: `#/sponsor-ouvert/${id}`, titre: 'Sponsor ouvert', viewport: { width: 360, height: 800 } });
    await attendre(async () => (await lignes()).length >= 3, { quoi: 'lignes générées' });
    const avant = await lignes();
    const dette = (await adminGet('clients/cli_b')).soldeDzd;
    await page.locator('#btn-so-taux').click();
    await dlg(page).locator('input[name="taux"]').fill('300');
    await dlg(page).locator('#so-taux-apercu').getByText('Variation du reste dû').waitFor();
    await dlg(page).getByRole('button', { name: 'Enregistrer' }).click();
    await page.locator('dialog.modale').waitFor({ state: 'detached' });
    const apres = await lignes();
    assert.ok(apres.every((l) => l.tauxVente === 300 && l.dzd === Math.round(l.usdCents * 3)));
    const delta = apres.reduce((t, l) => t + l.dzd, 0) - avant.reduce((t, l) => t + l.dzd, 0);
    assert.equal((await adminGet('clients/cli_b')).soldeDzd, dette + delta);
    await page.locator('#btn-so-taux').click();
    await dlg(page).locator('select[name="portee"]').selectOption('avenir');
    await dlg(page).locator('input[name="taux"]').fill('310');
    await dlg(page).locator('#so-taux-apercu').getByText('Par jour').waitFor();
    await dlg(page).getByRole('button', { name: 'Enregistrer' }).click();
    await page.locator('dialog.modale').waitFor({ state: 'detached' });
    const sp = await adminGet(`sponsorsOuverts/${id}`);
    assert.deepEqual(sp.paliers.map((p) => [p.tauxVente, p.du]), [[300, J(-3)], [310, J(1)]]);
    assert.ok((await lignes()).every((l) => l.tauxVente === 300), 'rien de facturé ne change');
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('équipe : « Modifier le budget » enregistre le nouveau palier', async () => {
    const id = 'so_seme0000000001';
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase,
      { email: 'douaa@test.dz', hash: `#/sponsor-ouvert/${id}`, titre: 'Sponsor ouvert', viewport: { width: 390, height: 800 } });
    const n = (await adminGet(`sponsorsOuverts/${id}`)).paliers.length;
    await page.locator('#btn-so-budget').click();
    await dlg(page).locator('input[name="budget"]').fill('7');
    await dlg(page).getByRole('button', { name: 'Enregistrer' }).click();
    await page.locator('dialog.modale').waitFor({ state: 'detached' });
    assert.equal((await adminGet(`sponsorsOuverts/${id}`)).paliers.length, n + 1);
    // Décision du 27/12 : l'équipe change aussi le taux
    await page.locator('#btn-so-taux').click();
    await dlg(page).locator('input[name="taux"]').fill('320');
    await dlg(page).locator('#so-taux-apercu').getByText('Variation du reste dû').waitFor();
    await dlg(page).getByRole('button', { name: 'Enregistrer' }).click();
    await page.locator('dialog.modale').waitFor({ state: 'detached' });
    const lignes = (await adminList('lignesSponsorOuvert')).filter((l) => l.sponsorId === id);
    assert.ok(lignes.every((l) => l.tauxVente === 320));
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('arabe : écran du sponsor ouvert lisible (rtl, aucune clé affichée)', async () => {
    const { id: _id, ...u } = await adminGet(`users/${S.uids.douaa}`);
    await adminSet(`users/${S.uids.douaa}`, { ...u, langue: 'ar' });
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase,
      { email: 'douaa@test.dz', hash: '#/sponsor-ouvert/so_seme0000000001', titre: 'سبونسور مفتوح', viewport: { width: 360, height: 800 } });
    assert.equal(await page.evaluate(() => document.documentElement.dir), 'rtl');
    await page.locator('#so-jours').waitFor();
    assert.equal(await page.locator('#so-jours .ligne').count(), 3);
    const fuite = await page.evaluate(() => (document.body.innerText.match(/\bso\.[a-z_.]+/) ?? [null])[0]);
    assert.equal(fuite, null);
    await controlesMiseEnPage(page);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });
});
