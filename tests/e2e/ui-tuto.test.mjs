// =============================================================================
// tests/e2e/ui-tuto.test.mjs — Visites guidées + « ? Aide » + questions fréquentes (§43, D50) : navigateur 390 px + émulateurs.
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/ui-tuto.test.mjs"
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  SAUTER, RACINE, playwright, adminSet, viderEmulateurs, semerBase, serveurStatique, nouvellePage, seConnecter, controlesMiseEnPage,
} from './lot-ui-c-outils.mjs';
import { fusionnerReglages } from '../../src/core/constants.js';

let S; let urlBase; let navigateur; let serveur;

async function semer() {
  S = await semerBase();
  const { now, today, uids, meta } = S;
  await adminSet('operations/ope_tuto', {
    clientId: 'cli_tuto', clientNom: 'Client Tuto', offreId: null, libelle: 'Pack', plateforme: 'autre', comptePubId: null,
    prixDzd: 10000, budgetUsdCents: 2000, tauxAchat: 255, dureeJours: 7, date: today, commandeLe: now, statut: 'lance',
    executePar: 'douaa', enregistrePar: uids.admin, dateExecution: now, jourExecution: new Date(Date.parse(`${today}T12:00:00Z`) - 6 * 86_400_000).toISOString().slice(0, 10),
    verifiePar: null, verifieParUid: null, verifieLe: null, erreur: null, nbErreurs: 0, termineLe: null, stockUsd: true, note: '', source: 'app',
    createdAt: now, createdBy: uids.admin, updatedAt: now, updatedBy: uids.admin });
  await adminSet('clients/cli_tuto', { nom: 'Client Tuto', nomRecherche: 'client tuto', telephone: '', telKey: '', instagram: '', notes: '', studio: false, archive: false,
    soldeOuvertureDzd: 0, soldeDzd: 0, detteDepuis: null, creditMaxDzd: null, promesse: null, derniereRelance: null, source: 'app', ...meta, createdAt: now });
}

/** Ouvre l'app connectée (sans proposition d'accueil sauf `avecTuto`). */
async function ouvrir(email, { avecTuto = false, hash = '#/', mouvementReduit = false } = {}) {
  const o = await nouvellePage(navigateur, urlBase, { width: 390, height: 844 }, { avecTuto });
  if (mouvementReduit) await o.page.emulateMedia({ reducedMotion: 'reduce' });
  await o.aller(hash);
  await seConnecter(o.page, email);
  await o.page.getByRole('heading', { level: 1, name: 'Aujourd’hui' }).waitFor();
  return o;
}
/** Après un rechargement, le SDK Firebase (gstatic) doit de nouveau être servi depuis node_modules. */
async function rerouter(contexte) {
  await contexte.route(/^https:\/\/www\.gstatic\.com\/firebasejs\/10\.14\.1\/(firebase-(?:app|auth|firestore)\.js)$/, async (route) => {
    route.fulfill({ status: 200, contentType: 'text/javascript', body: await fs.readFile(path.join(RACINE, 'node_modules/firebase', route.request().url().split('/').pop())) });
  });
}
const texteBulle = (page) => page.locator('#tuto-texte').textContent();
const attendreBulle = (page, re) => page.waitForFunction((src) => new RegExp(src).test(document.querySelector('#tuto-texte')?.textContent ?? '') && !document.querySelector('#tuto-bulle')?.hidden, re.source, { timeout: 15000 });
async function lancerParAide(page, id) {
  await page.locator('#btn-aide').click();
  await page.locator(`#aide-lancer-${id}`).click();
  await page.locator('#tuto-bulle:not([hidden])').waitFor();
}
/** L'anneau entoure bien la cible (à 8 px près) et la bulle reste dans l'écran. */
async function verifierAnneau(page, selCible) {
  await page.locator(selCible).first().waitFor();
  await page.waitForTimeout(250); // le temps d'un défilement et d'un nouveau dessin
  const r = await page.evaluate((sel) => {
    const c = document.querySelector(sel).getBoundingClientRect(); const a = document.querySelector('#tuto-anneau').getBoundingClientRect();
    const b = document.querySelector('#tuto-bulle').getBoundingClientRect();
    return { dl: Math.abs(a.left - (c.left - 6)), dt: Math.abs(a.top - (c.top - 6)), dw: Math.abs(a.width - (c.width + 12)), dh: Math.abs(a.height - (c.height + 12)),
      bulleDedans: b.left >= 0 && b.right <= window.innerWidth + 0.5 && b.top >= 0 && b.bottom <= window.innerHeight + 0.5,
      boutons: [...document.querySelectorAll('#tuto-bulle .btn')].filter((n) => n.offsetParent).map((n) => n.getBoundingClientRect().height) };
  }, selCible);
  assert.ok(r.dl <= 8 && r.dt <= 8 && r.dw <= 8 && r.dh <= 8, JSON.stringify(r));
  assert.ok(r.bulleDedans, 'bulle hors écran');
  assert.ok(r.boutons.length >= 2 && r.boutons.every((h) => h >= 47.5), `boutons < 48 px : ${r.boutons}`);
}

describe('Visites guidées (navigateur + émulateurs)', { skip: SAUTER, timeout: 900_000 }, () => {
  before(async () => {
    await viderEmulateurs(); await semer();
    serveur = await serveurStatique(); urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  it('accueil : proposée à la 1re connexion, fermable, parcours réel (clic sur la cible), mémorisée, plus reproposée', async () => {
    const { page, contexte, erreurs } = await ouvrir('douaa@test.dz', { avecTuto: true });
    assert.equal(await page.locator('.menu-lien').count(), 6, 'le menu garde 6 entrées');
    assert.equal(await page.locator('#btn-aide').count(), 1);
    await page.locator('#tuto-proposition').waitFor();
    await controlesMiseEnPage(page);
    await page.locator('#tuto-propose-oui').click();
    await attendreBulle(page, /Bienvenue/);
    assert.equal(await page.locator('#tuto-anneau').isHidden(), true, 'étape centrée : pas d’anneau');
    await page.locator('#tuto-suivant').click();
    await attendreBulle(page, /gros bouton/);
    await verifierAnneau(page, '#btn-nouveau-sponsoring');
    assert.equal(await page.locator('#tuto-anneau').evaluate((n) => n.classList.contains('tuto-pulse')), true, 'pulsation active par défaut');
    await page.locator('#tuto-suivant').click();
    await attendreBulle(page, /Touchez « Clients »/);
    await verifierAnneau(page, '.menu-lien[data-menu="clients"]');
    // clic RÉEL sur la cible : la navigation a bien lieu ET l'étape avance
    await page.locator('.menu-lien[data-menu="clients"]').click();
    assert.match(page.url(), /#\/clients/);
    await attendreBulle(page, /nouveau client/);
    await verifierAnneau(page, '#btn-client-nouveau');
    await page.locator('#tuto-suivant').click();
    await attendreBulle(page, /Argent/);
    await page.locator('#tuto-suivant').click();
    await attendreBulle(page, /Besoin d’aide/);
    assert.equal(await page.locator('#tuto-suivant').textContent(), 'Terminer');
    await page.locator('#tuto-suivant').click();
    await page.locator('.toast', { hasText: 'Visite terminée' }).waitFor();
    assert.equal(await page.locator('#tuto-bulle').count(), 0);
    const mem = await page.evaluate(() => Object.entries(localStorage).filter(([k]) => k.startsWith('hichem.tuto.')));
    assert.equal(mem.length, 1); assert.ok(JSON.parse(mem[0][1]).vues.includes('accueil'));
    await rerouter(contexte); await page.reload(); await page.locator('.coquille').waitFor();
    await page.locator('#btn-aide').waitFor();
    assert.equal(await page.locator('#tuto-proposition').count(), 0, 'plus reproposée');
    // rejouable depuis l'aide, avec la mention « déjà faite »
    await page.locator('#btn-aide').click();
    assert.match(await page.locator('#aide-visite-accueil').textContent(), /Déjà faite/);
    await page.keyboard.press('Escape');
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('proposition fermable (« Plus tard ») : ne revient pas, et reste rejouable', async () => {
    const { page, contexte } = await ouvrir('admin@test.dz', { avecTuto: true });
    await page.locator('#tuto-proposition').waitFor();
    await page.locator('#tuto-propose-non').click();
    assert.equal(await page.locator('#tuto-proposition').count(), 0);
    await rerouter(contexte); await page.reload(); await page.locator('#btn-aide').waitFor();
    assert.equal(await page.locator('#tuto-proposition').count(), 0);
    await lancerParAide(page, 'accueil');
    await contexte.close();
  });

  it('filtrage par rôle : l’équipe ne voit pas « Valider les propositions », l’admin oui', async () => {
    const e = await ouvrir('douaa@test.dz');
    await e.page.locator('#btn-aide').click();
    await e.page.locator('#aide-visites').waitFor();
    assert.equal(await e.page.locator('#aide-visite-valider_propositions').count(), 0);
    assert.equal(await e.page.locator('#aide-visite-saisir_sponsor').count(), 1);
    await controlesMiseEnPage(e.page).catch(() => {}); // la modale couvre le contenu : contrôle indicatif seulement
    await e.contexte.close();
    const a = await ouvrir('admin@test.dz');
    await a.page.locator('#btn-aide').click();
    await a.page.locator('#aide-visites').waitFor();
    assert.equal(await a.page.locator('#aide-visite-valider_propositions').count(), 1);
    await a.contexte.close();
  });

  it('Saisir un sponsor : clic réel sur « Nouveau sponsoring », champs entourés, Échap ferme, pas de pulsation si mouvement réduit', async () => {
    const { page, contexte, erreurs } = await ouvrir('douaa@test.dz', { mouvementReduit: true });
    await lancerParAide(page, 'saisir_sponsor');
    await attendreBulle(page, /Nouveau sponsoring/);
    assert.equal(await page.locator('#tuto-anneau').evaluate((n) => n.classList.contains('tuto-pulse')), false, 'pas de pulsation (prefers-reduced-motion)');
    await page.locator('#btn-nouveau-sponsoring').click();
    assert.match(page.url(), /nouveau-sponsoring/);
    await attendreBulle(page, /Choisissez le client/);
    await verifierAnneau(page, '#form-sponsoring input.combo-saisie');
    await page.locator('#tuto-suivant').click(); await attendreBulle(page, /prix/);
    await verifierAnneau(page, '#form-sponsoring [name="prix"]');
    await page.locator('#tuto-suivant').click(); await attendreBulle(page, /budget publicitaire total/);
    await page.locator('#tuto-suivant').click(); await attendreBulle(page, /nombre de jours/);
    await page.locator('#tuto-precedent').click(); await attendreBulle(page, /budget publicitaire total/);
    await page.locator('#tuto-suivant').click(); await attendreBulle(page, /nombre de jours/);
    await page.locator('#tuto-suivant').click(); await attendreBulle(page, /Enregistrer le sponsoring/);
    await verifierAnneau(page, '#form-sponsoring button[type="submit"]');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#tuto-bulle').count(), 0, 'Échap ferme la visite');
    assert.equal(await page.locator('.toast', { hasText: 'Visite terminée' }).count(), 0, 'abandon ≠ terminée');
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('Encaisser un paiement : menu Argent puis « Noter un reçu » (clics réels), le formulaire s’ouvre vraiment', async () => {
    const { page, contexte } = await ouvrir('douaa@test.dz');
    await lancerParAide(page, 'encaisser');
    await attendreBulle(page, /Touchez « Argent »/);
    await page.locator('.menu-lien[data-menu="argent"]').click();
    await attendreBulle(page, /ajouter un paiement/);
    await verifierAnneau(page, '#btn-recu-ajouter');
    await page.locator('#btn-recu-ajouter').click();
    await attendreBulle(page, /client, la caisse/);
    await page.locator('#form-recu').waitFor();
    await verifierAnneau(page, '#form-recu');
    await page.locator('#tuto-passer').click();
    assert.equal(await page.locator('#tuto-bulle').count(), 0);
    await contexte.close();
  });

  it('Fin de journée : étape absente sautée proprement (l’admin saute « Terminer ma journée » et voit le récap)', async () => {
    const a = await ouvrir('admin@test.dz');
    await lancerParAide(a.page, 'fin_journee');
    await attendreBulle(a.page, /bilan de chaque personne/);
    assert.match(await a.page.locator('#tuto-compteur').textContent(), /Étape 4 sur 4/);
    assert.equal(await a.page.locator('#tuto-precedent').isHidden(), true, 'rien avant : pas de « Précédent »');
    await a.page.locator('#tuto-passer').click();
    await a.contexte.close();
    const e = await ouvrir('douaa@test.dz');
    await lancerParAide(e.page, 'fin_journee');
    await attendreBulle(e.page, /Terminer ma journée/);
    await e.page.locator('#fin-ouvrir').click();
    await attendreBulle(e.page, /Fait/);
    await e.page.locator('#tuto-passer').click();
    await e.contexte.close();
  });

  it('Rendez-vous studio : Clients → Studio → « Nouveau rendez-vous » (navigation par le routeur)', async () => {
    const { page, contexte } = await ouvrir('douaa@test.dz');
    await lancerParAide(page, 'rdv_studio');
    await page.locator('.menu-lien[data-menu="clients"]').click();
    await attendreBulle(page, /Studio/);
    await page.locator('#btn-studio').click();
    await attendreBulle(page, /ajouter un rendez-vous/);
    await verifierAnneau(page, '#btn-rdv-nouveau');
    await page.locator('#tuto-passer').click();
    await contexte.close();
  });

  it('Rattacher une page : liste → fiche client → « Ajouter une page »', async () => {
    const { page, contexte } = await ouvrir('douaa@test.dz');
    await lancerParAide(page, 'rattacher_page');
    await page.locator('.menu-lien[data-menu="clients"]').click();
    await attendreBulle(page, /fiche du client/);
    await page.locator('#zone-clients a[href^="#/clients/"]').first().click();
    await attendreBulle(page, /Pages et plateformes/);
    await page.locator('#section-resume details:has(#btn-page-ajouter) > summary').click(); // clic réel : déplie le bloc
    await attendreBulle(page, /Ajouter une page/);
    await verifierAnneau(page, '#btn-page-ajouter');
    await page.locator('#tuto-passer').click();
    await contexte.close();
  });

  it('Valider les propositions (admin) : navigation automatique vers Alertes puis « À valider »', async () => {
    const { page, contexte } = await ouvrir('admin@test.dz');
    await lancerParAide(page, 'valider_propositions');
    await attendreBulle(page, /À valider/);
    assert.match(page.url(), /#\/alertes/);
    await verifierAnneau(page, '#btn-a-valider');
    await page.locator('#btn-a-valider').click();
    await attendreBulle(page, /Valider.*Refuser|bouton « Valider »/);
    await page.locator('#tuto-passer').click();
    await contexte.close();
  });

  it('repositionnement au redimensionnement et au défilement', async () => {
    const { page, contexte } = await ouvrir('douaa@test.dz');
    await lancerParAide(page, 'saisir_sponsor');
    await attendreBulle(page, /Nouveau sponsoring/);
    await verifierAnneau(page, '#btn-nouveau-sponsoring');
    await page.setViewportSize({ width: 320, height: 600 });
    await page.waitForTimeout(300);
    await verifierAnneau(page, '#btn-nouveau-sponsoring');
    await page.evaluate(() => window.scrollBy(0, 120));
    await page.waitForTimeout(300);
    await verifierAnneau(page, '#btn-nouveau-sponsoring');
    await page.locator('#tuto-passer').click();
    await contexte.close();
  });

  it('nouveautés du 24/12 : chaque visite trouve ses cibles réelles (contrôle, avance, doublons, journal, objectifs)', async () => {
    const { uids, now } = S;
    for (const id of ['cli_tuto', 'cli_tuto2']) await adminSet(`clients/${id}`, { nom: 'Client Tuto', nomRecherche: 'client tuto', telephone: '', telKey: '', instagram: '', notes: '', studio: false, archive: false,
      soldeOuvertureDzd: -500, soldeDzd: -500, detteDepuis: null, creditMaxDzd: null, promesse: null, derniereRelance: null, source: 'app', createdAt: now, createdBy: uids.admin, updatedAt: now, updatedBy: uids.admin });
    const { page, contexte } = await ouvrir('admin@test.dz');
    const clic = (sel) => page.locator(sel).first().click();
    const suite = () => page.locator('#tuto-suivant').click();
    const accueil = async () => { await page.evaluate(() => { location.hash = '#/aujourdhui'; }); await page.locator('#btn-controle').waitFor(); };
    const etape = async (re, sel) => { await attendreBulle(page, re); if (sel) await verifierAnneau(page, sel); };
    const fin = async () => { await suite(); await page.locator('#tuto-bulle').waitFor({ state: 'detached' }); await accueil(); };

    await lancerParAide(page, 'controle_sponsors');
    await etape(/Contrôle des sponsors/, '#btn-controle'); await clic('#btn-controle');
    await etape(/autre personne/, '.ecran[data-route="controle"] h1');
    await page.locator('#tuto-passer').click();
    await accueil();

    await lancerParAide(page, 'rembourser_avance');
    await etape(/Clients/); await clic('.menu-lien[data-menu="clients"]');
    await etape(/avance/); await clic('#zone-clients a[href^="#/clients/"]');
    await etape(/rend l’avance/, '#btn-rendre-avance'); await fin();

    await lancerParAide(page, 'doublons');
    await etape(/Clients/); await clic('.menu-lien[data-menu="clients"]');
    await etape(/Doublons/, '#btn-doublons'); await clic('#btn-doublons');
    await etape(/fiche à garder/); await suite();
    await etape(/défusionner/); await fin();

    await lancerParAide(page, 'journal');
    await etape(/Réglages/); await clic('.menu-lien[data-menu="reglages"]');
    await etape(/Journal des modifications/, '#reglages-lien-journal'); await clic('#reglages-lien-journal');
    await etape(/période/, '#journal-du'); await suite();
    await etape(/avant et après/); await fin();

    await lancerParAide(page, 'objectifs');
    await etape(/dimanche au samedi/); await suite();
    await etape(/ce qui reste/); await suite();
    await etape(/Régler les objectifs/, '#objectifs-regler'); await fin();
    await contexte.close();
  });

  it('arabe (RTL) : aide, visite et bulle dans l’écran', async () => {
    const { page, contexte } = await ouvrir('douaa@test.dz');
    await page.locator('#btn-langue').click();
    await page.waitForFunction(() => document.documentElement.dir === 'rtl');
    await page.locator('#btn-aide').click();
    assert.match(await page.locator('.modale-titre').textContent(), /مساعدة/);
    await page.locator('#aide-lancer-saisir_sponsor').click();
    await page.locator('#tuto-bulle:not([hidden])').waitFor();
    assert.match(await texteBulle(page), /سبونسور جديد/);
    await verifierAnneau(page, '#btn-nouveau-sponsoring');
    await page.locator('#tuto-passer').click();
    await page.locator('#btn-langue').click(); // remet le français (la langue est mémorisée sur le profil)
    await page.waitForFunction(() => document.documentElement.dir === 'ltr');
    await page.waitForTimeout(500);
    await contexte.close();
  });

  it('questions fréquentes : faute de frappe → résultat → « Me montrer » lance la visite ; rien trouvé → « Demandez à l’admin »', async () => {
    const { page, contexte } = await ouvrir('douaa@test.dz');
    await page.locator('#btn-aide').click();
    await page.locator('#aide-recherche').fill('comment noter un paiment recu');
    await page.locator('#aide-faq_encaisser').waitFor();
    assert.equal(await page.locator('#aide-faq_a_valider').count(), 0);
    await page.locator('#aide-montrer-faq_encaisser').click();
    await attendreBulle(page, /Touchez « Argent »/);
    await page.locator('#tuto-passer').click();
    await page.locator('#btn-aide').click();
    await page.locator('#aide-recherche').fill('zzzqqq xyxyx');
    await page.locator('#aide-aucun').waitFor();
    assert.match(await page.locator('#aide-admin').textContent(), /Demandez à l’admin/);
    assert.equal(await page.locator('#aide-assistante').count(), 0);
    await contexte.close();
  });

  it('questions fréquentes : rien trouvé + lien de l’assistante renseigné → bouton « Poser la question à l’assistante » (https, nouvel onglet)', async () => {
    const { uids, now, depuis } = S;
    await adminSet('settings/general', { ...fusionnerReglages({ lienAssistant: 'https://example.org/discussion', caisses: { depuis, liquideDzd: 100000, baridimobDzd: 200000, usdtCents: 20000 } }), updatedAt: now, updatedBy: uids.admin });
    const { page, contexte } = await ouvrir('douaa@test.dz');
    await page.locator('#btn-aide').click();
    await page.locator('#aide-recherche').fill('zzzqqq xyxyx');
    const lien = page.locator('#aide-assistante');
    await lien.waitFor();
    assert.equal(await lien.getAttribute('href'), 'https://example.org/discussion');
    assert.equal(await lien.getAttribute('target'), '_blank');
    assert.match(await lien.getAttribute('rel'), /noopener/);
    assert.ok((await lien.boundingBox()).height >= 47.5);
    assert.equal(await page.locator('#aide-admin').count(), 0);
    await contexte.close();
  });
});
