// =============================================================================
// tests/e2e/ui-discussion.test.mjs — « Demander à l'assistante » (navigateur + émulateurs, règles réelles) :
//   employé : question, extrait enregistré sans champ interdit, ne voit pas les autres, PC éteint, réponse en texte brut,
//   champ Client, limite de 20 ; admin : tous les comptes, totaux de dettes ; arabe RTL ; 390 px et 1280 px.
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/ui-discussion.test.mjs"
// Le relais n'est pas lancé : ses réponses sont semées.
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  SAUTER, playwright, adminSet, adminGet, adminList, viderEmulateurs, semerBase, serveurStatique, ouvrirEcran,
  controlesMiseEnPage, choisirClient, capture,
} from './lot-ui-c-outils.mjs';
import { normaliser } from '../../src/core/text.js';

let S;
let urlBase;
const CHAMPS = ['auteurNom', 'contexte', 'creeLe', 'etat', 'jour', 'langue', 'question', 'uid'];
const INTERDITS = /tauxAchat|budgetUsdCents|montantUsdCents|soldeOuvertureDzd|telKey|instagram|"note|creditMax|marge|salaire|paie[^m]|"ecart|createdBy|0666999999|SECRET/i;
const PIEGE = '<img src=x onerror="window.__xss=1"><b>gras</b>\nDeuxième ligne';

async function semer() {
  S = await semerBase();
  const { uids, now, today, meta } = S;
  const client = (id, nom, extra = {}) => adminSet(`clients/${id}`, {
    nom, nomRecherche: normaliser(nom), telephone: '', telKey: '', instagram: '', notes: '', studio: false, archive: false,
    soldeOuvertureDzd: 0, soldeDzd: 0, detteDepuis: null, creditMaxDzd: null, promesse: null, derniereRelance: null, source: 'app', ...meta, ...extra,
  });
  await client('cli_perle', 'La Perle', { soldeDzd: 25000, detteDepuis: today, telephone: '0555123456', telKey: '555123456', notes: 'SECRET interne',
    pages: [{ plateforme: 'facebook', pageId: '123', nom: 'Perle Officiel', principale: true }], siteWeb: 'https://perle.example' });
  await client('cli_zed', 'Zed Shop', { soldeDzd: 7000, detteDepuis: today });
  await client('cli_ward', 'مطعم الورود', { soldeDzd: 3000, detteDepuis: today });
  await client('cli_olive', 'L’Olivier', { soldeDzd: 100, detteDepuis: today });
  await client('cli_olive_b', 'Olive B', { archive: true, fusionneDans: 'cli_olive', fusionneLe: now, soldeDzd: 20, detteDepuis: today });
  await client('cli_olive_a', 'Olive A', { archive: true, fusionneDans: 'cli_olive_b', fusionneLe: now, soldeDzd: 3, detteDepuis: today });
  await client('cli_gros', 'Gros Débiteur', { soldeDzd: 990000, detteDepuis: today, telephone: '0666999999' });
  const op = (id, clientId, extra) => adminSet(`operations/${id}`, {
    clientId, clientNom: 'La Perle', offreId: null, libelle: 'Pack Été', plateforme: 'meta', comptePubId: null, prixDzd: 12000,
    budgetUsdCents: 2000, tauxAchat: 255, dureeJours: 7, date: today, commandeLe: now, statut: 'lance', executePar: 'douaa',
    enregistrePar: uids.admin, dateExecution: now, jourExecution: today, verifiePar: null, erreur: null, nbErreurs: 0, stockUsd: true,
    note: 'SECRET op', source: 'app', ...meta, ...extra,
  });
  await op('ope_1', 'cli_perle', {});
  await op('ope_2', 'cli_zed', { clientNom: 'Zed Shop', statut: 'verifie' });
  await op('ope_3', 'cli_zed', { clientNom: 'Zed Shop', statut: 'termine' });
  const enc = (id, clientId, clientNom, montantDzd, uid) => adminSet(`encaissements/${id}`, {
    clientId, clientNom, date: today, caisse: 'liquide', montantDzd, montantUsdCents: null, operationId: null, note: 'SECRET enc', source: 'app',
    ...meta, createdBy: uid,
  });
  await enc('enc_douaa', 'cli_perle', 'La Perle', 4321, uids.douaa);
  await enc('enc_admin', 'cli_zed', 'Zed Shop', 8765, uids.admin);
  // Échange d'un autre compte (déjà répondu) et question ancienne de Douaa jamais prise en charge (PC éteint)
  await adminSet(`discussions/${uids.admin}_${today}_1`, {
    uid: uids.admin, auteurNom: 'Hichem', jour: today, question: 'Question du dirigeant', contexte: '{}', langue: 'fr',
    etat: 'repondu', creeLe: now - 600_000, reponse: 'Réponse confidentielle', reponduLe: now,
  });
  await adminSet(`discussions/${uids.douaa}_${today}_1`, {
    uid: uids.douaa, auteurNom: 'Douaa', jour: today, question: 'Question ancienne', contexte: '{}', langue: 'fr',
    etat: 'en_attente', creeLe: now - 600_000,
  });
}

const echange = (page, id) => page.locator(`.discu-echange[data-id="${id}"]`);
const idQ = (uid, n, jour = S.today) => `${uid}_${jour}_${n}`;

async function poser(page, uid, n, question) {
  await page.locator('#discu-question').fill(question);
  await page.locator('#btn-envoyer-question').click();
  await echange(page, idQ(uid, n)).waitFor();
  await page.waitForFunction(() => document.querySelector('#discu-question').value === '');
  const d = await adminGet(`discussions/${idQ(uid, n)}`);
  assert.ok(d, 'question non enregistrée');
  return { ...d, ctx: JSON.parse(d.contexte) };
}

/** Comme le relais : réécrit le document complet avec l'état demandé. */
async function repondre(id, extra) {
  const { id: _i, ctx: _c, ...d } = await adminGet(`discussions/${id}`);
  await adminSet(`discussions/${id}`, { ...d, ...extra });
}

describe('Demander à l\'assistante (navigateur + émulateurs)', { skip: SAUTER, timeout: 600_000 }, () => {
  let navigateur, serveur;
  before(async () => {
    await viderEmulateurs();
    await semer();
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  it('employé : PC éteint, question, extrait filtré, réponse en texte brut, champ Client, arabe, limite', async () => {
    const uid = S.uids.douaa;
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/', titre: 'Aujourd’hui' });
    await page.locator('#btn-assistante').click();
    await page.getByRole('heading', { level: 1, name: 'Demander à l’assistante' }).waitFor();
    assert.equal(await page.locator('.menu-lien[aria-current="page"]').getAttribute('data-menu'), 'aujourdhui');
    assert.equal(await page.locator('.menu-lien').count(), 6);

    // Les siens seulement, pas de « Tous les comptes » ; la question ancienne dit clairement que le PC semble éteint
    await echange(page, idQ(uid, 1)).waitFor();
    assert.equal(await page.locator('.discu-echange').count(), 1);
    assert.equal(await page.locator('#discu-filtre-tous').count(), 0);
    assert.ok(!(await page.locator('#discu-liste').textContent()).includes('confidentielle'));
    assert.equal(await echange(page, idQ(uid, 1)).getAttribute('data-etat'), 'pc_eteint');
    assert.match(await echange(page, idQ(uid, 1)).textContent(), /semble éteint/);
    assert.match(await page.locator('#discu-restantes').textContent(), /19/);

    // Question vide refusée sans rien écrire
    await page.locator('#btn-envoyer-question').click();
    await page.getByText('Écrivez d’abord votre question.').waitFor();

    // Un sponsor prolongé et en pause compte une seule fois, avec ses totaux
    const pack = (await adminList('operations')).find((o) => o.libelle === 'Pack Été');
    const { id: idPack, ...champsPack } = pack;
    await adminSet(`operations/${idPack}`, { ...champsPack, suite: { jours: 3, dzd: 4500, pause: true } });
    await adminSet(`operations/pro_${idPack}_x1`, { ...champsPack, dureeJours: 3, prixDzd: 4500 });

    // Question qui nomme le client
    await page.locator('#discu-question').fill('abc');
    assert.match(await page.locator('#discu-compteur').textContent(), /3.*500/);
    const d = await poser(page, uid, 2, 'Combien doit La Perle ? <b>x</b>');
    const { id: _id, ctx: c, ...champs } = d;
    assert.deepEqual(Object.keys(champs).sort(), CHAMPS);
    assert.equal(d.etat, 'en_attente');
    assert.equal(d.langue, 'fr');
    assert.equal(d.auteurNom, 'Douaa');
    assert.equal(d.jour, S.today);
    assert.deepEqual(c.clients.map((x) => x.nom), ['La Perle']);
    assert.equal(c.clients[0].soldeDzd, 25000);
    assert.equal(c.clients[0].pages[0].nom, 'Perle Officiel');
    assert.deepEqual(c.clients[0].paiements.map((p) => p.montantDzd), [4321]);
    assert.equal(c.clients[0].sponsors[0].libelle, 'Pack Été');
    assert.equal(c.compteurs.sponsorsActifs, 2);          // lancé + vérifié, pas terminé
    assert.equal(c.compteurs.sponsorsOuvertsActifs, 0);
    const packs = c.clients[0].sponsors.filter((s) => s.libelle === 'Pack Été');
    assert.equal(packs.length, 1, 'la prolongation n’est pas un sponsor de plus');
    assert.equal(packs[0].statut, 'en pause');
    assert.equal(packs[0].dureeJours, (champsPack.dureeJours ?? 0) + 3);
    assert.equal(packs[0].prixDzd, (champsPack.prixDzd ?? 0) + 4500);
    assert.deepEqual(c.mesPaiements.map((p) => p.montantDzd), [4321]);
    assert.equal(c.societe, undefined);
    assert.equal(c.clients[0].telephone, '0555123456');   // le seul téléphone : celui du client nommé
    assert.ok(!INTERDITS.test(d.contexte), `champ interdit dans l'extrait : ${d.contexte}`);
    assert.ok(!d.contexte.includes('990000') && !d.contexte.includes('Gros'), 'autre client envoyé');
    assert.equal(await echange(page, idQ(uid, 2)).getAttribute('data-etat'), 'envoyee');
    assert.equal(await echange(page, idQ(uid, 2)).locator('.discu-question b').count(), 0);
    await controlesMiseEnPage(page);

    // Prise en charge puis réponse : mise à jour automatique, HTML affiché comme texte
    await repondre(idQ(uid, 2), { etat: 'en_cours', priseLe: Date.now() });
    await page.locator(`.discu-echange[data-id="${idQ(uid, 2)}"][data-etat="reflexion"]`).waitFor();
    await repondre(idQ(uid, 2), { etat: 'repondu', reponse: PIEGE, reponduLe: Date.now() });
    const rep = echange(page, idQ(uid, 2)).locator('.discu-reponse');
    await rep.waitFor();
    assert.equal(await rep.textContent(), PIEGE);
    assert.equal(await page.locator('#discu-liste img, #discu-liste b').count(), 0);
    assert.equal(await page.evaluate(() => window.__xss), undefined);
    await controlesMiseEnPage(page);
    await capture(page, 'discussion-390');

    // Champ « Client » : la question ne nomme personne
    await choisirClient(page.locator('#discu-form'), 'clientId', 'Zed', 'Zed Shop');
    const d3 = await poser(page, uid, 3, 'Quel est son dernier paiement ?');
    assert.deepEqual(d3.ctx.clients.map((x) => x.nom), ['Zed Shop']);
    assert.ok(!INTERDITS.test(d3.contexte), d3.contexte);

    // Arabe (RTL) : nom arabe repéré dans la question, langue enregistrée, aucune clé visible
    await page.locator('#btn-langue').click();
    await page.waitForFunction(() => document.documentElement.dir === 'rtl');
    await page.getByRole('heading', { level: 1, name: 'اسأل المساعدة' }).waitFor();
    const d4 = await poser(page, uid, 4, 'كم دين مطعم الورود ؟');
    assert.equal(d4.langue, 'ar');
    assert.deepEqual(d4.ctx.clients.map((x) => x.nom), ['مطعم الورود']);
    assert.match(await echange(page, idQ(uid, 1)).textContent(), /مطفأ/);
    await controlesMiseEnPage(page);
    await capture(page, 'discussion-390-ar');
    await page.setViewportSize({ width: 1280, height: 800 });
    await controlesMiseEnPage(page);
    await page.locator('#btn-langue').click();
    await page.waitForFunction(() => document.documentElement.dir !== 'rtl');
    await page.getByRole('heading', { level: 1, name: 'Demander à l’assistante' }).waitFor();
    await echange(page, idQ(uid, 4)).waitFor();
    await controlesMiseEnPage(page);
    await capture(page, 'discussion-1280');

    // Nom à apostrophe (tapé droit, enregistré courbe) et fusion en chaîne A → B → fiche gardée
    const d5 = await poser(page, uid, 5, "Combien doit l'Olivier ?");
    assert.deepEqual(d5.ctx.clients.map((x) => [x.nom, x.soldeDzd]), [['L’Olivier', 123]]);
    assert.equal(d5.ctx.mesPaiementsPartiels, undefined);

    // Question d'hier : encore visible, datée, et sa réponse arrive ; elle ne compte pas dans la limite d'aujourd'hui
    const hier = new Date(Date.parse(`${S.today}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
    const restantesAvant = await page.locator('#discu-restantes').textContent();
    await adminSet(`discussions/${idQ(uid, 20, hier)}`, { uid, auteurNom: 'Douaa', jour: hier, question: 'Posée hier soir', contexte: '{}', langue: 'fr',
      etat: 'en_attente', creeLe: Date.now() - 86_400_000 });
    await echange(page, idQ(uid, 20, hier)).waitFor();
    assert.match(await echange(page, idQ(uid, 20, hier)).textContent(), /\d\d\/\d\d\/\d{4}/);
    assert.equal(await page.locator('#discu-restantes').textContent(), restantesAvant);
    await repondre(idQ(uid, 20, hier), { etat: 'repondu', reponse: 'Réponse du lendemain', reponduLe: Date.now() });
    await echange(page, idQ(uid, 20, hier)).locator('.discu-reponse').waitFor();

    // Limite : la 20e question posée, le bouton est désactivé et c'est expliqué
    await adminSet(`discussions/${idQ(uid, 20)}`, { uid, auteurNom: 'Douaa', jour: S.today, question: 'Vingtième', contexte: '{}', langue: 'fr',
      etat: 'erreur', erreur: 'delai', creeLe: Date.now(), reponduLe: Date.now() });
    await echange(page, idQ(uid, 20)).waitFor();
    assert.match(await echange(page, idQ(uid, 20)).textContent(), /n’a pas pu répondre/);
    await page.waitForFunction(() => document.querySelector('#btn-envoyer-question').disabled);
    assert.match(await page.locator('#discu-restantes').textContent(), /Limite de 20 questions atteinte/);

    // Quitter l'écran puis revenir : aucune erreur
    await page.locator('.menu-lien[data-menu="clients"]').click();
    await page.getByRole('heading', { level: 1, name: 'Clients' }).waitFor();
    await repondre(idQ(uid, 3), { etat: 'repondu', reponse: 'ok', reponduLe: Date.now() });
    await page.goBack();
    await echange(page, idQ(uid, 3)).locator('.discu-reponse').waitFor();
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('admin : « Tous les comptes » avec l\'auteur, totaux de dettes dans l\'extrait, 1280 px', async () => {
    const uid = S.uids.admin;
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase,
      { email: 'admin@test.dz', hash: '#/assistante', titre: 'Demander à l’assistante', viewport: { width: 1280, height: 800 } });
    await echange(page, idQ(uid, 1)).waitFor();
    assert.equal(await page.locator('.discu-echange').count(), 1);
    await page.locator('#discu-filtre-tous').click();
    await echange(page, idQ(S.uids.douaa, 2)).waitFor();
    assert.match(await echange(page, idQ(S.uids.douaa, 2)).textContent(), /Douaa/);
    assert.ok(await page.locator('.discu-echange').count() >= 5);
    await controlesMiseEnPage(page);
    const d = await poser(page, uid, 2, 'Qui nous doit le plus ?');
    assert.equal(d.ctx.societe.nbClientsEnDette, 7);
    assert.equal(d.ctx.societe.totalDettesDzd, 25000 + 7000 + 3000 + 990000 + 123);
    assert.equal(d.ctx.societe.plusGrosDebiteurs[0].nom, 'Gros Débiteur');
    assert.equal(d.ctx.societe.derniersPaiements.length, 2);
    assert.deepEqual(d.ctx.mesPaiements.map((p) => p.montantDzd), [8765]);
    assert.ok(!INTERDITS.test(d.contexte), d.contexte);
    await page.setViewportSize({ width: 390, height: 844 });
    await controlesMiseEnPage(page);
    assert.equal((await adminList('discussions')).length, 9);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });
});
