// =============================================================================
// tests/e2e/ui-remboursement-equipe.test.mjs — D61 : l'ÉQUIPE lit et crée les remboursements (« Rendre l'avance »), encaisse ;
// l'annulation reste admin seul ; alerte admin ; rapport de fin de service ; clôture de caisse juste ; fiche et relevé justes.
//   firebase emulators:exec --only firestore,auth --project demo-crm "node --test --test-concurrency=1 tests/e2e/ui-remboursement-equipe.test.mjs"
// Données inventées. 390 px.
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  SAUTER, playwright, adminSet, adminGet, adminList, viderEmulateurs, semerBase, serveurStatique, ouvrirEcran, nouvellePage, seConnecter,
  controlesMiseEnPage,
} from './lot-ui-c-outils.mjs';
import { ajouterJours, msDe } from '../../src/core/dates.js';

let S;
let urlBase;
let F;
const net = (s) => s.replace(/[\u2066-\u2069]/g, '').replace(/[\s\u00A0\u202F]+/g, ' ').trim();
const dlg = (page) => page.locator('dialog.modale').last();

async function semer() {
  S = await semerBase({ caisses: { liquideDzd: 100000, baridimobDzd: 200000, usdtCents: 20000 }, reglages: { heureFermeture: '23:58' } });
  const { now, today, meta, uids } = S;
  F = Math.max(now, msDe(today, '17:00'));
  const anc = { source: 'app', createdAt: now - 120_000, createdBy: uids.admin, updatedAt: now - 120_000, updatedBy: uids.admin };
  const il = (n) => ajouterJours(today, n);
  const client = (id, nom, solde, ouverture = 0) => adminSet(`clients/${id}`, {
    nom, nomRecherche: nom.toLowerCase(), telephone: '0555123456', telKey: '555123456', instagram: '', notes: '', studio: false, archive: false,
    soldeOuvertureDzd: ouverture, soldeDzd: solde, detteDepuis: solde > 0 ? il(-10) : null, creditMaxDzd: null, promesse: null, derniereRelance: null,
    source: 'app', ...meta,
  });
  // Client en avance de 10 000 DA (a payé 10 000, rien dû) : remboursé PAR L'ÉQUIPE dans ce test
  await client('cli_av', 'Client Avance', -10000);
  await adminSet('encaissements/enc_av', { clientId: 'cli_av', clientNom: 'Client Avance', date: il(-3), caisse: 'liquide', montantDzd: 10000, montantUsdCents: 0, operationId: null, note: '', ...anc });
  // Client déjà remboursé par l'admin AVANT le test (3 000 DA en liquide, aujourd'hui) : doit compter dans la clôture de caisse de l'employé
  await client('cli_old', 'Client Ancien', -2000);
  await adminSet('encaissements/enc_old', { clientId: 'cli_old', clientNom: 'Client Ancien', date: il(-2), caisse: 'liquide', montantDzd: 5000, montantUsdCents: 0, operationId: null, note: '', ...anc });
  await adminSet('remboursements/rmb_old', { clientId: 'cli_old', clientNom: 'Client Ancien', type: 'remboursement', date: today, caisse: 'liquide', montantDzd: 3000, motif: 'Demande du client', annuleId: null, ...anc });
  // Client qui doit 5 000 DA : l'employé encaisse
  await client('cli_dette', 'Client Dette', 5000, 5000); // dette reprise à l'ouverture : l'historique explique le solde
  // Théorique du liquide à F = 100 000 + 10 000 + 5 000 − 3 000 = 112 000
}

async function ouvrirHeure(navigateur, email, instant, hash = '#/aujourdhui') {
  const o = await nouvellePage(navigateur, urlBase, { width: 390, height: 844 }, { ongletAccueil: 'journee' });
  await o.contexte.clock.setFixedTime(instant);
  await o.aller(hash);
  await seConnecter(o.page, email);
  await o.page.locator('#app .coquille').waitFor();
  return o;
}

describe('D61 — remboursements par l\'équipe (navigateur + émulateurs)', { skip: SAUTER, timeout: 900_000 }, () => {
  let navigateur, serveur;
  before(async () => {
    await viderEmulateurs();
    await semer();
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  it('bug A : clôture de caisse par un compte équipe — le théorique contient le remboursement déjà fait (112 000, pas 115 000)', async () => {
    const o = await ouvrirHeure(navigateur, 'douaa@test.dz', F);
    const { page } = o;
    await page.locator('#cloture-16h-compter').click();
    const d = dlg(page);
    await d.getByLabel('Liquide compté (DA)').fill('112 000');
    await d.locator('#cloture-enregistrer').click();
    await page.locator('#cloture-resultat').waitFor();
    const res = net(await page.locator('#cloture-resultat').textContent());
    assert.match(res, /Compté 112 000 DA/);
    assert.doesNotMatch(res, /attendu 1|écart/i);
    const c = await adminGet(`comptagesCaisse/${S.today}_16h`);
    assert.deepEqual([c.montantDzd, c.theoriqueDzd, c.ecartDzd], [112000, null, null]);
    assert.deepEqual(o.erreurs, []);
    await o.contexte.close();
    // Le dirigeant, lui, voit l'attendu calculé à l'affichage : remboursement déjà retiré
    const a = await ouvrirHeure(navigateur, 'admin@test.dz', F);
    await a.page.locator('#cloture-16h-fait').waitFor();
    assert.match(net(await a.page.locator('#cloture-16h-fait').textContent()), /Compté 112 000 DA.*attendu 112 000 DA.*écart 0 DA/);
    await a.contexte.close();
  });

  it('équipe : « Rendre l\'avance » — motif obligatoire, plafond, aucun solde de caisse montré ; écriture + solde + journal', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/clients/cli_av', titre: 'Fiche client' });
    await page.locator('#fiche-solde').waitFor();
    const bouton = page.locator('#btn-rendre-avance');
    assert.ok((await bouton.boundingBox()).height >= 48, 'bouton ≥ 48 px');
    await controlesMiseEnPage(page);
    await bouton.click();
    await page.locator('#rb-avance').waitFor();
    assert.match(net(await page.locator('#rb-avance').textContent()), /Avance disponible : 10 000 DA/);
    await page.getByLabel('Motif (obligatoire)').waitFor();
    await controlesMiseEnPage(page);
    // sans motif : refusé, rien d'écrit
    await page.getByLabel('Montant rendu', { exact: false }).fill('4000');
    await dlg(page).getByRole('button', { name: 'Enregistrer le remboursement' }).click();
    await page.getByText('Ce champ est obligatoire', { exact: false }).first().waitFor();
    assert.equal((await adminList('remboursements')).filter((x) => x.clientId === 'cli_av').length, 0);
    // plafond
    await page.getByLabel('Motif (obligatoire)').fill('Client parti');
    await page.getByLabel('Montant rendu', { exact: false }).fill('10001');
    await dlg(page).getByRole('button', { name: 'Enregistrer le remboursement' }).click();
    await page.getByText('Le montant dépasse l’avance du client', { exact: false }).waitFor();
    assert.equal((await adminList('remboursements')).filter((x) => x.clientId === 'cli_av').length, 0);
    // valide : 4 000 en liquide
    await page.getByLabel('Montant rendu', { exact: false }).fill('4000');
    await dlg(page).getByRole('button', { name: 'Enregistrer le remboursement' }).click();
    await page.locator('.toast', { hasText: 'Avance rendue' }).waitFor();
    const l = (await adminList('remboursements')).filter((x) => x.clientId === 'cli_av');
    assert.equal(l.length, 1);
    const r = l[0];
    assert.deepEqual([r.type, r.caisse, r.montantDzd, r.motif, r.annuleId, r.source, r.createdBy], ['remboursement', 'liquide', 4000, 'Client parti', null, 'app', S.uids.douaa]);
    assert.equal((await adminGet('clients/cli_av')).soldeDzd, -6000);
    const jrn = (await adminList('journal')).filter((x) => x.action === 'remboursement.creer' && x.refId === r.id);
    assert.equal(jrn.length, 1);
    assert.equal(jrn[0].uid, S.uids.douaa);
    // fiche : solde 6 000, ligne d'historique SANS bouton Annuler, AUCUN bandeau « solde enregistré ≠ calcul » (bug B)
    await page.locator(`#h-${r.id}`).waitFor();
    assert.match(net(await page.locator(`#h-${r.id}`).textContent()), /Avance rendue \(Liquide\)/);
    assert.equal(await page.locator(`#h-${r.id}`).getByRole('button', { name: 'Annuler' }).count(), 0, 'annulation : admin seul');
    assert.match(net(await page.locator('#fiche-solde').textContent()), /6 000 DA/);
    assert.equal(await page.locator('#fiche-ecart').count(), 0, 'bug B : pas d\'écart de solde côté équipe');
    assert.equal(await page.locator('#fiche-avert-lecture').count(), 0);
    await controlesMiseEnPage(page);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('équipe : relevé imprimé juste (ligne « Avance rendue », solde final), l\'historique recharge avec le remboursement', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/clients/cli_av', titre: 'Fiche client' });
    await page.locator('#fiche-solde').waitFor();
    const det = page.locator('details.details', { has: page.locator('#btn-releve') });
    if (!(await det.evaluate((n) => n.open))) await det.locator('summary').click();
    await page.locator('#btn-releve').click();
    await dlg(page).getByRole('button', { name: 'Voir le relevé' }).click();
    await page.locator('#document-feuille').waitFor();
    const txt = net(await page.locator('#document-feuille').textContent());
    assert.match(txt, /Avance rendue — Client parti/);
    assert.match(txt, /Avance restante.*6 000 DA|6 000 DA/);
    assert.equal(net(await page.locator('#releve-solde-fin').textContent()).includes('6 000 DA'), true);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('équipe : ne peut PAS annuler un remboursement (application et règles) ; l\'assistante ne crée rien', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/clients/cli_av', titre: 'Fiche client' });
    await page.locator('#fiche-solde').waitFor();
    const original = (await adminList('remboursements')).find((x) => x.clientId === 'cli_av');
    const resultat = await page.evaluate(async (id) => {
      const m = await import('/src/data/metier.js');
      try { await m.annulerRemboursement(id, { motif: 'Tentative', date: new Date().toISOString().slice(0, 10) }); return 'ecrit'; } catch (e) { return e?.code ?? String(e); }
    }, original.id);
    assert.notEqual(resultat, 'ecrit');
    assert.equal((await adminList('remboursements')).filter((x) => x.type === 'annulation').length, 0, 'aucune annulation écrite par l\'équipe');
    assert.equal((await adminGet('clients/cli_av')).soldeDzd, -6000, 'avance inchangée');
    assert.deepEqual(erreurs.filter((e) => !/permission|Missing or insufficient|refus/i.test(e)), []);
    await contexte.close();
  });

  it('paiements : l\'équipe encaisse déjà (écriture au nom de l\'employé, solde mis à jour)', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/clients/cli_dette', titre: 'Fiche client' });
    await page.locator('#fiche-solde').waitFor();
    await page.locator('#btn-encaisser').click();
    await dlg(page).locator('input[name="encMontant"]').fill('2000');
    await dlg(page).getByRole('button', { name: 'Enregistrer le paiement' }).click();
    await page.getByText('Paiement enregistré', { exact: false }).first().waitFor();
    await page.locator('#fiche-solde').filter({ hasText: /3\s?000/ }).waitFor(); // fiche rechargée avant de chercher un écart
    const e = (await adminList('encaissements')).find((x) => x.clientId === 'cli_dette');
    assert.deepEqual([e.montantDzd, e.caisse, e.createdBy], [2000, 'liquide', S.uids.douaa]);
    assert.equal((await adminGet('clients/cli_dette')).soldeDzd, 3000);
    assert.equal(await page.locator('#fiche-ecart').count(), 0);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('équipe : « Mon encaissé » déduit les remboursements payés par ce compte (pas ceux des autres)', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/argent', titre: 'Argent' });
    await page.locator('#mon-encaisse').waitFor();
    // Aujourd'hui : +2 000 encaissés − 4 000 rendus par ce compte (le remboursement de 3 000 de l'admin ne compte pas)
    assert.match(net(await page.locator('#mon-enc-total').textContent()), /-2 000 DA.*remboursements déduits : 4 000 DA/);
    const r = (await adminList('remboursements')).find((x) => x.clientId === 'cli_av');
    assert.match(net(await page.locator(`#rmb-${r.id}`).textContent()), /Remboursement payé.*−4 000 DA|−4 000 DA.*Remboursement payé/);
    assert.equal(await page.locator('#rmb-rmb_old').count(), 0);
    assert.equal(await page.locator('#mon-enc-avert').count(), 0);
    await controlesMiseEnPage(page);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('rapport de fin de service de l\'employé : « rendu aux clients » + caisse attendue qui tombe juste (écart 0)', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/equipe/service', titre: 'Fin de service' });
    await page.locator('#form-service').waitFor();
    // Théorique du liquide : 100 000 + 10 000 + 5 000 + 2 000 − 3 000 (admin) − 4 000 (employé) = 110 000
    const recap = page.locator('#service-rendus');
    await recap.waitFor();
    assert.match(net(await recap.textContent()), /rendu aux clients aujourd’hui par vous : 4 000 DA \(1\)/i);
    assert.equal(await page.locator('#service-rendus-avert').count(), 0);
    await page.getByLabel('Liquide compté en caisse', { exact: false }).fill('110000');
    await page.locator('#details-passation summary').click();
    await page.getByLabel('Ce qui a été fait').fill('Journée normale, un remboursement.');
    await page.getByRole('button', { name: 'Envoyer le rapport' }).click();
    await page.locator('.toast', { hasText: 'Rapport envoyé' }).waitFor();
    const s = await adminGet(`services/${S.today}_douaa`);
    assert.deepEqual(s.rendusClients, { nb: 1, totalDzd: 4000, liquideDzd: 4000, baridimobDzd: 0 });
    assert.equal(s.caisseTheorique.liquideDzd, null, 'à l\'aveugle : aucun solde dans le rapport');
    assert.equal(s.ecart.liquideDzd, null);
    await page.locator('#rapport-' + `${S.today}_douaa`).waitFor();
    assert.match(net(await page.locator(`#rapport-${S.today}_douaa`).textContent()), /Rendu aux clients : 4 000 DA \(1\)/);
    await controlesMiseEnPage(page);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('alerte admin : une alerte « Remboursement saisi par Douaa » (id stable, visible admin, pas de doublon) ; l\'équipe ne la voit pas', async () => {
    const r = (await adminList('remboursements')).find((x) => x.clientId === 'cli_av');
    for (let i = 0; i < 2; i += 1) {
      const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/alertes', titre: 'Alertes et suivi' });
      await page.getByText('Remboursement saisi par Douaa', { exact: false }).first().waitFor();
      assert.deepEqual(erreurs, []);
      await contexte.close();
    }
    const alertes = (await adminList('alertes')).filter((a) => a.source === 'controle' && /Remboursement saisi/.test(a.titre));
    assert.equal(alertes.length, 1, 'une seule alerte, même après deux ouvertures');
    const a = alertes[0];
    assert.equal(a.id, `ctl_remboursement_equipe_${r.id}`);
    assert.deepEqual([a.visibilite, a.categorie, a.statut, a.niveau, a.lien?.id], ['admin', 'paiement', 'nouvelle', 'attention', 'cli_av']);
    assert.match(a.texte, /Client parti/);
    // le remboursement de l'admin lui-même (rmb_old) ne déclenche rien
    assert.equal((await adminList('alertes')).filter((x) => /rmb_old/.test(x.id)).length, 0);
    const { page, contexte } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/alertes', titre: 'Alertes et suivi' });
    assert.equal(await page.getByText('Remboursement saisi par Douaa', { exact: false }).count(), 0, 'alerte réservée à l\'admin');
    await contexte.close();
  });

  it('admin : peut toujours annuler le remboursement de l\'employé (écriture inverse, motif obligatoire)', async () => {
    const r = (await adminList('remboursements')).find((x) => x.clientId === 'cli_av' && x.type === 'remboursement');
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/clients/cli_av', titre: 'Fiche client' });
    await page.locator(`#h-${r.id}`).getByRole('button', { name: 'Annuler' }).click();
    await page.getByLabel('Motif de l’annulation', { exact: false }).fill('Saisi par erreur');
    await dlg(page).getByRole('button', { name: 'Annuler le remboursement' }).click();
    await page.locator('.toast', { hasText: 'Remboursement annulé' }).waitFor();
    assert.equal((await adminGet(`remboursements/ann_${r.id}`)).createdBy, S.uids.admin);
    assert.equal((await adminGet('clients/cli_av')).soldeDzd, -10000);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });
});
