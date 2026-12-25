// =============================================================================
// tests/e2e/ui-pont-site.test.mjs — Pont du site de réservation (§39) avec un FAUX site injecté (Firebase inaccessible).
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/ui-pont-site.test.mjs"
// Aucune donnée réelle : noms, téléphones et identifiants sont inventés.
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  SAUTER, playwright, adminSet, adminGet, adminList, viderEmulateurs, semerBase, serveurStatique, nouvellePage, seConnecter,
  controlesMiseEnPage,
} from './lot-ui-c-outils.mjs';
import { ajouterJours } from '../../src/core/dates.js';

let S;
let urlBase;
const SITE = { apiKey: 'cle-factice-0123456', authDomain: 'projet-factice.exemple.test', projectId: 'projet-factice', appId: '1:123456:web:abcdef', caisseAcompte: 'baridimob', adresseEquipe: '' };

const commande = ({ statut = 'confirmed', nom, tel, jour, debut = '10:00', duree = 60, total, acompte = 0, depuis, expire = 0, extra = {}, services } = {}) => ({
  status: statut, ref: `REF-${nom}`, customer: { name: nom, phone: tel },
  pricing: { total, deposit: acompte, lines: services ?? [{ service: 'studio', label: 'Location studio', price: total, booking: { date: jour, start: debut, durationMinutes: duree } }] },
  ...(acompte ? { deposit: { amount: acompte, at: depuis } } : {}),
  ...(expire ? { holdExpiresAt: expire } : {}), createdAt: depuis, ...extra,
});

async function semer() {
  S = await semerBase({ reglages: { siteStudio: SITE } });
  const { meta } = S;
  await adminSet('clients/cli_a', {
    nom: 'Client Alpha', nomRecherche: 'client alpha', telephone: '0555 12 34 56', telKey: '555123456', instagram: '', notes: '',
    studio: true, archive: false, soldeOuvertureDzd: 0, soldeDzd: 0, detteDepuis: null, creditMaxDzd: null, promesse: null,
    derniereRelance: null, source: 'app', ...meta,
  });
}

/** Faux site : posé avant le démarrage de la page ; contrôles dans window.__siteFake. */
const fauxSite = () => {
  let cbs = []; let etat = 'non_relie'; let commandes = null;
  const diffuser = () => cbs.forEach((cb) => cb({ etat, email: etat === 'non_relie' ? '' : 'equipe@exemple.test', erreur: '', commandes }));
  window.__siteFake = {
    setOrders(liste) { commandes = liste; if (etat === 'actif') diffuser(); },
    setEtat(e) { etat = e; diffuser(); },
  };
  window.__HICHEM_SITE__ = { creer() {
    return {
      ecouter(cb) { cbs.push(cb); cb({ etat, email: '', erreur: '', commandes }); return () => { cbs = cbs.filter((x) => x !== cb); }; },
      async connecter() { etat = 'actif'; diffuser(); return { ok: true }; },
      async deconnecter() { etat = 'non_relie'; diffuser(); },
      async arreter() { cbs = []; },
    };
  } };
};

describe('Pont du site (faux site + émulateurs)', { skip: SAUTER, timeout: 600_000 }, () => {
  let navigateur, serveur;
  before(async () => {
    await viderEmulateurs();
    await semer();
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  it('connexion, lignes SITE, acompte en caisse, vente, conflit, client proposé, reste, alertes', async () => {
    const demain = ajouterJours(S.today, 1);
    const hier = ajouterJours(S.today, -1);
    const il = S.now - 2 * 86_400_000;
    const { contexte, page, erreurs, aller } = await nouvellePage(navigateur, urlBase, { width: 390, height: 844 });
    await contexte.addInitScript(fauxSite);
    await aller('#/clients?vue=studio&onglet=rdv');
    await seConnecter(page, 'douaa@test.dz');
    await page.getByRole('heading', { level: 1, name: 'Studio' }).waitFor();

    // 1) Non relié : bandeau + bouton ; rien n'est écrit.
    await page.locator('#btn-site-connecter').waitFor();
    assert.equal((await adminList('encaissements')).length, 0);

    await page.evaluate(({ o }) => window.__siteFake.setOrders(o), { o: [
      { id: 'cmd_a', donnees: commande({ nom: 'Client Alpha', tel: '0555123456', jour: demain, total: 20000, acompte: 5000, depuis: il }) },
      { id: 'cmd_b', donnees: commande({ statut: 'pending', nom: 'Client Bravo', tel: '0666000111', jour: demain, debut: '14:00', total: 10000, depuis: il, expire: S.now - 3600_000 }) },
      { id: 'cmd_c', donnees: commande({ nom: 'Client Charlie', tel: '0777000222', jour: ajouterJours(S.today, 2), total: 9000, acompte: 3000, depuis: il }) },
      { id: 'cmd_d', donnees: commande({ nom: 'Client Alpha', tel: '0555123456', jour: hier, total: 6000, acompte: 2000, depuis: il }) },
    ] });
    await page.locator('#btn-site-connecter').click();
    await page.locator('#site-banniere-texte').getByText(/Site relié/).waitFor();

    // 2) Lignes SITE visibles (lecture seule), pagination existante.
    // L'écran montre par défaut la semaine en cours (dimanche → samedi) : on vise le jour exact, quel que soit le jour où tourne le test.
    const voirJour = async (jour) => {
      await page.locator('#rdv-periode').selectOption('jour');
      await page.locator('#rdv-jour').fill(jour);
    };
    await voirJour(demain);
    await page.locator('#rdv-site_cmd_a_0').waitFor();
    assert.match(await page.locator('#rdv-site_cmd_a_0').textContent(), /SITE/);
    await controlesMiseEnPage(page);

    // 3) Acompte → encaissement site_cmd_a (caisse par défaut baridimob), idempotent ; vente à la prestation rendue (cmd_d).
    await page.waitForFunction(() => true);
    const attendre = async (fn, delai = 20000) => { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > delai) throw new Error('délai dépassé'); await new Promise((r) => setTimeout(r, 300)); } };
    const encA = await attendre(async () => (await adminList('encaissements')).find((e) => e.id === 'site_cmd_a'));
    assert.equal(encA.montantDzd, 5000);
    assert.equal(encA.caisse, 'baridimob');
    assert.equal(encA.clientId, 'cli_a');
    assert.equal(encA.siteOrderId, 'cmd_a');
    const vD = await attendre(async () => (await adminList('ventes')).find((v) => v.id === 'site_cmd_d'));
    assert.equal(vD.prixDzd, 6000);
    assert.equal(vD.type, 'studio');
    await attendre(async () => (await adminGet('clients/cli_a')).soldeDzd === -1000);   // 6 000 − (5 000 + 2 000)
    assert.equal(await adminGet('encaissements/site_cmd_c'), null, 'client inconnu : rien sans choix humain');
    // Relecture identique : rien de plus (idempotence).
    await page.evaluate(() => window.__siteFake.setEtat('actif'));
    await new Promise((r) => setTimeout(r, 1500));
    assert.equal((await adminList('encaissements')).length, 2);
    assert.equal((await adminList('ventes')).length, 1);

    // 4) Anti-chevauchement : un RDV CRM sur le créneau d'une commande du site est refusé.
    await page.locator('#btn-rdv-nouveau').click();
    let m = page.locator('dialog.modale');
    await m.locator('[data-champ="clientId"] [role="combobox"]').fill('alpha');
    await m.getByRole('option', { name: 'Client Alpha', exact: true }).click();
    await m.locator('[name="date"]').fill(demain);
    await m.locator('[name="heure"]').fill('10:30');
    await m.locator('[name="duree"]').fill('1');
    await m.locator('[name="prix"]').fill('5000');
    await m.getByRole('button', { name: 'Réserver le créneau' }).click();
    await m.getByText(/Créneau déjà pris par le site/).waitFor();
    await m.getByRole('button', { name: 'Annuler' }).click();
    assert.equal((await adminList('rdvStudio')).length, 0, 'aucun rendez-vous créé');

    // 5) Client inconnu : création PROPOSÉE (confirmation), id déterministe, puis acompte enregistré.
    await voirJour(ajouterJours(S.today, 2));
    await page.locator('#rdv-site_cmd_c_0').getByRole('button').first().click();
    await page.locator('dialog.modale').getByRole('button', { name: 'Créer le client' }).click();
    await page.getByRole('button', { name: 'Créer et relier' }).click();
    const encC = await attendre(async () => (await adminList('encaissements')).find((e) => e.id === 'site_cmd_c'));
    assert.equal(encC.montantDzd, 3000);
    assert.match(encC.clientId, /^cli_site_/);
    assert.equal((await adminList('clients')).filter((c) => c.telKey === '777000222').length, 1);

    // 6) « Encaisser le reste » de cmd_a (20 000 − 5 000 = 15 000).
    await voirJour(demain);
    await page.locator('#rdv-site_cmd_a_0').getByRole('button').first().click();
    await page.locator('dialog.modale').getByRole('button', { name: 'Encaisser le reste' }).click();
    await page.locator('dialog.modale [name="reste"], dialog.modale [name="resteMontant"]').first().fill('4000').catch(() => {});
    const bouton = page.locator('dialog.modale').getByRole('button', { name: 'Encaisser le reste' });
    await bouton.click();
    await page.getByText('Reste encaissé.').waitFor();
    const restes = (await adminList('encaissements')).filter((e) => e.siteOrderId === 'cmd_a' && e.id !== 'site_cmd_a');
    assert.equal(restes.length, 1);
    assert.ok(restes[0].montantDzd > 0 && restes[0].montantDzd <= 15000);

    // 7) Alertes calculées (jamais écrites).
    await page.goto(`${urlBase}/index.html?emu#/alertes`);
    await page.getByText(/Site : délai d.acompte dépassé \(Client Bravo\)/).waitFor();
    assert.equal((await adminList('alertes')).length, 0, 'aucune alerte stockée');
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('Réglages › Site de réservation : admin seulement, enregistrement, parité à 390 px', async () => {
    const { contexte, page, erreurs, aller } = await nouvellePage(navigateur, urlBase, { width: 390, height: 844 });
    await contexte.addInitScript(fauxSite);
    await aller('#/reglages/site_studio');
    await seConnecter(page, 'admin@test.dz');
    await page.getByRole('heading', { level: 1, name: 'Site de réservation' }).waitFor();
    await controlesMiseEnPage(page);
    await page.locator('[name="projectId"]').fill('autre-projet-factice');
    await page.locator('[name="caisseAcompte"]').selectOption('liquide');
    await page.locator('#form-site-studio').getByRole('button', { name: 'Enregistrer' }).click();
    await page.getByText('Réglages enregistrés.').waitFor();
    const r = await adminGet('settings/general');
    assert.equal(r.siteStudio.projectId, 'autre-projet-factice');
    assert.equal(r.siteStudio.caisseAcompte, 'liquide');
    // Valeur incohérente : refusée (3 champs sur 4 vides).
    await page.locator('[name="apiKey"]').fill('');
    await page.locator('#form-site-studio').getByRole('button', { name: 'Enregistrer' }).click();
    await page.getByText(/Renseignez les quatre valeurs/).first().waitFor();
    assert.equal((await adminGet('settings/general')).siteStudio.apiKey, SITE.apiKey, 'rien d\'enregistré');
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });
});
