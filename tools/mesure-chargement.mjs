// Temps de chargement du CRM sur téléphone avec réseau lent SIMULÉ (400 ms d'aller-retour, 400 kbit/s,
// HTTP/2 + gzip comme GitHub Pages, cache HTTP vide). Ne mesure PAS les lectures Firestore (émulateur local).
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node tools/mesure-chargement.mjs"
//   (option : un autre dossier du CRM à mesurer en argument, ex. une copie de l'ancienne version)
import http2 from 'node:http2';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { playwright, PROJET, MDP, semerBase, viderEmulateurs, RACINE } from '../tests/e2e/lot-ui-c-outils.mjs';
import { firebaseConfig } from '../config/firebase-config.js';

const site = path.resolve(process.argv[2] ?? RACINE);
const RTT = 400;
const OCTETS_PAR_MS = 400 / 8;
let lent = false;
let libreA = 0;
const attendre = (ms) => new Promise((r) => setTimeout(r, ms));
/** Un aller-retour puis le passage dans le « tuyau » commun. */
async function lien(octets, rtts = 1) {
  if (!lent) return;
  await attendre(RTT * rtts);
  libreA = Math.max(Date.now(), libreA) + octets / OCTETS_PAR_MS;
  await attendre(libreA - Date.now());
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'mesure-'));
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=localhost',
  '-keyout', `${tmp}/cle`, '-out', `${tmp}/cert`], { stdio: 'ignore' });
const serveur = http2.createSecureServer({ key: await fs.readFile(`${tmp}/cle`), cert: await fs.readFile(`${tmp}/cert`) }, async (req, res) => {
  const chemin = decodeURIComponent(req.url.split('?')[0]);
  const fichier = path.join(site, chemin === '/' ? 'index.html' : chemin);
  try {
    const corps = zlib.gzipSync(await fs.readFile(fichier));
    await lien(corps.length);
    res.writeHead(200, { 'content-type': TYPES[path.extname(fichier)] ?? 'application/octet-stream', 'content-encoding': 'gzip' });
    res.end(corps);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise((r) => serveur.listen(0, '127.0.0.1', r));
const url = `https://localhost:${serveur.address().port}/index.html?emu`;

await viderEmulateurs();
await semerBase();
const navigateur = await playwright.chromium.launch();
async function contexte() {
  const c = await navigateur.newContext({ viewport: { width: 390, height: 844 }, ignoreHTTPSErrors: true });
  const vus = new Set(); // connexion à une nouvelle origine : DNS + TCP + TLS (3 allers-retours de plus)
  const tiers = async (route, corps, type) => {
    const origine = new URL(route.request().url()).origin;
    const neuf = !vus.has(origine); vus.add(origine);
    await lien(zlib.gzipSync(corps).length, neuf ? 4 : 1);
    await route.fulfill({ status: 200, contentType: type, body: corps, headers: { 'access-control-allow-origin': '*' } });
  };
  await c.route(/^https:\/\/www\.gstatic\.com\/firebasejs\/10\.14\.1\/firebase-(app|auth|firestore)\.js$/, async (route) => {
    await tiers(route, await fs.readFile(path.join(RACINE, 'node_modules/firebase', route.request().url().split('/').pop())), 'text/javascript');
  });
  // La vraie feuille Google Fonts (~ quelques Ko gzip) n'est pas téléchargée : poids comparable, sans police.
  await c.route(/^https:\/\/fonts\.googleapis\.com\//, (route) => tiers(route, Buffer.from(`/*${'x'.repeat(100)}*/`.repeat(60)), 'text/css'));
  await c.addInitScript((cfg) => {
    window.__HICHEM_CONFIG__ = cfg;
    try { localStorage.setItem('crm.sansTuto', '1'); localStorage.setItem('crm.sansRappelVendredi', '1'); } catch { /* ignoré */ }
  }, { ...firebaseConfig, projectId: PROJET });
  return c;
}
const chrono = async (page, selecteur) => {
  const debut = Date.now();
  await page.goto(url, { waitUntil: 'commit', timeout: 180000 });
  await page.locator(selecteur).first().waitFor({ timeout: 180000 });
  const total = (Date.now() - debut) / 1000;
  const fcp = await page.evaluate(() => performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? null);
  return { total, fcp: fcp === null ? null : fcp / 1000 };
};
const s = (x) => (x === null ? '?' : `${x.toFixed(1)} s`);

// 1) première visite, pas connecté → formulaire de connexion
lent = true; libreA = 0;
const a = await contexte();
const connexion = await chrono(await a.newPage(), 'input[type=password]');
console.log(`Première visite : premier affichage ${s(connexion.fcp)}, formulaire de connexion ${s(connexion.total)}`);
await a.close();

// 2) employé déjà connecté qui rouvre le CRM (cache HTTP expiré) → accueil
lent = false;
const b = await contexte();
const page = await b.newPage();
await page.goto(url);
await page.locator('input[type=email]').fill('admin@test.dz');
await page.locator('input[type=password]').fill(MDP);
await page.locator('button[type=submit]').click();
await page.locator('#contenu h1').waitFor();
await page.close();
lent = true; libreA = 0;
const retour = await chrono(await b.newPage(), '#contenu h1');
console.log(`Déjà connecté   : premier affichage ${s(retour.fcp)}, accueil ${s(retour.total)}`);

await navigateur.close();
serveur.close();
await fs.rm(tmp, { recursive: true, force: true });
process.exit(0);
