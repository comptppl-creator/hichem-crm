// =============================================================================
// tests/e2e/ui-mot-de-passe-oublie.test.mjs — Lot 11bis « Mot de passe oublié » (navigateur 390 px + émulateur Auth).
//   Connexion : lien → formulaire → message TOUJOURS neutre (compte existant ou non), anti-clics 30 s, e-mail invalide ;
//   le code d'envoi (PASSWORD_RESET) est ÉMIS par l'émulateur Auth uniquement pour le compte existant (vérifié via
//   /emulator/v1/projects/…/oobCodes) sans que l'écran ne le laisse deviner. Réglages › Utilisateurs : bouton par compte
//   (≥ 48 px) → « Lien envoyé à … », avertissement e-mail réel, aide « console Firebase », arabe, 390 px.
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/ui-mot-de-passe-oublie.test.mjs"
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  SAUTER, playwright, adminSet, viderEmulateurs, semerBase, serveurStatique, nouvellePage, seConnecter, controlesMiseEnPage, AU, PROJET,
} from './lot-ui-c-outils.mjs';

const NEUTRE = 'Si ce compte existe, un e-mail vient d’être envoyé. Pensez à regarder les courriers indésirables.';
let S, urlBase;

async function codes() {
  const r = await fetch(`http://${AU}/emulator/v1/projects/${PROJET}/oobCodes`);
  return (await r.json()).oobCodes ?? [];
}
const codesPour = async (email) => (await codes()).filter((c) => c.email === email && c.requestType === 'PASSWORD_RESET');

describe('Mot de passe oublié (navigateur + émulateur Auth)', { skip: SAUTER, timeout: 300_000 }, () => {
  let navigateur, serveur;
  before(async () => {
    await viderEmulateurs();
    S = await semerBase();
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  it('connexion : message neutre identique (compte existant / inconnu), code émis seulement pour l’existant, anti-clics', async () => {
    const o = await nouvellePage(navigateur, urlBase, { width: 390, height: 844 });
    const externes = [];
    o.contexte.on('request', (r) => { const u = new URL(r.url()); if (!['127.0.0.1', 'localhost', 'www.gstatic.com', 'fonts.googleapis.com', 'fonts.gstatic.com'].includes(u.hostname)) externes.push(r.url()); });
    await o.aller('#/aujourdhui');
    const { page } = o;
    assert.equal(await page.locator('#bloc-oubli').isVisible(), false, 'formulaire replié au départ');
    const lien = page.locator('#btn-mdp-oublie');
    assert.equal(await lien.textContent().then((x) => x.trim()), 'Mot de passe oublié ?');
    assert.ok((await lien.boundingBox()).height >= 48);
    await lien.click();
    await page.locator('#form-oubli').waitFor();
    for (const id of ['#btn-oubli-envoyer', '#form-oubli input']) assert.ok((await page.locator(id).boundingBox()).height >= 48, id);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true, 'pas de défilement horizontal');

    // e-mail invalide : message clair, rien émis
    await page.locator('#form-oubli input').fill('pasune-adresse');
    await page.locator('#btn-oubli-envoyer').click();
    await page.waitForFunction(() => document.querySelector('#oubli-message')?.textContent.includes('adresse e-mail valide'));
    assert.equal((await codes()).length, 0);

    // compte inconnu : message neutre, aucun code
    await page.locator('#form-oubli input').fill('fantome@test.dz');
    await page.locator('#btn-oubli-envoyer').click();
    await page.waitForFunction((m) => document.querySelector('#oubli-message')?.textContent === m, NEUTRE);
    const texteInconnu = await page.locator('#oubli-message').textContent();
    assert.equal((await codesPour('fantome@test.dz')).length, 0);

    // compte existant : MÊME message, code PASSWORD_RESET émis par l'émulateur
    await page.locator('#btn-oubli-envoyer').waitFor();
    await page.waitForTimeout(200);
    await page.locator('#form-oubli input').fill('douaa@test.dz');
    // le bouton est bloqué 30 s après le 1er envoi (même pour une autre adresse : anti-clics du formulaire)
    assert.equal(await page.locator('#btn-oubli-envoyer').isDisabled(), true, 'bouton désactivé 30 s');
    assert.match(await page.locator('#btn-oubli-envoyer').textContent(), /Patientez \d+ s/);
    assert.equal((await codesPour('douaa@test.dz')).length, 0);
    await o.contexte.close();

    // 2e page propre (bouton non bloqué) pour le compte existant
    const o2 = await nouvellePage(navigateur, urlBase, { width: 390, height: 844 });
    await o2.aller('#/aujourdhui');
    await o2.page.locator('#btn-mdp-oublie').click();
    await o2.page.locator('#form-oubli input').fill('douaa@test.dz');
    await o2.page.locator('#btn-oubli-envoyer').click();
    await o2.page.waitForFunction((m) => document.querySelector('#oubli-message')?.textContent === m, NEUTRE);
    assert.equal(await o2.page.locator('#oubli-message').textContent(), texteInconnu, 'message identique pour compte existant et inconnu');
    const c = await codesPour('douaa@test.dz');
    assert.equal(c.length, 1, 'un code PASSWORD_RESET émis par l’émulateur');
    // clics répétés : rien de plus
    assert.equal(await o2.page.locator('#btn-oubli-envoyer').isDisabled(), true);
    await o2.page.locator('#btn-oubli-envoyer').click({ force: true, timeout: 1500 }).catch(() => {});
    await o2.page.waitForTimeout(500);
    assert.equal((await codesPour('douaa@test.dz')).length, 1, 'anti-clics : toujours un seul code');
    assert.deepEqual(externes, [], 'aucun appel externe');
    assert.deepEqual(o2.erreurs, []);
    await o2.contexte.close();
  });

  it('connexion en arabe : lien et message neutre en arabe', async () => {
    await adminSet(`users/${S.uids.admin}`, { nom: 'Hichem', email: 'admin@test.dz', role: 'admin', membre: 'dirigeant', actif: true, langue: 'ar', ...S.meta });
    const o = await nouvellePage(navigateur, urlBase, { width: 390, height: 844 });
    await o.page.addInitScript(() => { try { localStorage.setItem('hichem.langue', 'ar'); } catch { /* ignoré */ } });
    await o.aller('#/aujourdhui');
    assert.match(await o.page.locator('#btn-mdp-oublie').textContent(), /نسيت كلمة السر/);
    await o.page.locator('#btn-mdp-oublie').click();
    await o.page.locator('#form-oubli input').fill('inconnu@test.dz');
    await o.page.locator('#btn-oubli-envoyer').click();
    await o.page.waitForFunction(() => /إذا كان هذا الحساب موجوداً/.test(document.querySelector('#oubli-message')?.textContent ?? ''));
    await adminSet(`users/${S.uids.admin}`, { nom: 'Hichem', email: 'admin@test.dz', role: 'admin', membre: 'dirigeant', actif: true, langue: 'fr', ...S.meta });
    await o.contexte.close();
  });

  it('Réglages › Utilisateurs (admin) : bouton par compte ≥ 48 px, « Lien envoyé à … », avertissement, aide console, jamais de mot de passe', async () => {
    const o = await nouvellePage(navigateur, urlBase, { width: 390, height: 844 });
    await o.aller('#/reglages/utilisateurs');
    await seConnecter(o.page, 'admin@test.dz');
    const { page } = o;
    const bouton = page.locator(`#btn-reinit-${S.uids.douaa}`);
    await bouton.waitFor();
    assert.ok((await bouton.boundingBox()).height >= 48);
    assert.equal(await page.locator('[id^="btn-reinit-"]').count(), 2, 'un bouton par compte');
    const avant = (await codesPour('douaa@test.dz')).length;
    await bouton.click();
    await page.waitForFunction(() => [...document.querySelectorAll('.toast, [role="status"], [role="alert"]')].some((n) => n.textContent.includes('Lien envoyé à douaa@test.dz')));
    assert.equal((await codesPour('douaa@test.dz')).length, avant + 1, 'code émis pour le compte choisi');
    assert.equal(await bouton.isDisabled(), true, 'anti-clics 30 s');
    // l'admin ne voit ni ne choisit de mot de passe pour un compte existant
    assert.equal(await page.locator('[id^="btn-reinit-"]').first().evaluate((b) => b.closest('li').querySelectorAll('input[type=password]').length), 0);
    // avertissement à la création + aide perte d'accès
    await page.locator('details summary', { hasText: 'Créer un compte' }).first().click().catch(() => {});
    await page.locator('#avertissement-email').waitFor({ state: 'visible' });
    assert.equal((await page.locator('#avertissement-email').textContent()).trim(), 'L’e-mail doit être une vraie adresse que la personne lit, sinon elle ne recevra rien.');
    await page.locator('details summary', { hasText: 'Perte d’accès' }).first().click();
    await page.locator('#aide-perte-acces').waitFor({ state: 'visible' });
    assert.match(await page.locator('#aide-perte-acces').textContent(), /console Firebase › Authentication › Users › ⋮ › Reset password/);
    await controlesMiseEnPage(page);
    assert.deepEqual(o.erreurs, []);
    await o.contexte.close();
  });
});
