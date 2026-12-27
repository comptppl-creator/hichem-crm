// =============================================================================
// tests/e2e/ui-clients.test.mjs — Clients, fiche client, « Nouveau sponsoring » dans un vrai navigateur
// (Playwright + émulateurs Firestore/Auth). Parcours réel, sans simulation des écritures.
//
// Lancement (depuis la racine du dépôt) — ports libres 8281/9281 pour ne pas gêner d'autres lancements :
//   npx firebase emulators:exec --config firebase.ui-b.json (fichier temporaire : copie de firebase.json avec ports 8281/9281, hub 4481, logging 4581, websocket 9382) --only firestore,auth --project demo-crm-b \
//        "node --test tests/e2e/ui-clients.test.mjs"
// (avec le firebase.json par défaut : mêmes commandes sans --config, ports 8080/9099.)
// Variables facultatives : CAPTURES_DIR (captures 390×844), NODE_PATH (playwright global, ex. /opt/node22/lib/node_modules).
//
// Parcours vérifié : créer un client → sponsoring SANS « Exécuté par » refusé (rien n'est écrit) → avec → créé
// (opération + solde + journal) → doublon / marge faible / vente à perte / plafond avertissent avant confirmation
// → encaissement partiel puis total → avance (confirmation) → dépassement de dette (confirmation) → montants
// à zéro, négatifs, non numériques refusés → annulation (admin) → historique chronologique et solde cumulé exacts
// → encaissement en USDT → vente studio avec paiement partiel → filtre Dettes, « À relancer », relance WhatsApp,
// promesse → recherche, filtre Studio, archivage/réactivation → catalogue des offres → rôle équipe (pas d'annulation
// d'encaissement, annulation d'un sponsoring = « Problème » avec motif, offres en lecture seule) → arabe.
// Contrôles de mise en page : pas de défilement horizontal, cibles ≥ 48 px, texte ≥ 16 px, aucun texte technique.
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
const CAPTURES = process.env.CAPTURES_DIR || path.join(os.tmpdir(), 'hichem-ui-clients-captures');
const MDP = 'motdepasse-test-1';

function chargerPlaywright() {
  const req = createRequire(import.meta.url);
  try { return req('playwright'); } catch { /* essai global */ }
  try { return req(path.join(execSync('npm root -g').toString().trim(), 'playwright')); } catch { return null; }
}
const playwright = chargerPlaywright();
const SAUTER = !FS || !AU ? 'émulateurs absents (lancer via firebase emulators:exec)' : (!playwright ? 'playwright introuvable' : false);

// ---------------------------------------------------------------------------
// Amorçage et relecture par REST (contourne les règles : jeton « owner » de l'émulateur)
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
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('mapValue' in v) return Object.fromEntries(Object.entries(v.mapValue.fields ?? {}).map(([k, x]) => [k, dec(x)]));
  if ('arrayValue' in v) return (v.arrayValue.values ?? []).map(dec);
  return v;
}
async function adminSet(chemin, data) {
  const r = await fetch(`http://${FS}/v1/projects/${PROJET}/databases/(default)/documents/${chemin}`, {
    method: 'PATCH', headers: { 'content-type': 'application/json', authorization: 'Bearer owner' },
    body: JSON.stringify({ fields: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, enc(v)])) }),
  });
  assert.ok(r.ok, `adminSet ${chemin}: ${r.status} ${await r.text()}`);
}
async function lireCol(col) {
  const r = await fetch(`http://${FS}/v1/projects/${PROJET}/databases/(default)/documents/${col}?pageSize=300`, { headers: { authorization: 'Bearer owner' } });
  const j = await r.json();
  return (j.documents ?? []).map((d) => ({ id: d.name.split('/').pop(), ...Object.fromEntries(Object.entries(d.fields ?? {}).map(([k, v]) => [k, dec(v)])) }));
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
const AUJOURDHUI = () => jourAlger(Date.now());

let uids;
async function semer() {
  const now = Date.now();
  const today = jourAlger(now);
  uids = { admin: await creerCompte('admin@test.dz'), douaa: await creerCompte('douaa@test.dz') };
  const meta = { createdAt: now, createdBy: uids.admin, updatedAt: now, updatedBy: uids.admin };
  await adminSet(`users/${uids.admin}`, { nom: 'Hichem', email: 'admin@test.dz', role: 'admin', membre: 'dirigeant', actif: true, langue: 'fr', ...meta });
  await adminSet(`users/${uids.douaa}`, { nom: 'Douaa', email: 'douaa@test.dz', role: 'equipe', membre: 'douaa', actif: true, langue: 'fr', ...meta });
  await adminSet('settings/general', {
    tauxAchat: 255, tauxUsdt: 250, tauxVente: 357, margeMinDzdParUsd: 40, seuilAlertePub: 0.8, relanceEcartJours: 3, doublonMinutes: 15,
    passation: { debut: '16:00', fin: '16:30' }, caisses: { depuis: '2020-01-01', liquideDzd: 0, baridimobDzd: 0, usdtCents: 0 },
    nomEntreprise: 'Hichem Sponsor', updatedAt: now, updatedBy: uids.admin,
  });
  const client = (id, nom, tel, extra = {}) => adminSet(`clients/${id}`, {
    nom, nomRecherche: nom.toLowerCase(), telephone: tel, telKey: tel.replace(/\D/g, '').replace(/^0/, ''), instagram: '', notes: '',
    studio: false, archive: false, soldeOuvertureDzd: 0, soldeDzd: 0, detteDepuis: null,
    creditMaxDzd: null, promesse: null, derniereRelance: null, source: 'app', ...meta, ...extra,
  });
  await client('cli_karim', 'Karim Déco', '0661 00 00 00');
  await client('cli_studio', 'Studio Zed', '0770 11 22 33', { studio: true });
  const offre = (id, nom, prix, budget, jours, actif) => adminSet(`offres/${id}`, { nom, prixDzd: prix, budgetUsdCents: budget, dureeJours: jours, actif, source: 'app', ...meta });
  await offre('off_pack7', 'Pack 7 jours', 30000, 10000, 7, true);
  return today;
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
    page.on('response', (r) => { if (r.status() >= 400) console.log(`[http ${r.status()}] ${r.url()}`); });
  }
  page.on('console', (m) => { if (m.type() === 'error' && !/WebChannelConnection|Failed to load resource/.test(m.text())) erreurs.push(m.text()); });
  const aller = async (hash = '#/clients') => {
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

/** Contrôles de mise en page communs : pas de défilement horizontal, cibles ≥ 48 px, texte ≥ 16 px, rien de technique. */
async function controlesMiseEnPage(page) {
  const r = await page.evaluate(() => {
    const trop = document.documentElement.scrollWidth > window.innerWidth + 1;
    const petits = [...document.querySelectorAll('.btn, .menu-lien, .ligne-principal, .champ input:not([type=radio]), .champ select, .details-titre')]
      .filter((n) => n.offsetParent !== null)
      .map((n) => ({ n: n.textContent.trim().slice(0, 30), h: n.getBoundingClientRect().height }))
      .filter((x) => x.h < 47.5);
    const texteMin = Math.min(...[...document.querySelectorAll('.contenu p, .contenu span, .contenu dt, .contenu dd, .contenu label')]
      .filter((n) => n.offsetParent !== null && n.textContent.trim())
      .map((n) => parseFloat(getComputedStyle(n).fontSize)));
    const fuite = (document.body.innerText.match(/\b(null|undefined|NaN)\b|\[object Object\]|\{[a-zA-Z]+\}|\b(?:app|menu|bouton|commun|champ|executant|statut|caisse|erreur|ecran|clients|fiche|sponso)\.[a-z_]+/) ?? [null])[0];
    return { trop, petits, texteMin, fuite };
  });
  assert.equal(r.trop, false, 'défilement horizontal');
  assert.ok(!r.fuite, `texte technique affiché : ${r.fuite}`);
  assert.deepEqual(r.petits, [], 'éléments cliquables de moins de 48 px');
  if (Number.isFinite(r.texteMin)) assert.ok(r.texteMin >= 16, `texte trop petit : ${r.texteMin}px`);
}

// ---------------------------------------------------------------------------
describe('Clients, fiche, sponsoring (navigateur + émulateurs)', { skip: SAUTER, timeout: 420_000 }, () => {
  let navigateur, serveur, base, today;

  before(async () => {
    await viderEmulateurs();
    today = await semer();
    serveur = await serveurStatique();
    base = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => {
    await navigateur?.close();
    serveur?.close();
  });

  const dlg = (page) => page.locator('dialog.modale').last();
  const solde = (page) => page.locator('#fiche-solde');
  // Texte avec montants : les espaces insécables et les marques d'isolation bidirectionnelle (U+2066/2069) sont tolérés.
  const rx = (texte) => new RegExp(texte.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '[\\s\\u2066\\u2069]+'));
  const argent = (n) => new RegExp(String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '\\s') + '\\sDA');
  const idClient = async (nom) => (await lireCol('clients')).find((c) => c.nom === nom)?.id;
  async function formSponso(page) {
    await page.locator('#form-sponsoring').waitFor();
    return page.locator('#form-sponsoring');
  }
  async function remplirPack7(page, executant) {
    const f = await formSponso(page);
    await f.locator('select[name="offre"]').selectOption('off_pack7');
    if (executant) await f.locator('label.choix', { hasText: executant }).click();
    return f;
  }

  it('téléphone, admin : création, sponsoring, doublon, encaissements, avance, annulations, historique', async () => {
    const { page, contexte, erreurs, aller } = await nouvellePage(navigateur, base, { width: 390, height: 844 });
    await aller('#/clients');
    await seConnecter(page, 'admin@test.dz');
    await page.getByRole('heading', { level: 1, name: 'Clients' }).waitFor();

    // -- Liste vide de dettes + création rapide d'un client ----------------------
    await page.locator('#client-cli_karim').waitFor();
    await controlesMiseEnPage(page);
    await capture(page, 'cl-01-liste');
    await page.locator('#btn-client-nouveau').click();
    await dlg(page).getByRole('button', { name: 'Créer le client' }).click();
    await dlg(page).getByText('Ce champ est obligatoire.').waitFor();         // nom vide refusé
    await dlg(page).locator('input[name="nom"]').fill('Nadia Boutique');
    await dlg(page).locator('input[name="telephone"]').fill('0555 12 34 56');
    await capture(page, 'cl-02-ajout-client');
    await dlg(page).getByRole('button', { name: 'Créer le client' }).click();
    await page.getByRole('heading', { level: 1, name: 'Fiche client' }).waitFor();
    await solde(page).getByText('Il ne doit rien').waitFor();
    const nadia = await idClient('Nadia Boutique');
    assert.ok(nadia, 'client créé dans Firestore');
    const c0 = (await lireCol('clients')).find((c) => c.id === nadia);
    assert.equal(c0.soldeDzd, 0); assert.equal(c0.telKey, '555123456'); assert.equal(c0.archive, false);

    // -- Sponsoring SANS « Exécuté par » : refusé, rien n'est écrit ---------------
    await page.locator('#btn-sponsoring').click();
    const f = await formSponso(page);
    assert.equal(await f.locator('input[name="client"]').inputValue(), nadia, 'client présélectionné depuis la fiche');
    assert.equal(await f.locator('input[type="radio"]:checked').count(), 0, '« Exécuté par » : aucune présélection');
    assert.equal(await f.locator('#enregistre-par').inputValue(), 'Hichem');
    assert.equal(await f.locator('#enregistre-par').isDisabled(), true, '« Enregistré par » en lecture seule');
    await f.locator('select[name="offre"]').selectOption('off_pack7');
    assert.equal(await f.locator('input[name="prix"]').inputValue(), '30000');
    assert.equal(await f.locator('input[name="budget"]').inputValue(), '100');
    assert.equal(await f.locator('input[name="duree"]').inputValue(), '7');
    assert.equal(await f.locator('input[name="taux"]').inputValue(), '255');
    await f.getByText('Marge : 45 DA par dollar.').waitFor();
    await capture(page, 'cl-03-sponsoring');
    await controlesMiseEnPage(page);
    await f.getByRole('button', { name: 'Enregistrer le sponsoring' }).click();
    await f.getByText('Choisissez qui a fait le travail.').waitFor();
    assert.equal((await lireCol('operations')).length, 0, 'aucune opération créée sans exécutant');
    await capture(page, 'cl-04-sponsoring-refuse');

    // -- Montants illisibles / négatifs / hors limites refusés --------------------
    await f.locator('input[name="prix"]').fill('abc');
    await f.locator('input[name="budget"]').fill('-5');
    await f.locator('input[name="duree"]').fill('0');
    await f.locator('input[name="taux"]').fill('50');
    await f.locator('label.choix', { hasText: 'Douaa' }).click();
    await f.getByRole('button', { name: 'Enregistrer le sponsoring' }).click();
    await f.locator('[data-champ="prix"]').getByText('Montant illisible. Exemple : 12000').waitFor();
    await f.locator('[data-champ="budget"]').getByText('Montant illisible. Exemple : 12000').waitFor();
    await f.locator('[data-champ="duree"]').getByText('Le montant doit être plus grand que 0.').waitFor();
    await f.locator('[data-champ="taux"]').getByText('Taux impossible.').waitFor();
    assert.equal((await lireCol('operations')).length, 0);
    await f.locator('input[name="duree"]').fill('400');
    await f.getByRole('button', { name: 'Enregistrer le sponsoring' }).click();
    await f.locator('[data-champ="duree"]').getByText('Durée trop longue : 365 jours au maximum.').waitFor();

    // -- Avec « Exécuté par » : créé -----------------------------------------------
    await f.locator('select[name="offre"]').selectOption('off_pack7');   // remet prix, budget, durée
    await f.locator('input[name="taux"]').fill('255');
    await f.getByRole('button', { name: 'Enregistrer le sponsoring' }).click();
    await page.getByRole('heading', { level: 1, name: 'Fiche client' }).waitFor();
    await solde(page).getByText('Il doit').waitFor();
    assert.match(await solde(page).textContent(), argent('30000'));
    let ops = await lireCol('operations');
    assert.equal(ops.length, 1);
    assert.equal(ops[0].executePar, 'douaa');
    assert.equal(ops[0].enregistrePar, uids.admin, '« Enregistré par » = compte connecté');
    assert.equal(ops[0].statut, 'en_attente'); assert.equal(ops[0].prixDzd, 30000); assert.equal(ops[0].budgetUsdCents, 10000);
    assert.equal(ops[0].offreId, 'off_pack7'); assert.equal(ops[0].clientNom, 'Nadia Boutique'); assert.equal(ops[0].tauxAchat, 255);
    assert.equal((await lireCol('clients')).find((c) => c.id === nadia).soldeDzd, 30000, 'cache de solde mis à jour');
    assert.ok((await lireCol('journal')).some((j) => j.action === 'operation.creer'));
    await page.locator('#fiche-historique .ligne', { hasText: 'Pack 7 jours' }).waitFor();

    // -- Doublon : avertit, « Revenir » n'écrit rien, « Enregistrer quand même » écrit ------
    await page.locator('#btn-sponsoring').click();
    await remplirPack7(page, 'Ryma');
    await page.locator('#form-sponsoring').getByRole('button', { name: 'Enregistrer le sponsoring' }).click();
    await dlg(page).getByRole('heading', { name: 'Vérifiez avant d’enregistrer' }).waitFor();
    await dlg(page).getByText('Doublon possible').waitFor();
    await capture(page, 'cl-05-doublon');
    await dlg(page).getByRole('button', { name: 'Revenir au formulaire' }).click();
    assert.equal((await lireCol('operations')).length, 1, 'rien d’écrit tant qu’on n’a pas confirmé');
    await page.locator('#form-sponsoring').getByRole('button', { name: 'Enregistrer le sponsoring' }).click();
    await dlg(page).getByRole('button', { name: 'Enregistrer quand même' }).click();
    await page.getByRole('heading', { level: 1, name: 'Fiche client' }).waitFor();
    await solde(page).getByText(argent('60000')).waitFor();
    assert.equal((await lireCol('operations')).length, 2);

    // -- Marge faible + vente à perte + taux inhabituel (jamais enregistrés ici) ---------
    await page.locator('#btn-sponsoring').click();
    let f2 = await formSponso(page);
    await f2.locator('select[name="offre"]').selectOption('perso');
    await f2.locator('input[name="libelle"]').fill('Offre test');
    await f2.locator('input[name="prix"]').fill('20000');
    await f2.locator('input[name="budget"]').fill('100');
    await f2.locator('input[name="taux"]').fill('500');
    await f2.locator('label.choix', { hasText: 'Wissem' }).click();
    await f2.getByRole('button', { name: 'Enregistrer le sponsoring' }).click();
    await dlg(page).getByText('Marge faible').waitFor();
    await dlg(page).getByText('Vente à perte').waitFor();
    await dlg(page).getByText('Taux inhabituel').waitFor();
    await capture(page, 'cl-06-avertissements');
    await controlesMiseEnPage(page);
    await dlg(page).getByRole('button', { name: 'Revenir au formulaire' }).click();
    assert.equal((await lireCol('operations')).length, 2);
    // personnalisée sans nom : refusé sur le champ
    await f2.locator('input[name="libelle"]').fill('');
    await f2.getByRole('button', { name: 'Enregistrer le sponsoring' }).click();
    await f2.locator('[data-champ="libelle"]').getByText('Ce champ est obligatoire.').waitFor();
    await page.locator('.ecran-entete a[aria-label="Retour"]').click();
    await page.getByRole('heading', { level: 1, name: 'Fiche client' }).waitFor();

    // -- Encaisser : zéro, négatif, texte refusés ----------------------------------------
    await page.locator('#btn-encaisser').click();
    await dlg(page).getByText('Il doit').first().waitFor();
    for (const [saisie, message] of [['0', 'Le montant doit être plus grand que 0.'], ['-500', 'Montant illisible. Exemple : 12000'], ['abc', 'Montant illisible. Exemple : 12000'], ['', 'Ce champ est obligatoire.']]) {
      await dlg(page).locator('input[name="encMontant"]').fill(saisie);
      await dlg(page).getByRole('button', { name: 'Enregistrer le paiement' }).click();
      await dlg(page).locator('[data-champ="encMontant"]').getByText(message).waitFor();
    }
    assert.equal((await lireCol('encaissements')).length, 0, 'aucun encaissement invalide écrit');
    await capture(page, 'cl-07-encaisser-erreur');
    // paiement partiel
    await dlg(page).locator('input[name="encMontant"]').fill('20 000');
    await dlg(page).getByRole('button', { name: 'Enregistrer le paiement' }).click();
    await page.getByText(rx('Paiement enregistré. Il reste 40 000 DA à payer.')).waitFor();
    await solde(page).getByText(argent('40000')).waitFor();
    // paiement total (bouton « Tout payer »)
    await page.locator('#btn-encaisser').click();
    await dlg(page).locator('#btn-enc-tout').click();
    assert.equal(await dlg(page).locator('input[name="encMontant"]').inputValue(), '40000');
    await dlg(page).locator('select[name="encCaisse"]').selectOption('baridimob');
    await dlg(page).getByRole('button', { name: 'Enregistrer le paiement' }).click();
    await page.getByText('Paiement enregistré. Il ne doit plus rien.').waitFor();
    await solde(page).getByText('Il ne doit rien').waitFor();
    let encs = await lireCol('encaissements');
    assert.deepEqual(encs.map((e) => [e.montantDzd, e.caisse]).sort((a, b) => a[0] - b[0]), [[20000, 'liquide'], [40000, 'baridimob']]);

    // -- Avance : confirmation demandée ----------------------------------------------------
    await page.locator('#btn-encaisser').click();
    await dlg(page).locator('input[name="encMontant"]').fill('15000');
    await dlg(page).getByRole('button', { name: 'Enregistrer le paiement' }).click();
    await page.locator('dialog.modale').nth(1).getByText('Ce client ne doit rien.').waitFor();
    await capture(page, 'cl-08-avance-confirmer');
    await page.locator('dialog.modale').nth(1).getByRole('button', { name: 'Annuler' }).click();   // renoncer : rien d'écrit
    assert.equal((await lireCol('encaissements')).length, 2);
    await dlg(page).getByRole('button', { name: 'Enregistrer le paiement' }).click();
    await page.locator('dialog.modale').nth(1).getByRole('button', { name: 'Confirmer' }).click();
    await page.getByText(rx('Il a maintenant 15 000 DA d’avance.')).waitFor();
    await solde(page).getByText('Il a payé d’avance').waitFor();
    assert.match(await solde(page).textContent(), argent('15000'));

    // -- Nouveau sponsoring avec l'avance : 15 000 de dette, puis dépassement de dette --------
    await page.locator('#btn-sponsoring').click();
    await remplirPack7(page, 'Wissem');
    await page.locator('#form-sponsoring').getByRole('button', { name: 'Enregistrer le sponsoring' }).click();
    await dlg(page).getByText('Doublon possible').waitFor();
    await dlg(page).getByRole('button', { name: 'Enregistrer quand même' }).click();
    await page.getByRole('heading', { level: 1, name: 'Fiche client' }).waitFor();
    await solde(page).getByText('Il doit').waitFor();
    assert.match(await solde(page).textContent(), argent('15000'));
    await page.locator('#btn-encaisser').click();
    await dlg(page).locator('input[name="encMontant"]').fill('20000');
    await dlg(page).locator('input[name="note"]').fill('trop perçu');
    await dlg(page).getByRole('button', { name: 'Enregistrer le paiement' }).click();
    // audit D4 : 20 000 DA en liquide déjà reçus de ce client il y a moins de 15 min → doublon possible, confirmé
    await page.locator('dialog.modale').nth(1).getByText('Doublon possible').waitFor();
    await page.locator('dialog.modale').nth(1).getByRole('button', { name: 'Confirmer' }).click();
    await page.locator('dialog.modale').nth(1).getByText('dépasse sa dette').waitFor();
    await page.locator('dialog.modale').nth(1).getByRole('button', { name: 'Confirmer' }).click();
    await page.getByText(rx('Il a maintenant 5 000 DA d’avance.')).waitFor();

    // -- Annulations (admin) avec confirmation --------------------------------------------------
    const ligneEnc = page.locator('#fiche-historique .ligne', { hasText: 'trop perçu' });
    await ligneEnc.getByRole('button', { name: 'Annuler' }).click();
    await dlg(page).getByText(rx('Annuler le paiement de 20 000 DA')).waitFor();
    await dlg(page).getByRole('button', { name: 'Annuler', exact: true }).last().click();            // « Annuler » de la modale = renoncer
    assert.equal((await lireCol('encaissements')).length, 4, 'renoncer ne supprime rien');
    await ligneEnc.getByRole('button', { name: 'Annuler' }).click();
    await dlg(page).getByRole('button', { name: 'Annuler ce paiement' }).click();
    await page.getByText('Paiement annulé.').waitFor();
    await solde(page).getByText('Il doit').waitFor();
    assert.match(await solde(page).textContent(), argent('15000'));
    assert.equal((await lireCol('encaissements')).length, 3);
    // annuler le troisième sponsoring (le dernier créé, Wissem)
    const opWissem = (await lireCol('operations')).find((o) => o.executePar === 'wissem');
    // audit : l'admin corrige d'abord le prix (30 000 → 35 000) : le solde suit la différence
    await page.locator(`#h-${opWissem.id}`).getByRole('button', { name: 'Gérer' }).click();
    await dlg(page).getByRole('button', { name: 'Corriger' }).click();
    await dlg(page).locator('input[name="prix"]').fill('35000');
    await dlg(page).getByRole('button', { name: 'Enregistrer' }).click();
    await page.getByText('C’est enregistré.').waitFor();
    await solde(page).getByText('Il doit').waitFor();
    assert.match(await solde(page).textContent(), argent('20000'));
    assert.equal((await lireCol('operations')).find((o) => o.id === opWissem.id).prixDzd, 35000);
    // puis le supprime
    await page.locator(`#h-${opWissem.id}`).getByRole('button', { name: 'Gérer' }).click();
    await dlg(page).getByRole('button', { name: 'Annuler ce sponsoring' }).click();
    await dlg(page).getByText('Supprimer le sponsoring « Pack 7 jours »', { exact: false }).waitFor();
    await dlg(page).getByRole('button', { name: 'Annuler ce sponsoring' }).click();
    await page.getByText('C’est annulé.').waitFor();
    await solde(page).getByText('Il a payé d’avance').waitFor();
    assert.equal((await lireCol('operations')).length, 2);

    // -- Historique exact, du plus récent au plus ancien (lot 15 : 7 lignes à la fois, solde après chaque ligne) --
    const lignes = await page.locator('#fiche-historique .ligne').allTextContents();
    assert.equal(lignes.length, 5, `5 lignes d’historique, obtenu ${lignes.length}`);
    const attendu = [['Reçu', '-15000'], ['Reçu', '0'], ['Reçu', '40000'], ['Pack 7 jours', '60000'], ['Pack 7 jours', '30000']];
    lignes.forEach((txt, i) => {
      assert.ok(txt.includes(attendu[i][0]), `ligne ${i} : ${txt}`);
      const m = txt.match(/solde\s\u2066?(-?[\d\s\u00A0]+)\sDA/);
      assert.equal(Number(m[1].replace(/[\s\u00A0]/g, '')), Number(attendu[i][1]), `solde cumulé ligne ${i} : ${txt}`);
    });
    assert.match(await solde(page).textContent(), argent('15000'));
    assert.equal((await lireCol('clients')).find((c) => c.id === nadia).soldeDzd, -15000);
    await page.locator('#fiche-offres').getByText('Pack 7 jours').waitFor();
    await page.locator('#fiche-offres').getByText('2 fois').waitFor();
    await controlesMiseEnPage(page);
    await capture(page, 'cl-09-fiche');
    // « Détails » replié
    assert.equal(await page.locator('details.details:not(#fiche-pages)').getAttribute('open'), null);
    // La fiche peut se re-rendre (abonnement temps réel) et refermer « Détails » : on rouvre jusqu'à voir le bouton.
    for (let essai = 0; essai < 5; essai++) {
      if (await page.locator('#btn-ouverture').isVisible()) break;
      await page.locator('details.details:not(#fiche-pages)').evaluate((d) => { d.open = true; });
      await page.waitForTimeout(300);
    }
    await page.locator('#btn-ouverture').waitFor();
    await capture(page, 'cl-10-fiche-details');

    assert.deepEqual(erreurs, [], `erreurs JavaScript : ${erreurs.join(' | ')}`);
    await contexte.close();
  });

  it('téléphone, admin : ventes studio, USDT, plafond, dettes, relance, promesse, recherche, archivage, offres', async () => {
    const { page, contexte, erreurs, aller } = await nouvellePage(navigateur, base, { width: 390, height: 844 });
    await aller('#/clients');
    await seConnecter(page, 'admin@test.dz');
    await page.locator('#client-cli_karim').waitFor();

    // -- Sponsoring de Karim, payé en partie (10 000 sur 30 000) ----------------------------
    await page.locator('#client-cli_karim .ligne-principal').click();
    await page.locator('#btn-sponsoring').click();
    const f = await remplirPack7(page, 'Ryma');
    await f.locator('select[name="mode"]').selectOption('partiel');
    await f.locator('input[name="paiementMontant"]').fill('45000');
    await f.getByRole('button', { name: 'Enregistrer le sponsoring' }).click();
    await f.locator('[data-champ="paiementMontant"]').getByText('Le paiement ne peut pas dépasser le prix', { exact: false }).waitFor();
    await f.locator('input[name="paiementMontant"]').fill('10000');
    await f.getByRole('button', { name: 'Enregistrer le sponsoring' }).click();
    await page.getByRole('heading', { level: 1, name: 'Fiche client' }).waitFor();
    await solde(page).getByText(argent('20000')).waitFor();
    const enc = (await lireCol('encaissements')).find((e) => e.clientId === 'cli_karim');
    assert.equal(enc.montantDzd, 10000); assert.ok(enc.operationId, 'paiement rattaché au sponsoring');
    const karim = (await lireCol('clients')).find((c) => c.id === 'cli_karim');
    assert.equal(karim.soldeDzd, 20000); assert.equal(karim.detteDepuis, today);
    await solde(page).getByText('depuis 0 jour(s)', { exact: false }).waitFor();

    // -- Plafond de dette : avertissement avant confirmation ------------------------------------
    await page.locator('#btn-modifier').click();
    await dlg(page).locator('input[name="creditMaxDzd"]').fill('25000');
    await dlg(page).locator('input[name="notes"], textarea[name="notes"]').fill('Bon client');
    await dlg(page).getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await page.getByText('C’est enregistré.').waitFor();
    await page.locator('#fiche-coordonnees').getByText('Bon client').waitFor();
    await page.locator('#btn-sponsoring').click();
    await remplirPack7(page, 'Douaa');
    await page.locator('#form-sponsoring').getByRole('button', { name: 'Enregistrer le sponsoring' }).click();
    await dlg(page).getByText('Dette maximale dépassée').waitFor();
    await dlg(page).getByRole('button', { name: 'Revenir au formulaire' }).click();
    await page.locator('.ecran-entete a[aria-label="Retour"]').click();
    await page.getByRole('heading', { level: 1, name: 'Fiche client' }).waitFor();

    // -- Promesse de paiement : date passée refusée, puis enregistrée -----------------------------
    await page.locator('#btn-promesse').click();
    await dlg(page).locator('input[name="date"]').fill('2020-01-01');
    await dlg(page).locator('input[name="montant"]').fill('abc');
    await dlg(page).getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await dlg(page).locator('[data-champ="date"]').getByText('Date invalide.').waitFor();
    await dlg(page).locator('[data-champ="montant"]').getByText('Montant illisible', { exact: false }).waitFor();
    await dlg(page).locator('input[name="date"]').fill('2099-01-01');
    await dlg(page).locator('input[name="montant"]').fill('20000');
    await dlg(page).getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await page.getByText('Promesse enregistrée.').waitFor();
    await solde(page).getByText('Promet').waitFor();
    // une promesse en cours retire le client de « À relancer »
    await page.evaluate(() => { location.hash = '#/clients?filtre=dettes'; });
    await page.locator('#filtre-dettes[aria-pressed="true"]').waitFor();
    await page.locator('#client-cli_karim').waitFor();
    assert.equal(await page.locator('#a-relancer').count(), 0, 'promesse en cours : pas de relance');
    await page.locator('#client-cli_karim .ligne-principal').click();
    // Sous forte charge le premier clic peut arriver avant que la fiche soit prête : on s'assure que le bloc est ouvert.
    await page.locator('details.details:not(#fiche-pages) summary').click();
    if (!(await page.locator('details.details:not(#fiche-pages)').first().evaluate((n) => n.open))) await page.locator('details.details:not(#fiche-pages) summary').click();
    await page.locator('#btn-promesse-effacer').click();
    await dlg(page).getByRole('button', { name: 'Effacer la promesse' }).click();
    await page.getByText('C’est enregistré.').waitFor();

    // -- Vente studio, paiement partiel en caisse BaridiMob -----------------------------------------
    await page.evaluate(() => { location.hash = '#/clients/cli_studio'; });
    await page.getByRole('heading', { level: 1, name: 'Fiche client' }).waitFor();
    await page.locator('#btn-vente').click();
    for (const [prix, message] of [['0', 'Le montant doit être plus grand que 0.'], ['-20', 'Montant illisible. Exemple : 12000'], ['abc', 'Montant illisible. Exemple : 12000']]) {
      await dlg(page).locator('input[name="prix"]').fill(prix);
      await dlg(page).getByRole('button', { name: 'Enregistrer', exact: true }).click();
      await dlg(page).locator('[data-champ="prix"]').getByText(message).waitFor();
    }
    await dlg(page).locator('[data-champ="libelle"]').getByText('Ce champ est obligatoire.').waitFor();
    await dlg(page).locator('input[name="libelle"]').fill('Séance photo produit');
    await dlg(page).locator('input[name="prix"]').fill('8000');
    await dlg(page).locator('select[name="mode"]').selectOption('partiel');
    await dlg(page).locator('input[name="venteMontant"]').fill('3000');
    await dlg(page).locator('select[name="venteCaisse"]').selectOption('baridimob');
    await capture(page, 'cl-11-vente');
    await dlg(page).getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await page.getByText('Vente enregistrée.').waitFor();
    await solde(page).getByText(argent('5000')).waitFor();
    const vente = (await lireCol('ventes'))[0];
    assert.equal(vente.prixDzd, 8000); assert.equal(vente.type, 'studio'); assert.equal(vente.clientId, 'cli_studio');
    await page.locator('#fiche-historique .ligne', { hasText: 'Studio — Séance photo produit' }).waitFor();
    // -- Encaissement en USDT : le montant en dinars se calcule (10 $ × 250) ------------------------
    await page.locator('#btn-encaisser').click();
    await dlg(page).locator('select[name="encCaisse"]').selectOption('usdt');
    await dlg(page).locator('input[name="encUsdt"]').fill('10');
    assert.equal(await dlg(page).locator('input[name="encMontant"]').inputValue(), '2500');
    await dlg(page).getByRole('button', { name: 'Enregistrer le paiement' }).click();
    await page.getByText(rx('Il reste 2 500 DA à payer.')).waitFor();
    const usdt = (await lireCol('encaissements')).find((e) => e.caisse === 'usdt');
    assert.equal(usdt.montantDzd, 2500); assert.equal(usdt.montantUsdCents, 1000);

    // -- Filtre Dettes, « À relancer », relance WhatsApp -------------------------------------------
    await page.evaluate(() => { location.hash = '#/clients?filtre=dettes'; });
    await page.locator('#a-relancer').waitFor();
    assert.equal(await page.locator('#filtre-dettes').getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('#client-cli_studio').count(), 1);
    const nadiaId = await idClient('Nadia Boutique');
    assert.equal(await page.locator(`#client-${nadiaId}`).count(), 0, 'Nadia a une avance : pas dans Dettes');
    assert.equal(await page.locator('#client-cli_karim').count(), 1);
    const ordre = await page.locator('#clients-liste ul .ligne').evaluateAll((n) => n.map((x) => x.id));
    assert.deepEqual(ordre.filter((i) => i.startsWith('client-')), ['client-cli_karim', 'client-cli_studio'], 'tri : plus grosse dette d’abord');
    await controlesMiseEnPage(page);
    await capture(page, 'cl-12-dettes');
    await contexte.route('https://wa.me/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: 'ok' }));
    await page.locator('#relancer-cli_karim').getByRole('button', { name: 'Relancer' }).click();
    await dlg(page).locator('#message-whatsapp').waitFor();
    assert.match(await dlg(page).locator('#message-whatsapp').inputValue(), /^Bonjour Karim Déco/);
    assert.match(await dlg(page).locator('#message-whatsapp').inputValue(), /20\s000\sDA/);
    await capture(page, 'cl-13-relance');
    const [popup] = await Promise.all([contexte.waitForEvent('page'), dlg(page).getByRole('button', { name: 'Relancer sur WhatsApp' }).click()]);
    await popup.waitForLoadState('domcontentloaded');
    assert.match(popup.url(), /^https:\/\/wa\.me\/213661000000\?text=/);
    assert.match(decodeURIComponent(popup.url()), /Karim Déco/);
    await popup.close();
    await page.getByText('Relance notée.').waitFor();
    await page.locator('#relancer-cli_karim').waitFor({ state: 'detached' });
    assert.equal(await page.locator('#client-cli_karim').count(), 1, 'toujours dans la liste des dettes');
    assert.equal((await lireCol('clients')).find((c) => c.id === 'cli_karim').derniereRelance, today);

    // -- Recherche et filtre Studio ---------------------------------------------------------------------
    await page.locator('#filtre-tous').click();
    await page.locator('#recherche-client').fill('kar');
    await page.locator('#client-cli_karim').waitFor();
    // lot 15 : la recherche se fait après une courte pause de frappe (liste complète lue une fois) → on attend le filtrage
    await page.locator('#client-cli_studio').waitFor({ state: 'detached' });
    assert.equal(await page.locator('#client-cli_studio').count(), 0);
    await page.locator('#recherche-client').fill('0555');                    // téléphone de Nadia
    await page.locator(`#client-${nadiaId}`).waitFor();
    assert.equal(await page.locator('#client-cli_karim').count(), 0);
    await page.locator('#recherche-client').fill('zzz');
    await page.getByText('Aucun client ne correspond.').waitFor();
    await page.locator('#recherche-client').fill('');
    await page.locator('#filtre-studio').click();
    await page.locator('#client-cli_studio').waitFor();
    await page.locator('#client-cli_karim').waitFor({ state: 'detached' });
    assert.equal(await page.locator('#client-cli_karim').count(), 0);
    await page.locator('#tri-clients').selectOption('solde');

    // -- Archivage, puis réactivation depuis la liste ----------------------------------------------------
    await page.locator('#client-cli_studio .ligne-principal').click();
    await page.locator('details.details:not(#fiche-pages) summary').click();
    await page.locator('#btn-archiver').click();
    await dlg(page).getByText('doit encore', { exact: false }).waitFor();
    await dlg(page).getByRole('button', { name: 'Archiver ce client' }).click();
    await page.getByText('Client archivé.').waitFor();
    await page.evaluate(() => { location.hash = '#/clients'; });
    await page.locator('#client-cli_karim').waitFor();
    assert.equal(await page.locator('#client-cli_studio').count(), 0, 'archivé : masqué');
    await page.locator('#archives-clients').selectOption('oui');
    await page.locator('#client-cli_studio').getByRole('button', { name: 'Réactiver' }).click();
    await page.getByText('Le client est réactivé.').waitFor();
    assert.equal((await lireCol('clients')).find((c) => c.id === 'cli_studio').archive, false);

    // -- Catalogue des offres ----------------------------------------------------------------------------
    await page.locator('#btn-offres').click();
    await page.getByRole('heading', { level: 1, name: 'Offres' }).waitFor();
    await page.locator('#offre-off_pack7').waitFor();
    await page.locator('#btn-offre-nouvelle').click();
    await dlg(page).locator('input[name="nom"]').fill('Pack 15 jours');
    await dlg(page).locator('input[name="prix"]').fill('abc');
    await dlg(page).locator('input[name="budget"]').fill('150');
    await dlg(page).locator('input[name="duree"]').fill('15');
    await dlg(page).getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await dlg(page).locator('[data-champ="prix"]').getByText('Montant illisible', { exact: false }).waitFor();
    await dlg(page).locator('input[name="prix"]').fill('50000');
    await dlg(page).getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await page.getByText('Offre enregistrée.').waitFor();
    const nouvelle = (await lireCol('offres')).find((o) => o.nom === 'Pack 15 jours');
    assert.deepEqual([nouvelle.prixDzd, nouvelle.budgetUsdCents, nouvelle.dureeJours, nouvelle.actif], [50000, 15000, 15, true]);
    await capture(page, 'cl-14-offres');
    await controlesMiseEnPage(page);
    await page.locator(`#offre-bascule-${nouvelle.id}`).click();
    await dlg(page).getByRole('button', { name: 'Désactiver' }).click();
    await page.locator(`#offre-${nouvelle.id}`).getByText('Désactivée').waitFor();
    assert.equal((await lireCol('offres')).find((o) => o.id === nouvelle.id).actif, false);
    await page.evaluate(() => { location.hash = '#/nouveau-sponsoring'; });
    const f3 = await formSponso(page);
    const options = await f3.locator('select[name="offre"] option').allTextContents();
    assert.ok(options.some((o) => o.includes('Pack 7 jours')) && !options.some((o) => o.includes('Pack 15 jours')), `offres proposées : ${options}`);
    assert.equal(await f3.locator('input[name="client"]').inputValue(), '', 'pas de client présélectionné sans paramètre');

    assert.deepEqual(erreurs, [], `erreurs JavaScript : ${erreurs.join(' | ')}`);
    await contexte.close();
  });

  it('téléphone, compte équipe : droits, annulation = « Problème », offres en lecture seule, arabe', async () => {
    const { page, contexte, erreurs, aller } = await nouvellePage(navigateur, base, { width: 390, height: 844 });
    const nadia = await idClient('Nadia Boutique');
    await aller(`#/clients/${nadia}`);
    await seConnecter(page, 'douaa@test.dz');
    await page.getByRole('heading', { level: 1, name: 'Fiche client' }).waitFor();
    await solde(page).waitFor();
    // pas d'annulation d'encaissement ni de vente pour l'équipe
    const ligneRecu = page.locator('#fiche-historique .ligne', { hasText: 'Reçu' });
    assert.ok(await ligneRecu.count() >= 2);
    assert.equal(await ligneRecu.getByRole('button', { name: 'Annuler' }).count(), 0, 'équipe : pas d’annulation d’encaissement');
    // annulation d'un sponsoring : motif obligatoire, le sponsoring passe « en problème » et sort de la dette
    const opAvant = (await lireCol('operations')).find((o) => o.clientId === nadia && o.executePar === 'ryma');
    await page.locator(`#h-${opAvant.id}`).getByRole('button', { name: 'Annuler' }).click();
    await dlg(page).getByRole('button', { name: 'Annuler ce sponsoring' }).click();
    await dlg(page).getByText('Ce champ est obligatoire.').waitFor();
    await dlg(page).locator('input[name="motif"]').fill('Erreur de saisie');
    await capture(page, 'cl-15-equipe-annuler');
    await dlg(page).getByRole('button', { name: 'Annuler ce sponsoring' }).click();
    await page.getByText('C’est annulé.').waitFor();
    const opApres = (await lireCol('operations')).find((o) => o.id === opAvant.id);
    assert.equal(opApres.statut, 'probleme'); assert.equal(opApres.erreur.motif, 'Erreur de saisie');
    assert.equal((await lireCol('clients')).find((c) => c.id === nadia).soldeDzd, -45000);
    await page.locator(`#h-${opAvant.id}`, { hasText: 'Problème' }).waitFor();
    assert.equal(await page.locator(`#h-${opAvant.id}`).getByRole('button', { name: 'Annuler' }).count(), 0, 'déjà en problème');
    // détails : pas de correction du solde de départ pour l'équipe
    await page.locator('details.details:not(#fiche-pages) summary').click();
    await page.getByText('Seul le responsable corrige le solde de départ.').waitFor();
    assert.equal(await page.locator('#btn-ouverture').count(), 0);
    await controlesMiseEnPage(page);
    await capture(page, 'cl-16-equipe-fiche');

    // « Enregistré par » = Douaa, exécutant à choisir
    await page.locator('#btn-sponsoring').click();
    const f = await formSponso(page);
    assert.equal(await f.locator('#enregistre-par').inputValue(), 'Douaa');
    assert.equal(await f.locator('input[type="radio"]:checked').count(), 0, 'même pour Douaa : pas de présélection');
    await f.getByRole('button', { name: 'Enregistrer le sponsoring' }).click();
    await f.getByText('Choisissez qui a fait le travail.').waitFor();

    // offres en lecture seule
    await page.evaluate(() => { location.hash = '#/clients?vue=offres'; });
    await page.getByRole('heading', { level: 1, name: 'Offres' }).waitFor();
    await page.getByText('Seul le responsable modifie les offres.', { exact: false }).waitFor();
    assert.equal(await page.locator('#btn-offre-nouvelle').count(), 0);
    assert.equal(await page.locator('[id^="offre-bascule-"]').count(), 0);

    // arabe : sens de lecture, aucune clé brute affichée
    await page.evaluate((id) => { location.hash = `#/clients/${id}`; }, nadia);
    await page.locator('#fiche-solde').waitFor();
    await page.locator('#btn-langue').click();
    await page.waitForFunction(() => document.documentElement.dir === 'rtl');
    await page.getByRole('button', { name: 'تحصيل' }).waitFor();
    await controlesMiseEnPage(page);
    await capture(page, 'cl-17-fiche-arabe');
    await page.evaluate(() => { location.hash = '#/clients'; });
    await page.locator('#btn-client-nouveau').waitFor();
    await capture(page, 'cl-18-liste-arabe');
    await controlesMiseEnPage(page);
    await page.locator('#btn-langue').click();
    await page.waitForFunction(() => document.documentElement.dir === 'ltr');

    assert.deepEqual(erreurs, [], `erreurs JavaScript : ${erreurs.join(' | ')}`);
    await contexte.close();
  });

  it('formulaire : une exception inattendue affiche un message clair, jamais « Corrigez les champs »', async () => {
    const { page, contexte, erreurs, aller } = await nouvellePage(navigateur, base, { width: 390, height: 844 });
    await aller('#/clients');
    await seConnecter(page, 'admin@test.dz');
    await page.locator('#btn-client-nouveau').waitFor();
    // Même instance du module que l'application : un formulaire dont l'envoi lève une exception sans code connu.
    await page.evaluate(async () => {
      const C = await import('/src/ui/composants.js');
      const champ = C.champ({ nom: 'x', libelle: 'X' });
      const f = C.formulaire({ champs: [champ], id: 'form-test-exception', onEnvoyer: async () => { throw new Error('boom imprévu'); } });
      document.body.append(f.el);
    });
    await page.locator('#form-test-exception button[type=submit]').dispatchEvent('click');
    const resume = page.locator('#form-test-exception .form-resume');
    await resume.getByText('Une erreur inattendue est survenue. Réessayez.').waitFor();
    assert.doesNotMatch(await resume.textContent(), /Corrigez/);
    assert.deepEqual(erreurs, [], `erreurs JavaScript : ${erreurs.join(' | ')}`);
    await contexte.close();
  });

  it('ordinateur : liste et fiche', async () => {
    const { page, contexte, erreurs, aller } = await nouvellePage(navigateur, base, { width: 1280, height: 800 });
    const nadia = await idClient('Nadia Boutique');
    await aller('#/clients');
    await seConnecter(page, 'admin@test.dz');
    await page.locator('#btn-client-nouveau').waitFor();
    await capture(page, 'cl-pc-01-liste');
    await page.evaluate((id) => { location.hash = `#/clients/${id}`; }, nadia);
    await page.locator('#fiche-solde').waitFor();
    await controlesMiseEnPage(page);
    await capture(page, 'cl-pc-02-fiche');
    assert.deepEqual(erreurs, [], `erreurs JavaScript : ${erreurs.join(' | ')}`);
    await contexte.close();
  });
});
