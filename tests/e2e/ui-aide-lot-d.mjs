// =============================================================================
// tests/e2e/ui-aide-lot-d.mjs — Outils communs de ui-equipe.test.mjs et ui-reglages.test.mjs
// (amorçage REST des émulateurs, serveur statique, page Playwright, captures, contrôles de mise en page).
// Même principe que ui-base.test.mjs : le SDK Firebase (gstatic) est servi depuis node_modules/firebase,
// et les ports d'émulateur de l'environnement sont redirigés dans la page.
// Ce fichier n'est pas un test (il ne se termine pas par .test.mjs).
// =============================================================================
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { firebaseConfig } from '../../config/firebase-config.js';

export const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const FS = process.env.FIRESTORE_EMULATOR_HOST;
export const AU = process.env.FIREBASE_AUTH_EMULATOR_HOST;
export const PROJET = process.env.GCLOUD_PROJECT || 'demo-crm';
export const CAPTURES = process.env.CAPTURES_DIR || path.join(os.tmpdir(), 'hichem-ui-captures');
export const MDP = 'motdepasse-test-1';

function chargerPlaywright() {
  const req = createRequire(import.meta.url);
  try { return req('playwright'); } catch { /* essai global */ }
  try { return req(path.join(execSync('npm root -g').toString().trim(), 'playwright')); } catch { return null; }
}
export const playwright = chargerPlaywright();
export const SAUTER = !FS || !AU ? 'émulateurs absents (lancer via firebase emulators:exec)' : (!playwright ? 'playwright introuvable' : false);

// ---------------------------------------------------------------------------
// Amorçage par REST (jeton « owner » : contourne les règles)
// ---------------------------------------------------------------------------
function enc(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'string') return { stringValue: v };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(enc) } };
  return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, enc(x)])) } };
}
function dec(v) {
  if ('nullValue' in v) return null;
  if ('stringValue' in v) return v.stringValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('arrayValue' in v) return (v.arrayValue.values ?? []).map(dec);
  if ('mapValue' in v) return Object.fromEntries(Object.entries(v.mapValue.fields ?? {}).map(([k, x]) => [k, dec(x)]));
  return null;
}
const base = () => `http://${FS}/v1/projects/${PROJET}/databases/(default)/documents`;
const AUTH_OWNER = { 'content-type': 'application/json', authorization: 'Bearer owner' };

export async function adminDelete(chemin) {
  const r = await fetch(`${base()}/${chemin}`, { method: 'DELETE', headers: AUTH_OWNER });
  if (!r.ok) throw new Error(`suppression ${chemin} : ${r.status}`);
}

export async function adminSet(chemin, data) {
  const r = await fetch(`${base()}/${chemin}`, {
    method: 'PATCH', headers: AUTH_OWNER,
    body: JSON.stringify({ fields: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, enc(v)])) }),
  });
  assert.ok(r.ok, `adminSet ${chemin}: ${r.status} ${await r.text()}`);
}
/** Lit un document (null s'il n'existe pas). */
export async function adminGet(chemin) {
  const r = await fetch(`${base()}/${chemin}`, { headers: AUTH_OWNER });
  if (r.status === 404) return null;
  assert.ok(r.ok, `adminGet ${chemin}: ${r.status}`);
  const j = await r.json();
  return Object.fromEntries(Object.entries(j.fields ?? {}).map(([k, v]) => [k, dec(v)]));
}
/** Liste les documents d'une collection : [{id, ...champs}]. */
export async function adminList(collection) {
  const sortie = [];
  let page = '';
  do {
    const r = await fetch(`${base()}/${collection}?pageSize=300${page}`, { headers: AUTH_OWNER });
    assert.ok(r.ok, `adminList ${collection}: ${r.status}`);
    const j = await r.json();
    for (const d of j.documents ?? []) sortie.push({ id: d.name.split('/').pop(), ...Object.fromEntries(Object.entries(d.fields ?? {}).map(([k, v]) => [k, dec(v)])) });
    page = j.nextPageToken ? `&pageToken=${encodeURIComponent(j.nextPageToken)}` : '';
  } while (page);
  return sortie;
}
export async function creerCompte(email) {
  const r = await fetch(`http://${AU}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: MDP, returnSecureToken: true }),
  });
  const j = await r.json();
  assert.ok(j.localId, JSON.stringify(j));
  return j.localId;
}
export async function viderEmulateurs() {
  await fetch(`http://${FS}/emulator/v1/projects/${PROJET}/databases/(default)/documents`, { method: 'DELETE' });
  await fetch(`http://${AU}/emulator/v1/projects/${PROJET}/accounts`, { method: 'DELETE' });
}
/** Remplace les règles Firestore de l'émulateur (pour simuler une écriture refusée) ; `contenu` null = règles du dépôt. */
export async function definirRegles(contenu) {
  const texte = contenu ?? await fs.readFile(path.join(RACINE, 'firestore.rules'), 'utf8');
  const r = await fetch(`http://${FS}/emulator/v1/projects/${PROJET}:securityRules`, {
    method: 'PUT', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ rules: { files: [{ name: 'firestore.rules', content: texte }] } }),
  });
  assert.ok(r.ok, `règles : ${r.status} ${await r.text()}`);
}

export const jourAlger = (ms) => new Date(ms + 3_600_000).toISOString().slice(0, 10);

// ---------------------------------------------------------------------------
// Serveur statique + page
// ---------------------------------------------------------------------------
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json', '.map': 'application/json' };

export function serveurStatique() {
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

export async function nouvellePage(navigateur, baseUrl, viewport, options = {}) {
  const contexte = await navigateur.newContext({ viewport, locale: 'fr-FR', timezoneId: 'Africa/Algiers', acceptDownloads: true, ...options });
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
  // Une attente qui échoue laisse une capture d'écran (echec-N.png) pour comprendre pourquoi.
  const attendre = page.waitForFunction.bind(page);
  let echecs = 0;
  page.waitForFunction = async (...a) => {
    try { return await attendre(...a); } catch (e) { await capture(page, `echec-${++echecs}`).catch(() => {}); throw e; }
  };
  page.on('pageerror', (e) => erreurs.push(String(e)));
  if (process.env.UI_DEBUG) {
    page.on('console', (m) => console.log(`[page ${m.type()}] ${m.text()}`));
    page.on('response', (r) => { if (r.status() >= 400) console.log(`[http ${r.status()}] ${r.url()}`); });
  }
  // Erreurs « normales » ignorées : réseau d'émulateur et refus de permission attendus par certains parcours.
  page.on('console', (m) => { if (m.type() === 'error' && !/WebChannelConnection|Failed to load resource|permission-denied|Missing or insufficient permissions/.test(m.text())) erreurs.push(m.text()); });
  const aller = async (hash = '#/aujourdhui') => {
    await page.goto(`${baseUrl}/index.html?emu${hash}`);
    await page.locator('#app .page-connexion, #app .coquille, #app .etat-erreur').first().waitFor();
  };
  return { contexte, page, erreurs, aller };
}

export async function capture(page, nom) {
  await fs.mkdir(CAPTURES, { recursive: true });
  await page.screenshot({ path: path.join(CAPTURES, `${nom}.png`), fullPage: true });
}

export async function seConnecter(page, email) {
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Mot de passe', { exact: false }).first().fill(MDP);
  await page.getByRole('button', { name: 'Se connecter' }).click();
}

export async function seDeconnecter(page) {
  await page.locator('#btn-deconnexion').click();
  await page.locator('dialog.modale').getByRole('button', { name: 'Déconnexion' }).click();
  await page.getByRole('heading', { name: 'Connexion' }).waitFor();
}

/** Va à une route interne et attend le titre h1. */
export async function allerA(page, hash, titre) {
  await page.evaluate((h) => { location.hash = h; }, hash);
  if (titre) await page.getByRole('heading', { level: 1, name: titre }).first().waitFor();
}

/** Texte sans les marques de direction U+2066/U+2069 ni les espaces insécables. */
export const norm = (s) => String(s ?? '').replace(/[\u2066\u2069]/g, '').replace(/[\u00A0\u202F]/g, ' ').replace(/\s+/g, ' ').trim();

/** Contrôles de mise en page communs : pas de défilement horizontal, cibles ≥ 48 px, aucune clé i18n visible. */
export async function controlesMiseEnPage(page) {
  const r = await page.evaluate(() => {
    const trop = document.documentElement.scrollWidth > window.innerWidth + 1;
    const petits = [...document.querySelectorAll('.btn, .menu-lien, .ligne-principal, .champ input:not([type="radio"]), .champ select, .champ textarea, .details-titre')]
      .filter((n) => n.offsetParent !== null)
      .map((n) => ({ n: n.textContent.trim().slice(0, 30), h: n.getBoundingClientRect().height }))
      .filter((x) => x.h < 47.5);
    const texteMin = Math.min(...[...document.querySelectorAll('.contenu p, .contenu span, .contenu dt, .contenu dd, .contenu label')]
      .filter((n) => n.offsetParent !== null && n.textContent.trim())
      .map((n) => parseFloat(getComputedStyle(n).fontSize)));
    const fuite = (document.body.innerText.match(/\b(null|undefined|NaN)\b|\[object Object\]|\{[a-zA-Z]+\}|\b(?:app|menu|bouton|commun|champ|executant|statut|caisse|categorie|erreur|connexion|premier|accueil|afaire|decider|duree|ecran|equipe|reglages|import)\.[a-z_]+/) ?? [null])[0];
    return { trop, petits, texteMin, fuite };
  });
  assert.equal(r.trop, false, 'défilement horizontal');
  assert.ok(!r.fuite, `texte technique affiché : ${r.fuite}`);
  assert.deepEqual(r.petits, [], 'éléments cliquables de moins de 48 px');
  if (Number.isFinite(r.texteMin)) assert.ok(r.texteMin >= 16, `texte trop petit dans le contenu : ${r.texteMin}px`);
}
