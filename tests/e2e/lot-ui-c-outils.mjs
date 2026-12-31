// =============================================================================
// tests/e2e/lot-ui-c-outils.mjs — Outils communs de ui-argent.test.mjs et ui-pub.test.mjs
// (ce fichier ne contient aucun test : node --test ne lance que *.test.mjs).
//
// Même méthode que ui-base.test.mjs : serveur statique + Playwright + émulateurs Firestore/Auth ;
// le SDK Firebase (gstatic) est servi depuis node_modules/firebase ; amorçage par REST (jeton « owner »).
//
// ATTENTION : chaque fichier de test vide les émulateurs au démarrage. Lancez-les UN PAR UN, ou avec
// `--test-concurrency=1`.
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
import { fusionnerReglages } from '../../src/core/constants.js';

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

export const jourAlger = (ms) => new Date(ms + 3_600_000).toISOString().slice(0, 10);

// ---------------------------------------------------------------------------
// REST Firestore / Auth (contourne les règles : jeton « owner » de l'émulateur)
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
  if (!v || 'nullValue' in v) return null;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('arrayValue' in v) return (v.arrayValue.values ?? []).map(dec);
  if ('mapValue' in v) return Object.fromEntries(Object.entries(v.mapValue.fields ?? {}).map(([k, x]) => [k, dec(x)]));
  return null;
}
const base = () => `http://${FS}/v1/projects/${PROJET}/databases/(default)/documents`;
const auth = { 'content-type': 'application/json', authorization: 'Bearer owner' };

export async function adminSet(chemin, data) {
  const r = await fetch(`${base()}/${chemin}`, { method: 'PATCH', headers: auth,
    body: JSON.stringify({ fields: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, enc(v)])) }) });
  assert.ok(r.ok, `adminSet ${chemin}: ${r.status} ${await r.text()}`);
}
export async function adminGet(chemin) {
  const r = await fetch(`${base()}/${chemin}`, { headers: auth });
  if (r.status === 404) return null;
  assert.ok(r.ok, `adminGet ${chemin}: ${r.status}`);
  const j = await r.json();
  return { id: j.name.split('/').pop(), ...Object.fromEntries(Object.entries(j.fields ?? {}).map(([k, x]) => [k, dec(x)])) };
}
export async function adminList(col) {
  const sortie = [];
  let jeton = '';
  do {
    const r = await fetch(`${base()}/${col}?pageSize=300${jeton ? `&pageToken=${jeton}` : ''}`, { headers: auth });
    assert.ok(r.ok, `adminList ${col}: ${r.status}`);
    const j = await r.json();
    for (const d of j.documents ?? []) {
      sortie.push({ id: d.name.split('/').pop(), ...Object.fromEntries(Object.entries(d.fields ?? {}).map(([k, x]) => [k, dec(x)])) });
    }
    jeton = j.nextPageToken ?? '';
  } while (jeton);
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

/** Comptes de base : admin (Hichem) et équipe (Douaa), réglages complets. Renvoie {uids, now, today, meta}. */
export async function semerBase({ caisses = { liquideDzd: 100000, baridimobDzd: 200000, usdtCents: 20000 }, reglages = {} } = {}) {
  const now = Date.now();
  const today = jourAlger(now);
  const uids = { admin: await creerCompte('admin@test.dz'), douaa: await creerCompte('douaa@test.dz') };
  const meta = { createdAt: now, createdBy: uids.admin, updatedAt: now, updatedBy: uids.admin };
  await adminSet(`users/${uids.admin}`, { nom: 'Hichem', email: 'admin@test.dz', role: 'admin', membre: 'dirigeant', actif: true, langue: 'fr', ...meta });
  await adminSet(`users/${uids.douaa}`, { nom: 'Douaa', email: 'douaa@test.dz', role: 'equipe', membre: 'douaa', actif: true, langue: 'fr', ...meta });
  const depuis = jourAlger(now - 40 * 86_400_000);
  await adminSet('settings/general', { ...fusionnerReglages({ ...reglages, caisses: { depuis, ...caisses } }), updatedAt: now, updatedBy: uids.admin });
  return { uids, now, today, depuis, meta };
}

// ---------------------------------------------------------------------------
// Serveur statique + page
// ---------------------------------------------------------------------------
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json', '.map': 'application/json' };

/**
 * tracking.html déployé n'autorise que Firestore en production (connect-src). Le serveur de TEST seulement ajoute l'émulateur
 * (adresse fixe 127.0.0.1:8080 utilisée par la page, et l'hôte réel FIRESTORE_EMULATOR_HOST) : rien n'est ajouté au fichier.
 */
export function cspEmulateur(data) {
  const avant = 'connect-src https://firestore.googleapis.com;';
  const html = data.toString('utf8');
  if (!html.includes(avant)) throw new Error('CSP de tracking.html inattendue (connect-src)');
  const hotes = [...new Set(['127.0.0.1:8080', 'localhost:8080', FS].filter(Boolean))].map((h) => `http://${h}`).join(' ');
  return Buffer.from(html.replace(avant, `connect-src https://firestore.googleapis.com ${hotes};`), 'utf8');
}

export function serveurStatique() {
  return new Promise((ok) => {
    const srv = http.createServer(async (req, res) => {
      try {
        const url = new URL(req.url, 'http://x');
        let p = path.normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, '');
        if (p === '' || p === '.') p = 'index.html';
        const fichier = path.join(RACINE, p);
        if (!fichier.startsWith(RACINE + path.sep) || fichier.includes(`${path.sep}node_modules${path.sep}`)) { res.writeHead(403).end(); return; }
        let data = await fs.readFile(fichier);
        if (p === 'tracking.html') data = cspEmulateur(data);
        res.writeHead(200, { 'content-type': TYPES[path.extname(fichier)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
        res.end(data);
      } catch { res.writeHead(404).end(); }
    });
    srv.listen(0, '127.0.0.1', () => ok(srv));
  });
}

export async function nouvellePage(navigateur, urlBase, viewport, { avecRappelVendredi = false, avecTuto = false, ongletAccueil = null } = {}) {
  const contexte = await navigateur.newContext({ viewport, locale: 'fr-FR', timezoneId: 'Africa/Algiers' });
  await contexte.route(/^https:\/\/www\.gstatic\.com\/firebasejs\/10\.14\.1\/(firebase-(?:app|auth|firestore)\.js)$/, async (route) => {
    const nom = route.request().url().split('/').pop();
    route.fulfill({ status: 200, contentType: 'text/javascript', body: await fs.readFile(path.join(RACINE, 'node_modules/firebase', nom)) });
  });
  await contexte.addInitScript(({ fsHote, auHote, cfg, sansRappel, sansTuto, onglet }) => {
    window.__HICHEM_CONFIG__ = cfg;
    // Accueil court (onglets internes) : onglet ouvert d'emblée pour les parcours qui testent « Ma journée », « Objectifs »…
    if (onglet) { try { sessionStorage.setItem('hs.accueil.onglet', onglet); } catch { /* ignoré */ } }
    // Visites guidées (§43) : la proposition d'accueil ne doit pas apparaître dans les parcours des autres écrans.
    if (sansTuto) { try { localStorage.setItem('crm.sansTuto', '1'); } catch { /* ignoré */ } }
    // Lot 36 : le rappel du vendredi 20h ne doit pas dépendre du jour réel du test (le test dédié le réactive).
    if (sansRappel) { try { localStorage.setItem('crm.sansRappelVendredi', '1'); } catch { /* ignoré */ } }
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
  }, { fsHote: FS, auHote: AU, cfg: { ...firebaseConfig, projectId: PROJET }, sansRappel: !avecRappelVendredi, sansTuto: !avecTuto, onglet: ongletAccueil });
  const page = await contexte.newPage();
  const erreurs = [];
  page.on('pageerror', (e) => erreurs.push(String(e)));
  if (process.env.UI_DEBUG) {
    page.on('console', (m) => console.log(`[page ${m.type()}] ${m.text()}`));
    page.on('response', (r) => { if (r.status() >= 400) console.log(`[http ${r.status()}] ${r.url()}`); });
  }
  page.on('console', (m) => { if (m.type() === 'error' && !/WebChannelConnection|Failed to load resource/.test(m.text())) erreurs.push(m.text()); });
  const aller = async (hash = '#/aujourdhui') => {
    await page.goto(`${urlBase}/index.html?emu${hash}`);
    await page.locator('#app .page-connexion, #app .coquille, #app .etat-erreur').first().waitFor();
    await contexte.unrouteAll();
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

/** Ouvre une route, se connecte, attend le titre de l'écran. */
export async function ouvrirEcran(navigateur, urlBase, { email, hash, titre, viewport = { width: 390, height: 844 }, ongletAccueil = null }) {
  const o = await nouvellePage(navigateur, urlBase, viewport, { ongletAccueil });
  await o.aller(hash);
  await seConnecter(o.page, email);
  await o.page.getByRole('heading', { level: 1, name: titre }).waitFor();
  return o;
}

/** Contrôles de mise en page communs : pas de défilement horizontal, cibles ≥ 48 px, texte ≥ 16 px, pas de clé i18n visible. */
export async function controlesMiseEnPage(page) {
  const r = await page.evaluate(() => {
    const trop = document.documentElement.scrollWidth > window.innerWidth + 1;
    const petits = [...document.querySelectorAll('.btn, .menu-lien, .ligne-principal, .champ input, .champ select, .details-titre')]
      .filter((n) => n.offsetParent !== null)
      .map((n) => ({ n: n.textContent.trim().slice(0, 30), h: n.getBoundingClientRect().height }))
      .filter((x) => x.h < 47.5);
    const texteMin = Math.min(...[...document.querySelectorAll('.contenu p, .contenu span, .contenu dt, .contenu dd, .contenu label')]
      .filter((n) => n.offsetParent !== null && n.textContent.trim())
      .map((n) => parseFloat(getComputedStyle(n).fontSize)));
    const fuite = (document.body.innerText.match(/\b(null|undefined|NaN)\b|\[object Object\]|\{[a-zA-Z]+\}|\b(?:app|menu|bouton|commun|champ|executant|statut|caisse|categorie|erreur|connexion|premier|accueil|afaire|decider|duree|ecran|argent|pub)\.[a-z_]+/) ?? [null])[0];
    return { trop, petits, texteMin, fuite };
  });
  assert.equal(r.trop, false, 'défilement horizontal');
  assert.ok(!r.fuite, `texte technique affiché : ${r.fuite}`);
  assert.deepEqual(r.petits, [], 'éléments cliquables de moins de 48 px');
  if (Number.isFinite(r.texteMin)) assert.ok(r.texteMin >= 16, `texte trop petit dans le contenu : ${r.texteMin}px`);
}

/** Texte d'un élément (espaces insécables conservés). */
export const texte = async (page, sel) => (await page.locator(sel).first().textContent()).trim();

/** Champ « Client » unique (combobox) : taper `tape` puis toucher l'option `libelle` dans la même zone. */
export async function choisirClient(portee, nom, tape, libelle) {
  const zone = portee.locator(`[data-champ="${nom}"]`).first();
  await zone.getByRole('combobox').fill(tape);
  await zone.getByRole('option', { name: libelle, exact: true }).click();
}

// ---- Pagination numérotée (D42) ------------------------------------------------------------------------------
/** Numéro de la page courante d'une liste paginée (`#<id>-pages [aria-current="page"]`). */
export async function pageCourante(page, id) {
  return Number(await page.locator(`#${id}-pages [aria-current="page"]`).first().textContent());
}
/** Ouvre la page `n` (clic sur `#<id>-page-N`) et attend qu'elle soit marquée courante. */
export async function allerPage(page, id, n) {
  await page.locator(`#${id}-page-${n}`).click();
  await page.waitForFunction(([i, k]) => document.querySelector(`#${i}-pages [aria-current="page"]`)?.textContent.trim() === String(k), [id, n]);
}
/** Parcourt les pages (bouton « suivant ») jusqu'à ce que `selecteur` existe ; faux si la dernière page est passée. */
export async function allerA(page, id, selecteur) {
  if (await page.locator(selecteur).count()) return true;
  if (await page.locator(`#${id}-page-1`).count() && (await pageCourante(page, id)) !== 1) await allerPage(page, id, 1);
  for (let i = 0; i < 60; i += 1) {
    if (await page.locator(selecteur).count()) return true;
    const suiv = page.locator(`#${id}-suiv`);
    if (!(await suiv.count()) || await suiv.isDisabled()) return false;
    const avant = await pageCourante(page, id);
    await suiv.click();
    await page.waitForFunction(([x, k]) => document.querySelector(`#${x}-pages [aria-current="page"]`)?.textContent.trim() === String(k), [id, avant + 1]);
  }
  return false;
}
