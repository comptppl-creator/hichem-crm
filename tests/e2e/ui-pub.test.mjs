// =============================================================================
// tests/e2e/ui-pub.test.mjs — Écran « Pub » dans un vrai navigateur (Playwright + émulateurs).
//
// Lancement : npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/ui-pub.test.mjs"
// (lancer ce fichier SEUL : les émulateurs sont vidés au démarrage).
//
// Parcours : comptes à 79 % (pas d'alerte), 80 % (alerte), 100 % (à payer), seuil 0, seuil absent, compte
// désactivé ; paiement de facture (montants zéro/négatif/NaN refusés, trop payé à confirmer, aucun effet
// sur les caisses) ; mise à jour du solde ; pixels (ajout, doublon, liste collée, copie) ; gestion des
// comptes par l'admin ; compte équipe (pas de gestion de compte) ; 360 px, arabe, ordinateur.
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  SAUTER, playwright, adminSet, adminGet, adminList, viderEmulateurs, semerBase, serveurStatique,
  capture, ouvrirEcran, controlesMiseEnPage,
} from './lot-ui-c-outils.mjs';
import { lignesCaisse } from '../../src/core/ledger.js';

let S;
let urlBase;

async function semerPub() {
  S = await semerBase();
  const { now, meta } = S;
  const compte = (id, nom, du, seuil, extra = {}) => adminSet(`comptesPub/${id}`, {
    nom, plateforme: 'meta', idExterne: `act_${id}`, seuilUsdCents: seuil, soldeDuUsdCents: du, soldeMisAJourLe: now,
    actif: true, ...meta, ...extra,
  });
  await compte('cp79', 'Compte 79', 7900, 10000);
  await compte('cp80', 'Compte 80', 8000, 10000);
  await compte('cp100', 'Compte 100', 10000, 10000, { plateforme: 'tiktok' });
  await compte('cp0', 'Compte seuil zéro', 5000, 0);
  await compte('cpabs', 'Compte sans seuil', 3000, null, { soldeMisAJourLe: null });
  await compte('cpoff', 'Compte éteint', 9500, 10000, { actif: false });
  await adminSet('pixels/pix_tiktok_AAAAAAAA11', { nom: 'Boutique', idPixel: 'AAAAAAAA11', plateforme: 'tiktok', ...meta });
}

const viderToasts = (page) => page.evaluate(() => document.getElementById('toasts')?.replaceChildren());
const toastVisible = (page, texte) => page.locator('#toasts .toast', { hasText: texte }).first().waitFor();
async function remplir(page, formSel, valeurs) {
  for (const [nom, val] of Object.entries(valeurs)) {
    const loc = page.locator(`${formSel} [name="${nom}"]`);
    if ((await loc.evaluate((n) => n.tagName)) === 'SELECT') await loc.selectOption(val);
    else await loc.fill(String(val));
  }
}
const envoyer = (page, f) => page.locator(`${f} button[type="submit"]`).click();
const erreurVisible = (page, f, texte) => page.locator(`${f} .champ-erreur:not([hidden])`, { hasText: texte }).first().waitFor();
const etat = (page, id) => page.locator(`#compte-${id}`).evaluate((n) => ({ etat: n.dataset.etat, pct: n.dataset.pct }));

describe('Écran Pub (navigateur + émulateurs)', { skip: SAUTER, timeout: 600_000 }, () => {
  let navigateur, serveur;
  before(async () => {
    await viderEmulateurs();
    await semerPub();
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  it('admin · alertes : 79 % sans alerte, 80 % alerte, 100 % à payer, seuil 0 / absent / désactivé sans alerte', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/pub', titre: 'Pub' });
    await page.locator('#pub-comptes').waitFor();
    assert.deepEqual(await etat(page, 'cp79'), { etat: 'ok', pct: '79' });
    assert.deepEqual(await etat(page, 'cp80'), { etat: 'proche', pct: '80' });
    assert.deepEqual(await etat(page, 'cp100'), { etat: 'a_payer', pct: '100' });
    assert.equal((await etat(page, 'cp0')).etat, 'seuil_absent');
    assert.equal((await etat(page, 'cpabs')).etat, 'seuil_absent');
    assert.equal((await etat(page, 'cpoff')).etat, 'inactif');
    // Carte d'alerte : exactement les comptes à 80 % et plus
    const alertes = page.locator('#pub-alertes');
    await alertes.getByText('À payer bientôt (2)').waitFor();
    assert.equal(await alertes.locator('.ligne').count(), 2);
    await alertes.getByText('Compte 80').waitFor();
    await alertes.getByText('Compte 100').waitFor();
    for (const nom of ['Compte 79', 'seuil zéro', 'sans seuil', 'éteint']) assert.equal(await alertes.getByText(nom).count(), 0, nom);
    // Jauges
    assert.equal(await page.locator('#jauge-cp79').getAttribute('value'), '79');
    assert.equal(await page.locator('#jauge-cp100').getAttribute('value'), '100');
    assert.equal(await page.locator('#jauge-cp0').count(), 0, 'pas de jauge sans seuil');
    await page.locator('#etat-cp0').getByText('définissez un seuil').waitFor();
    await page.locator('#compte-cp100').getByText('Solde mis à jour le').waitFor();
    await page.locator('#compte-cpabs').getByText('jamais mis à jour').waitFor();
    assert.equal(await page.locator('#compte-cp80').evaluate((n) => n.classList.contains('ton-alerte')), true);
    assert.equal(await page.locator('#compte-cp100').evaluate((n) => n.classList.contains('ton-danger')), true);
    assert.equal(await page.locator('#compte-cp79').evaluate((n) => n.classList.contains('ton-alerte') || n.classList.contains('ton-danger')), false);
    // Accueil : la tuile « comptes pub » compte les mêmes 2 comptes
    await page.locator('.menu-lien[data-menu="aujourdhui"]').click();
    await page.locator('#chiffre-pub .chiffre-valeur').waitFor();
    assert.equal((await page.locator('#chiffre-pub .chiffre-valeur').textContent()).trim(), '2');
    await page.locator('.menu-lien[data-menu="pub"]').click();
    await page.locator('#pub-comptes').waitFor();
    await controlesMiseEnPage(page);
    await capture(page, 'pub-01-comptes');
    assert.deepEqual(erreurs, [], `erreurs JavaScript : ${erreurs.join(' | ')}`);
    await contexte.close();
  });

  it('admin · paiement de facture et mise à jour du solde (valeurs refusées, aucun effet sur les caisses)', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/pub', titre: 'Pub' });
    await page.locator('#pub-comptes').waitFor();
    const lignesAvant = JSON.stringify(await Promise.all(['encaissements', 'depenses', 'achatsUsd', 'mouvementsCaisse'].map(adminList)));
    // Paiement : refusés
    await page.locator('#btn-payer-cp100').click();
    assert.equal(await page.locator('#form-payer-cp100 [name="usd"]').inputValue(), '100.00', 'montant proposé = solde dû');
    await capture(page, 'pub-02-payer');
    for (const [saisie, message] of [['0', 'plus grand que 0'], ['-5', 'plus grand que 0'], ['NaN', 'Montant illisible'], ['', 'Ce champ est obligatoire.']]) {
      await remplir(page, '#form-payer-cp100', { usd: saisie });
      await envoyer(page, '#form-payer-cp100');
      await erreurVisible(page, '#form-payer-cp100', message);
    }
    assert.equal((await adminList('pubPaiements')).length, 0);
    // Paiement partiel de 40 $ : solde 60 $ = 60 % → plus d'alerte
    await viderToasts(page);
    await remplir(page, '#form-payer-cp100', { usd: '40', note: 'Facture mai' });
    await envoyer(page, '#form-payer-cp100');
    await toastVisible(page, 'Paiement enregistré pour Compte 100.');
    const pp = await adminList('pubPaiements');
    assert.equal(pp.length, 1);
    assert.deepEqual([pp[0].comptePubId, pp[0].usdCents, pp[0].note], ['cp100', 4000, 'Facture mai']);
    assert.equal((await adminGet('comptesPub/cp100')).soldeDuUsdCents, 6000);
    await page.waitForFunction(() => document.getElementById('compte-cp100')?.dataset.pct === '60');
    assert.equal((await etat(page, 'cp100')).etat, 'ok');
    await page.locator('#pub-alertes').getByText('À payer bientôt (1)').waitFor();
    // Trop payé : confirmation, solde ramené à 0 (jamais négatif)
    await page.locator('#btn-payer-cp80').click();
    await remplir(page, '#form-payer-cp80', { usd: '150' });
    await envoyer(page, '#form-payer-cp80');
    await page.locator('dialog.modale').getByText('Le solde passera à 0').waitFor();
    await page.locator('dialog.modale').getByRole('button', { name: 'Annuler' }).click();
    assert.equal((await adminGet('comptesPub/cp80')).soldeDuUsdCents, 8000, 'refus : rien changé');
    await viderToasts(page);
    await envoyer(page, '#form-payer-cp80');
    await page.locator('dialog.modale').getByRole('button', { name: 'Enregistrer le paiement' }).click();
    await toastVisible(page, 'Paiement enregistré pour Compte 80.');
    assert.equal((await adminGet('comptesPub/cp80')).soldeDuUsdCents, 0);
    await page.locator('#pub-alertes').waitFor({ state: 'detached' });
    // Mise à jour du solde : 85 $ → 85 % : alerte ; refusés : négatif, NaN, vide
    await page.locator('#btn-solde-cp79').click();
    for (const [saisie, message] of [['-5', 'Montant illisible'], ['NaN', 'Montant illisible'], ['', 'Ce champ est obligatoire.']]) {
      await remplir(page, '#form-solde-cp79', { solde: saisie });
      await envoyer(page, '#form-solde-cp79');
      await erreurVisible(page, '#form-solde-cp79', message);
    }
    assert.equal((await adminGet('comptesPub/cp79')).soldeDuUsdCents, 7900);
    await viderToasts(page);
    await remplir(page, '#form-solde-cp79', { solde: '85,00' });
    await envoyer(page, '#form-solde-cp79');
    await toastVisible(page, 'Solde de Compte 79 mis à jour.');
    assert.equal((await adminGet('comptesPub/cp79')).soldeDuUsdCents, 8500);
    await page.waitForFunction(() => document.getElementById('compte-cp79')?.dataset.etat === 'proche');
    await page.locator('#pub-alertes').getByText('Compte 79').waitFor();
    // Solde 0 accepté
    await page.locator('#btn-solde-cp79').click();
    await viderToasts(page);
    await remplir(page, '#form-solde-cp79', { solde: '0' });
    await envoyer(page, '#form-solde-cp79');
    await toastVisible(page, 'Solde de Compte 79 mis à jour.');
    assert.equal((await adminGet('comptesPub/cp79')).soldeDuUsdCents, 0);
    await capture(page, 'pub-03-apres-paiements');
    // Historique dans « Détails » (replié) ; les caisses n'ont pas bougé
    const details = page.locator('details.details').last();
    assert.equal(await details.getAttribute('open'), null);
    await details.locator('summary').click();
    await details.getByText('Facture mai').waitFor();
    const lignesApres = JSON.stringify(await Promise.all(['encaissements', 'depenses', 'achatsUsd', 'mouvementsCaisse'].map(adminList)));
    assert.equal(lignesApres, lignesAvant, 'un paiement de facture pub ne touche pas aux caisses');
    assert.deepEqual(lignesCaisse({}, { depuis: null }), []);
    assert.deepEqual(erreurs, [], `erreurs JavaScript : ${erreurs.join(' | ')}`);
    await contexte.close();
  });

  it('admin · pixels : ajout, identifiant illisible, doublon, liste collée, copie', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/pub', titre: 'Pub' });
    await contexte.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: urlBase });
    await page.locator('#pub-pixels').waitFor();
    await page.locator('#pixel-pix_tiktok_AAAAAAAA11').getByText('AAAAAAAA11').waitFor();
    // Copie
    await viderToasts(page);
    await page.locator('#pixel-pix_tiktok_AAAAAAAA11').getByRole('button', { name: 'Copier' }).click();
    await toastVisible(page, /Identifiant copié|Copie impossible/);
    // Ajout d'un pixel : illisible / doublon / valide
    await page.locator('#btn-pixel-ajouter').click();
    await remplir(page, '#form-pixel', { nom: 'Promo', idPixel: 'abc', plateforme: 'meta' });
    await envoyer(page, '#form-pixel');
    await erreurVisible(page, '#form-pixel', 'Identifiant illisible');
    await remplir(page, '#form-pixel', { idPixel: 'AAAAAAAA11', plateforme: 'tiktok' });
    await envoyer(page, '#form-pixel');
    await erreurVisible(page, '#form-pixel', 'saisie en double');
    await viderToasts(page);
    await remplir(page, '#form-pixel', { idPixel: 'BBBBBBBB22', plateforme: 'meta' });
    await envoyer(page, '#form-pixel');
    await toastVisible(page, 'Pixel ajouté.');
    const px = await adminGet('pixels/pix_meta_BBBBBBBB22');
    assert.deepEqual([px.nom, px.idPixel, px.plateforme], ['Promo', 'BBBBBBBB22', 'meta']);
    // Liste collée : une ligne illisible bloque tout, puis liste valide (1 doublon, 1 TikTok)
    await page.locator('#btn-pixels-coller').click();
    await remplir(page, '#form-pixels-liste', { liste: 'Un ; 1234567890123456 ; meta\nCassé ; x' });
    await envoyer(page, '#form-pixels-liste');
    await erreurVisible(page, '#form-pixels-liste', 'Lignes illisibles : 2');
    assert.equal(await adminGet('pixels/pix_meta_1234567890123456'), null);
    await viderToasts(page);
    await remplir(page, '#form-pixels-liste', { liste: 'Un ; 1234567890123456 ; meta\nDeux ; DDDDDDDD44 ; tiktok\nDoublon ; AAAAAAAA11 ; tiktok' });
    await envoyer(page, '#form-pixels-liste');
    await toastVisible(page, '2 pixel(s) ajouté(s), 1 déjà présent(s).');
    assert.equal((await adminGet('pixels/pix_tiktok_DDDDDDDD44')).plateforme, 'tiktok');
    assert.equal((await adminList('pixels')).length, 4);
    await capture(page, 'pub-04-pixels');
    assert.deepEqual(erreurs, [], `erreurs JavaScript : ${erreurs.join(' | ')}`);
    await contexte.close();
  });

  it('admin · gérer les comptes : créer, seuil 0 → sans alerte, désactiver', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/pub', titre: 'Pub' });
    await page.locator('#pub-comptes').waitFor();
    await page.locator('#btn-compte-ajouter').click();
    await envoyer(page, '#form-compte-nouveau');
    await erreurVisible(page, '#form-compte-nouveau', 'Ce champ est obligatoire.');
    await remplir(page, '#form-compte-nouveau', { nom: 'Nouveau compte', plateforme: 'tiktok', seuil: '-3', solde: '90' });
    await envoyer(page, '#form-compte-nouveau');
    await erreurVisible(page, '#form-compte-nouveau', 'Montant illisible');
    await viderToasts(page);
    await remplir(page, '#form-compte-nouveau', { seuil: '100' });
    await envoyer(page, '#form-compte-nouveau');
    await toastVisible(page, 'Compte pub ajouté.');
    const nouveau = (await adminList('comptesPub')).find((c) => c.nom === 'Nouveau compte');
    assert.deepEqual([nouveau.seuilUsdCents, nouveau.soldeDuUsdCents, nouveau.actif, nouveau.plateforme], [10000, 9000, true, 'tiktok']);
    await page.waitForFunction((id) => document.getElementById(`compte-${id}`)?.dataset.etat === 'proche', nouveau.id);
    // Seuil 0 : plus d'alerte possible
    await page.locator(`#btn-modifier-${nouveau.id}`).click();
    await remplir(page, `#form-compte-${nouveau.id}`, { seuil: '0' });
    await viderToasts(page);
    await envoyer(page, `#form-compte-${nouveau.id}`);
    await toastVisible(page, 'Compte pub modifié.');
    assert.equal((await adminGet(`comptesPub/${nouveau.id}`)).seuilUsdCents, 0);
    await page.waitForFunction((id) => document.getElementById(`compte-${id}`)?.dataset.etat === 'seuil_absent', nouveau.id);
    // Désactivation
    await page.locator(`#btn-actif-${nouveau.id}`).click();
    await page.locator('dialog.modale').getByRole('button', { name: 'Désactiver le compte' }).click();
    await page.waitForFunction((id) => document.getElementById(`compte-${id}`)?.dataset.etat === 'inactif', nouveau.id);
    assert.equal((await adminGet(`comptesPub/${nouveau.id}`)).actif, false);
    assert.deepEqual(erreurs, [], `erreurs JavaScript : ${erreurs.join(' | ')}`);
    await contexte.close();
  });

  it('équipe · solde, paiement et pixels oui ; gestion des comptes non', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/pub', titre: 'Pub' });
    await page.locator('#pub-comptes').waitFor();
    assert.equal(await page.locator('#btn-compte-ajouter').count(), 0);
    assert.equal(await page.locator('[id^="btn-modifier-"], [id^="btn-actif-"]').count(), 0);
    await page.locator('#btn-solde-cp100').waitFor();
    await controlesMiseEnPage(page);
    await capture(page, 'pub-05-equipe');
    await page.locator('#btn-solde-cp100').click();
    await viderToasts(page);
    await remplir(page, '#form-solde-cp100', { solde: '95' });
    await envoyer(page, '#form-solde-cp100');
    await toastVisible(page, 'Solde de Compte 100 mis à jour.');
    assert.equal((await adminGet('comptesPub/cp100')).soldeDuUsdCents, 9500);
    await page.locator('#btn-payer-cp100').click();
    await viderToasts(page);
    await remplir(page, '#form-payer-cp100', { usd: '95' });
    await envoyer(page, '#form-payer-cp100');
    await toastVisible(page, 'Paiement enregistré pour Compte 100.');
    assert.equal((await adminGet('comptesPub/cp100')).soldeDuUsdCents, 0);
    await page.locator('#btn-pixel-ajouter').click();
    await remplir(page, '#form-pixel', { nom: 'Équipe', idPixel: 'EEEEEEEE55', plateforme: 'meta' });
    await viderToasts(page);
    await envoyer(page, '#form-pixel');
    await toastVisible(page, 'Pixel ajouté.');
    assert.deepEqual(erreurs, [], `erreurs JavaScript : ${erreurs.join(' | ')}`);
    await contexte.close();
  });

  it('mise en page : 360 px, arabe (RTL), ordinateur', async () => {
    const a = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/pub', titre: 'Pub', viewport: { width: 360, height: 740 } });
    await a.page.locator('#pub-comptes').waitFor();
    await controlesMiseEnPage(a.page);
    await capture(a.page, 'pub-06-360');
    await a.page.locator('#btn-langue').click();
    await a.page.waitForFunction(() => document.documentElement.dir === 'rtl');
    await a.page.getByRole('heading', { level: 1, name: 'الإشهار' }).waitFor();
    await a.page.locator('#pub-comptes').waitFor();
    await controlesMiseEnPage(a.page);
    await capture(a.page, 'pub-07-arabe');
    await a.page.locator('#btn-langue').click();
    await a.page.waitForFunction(() => document.documentElement.dir === 'ltr');
    await a.page.waitForTimeout(800);
    assert.deepEqual(a.erreurs, [], `erreurs JavaScript : ${a.erreurs.join(' | ')}`);
    await a.contexte.close();
    const pc = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/pub', titre: 'Pub', viewport: { width: 1280, height: 800 } });
    await pc.page.locator('#pub-comptes').waitFor();
    await controlesMiseEnPage(pc.page);
    await capture(pc.page, 'pub-08-ordinateur');
    assert.deepEqual(pc.erreurs, [], `erreurs JavaScript : ${pc.erreurs.join(' | ')}`);
    await pc.contexte.close();
  });
});
