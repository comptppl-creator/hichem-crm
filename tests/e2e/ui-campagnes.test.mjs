// =============================================================================
// tests/e2e/ui-campagnes.test.mjs — Lot 23 « Confirmer le lien de la campagne » :
//   1) l'assistant (REST) écrit / remplace `campagnesPub` (timestamp), ne supprime jamais, l'équipe ne peut pas écrire ;
//   2) création d'un sponsoring (360 px) : bouton, campagne PROPOSÉE d'après l'alias (badge « À confirmer », liste figée),
//      Modifier, recherche, plusieurs cases, Confirmer ; le lien (ids) est posé après l'enregistrement ; texte jamais en HTML ;
//   3) fiche d'un sponsoring existant : lien depuis le détail, relu avec les noms ;
//   4) liste campagnesPub vide : message clair, Passer ne bloque rien ; alias du client (fiche › Modifier) ; arabe.
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/ui-campagnes.test.mjs"
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  SAUTER, playwright, adminSet, adminList, adminGet, viderEmulateurs, semerBase, serveurStatique, ouvrirEcran, controlesMiseEnPage,
  creerCompte, FS, AU, PROJET, MDP,
} from './lot-ui-c-outils.mjs';

let S;
let urlBase;

const docs = () => `http://${FS}/v1/projects/${PROJET}/databases/(default)/documents`;
const valeur = (v) => {
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (v === null) return { nullValue: null };
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(valeur) } };
  if (typeof v === 'object') return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, valeur(x)])) } };
  throw new Error('type non prévu');
};
const champs = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, valeur(v)]));
const rest = (jeton, url, init = {}) => fetch(url, { ...init, headers: { 'content-type': 'application/json', authorization: `Bearer ${jeton}` } });
/** Écrit un document avec Timestamp (adminSet ne sait pas), sans règles (jeton owner). */
const semerTs = async (chemin, data) => {
  const r = await rest('owner', `${docs()}/${chemin}`, { method: 'PATCH', body: JSON.stringify({ fields: champs(data) }) });
  assert.ok(r.ok, await r.text());
};
const jetonDe = async (email) => {
  const r = await fetch(`http://${AU}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: MDP, returnSecureToken: true }) });
  return (await r.json()).idToken;
};

const CAMPS_META = [
  { id: '1001', nom: 'Soldes Janvier', statut: 'ACTIVE' },
  { id: '1002', nom: 'Ramadan Nour', statut: 'ACTIVE' },
  { id: '1003', nom: 'Promo autre boutique', statut: 'PAUSED' },
  { id: '1004', nom: '<b>gras</b><img src=x onerror=alert(1)>', statut: 'ACTIVE' },
];

async function semer() {
  S = await semerBase();
  const { meta, uids, now } = S;
  const uidAssistant = await creerCompte('assistant@test.dz');
  await adminSet(`users/${uidAssistant}`, { nom: 'Assistant', email: 'assistant@test.dz', role: 'assistant', membre: null, actif: true, langue: 'fr', ...meta });
  const client = (id, nom, extra = {}) => adminSet(`clients/${id}`, {
    nom, nomRecherche: nom.toLowerCase(), telephone: '', telKey: '', instagram: '', notes: '', studio: false, archive: false,
    soldeOuvertureDzd: 0, soldeDzd: 0, detteDepuis: null, creditMaxDzd: null, promesse: null, derniereRelance: null, source: 'app', ...meta, ...extra,
  });
  await client('cli_nour', 'Boutique Nour', { aliasCampagnes: ['Soldes Janvier'] });
  await client('cli_autre', 'Client Autre');
  await adminSet('offres/off_pack7', { nom: 'Pack 7 jours', prixDzd: 30000, budgetUsdCents: 10000, dureeJours: 7, actif: true, source: 'app', ...meta });
  await adminSet('operations/ope_tt', {
    clientId: 'cli_autre', clientNom: 'Client Autre', offreId: null, libelle: 'Pack TikTok', plateforme: 'tiktok', comptePubId: null,
    prixDzd: 10000, budgetUsdCents: 2000, tauxAchat: 255, dureeJours: 7, date: S.today, commandeLe: now, statut: 'en_attente',
    executePar: 'douaa', enregistrePar: uids.admin, dateExecution: null, jourExecution: null, verifiePar: null,
    verifieParUid: null, verifieLe: null, erreur: null, nbErreurs: 0, termineLe: null, stockUsd: true, note: '', source: 'app',
    createdAt: now, createdBy: uids.admin, updatedAt: now, updatedBy: uids.admin,
  });
}

const dlg = (page) => page.locator('dialog.modale').last();

describe('Lien de campagne (navigateur + émulateurs)', { skip: SAUTER, timeout: 600_000 }, () => {
  let navigateur, serveur;
  before(async () => {
    await viderEmulateurs();
    await semer();
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  it('assistant (REST) : écrit et remplace campagnesPub, lit, ne supprime jamais ; l\'équipe lit mais n\'écrit pas', async () => {
    const jeton = await jetonDe('assistant@test.dz');
    assert.ok(jeton);
    const url = (id) => `${docs()}/campagnesPub/${id}`;
    const corps = (extra = {}) => JSON.stringify({ fields: champs({ compteNom: 'Compte Partagé', maj: new Date(), campagnes: CAMPS_META, ...extra }) });
    let r = await rest(jeton, url('meta_act_100'), { method: 'PATCH', body: corps() });
    assert.ok(r.ok, await r.text());
    // remplacement complet (mise à jour de la liste)
    r = await rest(jeton, url('meta_act_100'), { method: 'PATCH', body: corps({ compteNom: 'Compte Partagé' }) });
    assert.ok(r.ok, await r.text());
    r = await rest(jeton, url('tiktok_700'), { method: 'PATCH', body: corps({ compteNom: 'TikTok Boutiques', campagnes: [{ id: '9001', nom: 'Nour TikTok', statut: 'ACTIVE' }] }) });
    assert.ok(r.ok, await r.text());
    assert.equal((await rest(jeton, url('meta_act_100'))).status, 200);
    assert.equal((await rest(jeton, url('meta_act_100'), { method: 'DELETE' })).status, 403);
    // jamais d'identifiant libre ni de champ en plus
    r = await rest(jeton, url('autre_compte'), { method: 'PATCH', body: corps() });
    assert.equal(r.status, 403);
    r = await rest(jeton, url('meta_act_101'), { method: 'PATCH', body: JSON.stringify({ fields: champs({ compteNom: 'X', maj: new Date(), campagnes: [], jeton: 'secret' }) }) });
    assert.equal(r.status, 403);
    // équipe : lecture oui, écriture non
    const equipe = await jetonDe('douaa@test.dz');
    assert.equal((await rest(equipe, url('meta_act_100'))).status, 200);
    assert.equal((await rest(equipe, url('meta_act_100'), { method: 'PATCH', body: corps({ compteNom: 'Piraté' }) })).status, 403);
    assert.equal((await rest(equipe, url('meta_act_100'), { method: 'DELETE' })).status, 403);
    assert.equal((await adminGet('campagnesPub/meta_act_100')).compteNom, 'Compte Partagé');
    assert.equal((await adminList('campagnesPub')).length, 2);
  });

  it('création (équipe, 360 px) : proposition par alias à confirmer, Modifier, recherche, 2 cases, Confirmer, lien posé après l\'enregistrement', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase,
      { email: 'douaa@test.dz', hash: '#/nouveau-sponsoring?client=cli_nour', titre: 'Nouveau sponsoring', viewport: { width: 360, height: 800 } });
    const f = page.locator('#form-sponsoring');
    await f.locator('select[name="offre"]').selectOption('off_pack7');
    await f.locator('label.choix', { hasText: 'Douaa' }).click();
    assert.equal(await page.locator('#lien-campagne-resume').textContent(), 'Aucun lien de campagne pour le moment (facultatif).');
    await page.locator('#btn-lien-campagne').click();

    const d = dlg(page);
    await d.getByRole('heading', { name: 'Lien de la campagne' }).waitFor();
    // Proposition d'après l'alias : pré-cochée, badge, liste figée tant qu'on n'a pas appuyé sur Modifier
    await d.locator('#campagnes-proposee').getByText('Soldes Janvier').waitFor();
    await d.locator('.lien-camp-ligne', { hasText: 'Soldes Janvier' }).getByText('À confirmer').waitFor();
    assert.equal(await d.locator('#camp-meta_act_100-1001').isChecked(), true);
    assert.equal(await d.locator('#camp-meta_act_100-1002').isChecked(), false);
    assert.equal(await d.locator('#camp-meta_act_100-1002').isDisabled(), true, 'figée avant « Modifier »');
    assert.equal(await d.locator('select[name="compte"]').inputValue(), 'meta_act_100');
    // Le HTML d'une campagne reste du texte : aucun <b> ni <img> dans la fenêtre
    await d.getByText('<b>gras</b><img src=x onerror=alert(1)>').waitFor();
    assert.equal(await d.locator('.lien-camp-liste b, .lien-camp-liste img').count(), 0);
    await controlesMiseEnPage(page);
    // 3 boutons, ≥ 48 px
    for (const nom of ['Confirmer', 'Modifier', 'Passer']) {
      const h = (await d.getByRole('button', { name: nom, exact: true }).boundingBox()).height;
      assert.ok(h >= 47.5, `${nom} : ${h}px`);
    }
    // Modifier : liste modifiable, bannière retirée ; recherche
    await d.getByRole('button', { name: 'Modifier', exact: true }).click();
    assert.equal(await d.locator('#camp-meta_act_100-1002').isDisabled(), false);
    await d.locator('input[name="recherche"]').fill('ramadan');
    assert.equal(await d.locator('.lien-camp-ligne:visible').count(), 1);
    await d.locator('#camp-meta_act_100-1002').check();
    await d.getByText('2 campagne(s) cochée(s) sur 10 au plus').waitFor();
    await d.getByRole('button', { name: 'Confirmer', exact: true }).click();
    await page.locator('dialog.modale').waitFor({ state: 'detached' });
    await page.getByText('Lien : Compte Partagé · Soldes Janvier, Ramadan Nour (confirmée)').waitFor();
    assert.equal((await adminList('operations')).filter((o) => o.clientId === 'cli_nour').length, 0, 'rien d\'écrit avant l\'enregistrement');

    await f.getByRole('button', { name: 'Enregistrer le sponsoring' }).click();
    await page.getByRole('heading', { level: 1, name: 'Fiche client' }).waitFor();
    const ops = (await adminList('operations')).filter((o) => o.clientId === 'cli_nour');
    assert.equal(ops.length, 1);
    assert.deepEqual([ops[0].lienPlateforme, ops[0].compteId, ops[0].campagnesLiees, ops[0].statutLien], ['meta', 'act_100', ['1001', '1002'], 'confirme']);
    assert.equal(ops[0].prixDzd, 30000, 'montants inchangés');
    assert.ok((await adminList('journal')).some((j) => j.action === 'operation.lien_campagne'));
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('création : « Passer » n\'enregistre aucun lien et ne bloque pas ; cocher 0 campagne refuse Confirmer', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase,
      { email: 'douaa@test.dz', hash: '#/nouveau-sponsoring?client=cli_autre', titre: 'Nouveau sponsoring', viewport: { width: 360, height: 800 } });
    const f = page.locator('#form-sponsoring');
    await f.locator('select[name="offre"]').selectOption('off_pack7');
    await f.locator('label.choix', { hasText: 'Douaa' }).click();
    await page.locator('#btn-lien-campagne').click();
    const d = dlg(page);
    // Pas de proposition pour ce client : liste modifiable, pas de bouton Modifier
    assert.equal(await d.getByRole('button', { name: 'Modifier', exact: true }).count(), 0);
    assert.equal(await d.locator('#campagnes-proposee').isVisible(), false);
    await d.getByRole('button', { name: 'Confirmer', exact: true }).click();
    await d.getByText('Cochez au moins une campagne, ou appuyez sur « Passer ».').waitFor();
    await d.getByRole('button', { name: 'Passer', exact: true }).click();
    await page.locator('dialog.modale').waitFor({ state: 'detached' });
    assert.equal(await page.locator('#lien-campagne-resume').textContent(), 'Aucun lien de campagne pour le moment (facultatif).');
    await f.getByRole('button', { name: 'Enregistrer le sponsoring' }).click();
    await page.getByRole('heading', { level: 1, name: 'Fiche client' }).waitFor();
    const ops = (await adminList('operations')).filter((o) => o.clientId === 'cli_autre' && o.id !== 'ope_tt');
    assert.equal(ops.length, 1);
    assert.equal('campagnesLiees' in ops[0], false, 'aucun champ de lien');
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('fiche d\'un sponsoring existant : lien depuis le détail (admin), relu avec les noms ; 10 cases au plus', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase,
      { email: 'admin@test.dz', hash: '#/clients/cli_autre', titre: 'Fiche client', viewport: { width: 390, height: 844 } });
    await page.locator('#onglet-sponsors').click();
    await page.locator('#fsp-ope_tt .carte-res-lien').click();
    await dlg(page).getByRole('button', { name: 'Confirmer le lien de la campagne' }).click();
    const d = dlg(page);
    await d.locator('select[name="compte"]').selectOption('tiktok_700');
    await d.locator('#camp-tiktok_700-9001').check();
    await d.getByRole('button', { name: 'Confirmer', exact: true }).click();
    await page.getByText('Lien de la campagne enregistré.').waitFor();
    const op = await adminGet('operations/ope_tt');
    assert.deepEqual([op.lienPlateforme, op.compteId, op.campagnesLiees, op.statutLien], ['tiktok', '700', ['9001'], 'confirme']);
    assert.equal(op.prixDzd, 10000);
    // Relu : le détail affiche les noms + le bouton devient « Modifier le lien »
    await page.locator('#onglet-sponsors').click();
    await page.locator('#fsp-ope_tt .carte-res-lien').click();
    await dlg(page).getByText('TikTok Boutiques · Nour TikTok (confirmée)').waitFor();
    await dlg(page).getByRole('button', { name: 'Modifier le lien de la campagne' }).waitFor();
    await dlg(page).getByRole('button', { name: 'Fermer' }).click();
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('alias du client : Modifier › noms de campagnes, enregistrés et relus', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase,
      { email: 'douaa@test.dz', hash: '#/clients/cli_autre', titre: 'Fiche client', viewport: { width: 390, height: 844 } });
    await page.getByRole('button', { name: /Modifier/ }).first().click();
    await dlg(page).locator('textarea[name="alias"]').fill('Promo Été\nPromo Été\nSoldes');
    await dlg(page).getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await page.locator('dialog.modale').waitFor({ state: 'detached' });
    assert.deepEqual((await adminGet('clients/cli_autre')).aliasCampagnes, ['Promo Été', 'Soldes']);
    await page.getByText('Promo Été · Soldes').waitFor();
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('campagnesPub vide : message clair, Passer fonctionne, l\'enregistrement du sponsoring n\'est pas gêné ; arabe', async () => {
    for (const d of await adminList('campagnesPub')) await fetch(`${docs()}/campagnesPub/${d.id}`, { method: 'DELETE', headers: { authorization: 'Bearer owner' } });
    assert.equal((await adminList('campagnesPub')).length, 0);
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase,
      { email: 'douaa@test.dz', hash: '#/nouveau-sponsoring?client=cli_nour', titre: 'Nouveau sponsoring', viewport: { width: 360, height: 800 } });
    await page.locator('#btn-lien-campagne').click();
    const d = dlg(page);
    await d.locator('#campagnes-vide').getByText('Aucune campagne reçue pour le moment').waitFor();
    await controlesMiseEnPage(page);
    assert.ok((await d.getByRole('button', { name: 'Passer', exact: true }).boundingBox()).height >= 47.5);
    await d.getByRole('button', { name: 'Passer', exact: true }).click();
    await page.locator('dialog.modale').waitFor({ state: 'detached' });
    // Arabe : mêmes écrans, sans clé visible
    await page.evaluate(async () => { const m = await import('/src/i18n/index.js'); m.definirLangue('ar'); });
    await page.locator('#btn-lien-campagne').waitFor();
    await page.locator('#btn-lien-campagne').click();
    await dlg(page).locator('#campagnes-vide').getByText('لم تصل أي حملة حتى الآن').waitFor();
    assert.ok(!(await dlg(page).innerText()).match(/campagnes\.[a-z_]+/));
    await dlg(page).getByRole('button', { name: 'تخطي', exact: true }).click();
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });
});
