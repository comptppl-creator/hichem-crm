// Notification des réservations du site (faux site injecté, données FICTIVES).
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { SAUTER, playwright, adminList, viderEmulateurs, semerBase, serveurStatique, nouvellePage, seConnecter, controlesMiseEnPage, texte, capture } from './lot-ui-c-outils.mjs';
import { ajouterJours } from '../../src/core/dates.js';

const SITE = { apiKey: 'cle-factice-0123456', authDomain: 'projet-factice.exemple.test', projectId: 'projet-factice', appId: '1:123456:web:abcdef', caisseAcompte: 'baridimob', adresseEquipe: '' };
const fauxSite = () => {
  let cbs = []; let commandes = [];
  const diffuser = () => cbs.forEach((cb) => cb({ etat: 'actif', email: 'equipe@exemple.test', erreur: '', commandes }));
  window.__siteFake = { setOrders(l) { commandes = l; diffuser(); } };
  window.__HICHEM_SITE__ = { creer() { return { ecouter(cb) { cbs.push(cb); diffuser(); return () => { cbs = cbs.filter((x) => x !== cb); }; }, async connecter() { return { ok: true }; }, async deconnecter() {}, async arreter() { cbs = []; } }; } };
};

describe('Réservations du site : notification (navigateur + émulateurs)', { skip: SAUTER, timeout: 600_000 }, () => {
  let navigateur, serveur, urlBase, S;
  before(async () => {
    await viderEmulateurs();
    S = await semerBase({ reglages: { siteStudio: SITE } });
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  it('demande puis annulation : bandeau, pastille, une seule fois, planning, FR et arabe', async () => {
    const jour = ajouterJours(S.today, 1);
    const cmd = (id, nom, o) => ({ id, donnees: { status: 'pending', ref: `REF-${id}`, customer: { name: nom, phone: '0666000111' }, createdAt: S.now - 1000,
      pricing: { total: 10000, lines: [{ service: 'studio', label: 'Location studio', price: 10000, booking: { date: jour, start: '14:00', durationMinutes: 60 } }] }, ...o } });
    const { contexte, page, erreurs, aller } = await nouvellePage(navigateur, urlBase, { width: 360, height: 740 });
    await contexte.addInitScript(fauxSite);
    await aller('#/aujourdhui');
    await seConnecter(page, 'douaa@test.dz');
    await page.locator('.coquille').waitFor();
    await page.waitForFunction(() => window.__siteFake && document.querySelector('#notif-site'));
    await page.waitForTimeout(1000);
    assert.equal(await page.locator('#notif-site').isVisible(), false, 'rien à signaler : rien de visible');

    await page.evaluate((l) => window.__siteFake.setOrders(l), [cmd('cmd_a', 'Client Bravo')]);
    await page.locator('#notif-site').waitFor();
    assert.match(await texte(page, '#notif-site'), /Nouvelle demande · Client Bravo/);
    assert.equal(await page.evaluate(() => document.documentElement.dataset.notifSite), '1');
    await controlesMiseEnPage(page);
    await capture(page, 'notif-site-360');
    await page.locator('#notif-site-vu').click();
    assert.equal(await page.locator('#notif-site').isVisible(), false);
    assert.equal(await page.evaluate(() => document.documentElement.dataset.notifSite), undefined);

    // La même demande rediffusée ne revient pas (la mémoire est sur l'appareil) ; l'annulation, elle, est signalée.
    await page.evaluate((l) => window.__siteFake.setOrders(l), [cmd('cmd_a', 'Client Bravo')]);
    await page.waitForTimeout(500);
    assert.equal(await page.locator('#notif-site').isVisible(), false);
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('hichem.site.vus'))), ['demande:cmd_a']);
    await page.evaluate((l) => window.__siteFake.setOrders(l), [cmd('cmd_a', 'Client Bravo', { status: 'cancelled', cancelledBy: 'client', cancelledAt: S.now })]);
    await page.locator('#notif-site').waitFor();
    assert.match(await texte(page, '#notif-site'), /Annulation · Client Bravo/);

    // « Voir » : le planning du studio montre la réservation annulée.
    await page.locator('#notif-site-voir').click();
    await page.getByRole('heading', { level: 1, name: 'Studio' }).waitFor();
    await page.locator('#rdv-periode').selectOption('jour');
    await page.locator('#rdv-jour').fill(jour);
    await page.locator('#rdv-jour').dispatchEvent('change');
    const ligne = page.locator('#rdv-site_cmd_a_0');
    await ligne.getByText('Annulée').waitFor();

    await page.locator('#btn-langue').click();
    await page.evaluate((l) => window.__siteFake.setOrders(l), [cmd('cmd_b', 'Client Delta')]);
    await page.locator('#notif-site').getByText(/طلب جديد/).waitFor();
    await page.locator('#btn-langue').click();
    assert.equal((await adminList('encaissements')).length, 0, 'une notification n’écrit rien');
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });
});
