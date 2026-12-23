// =============================================================================
// tests/e2e/ui-pages-suite.test.mjs — D47 : suite du suivi par page (navigateur + émulateurs). Noms et montants INVENTÉS.
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/ui-pages-suite.test.mjs"
// Couvre : filtre « Page » dans l'Historique et dans Clients › Ouverts (client choisi d'abord), clé plateforme + pageId (ancien pageId
// ambigu = « À rattacher »), pages archivées (hors des choix, gardées dans « Par page »), recherche sans plafond de 500.
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  SAUTER, playwright, adminSet, adminGet, adminList, viderEmulateurs, semerBase, serveurStatique, ouvrirEcran, controlesMiseEnPage,
} from './lot-ui-c-outils.mjs';
import { ajouterJours } from '../../src/core/dates.js';

let S;
let urlBase;
const J = (n) => ajouterJours(S.today, n);
const dlg = (page) => page.locator('dialog.modale').last();
const chiffres = (s) => s.replace(/[\s\u00a0\u202f]/g, '');
async function attendre(lire, ok, message) {
  for (let i = 0; i < 80; i += 1) { const v = await lire(); if (ok(v)) return v; await new Promise((r) => setTimeout(r, 100)); }
  throw new Error(message);
}
/**
 * Choisit un client dans le champ « Client ». Le routeur remet le focus sur le titre quand l'écran a fini de charger : si cela
 * arrive pendant la frappe, la liste se ferme (comportement normal d'un champ qui perd le focus) ; on retape alors.
 */
async function choisirClient(page, tape, nom) {
  const champ = page.getByRole('combobox').first();
  await champ.waitFor();
  for (let essai = 0; ; essai += 1) {
    await champ.fill(tape);
    try { await page.getByRole('option', { name: nom, exact: true }).click({ timeout: 3000 }); return; } catch (e) { if (essai >= 3) throw e; }
  }
}

describe('Suite du suivi par page (navigateur + émulateurs)', { skip: SAUTER, timeout: 900_000 }, () => {
  let navigateur, serveur;
  before(async () => {
    await viderEmulateurs();
    S = await semerBase();
    const { meta, uids, now, today } = S;
    const pg = (plateforme, pageId, nom, extra = {}) => ({ plateforme, pageId, nom, lien: '', principale: false, ...extra });
    const client = (id, nom, pages) => adminSet(`clients/${id}`, {
      nom, nomRecherche: nom.toLowerCase(), telephone: '', telKey: '', instagram: '', notes: '', studio: false, archive: false,
      soldeOuvertureDzd: 0, soldeDzd: 0, detteDepuis: null, creditMaxDzd: null, promesse: null, derniereRelance: null, source: 'app',
      ...(pages ? { pages } : {}), ...meta });
    // « 777 » = MÊME identifiant sur Facebook et Instagram ; une page archivée ; une page TikTok à identifiant unique
    await client('cli_dup', 'Boutique Doublon', [
      pg('facebook', '777', 'Vitrine Facebook', { principale: true }), pg('instagram', '777', 'Vitrine Instagram'), pg('tiktok', 'tkU', 'Vitrine TikTok'),
      pg('facebook', 'ancienne', 'Ancienne page', { archivee: true, archiveeLe: J(-2) })]);
    await client('cli_autre', 'Café Autre', [pg('facebook', 'cafe1', 'Page Café', { principale: true })]);
    await client('cli_gros', 'Gros Client', null);
    const op = (id, clientId, clientNom, o = {}) => adminSet(`operations/${id}`, {
      clientId, clientNom, offreId: null, libelle: 'Pack', plateforme: 'meta', comptePubId: null,
      prixDzd: 10000, budgetUsdCents: 10000, tauxAchat: 255, dureeJours: 7, date: today, commandeLe: now - 3_600_000, statut: 'termine',
      executePar: 'douaa', enregistrePar: uids.admin, dateExecution: now - 3_600_000, jourExecution: today, verifiePar: 'ryma',
      verifieParUid: uids.admin, verifieLe: now - 1000, erreur: null, nbErreurs: 0, termineLe: now - 500, stockUsd: true, note: '', source: 'app',
      createdAt: now - 3_600_000, createdBy: uids.admin, updatedAt: now, updatedBy: uids.admin, ...o });
    await op('ope_fb', 'cli_dup', 'Boutique Doublon', { pageId: 'facebook:777', campagne: 'Soldes Hiver', prixDzd: 1000, budgetUsdCents: 100, createdAt: now - 10 });
    await op('ope_ig', 'cli_dup', 'Boutique Doublon', { pageId: 'instagram:777', campagne: 'Ramadan', prixDzd: 2000, budgetUsdCents: 200, createdAt: now - 20 });
    await op('ope_amb', 'cli_dup', 'Boutique Doublon', { pageId: '777', prixDzd: 4000, budgetUsdCents: 400, createdAt: now - 30 });      // ANCIEN format, ambigu
    await op('ope_tk', 'cli_dup', 'Boutique Doublon', { pageId: 'tkU', prixDzd: 8000, budgetUsdCents: 800, createdAt: now - 40 });         // ANCIEN format, unique
    await op('ope_arch', 'cli_dup', 'Boutique Doublon', { pageId: 'facebook:ancienne', prixDzd: 16000, budgetUsdCents: 1600, createdAt: now - 50 });
    await op('ope_sans', 'cli_dup', 'Boutique Doublon', { prixDzd: 32000, budgetUsdCents: 3200, createdAt: now - 60 });
    await op('ope_cafe', 'cli_autre', 'Café Autre', { pageId: 'facebook:cafe1', campagne: 'Soldes Hiver', createdAt: now - 70 });
    // 510 sponsors du « Gros Client » : le plus ancien (hors des 500 premiers de la liste) porte la campagne cherchée
    const gros = [];
    for (let i = 0; i < 509; i += 1) gros.push(op(`ope_g${String(i).padStart(3, '0')}`, 'cli_gros', 'Gros Client', { createdAt: now - 1000 - i, campagne: '' }));
    gros.push(op('ope_introuvable', 'cli_gros', 'Gros Client', { date: J(-40), jourExecution: J(-40), createdAt: now - 99999, campagne: 'Introuvable plus loin' }));
    for (let i = 0; i < gros.length; i += 50) await Promise.all(gros.slice(i, i + 50));
    const so = (id, clientId, clientNom, o = {}) => adminSet(`sponsorsOuverts/${id}`, {
      clientId, clientNom, plateforme: 'meta', comptePubId: null, executePar: 'douaa', enregistrePar: uids.admin,
      debut: J(-3), fin: null, statut: 'actif',
      paliers: [{ du: J(-3), budgetUsdCents: 500, tauxVente: 360, parUid: uids.admin, le: now }],
      tauxAchat: 255, note: '', arreteLe: null, arreteJour: null, arreteParUid: null, recapOperationId: null, recap: null,
      clotureLe: null, clotureParUid: null, ...meta, ...o });
    await so('so_fb00000000001', 'cli_dup', 'Boutique Doublon', { pageId: 'facebook:777' });
    await so('so_ig00000000001', 'cli_dup', 'Boutique Doublon', { pageId: 'instagram:777' });
    await so('so_amb0000000001', 'cli_dup', 'Boutique Doublon', { pageId: '777' });
    await so('so_cafe000000001', 'cli_autre', 'Café Autre', { pageId: 'facebook:cafe1' });
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  it('Historique : le filtre Page n\'existe qu\'après le choix du client ; clés plateforme + pageId, ambigu « À rattacher », archivée', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/clients?vue=historique', titre: 'Historique' });
    await page.locator('#histo-page-d-abord').waitFor();                       // pas de client : on propose d'abord le client
    assert.equal(await page.locator('#histo-page').count(), 0);
    await choisirClient(page, 'Doublon', 'Boutique Doublon');
    await page.locator('#histo-page').waitFor();
    assert.equal(await page.locator('#histo-page-d-abord').count(), 0);
    const nombre = async (attendu) => { await page.waitForFunction((n) => ((document.querySelector('#histo-nombre')?.textContent ?? '').match(/(\d+)\s*$/) ?? [])[1] === n, String(attendu)); };
    await nombre(6);
    // options : pages actives + « Pages archivées » + « Sans page » (jamais l'archivée seule)
    const options = await page.locator('#histo-page option').evaluateAll((l) => l.map((o) => [o.value, o.textContent]));
    assert.deepEqual(options.map((o) => o[0]), ['', 'facebook:777', 'instagram:777', 'tiktok:tkU', 'archivees', 'sans_page']);
    assert.ok(options.every((o) => !/Ancienne page/.test(o[1])));
    await controlesMiseEnPage(page);
    await page.locator('#histo-page').selectOption('facebook:777');
    await nombre(1); await page.locator('#histo-ope_fb').waitFor();
    await page.locator('#histo-page').selectOption('instagram:777');          // MÊME identifiant 777, autre plateforme : jamais confondu
    await nombre(1); await page.locator('#histo-ope_ig').waitFor();
    await page.locator('#histo-page').selectOption('tiktok:tkU');             // ancien pageId unique : retenu
    await nombre(1); await page.locator('#histo-ope_tk').waitFor();
    await page.locator('#histo-page').selectOption('archivees');
    await nombre(1); await page.locator('#histo-ope_arch').waitFor();
    assert.ok((await page.locator('#histo-ope_arch').textContent()).includes('Ancienne page (archivée)'));
    await page.locator('#histo-page').selectOption('sans_page');             // ambigu + sans page
    await nombre(2);
    await page.locator('#histo-ope_amb').waitFor(); await page.locator('#histo-ope_sans').waitFor();
    assert.ok((await page.locator('#histo-ope_amb').textContent()).includes('À rattacher'), 'ancien 777 partagé par deux plateformes');
    assert.ok((await page.locator('#histo-ope_sans').textContent()).includes('Sans page'));
    // l'encaissé n'est pas affiché sous un filtre Page (il n'est pas réparti par page ici)
    assert.equal(await page.locator('#histo-encaisse').count(), 0);
    // le filtre ne vaut que pour CE client : un autre client choisi → autre liste, filtre réinitialisé
    await page.getByRole('button', { name: 'Changer' }).click();
    await page.getByRole('combobox').first().fill('Café');
    await page.getByRole('option', { name: 'Café Autre', exact: true }).click();
    await page.locator('#histo-page').waitFor();
    assert.equal(await page.locator('#histo-page').inputValue(), '');
    await nombre(1); await page.locator('#histo-ope_cafe').waitFor();
    // un client sans page : pas de filtre Page
    await page.getByRole('button', { name: 'Changer' }).click();
    await page.getByRole('combobox').first().fill('Gros');
    await page.getByRole('option', { name: 'Gros Client', exact: true }).click();
    await page.waitForFunction(() => !document.querySelector('#histo-page'));
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('Historique : recherche par CLIENT sans plafond de 500 ; sans client « Chercher plus loin » (lots de 500)', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/clients?vue=historique', titre: 'Historique' });
    await page.locator('#histo-periode-tout').click();
    // (1) sans client : la recherche lit un premier lot de 500 ; la campagne ancienne n'y est pas → bouton, jamais le message « tronqué »
    await page.locator('#histo-recherche').fill('Introuvable plus loin');
    await page.locator('#histo-plus-loin').waitFor();
    assert.equal(await page.locator('#histo-tronque').count(), 0);
    assert.equal(await page.locator('#histo-ope_introuvable').count(), 0);
    assert.match(await page.locator('#histo-lus').textContent(), /500/);
    assert.ok((await page.locator('#histo-plus-loin').boundingBox()).height >= 47.5);
    await page.locator('#histo-plus-loin').click();
    await page.locator('#histo-ope_introuvable').waitFor();
    assert.equal(await page.locator('#histo-plus-loin').count(), 0, 'tout est lu : plus de bouton');
    await controlesMiseEnPage(page);
    // (2) avec le client choisi : trouvé tout de suite (tous ses sponsors sont lus), sans bouton
    await page.locator('#histo-recherche').fill('');
    await choisirClient(page, 'Gros', 'Gros Client');
    await page.locator('#histo-recherche').fill('Introuvable plus loin');
    await page.locator('#histo-ope_introuvable').waitFor();
    assert.equal(await page.locator('#histo-plus-loin').count(), 0);
    assert.match(await page.locator('#histo-nombre').textContent(), /1\s*$/);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('Clients › Ouverts : client choisi d\'abord, puis filtre Page (clé composite, ancien ambigu « Sans page »)', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/clients?filtre=ouverts', titre: 'Clients' });
    await page.locator('#ouverts-page-d-abord').waitFor();
    assert.equal(await page.locator('#ouverts-page').count(), 0);
    for (const id of ['so_fb00000000001', 'so_ig00000000001', 'so_amb0000000001', 'so_cafe000000001']) await page.locator(`#ouvert-${id}`).waitFor();
    await choisirClient(page, 'Doublon', 'Boutique Doublon');
    await page.locator('#ouverts-page').waitFor();
    await page.waitForFunction(() => !document.querySelector('#ouvert-so_cafe000000001'));
    const options = await page.locator('#ouverts-page option').evaluateAll((l) => l.map((o) => o.value));
    assert.deepEqual(options, ['', 'facebook:777', 'instagram:777', 'tiktok:tkU', 'archivees', 'sans_page']);
    await page.locator('#ouverts-page').selectOption('instagram:777');
    await page.locator('#ouvert-so_ig00000000001').waitFor();
    await page.waitForFunction(() => !document.querySelector('#ouvert-so_fb00000000001') && !document.querySelector('#ouvert-so_amb0000000001'));
    await page.locator('#ouverts-page').selectOption('sans_page');
    await page.locator('#ouvert-so_amb0000000001').waitFor();
    assert.ok((await page.locator('#ouvert-so_amb0000000001').textContent()).includes('À rattacher'));
    await page.waitForFunction(() => !document.querySelector('#ouvert-so_ig00000000001'));
    await controlesMiseEnPage(page);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('migration non destructive : rattacher l\'ancien « 777 » écrit la clé composite ; les autres anciens ne bougent pas', async () => {
    const avant = { tk: await adminGet('operations/ope_tk'), fb: await adminGet('operations/ope_fb') };
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/clients/cli_dup', titre: 'Fiche client' });
    await page.locator('#onglet-sponsors').click();
    await page.locator('#fsp-ope_amb').waitFor();
    assert.ok((await page.locator('#fsp-ope_amb').textContent()).includes('À rattacher'));
    await page.locator('#fsp-ope_amb .carte-res-lien').click();
    await page.locator('#btn-rattacher-page').click();
    const valeurs = await dlg(page).locator('#champ-page-modif option').evaluateAll((l) => l.map((o) => o.value));
    assert.deepEqual(valeurs, ['', 'facebook:777', 'instagram:777', 'tiktok:tkU'], 'l\'archivée n\'est pas proposée');
    await dlg(page).locator('#champ-page-modif').selectOption('instagram:777');
    await dlg(page).getByRole('button', { name: 'Enregistrer la page' }).click();
    const o = await attendre(() => adminGet('operations/ope_amb'), (x) => x.pageId === 'instagram:777', 'clé composite non écrite');
    assert.equal(o.prixDzd, 4000); assert.equal(o.statut, 'termine');
    assert.deepEqual(await adminGet('operations/ope_tk'), avant.tk, 'l\'ancien sponsor non rattaché est intact');
    assert.deepEqual(await adminGet('operations/ope_fb'), avant.fb);
    assert.deepEqual(erreurs, []);
    await contexte.close();
    await adminSet('operations/ope_amb', { ...(await adminGet('operations/ope_amb')), pageId: '777' });      // état de départ pour la suite
  });

  it('page archivée : jamais proposée (nouveau sponsoring), gardée dans « Par page » et sur ses sponsors avec « (archivée) »', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/nouveau-sponsoring', titre: 'Nouveau sponsoring' });
    const f = page.locator('#form-sponsoring');
    await f.waitFor();
    await f.locator('[data-champ="client"] [role="combobox"]').fill('Doublon');
    await f.getByRole('option', { name: 'Boutique Doublon', exact: true }).click();
    await f.locator('#champ-page').waitFor();
    const valeurs = await f.locator('#champ-page option').evaluateAll((l) => l.map((o) => o.value));
    assert.deepEqual(valeurs, ['', 'facebook:777', 'instagram:777', 'tiktok:tkU']);
    await contexte.close();

    const r = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/clients/cli_dup', titre: 'Fiche client' });
    await r.page.locator('#onglet-parpage').click();
    await r.page.locator('#pp-page-0').waitFor();
    const texte = await r.page.locator('#pp-section').innerText();
    assert.ok(texte.includes('Ancienne page (archivée)'), 'la page archivée reste affichée avec son nom');
    const dep = (id) => r.page.locator(`#${id}-depense`).textContent();
    // pages dans l'ordre de la fiche : FB 777, IG 777, TikTok, archivée (1 000 / 2 000 / 8 000 / 16 000 DA ; ambigu 4 000 + sans page 32 000 = « sans page »)
    // Les sponsors ouverts du jeu (5 $ par jour à 360) ajoutent des jours estimés de 1 800 DA à leur page : on vérifie donc
    // « base + k × 1 800 » (k ≥ 0) pour les pages qui portent un sponsor ouvert, et la valeur exacte pour les autres.
    const da = async (id) => Number((chiffres(await dep(id)).match(/(\d+)DA/) ?? [])[1]);
    const base = (v, b) => v >= b && (v - b) % 1800 === 0;
    assert.ok(base(await da('pp-page-0'), 1000), 'Facebook 777 : 1 000 DA + jours du sponsor ouvert Facebook');
    assert.ok(base(await da('pp-page-1'), 2000), 'Instagram 777 : jamais mélangé avec Facebook 777');
    assert.equal(await da('pp-page-2'), 8000, 'ancien « tkU » unique : retenu par TikTok');
    assert.equal(await da('pp-page-3'), 16000, 'page archivée : chiffres gardés');
    assert.ok(base(await da('pp-sans-page'), 36000), 'ambigu (4 000) + sans page (32 000) + jours du sponsor ouvert « 777 »');
    await controlesMiseEnPage(r.page);
    // filtre « Pages archivées » des Sponsors
    await r.page.locator('#onglet-sponsors').click();
    await r.page.locator('#fsp-page').selectOption('archivees');
    await r.page.locator('#fsp-ope_arch').waitFor();
    await r.page.waitForFunction(() => !document.querySelector('#fsp-ope_fb'));
    assert.deepEqual(r.erreurs, []);
    await r.contexte.close();
  });

  it('arabe 390 px : Historique et Ouverts traduits (client, page, chercher plus loin), sans clé visible', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/clients', titre: 'Clients' });
    await page.locator('#btn-langue').click();
    await page.waitForFunction(() => document.documentElement.lang === 'ar');
    // la coquille est remontée après le changement de langue : on attend l'écran arabe stable avant de naviguer
    await page.waitForFunction(() => document.querySelector('#btn-langue')?.textContent.includes('Français') && document.querySelector('h1')?.textContent.trim() !== 'Clients');
    await page.evaluate(() => { location.hash = '#/clients?vue=historique'; });
    await page.locator('#histo-page-d-abord').waitFor();
    await choisirClient(page, 'Doublon', 'Boutique Doublon');
    await page.locator('#histo-page').waitFor();
    const texte = await page.locator('main, .contenu').first().innerText();
    assert.doesNotMatch(texte, /\b(histo|page|pages|pp)\.[a-z_]+/);
    await controlesMiseEnPage(page);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });
});
