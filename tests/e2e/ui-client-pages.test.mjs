// =============================================================================
// tests/e2e/ui-client-pages.test.mjs — D38 : fiche client › « Pages et plateformes » + proposition assistante `client_pages`.
//   1) admin (390 px) : ajoute / modifie / retire des pages (confirmation, jamais de suppression du client), doublon refusé,
//      lien http refusé, une seule principale par plateforme, pixel + site + plateformes voulues ; liens https en nouvel onglet ; arabe ;
//   2) équipe (Douaa) : mêmes droits sur la fiche ;
//   3) assistante (REST, comme le guide) : 7 propositions `client_pages` ; admin : lot « Valider les n pages » (résumé, lignes
//      bloquées avec la raison), validation d'une ligne, refus avec motif ; page écrite dans le client, refId = clientId, audit.
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/ui-client-pages.test.mjs"
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  SAUTER, playwright, adminSet, adminGet, adminList, viderEmulateurs, semerBase, serveurStatique, ouvrirEcran, controlesMiseEnPage,
  creerCompte, FS, AU, PROJET, MDP,
} from './lot-ui-c-outils.mjs';

let S;
let urlBase;
let uidAssistant;

const racineDocs = `projects/${PROJET}/databases/(default)/documents`;
const docs = () => `http://${FS}/v1/${racineDocs}`;
const valeur = (v) => {
  if (v === null) return { nullValue: null };
  if (typeof v === 'string') return { stringValue: v };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return { integerValue: String(v) };
  if (typeof v === 'object') return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, valeur(x)])) } };
  throw new Error('type non prévu');
};
const champs = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, valeur(v)]));
const rest = (jeton, url, init = {}) => fetch(url, { ...init, headers: { 'content-type': 'application/json', authorization: `Bearer ${jeton}` } });
const jetonDe = async (email) => {
  const r = await fetch(`http://${AU}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: MDP, returnSecureToken: true }) });
  return (await r.json()).idToken;
};
async function proposerRest(jeton, cle, payload, motif = '') {
  const id = `pa_${cle}`;
  const c = await rest(jeton, `${docs()}/compteursAssistant/propositions`);
  const n = c.status === 404 ? 0 : Number((await c.json()).fields.n.integerValue);
  const ecrire = (chemin, data, transforme) => ({
    update: { name: `${racineDocs}/${chemin}`, fields: champs(data) },
    updateTransforms: [{ fieldPath: transforme, setToServerValue: 'REQUEST_TIME' }], currentDocument: { exists: false } });
  return rest(jeton, `${docs()}:commit`, { method: 'POST', body: JSON.stringify({ writes: [
    ecrire(`propositionsAssistant/${id}`, { type: 'client_pages', cle, payload, motif, source: 'assistant', statut: 'a_valider', createdBy: uidAssistant }, 'creeLe'),
    ecrire(`auditAssistant/${id}_creation`, { action: 'creation', propositionId: id, type: 'client_pages', par: uidAssistant, refId: null, motif: null }, 'le'),
    { update: { name: `${racineDocs}/compteursAssistant/propositions`, fields: champs({ n: n + 1, dernier: id }) } },
  ] }) });
}
/** Relit le document jusqu'à ce que la condition soit vraie (un toast précédent peut encore être affiché). */
async function attendu(chemin, ok) {
  let d = null;
  for (let i = 0; i < 60; i += 1) { d = await adminGet(chemin); if (ok(d)) return d; await new Promise((r) => setTimeout(r, 100)); }
  throw new Error(`condition non atteinte pour ${chemin} : ${JSON.stringify(d)?.slice(0, 300)}`);
}
const pg = (plateforme, pageId, nom, extra = {}) => ({ plateforme, pageId, nom, lien: '', principale: false, ...extra });
const prop = (clientId, action, page, note = '') => ({ clientId, action, page, note });

describe('Fiche client : pages, pixel, site, plateformes + propositions client_pages (navigateur + émulateurs)', { skip: SAUTER, timeout: 600_000 }, () => {
  let navigateur, serveur;
  const client = (id, nom, extra = {}) => adminSet(`clients/${id}`, {
    nom, nomRecherche: nom.toLowerCase(), telephone: '', telKey: '', instagram: '', notes: '', studio: false, archive: false,
    soldeOuvertureDzd: 0, soldeDzd: 0, detteDepuis: null, creditMaxDzd: null, promesse: null, derniereRelance: null, source: 'app', ...S.meta, ...extra });

  before(async () => {
    await viderEmulateurs();
    S = await semerBase();
    uidAssistant = await creerCompte('assistant@test.dz');
    await adminSet(`users/${uidAssistant}`, { nom: 'Assistante', email: 'assistant@test.dz', role: 'assistant', membre: null, actif: true, langue: 'fr', ...S.meta });
    await client('cli_p1', 'Boutique Nour');
    await client('cli_p2', 'Café Sara');
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  it('admin (390 px) : section pliable, ajout / doublon / lien http refusés / principale unique / modification / retrait avec confirmation', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/clients/cli_p1', titre: 'Fiche client' });
    const section = page.locator('#fiche-pages');
    await section.waitFor();
    assert.equal(await section.evaluate((n) => n.open), false, 'la section est repliée par défaut');
    await section.locator('summary').click();
    await page.locator('#fiche-pages-vide').waitFor();

    const ouvrir = async () => { await page.locator('#btn-page-ajouter').click(); return page.locator('dialog.modale').last(); };
    const remplir = async (dlg, { plateforme, id, nom, lien = '', principale = 'non' }) => {
      if (plateforme) await dlg.locator('#page-champ-plateforme').selectOption(plateforme);
      await dlg.locator('#page-champ-id').fill(id);
      await dlg.locator('#page-champ-nom').fill(nom);
      await dlg.locator('#page-champ-lien').fill(lien);
      await dlg.locator('#page-champ-principale').selectOption(principale);
    };
    // 1) lien http refusé (fenêtre reste ouverte, message sous le champ), puis https accepté
    let dlg = await ouvrir();
    await remplir(dlg, { plateforme: 'facebook', id: '1234567890', nom: 'Nour Officiel', lien: 'http://facebook.com/nour', principale: 'oui' });
    await dlg.getByRole('button', { name: 'Enregistrer' }).click();
    await dlg.getByText('Le lien doit commencer par https://').waitFor();
    await dlg.locator('#page-champ-lien').fill('https://facebook.com/nour');
    await dlg.getByRole('button', { name: 'Enregistrer' }).click();
    await page.getByText('Page ajoutée.').first().waitFor();
    let c = await attendu('clients/cli_p1', (x) => x.pages?.length === 1);
    assert.deepEqual(c.pages, [{ plateforme: 'facebook', pageId: '1234567890', nom: 'Nour Officiel', lien: 'https://facebook.com/nour', principale: true }]);
    assert.equal(c.nom, 'Boutique Nour', 'le nom du client n\'a aucun rapport avec celui de la page');
    assert.equal(await page.locator('#fiche-pages').evaluate((n) => n.open), true, 'la section reste ouverte après enregistrement');

    // 2) même page (plateforme + identifiant) refusée
    dlg = await ouvrir();
    await remplir(dlg, { plateforme: 'facebook', id: '1234567890', nom: 'Autre nom' });
    await dlg.getByRole('button', { name: 'Enregistrer' }).click();
    await dlg.getByText('déjà dans la liste').waitFor();
    await dlg.getByRole('button', { name: 'Annuler' }).click();
    assert.equal((await adminGet('clients/cli_p1')).pages.length, 1);

    // 3) Instagram, puis une 2e page Facebook marquée principale : la précédente perd « principale »
    dlg = await ouvrir();
    await remplir(dlg, { plateforme: 'instagram', id: 'nour.shop', nom: 'Nour Shop', principale: 'oui' });
    await dlg.getByRole('button', { name: 'Enregistrer' }).click();
    await page.getByText('Page ajoutée.').first().waitFor();
    dlg = await ouvrir();
    await remplir(dlg, { plateforme: 'facebook', id: '777', nom: 'Nour Promo', lien: 'https://facebook.com/promo', principale: 'oui' });
    await dlg.getByRole('button', { name: 'Enregistrer' }).click();
    await page.getByText('Page ajoutée.').first().waitFor();
    c = await attendu('clients/cli_p1', (x) => x.pages?.length === 3);
    assert.deepEqual(c.pages.map((p) => [p.plateforme, p.pageId, p.principale]), [['facebook', '1234567890', false], ['instagram', 'nour.shop', true], ['facebook', '777', true]]);
    await page.locator('#fiche-pages summary', { hasText: 'Pages et plateformes (3)' }).waitFor();

    // 4) modification : l'identifiant et la plateforme ne changent pas, le nom oui
    await page.locator('#page-modifier-facebook_777').click();
    dlg = page.locator('dialog.modale').last();
    assert.equal(await dlg.locator('#page-champ-id').evaluate((n) => n.readOnly), true);
    assert.equal(await dlg.locator('#page-champ-plateforme').isDisabled(), true);
    await dlg.locator('#page-champ-nom').fill('Nour Promo 2027');
    await dlg.getByRole('button', { name: 'Enregistrer' }).click();
    await page.getByText('Page modifiée.').first().waitFor();
    await attendu('clients/cli_p1', (x) => x.pages?.[2]?.nom === 'Nour Promo 2027');

    // 5) liens https : nouvel onglet, noopener noreferrer
    const lien = page.locator('#page-lien-facebook_777');
    assert.equal(await lien.getAttribute('target'), '_blank');
    assert.equal(await lien.getAttribute('rel'), 'noopener noreferrer');
    assert.equal(await lien.getAttribute('href'), 'https://facebook.com/promo');
    assert.equal(await page.locator('#page-lien-instagram_nour_shop').count(), 0, 'pas de lien quand il est vide');
    await controlesMiseEnPage(page);

    // 6) D47 : plus de « Retirer » — on ARCHIVE (la ligne reste, jamais supprimée) ; confirmation ; on peut réactiver
    assert.equal(await page.locator('#page-retirer-instagram_nour_shop').count(), 0, 'plus de bouton Retirer');
    await page.locator('#page-archiver-instagram_nour_shop').click();
    dlg = page.locator('dialog.modale').last();
    await dlg.getByText(/Archiver la page .*Nour Shop.*Instagram/).waitFor();
    await dlg.getByRole('button', { name: 'Annuler' }).click();
    assert.equal((await adminGet('clients/cli_p1')).pages.find((p) => p.pageId === 'nour.shop').archivee, undefined, 'annuler n\'archive rien');
    await page.locator('#page-archiver-instagram_nour_shop').click();
    await page.locator('dialog.modale').last().getByRole('button', { name: 'Archiver' }).click();
    await page.getByText('Page archivée.').first().waitFor();
    c = await attendu('clients/cli_p1', (x) => x.pages?.find((p) => p.pageId === 'nour.shop')?.archivee === true);
    assert.equal(c.pages.length, 3, 'la ligne reste');
    const arch = c.pages.find((p) => p.pageId === 'nour.shop');
    assert.match(arch.archiveeLe, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(arch.principale, false);
    assert.equal(c.nom, 'Boutique Nour');
    assert.ok((await adminList('clients')).some((x) => x.id === 'cli_p1'), 'le client existe toujours');
    await page.locator('#page-reactiver-instagram_nour_shop').waitFor();
    assert.equal((await page.locator('#page-reactiver-instagram_nour_shop').boundingBox()).height >= 48, true);
    await page.locator('#page-reactiver-instagram_nour_shop').click();
    await page.locator('dialog.modale').last().getByRole('button', { name: 'Réactiver' }).click();
    await page.getByText('Page réactivée.').first().waitFor();
    c = await attendu('clients/cli_p1', (x) => x.pages?.find((p) => p.pageId === 'nour.shop')?.archivee === undefined);
    assert.equal('archiveeLe' in c.pages.find((p) => p.pageId === 'nour.shop'), false);
    assert.deepEqual(c.pages.map((p) => p.pageId), ['1234567890', 'nour.shop', '777']);
    // elle est archivée de nouveau pour la suite : 2 pages actives (titre « (2) »), 3 lignes conservées
    await page.locator('#page-archiver-instagram_nour_shop').click();
    await page.locator('dialog.modale').last().getByRole('button', { name: 'Archiver' }).click();
    await attendu('clients/cli_p1', (x) => x.pages?.find((p) => p.pageId === 'nour.shop')?.archivee === true);
    assert.deepEqual(erreurs.filter((e) => !/permission|insufficient/i.test(e)), []);
    await contexte.close();
  });

  it('admin : pixel, site web (https seulement), plateformes voulues ; arabe', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/clients/cli_p1', titre: 'Fiche client' });
    await page.locator('#fiche-pages summary').click();
    await page.locator('#fiche-pages-infos').getByText('Non renseigné').first().waitFor();
    await page.locator('#btn-pages-infos').click();
    const dlg = page.locator('dialog.modale').last();
    await dlg.locator('#page-champ-pixel').fill('987654321012345');
    await dlg.locator('#page-champ-site').fill('http://nour.dz');
    await dlg.getByRole('button', { name: 'Enregistrer' }).click();
    await dlg.getByText('Le lien doit commencer par https://').waitFor();
    await dlg.locator('#page-champ-site').fill('https://nour.dz');
    await dlg.locator('#voulue-instagram').check();
    await dlg.locator('#voulue-tiktok').check();
    await dlg.getByRole('button', { name: 'Enregistrer' }).click();
    await page.getByText('Enregistré.').first().waitFor();
    const c = await attendu('clients/cli_p1', (x) => x.pixel === '987654321012345');
    assert.equal(c.pixel, '987654321012345');
    assert.equal(c.siteWeb, 'https://nour.dz');
    assert.deepEqual(c.plateformesVoulues, ['instagram', 'tiktok']);
    assert.equal(c.pages.length, 3, 'les pages ne bougent pas (dont 1 archivée)');
    const site = page.locator('#page-site-lien');
    assert.equal(await site.getAttribute('target'), '_blank');
    assert.equal(await site.getAttribute('rel'), 'noopener noreferrer');
    await page.locator('#fiche-pages-infos').getByText('Instagram · TikTok').waitFor();
    await controlesMiseEnPage(page);
    // arabe : RTL, libellés traduits, pas de défilement horizontal
    await page.locator('#btn-langue').click();
    await page.waitForFunction(() => document.documentElement.dir === 'rtl');
    await page.locator('#fiche-pages summary', { hasText: 'الصفحات والمنصات (2)' }).waitFor();
    await page.locator('#fiche-pages-infos').getByText('المنصات المطلوبة').waitFor();
    await controlesMiseEnPage(page);
    await page.locator('#btn-pages-infos').click();
    await page.locator('dialog.modale').last().getByText('المنصات المطلوبة').first().waitFor();
    await controlesMiseEnPage(page);
    // retour au français (la langue est mémorisée dans le profil : les tests suivants sont en français)
    await page.locator('dialog.modale').last().getByRole('button').last().click();
    await page.locator('#btn-langue').click();
    await page.waitForFunction(() => document.documentElement.dir === 'ltr');
    await attendu(`users/${S.uids.admin}`, (u) => u.langue === 'fr');
    assert.deepEqual(erreurs.filter((e) => !/permission|insufficient/i.test(e)), []);
    await contexte.close();
  });

  it('équipe (Douaa) : ajoute une page TikTok sur la fiche ; pas de suppression de client', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/clients/cli_p2', titre: 'Fiche client' });
    await page.locator('#fiche-pages summary').click();
    await page.locator('#btn-page-ajouter').click();
    const dlg = page.locator('dialog.modale').last();
    await dlg.locator('#page-champ-plateforme').selectOption('tiktok');
    await dlg.locator('#page-champ-id').fill('@cafe_sara');
    await dlg.locator('#page-champ-nom').fill('Café Sara TikTok');
    await dlg.getByRole('button', { name: 'Enregistrer' }).click();
    await page.getByText('Page ajoutée.').first().waitFor();
    const c = await attendu('clients/cli_p2', (x) => x.pages?.length === 1);
    assert.deepEqual(c.pages, [{ plateforme: 'tiktok', pageId: '@cafe_sara', nom: 'Café Sara TikTok', lien: '', principale: false }]);
    assert.equal(c.updatedBy, S.uids.douaa);
    assert.deepEqual(erreurs.filter((e) => !/permission|insufficient/i.test(e)), []);
    await contexte.close();
  });

  it('assistante (REST) : 7 propositions client_pages ; payload hors contrat refusé ; rien dans les clients avant validation', async () => {
    await client('cli_p3', 'Boutique Lina', { pages: [pg('facebook', '555', 'Lina Officiel', { lien: 'https://facebook.com/lina', principale: true })] });
    await client('cli_p4', 'Garage Karim');
    const jeton = await jetonDe('assistant@test.dz');
    const lignes = [
      ['pg-a', prop('cli_p4', 'ajouter', pg('instagram', 'garage.karim', 'Garage Karim IG', { principale: true }), 'Vu dans le gestionnaire')],
      ['pg-b', prop('cli_p4', 'ajouter', pg('instagram', 'garage.karim', 'Garage Karim IG (bis)'))],           // doublon de pg-a dans le lot
      ['pg-c', prop('cli_p3', 'modifier', pg('facebook', '555', 'Lina Boutique 2027', { lien: 'https://facebook.com/lina', principale: true }))],
      ['pg-d', prop('cli_p3', 'modifier', pg('tiktok', '@inconnue', 'Introuvable'))],                          // rien à mettre à jour
      ['pg-e', prop('cli_p3', 'ajouter', pg('tiktok', '@lina', 'Lina TikTok', { principale: true }))],
      ['pg-f', prop('cli_absent', 'ajouter', pg('facebook', '1', 'Client absent'))],                           // client inexistant
      ['pg-g', prop('cli_p4', 'ajouter', pg('facebook', '4242', 'Garage Karim FB', { lien: 'https://facebook.com/garage' }))],
    ];
    for (const [cle, p] of lignes) {
      const r = await proposerRest(jeton, cle, p, 'Gestionnaire Meta');
      assert.ok(r.ok, `${cle} : ${r.status} ${await r.text()}`);
    }
    for (const [i, mauvais] of [prop('cli_p4', 'ajouter', pg('facebook', '9', 'X', { lien: 'http://x.dz' })), prop('cli_p4', 'supprimer', pg('facebook', '9', 'X')),
      prop('cli_p4', 'ajouter', pg('youtube', '9', 'X')), { ...prop('cli_p4', 'ajouter', pg('facebook', '9', 'X')), extra: 1 }].entries()) {
      assert.equal((await proposerRest(jeton, `mauvais-${i}`, mauvais)).ok, false, `payload ${i} refusé`);
    }
    assert.equal((await adminGet('compteursAssistant/propositions')).n, 7);
    assert.equal((await adminGet('clients/cli_p4')).pages, undefined, 'rien avant validation');
    assert.equal((await adminGet('clients/cli_p3')).pages.length, 1);
  });

  it('admin (390 px) : lot « Valider les n pages » (résumé + lignes bloquées), puis une ligne, puis un refus avec motif', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/alertes/a-valider', titre: 'À valider par moi' });
    await page.locator('#avalider-resume', { hasText: '7 à valider' }).waitFor();
    await page.locator('#avalider-filtre-type').selectOption('client_pages');
    await page.locator('#avalider-lot-pages-btn', { hasText: 'Valider les 7 pages' }).waitFor();
    const carte = page.locator('#avalider-pa_pg-c');
    await carte.getByText(/Client\s*:\s*\S*Boutique Lina/).waitFor();
    await carte.getByText('Mettre à jour la page').waitFor();
    await carte.getByText(/Identifiant\s*:\s*\S*555/).waitFor();
    await controlesMiseEnPage(page);

    // le lot : pg-a, pg-c, pg-e, pg-g valides ; pg-b doublon, pg-d introuvable, pg-f client absent
    await page.locator('#avalider-lot-pages-btn').click();
    const dlg = page.locator('dialog.modale').last();
    await dlg.getByRole('heading', { name: 'Valider les pages en lot' }).waitFor();
    await dlg.locator('#avalider-pages-resume', { hasText: '4 page(s) à enregistrer pour 2 client(s)' }).waitFor();
    const bloquees = dlg.locator('#avalider-pages-bloquees');
    await bloquees.getByText('3 ligne(s) ne peuvent pas être validées').waitFor();
    await bloquees.getByText(/Garage Karim.*déjà dans la liste du client/).waitFor();
    await bloquees.getByText(/Boutique Lina.*aucune page avec cet identifiant/).waitFor();
    await bloquees.getByText(/le client n.existe plus/).waitFor();
    await dlg.getByRole('button', { name: 'Valider 4 page(s)' }).click();
    await page.getByText('4 pages validées et enregistrées.').first().waitFor();

    const lina = await attendu('clients/cli_p3', (x) => x.pages?.length === 2);
    assert.deepEqual(lina.pages.map((p) => [p.plateforme, p.pageId, p.nom, p.principale]), [['facebook', '555', 'Lina Boutique 2027', true], ['tiktok', '@lina', 'Lina TikTok', true]]);
    const karim = await attendu('clients/cli_p4', (x) => x.pages?.length === 2);
    assert.deepEqual(karim.pages.map((p) => [p.plateforme, p.pageId, p.principale]), [['instagram', 'garage.karim', true], ['facebook', '4242', false]]);
    for (const [id, clientId] of [['pa_pg-a', 'cli_p4'], ['pa_pg-c', 'cli_p3'], ['pa_pg-e', 'cli_p3'], ['pa_pg-g', 'cli_p4']]) {
      const p = await adminGet(`propositionsAssistant/${id}`);
      assert.equal(p.statut, 'validee');
      assert.equal(p.refId, clientId, 'refId = le client modifié');
      assert.equal(p.refCollection, 'clients');
      assert.equal((await adminGet(`auditAssistant/${id}_validation`)).refId, clientId);
    }
    for (const id of ['pa_pg-b', 'pa_pg-d', 'pa_pg-f']) assert.equal((await adminGet(`propositionsAssistant/${id}`)).statut, 'a_valider', 'une ligne bloquée reste à valider');

    // refus avec motif des lignes bloquées (jamais de suppression)
    for (const k of ['pg-b', 'pg-d', 'pg-f']) {
      await page.locator(`#avalider-ko-pa_${k}`).click();
      const dr = page.locator('dialog.modale').last();
      await dr.getByLabel('Motif du refus').fill('Doublon ou introuvable');
      await dr.getByRole('button', { name: 'Refuser' }).click();
      await page.getByText('Proposition refusée.').first().waitFor();
      await attendu(`propositionsAssistant/pa_${k}`, (x) => x.statut === 'refusee');
    }
    assert.equal((await adminList('propositionsAssistant')).length, 7, 'aucune suppression');
    assert.deepEqual(erreurs.filter((e) => !/permission|insufficient/i.test(e)), []);
    await contexte.close();
  });

  it('admin : validation d\'UNE ligne (fenêtre de confirmation) ; une page déjà ajoutée entre-temps ne passe pas', async () => {
    const jeton = await jetonDe('assistant@test.dz');
    assert.ok((await proposerRest(jeton, 'pg-h', prop('cli_p4', 'ajouter', pg('tiktok', '@garage', 'Garage TikTok')))).ok);
    assert.ok((await proposerRest(jeton, 'pg-i', prop('cli_p4', 'ajouter', pg('facebook', '4242', 'Déjà là')))).ok);
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/alertes/a-valider', titre: 'À valider par moi' });
    await page.locator('#avalider-ok-pa_pg-h').click();
    let dlg = page.locator('dialog.modale').last();
    await dlg.getByRole('heading', { name: 'Valider cette page' }).waitFor();
    await dlg.getByRole('button', { name: 'Valider 1 page(s)' }).click();
    await page.getByText('Validé et enregistré.').first().waitFor();
    await attendu('clients/cli_p4', (x) => x.pages?.length === 3);
    assert.deepEqual((await adminGet('clients/cli_p4')).pages.map((p) => p.pageId), ['garage.karim', '4242', '@garage']);
    await page.locator('#avalider-ok-pa_pg-i').click();
    dlg = page.locator('dialog.modale').last();
    await dlg.locator('#avalider-pages-bloquees').getByText(/déjà dans la liste du client/).waitFor();
    assert.equal(await dlg.getByRole('button', { name: /Valider \d+ page/ }).count(), 0, 'rien à valider : seulement « Compris »');
    await dlg.getByRole('button', { name: 'Compris' }).click();
    assert.equal((await adminGet('propositionsAssistant/pa_pg-i')).statut, 'a_valider');
    assert.equal((await adminGet('clients/cli_p4')).pages.length, 3);
    assert.deepEqual(erreurs.filter((e) => !/permission|insufficient/i.test(e)), []);
    await contexte.close();
  });
});
