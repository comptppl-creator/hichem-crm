// =============================================================================
// tests/e2e/ui-tracking.test.mjs — Portail « Tracking client » (lot 19) :
//   1) équipe : fiche client › « Suivi client » › « Créer le lien » (code 128 bits, lien WhatsApp) ;
//   2) client SANS compte : tracking.html#<code> à 390 px (cartes, alerte de fin, détail, bascule DZD, arabe),
//      aucun champ interne dans le DOM ni dans le JSON lu ; aucun appel à Firebase Auth ;
//   3) code invalide / inexistant → même message neutre ; list anonyme refusé ;
//   4) admin : « Mettre à jour maintenant », « Révoquer » (message neutre identique), « Renouveler » (ancien invalidé).
//   La CSP de tracking.html n'autorise pas l'émulateur : le serveur de test l'ajoute (lot-ui-c-outils.cspEmulateur).
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/ui-tracking.test.mjs"
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  SAUTER, playwright, adminSet, adminGet, viderEmulateurs, semerBase, serveurStatique, ouvrirEcran, nouvellePage, controlesMiseEnPage,
  FS, PROJET,
} from './lot-ui-c-outils.mjs';
import { ajouterJours } from '../../src/core/dates.js';
import { creneauDe, jourCreneau } from '../../src/core/observations-pub.js';
import { CHAMPS_PROJECTION, CHAMPS_SPONSOR, RE_CODE, genererCode } from '../../src/core/tracking.js';

let S;
let urlBase;
const INTERDITS = ['NOTE_SECRETE', '0555 12 34 56', '0555123456', 'cli_t', 'ope_perso', 'ope_std', 'so_trk', 'douaa', 'Douaa', 'act_SECRET',
  '12\u00a0000', '12 000', 'tauxAchat', 'executePar', 'createdBy', 'soldeDzd', 'clientId',
  'Campagne perso']; // libellé interne d'une offre PERSONNALISÉE : jamais publié (titre générique de la plateforme)

async function semer() {
  S = await semerBase();
  const { meta, uids, now, today } = S;
  const J = (n) => ajouterJours(today, n);
  await adminSet('clients/cli_t', {
    nom: 'Client Suivi', nomRecherche: 'client suivi', telephone: '0555 12 34 56', telKey: '555123456', instagram: '', notes: 'NOTE_SECRETE',
    studio: false, archive: false, soldeOuvertureDzd: 0, soldeDzd: 12000, detteDepuis: J(-5), creditMaxDzd: null, promesse: null, derniereRelance: null,
    source: 'app', ...meta,
  });
  const op = (id, o) => adminSet(`operations/${id}`, {
    clientId: 'cli_t', clientNom: 'Client Suivi', offreId: null, libelle: 'Pack', plateforme: 'meta', comptePubId: null,
    prixDzd: 15000, budgetUsdCents: 2000, tauxAchat: 255, dureeJours: 7, date: today, commandeLe: now, statut: 'lance',
    executePar: 'douaa', enregistrePar: uids.admin, dateExecution: now, jourExecution: today, verifiePar: null,
    verifieParUid: null, verifieLe: null, erreur: null, nbErreurs: 0, termineLe: null, stockUsd: true, note: 'NOTE_SECRETE', source: 'app',
    createdAt: now, createdBy: uids.admin, updatedAt: now, updatedBy: uids.admin, ...o,
  });
  // Offre personnalisée : 2 jours à partir d'hier → se termine aujourd'hui ; 100 $ de budget.
  await op('ope_perso', { libelle: 'Campagne perso', budgetUsdCents: 10000, prixDzd: 40000, dureeJours: 2, jourExecution: J(-1), date: J(-1) });
  // Offre standard du catalogue : DZD.
  await op('ope_std', { offreId: 'off_or', libelle: 'Pack Or', dureeJours: 10, jourExecution: J(-2), date: J(-2) });
  await adminSet('sponsorsOuverts/so_trk', {
    clientId: 'cli_t', clientNom: 'Client Suivi', plateforme: 'tiktok', comptePubId: null, executePar: 'douaa', enregistrePar: uids.admin,
    debut: today, fin: null, statut: 'actif', paliers: [{ du: today, budgetUsdCents: 500, tauxVente: 360, parUid: uids.admin, le: now }],
    tauxAchat: 255, note: 'NOTE_SECRETE', arreteLe: null, arreteJour: null, arreteParUid: null, recapOperationId: null, recap: null,
    clotureLe: null, clotureParUid: null, ...meta,
  });
  const collecteLe = now - 5 * 60_000;
  const creneau = creneauDe(collecteLe);
  await adminSet(`observationsPub/ope_perso_${creneau}`, {
    sponsorId: 'ope_perso', sponsorType: 'operation', plateforme: 'meta', comptePubId: null, compteExterne: 'act_SECRET', campagneId: '120200555',
    annonceId: null, statutPlateforme: 'actif', budgetType: 'total', budgetCents: 10000, devise: 'USD', depenseCents: 4200, resultats: 37,
    typeResultat: 'messages', periodeDu: J(-1), periodeAu: jourCreneau(creneau), collecteLe, creneau, qualite: 'complete', source: 'assistant',
    createdAt: collecteLe, createdBy: 'u_assistant',
  });
}

/** Contexte navigateur SANS compte (aucune connexion, aucun stockage). */
async function ouvrirSuivi(navigateur, fragment, viewport = { width: 390, height: 844 }) {
  const o = await nouvellePage(navigateur, urlBase, viewport);
  const requetes = [];
  o.page.on('request', (r) => requetes.push(r.url()));
  await o.page.goto(`${urlBase}/tracking.html?emu#${fragment}`);
  await o.page.locator('#track-erreur, #track-maj, #track-reseau').first().waitFor();
  return { ...o, requetes };
}

describe('Portail Tracking client (navigateur + émulateurs)', { skip: SAUTER, timeout: 600_000 }, () => {
  let navigateur, serveur;
  let code1;
  let messageNeutre;
  before(async () => {
    await viderEmulateurs();
    await semer();
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  it('équipe : fiche client › Suivi client › Créer le lien (code 128 bits, WhatsApp vers le client)', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/clients/cli_t', titre: 'Fiche client' });
    await page.locator('#btn-suivi-client').click();
    await page.locator('#suivi-aucun').waitFor();
    assert.equal(await page.locator('#btn-suivi-revoquer').count(), 0);
    // Aperçu avant création : le nom qui sera affiché + avertissement
    assert.equal(await page.locator('#suivi-apercu-nom').textContent(), 'Client Suivi');
    assert.match(await page.locator('#suivi-apercu-avert').textContent(), /Le client verra ce texte/);
    await page.locator('#btn-suivi-creer').click();
    await page.locator('#suivi-lien').waitFor();
    const url = (await page.locator('#suivi-lien').textContent()).trim();
    const m = url.match(/\/tracking\.html#([A-Za-z0-9_-]+)$/);
    assert.ok(m, url);
    code1 = m[1];
    assert.equal(code1.length, 22);
    assert.match(code1, RE_CODE);
    const wa = await page.locator('#btn-suivi-whatsapp').getAttribute('href');
    assert.match(wa, /^https:\/\/wa\.me\/213555123456\?text=/);
    assert.ok(decodeURIComponent(wa).includes(url));
    assert.match(await page.locator('#suivi-maj').textContent(), /Dernière mise à jour : \d{2}\/\d{2}\/\d{4} à \d{2}:\d{2}/);
    // Aperçu après publication : nom + titres exactement comme chez le client (libellé interne de l'offre perso absent)
    assert.equal(await page.locator('#suivi-apercu-nom').textContent(), 'Client Suivi');
    assert.match(await page.locator('#suivi-apercu-avert').textContent(), /Le client verra ce texte/);
    const apercu = await page.locator('#suivi-apercu-sponsors li').allInnerTexts();
    assert.equal(apercu.length, 3, apercu.join(' | '));
    assert.ok(apercu.some((x) => x.startsWith('Pack Or')), apercu.join(' | '));
    assert.ok(apercu.some((x) => x.startsWith('Facebook / Instagram')), apercu.join(' | '));
    assert.ok(apercu.some((x) => x.startsWith('Sponsor sans date de fin')), apercu.join(' | '));
    assert.ok(!apercu.join(' ').includes('Campagne perso'));
    // Équipe : ni révoquer ni renouveler
    assert.equal(await page.locator('#btn-suivi-revoquer').count(), 0);
    assert.equal(await page.locator('#btn-suivi-renouveler').count(), 0);
    const lien = await adminGet('trackingLiens/cli_t');
    assert.equal(lien.code, code1);
    assert.equal(lien.actif, true);
    await controlesMiseEnPage(page);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('JSON public : liste blanche stricte, aucun champ interne ; lecture anonyme du doc, list anonyme refusé', async () => {
    const base = `http://${FS}/v1/projects/${PROJET}/databases/(default)/documents`;
    const r = await fetch(`${base}/trackingPublic/${code1}`);
    assert.equal(r.status, 200);
    const texte = await r.text();
    const j = JSON.parse(texte);
    assert.deepEqual(Object.keys(j.fields).sort(), [...CHAMPS_PROJECTION].sort());
    const sponsors = j.fields.sponsors.arrayValue.values;
    assert.equal(sponsors.length, 3);
    for (const s of sponsors) assert.deepEqual(Object.keys(s.mapValue.fields).sort(), [...CHAMPS_SPONSOR].sort());
    for (const x of INTERDITS) assert.ok(!texte.includes(x), `fuite dans le JSON : ${x}`);
    assert.equal((await fetch(`${base}/trackingPublic`)).status, 403);
    const q = await fetch(`${base}:runQuery`, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'trackingPublic' }], where: { fieldFilter: { field: { fieldPath: 'actif' }, op: 'EQUAL', value: { booleanValue: true } } } } }) });
    assert.equal(q.status, 403);
    assert.equal((await fetch(`${base}/trackingLiens/cli_t`)).status, 403);
  });

  it('client sans compte : cartes à 390 px, alerte de fin, détail, bascule DZD (offre avec taux seulement), arabe', async () => {
    const { page, contexte, erreurs, requetes } = await ouvrirSuivi(navigateur, code1);
    await page.getByRole('heading', { level: 1, name: 'Suivi de vos sponsors' }).waitFor();
    assert.equal(await page.locator('#track-client').textContent(), 'Client Suivi');
    assert.match(await page.locator('#track-maj').textContent(), /Dernière mise à jour : \d{2}\/\d{2}\/\d{4} à \d{2}:\d{2}/);
    assert.equal(await page.locator('article.carte-res').count(), 3);
    const cartes = await page.locator('article.carte-res').allInnerTexts();
    // Offre personnalisée : titre générique de la plateforme (son libellé interne n'est jamais publié)
    const perso = cartes.find((c) => !c.includes('Pack Or') && !c.includes('Sponsor sans date de fin'));
    assert.ok(perso.startsWith('Facebook / Instagram') || perso.includes('Facebook / Instagram'), perso);
    assert.ok(perso.includes("Se termine aujourd'hui"), perso);
    assert.ok(perso.includes('100,00') && perso.includes('42,00') && perso.includes('37'), perso);
    assert.ok(perso.includes('Résultats (messages)'), perso); // clé de la liste fermée, traduite
    const std = cartes.find((c) => c.includes('Pack Or'));
    assert.match(std, /15\s000\sDA/);
    const ouvert = cartes.find((c) => c.includes('Sponsor sans date de fin'));
    assert.ok(ouvert.includes('5,00'), ouvert);
    // Bouton dinar : seulement pour l'offre qui a un taux enregistré (sponsor ouvert, 360 DA/$)
    assert.equal(await page.locator('[id^="track-devise-"]').count(), 1);
    const bascule = page.locator('[id^="track-devise-"]');
    assert.equal(await bascule.textContent(), 'Afficher en dinar');
    await bascule.click();
    const idx = (await page.locator('[id^="track-devise-"]').getAttribute('id')).split('-').pop();
    assert.match(await page.locator(`#track-s${idx}`).innerText(), /1\s800\sDA/);
    await page.locator('[id^="track-devise-"]').click();
    assert.ok((await page.locator(`#track-s${idx}`).innerText()).includes('5,00'));
    // Détail au clic (toute la carte)
    await page.locator('article.carte-res').filter({ hasNotText: 'Pack Or' }).filter({ hasNotText: 'Sponsor sans date de fin' }).locator('.carte-res-lien').click();
    const detail = await page.locator('#track-detail').innerText();
    assert.ok(detail.includes('Budget restant') && detail.includes('58,00'), detail);
    await page.locator('dialog').getByRole('button', { name: 'Fermer' }).click();
    await controlesMiseEnPage(page);
    const dom = await page.evaluate(() => document.documentElement.outerHTML);
    for (const x of INTERDITS) assert.ok(!dom.includes(x), `fuite dans le DOM : ${x}`);
    assert.ok(!requetes.some((u) => /identitytoolkit|securetoken|firebase-auth/.test(u)), 'aucun appel à Firebase Auth');
    assert.equal(await page.locator('meta[name="robots"]').getAttribute('content'), 'noindex, nofollow, noarchive, nosnippet');
    // Arabe
    await page.locator('#track-langue').click();
    assert.equal(await page.evaluate(() => document.documentElement.dir), 'rtl');
    await page.getByRole('heading', { level: 1, name: 'متابعة إعلاناتك' }).waitFor();
    const cartesAr = await page.locator('article.carte-res').allInnerTexts();
    assert.ok(cartesAr.some((c) => c.includes('ينتهي اليوم')));
    assert.ok(cartesAr.some((c) => c.includes('النتائج (رسائل)')), cartesAr.join(' | '));
    await controlesMiseEnPage(page);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('code invalide ou inexistant : même message neutre', async () => {
    const a = await ouvrirSuivi(navigateur, 'abc');
    messageNeutre = await a.page.locator('#track-erreur').innerText();
    assert.ok(messageNeutre.includes('Lien indisponible'));
    await controlesMiseEnPage(a.page);
    await a.contexte.close();
    const b = await ouvrirSuivi(navigateur, genererCode());
    assert.equal(await b.page.locator('#track-erreur').innerText(), messageNeutre);
    assert.deepEqual(b.erreurs, []);
    await b.contexte.close();
  });

  it('admin : mettre à jour, révoquer (message neutre identique), renouveler (ancien invalidé)', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/clients/cli_t', titre: 'Fiche client' });
    await page.locator('#btn-suivi-client').click();
    await page.locator('#suivi-lien').waitFor();
    const avant = (await adminGet('trackingLiens/cli_t')).majLe;
    await page.locator('#btn-suivi-maj').click();
    for (let i = 0; i < 50 && (await adminGet('trackingLiens/cli_t')).majLe === avant; i += 1) await page.waitForTimeout(100);
    assert.ok((await adminGet('trackingLiens/cli_t')).majLe > avant);
    // Révoquer
    await page.locator('#btn-suivi-revoquer').click();
    await page.locator('dialog').getByRole('button', { name: 'Révoquer le lien' }).click();
    await page.locator('#suivi-revoque').waitFor();
    const r = await ouvrirSuivi(navigateur, code1);
    assert.equal(await r.page.locator('#track-erreur').innerText(), messageNeutre);
    await r.contexte.close();
    // Renouveler depuis l'état révoqué
    await page.locator('#btn-suivi-renouveler').click();
    await page.locator('dialog').getByRole('button', { name: 'Renouveler le lien' }).click();
    await page.locator('#suivi-lien').waitFor();
    const code2 = (await page.locator('#suivi-lien').textContent()).trim().split('#').pop();
    assert.notEqual(code2, code1);
    // Renouveler depuis l'état actif : l'ancien code est invalidé dans le même lot
    await page.locator('#btn-suivi-renouveler').click();
    await page.locator('dialog').getByRole('button', { name: 'Renouveler le lien' }).click();
    await page.waitForFunction((c) => !document.querySelector('#suivi-lien')?.textContent.endsWith(c), code2);
    const code3 = (await page.locator('#suivi-lien').textContent()).trim().split('#').pop();
    assert.notEqual(code3, code2);
    const v2 = await ouvrirSuivi(navigateur, code2);
    assert.equal(await v2.page.locator('#track-erreur').innerText(), messageNeutre);
    await v2.contexte.close();
    const v3 = await ouvrirSuivi(navigateur, code3);
    assert.equal(await v3.page.locator('article.carte-res').count(), 3);
    await v3.contexte.close();
    assert.equal((await adminGet('trackingLiens/cli_t')).code, code3);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });
});
