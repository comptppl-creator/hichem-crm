// =============================================================================
// tests/e2e/ui-rappel-vendredi.test.mjs — Lot 36 « Rappel du vendredi 20h » (navigateur 390 px + émulateurs).
// Horloge SIMULÉE (context.clock.setFixedTime) : aucune dépendance au vrai jour. Fuseau Africa/Algiers.
//   admin : fenêtre bloquante (19:59 non, 20:00 oui), lien https des Réglages, Échap sans effet, « Reporter à demain »
//   → revient samedi 00:00, « Fait, envoyé » → plus rien, dimanche sans « Reporter » ; équipe : fermable, 1 fois par jour,
//   sans lien, sans écriture ; arabe ; Réglages › Discussion avec l'assistante (https seulement) ; aucun appel externe.
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/ui-rappel-vendredi.test.mjs"
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  SAUTER, playwright, adminSet, adminGet, viderEmulateurs, semerBase, serveurStatique, nouvellePage, seConnecter,
  controlesMiseEnPage,
} from './lot-ui-c-outils.mjs';
import { fusionnerReglages } from '../../src/core/constants.js';
import { msDe, ajouterJours } from '../../src/core/dates.js';

const LIEN = 'https://wa.me/213555000111';
// Vendredi de référence (calendrier fixe, indépendant du jour réel) : 2026-12-18 est un vendredi.
const V = '2026-12-18';
const SA = '2026-12-19';
const DI = '2026-12-20';

let S;
let urlBase;

const doc = (over = {}) => ({ ...fusionnerReglages({ caisses: { depuis: S.depuis, liquideDzd: 100000, baridimobDzd: 200000, usdtCents: 20000 }, ...over }), updatedAt: S.now, updatedBy: S.uids.admin });

describe('Rappel du vendredi (navigateur + émulateurs)', { skip: SAUTER, timeout: 600_000 }, () => {
  let navigateur, serveur;
  before(async () => {
    await viderEmulateurs();
    S = await semerBase();
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  /** Ouvre l'app connectée, l'horloge figée à (jour, heure Alger). */
  async function ouvrir(email, jour, heure, { viewport = { width: 390, height: 844 } } = {}) {
    const o = await nouvellePage(navigateur, urlBase, viewport, { avecRappelVendredi: true });
    const externes = [];
    o.contexte.on('request', (r) => {
      const u = new URL(r.url());
      if (!['127.0.0.1', 'localhost'].includes(u.hostname) && !['www.gstatic.com', 'fonts.googleapis.com', 'fonts.gstatic.com'].includes(u.hostname)) externes.push(r.url());
    });
    await o.contexte.clock.setFixedTime(msDe(jour, heure));
    await o.aller('#/aujourdhui');
    await seConnecter(o.page, email);
    await o.page.locator('#app .coquille').waitFor();
    // laisse le temps à la fenêtre éventuelle de s'afficher (import dynamique + showModal)
    await o.page.waitForFunction(() => !!document.querySelector('#rappel-vendredi') || !!document.querySelector('.ecran h1'));
    await o.page.waitForTimeout(400);
    return { ...o, externes };
  }
  const fenetre = (page) => page.locator('dialog#rappel-vendredi');
  const regler = (over = {}) => adminSet('settings/general', doc(over));

  it('vendredi 19:59 : aucune fenêtre ; 20:00 : fenêtre bloquante (admin)', async () => {
    await regler({ lienAssistant: LIEN });
    let o = await ouvrir('admin@test.dz', V, '19:59');
    assert.equal(await fenetre(o.page).count(), 0);
    await o.contexte.close();
    o = await ouvrir('admin@test.dz', V, '20:00');
    await fenetre(o.page).waitFor();
    assert.equal(await o.page.locator('#rappel-vendredi-texte').textContent(), 'Rappel du vendredi : envoie les achats USDT de la semaine à l’assistante.');
    for (const id of ['#rappel-fait', '#rappel-reporter', '#rappel-discussion']) {
      const b = await o.page.locator(id).boundingBox();
      assert.ok(b.height >= 48, `${id} ≥ 48 px (${b.height})`);
      assert.ok(b.x >= 0 && b.x + b.width <= 390, `${id} tient dans 390 px`);
    }
    // lien : exactement celui des Réglages, nouvel onglet isolé ; rien n'est ouvert sans clic
    const a = o.page.locator('#rappel-discussion');
    assert.equal(await a.getAttribute('href'), LIEN);
    assert.equal(await a.getAttribute('target'), '_blank');
    assert.match(await a.getAttribute('rel'), /noopener/);
    assert.equal(await a.textContent(), 'Ouvrir la discussion avec l’assistante');
    // bloquante : Échap ne ferme pas
    await o.page.keyboard.press('Escape');
    assert.equal(await fenetre(o.page).count(), 1);
    assert.equal(await fenetre(o.page).evaluate((d) => d.open), true);
    assert.equal(await o.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true);
    assert.deepEqual(o.externes, []);
    assert.deepEqual(o.erreurs, []);
    await o.contexte.close();
  });

  it('sans lien saisi : le bouton « Ouvrir la discussion » est absent ; lien non https ignoré', async () => {
    await regler({ lienAssistant: '' });
    let o = await ouvrir('admin@test.dz', V, '21:00');
    await fenetre(o.page).waitFor();
    assert.equal(await o.page.locator('#rappel-discussion').count(), 0);
    assert.equal(await o.page.locator('#rappel-fait').count(), 1);
    await o.contexte.close();
    // document écrit à la main avec un lien javascript: (contournement des écrans) : jamais affiché
    await adminSet('settings/general', { ...doc(), lienAssistant: 'javascript:alert(1)' });
    o = await ouvrir('admin@test.dz', V, '21:00');
    await fenetre(o.page).waitFor();
    assert.equal(await o.page.locator('#rappel-discussion').count(), 0);
    await o.contexte.close();
  });

  it('« Reporter à demain » : disparaît ce soir, revient samedi 00:00 ; « Fait, envoyé » : plus rien ; dimanche sans report', async () => {
    await regler({ lienAssistant: LIEN });
    let o = await ouvrir('admin@test.dz', V, '21:30');
    await fenetre(o.page).waitFor();
    await o.page.locator('#rappel-reporter').click();
    await fenetre(o.page).waitFor({ state: 'detached' });
    let r = (await adminGet('settings/general')).rappelVendredi;
    assert.equal(r.reporteJusqua, msDe(SA, '00:00'));
    assert.equal(r.semaine, '', 'pas acquitté');
    await o.contexte.close();

    // même soir, nouvelle ouverture : reporté
    o = await ouvrir('admin@test.dz', V, '23:59');
    assert.equal(await fenetre(o.page).count(), 0);
    await o.contexte.close();
    // samedi 00:00 pile : de retour
    o = await ouvrir('admin@test.dz', SA, '00:00');
    await fenetre(o.page).waitFor();
    // Fait, envoyé : enregistre la semaine (le vendredi), efface le report
    await o.page.locator('#rappel-fait').click();
    await fenetre(o.page).waitFor({ state: 'detached' });
    r = (await adminGet('settings/general')).rappelVendredi;
    assert.equal(r.semaine, V);
    assert.equal(r.faitLe, msDe(SA, '00:00'));
    assert.equal(r.reporteJusqua, 0);
    await o.contexte.close();
    // samedi après-midi et dimanche : acquitté
    for (const [j, h] of [[SA, '15:00'], [DI, '10:00']]) {
      o = await ouvrir('admin@test.dz', j, h);
      assert.equal(await fenetre(o.page).count(), 0, `${j} ${h}`);
      await o.contexte.close();
    }
    // semaine suivante : le vendredi 2026-12-25 à 20:00 le rappel revient
    o = await ouvrir('admin@test.dz', ajouterJours(V, 7), '20:00');
    await fenetre(o.page).waitFor();
    await o.contexte.close();

    // dimanche non acquitté : dernier jour, pas de « Reporter »
    await regler({ lienAssistant: LIEN });
    o = await ouvrir('admin@test.dz', DI, '18:00');
    await fenetre(o.page).waitFor();
    assert.equal(await o.page.locator('#rappel-reporter').count(), 0);
    assert.match(await fenetre(o.page).textContent(), /Dernier jour/);
    await controlesMiseEnPage(o.page).catch((e) => { throw e; });
    await o.contexte.close();
    // lundi 00:00 : terminé
    o = await ouvrir('admin@test.dz', ajouterJours(V, 3), '00:00');
    assert.equal(await fenetre(o.page).count(), 0);
    await o.contexte.close();
  });

  it('équipe : fenêtre fermable, une fois par jour, sans lien ni bouton d\'acquittement, aucune écriture', async () => {
    await regler({ lienAssistant: LIEN });
    const avant = JSON.stringify(await adminGet('settings/general'));
    let o = await ouvrir('douaa@test.dz', V, '20:30');
    await fenetre(o.page).waitFor();
    assert.equal(await o.page.locator('#rappel-vendredi-texte').textContent(), 'Rappel du vendredi : les achats USDT de la semaine doivent être transmis à l’assistante.');
    for (const id of ['#rappel-fait', '#rappel-reporter', '#rappel-discussion']) assert.equal(await o.page.locator(id).count(), 0, id);
    assert.ok((await o.page.locator('#rappel-fermer').boundingBox()).height >= 48);
    await o.page.locator('#rappel-fermer').click();
    await fenetre(o.page).waitFor({ state: 'detached' });
    // même navigateur, même jour, rechargement de la route : plus de fenêtre (mémoire locale)
    await o.page.evaluate(() => { location.hash = '#/clients'; });
    assert.equal(await fenetre(o.page).count(), 0);
    // Échap ferme aussi (et mémorise)
    assert.equal(await o.page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('crm.rappelVendredi.vu')).length), 1);
    assert.equal(JSON.stringify(await adminGet('settings/general')), avant, 'aucune écriture par l\'équipe');
    assert.deepEqual(o.externes, []);
    await o.contexte.close();
    // samedi : la fenêtre revient pour un nouveau jour
    o = await ouvrir('douaa@test.dz', SA, '09:00');
    await fenetre(o.page).waitFor();
    await o.page.keyboard.press('Escape');
    await fenetre(o.page).waitFor({ state: 'detached' });
    await o.contexte.close();
    // admin a acquitté la semaine : l'équipe ne voit plus rien
    await adminSet('settings/general', doc({ lienAssistant: LIEN, rappelVendredi: { semaine: V, faitLe: msDe(V, '20:10'), reporteJusqua: 0 } }));
    o = await ouvrir('douaa@test.dz', SA, '09:00');
    assert.equal(await fenetre(o.page).count(), 0);
    await o.contexte.close();
    // lundi–jeudi : rien
    await regler();
    o = await ouvrir('douaa@test.dz', ajouterJours(V, -2), '22:00');
    assert.equal(await fenetre(o.page).count(), 0);
    await o.contexte.close();
  });

  it('arabe : texte arabe, sens droite-à-gauche, boutons ≥ 48 px', async () => {
    await regler({ lienAssistant: LIEN });
    await adminSet(`users/${S.uids.admin}`, { nom: 'Hichem', email: 'admin@test.dz', role: 'admin', membre: 'dirigeant', actif: true, langue: 'ar', ...S.meta });
    const o = await ouvrir('admin@test.dz', V, '20:05');
    await fenetre(o.page).waitFor();
    assert.equal(await o.page.locator('#rappel-vendredi-titre').textContent(), 'تذكير الجمعة');
    assert.equal(await o.page.locator('#rappel-fait').textContent(), 'تم، أُرسلت');
    assert.equal(await o.page.locator('#rappel-reporter').textContent(), 'التأجيل إلى الغد');
    assert.equal(await o.page.locator('#rappel-discussion').textContent(), 'فتح المحادثة مع المساعدة');
    assert.equal(await o.page.evaluate(() => document.documentElement.dir), 'rtl');
    for (const id of ['#rappel-fait', '#rappel-reporter', '#rappel-discussion']) assert.ok((await o.page.locator(id).boundingBox()).height >= 48, id);
    assert.equal(await o.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true);
    await o.contexte.close();
    await adminSet(`users/${S.uids.admin}`, { nom: 'Hichem', email: 'admin@test.dz', role: 'admin', membre: 'dirigeant', actif: true, langue: 'fr', ...S.meta });
  });

  it('Réglages › Discussion avec l\'assistante : https seulement, réservé à l\'admin', async () => {
    await regler();
    let o = await ouvrir('admin@test.dz', '2026-12-16', '10:00');
    await o.page.evaluate(() => { location.hash = '#/reglages/assistant'; });
    await o.page.getByRole('heading', { level: 1, name: 'Discussion avec l’assistante' }).waitFor();
    const champ = o.page.getByLabel('Lien de la discussion assistant');
    assert.equal(await champ.inputValue(), '', 'vide par défaut');
    assert.ok((await champ.boundingBox()).height >= 47.5);
    await champ.fill('http://wa.me/1');
    await o.page.getByRole('button', { name: /Enregistrer/ }).click();
    await o.page.waitForTimeout(500);
    assert.equal((await adminGet('settings/general')).lienAssistant, '', 'http refusé');
    await champ.fill('javascript:alert(1)');
    await o.page.getByRole('button', { name: /Enregistrer/ }).click();
    await o.page.waitForTimeout(500);
    assert.equal((await adminGet('settings/general')).lienAssistant, '');
    await champ.fill(LIEN);
    await o.page.getByRole('button', { name: /Enregistrer/ }).click();
    await o.page.waitForFunction(() => document.getElementById('toasts')?.textContent.includes('nregistr'));
    assert.equal((await adminGet('settings/general')).lienAssistant, LIEN);
    await controlesMiseEnPage(o.page);
    await o.contexte.close();

    o = await ouvrir('douaa@test.dz', '2026-12-16', '10:00');
    await o.page.evaluate(() => { location.hash = '#/reglages/assistant'; });
    await o.page.getByText(/Réservé/).first().waitFor();
    assert.equal(await o.page.getByLabel('Lien de la discussion assistant').count(), 0);
    await o.contexte.close();
  });
});
