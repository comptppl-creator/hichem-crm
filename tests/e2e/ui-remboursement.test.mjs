// =============================================================================
// tests/e2e/ui-remboursement.test.mjs — D51 : « Rendre l'avance », montant en lettres, bulletin de paie et reçu de salaire.
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/ui-remboursement.test.mjs"
// Données inventées. 390 px. Admin et équipe.
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  SAUTER, playwright, adminSet, adminGet, adminList, viderEmulateurs, semerBase, serveurStatique, ouvrirEcran, controlesMiseEnPage,
} from './lot-ui-c-outils.mjs';
import { ajouterJours } from '../../src/core/dates.js';
import { lignesCaisse, soldes, ouvertureDepuisReglages } from '../../src/core/ledger.js';
import { soldesClients } from '../../src/core/debts.js';

let S;
let urlBase;
const net = (s) => s.replace(/[\u2066-\u2069]/g, '').replace(/[\s\u00A0\u202F]+/g, ' ').trim();
const dlg = (page) => page.locator('dialog.modale').last();

async function semer() {
  S = await semerBase();
  const { now, today, meta } = S;
  const il = (n) => ajouterJours(today, n);
  const client = (id, nom, solde, extra = {}) => adminSet(`clients/${id}`, {
    nom, nomRecherche: nom.toLowerCase(), telephone: '0555123456', telKey: '555123456', instagram: '', notes: '', studio: false, archive: false,
    soldeOuvertureDzd: 0, soldeDzd: solde, detteDepuis: solde > 0 ? il(-10) : null, creditMaxDzd: null, promesse: null, derniereRelance: null,
    source: 'app', ...meta, ...extra,
  });
  const enc = (id, clientId, clientNom, montantDzd, date) => adminSet(`encaissements/${id}`, {
    clientId, clientNom, date, caisse: 'liquide', montantDzd, montantUsdCents: 0, operationId: null, note: '', source: 'app', ...meta,
  });
  // Client en avance : a payé 10 000 DA, rien dû
  await client('cli_av', 'Client Avance', -10000);
  await enc('enc_av', 'cli_av', 'Client Avance', 10000, il(-3));
  // Avance d'ouverture de 500 000 DA (aucune écriture de caisse) : sert à tester l'avertissement « caisse négative » (liquide = 100 000)
  await client('cli_gros', 'Client Gros', -500000, { soldeOuvertureDzd: -500000 });
  // Client dont un sponsoring est en problème et qui a une avance → « À décider »
  await client('cli_dec', 'Client Décision', -8000, { soldeOuvertureDzd: -8000 });
  await adminSet('operations/ope_dec', {
    clientId: 'cli_dec', clientNom: 'Client Décision', offreId: null, libelle: 'Pack en problème', plateforme: 'meta', comptePubId: null,
    prixDzd: 20000, budgetUsdCents: 7000, tauxAchat: 255, dureeJours: 7, date: il(-4), commandeLe: now, statut: 'probleme',
    executePar: 'douaa', enregistrePar: S.uids.admin, dateExecution: now, jourExecution: il(-4), verifiePar: null, verifieParUid: null,
    verifieLe: null, erreur: { motif: 'Compte refusé', le: now, parUid: S.uids.admin }, nbErreurs: 1, termineLe: null, stockUsd: true, note: '', source: 'app',
    createdAt: now, createdBy: S.uids.admin, updatedAt: now, updatedBy: S.uids.admin,
  });
  // Client pour le montant en lettres : a payé 12 500 DA sur 12 500 dus
  await client('cli_doc', 'Client Lettres', 0, { soldeOuvertureDzd: 12500 });
  await enc('enc_doc', 'cli_doc', 'Client Lettres', 12500, il(-1));
  // Paie : un employé inventé, salaire de base 45 000, une avance de 6 000 sur 3 mois, un paiement de 20 000
  const mois = today.slice(0, 7);
  await adminSet('employes/emp1', { nom: 'Employé Test', actif: true, chefId: null, objectifMensuel: 0, sansPrime: true, source: 'app', ...meta });
  await adminSet('contratsPaie/emp1', { salaireBaseDzd: 45000, source: 'app', ...meta });
  await adminSet('avancesSalaire/av_1', { employeId: 'emp1', montantDzd: 6000, mois: 3, debut: mois, actif: true, caisse: 'liquide', source: 'app', ...meta });
  await adminSet('depenses/dep_sal', {
    date: today, categorie: 'salaire', libelle: 'Salaire', caisse: 'liquide', montantDzd: 20000, montantUsdCents: 0, employeId: 'emp1', periode: mois,
    chargeFixeId: null, avanceId: null, note: '', source: 'app', ...meta,
  });
}

const reglerSaisie = async (page, { montant, caisse = 'liquide', motif = '' }) => {
  await page.getByLabel('Montant rendu', { exact: false }).fill(String(montant));
  await page.getByLabel('Caisse qui paie').selectOption(caisse);
  if (motif) await page.getByLabel('Motif (facultatif)').fill(motif);
};

describe('Remboursement d\'avance, montant en lettres, bulletin de paie (navigateur + émulateurs)', { skip: SAUTER, timeout: 900_000 }, () => {
  let navigateur, serveur;
  before(async () => {
    await viderEmulateurs();
    await semer();
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  it('admin : rendre une partie de l\'avance — écriture append-only, caisse et solde client recalculés, journal, historique', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/clients/cli_av', titre: 'Fiche client' });
    await page.locator('#fiche-solde').waitFor();
    const bouton = page.locator('#btn-rendre-avance');
    assert.ok((await bouton.boundingBox()).height >= 48, 'bouton ≥ 48 px');
    await controlesMiseEnPage(page);
    await bouton.click();
    await page.locator('#rb-avance').waitFor();
    assert.match(net(await page.locator('#rb-avance').textContent()), /Avance disponible : 10 000 DA/);
    // plafond : 10 001 refusé, rien d'écrit
    await reglerSaisie(page, { montant: 10001 });
    await dlg(page).getByRole('button', { name: 'Enregistrer le remboursement' }).click();
    await page.getByText('Le montant dépasse l’avance du client', { exact: false }).waitFor();
    assert.equal((await adminList('remboursements')).length, 0, 'aucune écriture si le plafond est dépassé');
    // montant valide
    await reglerSaisie(page, { montant: 4000, caisse: 'liquide', motif: 'Demande du client' });
    await dlg(page).getByRole('button', { name: 'Enregistrer le remboursement' }).click();
    await page.locator('.toast', { hasText: 'Avance rendue' }).waitFor();
    const l = await adminList('remboursements');
    assert.equal(l.length, 1);
    const r = l[0];
    assert.deepEqual([r.clientId, r.type, r.caisse, r.montantDzd, r.motif, r.annuleId, r.source, r.createdBy], ['cli_av', 'remboursement', 'liquide', 4000, 'Demande du client', null, 'app', S.uids.admin]);
    assert.match(r.date, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal((await adminGet('clients/cli_av')).soldeDzd, -6000, 'l\'avance diminue');
    const jrn = (await adminList('journal')).filter((x) => x.action === 'remboursement.creer');
    assert.equal(jrn.length, 1);
    assert.equal(jrn[0].refId, r.id);
    // la caisse a baissé de 4 000 (recalcul depuis les écritures)
    const toutes = { encaissements: await adminList('encaissements'), depenses: await adminList('depenses'), achatsUsd: [], mouvementsCaisse: [], operations: await adminList('operations') };
    const reglages = (await adminGet('settings/general')).caisses;
    const calc = (remb) => soldes(ouvertureDepuisReglages(reglages), lignesCaisse({ ...toutes, remboursements: remb }, { depuis: reglages.depuis }));
    assert.equal(calc(l).liquide - calc([]).liquide, -4000, 'la caisse liquide baisse de 4 000 DA');
    assert.equal(calc(l).baridimob, calc([]).baridimob);
    const caisses = toutes;
    // et le recalcul des soldes clients reste exact (aucun écart)
    const clients = await adminList('clients');
    const m = soldesClients(clients, caisses.operations, [], caisses.encaissements, [], l);
    assert.equal(m.get('cli_av'), -6000);
    // fiche : avance restante, ligne d'historique, aucun « écart de solde »
    await page.locator('#fiche-solde').getByText('6', { exact: false }).first().waitFor();
    assert.match(net(await page.locator('#fiche-solde').textContent()), /6 000 DA/);
    const ligne = page.locator(`#h-${r.id}`);
    await ligne.waitFor();
    assert.match(net(await ligne.textContent()), /Avance rendue \(Liquide\)/);
    assert.equal(await page.locator('#fiche-ecart').count(), 0, 'pas d\'écart de solde affiché');
    await controlesMiseEnPage(page);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('admin : annuler un remboursement = écriture inverse avec motif (rien n\'est supprimé), une seule fois', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/clients/cli_av', titre: 'Fiche client' });
    const original = (await adminList('remboursements'))[0];
    await page.locator(`#h-${original.id}`).waitFor();
    await page.locator(`#h-${original.id}`).getByRole('button', { name: 'Annuler' }).click();
    // motif obligatoire
    await dlg(page).getByRole('button', { name: 'Annuler le remboursement' }).click();
    assert.equal((await adminList('remboursements')).length, 1, 'motif manquant : rien d\'écrit');
    await page.getByLabel('Motif de l’annulation', { exact: false }).fill('Saisi par erreur');
    await dlg(page).getByRole('button', { name: 'Annuler le remboursement' }).click();
    await page.locator('.toast', { hasText: 'Remboursement annulé' }).waitFor();
    const l = await adminList('remboursements');
    assert.equal(l.length, 2, 'l\'original reste, une écriture inverse s\'ajoute');
    const a = l.find((x) => x.type === 'annulation');
    assert.equal(a.id, `ann_${original.id}`);
    assert.deepEqual([a.annuleId, a.montantDzd, a.caisse, a.motif, a.clientId], [original.id, 4000, 'liquide', 'Saisi par erreur', 'cli_av']);
    assert.deepEqual(await adminGet(`remboursements/${original.id}`), original, 'l\'écriture d\'origine n\'a pas changé');
    assert.equal((await adminGet('clients/cli_av')).soldeDzd, -10000, 'l\'avance est rétablie');
    assert.equal((await adminList('journal')).filter((x) => x.action === 'remboursement.annuler').length, 1);
    // plus de bouton « Annuler » sur la ligne annulée ni sur l'écriture inverse
    await page.locator(`#h-${original.id}`).waitFor();
    assert.equal(await page.locator(`#h-${original.id}`).getByRole('button', { name: 'Annuler' }).count(), 0);
    assert.equal(await page.locator(`#h-ann_${original.id}`).getByRole('button', { name: 'Annuler' }).count(), 0);
    assert.equal(await page.locator('#fiche-ecart').count(), 0);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('admin : avertissement « caisse négative » (annuler = rien d\'écrit, confirmer = écrit) ; mobile 390 px', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/clients/cli_gros', titre: 'Fiche client' });
    await page.locator('#btn-rendre-avance').click();
    await page.locator('#rb-avance').waitFor();
    await controlesMiseEnPage(page);
    await reglerSaisie(page, { montant: 150000, caisse: 'liquide' });   // la caisse liquide a 100 000 DA
    await dlg(page).getByRole('button', { name: 'Enregistrer le remboursement' }).click();
    await page.getByText('serait à', { exact: false }).waitFor();
    await dlg(page).getByRole('button', { name: 'Annuler' }).click();
    assert.equal((await adminList('remboursements')).filter((x) => x.clientId === 'cli_gros').length, 0, 'refus de l\'avertissement : rien d\'écrit');
    await dlg(page).getByRole('button', { name: 'Enregistrer le remboursement' }).click();
    await page.getByText('serait à', { exact: false }).waitFor();
    await dlg(page).getByRole('button', { name: 'Confirmer' }).click();
    await page.locator('.toast', { hasText: 'Avance rendue' }).waitFor();
    assert.equal((await adminGet('clients/cli_gros')).soldeDzd, -350000);
    assert.equal((await adminList('remboursements')).filter((x) => x.clientId === 'cli_gros').length, 1);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('admin : « À décider » propose « Rendre l\'avance » pour un sponsoring en problème dont le client est en avance', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/aujourdhui', titre: 'Aujourd’hui' });
    const ligne = page.locator('#decider-ope_dec');
    await ligne.waitFor();
    assert.match(net(await ligne.textContent()), /rembourser ou relancer/);
    const bouton = ligne.getByRole('button', { name: 'Rendre l’avance' });
    assert.ok((await bouton.boundingBox()).height >= 48);
    await bouton.click();
    await page.locator('#rb-avance').waitFor();
    assert.match(net(await page.locator('#rb-avance').textContent()), /Avance disponible : 8 000 DA/);
    await reglerSaisie(page, { montant: 8000, caisse: 'baridimob' });
    await dlg(page).getByRole('button', { name: 'Enregistrer le remboursement' }).click();
    await page.locator('.toast', { hasText: 'Avance rendue' }).waitFor();
    const r = (await adminList('remboursements')).find((x) => x.clientId === 'cli_dec');
    assert.deepEqual([r.caisse, r.montantDzd], ['baridimob', 8000]);
    assert.equal((await adminGet('clients/cli_dec')).soldeDzd, 0);
    await controlesMiseEnPage(page);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('équipe (D61) : voit le bouton et les lignes de remboursement (sans « Annuler » : admin seul), aucun bandeau d\'écart', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/clients/cli_gros', titre: 'Fiche client' });
    await page.locator('#fiche-solde').waitFor();
    assert.equal(await page.locator('#btn-rendre-avance').count(), 1);
    const lignes = page.locator('[id^="h-rmb_"]');
    await lignes.first().waitFor();
    assert.ok(await lignes.count() >= 1);
    assert.equal(await page.locator('[id^="h-rmb_"]').getByRole('button', { name: 'Annuler' }).count(), 0);
    assert.equal(await page.locator('#fiche-ecart').count(), 0);
    assert.equal((await adminList('remboursements')).length, 4, 'rien n\'a été écrit par la simple consultation');
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('historique : une avance rendue aujourd\'hui reste AU-DESSUS du solde de départ, soldes ligne à ligne justes', async () => {
    const { today, meta } = S;
    await adminSet('clients/cli_tri', {
      nom: 'Client Tri', nomRecherche: 'client tri', telephone: '', telKey: '', instagram: '', notes: '', studio: false, archive: false,
      soldeOuvertureDzd: 12000, soldeDzd: -3000, detteDepuis: null, creditMaxDzd: null, promesse: null, derniereRelance: null, source: 'app', ...meta,
    });
    for (const [id, montantDzd, n] of [['enc_t1', 5000, -2], ['enc_t2', 10000, -1]]) {
      await adminSet(`encaissements/${id}`, {
        clientId: 'cli_tri', clientNom: 'Client Tri', date: ajouterJours(today, n), caisse: 'liquide', montantDzd, montantUsdCents: 0,
        operationId: null, note: '', source: 'app', ...meta,
      });
    }
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/clients/cli_tri', titre: 'Fiche client' });
    await page.locator('#btn-rendre-avance').click();
    await reglerSaisie(page, { montant: 1000, motif: 'Demande du client' });
    await dlg(page).getByRole('button', { name: 'Enregistrer le remboursement' }).click();
    // les essais précédents ont vidé la caisse de test : l'avertissement « caisse négative » est normal
    await page.locator('dialog.modale').getByRole('button', { name: 'Confirmer' }).click();
    await page.locator('.toast', { hasText: 'Avance rendue' }).waitFor();
    const r = (await adminList('remboursements')).find((x) => x.clientId === 'cli_tri');
    await page.locator(`#h-${r.id}`).waitFor();
    const ids = await page.locator('[id^="h-"]').evaluateAll((l) => l.map((e) => e.id));
    assert.equal(ids[0], `h-${r.id}`, `l'avance rendue doit être en tête : ${ids.join(', ')}`);
    assert.match(net(await page.locator('#h-enc_t1').textContent()), /7 000 DA/);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('reçu et facture : montant en lettres, même montant que le total', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/clients/cli_doc', titre: 'Fiche client' });
    await page.locator('#fiche-solde').waitFor();
    const d = page.locator('details.details', { has: page.locator('#btn-releve') });
    if (!(await d.evaluate((n) => n.open))) await d.locator('summary').click();
    await page.locator('#doc-enc_doc').getByRole('button', { name: 'Reçu' }).click();
    await page.locator('#document-feuille').waitFor();
    assert.match(net(await page.locator('#document-montant').textContent()), /12 500 DA/);
    assert.equal(net(await page.locator('#document-lettres').textContent()), 'Arrêté le présent reçu à la somme de : douze mille cinq cents dinars algériens.');
    assert.match(net(await page.locator('#document-reste').textContent()), /0 DA/, 'les chiffres du reçu ne changent pas');
    await page.emulateMedia({ media: 'print' });
    assert.equal(await page.locator('#document-lettres').isVisible(), true);
    await page.emulateMedia({ media: 'screen' });
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('bulletin de paie (admin) : chiffres de la paie, montant en lettres, impression A4 ; reçu de salaire', async () => {
    const mois = S.today.slice(0, 7);
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/equipe/paie', titre: 'Paie de l’équipe' });
    await page.locator('#paie-emp1').waitFor();
    const netEcran = net(await page.locator('#paie-net-emp1 dd').textContent());
    assert.equal(netEcran, '43 000 DA', '45 000 − 2 000 de retenue d\'avance');
    const bouton = page.locator('#btn-bulletin-emp1');
    assert.ok((await bouton.boundingBox()).height >= 48);
    await bouton.click();
    const feuille = page.locator('#document-feuille');
    await feuille.waitFor();
    assert.match(net(await page.locator('#document-numero').textContent()), new RegExp(`^N° B-${mois.replace('-', '')}-[0-9A-Z]{4}$`));
    assert.match(net(await page.locator('#bulletin-employe').textContent()), /Employé : Employé Test/);
    assert.equal(await page.locator('#bulletin-poste').count(), 0, 'pas de dossier RH : aucune ligne « Poste »');
    // 390 px : le tableau du bulletin (2 colonnes) occupe toute la largeur de la feuille
    const largeurs = await page.evaluate(() => ({ f: document.querySelector('#document-feuille').clientWidth - 40, t: document.querySelector('#document-feuille .document-table').getBoundingClientRect().width }));
    assert.ok(largeurs.t >= largeurs.f - 2, `tableau du bulletin trop étroit : ${largeurs.t} < ${largeurs.f}`);
    const t = net(await feuille.textContent());
    for (const x of ['Salaire de base', '45 000 DA', 'Primes', 'Avances déduites', '− 2 000 DA', 'Net à payer', 'Signature de l’employé', 'Document confidentiel']) {
      assert.ok(t.includes(x), `le bulletin doit contenir « ${x} » : ${t}`);
    }
    assert.equal(net(await page.locator('#bulletin-net').textContent()).replace('Net à payer', '').trim(), netEcran, 'même net que l\'écran de paie');
    assert.equal(net(await page.locator('#bulletin-lettres').textContent()), 'Net à payer en lettres : quarante-trois mille dinars algériens.');
    assert.match(net(await page.locator('#bulletin-paye').textContent()), /20 000 DA/);
    assert.match(net(await page.locator('#bulletin-reste').textContent()), /23 000 DA/);
    await page.evaluate(() => { window.__imprime = 0; window.print = () => { window.__imprime += 1; }; });
    await page.locator('#btn-doc-imprimer').click();
    assert.equal(await page.evaluate(() => window.__imprime), 1);
    await page.emulateMedia({ media: 'print' });
    assert.equal(await feuille.isVisible(), true);
    assert.equal(await page.locator('#btn-doc-imprimer').isVisible(), false, 'boutons masqués à l\'impression');
    assert.equal(await page.locator('#app').isVisible(), false, 'application masquée à l\'impression');
    await page.emulateMedia({ media: 'screen' });
    await page.locator('#btn-doc-fermer').click();
    // reçu du paiement de 20 000 DA
    await page.locator('details.details', { hasText: 'Paiements du mois' }).locator('summary').click();
    await page.locator('#paiement-dep_sal').getByRole('button', { name: 'Reçu' }).click();
    await page.locator('#document-feuille').waitFor();
    assert.match(net(await page.locator('#document-numero').textContent()), /^N° P-\d{8}-[0-9A-Z]{4}$/);
    assert.match(net(await page.locator('#document-montant').textContent()), /20 000 DA/);
    assert.equal(net(await page.locator('#document-lettres').textContent()), 'Montant versé en lettres : vingt mille dinars algériens.');
    await page.keyboard.press('Escape');
    // poste renseigné dans le dossier RH : « Poste : … » sous « Employé », sur le bulletin ET sur le reçu
    await adminSet('dossiersRh/emp1', { employeId: 'emp1', poste: 'Responsable   médias', ...S.meta });
    await page.locator('#btn-bulletin-emp1').click();
    await page.locator('#bulletin-poste').waitFor();
    assert.equal(net(await page.locator('#bulletin-poste').textContent()), 'Poste : Responsable médias');
    await page.locator('#btn-doc-fermer').click();
    await page.locator('#paiement-dep_sal').getByRole('button', { name: 'Reçu' }).click();
    await page.locator('#bulletin-poste').waitFor();
    assert.equal(net(await page.locator('#bulletin-poste').textContent()), 'Poste : Responsable médias');
    await page.keyboard.press('Escape');
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('équipe : ne peut jamais ouvrir un bulletin (écran Paie refusé, garde du module même appelé à la main)', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/aujourdhui', titre: 'Aujourd’hui' });
    await page.evaluate(() => { location.hash = '#/equipe/paie'; });
    await page.getByText('Réservé au responsable').waitFor();
    assert.equal(await page.locator('#paie-zone, [id^="btn-bulletin-"]').count(), 0);
    const ouvert = await page.evaluate(async () => {
      const m = await import('/src/ui/bulletin-paie.js');
      const ctx = { session: { role: 'equipe' }, estAdmin: false, toast() {}, reglages: {} };
      const b = { numero: 'B-X', mois: '2026-12', entreprise: {}, employe: { nom: 'Autre' }, baseDzd: 1, primesDzd: 0, joursAbsence: 0, retenueAbsenceDzd: 0, retenueAvancesDzd: 0, brutDzd: 1, netDzd: 1, payeDzd: 0, resteDzd: 1, paiements: [] };
      const r = { numero: 'P-X', date: '2026-12-01', mois: '2026-12', entreprise: {}, employe: { nom: 'Autre' }, categorie: 'salaire', caisse: 'liquide', montantDzd: 1, note: '' };
      return [m.ouvrirBulletin(ctx, b), m.ouvrirRecuPaie(ctx, r), document.getElementById('document-imprimable') !== null];
    });
    assert.deepEqual(ouvert, [null, null, false], 'aucun document ne s\'ouvre pour un compte équipe');
    // les données de paie elles-mêmes sont refusées par les règles
    const refus = await page.evaluate(async () => {
      try { const m = await import('/src/data/repo.js'); await m.repos.contratsPaie.list(); return 'lu'; } catch (e) { return e?.code ?? 'refuse'; }
    });
    assert.notEqual(refus, 'lu');
    assert.deepEqual(erreurs.filter((e) => !/permission|Missing or insufficient/i.test(e)), []);
    await contexte.close();
  });
});
