// =============================================================================
// tests/e2e/ui-base.test.mjs — Base de l'interface dans un vrai navigateur (Playwright + émulateurs).
//
// Lancement (depuis la racine du dépôt) :
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/ui-base.test.mjs"
// Variables facultatives :
//   CAPTURES_DIR=/chemin   dossier des captures (défaut : <tmp>/hichem-ui-captures)
//   NODE_PATH              si `playwright` est installé globalement (ex. /opt/node22/lib/node_modules)
//
// Ce que le test vérifie :
//   connexion (erreur lisible puis succès) → premier démarrage (« Créer les réglages ») → accueil
//   (chiffres, « À faire », action Lancer) → les 6 entrées du menu (titre, entrée active) →
//   arabe (dir=rtl) → protection XSS (nom de client piégé affiché en texte) → boutons ≥ 48 px,
//   pas de défilement horizontal → déconnexion → compte équipe (4 chiffres, sous-route admin refusée)
//   → ordinateur (menu latéral). Captures téléphone (390×844) et ordinateur (1280×800).
//
// Réseau : le SDK Firebase (www.gstatic.com) est servi depuis node_modules/firebase (mêmes fichiers
// « CDN » 10.14.1) par interception Playwright, coupée dès que l'application a démarré. Les ports d'émulateur lus dans l'environnement sont redirigés dans la page si
// ce ne sont pas 8080/9099 (valeurs codées dans src/data/firebase.js pour le navigateur).
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { firebaseConfig } from '../../config/firebase-config.js';

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const FS = process.env.FIRESTORE_EMULATOR_HOST;
const AU = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const PROJET = process.env.GCLOUD_PROJECT || 'demo-crm';
const CAPTURES = process.env.CAPTURES_DIR || path.join(os.tmpdir(), 'hichem-ui-captures');
const MDP = 'motdepasse-test-1';

function chargerPlaywright() {
  const req = createRequire(import.meta.url);
  try { return req('playwright'); } catch { /* essai global */ }
  try { return req(path.join(execSync('npm root -g').toString().trim(), 'playwright')); } catch { return null; }
}
const playwright = chargerPlaywright();
const SAUTER = !FS || !AU ? 'émulateurs absents (lancer via firebase emulators:exec)' : (!playwright ? 'playwright introuvable' : false);

// ---------------------------------------------------------------------------
// Amorçage par REST (contourne les règles : jeton « owner » de l'émulateur)
// ---------------------------------------------------------------------------
function enc(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'string') return { stringValue: v };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(enc) } };
  return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, enc(x)])) } };
}
async function adminSet(chemin, data) {
  const r = await fetch(`http://${FS}/v1/projects/${PROJET}/databases/(default)/documents/${chemin}`, {
    method: 'PATCH', headers: { 'content-type': 'application/json', authorization: 'Bearer owner' },
    body: JSON.stringify({ fields: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, enc(v)])) }),
  });
  assert.ok(r.ok, `adminSet ${chemin}: ${r.status} ${await r.text()}`);
}
async function creerCompte(email) {
  const r = await fetch(`http://${AU}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: MDP, returnSecureToken: true }),
  });
  const j = await r.json();
  assert.ok(j.localId, JSON.stringify(j));
  return j.localId;
}
async function viderEmulateurs() {
  await fetch(`http://${FS}/emulator/v1/projects/${PROJET}/databases/(default)/documents`, { method: 'DELETE' });
  await fetch(`http://${AU}/emulator/v1/projects/${PROJET}/accounts`, { method: 'DELETE' });
}

const jourAlger = (ms) => new Date(ms + 3_600_000).toISOString().slice(0, 10);

function operation(id, champs, uid, now) {
  return {
    clientId: 'cli_test', clientNom: 'Client Test', offreId: null, libelle: 'Offre 7 jours', plateforme: 'meta',
    comptePubId: null, prixDzd: 30000, budgetUsdCents: 10000, tauxAchat: 255, dureeJours: 7,
    date: jourAlger(now), commandeLe: now - 3_600_000, statut: 'en_attente', executePar: 'douaa', enregistrePar: uid,
    dateExecution: null, jourExecution: null, verifiePar: null, verifieParUid: null, verifieLe: null, erreur: null,
    nbErreurs: 0, termineLe: null, stockUsd: true, note: '', source: 'app',
    createdAt: now - 3_600_000, createdBy: uid, updatedAt: now - 3_600_000, updatedBy: uid,
    ...champs,
  };
}

async function semer() {
  const now = Date.now();
  const today = jourAlger(now);
  const uids = { admin: await creerCompte('admin@test.dz'), douaa: await creerCompte('douaa@test.dz') };
  const meta = { createdAt: now, createdBy: uids.admin, updatedAt: now, updatedBy: uids.admin };
  await adminSet(`users/${uids.admin}`, { nom: 'Hichem', email: 'admin@test.dz', role: 'admin', membre: 'dirigeant', actif: true, langue: 'fr', ...meta });
  await adminSet(`users/${uids.douaa}`, { nom: 'Douaa', email: 'douaa@test.dz', role: 'equipe', membre: 'douaa', actif: true, langue: 'fr', ...meta });
  const client = (id, nom, soldeDzd, extra = {}) => adminSet(`clients/${id}`, {
    nom, nomRecherche: nom.toLowerCase(), telephone: '0555123456', telKey: '555123456', instagram: '', notes: '',
    studio: false, archive: false, soldeOuvertureDzd: 0, soldeDzd, detteDepuis: soldeDzd > 0 ? today : null,
    creditMaxDzd: null, promesse: null, derniereRelance: null, source: 'app', ...meta, ...extra,
  });
  await client('cli_test', 'Client Test', 60000);
  // Nom piégé : doit s'afficher tel quel, sans exécuter de code.
  await client('cli_xss', '<img src=x onerror="window.__xss=1">', 5000, { creditMaxDzd: 1000 });
  await adminSet('operations/ope_attente', operation('ope_attente', {}, uids.admin, now));
  await adminSet('operations/ope_lancee', operation('ope_lancee', {
    statut: 'lance', dateExecution: now - 1_800_000, jourExecution: today,
  }, uids.douaa, now));
  await adminSet('encaissements/enc_1', {
    clientId: 'cli_test', clientNom: 'Client Test', date: today, caisse: 'liquide', montantDzd: 12000, montantUsdCents: 0,
    operationId: null, note: '', source: 'app', ...meta,
  });
  return uids;
}

// ---------------------------------------------------------------------------
// Serveur statique + page
// ---------------------------------------------------------------------------
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json', '.map': 'application/json' };

function serveurStatique() {
  return new Promise((ok) => {
    const srv = http.createServer(async (req, res) => {
      try {
        const url = new URL(req.url, 'http://x');
        let p = path.normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, '');
        if (p === '' || p === '.') p = 'index.html';
        const fichier = path.join(RACINE, p);
        if (!fichier.startsWith(RACINE + path.sep) || fichier.includes(`${path.sep}node_modules${path.sep}`)) { res.writeHead(403).end(); return; }
        const data = await fs.readFile(fichier);
        res.writeHead(200, { 'content-type': TYPES[path.extname(fichier)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
        res.end(data);
      } catch { res.writeHead(404).end(); }
    });
    srv.listen(0, '127.0.0.1', () => ok(srv));
  });
}

async function nouvellePage(navigateur, base, viewport) {
  const contexte = await navigateur.newContext({ viewport, locale: 'fr-FR', timezoneId: 'Africa/Algiers' });
  await contexte.route(/^https:\/\/www\.gstatic\.com\/firebasejs\/10\.14\.1\/(firebase-(?:app|auth|firestore)\.js)$/, async (route) => {
    const nom = route.request().url().split('/').pop();
    route.fulfill({ status: 200, contentType: 'text/javascript', body: await fs.readFile(path.join(RACINE, 'node_modules/firebase', nom)) });
  });
  await contexte.addInitScript(({ fsHote, auHote, cfg }) => {
    window.__HICHEM_CONFIG__ = cfg;
    // Lot 36 : le rappel du vendredi 20h ne doit pas dépendre du jour réel du test (le test dédié le réactive).
    try { localStorage.setItem('crm.sansRappelVendredi', '1'); } catch { /* ignoré */ }
    try { localStorage.setItem('crm.sansTuto', '1'); } catch { /* ignoré */ }
    const table = [['127.0.0.1:8080', fsHote], ['127.0.0.1:9099', auHote]].filter(([a, b]) => a !== b);
    if (!table.length) return;
    const re = (u) => { let s = String(u); for (const [a, b] of table) s = s.replace(`//${a}`, `//${b}`); return s; };
    const f = window.fetch.bind(window);
    // Une Request recopiée telle quelle aurait un corps en flux (upload en streaming → HTTP/2 exigé,
    // ERR_ALPN_NEGOTIATION_FAILED) : on relit le corps en mémoire.
    window.fetch = async (i, o) => {
      if (typeof i === 'string' || i instanceof URL) return f(re(i), o);
      const u = re(i.url);
      if (u === i.url) return f(i, o);
      const corps = ['GET', 'HEAD'].includes(i.method) ? undefined : await i.clone().arrayBuffer();
      return f(new Request(u, { method: i.method, headers: i.headers, body: corps, mode: i.mode, credentials: i.credentials, signal: i.signal }), o);
    };
    const open = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (m, u, ...r) { return open.call(this, m, re(u), ...r); };
  }, { fsHote: FS, auHote: AU, cfg: { ...firebaseConfig, projectId: PROJET } });
  const page = await contexte.newPage();
  const erreurs = [];
  page.on('pageerror', (e) => erreurs.push(String(e)));
  if (process.env.UI_DEBUG) {
    page.on('console', (m) => console.log(`[page ${m.type()}] ${m.text()}`));
    page.on('requestfailed', (r) => console.log(`[échec] ${r.url()} ${r.failure()?.errorText}`));
    page.on('response', (r) => { if (r.status() >= 400) console.log(`[http ${r.status()}] ${r.url()}`); });
  }
  page.on('console', (m) => { if (m.type() === 'error' && !/WebChannelConnection|Failed to load resource/.test(m.text())) erreurs.push(m.text()); });
  // Une fois le SDK chargé, l'interception ne sert plus : on la coupe (requêtes Firestore directes).
  const aller = async (hash = '#/aujourdhui') => {
    await page.goto(`${base}/index.html?emu${hash}`);
    await page.locator('#app .page-connexion, #app .coquille, #app .etat-erreur').first().waitFor();
    await contexte.unrouteAll();
  };
  return { contexte, page, erreurs, aller };
}

async function capture(page, nom) {
  await fs.mkdir(CAPTURES, { recursive: true });
  await page.screenshot({ path: path.join(CAPTURES, `${nom}.png`), fullPage: true });
}

async function seConnecter(page, email) {
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Mot de passe', { exact: false }).first().fill(MDP);
  await page.getByRole('button', { name: 'Se connecter' }).click();
}

/** Contrôles de mise en page communs : pas de défilement horizontal, cibles ≥ 48 px. */
async function controlesMiseEnPage(page) {
  const r = await page.evaluate(() => {
    const trop = document.documentElement.scrollWidth > window.innerWidth + 1;
    const petits = [...document.querySelectorAll('.btn, .menu-lien, .ligne-principal, .champ input, .champ select, .details-titre')]
      .filter((n) => n.offsetParent !== null)
      .map((n) => ({ n: n.textContent.trim().slice(0, 30), h: n.getBoundingClientRect().height }))
      .filter((x) => x.h < 47.5);
    const texteMin = Math.min(...[...document.querySelectorAll('.contenu p, .contenu span, .contenu dt, .contenu dd, .contenu label')]
      .filter((n) => n.offsetParent !== null && n.textContent.trim())
      .map((n) => parseFloat(getComputedStyle(n).fontSize)));
    const fuite = (document.body.innerText.match(/\b(null|undefined|NaN)\b|\[object Object\]|\{[a-zA-Z]+\}|\b(?:app|menu|bouton|commun|champ|executant|statut|caisse|categorie|erreur|connexion|premier|accueil|afaire|decider|duree|ecran)\.[a-z_]+/) ?? [null])[0];
    return { trop, petits, texteMin, fuite };
  });
  assert.equal(r.trop, false, 'défilement horizontal');
  assert.ok(!r.fuite, `texte technique affiché : ${r.fuite}`);
  assert.deepEqual(r.petits, [], 'éléments cliquables de moins de 48 px');
  if (Number.isFinite(r.texteMin)) assert.ok(r.texteMin >= 16, `texte trop petit dans le contenu : ${r.texteMin}px`);
}

// ---------------------------------------------------------------------------
describe('UI de base (navigateur + émulateurs)', { skip: SAUTER, timeout: 180_000 }, () => {
  let navigateur, serveur, base;

  before(async () => {
    await viderEmulateurs();
    await semer();
    serveur = await serveurStatique();
    base = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => {
    await navigateur?.close();
    serveur?.close();
  });

  it('téléphone : connexion, premier démarrage, accueil, 6 entrées, arabe, déconnexion', async () => {
    const { page, contexte, erreurs, aller } = await nouvellePage(navigateur, base, { width: 390, height: 844 });
    await aller();

    // Connexion : mauvais mot de passe → message simple
    await page.getByRole('heading', { name: 'Connexion' }).waitFor();
    await capture(page, 'tel-01-connexion');
    await page.getByLabel('E-mail').fill('admin@test.dz');
    await page.getByLabel('Mot de passe', { exact: false }).first().fill('mauvais-mdp');
    await page.getByRole('button', { name: 'Se connecter' }).click();
    await page.getByText('E-mail ou mot de passe incorrect.').waitFor();
    // Champs requis vides → erreurs visibles
    await page.getByLabel('E-mail').fill('');
    await page.getByRole('button', { name: 'Se connecter' }).click();
    await page.getByText('Ce champ est obligatoire.').first().waitFor();
    assert.equal(await page.getByLabel('E-mail').getAttribute('aria-invalid'), 'true');
    await capture(page, 'tel-02-connexion-erreurs');

    // Connexion admin → premier démarrage
    await seConnecter(page, 'admin@test.dz');
    await page.getByRole('heading', { name: 'Bienvenue !' }).waitFor();
    await capture(page, 'tel-03-premier-demarrage');
    await page.getByRole('button', { name: 'Créer les réglages' }).click();

    // Accueil
    await page.getByRole('heading', { name: 'Aujourd’hui' }).waitFor();
    await page.locator('#chiffre-encaisse').waitFor();
    assert.equal(await page.locator('.grille-chiffres > .chiffre').count(), 5, '5 chiffres pour l’admin');
    assert.match(await page.locator('#chiffre-encaisse .chiffre-valeur').textContent(), /12\s000\sDA/);
    assert.match(await page.locator('#chiffre-a-encaisser .chiffre-valeur').textContent(), /65\s000\sDA/);
    assert.equal((await page.locator('#chiffre-lances .chiffre-valeur').textContent()).trim(), '1');
    await page.locator('#btn-nouveau-sponsoring').waitFor();
    assert.equal(await page.locator('.menu .menu-lien').count(), 6, 'exactement 6 entrées de menu');
    assert.equal(await page.locator('.menu-lien[aria-current="page"]').getAttribute('data-menu'), 'aujourdhui');
    // XSS : le nom piégé est du texte
    await page.locator('#a-decider').getByText('<img src=x onerror="window.__xss=1">', { exact: false }).first().waitFor();
    assert.equal(await page.evaluate(() => window.__xss), undefined, 'aucun code injecté exécuté');
    assert.equal(await page.locator('#a-decider img').count(), 0);
    await page.locator('#a-faire').getByText('À lancer : Client Test').waitFor();
    await page.locator('#a-faire').getByText('À vérifier : Client Test').waitFor();
    await controlesMiseEnPage(page);
    await capture(page, 'tel-04-aujourdhui');

    // Action directe : Lancer
    await page.locator('#a-faire .ligne', { hasText: 'À lancer : Client Test' }).getByRole('button', { name: 'Lancer' }).click();
    await page.locator('dialog.modale').getByRole('button', { name: 'Lancer' }).click();
    await page.getByText('Sponsoring lancé.').waitFor();
    await page.locator('#a-faire').getByText('À lancer : Client Test').waitFor({ state: 'detached' });
    assert.equal((await page.locator('#chiffre-lances .chiffre-valeur').textContent()).trim(), '2');

    // Action directe : Vérifier (admin = Dirigeant, vérifie en son nom)
    await page.locator('#a-faire .ligne', { hasText: 'À vérifier' }).first().getByRole('button', { name: 'Vérifier' }).click();
    await page.locator('dialog.modale').getByText('Vous vérifiez en votre nom : Dirigeant.').waitFor();
    await capture(page, 'tel-05-verifier');
    await page.locator('dialog.modale').getByRole('button', { name: 'Vérifier' }).click();
    await page.getByText('Vérification enregistrée.').waitFor();

    // « Détails » replié puis ouvert
    await page.locator('#accueil-onglet-plus').click();
    const details = page.locator('details.details:not(#fete-badges)');
    assert.equal(await details.getAttribute('open'), null);
    await details.locator('summary').click();
    await details.getByText('Reçu ce mois').waitFor();

    // Les 6 entrées
    const entrees = [['clients', 'Clients'], ['argent', 'Argent'], ['pub', 'Pub'], ['equipe', 'Équipe'], ['reglages', 'Réglages'], ['aujourdhui', 'Aujourd’hui']];
    for (const [cle, titre] of entrees) {
      await page.locator(`.menu-lien[data-menu="${cle}"]`).click();
      await page.getByRole('heading', { level: 1, name: titre }).waitFor();
      assert.equal(await page.locator('.menu-lien[aria-current="page"]').getAttribute('data-menu'), cle);
      assert.ok(page.url().endsWith(`#/${cle}`));
      await controlesMiseEnPage(page);
      await capture(page, `tel-06-${cle}`);
    }
    // Sous-routes et route inconnue
    await page.evaluate(() => { location.hash = '#/clients/cli_test'; });
    await page.getByRole('heading', { level: 1, name: 'Fiche client' }).waitFor();
    assert.equal(await page.locator('.menu-lien[aria-current="page"]').getAttribute('data-menu'), 'clients');
    await page.locator('#btn-nouveau-sponsoring').count();
    await page.evaluate(() => { location.hash = '#/nouveau-sponsoring?client=cli_test'; });
    await page.getByRole('heading', { level: 1, name: 'Nouveau sponsoring' }).waitFor();
    await page.evaluate(() => { location.hash = '#/nimporte'; });
    await page.getByRole('heading', { level: 1, name: 'Page introuvable' }).waitFor();
    await page.evaluate(() => { location.hash = '#/equipe/paie'; });
    await page.getByRole('heading', { level: 1, name: 'Équipe' }).waitFor();
    assert.equal(await page.getByText('Réservé au responsable').count(), 0, 'l’admin voit la paie');

    // Arabe
    await page.evaluate(() => { location.hash = '#/aujourdhui'; });
    await page.locator('#chiffre-encaisse').waitFor();
    await page.locator('#btn-langue').click();
    await page.waitForFunction(() => document.documentElement.dir === 'rtl');
    assert.equal(await page.evaluate(() => document.documentElement.lang), 'ar');
    await page.locator('.menu-lien[data-menu="clients"]', { hasText: 'الزبائن' }).waitFor();
    await page.locator('#chiffre-encaisse').waitFor();
    await controlesMiseEnPage(page);
    await capture(page, 'tel-07-arabe');
    await page.locator('#btn-langue').click();
    await page.waitForFunction(() => document.documentElement.dir === 'ltr');

    // Déconnexion
    await page.locator('#btn-deconnexion').click();
    await page.locator('dialog.modale').getByRole('button', { name: 'Déconnexion' }).click();
    await page.getByRole('heading', { name: 'Connexion' }).waitFor();

    // Compte équipe : 4 chiffres, rien d'admin
    await seConnecter(page, 'douaa@test.dz');
    await page.locator('#chiffre-encaisse').waitFor();
    assert.equal(await page.locator('.grille-chiffres > .chiffre').count(), 4, '4 chiffres pour l’équipe');
    assert.equal(await page.locator('#a-decider').count(), 0, 'pas de « À décider » pour l’équipe');
    await controlesMiseEnPage(page);
    assert.equal(await page.locator('.menu .menu-lien').count(), 6);
    await capture(page, 'tel-08-equipe-aujourdhui');
    // Petit téléphone (360 px, largeur de référence du cahier des charges)
    await page.setViewportSize({ width: 360, height: 740 });
    await controlesMiseEnPage(page);
    const tronques = await page.evaluate(() => [...document.querySelectorAll('.menu-court')]
      .filter((n) => n.scrollWidth > n.clientWidth + 1).map((n) => n.textContent));
    assert.deepEqual(tronques, [], 'libellés du menu tronqués à 360 px');
    await capture(page, 'tel-08b-equipe-360');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => { location.hash = '#/equipe/paie'; });
    await page.getByText('Réservé au responsable').waitFor();
    await capture(page, 'tel-09-equipe-reserve');

    assert.deepEqual(erreurs, [], `erreurs JavaScript : ${erreurs.join(' | ')}`);
    await contexte.close();
  });

  it('ordinateur : menu latéral et accueil', async () => {
    const { page, contexte, erreurs, aller } = await nouvellePage(navigateur, base, { width: 1280, height: 800 });
    await aller();
    await seConnecter(page, 'admin@test.dz');
    await page.locator('#chiffre-encaisse').waitFor();
    const boite = await page.locator('nav.menu').boundingBox();
    assert.ok(boite.height > 400 && boite.width < 300, `menu latéral attendu, obtenu ${JSON.stringify(boite)}`);
    assert.ok(await page.locator('.menu-long').first().isVisible());
    await controlesMiseEnPage(page);
    await capture(page, 'pc-01-aujourdhui');
    await page.locator('.menu-lien[data-menu="clients"]').click();
    await page.getByRole('heading', { level: 1, name: 'Clients' }).waitFor();
    await capture(page, 'pc-02-clients');
    assert.deepEqual(erreurs, [], `erreurs JavaScript : ${erreurs.join(' | ')}`);
    await contexte.close();
  });
});
