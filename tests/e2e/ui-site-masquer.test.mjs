// « Supprimer l'alerte » d'une réservation du site annulée : pour ce compte seulement, sur tous ses appareils (données FICTIVES).
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { SAUTER, playwright, adminGet, adminList, viderEmulateurs, semerBase, serveurStatique, nouvellePage, seConnecter, controlesMiseEnPage, capture } from './lot-ui-c-outils.mjs';
import { ajouterJours } from '../../src/core/dates.js';

const SITE = { apiKey: 'cle-factice-0123456', authDomain: 'projet-factice.exemple.test', projectId: 'projet-factice', appId: '1:123456:web:abcdef', caisseAcompte: 'baridimob', adresseEquipe: '' };
const fauxSite = () => {
  let cbs = []; const commandes = () => window.__commandes ?? [];
  const diffuser = () => cbs.forEach((cb) => cb({ etat: 'actif', email: 'equipe@exemple.test', erreur: '', commandes: commandes() }));
  window.__siteFake = { setOrders(l) { window.__commandes = l; diffuser(); } };
  window.__HICHEM_SITE__ = { creer() { return { ecouter(cb) { cbs.push(cb); diffuser(); return () => { cbs = cbs.filter((x) => x !== cb); }; }, async connecter() { return { ok: true }; }, async deconnecter() {}, async arreter() { cbs = []; } }; } };
};

describe('Site : supprimer l\'alerte d\'une annulation (navigateur + émulateurs)', { skip: SAUTER, timeout: 600_000 }, () => {
  let navigateur, serveur, urlBase, S, jour, liste;
  before(async () => {
    await viderEmulateurs();
    S = await semerBase({ reglages: { siteStudio: SITE } });
    jour = ajouterJours(S.today, 1);
    liste = [{ id: 'cmd_z', donnees: { status: 'cancelled', cancelledBy: 'client', cancelledAt: S.now, ref: 'REF-Z', createdAt: S.now - 1000,
      customer: { name: 'Client Zulu', phone: '0666000222' }, deposit: { amount: 2000, at: S.now - 500 },
      pricing: { total: 10000, lines: [{ service: 'studio', label: 'Location studio', price: 10000, booking: { date: jour, start: '14:00', durationMinutes: 60 } }] } } }];
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  async function ouvrir(email) {
    const p = await nouvellePage(navigateur, urlBase, { width: 360, height: 740 });
    await p.contexte.addInitScript(fauxSite);
    await p.aller('#/clients?vue=studio&onglet=rdv');
    await seConnecter(p.page, email);
    await p.page.getByRole('heading', { level: 1, name: 'Studio' }).waitFor();
    await p.page.evaluate((l) => window.__siteFake.setOrders(l), liste);
    await p.page.locator('#rdv-periode').selectOption('jour');
    await p.page.locator('#rdv-jour').fill(jour);
    await p.page.locator('#rdv-jour').dispatchEvent('change');
    return p;
  }
  const bouton = (page) => page.locator('#rdv-site_cmd_z_0').getByRole('button', { name: 'Supprimer l\'alerte' });
  const disparu = (page) => page.locator('#rdv-site_cmd_z_0').waitFor({ state: 'detached', timeout: 10000 });
  async function alertes(page) {
    await page.goto(`${urlBase}/index.html?emu#/alertes`);
    await page.locator('#carte-alertes').waitFor();
    await page.evaluate((l) => window.__siteFake.setOrders(l), liste);
    await page.waitForTimeout(800);
    return page.locator('#carte-alertes').textContent();
  }

  it('équipe : carte, bandeau et pastille masqués sur ses deux appareils ; le dirigeant la voit toujours', async () => {
    const a = await ouvrir('douaa@test.dz');
    const b = await ouvrir('douaa@test.dz');
    const admin = await ouvrir('admin@test.dz');
    await a.page.locator('#notif-site').getByText(/Annulation · Client Zulu/).waitFor();
    await bouton(a.page).waitFor();
    await controlesMiseEnPage(a.page);
    await capture(a.page, 'site-supprimer-alerte-360');

    await bouton(a.page).click();
    await disparu(a.page);
    await disparu(b.page);                                   // autre appareil, même compte : en direct
    for (const p of [a, b]) {
      await p.page.locator('#notif-site').waitFor({ state: 'hidden' });
      assert.equal(await p.page.evaluate(() => document.documentElement.dataset.notifSite), undefined);
    }
    await bouton(admin.page).waitFor();
    await admin.page.locator('#notif-site').getByText(/Annulation · Client Zulu/).waitFor();
    const uid = (await adminList('users')).find((u) => u.email === 'douaa@test.dz').id;
    assert.deepEqual(Object.keys((await adminGet(`siteMasquees/${uid}`)).commandes), ['cmd_z']);

    // L'alerte d'argent reste.
    assert.match(await alertes(a.page), /acompte à rembourser/i);
    assert.equal((await adminList('encaissements')).length, 0);

    // Le dirigeant aussi peut la supprimer pour lui.
    await bouton(admin.page).click();
    await disparu(admin.page);
    for (const p of [a, b, admin]) { assert.deepEqual(p.erreurs, []); await p.contexte.close(); }
  });

  it('annulation sans acompte : l\'alerte « annulée » disparaît aussi des Alertes, pour ce compte seulement', async () => {
    liste = [{ ...liste[0], id: 'cmd_y', donnees: { ...liste[0].donnees, ref: 'REF-Y', deposit: null } }];
    const a = await ouvrir('douaa@test.dz');
    assert.match(await alertes(a.page), /demande annulée par le client/i);
    await a.page.goto(`${urlBase}/index.html?emu#/clients?vue=studio&onglet=rdv`);
    await a.page.locator('#rdv-periode').selectOption('jour');
    await a.page.locator('#rdv-jour').fill(jour);
    await a.page.locator('#rdv-jour').dispatchEvent('change');
    await a.page.locator('#rdv-site_cmd_y_0').getByRole('button', { name: 'Supprimer l\'alerte' }).click();
    await a.page.locator('#rdv-site_cmd_y_0').waitFor({ state: 'detached' });
    assert.doesNotMatch(await alertes(a.page), /demande annulée par le client/i);
    const admin = await ouvrir('admin@test.dz');
    assert.match(await alertes(admin.page), /demande annulée par le client/i);
    for (const p of [a, admin]) { assert.deepEqual(p.erreurs, []); await p.contexte.close(); }
  });
});
