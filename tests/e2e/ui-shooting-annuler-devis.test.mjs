// Shooting annulé (l'argent versé reste en avance) et commande du site « sur devis » dont l'acompte entre en caisse.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { SAUTER, playwright, adminSet, adminGet, adminList, viderEmulateurs, semerBase, serveurStatique, nouvellePage, seConnecter, controlesMiseEnPage, capture } from './lot-ui-c-outils.mjs';
import { ajouterJours } from '../../src/core/dates.js';

const SITE = { apiKey: 'cle-factice-0123456', authDomain: 'projet-factice.exemple.test', projectId: 'projet-factice', appId: '1:123456:web:abcdef', caisseAcompte: 'baridimob', adresseEquipe: '' };
const fauxSite = () => {
  let cbs = []; const commandes = () => window.__commandes ?? [];
  const diffuser = () => cbs.forEach((cb) => cb({ etat: 'actif', email: 'equipe@exemple.test', erreur: '', commandes: commandes() }));
  window.__siteFake = { setOrders(l) { window.__commandes = l; diffuser(); } };
  window.__HICHEM_SITE__ = { creer() { return { ecouter(cb) { cbs.push(cb); diffuser(); return () => { cbs = cbs.filter((x) => x !== cb); }; }, async connecter() { return { ok: true }; }, async deconnecter() {}, async arreter() { cbs = []; } }; } };
};

const memeMois = (today, n) => { const d = ajouterJours(today, n); return d.slice(0, 7) === today.slice(0, 7) ? d : today; }; // évite que « demain » tombe dans le mois suivant (dernier jour du mois)
describe('Studio : annuler un shooting, acompte sur devis (navigateur + émulateurs)', { skip: SAUTER, timeout: 600_000 }, () => {
  let navigateur, serveur, urlBase, S;
  before(async () => {
    await viderEmulateurs();
    S = await semerBase({ reglages: { siteStudio: SITE } });
    await adminSet('clients/cli_a', { nom: 'Client Alpha', nomRecherche: 'client alpha', telephone: '0666000111', telKey: '666000111', soldeDzd: -3000, studio: true, archive: false, notes: '', ...S.meta, source: 'app' });
    await adminSet('shootingsStudio/sht_a', { clientId: 'cli_a', clientNom: 'Client Alpha', telephone: '0666000111', produit: 'Flacons', dateShooting: null,
      dateRemise: memeMois(S.today, 3), prixDzd: 10000, versements: [{ encaissementId: 'enc_a', montantDzd: 3000, caisse: 'liquide', date: S.today }],
      statut: 'a_faire', livreLe: null, venteId: null, note: '', ...S.meta, source: 'app' });
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  async function ouvrir(hash, email) {
    const p = await nouvellePage(navigateur, urlBase, { width: 360, height: 740 });
    await p.contexte.addInitScript(fauxSite);
    await p.aller(hash);
    await seConnecter(p.page, email);
    return p;
  }

  it('équipe : annuler puis reprendre un shooting ; l\'argent reste compté, aucune vente', async () => {
    const p = await ouvrir('#/clients?vue=studio&onglet=shooting', 'douaa@test.dz');
    const ligne = p.page.locator('#sht-sht_a');
    await ligne.getByRole('button').first().click();
    await p.page.getByRole('button', { name: 'Annuler le shooting' }).click();
    await p.page.getByText(/reste compté en avance/).waitFor();
    await capture(p.page, 'shooting-annuler-360');
    await p.page.getByRole('button', { name: 'Annuler le shooting' }).click();
    await ligne.waitFor({ state: 'detached', timeout: 15000 });
    assert.equal((await adminGet('shootingsStudio/sht_a')).statut, 'annule');
    assert.equal((await adminGet('clients/cli_a')).soldeDzd, -3000);
    assert.equal((await adminList('ventes')).length, 0);
    await p.page.locator('#filtre-sht-annules').click();
    await ligne.waitFor();
    await controlesMiseEnPage(p.page);
    await ligne.getByRole('button').first().click();
    assert.equal(await p.page.getByRole('button', { name: 'Verser' }).count(), 0);
    await p.page.getByRole('button', { name: 'Réactiver' }).click();
    await ligne.waitFor({ state: 'detached', timeout: 15000 });
    assert.equal((await adminGet('shootingsStudio/sht_a')).statut, 'a_faire');
    assert.deepEqual(p.erreurs, []); await p.contexte.close();
  });

  it('commande du site sur devis avec acompte payé : l\'acompte entre en caisse, sans vente', async () => {
    const p = await ouvrir('#/clients?vue=studio&onglet=rdv', 'douaa@test.dz');
    await p.page.getByRole('heading', { level: 1, name: 'Studio' }).waitFor();
    await p.page.evaluate((l) => window.__siteFake.setOrders(l), [{ id: 'cmd_d', donnees: { status: 'confirmed', ref: 'REF-D', createdAt: S.now - 1000,
      customer: { name: 'Client Alpha', phone: '0666000111' }, deposit: { amount: 4000, at: S.now - 500 },
      pricing: { total: null, lines: [{ service: 'video', label: 'Vidéo', price: null }] } } }]);
    for (let i = 0; i < 100 && !(await adminGet('encaissements/site_cmd_d')); i += 1) await p.page.waitForTimeout(150);
    const e = await adminGet('encaissements/site_cmd_d');
    assert.equal(e.montantDzd, 4000);
    assert.equal(e.caisse, 'baridimob');
    assert.equal(e.clientId, 'cli_a');
    assert.equal((await adminList('ventes')).length, 0);
    assert.equal((await adminGet('clients/cli_a')).soldeDzd, -7000);
    assert.deepEqual(p.erreurs, []); await p.contexte.close();
  });

  it('après un remboursement : ni le rendez-vous ni le shooting annulés ne se réactivent', async () => {
    const jour = ajouterJours(S.today, 2);
    await adminSet('rdvStudio/r_d2', { clientId: 'cli_a', clientNom: 'Client Alpha', telephone: '0666000111', date: jour, heure: '10:00', dureeMin: 60, debut: 600, fin: 660,
      type: '', prixDzd: 9000, versements: [{ encaissementId: 'enc_r', montantDzd: 2000, caisse: 'liquide', date: S.today }], statut: 'annule', venteId: null, note: '', ...S.meta, source: 'app' });
    const sht = await adminGet('shootingsStudio/sht_a');
    await adminSet('shootingsStudio/sht_a', { ...sht, statut: 'annule' });
    await adminSet('remboursements/rmb_d2', { clientId: 'cli_a', clientNom: 'Client Alpha', type: 'remboursement', date: S.today, caisse: 'liquide',
      montantDzd: 2000, motif: 'rendu', annuleId: null, ...S.meta, source: 'app' });
    const p = await ouvrir('#/clients?vue=studio&onglet=rdv', 'douaa@test.dz');
    await p.page.locator('#rdv-periode').selectOption('jour');
    await p.page.locator('#rdv-jour').fill(jour);
    await p.page.locator('#rdv-jour').dispatchEvent('change');
    await p.page.locator('#rdv-r_d2').getByRole('button').first().click();
    await p.page.getByRole('button', { name: 'Réactiver' }).click();
    await p.page.getByText(/ne se réactive pas/).first().waitFor();
    assert.equal((await adminGet('rdvStudio/r_d2')).statut, 'annule');
    await p.page.goto(`${urlBase}/index.html?emu#/clients?vue=studio&onglet=shooting`);
    await p.page.locator('#filtre-sht-annules').click();
    await p.page.locator('#sht-sht_a').getByRole('button').first().click();
    await p.page.getByRole('button', { name: 'Réactiver' }).click();
    await p.page.getByText(/ne se réactive pas/).first().waitFor();
    assert.equal((await adminGet('shootingsStudio/sht_a')).statut, 'annule');
    assert.deepEqual(p.erreurs, []); await p.contexte.close();
  });
});
