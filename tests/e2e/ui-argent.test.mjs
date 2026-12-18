// =============================================================================
// tests/e2e/ui-argent.test.mjs — Écran « Argent » dans un vrai navigateur (Playwright + émulateurs).
//
// Lancement (depuis la racine ; ports libres via un fichier de config temporaire si 8080/9099 sont pris) :
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/ui-argent.test.mjs"
// Variables facultatives : CAPTURES_DIR (captures), UI_DEBUG=1. Lancer ce fichier SEUL (les émulateurs sont vidés).
//
// Parcours réels (admin puis équipe) : soldes des caisses = core/ledger sur les documents réels ;
// reçu (valeurs interdites : vide, 0, négatif, NaN) → annulation ; dépense, charges fixes (idempotentes) ;
// achat USD (taux impossible refusé, taux inhabituel à confirmer, taux moyen) ; comptage avec écart →
// ajustement ; transfert ; solde négatif → alerte ; résultat du mois = core/resultat ; nouveau départ →
// verrou de date ; compte équipe (onglets, soldes, paie, annulation masqués) ; arabe ; 360 px ; ordinateur.
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  SAUTER, playwright, jourAlger, adminSet, adminGet, adminList, viderEmulateurs, semerBase, serveurStatique,
  capture, ouvrirEcran, controlesMiseEnPage,
} from './lot-ui-c-outils.mjs';
import { formatDzd, formatUsd, formatTaux } from '../../src/core/money.js';
import { lignesCaisse, ouvertureDepuisReglages, soldes as calculerSoldes } from '../../src/core/ledger.js';
import { resultatPeriode } from '../../src/core/resultat.js';
import { bornesMois, decalerMois, ajouterJours } from '../../src/core/dates.js';

// ---------------------------------------------------------------------------
// Données de départ
// ---------------------------------------------------------------------------
let S;            // { uids, now, today, depuis, meta }
let urlBase;

async function semerArgent() {
  S = await semerBase({ caisses: { liquideDzd: 100000, baridimobDzd: 200000, usdtCents: 20000 } });
  const { now, today, meta } = S;
  const mois = today.slice(0, 7);
  const client = (id, nom, soldeDzd) => adminSet(`clients/${id}`, {
    nom, nomRecherche: nom.toLowerCase(), telephone: '0555123456', telKey: '555123456', instagram: '', notes: '',
    studio: false, archive: false, soldeOuvertureDzd: 0, soldeDzd, detteDepuis: soldeDzd > 0 ? today : null,
    creditMaxDzd: null, promesse: null, derniereRelance: null, source: 'app', ...meta,
  });
  await client('cli_a', 'Client Alpha', 60000);
  await client('cli_xss', '<img src=x onerror="window.__xss=1">', 1000);
  const enc = (id, clientId, clientNom, caisse, montantDzd) => adminSet(`encaissements/${id}`, {
    clientId, clientNom, date: today, caisse, montantDzd, montantUsdCents: 0, operationId: null, note: '', source: 'app', ...meta,
  });
  await enc('enc_seed', 'cli_a', 'Client Alpha', 'liquide', 12000);
  await enc('enc_xss', 'cli_xss', '<img src=x onerror="window.__xss=1">', 'baridimob', 1000);
  const dep = (id, champs) => adminSet(`depenses/${id}`, {
    date: today, categorie: 'transport', libelle: '', caisse: 'liquide', montantDzd: 0, montantUsdCents: 0, employeId: null,
    periode: null, chargeFixeId: null, avanceId: null, note: '', source: 'app', ...meta, ...champs,
  });
  await dep('dep_seed', { libelle: 'Taxi', montantDzd: 3000 });
  await dep('dep_paie', { categorie: 'salaire', libelle: 'Salaire Douaa', caisse: 'baridimob', montantDzd: 40000, employeId: 'douaa', periode: mois });
  await adminSet('achatsUsd/ach_seed', { date: today, usdCents: 10000, taux: 250, totalDzd: 25000, caisseDzd: 'baridimob', fournisseur: 'Ali', source: 'app', ...meta });
  await adminSet('operations/ope_lancee', {
    clientId: 'cli_a', clientNom: 'Client Alpha', offreId: null, libelle: 'Offre 7 jours', plateforme: 'meta', comptePubId: null,
    prixDzd: 30000, budgetUsdCents: 10000, tauxAchat: 255, dureeJours: 7, date: today, commandeLe: now - 3_600_000, statut: 'lance',
    executePar: 'douaa', enregistrePar: S.uids.admin, dateExecution: now - 1_800_000, jourExecution: today, verifiePar: null,
    verifieParUid: null, verifieLe: null, erreur: null, nbErreurs: 0, termineLe: null, stockUsd: true, note: '', source: 'app',
    createdAt: now - 3_600_000, createdBy: S.uids.admin, updatedAt: now - 3_600_000, updatedBy: S.uids.admin,
  });
  await adminSet('chargesFixes/cf_loyer', { libelle: 'Loyer bureau', categorie: 'loyer', caisse: 'liquide', montantDzd: 40000, jour: 5, actif: true, ...meta });
}

/** Soldes attendus selon core/ledger sur les documents RÉELS de l'émulateur. */
async function soldesReels() {
  const [encaissements, depenses, achatsUsd, mouvementsCaisse, operations, reglages] = await Promise.all([
    adminList('encaissements'), adminList('depenses'), adminList('achatsUsd'), adminList('mouvementsCaisse'),
    adminList('operations'), adminGet('settings/general'),
  ]);
  const lignes = lignesCaisse({ encaissements, depenses, achatsUsd, mouvementsCaisse, operations }, { depuis: reglages.caisses.depuis });
  return calculerSoldes(ouvertureDepuisReglages(reglages.caisses), lignes);
}

// ---------------------------------------------------------------------------
// Aides de test
// ---------------------------------------------------------------------------
const viderToasts = (page) => page.evaluate(() => document.getElementById('toasts')?.replaceChildren());
const toastVisible = (page, texte) => page.locator('#toasts .toast', { hasText: texte }).first().waitFor();

async function remplir(page, formSel, valeurs) {
  for (const [nom, val] of Object.entries(valeurs)) {
    const loc = page.locator(`${formSel} [name="${nom}"]`);
    const balise = await loc.evaluate((n) => (n.type === 'hidden' ? 'COMBO' : n.tagName));
    if (balise === 'COMBO') {                         // champ « Client » unique : taper le nom puis toucher l'option
      const nomClient = (await adminGet(`clients/${val}`)).nom;
      const zone = page.locator(`${formSel} [data-champ="${nom}"]`);
      await zone.getByRole('combobox').fill(nomClient);
      await zone.getByRole('option', { name: nomClient, exact: true }).click();
    } else if (balise === 'SELECT') await loc.selectOption(val);
    else await loc.fill(String(val));
  }
}
const envoyer = (page, formSel) => page.locator(`${formSel} button[type="submit"]`).click();
const erreurVisible = (page, formSel, texte) => page.locator(`${formSel} .champ-erreur:not([hidden])`, { hasText: texte }).first().waitFor();
const ouvrirPanneau = (page, id) => page.locator(`#${id}`).click();

/** Attend que la tuile d'une caisse affiche la valeur attendue par core/ledger (documents réels). */
async function verifierCaisses(page, attendu = null) {
  const s = attendu ?? await soldesReels();
  const attente = { liquide: formatDzd(s.liquide), baridimob: formatDzd(s.baridimob), usdt: formatUsd(s.usdt) };
  for (const [c, v] of Object.entries(attente)) {
    await page.waitForFunction(([sel, txt]) => document.querySelector(sel)?.textContent.trim() === txt, [`#caisse-${c} .chiffre-valeur`, v], { timeout: 10_000 })
      .catch(async () => {
        const vu = await page.locator(`#caisse-${c} .chiffre-valeur`).textContent();
        assert.fail(`caisse ${c} : attendu ${v}, affiché ${vu}`);
      });
  }
  return s;
}
const onglet = async (page, cle, titre = null) => {
  await page.locator(`#onglet-${cle}`).click();
  await page.locator(`#onglet-${cle}[aria-current="page"]`).waitFor();
  await page.locator(`#onglet-${cle}-contenu`).waitFor();
  void titre;
};

// ---------------------------------------------------------------------------
describe('Écran Argent (navigateur + émulateurs)', { skip: SAUTER, timeout: 600_000 }, () => {
  let navigateur, serveur;

  before(async () => {
    await viderEmulateurs();
    await semerArgent();
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => {
    await navigateur?.close();
    serveur?.close();
  });

  it('admin · Reçu : soldes = core/ledger, ajout (valeurs refusées), USDT, annulation', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/argent/recus', titre: 'Argent' });
    await page.locator('#caisse-liquide').waitFor();
    // Les 3 caisses en gros, cohérentes avec le calcul de référence ET avec les chiffres attendus du jeu de données
    const s0 = await verifierCaisses(page);
    assert.deepEqual(s0, { liquide: 109000, baridimob: 136000, usdt: 20000 });
    assert.equal((await page.locator('#caisse-total .chiffre-valeur').textContent()).trim(), formatDzd(109000 + 136000 + 50000));
    assert.equal(await page.locator('.menu-lien[aria-current="page"]').getAttribute('data-menu'), 'argent');
    assert.equal(await page.locator('#onglet-recus[aria-current="page"]').count(), 1);
    assert.equal(await page.locator('nav [id^="onglet-"]').count(), 5, '5 onglets pour l’admin');
    // Reçu du jour = 12 000 + 1 000 ; liste ; XSS inoffensif
    assert.equal((await page.locator('#recu-jour .chiffre-valeur').textContent()).trim(), formatDzd(13000));
    await page.locator('#enc-enc_xss').getByText('<img src=x onerror="window.__xss=1">').waitFor();
    assert.equal(await page.evaluate(() => window.__xss), undefined);
    assert.equal(await page.locator('#onglet-recus-contenu img').count(), 0);
    await controlesMiseEnPage(page);
    await capture(page, 'argent-01-recus');

    // Valeurs refusées
    await ouvrirPanneau(page, 'btn-recu-ajouter');
    await capture(page, 'argent-02-recu-formulaire');
    await envoyer(page, '#form-recu');
    await erreurVisible(page, '#form-recu', 'Ce champ est obligatoire.');
    assert.ok(await page.locator('#form-recu .champ-invalide').count() >= 2, 'client et caisse signalés');
    await remplir(page, '#form-recu', { clientId: 'cli_a', caisse: 'liquide' });
    for (const [saisie, message] of [['0', 'Le montant doit être plus grand que 0.'], ['-500', 'Le montant doit être plus grand que 0.'],
      ['NaN', 'Montant illisible'], ['abc', 'Montant illisible'], ['1e5', 'Montant illisible'], ['', 'Ce champ est obligatoire.']]) {
      await remplir(page, '#form-recu', { montantDzd: saisie });
      await envoyer(page, '#form-recu');
      await erreurVisible(page, '#form-recu', message);
    }
    await capture(page, 'argent-03-recu-erreurs');
    // USDT sans dollars : refusé
    await remplir(page, '#form-recu', { montantDzd: '', caisse: 'usdt', montantUsd: '' });
    await envoyer(page, '#form-recu');
    await erreurVisible(page, '#form-recu', 'Ce champ est obligatoire.');
    // Date future refusée
    await remplir(page, '#form-recu', { caisse: 'liquide', montantDzd: '1000', montantUsd: '', date: ajouterJours(S.today, 3) });
    await page.locator('#form-recu [name="date"]').evaluate((n) => n.removeAttribute('max'));
    await envoyer(page, '#form-recu');
    await erreurVisible(page, '#form-recu', 'Cette date est dans le futur.');
    await remplir(page, '#form-recu', { date: S.today });
    assert.equal((await adminList('encaissements')).length, 2, 'rien n’a été enregistré');

    // Reçu valide : 5 000 DA liquide pour Client Alpha
    await viderToasts(page);
    await remplir(page, '#form-recu', { montantDzd: '5 000', note: 'acompte' });
    await envoyer(page, '#form-recu');
    await toastVisible(page, 'Reçu enregistré.');
    const encs = (await adminList('encaissements')).filter((e) => e.montantDzd === 5000);
    assert.equal(encs.length, 1);
    assert.equal(encs[0].clientId, 'cli_a');
    assert.equal(encs[0].caisse, 'liquide');
    assert.equal(encs[0].note, 'acompte');
    assert.equal((await adminGet('clients/cli_a')).soldeDzd, 55000, 'dette du client diminuée');
    const s1 = await verifierCaisses(page);
    assert.equal(s1.liquide, 114000);
    await page.locator('#recu-jour .chiffre-valeur', { hasText: formatDzd(18000).replace(/\s/g, '\u00A0') }).waitFor();
    await capture(page, 'argent-04-recu-ajoute');

    // audit D4 : le même reçu (client, montant, caisse) ressaisi tout de suite → « Doublon possible », renoncer
    await ouvrirPanneau(page, 'btn-recu-ajouter');
    await remplir(page, '#form-recu', { clientId: 'cli_a', montantDzd: '5000', caisse: 'liquide' });
    await envoyer(page, '#form-recu');
    await page.locator('dialog.modale').getByText('Doublon possible').waitFor();
    await page.locator('dialog.modale').getByRole('button', { name: 'Annuler' }).click();
    assert.equal((await adminList('encaissements')).filter((e) => e.montantDzd === 5000).length, 1, 'doublon non enregistré');
    await remplir(page, '#form-recu', { montantDzd: '', note: '' });
    await ouvrirPanneau(page, 'btn-recu-ajouter');   // referme le panneau (bascule)
    await page.locator('#btn-recu-ajouter-zone').waitFor({ state: 'hidden' });

    // Reçu en USDT sans montant en dinars : valeur calculée au taux USDT (250)
    await ouvrirPanneau(page, 'btn-recu-ajouter');
    await viderToasts(page);
    await remplir(page, '#form-recu', { clientId: 'cli_a', caisse: 'usdt', montantUsd: '50' });
    await envoyer(page, '#form-recu');
    await toastVisible(page, 'Reçu enregistré.');
    const usdt = (await adminList('encaissements')).find((e) => e.caisse === 'usdt');
    assert.equal(usdt.montantUsdCents, 5000);
    assert.equal(usdt.montantDzd, 12500);
    assert.equal((await adminGet('clients/cli_a')).soldeDzd, 42500);
    const s2 = await verifierCaisses(page);
    assert.equal(s2.usdt, 25000);

    // Annulation (admin) : confirmation, caisses et dette restaurées
    await viderToasts(page);
    await page.locator(`#enc-${usdt.id}`).getByRole('button', { name: 'Annuler' }).click();
    await page.locator('dialog.modale').getByRole('button', { name: 'Non, garder' }).click();
    assert.ok(await adminGet(`encaissements/${usdt.id}`), 'refus de l’annulation : le reçu reste');
    await page.locator(`#enc-${usdt.id}`).getByRole('button', { name: 'Annuler' }).click();
    await capture(page, 'argent-05-annuler-confirmation');
    await page.locator('dialog.modale').getByRole('button', { name: 'Oui, annuler' }).click();
    await toastVisible(page, 'Reçu annulé.');
    assert.equal(await adminGet(`encaissements/${usdt.id}`), null);
    assert.equal((await adminGet('clients/cli_a')).soldeDzd, 55000, 'dette revenue');
    await verifierCaisses(page);
    await page.locator(`#enc-${usdt.id}`).waitFor({ state: 'detached' });
    assert.deepEqual(erreurs, [], `erreurs JavaScript : ${erreurs.join(' | ')}`);
    await contexte.close();
  });

  it('admin · Dépensé : ajout rapide, valeurs refusées, charges fixes idempotentes, paie liée, annulation', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/argent/depenses', titre: 'Argent' });
    await page.locator('#onglet-depenses-contenu').waitFor();
    await verifierCaisses(page);
    // Paie liée : 40 000 DA, lien vers l'équipe
    await page.locator('#dep-paie').getByText(formatDzd(40000)).waitFor();
    assert.equal(await page.locator('#dep-paie a[href="#/equipe/paie"]').count(), 1);
    await page.locator('#dep-categories').getByText('Salaire').waitFor();
    await controlesMiseEnPage(page);
    await capture(page, 'argent-06-depenses');
    // Le formulaire rapide ne propose pas les catégories de paie
    await ouvrirPanneau(page, 'btn-depense-ajouter');
    const options = await page.locator('#form-depense [name="categorie"] option').allTextContents();
    assert.ok(options.includes('Transport') && !options.includes('Salaire') && !options.includes('Prime'), options.join('|'));
    // Valeurs refusées
    await envoyer(page, '#form-depense');
    await erreurVisible(page, '#form-depense', 'Ce champ est obligatoire.');
    await remplir(page, '#form-depense', { categorie: 'transport', caisse: 'liquide' });
    for (const [saisie, message] of [['0', 'plus grand que 0'], ['-20', 'plus grand que 0'], ['NaN', 'Montant illisible'], ['', 'Ce champ est obligatoire.']]) {
      await remplir(page, '#form-depense', { montantDzd: saisie });
      await envoyer(page, '#form-depense');
      await erreurVisible(page, '#form-depense', message);
    }
    const avant = (await adminList('depenses')).length;
    await remplir(page, '#form-depense', { montantDzd: '', caisse: 'usdt', montantUsd: '0' });
    await envoyer(page, '#form-depense');
    await erreurVisible(page, '#form-depense', 'plus grand que 0');
    assert.equal((await adminList('depenses')).length, avant);
    // Dépense valide
    await viderToasts(page);
    await remplir(page, '#form-depense', { caisse: 'liquide', montantUsd: '', libelle: 'Essence', montantDzd: '2 000' });
    await envoyer(page, '#form-depense');
    await toastVisible(page, 'Dépense enregistrée.');
    const essence = (await adminList('depenses')).find((d) => d.libelle === 'Essence');
    assert.equal(essence.montantDzd, 2000);
    assert.equal(essence.categorie, 'transport');
    await verifierCaisses(page);
    await page.locator(`#dep-${essence.id}`).waitFor();
    // Dépense en USDT : 10 $ → valeur au dernier taux d'achat (250 → 2 500 DA)
    await ouvrirPanneau(page, 'btn-depense-ajouter');
    await viderToasts(page);
    await remplir(page, '#form-depense', { categorie: 'autre', caisse: 'usdt', montantUsd: '10', libelle: 'Outil en ligne' });
    await envoyer(page, '#form-depense');
    await toastVisible(page, 'Dépense enregistrée.');
    const outil = (await adminList('depenses')).find((d) => d.libelle === 'Outil en ligne');
    assert.equal(outil.montantUsdCents, 1000);
    assert.equal(outil.montantDzd, 2500);
    await verifierCaisses(page);

    // Charges fixes : création idempotente d'une dépense par charge et par mois
    await viderToasts(page);
    await page.locator('#btn-charges-generer').click();
    await toastVisible(page, '1 dépense(s) créée(s).');
    const idCharge = `cf_cf_loyer_${S.today.slice(0, 7)}`;
    const charge = await adminGet(`depenses/${idCharge}`);
    assert.ok(charge, 'dépense de charge fixe créée');
    assert.equal(charge.montantDzd, 40000);
    assert.equal(charge.chargeFixeId, 'cf_loyer');
    await verifierCaisses(page);
    await viderToasts(page);
    await page.locator('#btn-charges-generer').click();
    await toastVisible(page, 'déjà ajoutées');
    assert.equal((await adminList('depenses')).filter((d) => d.chargeFixeId === 'cf_loyer').length, 1, 'pas de doublon');
    // Nouvelle charge fixe : jour invalide refusé
    await ouvrirPanneau(page, 'btn-charge-ajouter');
    await remplir(page, '#form-charge', { libelle: 'Internet', categorie: 'internet_telephone', caisse: 'baridimob', montantDzd: '4500', jour: '31' });
    await envoyer(page, '#form-charge');
    await erreurVisible(page, '#form-charge', 'Choisissez un jour entre 1 et 28.');
    await remplir(page, '#form-charge', { jour: '10' });
    await viderToasts(page);
    await envoyer(page, '#form-charge');
    await toastVisible(page, 'Charge fixe ajoutée.');
    assert.equal((await adminList('chargesFixes')).length, 2);
    await capture(page, 'argent-07-charges-fixes');

    // Annulation d'une dépense
    await viderToasts(page);
    await page.locator(`#dep-${essence.id}`).getByRole('button', { name: 'Annuler' }).click();
    await page.locator('dialog.modale').getByRole('button', { name: 'Oui, annuler' }).click();
    await toastVisible(page, 'Dépense annulée.');
    assert.equal(await adminGet(`depenses/${essence.id}`), null);
    await verifierCaisses(page);
    assert.deepEqual(erreurs, [], `erreurs JavaScript : ${erreurs.join(' | ')}`);
    await contexte.close();
  });

  it('admin · Dollars : taux impossible refusé, taux inhabituel à confirmer, taux moyen, stock, annulation', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/argent/dollars', titre: 'Argent' });
    await page.locator('#onglet-dollars-contenu').waitFor();
    const s0 = await verifierCaisses(page);
    assert.equal((await page.locator('#usd-stock .chiffre-valeur').textContent()).trim(), formatUsd(s0.usdt));
    assert.equal((await page.locator('#usd-taux-actuel .chiffre-valeur').textContent()).trim(), '250');
    assert.equal((await page.locator('#usd-taux-moyen .chiffre-valeur').textContent()).trim(), '250');
    await controlesMiseEnPage(page);
    await capture(page, 'argent-08-dollars');
    await ouvrirPanneau(page, 'btn-achat-ajouter');
    const nbAchats = (await adminList('achatsUsd')).length;
    await remplir(page, '#form-achat', { caisseDzd: 'baridimob', fournisseur: 'Karim' });
    // Montants refusés
    for (const [saisie, message] of [['0', 'plus grand que 0'], ['-100', 'plus grand que 0'], ['NaN', 'Montant illisible'], ['', 'Ce champ est obligatoire.']]) {
      await remplir(page, '#form-achat', { usd: saisie, taux: '255' });
      await envoyer(page, '#form-achat');
      await erreurVisible(page, '#form-achat', message);
    }
    // Taux hors plage : refusé, jamais enregistré, aucun dialogue
    for (const taux of ['50', '1500', '0', '-250', 'abc']) {
      await remplir(page, '#form-achat', { usd: '100', taux });
      await envoyer(page, '#form-achat');
      await page.locator('#form-achat [data-champ="taux"] .champ-erreur:not([hidden])').waitFor();
      assert.equal(await page.locator('dialog.modale').count(), 0, `pas de confirmation pour un taux ${taux}`);
    }
    await remplir(page, '#form-achat', { usd: '100', taux: '50' });
    await envoyer(page, '#form-achat');
    await erreurVisible(page, '#form-achat', 'Taux impossible');
    assert.equal((await adminList('achatsUsd')).length, nbAchats);
    await capture(page, 'argent-09-taux-impossible');
    // Taux inhabituel (450) : confirmation demandée ; refus → rien n'est enregistré
    await remplir(page, '#form-achat', { usd: '100', taux: '450' });
    await page.locator('#achat-apercu').getByText(formatDzd(45000)).waitFor();
    await envoyer(page, '#form-achat');
    await page.locator('dialog.modale').getByText('inhabituel').waitFor();
    await capture(page, 'argent-10-taux-inhabituel');
    await page.locator('dialog.modale').getByRole('button', { name: 'Annuler' }).click();
    await page.locator('dialog.modale').waitFor({ state: 'detached' });
    assert.equal((await adminList('achatsUsd')).length, nbAchats, 'refus de confirmer : rien enregistré');
    // Achat valide à 252,5 : total arrondi, stock, taux actuel, taux moyen
    await viderToasts(page);
    await remplir(page, '#form-achat', { usd: '100', taux: '252,5' });
    await page.locator('#achat-apercu').getByText(formatDzd(25250)).waitFor();
    await envoyer(page, '#form-achat');
    await toastVisible(page, 'Achat de dollars enregistré.');
    const achats = await adminList('achatsUsd');
    const nouveau = achats.find((a) => a.id !== 'ach_seed');
    assert.equal(achats.length, nbAchats + 1);
    assert.deepEqual([nouveau.usdCents, nouveau.taux, nouveau.totalDzd, nouveau.caisseDzd, nouveau.fournisseur], [10000, 252.5, 25250, 'baridimob', 'Karim']);
    const s1 = await verifierCaisses(page);
    assert.equal(s1.usdt, s0.usdt + 10000);
    assert.equal(s1.baridimob, s0.baridimob - 25250);
    await page.locator('#usd-taux-actuel .chiffre-valeur', { hasText: '252,5' }).waitFor();
    // (25 000 + 25 250) × 100 / 20 000 = 251,25
    await page.locator('#usd-taux-moyen .chiffre-valeur', { hasText: formatTaux(251.25) }).waitFor();
    // Gros montant : confirmation
    await ouvrirPanneau(page, 'btn-achat-ajouter');
    await remplir(page, '#form-achat', { usd: '6000', taux: '255', caisseDzd: 'liquide' });
    await envoyer(page, '#form-achat');
    await page.locator('dialog.modale').getByText('très élevé').waitFor();
    await page.locator('dialog.modale').getByRole('button', { name: 'Annuler' }).click();
    assert.equal((await adminList('achatsUsd')).length, nbAchats + 1);
    // Annulation d'un achat
    await viderToasts(page);
    await page.locator(`#ach-${nouveau.id}`).getByRole('button', { name: 'Annuler' }).click();
    await page.locator('dialog.modale').getByRole('button', { name: 'Oui, annuler' }).click();
    await toastVisible(page, 'Achat annulé.');
    assert.equal(await adminGet(`achatsUsd/${nouveau.id}`), null);
    const s2 = await verifierCaisses(page);
    assert.deepEqual(s2, s0);
    assert.deepEqual(erreurs, [], `erreurs JavaScript : ${erreurs.join(' | ')}`);
    await contexte.close();
  });

  it('admin · Résultat du mois = core/resultat, navigation de mois', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/argent/resultat', titre: 'Argent' });
    await page.locator('#onglet-resultat-contenu').waitFor();
    const mois = S.today.slice(0, 7);
    const { du, au } = bornesMois(mois);
    const [operations, ventes, depenses] = await Promise.all([adminList('operations'), adminList('ventes'), adminList('depenses')]);
    const r = resultatPeriode({ operations, ventes, depenses }, du, au);
    assert.equal(r.caDzd, 30000);
    assert.equal(r.coutDzd, 25500);
    assert.ok(r.depensesDzd >= 43000, 'dépenses du mois (taxi, paie, USDT, loyer)');
    const lire = async (id) => (await page.locator(`#${id} .chiffre-valeur`).textContent()).trim();
    assert.equal(await lire('res-ca'), formatDzd(r.caDzd));
    assert.equal(await lire('res-cout'), formatDzd(r.coutDzd));
    assert.equal(await lire('res-marge'), formatDzd(r.margeBruteDzd));
    assert.equal(await lire('res-depenses'), formatDzd(r.depensesDzd));
    assert.equal(await lire('res-net'), formatDzd(r.resultatDzd));
    assert.equal(await page.locator('#res-net').evaluate((n) => n.classList.contains('ton-danger')), r.resultatDzd < 0);
    await page.locator('#res-net .chiffre-detail', { hasText: 'Rentabilité' }).waitFor();
    await controlesMiseEnPage(page);
    await capture(page, 'argent-11-resultat');
    // Mois précédent : plus de CA ; le suivant est désactivé sur le mois courant
    assert.equal(await page.locator('#mois-suivant').isDisabled(), true);
    await page.locator('#mois-precedent').click();
    const precedent = decalerMois(mois, -1);
    await page.waitForFunction((m) => document.getElementById('mois-libelle')?.textContent.includes(m), precedent.slice(0, 4));
    await page.locator('#res-ca .chiffre-valeur', { hasText: formatDzd(0) }).waitFor();
    await page.locator('#res-net .chiffre-detail', { hasText: 'pas encore de chiffre d’affaires' }).waitFor();
    assert.equal(await page.locator('#mois-suivant').isDisabled(), false);
    assert.deepEqual(erreurs, [], `erreurs JavaScript : ${erreurs.join(' | ')}`);
    await contexte.close();
  });

  it('équipe · « Mon encaissé » seulement (ses reçus, par mode), sans soldes, sans paie, sans annulation, sections admin refusées', async () => {
    // Un reçu noté par Douaa elle-même (createdBy = son compte) ; enc_seed et enc_xss ont été notés par l'admin.
    await adminSet('encaissements/enc_douaa', { clientId: 'cli_a', clientNom: 'Client Alpha', date: S.today, caisse: 'baridimob', montantDzd: 7000,
      montantUsdCents: 0, operationId: null, note: '', source: 'app', createdAt: S.now, createdBy: S.uids.douaa, updatedAt: S.now, updatedBy: S.uids.douaa });
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/argent/recus', titre: 'Argent' });
    await page.locator('#onglet-recus-contenu').waitFor();
    assert.equal(await page.locator('nav [id^="onglet-"]').count(), 2);
    assert.equal(await page.locator('#bandeau-caisses').count(), 0, 'pas de soldes de caisses pour l’équipe');
    assert.equal(await page.locator('#onglet-recus-contenu .ligne .btn').count(), 0, 'pas d’annulation pour l’équipe');
    await page.locator('#mon-encaisse').getByText('Mon encaissé').waitFor();
    await page.locator('#enc-enc_douaa').waitFor();
    assert.equal(await page.locator('#enc-enc_seed, #enc-enc_xss').count(), 0, 'jamais les reçus des autres');
    assert.equal(await page.locator('#recu-jour, #recu-mois, #lien-suivi-frais').count(), 0, 'aucun total global');
    assert.equal((await page.locator('#mon-enc-total .chiffre-valeur, #mon-enc-total').first().textContent()).includes(formatDzd(7000)), true);
    assert.ok((await page.locator('#mon-enc-baridimob').textContent()).includes(formatDzd(7000)));
    assert.ok((await page.locator('#mon-enc-liquide').textContent()).includes(formatDzd(0)));
    await page.locator('#mon-enc-periode-mois').click();
    assert.equal(await page.locator('#mon-enc-periode-mois').getAttribute('aria-pressed'), 'true');
    assert.ok((await page.locator('#mon-enc-total').textContent()).includes(formatDzd(7000)));
    await controlesMiseEnPage(page);
    await capture(page, 'argent-12-equipe-recus');
    // L'équipe peut noter un reçu
    await ouvrirPanneau(page, 'btn-recu-ajouter');
    await remplir(page, '#form-recu', { clientId: 'cli_a', caisse: 'baridimob', montantDzd: '3000' });
    await viderToasts(page);
    await envoyer(page, '#form-recu');
    await toastVisible(page, 'Reçu enregistré.');
    assert.equal((await adminList('encaissements')).filter((e) => e.montantDzd === 3000).length, 1);
    assert.equal((await adminGet('clients/cli_a')).soldeDzd, 52000);
    await page.locator('#mon-enc-total', { hasText: formatDzd(10000) }).waitFor();   // 7 000 + 3 000, toujours seulement les siens
    assert.equal(await page.locator('#enc-enc_seed').count(), 0);
    // Suivi des frais (total des dépenses de la société) : réservé
    await page.evaluate(() => { location.hash = '#/argent/frais'; });
    await page.getByText('Réservé au responsable').waitFor();
    assert.equal(await page.locator('#frais-total').count(), 0);
    await page.evaluate(() => { location.hash = '#/argent/recus'; });
    await page.locator('#onglet-recus-contenu').waitFor();
    // Dépensé : pas de paie, pas de charges fixes ; une dépense hors paie passe
    await page.locator('#onglet-depenses').click();
    await page.locator('#onglet-depenses-contenu').waitFor();
    assert.equal(await page.locator('#dep-paie, #dep-charges').count(), 0);
    assert.equal(await page.getByText('Salaire Douaa').count(), 0, 'la paie n’est pas affichée à l’équipe');
    assert.equal(await page.getByText('Taxi').count(), 0, 'pas les dépenses notées par les autres');
    assert.equal(await page.locator('#budget-alerte, .budget').count(), 0, 'pas de budgets de la société');
    await ouvrirPanneau(page, 'btn-depense-ajouter');
    const options = await page.locator('#form-depense [name="categorie"] option').allTextContents();
    assert.ok(!options.includes('Salaire'));
    await remplir(page, '#form-depense', { categorie: 'materiel', caisse: 'liquide', montantDzd: '1500', libelle: 'Câble' });
    await viderToasts(page);
    await envoyer(page, '#form-depense');
    await toastVisible(page, 'Dépense enregistrée.');
    assert.equal((await adminList('depenses')).filter((d) => d.libelle === 'Câble').length, 1);
    await capture(page, 'argent-13-equipe-depenses');
    // Sections réservées
    for (const sous of ['dollars', 'caisses', 'resultat', 'dollars-achat', 'ajustement']) {
      await page.evaluate((h) => { location.hash = h; }, `#/argent/${sous}`);
      await page.getByText('Réservé au responsable').waitFor();
      assert.equal(await page.locator('#bandeau-caisses, #form-achat, #form-comptage').count(), 0);
    }
    await capture(page, 'argent-14-equipe-reserve');
    assert.deepEqual(erreurs, [], `erreurs JavaScript : ${erreurs.join(' | ')}`);
    await contexte.close();
    // L'admin, lui, voit tout : les reçus de chacun et les soldes des caisses.
    const a = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/argent/recus', titre: 'Argent' });
    await a.page.locator('#bandeau-caisses').waitFor();
    await a.page.locator('#enc-enc_douaa').waitFor();
    await a.page.locator('#enc-enc_seed').waitFor();
    await a.page.locator('#recu-mois').waitFor();
    assert.equal(await a.page.locator('#mon-encaisse').count(), 0);
    assert.deepEqual(a.erreurs, []);
    await a.contexte.close();
  });

  it('admin · Caisses : comptage avec écart, ajustement, transfert, solde négatif, détails, nouveau départ et verrou', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/argent/caisses', titre: 'Argent' });
    await page.locator('#onglet-caisses-contenu').waitFor();
    const s0 = await verifierCaisses(page);
    await controlesMiseEnPage(page);
    await capture(page, 'argent-15-caisses');

    // Comptage vide / illisible
    await envoyer(page, '#form-comptage');
    await erreurVisible(page, '#form-comptage', 'Ce champ est obligatoire.');
    await remplir(page, '#form-comptage', { compte_liquide: 'abc' });
    await envoyer(page, '#form-comptage');
    await erreurVisible(page, '#form-comptage', 'Montant illisible');
    // Comptage juste → rien à corriger
    await remplir(page, '#form-comptage', { compte_liquide: String(s0.liquide), compte_baridimob: String(s0.baridimob) });
    await envoyer(page, '#form-comptage');
    await page.locator('#ecart-liquide').getByText('Tout est juste').waitFor();
    assert.equal(await page.locator('#ecart-baridimob').getByText('Tout est juste').count(), 1);
    assert.equal(await page.locator('#comptage-resultat .btn').count(), 0);
    // Comptage avec un écart de −1 000 DA sur le liquide
    await remplir(page, '#form-comptage', { compte_liquide: String(s0.liquide - 1000), compte_baridimob: '' });
    await envoyer(page, '#form-comptage');
    await page.locator('#ecart-liquide .badge', { hasText: 'Écart : −' }).waitFor();
    assert.match(await page.locator('#ecart-liquide .badge').textContent(), /1\s000/);
    await capture(page, 'argent-16-comptage-ecart');
    await viderToasts(page);
    await page.locator('#ecart-liquide').getByRole('button', { name: 'Corriger la caisse' }).click();
    await page.locator('dialog.modale').getByRole('button', { name: 'Corriger la caisse' }).click();
    await toastVisible(page, 'Caisse corrigée.');
    const mvts = await adminList('mouvementsCaisse');
    assert.equal(mvts.length, 1);
    assert.deepEqual([mvts[0].type, mvts[0].caisse, mvts[0].montant], ['ajustement', 'liquide', -1000]);
    assert.match(mvts[0].motif, /Écart de comptage/);
    const s1 = await verifierCaisses(page);
    assert.equal(s1.liquide, s0.liquide - 1000);

    // Comptage d'une caisse à zéro (caisse vide) : l'écart est tout le solde
    await remplir(page, '#form-comptage', { compte_liquide: '', compte_usdt: '0' });
    await envoyer(page, '#form-comptage');
    await page.locator('#ecart-usdt .badge', { hasText: 'Écart : −' }).waitFor();

    // Ajustement manuel : zéro, texte, motif manquant refusés
    await ouvrirPanneau(page, 'btn-ajustement-ajouter');
    await remplir(page, '#form-ajustement', { caisse: 'usdt', montant: '0', motif: 'test' });
    await envoyer(page, '#form-ajustement');
    await erreurVisible(page, '#form-ajustement', 'Montant illisible');
    await remplir(page, '#form-ajustement', { montant: 'NaN' });
    await envoyer(page, '#form-ajustement');
    await erreurVisible(page, '#form-ajustement', 'Montant illisible');
    await remplir(page, '#form-ajustement', { montant: '-12,50', motif: '' });
    await envoyer(page, '#form-ajustement');
    await erreurVisible(page, '#form-ajustement', 'Ce champ est obligatoire.');
    assert.equal((await adminList('mouvementsCaisse')).length, 1);
    await viderToasts(page);
    await remplir(page, '#form-ajustement', { motif: 'Frais de change' });
    await envoyer(page, '#form-ajustement');
    await toastVisible(page, 'Caisse corrigée.');
    const aju = (await adminList('mouvementsCaisse')).find((m) => m.motif === 'Frais de change');
    assert.deepEqual([aju.caisse, aju.montant], ['usdt', -1250]);
    const s2 = await verifierCaisses(page);
    assert.equal(s2.usdt, s1.usdt - 1250);

    // Transfert liquide → BaridiMob : même caisse / zéro / négatif refusés, total inchangé
    await ouvrirPanneau(page, 'btn-transfert-ajouter');
    await envoyer(page, '#form-transfert');
    await erreurVisible(page, '#form-transfert', 'Ce champ est obligatoire.');
    await remplir(page, '#form-transfert', { de: 'liquide', vers: 'liquide', montant: '20000' });
    await envoyer(page, '#form-transfert');
    await erreurVisible(page, '#form-transfert', 'Choisissez deux caisses différentes.');
    await remplir(page, '#form-transfert', { vers: 'baridimob', montant: '0' });
    await envoyer(page, '#form-transfert');
    await erreurVisible(page, '#form-transfert', 'plus grand que 0');
    await remplir(page, '#form-transfert', { montant: '-20000' });
    await envoyer(page, '#form-transfert');
    await erreurVisible(page, '#form-transfert', 'plus grand que 0');
    assert.equal((await adminList('mouvementsCaisse')).filter((m) => m.type === 'transfert').length, 0);
    await viderToasts(page);
    await remplir(page, '#form-transfert', { montant: '20 000', motif: 'Versement banque' });
    await envoyer(page, '#form-transfert');
    await toastVisible(page, 'Transfert enregistré.');
    const trf = (await adminList('mouvementsCaisse')).find((m) => m.type === 'transfert');
    assert.deepEqual([trf.de, trf.vers, trf.montant], ['liquide', 'baridimob', 20000]);
    const s3 = await verifierCaisses(page);
    assert.equal(s3.liquide, s2.liquide - 20000);
    assert.equal(s3.baridimob, s2.baridimob + 20000);
    assert.equal(s3.liquide + s3.baridimob, s2.liquide + s2.baridimob, 'un transfert ne change pas le total');

    // Solde négatif : alerte visible
    await ouvrirPanneau(page, 'btn-ajustement-ajouter');
    await remplir(page, '#form-ajustement', { caisse: 'liquide', montant: String(-(s3.liquide + 1000)), motif: 'Test négatif' });
    await viderToasts(page);
    await envoyer(page, '#form-ajustement');
    await toastVisible(page, 'Caisse corrigée.');
    await verifierCaisses(page);
    await page.locator('#alerte-caisses').getByText('Une caisse est en négatif').waitFor();
    assert.ok(await page.locator('#caisse-liquide').evaluate((n) => n.classList.contains('ton-danger')));
    await capture(page, 'argent-17-caisse-negative');

    // Détails repliés : livre de caisse et journal
    const details = page.locator('#onglet-caisses-contenu > details.details');
    assert.equal(await details.getAttribute('open'), null, '« Détails » est replié');
    await details.locator('> summary').click();
    await details.getByText('Livre de caisse : Liquide').waitFor();
    await details.locator('details', { hasText: 'Journal des actions' }).locator('summary').click();
    await details.getByText('Mouvement de caisse').first().waitFor();
    await capture(page, 'argent-18-details');

    // Verrou de date et nouveau départ
    const verrou = page.locator('#carte-verrou');
    await verrou.getByText(`Aucune saisie d’argent avant le`).waitFor();
    await ouvrirPanneau(page, 'btn-depart-ouvrir');
    const demain = ajouterJours(S.today, 1);
    assert.equal(await page.locator('#form-depart [name="depuis"]').inputValue(), demain, 'départ proposé : lendemain du jour compté');
    await remplir(page, '#form-depart', { depuis: ajouterJours(S.today, 5), liquide: '1000', baridimob: '2000', usdt: '3.50' });
    await page.locator('#form-depart [name="depuis"]').evaluate((n) => n.removeAttribute('max'));
    await envoyer(page, '#form-depart');
    await erreurVisible(page, '#form-depart', 'Cette date est dans le futur.');
    await remplir(page, '#form-depart', { depuis: demain, liquide: 'abc' });
    await envoyer(page, '#form-depart');
    await erreurVisible(page, '#form-depart', 'Montant illisible');
    await remplir(page, '#form-depart', { liquide: '1000' });
    await viderToasts(page);
    await envoyer(page, '#form-depart');
    await page.locator('dialog.modale').getByText('Les dates avant ce jour seront fermées').waitFor();
    await page.locator('dialog.modale').getByRole('button', { name: 'Repartir de ces soldes' }).click();
    await toastVisible(page, 'Nouveau départ enregistré.');
    const reg = await adminGet('settings/general');
    assert.deepEqual([reg.caisses.depuis, reg.caisses.liquideDzd, reg.caisses.baridimobDzd, reg.caisses.usdtCents], [demain, 1000, 2000, 350]);
    const s4 = await verifierCaisses(page);
    assert.deepEqual(s4, { liquide: 1000, baridimob: 2000, usdt: 350 }, 'les caisses repartent des soldes comptés');
    await page.locator('#alerte-caisses').waitFor({ state: 'detached' });
    await page.locator('#carte-verrou').getByText('avant le').waitFor();
    await capture(page, 'argent-19-nouveau-depart');

    // Verrou : un reçu daté d'aujourd'hui est maintenant refusé (message, rien d'écrit)
    await page.locator('#onglet-recus').click();
    await page.locator('#onglet-recus-contenu').waitFor();
    await ouvrirPanneau(page, 'btn-recu-ajouter');
    const nbEnc = (await adminList('encaissements')).length;
    await remplir(page, '#form-recu', { clientId: 'cli_a', caisse: 'liquide', montantDzd: '500' });
    await envoyer(page, '#form-recu');
    await erreurVisible(page, '#form-recu', 'avant le dernier comptage des caisses');
    assert.equal((await adminList('encaissements')).length, nbEnc);
    await capture(page, 'argent-20-verrou');
    assert.deepEqual(erreurs, [], `erreurs JavaScript : ${erreurs.join(' | ')}`);
    await contexte.close();
  });

  it('mise en page : 360 px, arabe (RTL) et ordinateur', async () => {
    const a = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/argent/recus', titre: 'Argent', viewport: { width: 360, height: 740 } });
    await a.page.locator('#caisse-liquide').waitFor();
    await controlesMiseEnPage(a.page);
    await capture(a.page, 'argent-21-360');
    for (const cle of ['depenses', 'dollars', 'caisses', 'resultat']) {
      await onglet(a.page, cle);
      await a.page.locator('#caisse-liquide').waitFor();
      await controlesMiseEnPage(a.page);
    }
    await a.page.locator('#onglet-recus').click();
    await a.page.locator('#btn-langue').click();
    await a.page.waitForFunction(() => document.documentElement.dir === 'rtl');
    await a.page.getByRole('heading', { level: 1, name: 'المال' }).waitFor();
    await a.page.locator('#caisse-liquide').waitFor();
    await controlesMiseEnPage(a.page);
    await capture(a.page, 'argent-22-arabe');
    await onglet(a.page, 'caisses');
    await controlesMiseEnPage(a.page);
    await capture(a.page, 'argent-23-arabe-caisses');
    // La langue est mémorisée dans le profil : on revient au français
    await a.page.locator('#btn-langue').click();
    await a.page.waitForFunction(() => document.documentElement.dir === 'ltr');
    await a.page.waitForTimeout(800);
    assert.deepEqual(a.erreurs, [], `erreurs JavaScript : ${a.erreurs.join(' | ')}`);
    await a.contexte.close();

    const pc = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/argent/depenses', titre: 'Argent', viewport: { width: 1280, height: 800 } });
    await pc.page.locator('#caisse-liquide').waitFor();
    await controlesMiseEnPage(pc.page);
    await capture(pc.page, 'argent-24-ordinateur');
    assert.deepEqual(pc.erreurs, [], `erreurs JavaScript : ${pc.erreurs.join(' | ')}`);
    await pc.contexte.close();
  });
});
void jourAlger;
