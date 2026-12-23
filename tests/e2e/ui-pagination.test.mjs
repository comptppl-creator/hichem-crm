// =============================================================================
// tests/e2e/ui-pagination.test.mjs — Pagination NUMÉROTÉE partout (D42, ui/pagination.js) : « < 1 2 3 … 19 > ».
// Liste de test : « Suivi des paiements » (94 clients qui doivent de l'argent) ; page gardée après une action : « Alertes ».
//   - 5 lignes par page sur téléphone (390 px), 8 sur grand écran ; rotation / redimensionnement : le premier élément reste visible ;
//   - barre : <nav>, page courante (aria-current), précédent/suivant désactivés aux extrémités, « … », compteur « 6–10 sur 94 » ;
//   - clavier (Entrée / Espace), annonce « Page 2 sur 19 » (role=status), cibles ≥ 44 px, pas de défilement horizontal ;
//   - un nouveau filtre revient à la page 1 ; une action sur une ligne GARDE la page (et corrige une page disparue) ;
//   - arabe (RTL) : précédent à droite, numéros dans le bon ordre.
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/ui-pagination.test.mjs"
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  SAUTER, playwright, adminSet, adminList, viderEmulateurs, semerBase, serveurStatique, ouvrirEcran, controlesMiseEnPage, pageCourante, allerPage,
} from './lot-ui-c-outils.mjs';

let S;
let urlBase;
const N = 94;
const NOTES = 11;
const texteDe = async (page, sel) => (await page.locator(sel).textContent()).trim();
const lignes = (page, id) => page.locator(`#${id}-liste .liste-item`);

async function semer() {
  S = await semerBase();
  const { now, today, meta } = S;
  for (let i = 1; i <= N; i += 1) {
    const nom = `Client ${String(i).padStart(2, '0')}`;
    await adminSet(`clients/cli_${String(i).padStart(2, '0')}`, {
      nom, nomRecherche: nom.toLowerCase(), telephone: '', telKey: '', instagram: '', notes: '', studio: false, archive: false,
      soldeOuvertureDzd: 0, soldeDzd: i * 1000, detteDepuis: today, creditMaxDzd: null, promesse: null, derniereRelance: null, source: 'app', ...meta,
    });
  }
  for (let i = 1; i <= NOTES; i += 1) {
    await adminSet(`alertes/alr_n${String(i).padStart(2, '0')}`, { titre: `Note ${String(i).padStart(2, '0')}`, texte: 'Suivi', source: 'equipe', niveau: 'info',
      categorie: 'suivi', lien: null, cle: null, statut: 'nouvelle', visibilite: 'equipe', date: today, resoluPar: null, resoluLe: null, auteurNom: 'Hichem',
      createdAt: now - i * 1000, createdBy: S.uids.admin, updatedAt: now - i * 1000, updatedBy: S.uids.admin });
  }
}

describe('Pagination numérotée (navigateur + émulateurs)', { skip: SAUTER, timeout: 600_000 }, () => {
  let navigateur, serveur;
  before(async () => {
    await viderEmulateurs();
    await semer();
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  it('téléphone : 5 par page, barre, compteur, annonce, précédent/suivant, dernière page', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/argent/paiements', titre: 'Suivi des paiements' });
    await page.locator('#dettes-liste .liste-item').first().waitFor();
    assert.equal(await lignes(page, 'dettes').count(), 5);
    assert.equal(await page.locator('#dettes-liste .bouton-plus, #dettes-plus').count(), 0, 'plus aucun « Voir plus »');
    assert.equal(await texteDe(page, '#dettes-compteur'), '1–5 sur 94');
    // barre : <nav> libellée, page 1 courante, précédent désactivé, « … » avant la dernière page (19)
    const nav = page.locator('#dettes-pages');
    assert.equal(await nav.evaluate((n) => n.tagName), 'NAV');
    assert.match(await nav.getAttribute('aria-label'), /^Pages/);
    assert.equal(await page.locator('#dettes-page-1').getAttribute('aria-current'), 'page');
    assert.equal(await page.locator('#dettes-page-2').getAttribute('aria-current'), null);
    assert.equal(await page.locator('#dettes-prec').isDisabled(), true);
    assert.equal(await page.locator('#dettes-suiv').isDisabled(), false);
    assert.equal(await page.locator('#dettes-page-19').count(), 1, 'la dernière page est toujours proposée');
    assert.equal(await page.locator('#dettes-page-10').count(), 0, 'pas toutes les pages');
    assert.ok(await nav.locator('.pagination-ellipse').count() >= 1, 'points de suspension');
    assert.match(await page.locator('#dettes-page-2').getAttribute('aria-label'), /^Page 2$/);
    // cibles tactiles ≥ 44 px (48 pour la hauteur), pas de défilement horizontal
    const boites = await nav.locator('button').evaluateAll((bs) => bs.map((b) => { const r = b.getBoundingClientRect(); return { w: r.width, h: r.height }; }));
    assert.ok(boites.length >= 6);
    for (const b of boites) assert.ok(b.h >= 47.5 && b.w >= 43.5, `cible trop petite ${b.w}×${b.h}`);
    await controlesMiseEnPage(page);
    // la plus grande dette d'abord : Client 94
    assert.match(await lignes(page, 'dettes').first().innerText(), /Client 94/);

    // page 2 : compteur, annonce, focus sur la page courante
    await page.locator('#dettes-page-2').click();
    assert.equal(await pageCourante(page, 'dettes'), 2);
    assert.equal(await texteDe(page, '#dettes-compteur'), '6–10 sur 94');
    assert.equal(await texteDe(page, '#dettes-annonce'), 'Page 2 sur 19');
    assert.equal(await page.locator('#dettes-annonce').getAttribute('role'), 'status');
    assert.equal(await page.locator('#dettes-annonce').getAttribute('aria-live'), 'polite');
    assert.match(await lignes(page, 'dettes').first().innerText(), /Client 89/);
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'dettes-page-2', 'le focus reste sur la page courante');
    assert.equal(await page.locator('#dettes-prec').isDisabled(), false);

    // clavier : Entrée puis Espace sur « suivant »
    await page.locator('#dettes-suiv').focus();
    await page.keyboard.press('Enter');
    assert.equal(await pageCourante(page, 'dettes'), 3);
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'dettes-suiv', 'le focus reste sur « suivant »');
    await page.keyboard.press('Space');
    assert.equal(await pageCourante(page, 'dettes'), 4);
    await page.locator('#dettes-prec').focus();
    await page.keyboard.press('Enter');
    assert.equal(await pageCourante(page, 'dettes'), 3);
    assert.equal(await texteDe(page, '#dettes-compteur'), '11–15 sur 94');
    // milieu : première, voisines, dernière
    for (const n of [1, 2, 3, 4, 19]) assert.equal(await page.locator(`#dettes-page-${n}`).count(), 1, `page ${n} proposée`);

    // dernière page : 4 lignes, « suivant » désactivé
    await allerPage(page, 'dettes', 19);
    assert.equal(await lignes(page, 'dettes').count(), 4);
    assert.equal(await texteDe(page, '#dettes-compteur'), '91–94 sur 94');
    assert.equal(await page.locator('#dettes-suiv').isDisabled(), true);
    assert.equal(await page.locator('#dettes-prec').isDisabled(), false);
    assert.match(await lignes(page, 'dettes').last().innerText(), /Client 01/);
    await controlesMiseEnPage(page);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('changer de filtre revient à la page 1 ; une seule page : pas de barre', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/argent/paiements', titre: 'Suivi des paiements' });
    await page.locator('#dettes-liste .liste-item').first().waitFor();
    await allerPage(page, 'dettes', 3);
    await page.locator('[name="rechercheClient"]').fill('client 5');
    await page.waitForFunction(() => /^1–5 sur \d+$/.test(document.querySelector('#dettes-compteur')?.textContent.trim()) && !document.querySelector('#dettes-compteur').textContent.includes('sur 94'));
    assert.equal(await pageCourante(page, 'dettes'), 1, 'filtre changé : page 1');
    await page.locator('[name="rechercheClient"]').fill('client 94');
    await page.waitForFunction(() => document.querySelector('#dettes-compteur')?.textContent.trim() === '1–1 sur 1');
    assert.equal(await page.locator('#dettes-pages').isHidden(), true, 'une seule page : pas de barre');
    await page.locator('[name="rechercheClient"]').fill('zzz');
    await page.locator('#dettes-compteur').waitFor({ state: 'hidden' });
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('rotation / redimensionnement : 5 ↔ 8 par page, le premier élément reste visible', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/argent/paiements', titre: 'Suivi des paiements' });
    await page.locator('#dettes-liste .liste-item').first().waitFor();
    await allerPage(page, 'dettes', 3); // éléments 11 à 15 : Client 84 … 80
    assert.match(await lignes(page, 'dettes').first().innerText(), /Client 84/);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForFunction(() => document.querySelectorAll('#dettes-liste .liste-item').length === 8);
    assert.equal(await pageCourante(page, 'dettes'), 2, 'élément 11 → page 2 de 8');
    assert.equal(await texteDe(page, '#dettes-compteur'), '9–16 sur 94');
    assert.ok((await page.locator('#dettes-liste').innerText()).includes('Client 84'), 'le premier élément visible reste visible');
    assert.equal(await page.locator('#dettes-page-12').count(), 1, '94 / 8 = 12 pages');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForFunction(() => document.querySelectorAll('#dettes-liste .liste-item').length === 5);
    assert.equal(await pageCourante(page, 'dettes'), 2, 'élément 9 → page 2 de 5');
    assert.equal(await texteDe(page, '#dettes-compteur'), '6–10 sur 94');
    assert.ok((await page.locator('#dettes-liste').innerText()).includes('Client 86'), 'élément 9 (Client 86) toujours visible');
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('grand écran : 8 par page, 12 pages', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/argent/paiements', titre: 'Suivi des paiements', viewport: { width: 1280, height: 900 } });
    await page.locator('#dettes-liste .liste-item').first().waitFor();
    assert.equal(await lignes(page, 'dettes').count(), 8);
    assert.equal(await texteDe(page, '#dettes-compteur'), '1–8 sur 94');
    await allerPage(page, 'dettes', 12);
    assert.equal(await lignes(page, 'dettes').count(), 6);
    assert.equal(await texteDe(page, '#dettes-compteur'), '89–94 sur 94');
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('Arabe (RTL) : précédent à droite, numéros dans l’ordre, annonce arabe', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/argent/paiements', titre: 'Suivi des paiements' });
    await page.locator('#dettes-liste .liste-item').first().waitFor();
    await page.locator('#btn-langue').click();
    await page.waitForFunction(() => document.documentElement.dir === 'rtl');
    await page.locator('#dettes-page-2').waitFor();
    await allerPage(page, 'dettes', 2);
    const x = (id) => page.locator(`#${id}`).evaluate((n) => n.getBoundingClientRect().left);
    assert.ok(await x('dettes-prec') > await x('dettes-suiv'), 'précédent à droite, suivant à gauche');
    assert.ok(await x('dettes-page-1') > await x('dettes-page-2'), 'la page 1 est à droite');
    assert.match(await texteDe(page, '#dettes-annonce'), /الصفحة 2 من 19/);
    assert.match(await page.locator('#dettes-pages').getAttribute('aria-label'), /الصفحات/);
    assert.match(await texteDe(page, '#dettes-compteur'), /6–10 من 94/);
    const fleches = await page.evaluate(() => ['dettes-prec', 'dettes-suiv'].map((i) => getComputedStyle(document.querySelector(`#${i} svg`)).transform));
    assert.notEqual(fleches[0], fleches[1], 'les deux flèches sont opposées');
    await controlesMiseEnPage(page);
    await page.locator('#btn-langue').click();
    await page.waitForFunction(() => document.documentElement.dir !== 'rtl');
    // Le retour au français est enregistré sur le profil en tâche de fond : on l'attend, sinon le test suivant s'ouvrirait en arabe.
    for (let i = 0; i < 50; i += 1) {
      if ((await adminList('users')).find((x) => x.email === 'admin@test.dz')?.langue === 'fr') break;
      await new Promise((r) => setTimeout(r, 200));
    }
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('une action sur une ligne GARDE la page ; si la page disparaît, on revient à la dernière', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/alertes', titre: 'Alertes et suivi' });
    await page.locator('#alertes-liste li').first().waitFor();
    const total = Number((await texteDe(page, '#alertes-compteur')).match(/sur (\d+)/)[1]);
    assert.equal(total, NOTES, 'aucune alerte de plus (11 notes)');
    assert.equal(await page.locator('#alertes-page-3').count(), 1);
    const resoudre = async (ligne) => {
      await ligne.getByRole('button', { name: 'Résoudre' }).click();
      await page.locator('dialog.modale textarea').fill('Vu');
      await page.locator('dialog.modale').getByRole('button', { name: 'Résoudre' }).click();
      await page.getByText('État changé : Résolue.').first().waitFor();
    };
    // page 2 : résoudre une ligne → on reste en page 2 (10 notes restantes → 2 pages pleines)
    await allerPage(page, 'alertes', 2);
    const titre2 = (await page.locator('#alertes-liste li').first().innerText());
    await resoudre(page.locator('#alertes-liste li').first());
    await page.waitForFunction(() => document.querySelector('#alertes-compteur')?.textContent.includes('sur 10'));
    assert.equal(await pageCourante(page, 'alertes'), 2, 'page gardée après la résolution');
    assert.ok(!(await page.locator('#alertes-liste').innerText()).includes(titre2.split('\n')[0]), 'la ligne résolue a disparu de la page');
    // page 2 de 2 (5 lignes) : on résout l'avant-dernière page pour qu'elle disparaisse → 9 notes = pages de 5 et 4 (reste 2 pages) :
    // on en résout 5 de plus sur la dernière page pour la faire disparaître
    assert.equal(await page.locator('#alertes-page-3').count(), 0, '10 notes : 2 pages');
    for (let i = 0; i < 5; i += 1) await resoudre(page.locator('#alertes-liste li').first());
    await page.waitForFunction(() => document.querySelector('#alertes-compteur')?.textContent.includes('sur 5'));
    assert.equal(await texteDe(page, '#alertes-compteur'), '1–5 sur 5', 'la page 2 n’existe plus : retour à la dernière page (1), pas une page vide');
    assert.equal(await page.locator('#alertes-liste li').count(), 5);
    assert.equal(await page.locator('#alertes-pages').isHidden(), true);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });
});
