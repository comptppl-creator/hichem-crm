// =============================================================================
// tests/e2e/ui-observations-pub.test.mjs — Observations publicitaires (lot 18, mode observation) :
//   1) l'agent externe (compte « assistant ») crée une observation par l'API REST (id déterministe), ne peut ni
//      l'écraser, ni la relire, ni la modifier ; un id inexistant répond 404 ;
//   2) écran du sponsor ouvert : « Dernière observation » (fraîcheur, statut, 3 chiffres, écart de budget CRM ↔ plateforme),
//      détail au clic, historique 7 par 7 (8 documents lus à l'ouverture, la suite au clic) ; 360 px ;
//   3) Alertes et suivi : alerte automatique « Annonce refusée » (id stable), lien vers le sponsor.
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/ui-observations-pub.test.mjs"
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  SAUTER, playwright, adminSet, adminList, viderEmulateurs, semerBase, serveurStatique, ouvrirEcran, controlesMiseEnPage,
  creerCompte, FS, AU, PROJET, MDP,
} from './lot-ui-c-outils.mjs';
import { ajouterJours } from '../../src/core/dates.js';
import { creneauDe, jourCreneau } from '../../src/core/observations-pub.js';

let S;
let urlBase;
const SO = 'so_obs000000001';
const H = 3_600_000;

const valeur = (v) => {
  if (v === null || v === undefined) return { nullValue: null };
  if (Number.isInteger(v)) return { integerValue: String(v) };
  if (typeof v === 'string') return { stringValue: v };
  throw new Error('type non prévu');
};
const champs = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, valeur(v)]));
const docs = () => `http://${FS}/v1/projects/${PROJET}/databases/(default)/documents`;
const agent = (jeton, url, init = {}) => fetch(url, { ...init, headers: { 'content-type': 'application/json', authorization: `Bearer ${jeton}` } });

function observation(collecteLe, over = {}) {
  const creneau = creneauDe(collecteLe);
  const jour = jourCreneau(creneau);
  return {
    sponsorId: SO, sponsorType: 'ouvert', plateforme: 'meta', comptePubId: null, compteExterne: 'act_777', campagneId: '120200555',
    annonceId: null, statutPlateforme: 'actif', budgetType: 'quotidien', budgetCents: 500, devise: 'USD', depenseCents: 420, resultats: 9,
    periodeDu: jour, periodeAu: jour, collecteLe, creneau, qualite: 'complete', source: 'assistant', createdAt: collecteLe, createdBy: 'u_x', ...over,
  };
}

async function semer() {
  S = await semerBase();
  const { meta, uids, now } = S;
  const J = (n) => ajouterJours(S.today, n);
  const uidAssistant = await creerCompte('assistant@test.dz');
  await adminSet(`users/${uidAssistant}`, { nom: 'Assistant', email: 'assistant@test.dz', role: 'assistant', membre: null, actif: true, langue: 'fr', ...meta });
  await adminSet('clients/cli_o', {
    nom: 'Client Obs', nomRecherche: 'client obs', telephone: '', telKey: '', instagram: '', notes: '', studio: false, archive: false,
    soldeOuvertureDzd: 0, soldeDzd: 0, detteDepuis: null, creditMaxDzd: null, promesse: null, derniereRelance: null, source: 'app', ...meta,
  });
  await adminSet(`sponsorsOuverts/${SO}`, {
    clientId: 'cli_o', clientNom: 'Client Obs', plateforme: 'meta', comptePubId: null, executePar: 'douaa', enregistrePar: uids.admin,
    debut: J(-3), fin: null, statut: 'actif',
    paliers: [{ du: J(-3), budgetUsdCents: 500, tauxVente: 360, parUid: uids.admin, le: now - 3 * 86_400_000 }],
    tauxAchat: 255, note: '', arreteLe: null, arreteJour: null, arreteParUid: null, recapOperationId: null, recap: null,
    clotureLe: null, clotureParUid: null, ...meta,
  });
  // 8 observations anciennes (une toutes les 2 h) ; la plus récente est écrite par l'agent dans le 1er test.
  for (let i = 1; i <= 8; i += 1) {
    const o = observation(now - i * 2 * H - 5 * 60_000, { budgetCents: 500 });
    await adminSet(`observationsPub/${SO}_${o.creneau}`, o);
  }
}

describe('Observations pub (navigateur + émulateurs)', { skip: SAUTER, timeout: 600_000 }, () => {
  let navigateur, serveur;
  before(async () => {
    await viderEmulateurs();
    await semer();
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  it('agent externe : 404 sur un créneau libre, création, jamais d\'écrasement ; relecture permise (lot 29)', async () => {
    const r0 = await fetch(`http://${AU}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'assistant@test.dz', password: MDP, returnSecureToken: true }) });
    const { idToken: jeton, localId: uid } = await r0.json();
    assert.ok(jeton);
    const now = Date.now();
    const o = observation(now, { createdBy: uid, budgetCents: 600, statutPlateforme: 'refuse', resultats: 11 });
    const url = `${docs()}/observationsPub/${SO}_${o.creneau}`;
    assert.equal((await agent(jeton, url)).status, 404);
    let r = await agent(jeton, `${url}?currentDocument.exists=false`, { method: 'PATCH', body: JSON.stringify({ fields: champs(o) }) });
    assert.ok(r.ok, await r.text());
    // Même créneau renvoyé : refusé (jamais d'écrasement) ; relecture AUTORISÉE (lot 29, D31) ; modification refusée
    r = await agent(jeton, `${url}?currentDocument.exists=false`, { method: 'PATCH', body: JSON.stringify({ fields: champs({ ...o, budgetCents: 999 }) }) });
    assert.ok(!r.ok);
    assert.equal((await agent(jeton, url)).status, 200);
    r = await agent(jeton, `${url}?updateMask.fieldPaths=budgetCents`, { method: 'PATCH', body: JSON.stringify({ fields: champs({ budgetCents: 1 }) }) });
    assert.equal(r.status, 403);
    assert.equal((await agent(jeton, url, { method: 'DELETE' })).status, 403);
    const tous = (await adminList('observationsPub')).filter((x) => x.creneau === o.creneau);
    assert.equal(tous.length, 1);
    assert.equal(tous[0].budgetCents, 600);
  });

  it('admin 360 px : dernière observation, écart de budget, détail, historique 7 par 7', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase,
      { email: 'admin@test.dz', hash: `#/sponsor-ouvert/${SO}`, titre: 'Sponsor ouvert', viewport: { width: 360, height: 800 } });
    const carte = page.locator('#obs-carte');
    await carte.waitFor();
    await carte.getByText('À jour').waitFor();
    await carte.getByText('Annonce refusée').waitFor();
    await carte.getByText('Meta · 120200555').waitFor();
    assert.ok((await carte.locator('.carte-res-chiffres').innerText()).includes('6,00'));
    assert.ok((await carte.locator('.carte-res-chiffres').innerText()).includes('11'));
    await carte.getByText(/Écart de budget : \S*\+1,00.*\(\+20 %\) · CRM \S*5,00/).waitFor();
    await page.locator('#obs-depense').getByText('dépense non comparable : jours pas encore comptés').waitFor();
    assert.ok(await carte.evaluate((n) => n.classList.contains('ton-danger')), 'refus = rouge');
    // 9 documents lus à l'ouverture (8 + 1 pour savoir s'il en reste)
    assert.equal(await page.evaluate(() => globalThis.__hichemLectures.parCollection.observationsPub), 9);
    await controlesMiseEnPage(page);
    // Détail au clic sur la carte
    await carte.locator('.carte-res-lien').click();
    const dlg = page.locator('dialog.modale').last();
    await dlg.locator('#obs-detail').getByText('act_777').waitFor();
    await dlg.getByText('Budget CRM, budget plateforme et dépense réelle sont 3 choses différentes.').waitFor();
    await dlg.getByRole('button', { name: 'Fermer' }).click();
    // Historique : 5 lignes (téléphone), puis la page 2 (4 lignes) ; pas de relecture inutile
    await page.locator('#obs-section summary').click();
    assert.equal(await page.locator('#obs-hist-liste .ligne').count(), 5);
    await page.locator('#obs-hist-page-2').click();
    await page.waitForFunction(() => document.querySelectorAll('#obs-hist-liste .ligne').length === 4);
    assert.equal(await page.evaluate(() => globalThis.__hichemLectures.parCollection.observationsPub), 9);
    assert.equal(await page.locator('#obs-hist-suiv').isDisabled(), true);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('équipe : voit l\'observation ; Alertes et suivi : « Annonce refusée » automatique, lien vers le sponsor', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase,
      { email: 'douaa@test.dz', hash: `#/sponsor-ouvert/${SO}`, titre: 'Sponsor ouvert', viewport: { width: 390, height: 844 } });
    await page.locator('#obs-carte').getByText('Annonce refusée').waitFor();
    await page.evaluate(() => { location.hash = '#/alertes'; });
    await page.getByRole('heading', { level: 1, name: 'Alertes et suivi' }).waitFor();
    const ligne = page.getByRole('link', { name: /Annonce refusée sur Meta : 120200555/ });
    await ligne.waitFor();
    assert.equal(await ligne.count(), 1, 'une seule alerte (id stable)');
    assert.match(await ligne.getAttribute('href'), new RegExp(`#/sponsor-ouvert/${SO}$`));
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });
});
