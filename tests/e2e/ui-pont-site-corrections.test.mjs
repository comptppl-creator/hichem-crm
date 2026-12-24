// =============================================================================
// tests/e2e/ui-pont-site-corrections.test.mjs — Pont du site (§39) : annulations humaines respectées, reste jamais encaissé
// deux fois, réactivation sur un créneau du site refusée, acompte d'un mois clôturé. FAUX site, aucune donnée réelle.
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  SAUTER, playwright, adminSet, adminGet, adminList, viderEmulateurs, semerBase, serveurStatique, nouvellePage, seConnecter,
} from './lot-ui-c-outils.mjs';
import { ajouterJours } from '../../src/core/dates.js';

const SITE = { apiKey: 'cle-factice-0123456', authDomain: 'projet-factice.exemple.test', projectId: 'projet-factice', appId: '1:123456:web:abcdef', caisseAcompte: 'baridimob', adresseEquipe: '' };

const commande = ({ tel = '0555123456', jour, total, acompte, depuis }) => ({
  status: 'confirmed', ref: 'REF-T', customer: { name: 'Client Alpha', phone: tel },
  pricing: { total, lines: [{ service: 'studio', label: 'Location studio', price: total, booking: { date: jour, start: '10:00', durationMinutes: 60 } }] },
  deposit: { amount: acompte, at: depuis }, createdAt: depuis,
});

const fauxSite = () => {
  let cbs = []; let commandes = [];
  const diffuser = () => cbs.forEach((cb) => cb({ etat: 'actif', email: 'equipe@exemple.test', erreur: '', commandes }));
  window.__siteFake = { setOrders(l) { commandes = l; diffuser(); }, relire: diffuser };
  window.__HICHEM_SITE__ = { creer() {
    return {
      ecouter(cb) { cbs.push(cb); cb({ etat: 'actif', email: 'equipe@exemple.test', erreur: '', commandes }); return () => {}; },
      async connecter() { return { ok: true }; }, async deconnecter() {}, async arreter() { cbs = []; },
    };
  } };
};

const attendre = async (fn, delai = 20000) => { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > delai) throw new Error('délai dépassé'); await new Promise((r) => setTimeout(r, 300)); } };
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

describe('Pont du site : corrections', { skip: SAUTER, timeout: 600_000 }, () => {
  let navigateur, serveur, S, contexte, page, erreurs;
  before(async () => {
    await viderEmulateurs();
    S = await semerBase({ reglages: { siteStudio: SITE } });
    await adminSet('clients/cli_a', {
      nom: 'Client Alpha', nomRecherche: 'client alpha', telephone: '0555 12 34 56', telKey: '555123456', instagram: '', notes: '',
      studio: true, archive: false, soldeOuvertureDzd: 0, soldeDzd: 0, detteDepuis: null, creditMaxDzd: null, promesse: null,
      derniereRelance: null, source: 'app', ...S.meta,
    });
    serveur = await serveurStatique();
    navigateur = await playwright.chromium.launch();
    const p = await nouvellePage(navigateur, `http://127.0.0.1:${serveur.address().port}`, { width: 390, height: 844 });
    ({ contexte, page, erreurs } = p);
    await contexte.addInitScript(fauxSite);
    await p.aller('#/clients?vue=studio&onglet=rdv');
    await seConnecter(page, 'admin@test.dz');
    await page.getByRole('heading', { level: 1, name: 'Studio' }).waitFor();
  });
  after(async () => { await contexte?.close(); await navigateur?.close(); serveur?.close(); });

  const envoyer = (liste) => page.evaluate((l) => window.__siteFake.setOrders(l), liste);
  const enc = async (id) => (await adminList('encaissements')).find((e) => e.id === id) ?? null;
  const ven = async (id) => (await adminList('ventes')).find((v) => v.id === id) ?? null;
  let listeX;

  it('une vente ou un acompte annulés à la main ne sont pas recréés', async () => {
    listeX = [{ id: 'cmd_x', donnees: commande({ jour: ajouterJours(S.today, -1), total: 6000, acompte: 2000, depuis: S.now - 2 * 86_400_000 }) }];
    await envoyer(listeX);
    await attendre(() => ven('site_cmd_x'));
    // Client absent : l'admin annule la vente, puis l'acompte (remboursé).
    await page.evaluate(async () => { const m = await import('/src/data/metier.js'); await m.supprimerVente('site_cmd_x'); });
    await page.evaluate(() => window.__siteFake.relire());
    await pause(2000);
    assert.equal(await ven('site_cmd_x'), null, 'vente non recréée');
    await page.evaluate(async () => { const m = await import('/src/data/metier.js'); await m.supprimerEncaissement('site_cmd_x'); });
    await page.evaluate(() => window.__siteFake.relire());
    await pause(2000);
    assert.equal(await enc('site_cmd_x'), null, 'acompte non recréé');
    assert.equal((await adminGet('clients/cli_a')).soldeDzd, 0);
  });

  it('reste déjà encaissé sur un autre appareil : refusé, jamais deux fois', async () => {
    await envoyer([{ id: 'cmd_y', donnees: commande({ jour: ajouterJours(S.today, 1), total: 10000, acompte: 3000, depuis: S.now - 86_400_000 }) }]);
    await attendre(() => enc('site_cmd_y'));
    await page.locator('#rdv-periode').selectOption('mois');
    await page.locator('#rdv-jour').fill(ajouterJours(S.today, 1));
    await page.locator('#rdv-site_cmd_y_0').waitFor();
    await pause(1000);
    await page.locator('#rdv-site_cmd_y_0').getByRole('button').first().click();
    await page.locator('dialog.modale').getByRole('button', { name: 'Encaisser le reste' }).click();
    // Un collègue encaisse le reste entre-temps (le site, lui, ne change pas).
    await adminSet('encaissements/site_cmd_y_r_autre', {
      clientId: 'cli_a', clientNom: 'Client Alpha', date: S.today, caisse: 'liquide', montantDzd: 7000, montantUsdCents: 0,
      operationId: null, note: 'autre appareil', siteOrderId: 'cmd_y', source: 'app', ...S.meta,
    });
    await page.locator('dialog.modale').getByRole('button', { name: 'Encaisser le reste' }).click();
    await pause(2500);
    const tous = (await adminList('encaissements')).filter((e) => e.siteOrderId === 'cmd_y');
    assert.equal(tous.length, 2, 'acompte + un seul reste');
    await page.locator('dialog.modale').getByRole('button', { name: 'Annuler' }).click().catch(() => {});
  });

  it('réactiver un rendez-vous annulé sur un créneau pris par le site : refusé', async () => {
    const demain = ajouterJours(S.today, 1);
    await adminSet('rdvStudio/rdv_z', {
      clientId: 'cli_a', clientNom: 'Client Alpha', telephone: '', date: demain, heure: '10:30', dureeMin: 60, debut: 630, fin: 690,
      type: '', prixDzd: 0, note: '', versements: [], statut: 'annule', venteId: null, source: 'app', ...S.meta,
    });
    await page.locator('#btn-actualiser').click();
    await page.locator('#rdv-rdv_z').getByRole('button').first().click();
    await page.locator('dialog.modale').getByRole('button', { name: 'Réactiver' }).click();
    await pause(2000);
    assert.equal((await adminGet('rdvStudio/rdv_z')).statut, 'annule');
    await page.getByText(/Créneau déjà pris par le site/).first().waitFor();
  });

  it('acompte reçu dans un mois clôturé : enregistré au premier jour ouvert', async () => {
    const r = await adminGet('settings/general');
    await adminSet('settings/general', { ...r, verrouCompta: S.today });
    await envoyer([{ id: 'cmd_v', donnees: commande({ jour: ajouterJours(S.today, 3), total: 5000, acompte: 1000, depuis: S.now - 3 * 86_400_000 }) }]);
    const e = await attendre(() => enc('site_cmd_v'), 10000);
    assert.equal(e.date, S.today);
    assert.deepEqual(erreurs, []);
  });
});
