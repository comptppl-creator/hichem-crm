// =============================================================================
// tests/e2e/ui-alertes.test.mjs — Alertes et suivi (« Alertes et suivi ») : agent externe par l'API REST (compte assistant),
// écran #/alertes (filtres, 7 à la fois, note, Résoudre), visibilité admin, ligne « À faire » de l'accueil.
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/ui-alertes.test.mjs"
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  SAUTER, playwright, adminSet, adminGet, adminList, viderEmulateurs, semerBase, serveurStatique, ouvrirEcran,
  controlesMiseEnPage, creerCompte, nouvellePage, seConnecter, FS, AU, PROJET, MDP,
} from './lot-ui-c-outils.mjs';
import { ajouterJours } from '../../src/core/dates.js';

let S;
let urlBase;
let uidAssistant;

// --- Client REST minimal, tel que décrit à l'agent externe (schema-alertes.md) ---
const valeur = (v) => {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (Number.isInteger(v)) return { integerValue: String(v) };
  if (typeof v === 'string') return { stringValue: v };
  return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, valeur(x)])) } };
};
const champs = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, valeur(v)]));
async function connexionAgent(email) {
  const r = await fetch(`http://${AU}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: MDP, returnSecureToken: true }) });
  const j = await r.json();
  assert.ok(j.idToken, JSON.stringify(j));
  return { jeton: j.idToken, uid: j.localId };
}
const docs = () => `http://${FS}/v1/projects/${PROJET}/databases/(default)/documents`;
const agent = (jeton, url, init = {}) => fetch(url, { ...init, headers: { 'content-type': 'application/json', authorization: `Bearer ${jeton}` } });

async function semer() {
  S = await semerBase();
  const { now, today, meta } = S;
  uidAssistant = await creerCompte('assistant@test.dz');
  await adminSet(`users/${uidAssistant}`, { nom: 'Assistant', email: 'assistant@test.dz', role: 'assistant', membre: null, actif: true, langue: 'fr', ...meta });
  await adminSet('clients/cli_v', {
    nom: 'Client Vieux', nomRecherche: 'client vieux', telephone: '', telKey: '', instagram: '', notes: '', studio: false, archive: false,
    soldeOuvertureDzd: 0, soldeDzd: 45000, detteDepuis: ajouterJours(today, -40), creditMaxDzd: null, promesse: null, derniereRelance: null,
    source: 'app', ...meta,
  });
  // 10 notes : la liste n'en dessine que 7 à la fois
  for (let i = 1; i <= 10; i += 1) {
    await adminSet(`alertes/alr_n${i}`, { titre: `Note ${i}`, texte: 'Suivi', source: 'equipe', niveau: 'info', categorie: 'suivi', lien: null,
      cle: null, statut: 'nouvelle', visibilite: 'equipe', date: today, resoluPar: null, resoluLe: null, auteurNom: 'Hichem',
      createdAt: now - i * 1000, createdBy: S.uids.admin, updatedAt: now - i * 1000, updatedBy: S.uids.admin });
  }
}

describe('Alertes et suivi (agent REST + navigateur + émulateurs)', { skip: SAUTER, timeout: 600_000 }, () => {
  let navigateur, serveur;
  before(async () => {
    await viderEmulateurs();
    await semer();
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  it('agent externe : crée puis met à jour la même alerte (même clé), lit tout (lot 29) mais n\'écrit rien d\'autre', async () => {
    const { jeton, uid } = await connexionAgent('assistant@test.dz');
    const cle = 'pub.meta1.seuil';
    const url = `${docs()}/alertes/cle_${cle}`;
    // 1) la clé est libre : 404 (et non 403)
    assert.equal((await agent(jeton, url)).status, 404);
    const now = Date.now();
    const doc = { titre: 'Compte Meta 1 bloqué', texte: 'Paiement refusé', source: 'assistant', niveau: 'urgent', categorie: 'pub',
      lien: { type: 'compte', id: 'pub_1', nom: 'Meta 1' }, cle, statut: 'nouvelle', visibilite: 'equipe', date: S.today,
      resoluPar: null, resoluLe: null, createdAt: now, createdBy: uid, updatedAt: now, updatedBy: uid };
    let r = await agent(jeton, `${url}?currentDocument.exists=false`, { method: 'PATCH', body: JSON.stringify({ fields: champs(doc) }) });
    assert.ok(r.ok, await r.text());
    // 2) même clé plus tard : mise à jour de quelques champs (updateMask), pas de doublon
    const masque = ['texte', 'updatedAt', 'updatedBy'].map((c) => `updateMask.fieldPaths=${c}`).join('&');
    r = await agent(jeton, `${url}?currentDocument.exists=true&${masque}`, { method: 'PATCH',
      body: JSON.stringify({ fields: champs({ texte: 'Paiement refusé (2e essai)', updatedAt: Date.now(), updatedBy: uid }) }) });
    assert.ok(r.ok, await r.text());
    const alertes = (await adminList('alertes')).filter((a) => a.cle === cle);
    assert.equal(alertes.length, 1);
    assert.equal(alertes[0].texte, 'Paiement refusé (2e essai)');
    assert.equal(alertes[0].source, 'assistant');
    // 3) alerte sensible : réservée au responsable
    const cle2 = 'paie.ecart';
    r = await agent(jeton, `${docs()}/alertes/cle_${cle2}?currentDocument.exists=false`, { method: 'PATCH',
      body: JSON.stringify({ fields: champs({ ...doc, cle: cle2, titre: 'Écart sensible', visibilite: 'admin', createdAt: Date.now(), updatedAt: Date.now() }) }) });
    assert.ok(r.ok, await r.text());
    // 4) lecture totale (lot 29, D31) mais aucune écriture ailleurs ; et se faire passer pour l'équipe : refusé
    assert.notEqual((await agent(jeton, `${docs()}/clients/cli_v`)).status, 403);
    assert.equal((await agent(jeton, `${docs()}/settings/general`)).status, 200);
    assert.equal((await agent(jeton, `${docs()}/users/${S.uids.admin}`)).status, 200);
    assert.equal((await agent(jeton, `${docs()}/clients/cli_v`, { method: 'DELETE' })).status, 403);
    assert.equal((await agent(jeton, `${docs()}/settings/general?updateMask.fieldPaths=tauxVente`, { method: 'PATCH',
      body: JSON.stringify({ fields: champs({ tauxVente: 1 }) }) })).status, 403);
    r = await agent(jeton, `${docs()}/alertes/cle_faux?currentDocument.exists=false`, { method: 'PATCH',
      body: JSON.stringify({ fields: champs({ ...doc, cle: 'faux', source: 'equipe' }) }) });
    assert.equal(r.status, 403);
    r = await agent(jeton, `${docs()}/alertes/alr_n1`, { method: 'DELETE' });
    assert.equal(r.status, 403);
  });

  it('accueil (équipe) : bouton Alertes et une seule ligne « À faire » urgente', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/aujourdhui', titre: 'Aujourd’hui' });
    await page.locator('#btn-alertes').waitFor();
    // urgentes visibles par l'équipe : alerte de l'assistant + dette de plus de 30 jours (l'alerte « admin » n'est pas comptée)
    assert.match(await page.locator('#btn-alertes').textContent(), /2 urgente/);
    assert.equal(await page.locator('#afaire-alertes').count(), 1);
    assert.equal(await page.locator('#a-faire li').first().locator('#afaire-alertes').count(), 1, 'en tête de la liste');
    assert.ok(await page.locator('.chiffre').count() <= 5);
    await page.locator('#afaire-alertes a').click();
    await page.getByRole('heading', { level: 1, name: 'Alertes et suivi' }).waitFor();
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('écran (équipe) : 5 par page (téléphone), pages numérotées, filtres, pas d\'alerte admin, note, Résoudre tracé', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/alertes', titre: 'Alertes et suivi' });
    await page.locator('#alertes-liste').waitFor();
    assert.equal(await page.locator('#alertes-liste li').count(), 5);
    await page.locator('#alertes-page-3').waitFor(); // 12 alertes → 3 pages
    assert.match(await page.locator('#alertes-resume').textContent(), /12 au total/); // 10 notes + assistant + dette
    assert.equal(await page.getByText('Écart sensible').count(), 0, 'alerte admin invisible pour l’équipe');
    // la plus urgente d'abord
    assert.match(await page.locator('#alertes-liste li').first().textContent(), /Meta 1 bloqué|Client Vieux/);
    await page.locator('#filtre-source').selectOption('auto');
    assert.equal(await page.locator('#alertes-liste li').count(), 1);
    await page.getByText('Dette en retard : Client Vieux').waitFor();
    await page.locator('#filtre-source').selectOption('');
    await page.locator('#filtre-q').fill('meta 1');
    assert.equal(await page.locator('#alertes-liste li').count(), 1);
    await controlesMiseEnPage(page);
    // Résoudre l'alerte de l'assistant
    await page.locator('#alertes-liste li').first().getByRole('button', { name: 'Résoudre' }).click();
    await page.locator('dialog.modale textarea').fill('Carte changée');
    await page.locator('dialog.modale').getByRole('button', { name: 'Résoudre' }).click();
    await page.getByText('État changé : Résolue.').waitFor();
    const a = await adminGet('alertes/cle_pub.meta1.seuil');
    assert.equal(a.statut, 'resolue');
    assert.equal(a.resoluPar, S.uids.douaa);
    assert.equal(a.resolution, 'Carte changée');
    // Ajouter une note liée à un client
    await page.locator('details.details summary').first().click();
    await page.locator('#form-alerte [name="titre"]').fill('Rappeler le fournisseur');
    await page.locator('#form-alerte [name="niveau"]').selectOption('attention');
    await page.locator('#form-alerte [name="lienType"]').selectOption('client');
    await page.locator('#form-alerte [data-champ="lienClient"] [role="combobox"]').fill('vieux');
    await page.locator('#form-alerte').getByRole('option', { name: 'Client Vieux', exact: true }).click();
    await page.locator('#form-alerte button[type="submit"]').click();
    await page.getByText('Note ajoutée.').waitFor();
    const note = (await adminList('alertes')).find((x) => x.titre === 'Rappeler le fournisseur');
    assert.equal(note.source, 'equipe');
    assert.equal(note.visibilite, 'equipe');
    assert.equal(note.statut, 'nouvelle');
    assert.deepEqual(note.lien, { type: 'client', id: 'cli_v', nom: 'Client Vieux' });
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('écran (admin) : voit l\'alerte réservée au responsable', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/alertes', titre: 'Alertes et suivi' });
    await page.locator('#filtre-q').fill('sensible');
    await page.getByText('Écart sensible').waitFor();
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('compte assistant dans le navigateur : message, pas de CRM', async () => {
    const o = await nouvellePage(navigateur, urlBase, { width: 390, height: 844 });
    await o.aller('#/aujourdhui');
    await seConnecter(o.page, 'assistant@test.dz');
    await o.page.locator('#page-assistant').waitFor();
    assert.equal(await o.page.locator('.menu').count(), 0);
    await o.contexte.close();
  });
});
