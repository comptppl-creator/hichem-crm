// Deux bugs du studio : rendez-vous « Terminé » sans prix (modifiable par le dirigeant, la vente naît) ; créneau site + CRM.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { SAUTER, playwright, adminSet, adminGet, adminList, viderEmulateurs, semerBase, serveurStatique, nouvellePage, seConnecter } from './lot-ui-c-outils.mjs';
import { ajouterJours } from '../../src/core/dates.js';

const SITE = { apiKey: 'cle-factice-0123456', authDomain: 'projet-factice.exemple.test', projectId: 'projet-factice', appId: '1:123456:web:abcdef', caisseAcompte: 'baridimob', adresseEquipe: '' };
const fauxSite = () => {
  let cbs = []; const commandes = () => window.__commandes ?? [];
  const diffuser = () => cbs.forEach((cb) => cb({ etat: 'actif', email: 'equipe@exemple.test', erreur: '', commandes: commandes() }));
  window.__siteFake = { setOrders(l) { window.__commandes = l; diffuser(); } };
  window.__HICHEM_SITE__ = { creer() { return { ecouter(cb) { cbs.push(cb); diffuser(); return () => { cbs = cbs.filter((x) => x !== cb); }; }, async connecter() { return { ok: true }; }, async deconnecter() {}, async arreter() { cbs = []; } }; } };
};

describe('Studio : terminé sans prix, créneau pris deux fois (navigateur + émulateurs)', { skip: SAUTER, timeout: 600_000 }, () => {
  let navigateur, serveur, urlBase, S, jour;
  before(async () => {
    await viderEmulateurs();
    S = await semerBase({ reglages: { siteStudio: SITE } });
    jour = ajouterJours(S.today, 1);
    await adminSet('clients/cli_a', { nom: 'Client Alpha', nomRecherche: 'client alpha', telephone: '0666000111', telKey: '666000111', soldeDzd: -5000, studio: true, archive: false, notes: '', ...S.meta, source: 'app' });
    const base = { clientId: 'cli_a', clientNom: 'Client Alpha', telephone: '0666000111', date: jour, type: '', note: '', versements: [], venteId: null, ...S.meta, source: 'app' };
    await adminSet('rdvStudio/r_fini', { ...base, heure: '08:00', dureeMin: 60, debut: 480, fin: 540, prixDzd: 0, statut: 'termine' });
    await adminSet('rdvStudio/r_midi', { ...base, heure: '10:00', dureeMin: 120, debut: 600, fin: 720, prixDzd: 0, statut: 'confirme' });
    await adminSet(`rdvStudioJours/${jour}`, { creneaux: { r_fini: { debut: 480, fin: 540 }, r_midi: { debut: 600, fin: 720 } }, updatedAt: S.now, updatedBy: S.uids.admin });
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  async function ouvrir(hash) {
    const p = await nouvellePage(navigateur, urlBase, { width: 390, height: 844 });
    await p.contexte.addInitScript(fauxSite);
    await p.aller(hash);
    await seConnecter(p.page, 'admin@test.dz');
    return p;
  }

  it('dirigeant : « Modifier » un rendez-vous terminé sans prix → la vente est créée', async () => {
    const p = await ouvrir('#/clients?vue=studio&onglet=rdv');
    await p.page.locator('#rdv-periode').selectOption('jour');
    await p.page.locator('#rdv-jour').fill(jour);
    await p.page.locator('#rdv-jour').dispatchEvent('change');
    await p.page.locator('#rdv-r_fini').getByRole('button').first().click();
    await p.page.getByRole('button', { name: 'Modifier' }).click();
    await p.page.getByLabel(/^Prix/).fill('8000');
    await p.page.getByRole('button', { name: 'Enregistrer' }).click();
    await p.page.locator('#rdv-r_fini').getByText(/8\s000/).waitFor();
    const r = await adminGet('rdvStudio/r_fini');
    assert.ok(r.venteId);
    assert.equal((await adminGet(`ventes/${r.venteId}`)).prixDzd, 8000);
    assert.equal((await adminGet('clients/cli_a')).soldeDzd, 3000);
    assert.equal((await adminList('ventes')).length, 1);
    assert.deepEqual(p.erreurs, []); await p.contexte.close();
  });

  it('commande du site sur un créneau déjà pris dans le CRM : alerte', async () => {
    const p = await ouvrir('#/alertes');
    await p.page.locator('#carte-alertes').waitFor();
    await p.page.evaluate((l) => window.__siteFake.setOrders(l), [{ id: 'cmd_c', donnees: { status: 'confirmed', ref: 'REF-C', createdAt: S.now - 1000,
      customer: { name: 'Client Beta', phone: '0666000222' }, deposit: { amount: 2000, at: S.now - 500 },
      pricing: { total: 10000, lines: [{ service: 'studio', label: 'Location studio', price: 10000, booking: { date: jour, start: '11:00', durationMinutes: 60 } }] } } }]);
    await p.page.locator('#alerte-auto_site_conflit_cmd_c').getByText(/créneau déjà pris/).waitFor({ timeout: 20000 });
    assert.deepEqual(p.erreurs, []); await p.contexte.close();
  });
});
