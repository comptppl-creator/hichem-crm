// =============================================================================
// tests/e2e/ui-complements.test.mjs — Compléments : reçu / facture imprimable, relevé client, exports CSV,
// campagnes à renouveler, budgets par catégorie de dépense (Playwright + émulateurs Firestore/Auth).
//
// Lancement (depuis la racine) : npm run test:e2e   (ou, ce fichier SEUL, car les émulateurs sont vidés) :
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/ui-complements.test.mjs"
//
// Parcours réels : fiche client › Détails › « Reçu » (numéro dérivé et stable, en-tête de l'entreprise, reste dû,
// lien WhatsApp, impression @media print) ; « Relevé du compte » sur une période ; Réglages › Sauvegarde › exports CSV
// (BOM, « ; », injection de formule neutralisée) ; Clients › « À renouveler » → « Renouveler » → formulaire pré-rempli
// → créé ; une seule ligne « à faire » et toujours 5 chiffres à l'accueil ; Réglages › Budgets / Entreprise ;
// Argent › Dépensé : barres, alerte à 80 %, dépassement ; compte équipe (reçu oui, réglages non).
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {
  SAUTER, playwright, adminSet, adminGet, adminList, viderEmulateurs, semerBase, serveurStatique,
  capture, ouvrirEcran, controlesMiseEnPage,
} from './lot-ui-c-outils.mjs';
import { numeroDocument } from '../../src/core/documents.js';
import { ajouterJours } from '../../src/core/dates.js';

let S;
let urlBase;
const MARQUES = /[\s\u2066\u2069]+/g;
const net = (s) => String(s).replace(MARQUES, ' ').trim();

async function semer() {
  S = await semerBase({
    caisses: { liquideDzd: 100000, baridimobDzd: 200000, usdtCents: 20000 },
    reglages: {
      entreprise: { nom: 'Agence Test', telephone: '0770 00 00 00', adresse: 'Alger Centre' },
      budgetsDepenses: { transport: 5000, loyer: 100000, materiel: 1000 },
    },
  });
  const { now, today, meta, uids } = S;
  const il = (n) => ajouterJours(today, n);
  const client = (id, nom, soldeDzd, extra = {}) => adminSet(`clients/${id}`, {
    nom, nomRecherche: nom.toLowerCase(), telephone: '0555 12 34 56', telKey: '555123456', instagram: '', notes: '',
    studio: false, archive: false, soldeOuvertureDzd: 0, soldeDzd, detteDepuis: soldeDzd > 0 ? il(-9) : null,
    creditMaxDzd: null, promesse: null, derniereRelance: null, source: 'app', ...meta, ...extra,
  });
  await client('cli_a', 'Client Alpha', 20000);
  await client('cli_b', 'Client Beta', 15000);
  await client('cli_c', 'Client Gamma', 7000);
  await client('cli_inj', '=SOMME(1;1)', 0, { telephone: '+213 555 00 00 00', telKey: '555000000', notes: 'Il a dit "oui", puis\nnon' });
  await adminSet('offres/off_pack7', { nom: 'Pack 7 jours', prixDzd: 30000, budgetUsdCents: 10000, dureeJours: 7, actif: true, source: 'app', ...meta });
  const op = (id, clientId, clientNom, debut, extra = {}) => adminSet(`operations/${id}`, {
    clientId, clientNom, offreId: 'off_pack7', libelle: 'Pack 7 jours', plateforme: 'meta', comptePubId: null,
    prixDzd: 30000, budgetUsdCents: 10000, tauxAchat: 255, dureeJours: 7, date: debut, commandeLe: now - 9 * 86_400_000, statut: 'lance',
    executePar: 'douaa', enregistrePar: uids.admin, dateExecution: now - 9 * 86_400_000, jourExecution: debut, verifiePar: null,
    verifieParUid: null, verifieLe: null, erreur: null, nbErreurs: 0, termineLe: null, stockUsd: true, note: '', source: 'app',
    createdAt: now - 9 * 86_400_000, createdBy: uids.admin, updatedAt: now, updatedBy: uids.admin, ...extra,
  });
  await op('ope_ren', 'cli_a', 'Client Alpha', il(-9));          // dernier jour il y a 3 j : finie → à renouveler
  await op('ope_bientot', 'cli_b', 'Client Beta', il(-5));       // dernier jour demain → à renouveler
  await op('ope_encours', 'cli_c', 'Client Gamma', today);       // finit dans 6 j → pas encore
  await adminSet('encaissements/enc_a', {
    clientId: 'cli_a', clientNom: 'Client Alpha', date: il(-2), caisse: 'liquide', montantDzd: 10000, montantUsdCents: 0, operationId: null,
    note: '', source: 'app', ...meta, createdAt: now - 2 * 86_400_000,
  });
  const dep = (id, champs) => adminSet(`depenses/${id}`, {
    date: today, categorie: 'transport', libelle: '', caisse: 'liquide', montantDzd: 0, montantUsdCents: 0, employeId: null,
    periode: null, chargeFixeId: null, avanceId: null, note: '', source: 'app', ...meta, ...champs,
  });
  await dep('dep_t', { categorie: 'transport', libelle: 'Taxi', montantDzd: 4500 });      // 90 % de 5 000 → alerte
  await dep('dep_l', { categorie: 'loyer', libelle: 'Loyer', montantDzd: 20000 });        // 20 % → ok
  await dep('dep_m', { categorie: 'materiel', libelle: 'Trépied', montantDzd: 1500 });    // 150 % → dépassé
}

const dlg = (page) => page.locator('dialog.modale').last();
const ouvrirDetails = async (page) => {
  const d = page.locator('details.details', { has: page.locator('#btn-releve') });
  if (!(await d.evaluate((n) => n.open))) await d.locator('summary').click();
};

describe('Compléments : reçus, relevés, CSV, renouvellements, budgets (navigateur + émulateurs)', { skip: SAUTER, timeout: 600_000 }, () => {
  let navigateur, serveur;

  before(async () => {
    await viderEmulateurs();
    await semer();
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => {
    await navigateur?.close();
    serveur?.close();
  });

  it('reçu d\'un encaissement : en-tête, numéro stable, reste dû, WhatsApp, impression', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/clients/cli_a', titre: 'Fiche client' });
    await page.locator('#fiche-solde').waitFor();
    await ouvrirDetails(page);
    await capture(page, 'cp-01-fiche-details');
    await controlesMiseEnPage(page);
    await page.locator('#doc-enc_a').getByRole('button', { name: 'Reçu' }).click();
    const feuille = page.locator('#document-feuille');
    await feuille.waitFor();
    const attendu = numeroDocument('encaissement', { id: 'enc_a', date: ajouterJours(S.today, -2) });
    assert.match(attendu, /^R-\d{8}-[0-9A-Z]{4}$/);
    assert.equal(net(await page.locator('#document-numero').textContent()), `N° ${attendu}`);
    const texteFeuille = net(await feuille.textContent());
    for (const x of ['Agence Test', '0770 00 00 00', 'Alger Centre', 'Reçu de paiement', 'Client : Client Alpha', 'Paiement reçu (Liquide)']) {
      assert.ok(texteFeuille.includes(x), `la feuille doit contenir « ${x} » : ${texteFeuille}`);
    }
    assert.match(net(await page.locator('#document-montant').textContent()), /10[\s\u00A0]000 DA/);
    // reste dû APRÈS ce paiement : 30 000 − 10 000
    assert.match(net(await page.locator('#document-reste').textContent()), /Reste dû 20[\s\u00A0]000 DA/);
    // WhatsApp : numéro algérien normalisé, message court contenant le numéro du reçu
    const lien = await page.locator('#btn-doc-whatsapp').getAttribute('href');
    assert.ok(lien.startsWith('https://wa.me/213555123456?text='), lien);
    const message = decodeURIComponent(lien.split('?text=')[1]);
    assert.ok(message.includes(attendu) && message.includes('Client Alpha') && message.includes('Agence Test'), message);
    assert.ok(message.length < 300, 'message court');
    // Impression : window.print appelé ; en média « print » seule la feuille reste visible
    await page.evaluate(() => { window.__imprime = 0; window.print = () => { window.__imprime += 1; }; });
    await page.locator('#btn-doc-imprimer').click();
    assert.equal(await page.evaluate(() => window.__imprime), 1);
    await capture(page, 'cp-02-recu');
    await page.emulateMedia({ media: 'print' });
    assert.equal(await feuille.isVisible(), true);
    assert.equal(await page.locator('#btn-doc-imprimer').isVisible(), false, 'barre de boutons masquée à l\'impression');
    assert.equal(await page.locator('#app').isVisible(), false, 'application masquée à l\'impression');
    await capture(page, 'cp-03-recu-impression');
    await page.emulateMedia({ media: 'screen' });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true, 'pas de défilement horizontal');
    // Fermer, rouvrir : même numéro (dérivé, jamais aléatoire)
    await page.locator('#btn-doc-fermer').click();
    assert.equal(await page.locator('#document-imprimable').count(), 0);
    await page.locator('#doc-enc_a').getByRole('button', { name: 'Reçu' }).click();
    assert.equal(net(await page.locator('#document-numero').textContent()), `N° ${attendu}`);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#document-imprimable').count(), 0, 'Échap ferme le document');
    // Facture d'un sponsoring
    await page.locator('#doc-ope_ren').getByRole('button', { name: 'Reçu' }).click();
    const f2 = net(await page.locator('#document-feuille').textContent());
    assert.ok(f2.includes('Facture') && f2.includes('Pack 7 jours') && /30[\s\u00A0]000 DA/.test(f2), f2);
    assert.match(net(await page.locator('#document-numero').textContent()), /^N° F-\d{8}-[0-9A-Z]{4}$/);
    assert.match(net(await page.locator('#document-reste').textContent()), /Reste dû 30[\s\u00A0]000 DA/);
    await page.locator('#btn-doc-fermer').click();
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('relevé du client : période au choix, solde de début et de fin', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/clients/cli_a', titre: 'Fiche client' });
    await ouvrirDetails(page);
    await page.locator('#btn-releve').click();
    // Tout l'historique
    await dlg(page).getByRole('button', { name: 'Voir le relevé' }).click();
    await page.locator('#document-feuille').waitFor();
    assert.match(net(await page.locator('#document-feuille').textContent()), /Relevé de compte/);
    assert.match(net(await page.locator('#releve-solde-fin').textContent()), /Reste dû à la fin 20[\s\u00A0]000 DA/);
    assert.match(net(await page.locator('#releve-solde-debut').textContent()), /Solde au début 0 DA/);
    assert.equal(await page.locator('.document-table tbody tr').count(), 2);   // sponsoring + paiement
    // BUG F : à 390 px, la date reste sur UNE ligne et l'opération ne s'écrase pas (le tableau défile à l'horizontale)
    const dim = await page.evaluate(() => {
      const td = (i) => document.querySelectorAll('.document-table tbody tr')[0].children[i].getBoundingClientRect();
      return { vw: innerWidth, dateH: td(0).height, opW: td(1).width, ecranW: document.querySelector('.document-ecran').scrollWidth };
    });
    assert.ok(dim.dateH < 48, `Date sur une ligne (${dim.dateH}px)`);
    assert.ok(dim.opW >= 120, `colonne Opération lisible (${dim.opW}px)`);
    assert.ok(dim.ecranW <= dim.vw, 'la page ne déborde pas : seul le tableau défile');
    await capture(page, 'cp-04-releve');
    // À l'impression aussi la date reste entière (elle se coupait en « 202 / 6 » sur les relevés A4)
    await page.emulateMedia({ media: 'print' });
    assert.equal(await page.locator('.document-table tbody td').first().evaluate((n) => getComputedStyle(n).whiteSpace), 'nowrap');
    await page.emulateMedia({ media: 'screen' });
    await page.locator('#btn-doc-fermer').click();
    // Depuis avant-hier : le sponsoring (il y a 9 j) devient le solde de début
    await page.locator('#btn-releve').click();
    await dlg(page).locator('input[name="du"]').fill(ajouterJours(S.today, -3));
    await dlg(page).getByRole('button', { name: 'Voir le relevé' }).click();
    await page.locator('#document-feuille').waitFor();
    assert.match(net(await page.locator('#releve-solde-debut').textContent()), /Solde au début 30[\s\u00A0]000 DA/);
    assert.equal(await page.locator('.document-table tbody tr').count(), 1);
    assert.match(net(await page.locator('#releve-solde-fin').textContent()), /20[\s\u00A0]000 DA/);
    assert.match(net(await page.locator('#document-periode').textContent()), /^Période : \d\d\/\d\d\/\d{4} → \d\d\/\d\d\/\d{4}$/);
    await page.locator('#btn-doc-fermer').click();
    // Début après la fin : refusé
    await page.locator('#btn-releve').click();
    await dlg(page).locator('input[name="du"]').fill(S.today);
    await dlg(page).locator('input[name="au"]').fill(ajouterJours(S.today, -5));
    await dlg(page).getByRole('button', { name: 'Voir le relevé' }).click();
    await dlg(page).locator('.champ-erreur:not([hidden])').first().waitFor();
    assert.equal(await page.locator('#document-imprimable').count(), 0);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('exports CSV : BOM, séparateur « ; », guillemets, formule neutralisée', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/reglages/sauvegarde', titre: 'Sauvegarde' });
    await page.locator('#carte-export-csv').waitFor();
    await capture(page, 'cp-05-export');
    await controlesMiseEnPage(page);
    // Un téléchargement à la fois : on attend la fin du toast précédent, et on retente une fois si le navigateur
    // (chargé par les autres suites) a laissé passer l'événement.
    const telecharger = async (id) => {
      await page.locator('#toasts .toast').first().waitFor({ state: 'detached', timeout: 15_000 }).catch(() => {});
      for (let essai = 1; ; essai += 1) {
        try {
          const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 12_000 }), page.locator(id).click()]);
          return { nom: dl.suggestedFilename(), buf: await fs.readFile(await dl.path()) };
        } catch (e) { if (essai >= 3) throw e; }
      }
    };
    const clients = await telecharger('#btn-export-clients');
    assert.equal(clients.nom, `hichem-clients-${S.today}.csv`);
    assert.deepEqual([...clients.buf.subarray(0, 3)], [0xEF, 0xBB, 0xBF], 'BOM UTF-8');
    const t = clients.buf.toString('utf8').slice(1);
    assert.ok(t.startsWith('Nom;Téléphone;Instagram;Type;Solde (DA);'), t.slice(0, 80));
    assert.ok(t.includes('\r\n'));
    assert.ok(t.includes(`'=SOMME(1;1);`) || t.includes(`"'=SOMME(1;1)";`) || t.includes(`'=SOMME(1`), 'formule neutralisée par une apostrophe');
    assert.ok(!/(^|\r\n)=/.test(t), 'aucune cellule ne commence par =');
    assert.ok(t.includes(`'+213 555 00 00 00`), 'téléphone en +213 protégé');
    assert.ok(t.includes('"Il a dit ""oui"", puis\nnon"'), 'guillemets doublés, retour ligne conservé');
    assert.ok(t.includes('Client Alpha;0555 12 34 56;;normal;20000;'), t);
    const enc = (await telecharger('#btn-export-encaissements')).buf.toString('utf8').slice(1).split('\r\n');
    assert.equal(enc[0], 'Date;Client;Caisse;Montant (DA);Montant (cents USD);Note');
    assert.equal(enc[1], `${ajouterJours(S.today, -2)};Client Alpha;liquide;10000;0;`);
    const dep = (await telecharger('#btn-export-depenses')).buf.toString('utf8').slice(1).split('\r\n');
    assert.equal(dep.length, 5, 'en-tête + 3 dépenses + ligne vide finale');
    assert.ok(dep.includes(`${S.today};transport;Taxi;liquide;4500;0;`));
    const ops = (await telecharger('#btn-export-operations')).buf.toString('utf8').slice(1).split('\r\n');
    assert.equal(ops.length, 5);
    assert.ok(ops.some((l) => l.includes('Client Alpha;Pack 7 jours;meta;30000;10000;255;7;lance;douaa;')));
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('accueil : UNE ligne « à renouveler », toujours 5 chiffres, lien vers le filtre', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/aujourdhui', titre: 'Aujourd’hui' });
    await page.locator('#a-faire').waitFor();
    assert.equal(await page.locator('.grille-chiffres .chiffre').count(), 5, 'jamais plus de 5 chiffres');
    await page.locator('#afaire-page-2').click(); // 8 tâches, 6 par page : la ligne récapitulative est en page 2
    const lignes = page.locator('#a-faire .ligne', { hasText: 'Campagnes à renouveler' });
    assert.equal(await lignes.count(), 1);
    assert.match(net(await lignes.first().textContent()), /Campagnes à renouveler : 2/);
    assert.equal(await page.locator('.menu-lien').count(), 6, 'six entrées de menu');
    await capture(page, 'cp-06-accueil');
    await lignes.first().getByRole('button', { name: 'Voir' }).click();
    await page.getByRole('heading', { level: 1, name: 'Clients' }).waitFor();
    assert.ok(page.url().includes('filtre=renouveler'));
    await page.locator('#a-renouveler').waitFor();
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('Clients › À renouveler › Renouveler : formulaire pré-rempli, création, la ligne disparaît', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/clients', titre: 'Clients' });
    await page.locator('#client-cli_a').waitFor();
    await page.locator('#filtre-renouveler').click();
    await page.locator('#a-renouveler').waitFor();
    await page.locator('#renouveler-ope_ren').waitFor();
    await page.locator('#renouveler-ope_bientot').waitFor();
    assert.equal(await page.locator('#renouveler-ope_encours').count(), 0, 'campagne qui finit dans 6 jours : pas encore');
    assert.match(net(await page.locator('#renouveler-ope_ren').textContent()), /finie depuis 3 j/);
    assert.match(net(await page.locator('#renouveler-ope_bientot').textContent()), /finit dans 1 j/);
    await capture(page, 'cp-07-a-renouveler');
    await controlesMiseEnPage(page);
    await page.locator('#renouveler-ope_ren').getByRole('button', { name: 'Renouveler' }).click();
    const f = page.locator('#form-sponsoring');
    await f.waitFor();
    assert.equal(await f.locator('input[name="client"]').inputValue(), 'cli_a');
    assert.equal(await f.locator('select[name="offre"]').inputValue(), 'off_pack7');
    assert.equal(await f.locator('input[name="prix"]').inputValue(), '30000');
    assert.equal(await f.locator('input[name="budget"]').inputValue(), '100');
    assert.equal(await f.locator('input[name="duree"]').inputValue(), '7');
    assert.equal(await f.locator('select[name="plateforme"]').inputValue(), 'meta');
    assert.equal(await f.locator('input[type="radio"]:checked').count(), 0, '« Exécuté par » reste à choisir');
    await page.locator('#renouvellement-info').waitFor();
    await capture(page, 'cp-08-renouvellement-prerempli');
    await f.getByRole('button', { name: 'Enregistrer le sponsoring' }).click();
    await f.getByText('Choisissez qui a fait le travail.').waitFor();
    await f.locator('label.choix', { hasText: 'Ryma' }).click();
    await f.getByRole('button', { name: 'Enregistrer le sponsoring' }).click();
    await page.getByRole('heading', { level: 1, name: 'Fiche client' }).waitFor();
    const ops = await adminList('operations');
    const nouvelle = ops.find((o) => o.id !== 'ope_ren' && o.clientId === 'cli_a');
    assert.ok(nouvelle, 'nouveau sponsoring créé');
    assert.deepEqual([nouvelle.statut, nouvelle.prixDzd, nouvelle.budgetUsdCents, nouvelle.dureeJours, nouvelle.offreId, nouvelle.executePar],
      ['en_attente', 30000, 10000, 7, 'off_pack7', 'ryma']);
    assert.equal((await adminGet('clients/cli_a')).soldeDzd, 50000);
    // Déjà renouvelée : plus dans la liste ; l'autre y reste
    await page.goto(`${urlBase}/index.html?emu#/clients?filtre=renouveler`);
    await page.locator('#a-renouveler').waitFor();
    await page.locator('#renouveler-ope_bientot').waitFor();
    assert.equal(await page.locator('#renouveler-ope_ren').count(), 0);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('Réglages › Budgets et Entreprise, puis Argent › Dépensé : barres, alerte à 80 %, dépassement', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/argent/depenses', titre: 'Argent' });
    await page.locator('#dep-budgets').waitFor();
    const etat = (c) => page.locator(`#budget-${c}`).getAttribute('data-etat');
    assert.equal(await etat('transport'), 'alerte');
    assert.equal(await etat('loyer'), 'ok');
    assert.equal(await etat('materiel'), 'depasse');
    assert.equal(await page.locator('#budget-pub_interne').count(), 0, 'pas de plafond : pas de barre');
    assert.equal(await page.locator('#budget-transport [role="progressbar"]').getAttribute('aria-valuenow'), '90');
    assert.match(net(await page.locator('#budget-transport').textContent()), /Attention : 90 %/);
    assert.match(net(await page.locator('#budget-materiel').textContent()), /Dépassé.*dépassé de 500 DA/);
    assert.match(net(await page.locator('#budget-alerte').textContent()), /2 catégorie/);
    await capture(page, 'cp-09-budgets');
    await controlesMiseEnPage(page);

    // Réglages › Budgets : valeur illisible refusée, puis plafond transport → 4 000 (4 500 dépensés = dépassé)
    await page.goto(`${urlBase}/index.html?emu#/reglages/budgets`);
    await page.locator('#form-budgets').waitFor();
    await page.locator('#form-budgets input[name="transport"]').fill('abc');
    await page.locator('#form-budgets button[type="submit"]').click();
    await page.locator('#form-budgets .champ-erreur:not([hidden])').first().waitFor();
    assert.equal((await adminGet('settings/general')).budgetsDepenses.transport, 5000, 'rien d\'écrit');
    await capture(page, 'cp-10-reglages-budgets');
    await page.locator('#form-budgets input[name="transport"]').fill('4000');
    await page.locator('#form-budgets input[name="materiel"]').fill('');
    await page.locator('#form-budgets button[type="submit"]').click();
    for (let i = 0; i < 40; i += 1) {
      const r = await adminGet('settings/general');
      if (r.budgetsDepenses.transport === 4000) break;
      await new Promise((ok) => setTimeout(ok, 150));
    }
    const reg = await adminGet('settings/general');
    assert.deepEqual([reg.budgetsDepenses.transport, reg.budgetsDepenses.materiel, reg.budgetsDepenses.loyer], [4000, 0, 100000]);
    // Réglages › Entreprise : nouveau nom sur les documents
    await page.goto(`${urlBase}/index.html?emu#/reglages/entreprise`);
    await page.locator('#form-entreprise').waitFor();
    await page.locator('#form-entreprise input[name="nom"]').fill('Agence Neuve');
    await page.locator('#form-entreprise button[type="submit"]').click();
    for (let i = 0; i < 40; i += 1) {
      if ((await adminGet('settings/general')).entreprise.nom === 'Agence Neuve') break;
      await new Promise((ok) => setTimeout(ok, 150));
    }
    assert.equal((await adminGet('settings/general')).entreprise.nom, 'Agence Neuve');
    await page.goto(`${urlBase}/index.html?emu#/argent/depenses`);
    await page.locator('#dep-budgets').waitFor();
    assert.equal(await etat('transport'), 'depasse');
    assert.equal(await page.locator('#budget-materiel').count(), 0, 'plafond remis à 0 : barre retirée');
    await page.goto(`${urlBase}/index.html?emu#/clients/cli_a`);
    await page.locator('#fiche-solde').waitFor();
    await ouvrirDetails(page);
    await page.locator('#doc-enc_a').getByRole('button', { name: 'Reçu' }).click();
    assert.ok(net(await page.locator('#document-feuille').textContent()).includes('Agence Neuve'));
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('compte équipe : reçu et relevé oui, réglages (budgets, exports) réservés', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/clients/cli_b', titre: 'Fiche client' });
    await page.locator('#fiche-solde').waitFor();
    await ouvrirDetails(page);
    await page.locator('#doc-ope_bientot').getByRole('button', { name: 'Reçu' }).click();
    await page.locator('#document-feuille').waitFor();
    await page.locator('#btn-doc-fermer').click();
    // Argent › Dépensé : l'équipe ne voit que SES dépenses, sans les budgets de la société (D21)
    await page.goto(`${urlBase}/index.html?emu#/argent/depenses`);
    await page.locator('#onglet-depenses-contenu').waitFor();
    await page.locator('#dep-mes-aide').waitFor();
    assert.equal(await page.locator('#dep-budgets').count(), 0);
    await page.goto(`${urlBase}/index.html?emu#/reglages/budgets`);
    await page.getByText('Réservé').first().waitFor();
    assert.equal(await page.locator('#form-budgets').count(), 0);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });
});
