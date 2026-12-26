// =============================================================================
// tests/e2e/ui-cloture-comptable.test.mjs — Lot 4 : clôture du mois, écriture inverse, écran « comptable » (lecture seule).
// Données inventées. 390 px.
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  SAUTER, playwright, adminSet, adminGet, viderEmulateurs, semerBase, creerCompte, serveurStatique, ouvrirEcran, nouvellePage,
  seConnecter, controlesMiseEnPage, capture,
} from './lot-ui-c-outils.mjs';

let S;
let urlBase;
let mois;
const dlg = (page) => page.locator('dialog.modale').last();

async function semer() {
  S = await semerBase();
  const { now, today, meta, uids } = S;
  const d = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 2, 1));
  mois = d.toISOString().slice(0, 7);
  uids.compta = await creerCompte('compta@test.dz');
  await adminSet(`users/${uids.compta}`, { nom: 'Compta', email: 'compta@test.dz', role: 'comptable', membre: null, actif: true, langue: 'fr', ...meta });
  // Départ des caisses avant le mois à clôturer
  const reglages = await adminGet('settings/general');
  const { id: _id, ...champs } = reglages;
  await adminSet('settings/general', { ...champs, caisses: { ...champs.caisses, depuis: `${mois}-01` } });
  await adminSet('clients/cli_1', {
    nom: 'Client Un', nomRecherche: 'client un', telephone: '0555123456', telKey: '555123456', instagram: '', notes: '', studio: false, archive: false,
    soldeOuvertureDzd: 10000, soldeDzd: 0, detteDepuis: null, creditMaxDzd: null, promesse: null, derniereRelance: null, source: 'app', ...meta,
  });
  await adminSet('encaissements/enc_1', { clientId: 'cli_1', clientNom: 'Client Un', date: `${mois}-10`, caisse: 'liquide', montantDzd: 10000,
    montantUsdCents: 0, operationId: null, note: '', source: 'app', ...meta });
  const dep = (id, categorie, libelle, montantDzd, extra = {}) => adminSet(`depenses/${id}`, {
    date: `${mois}-12`, categorie, libelle, caisse: 'liquide', montantDzd, montantUsdCents: 0, employeId: null, periode: null,
    chargeFixeId: null, avanceId: null, note: '', source: 'app', ...meta, ...extra });
  await dep('dep_loyer', 'loyer', 'Loyer local', 2000);
  await dep('dep_sal', 'salaire', 'Paie secrète', 45000, { employeId: 'emp1', periode: mois });
}

describe('Clôture du mois et comptable (navigateur + émulateurs)', { skip: SAUTER, timeout: 600_000 }, () => {
  let navigateur, serveur;
  before(async () => {
    await viderEmulateurs();
    await semer();
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  it('admin : clôture le mois précédent, puis annule un encaissement par écriture inverse', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/cloture', titre: 'Clôture du mois' });
    await page.locator('#btn-cloturer').click();
    await dlg(page).getByRole('button', { name: 'Clôturer définitivement' }).click();
    await page.locator('#cm-a-jour').waitFor();
    const c = await adminGet(`cloturesMois/${mois}`);
    assert.equal(c.encaisseDzd, 10000);
    assert.equal(c.depensesHorsPaieDzd, 2000);
    assert.equal((await adminGet(`cloturesMoisPrive/${mois}`)).paieDzd, 45000);
    assert.ok((await adminGet('settings/general')).verrouCompta);

    await page.locator('#ecr-enc_1').getByRole('button', { name: 'Écriture inverse' }).click();
    await dlg(page).getByLabel('Motif', { exact: false }).fill('Saisi en double');
    await dlg(page).getByRole('button', { name: 'Enregistrer' }).click();
    await page.locator('#ecr-enc_1').getByRole('button').waitFor({ state: 'detached' });
    const inv = await adminGet('encaissements/inv_enc_1');
    assert.equal(inv.montantDzd, -10000);
    assert.equal(inv.note, 'Saisi en double');
    assert.equal((await adminGet('clients/cli_1')).soldeDzd, 10000);
    assert.equal((await adminGet('encaissements/enc_1')).montantDzd, 10000);   // l'original est intact
    assert.equal((await adminGet(`cloturesMois/${mois}`)).encaisseDzd, 10000); // les totaux figés aussi
    await controlesMiseEnPage(page);
    await capture(page, 'lot4-cloture-admin');
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('comptable : voit les totaux et les écritures hors paie, rien d\'autre, aucun bouton d\'écriture', async () => {
    const { page, contexte, erreurs, aller } = await nouvellePage(navigateur, urlBase, { width: 390, height: 844 });
    await aller('#/equipe/paie');
    await seConnecter(page, 'compta@test.dz');
    await page.getByRole('heading', { level: 1, name: 'Comptabilité' }).waitFor();
    await page.locator('#ecr-dep_loyer').waitFor();
    const texte = await page.locator('body').innerText();
    assert.match(texte, /Loyer local/);
    assert.doesNotMatch(texte, /Paie|secrète|45\s?000|Liquide en fin|Résultat/);
    assert.equal(await page.locator('#page-comptable button').count(), 1); // Déconnexion seulement
    await controlesMiseEnPage(page);
    await capture(page, 'lot4-comptable');
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('nouveau départ au 1er du mois suivant : la clôture reprend les montants comptés, avec la mention « comptage »', async () => {
    const suivant = new Date(Date.UTC(Number(mois.slice(0, 4)), Number(mois.slice(5, 7)), 1)).toISOString().slice(0, 10);
    await viderEmulateurs();
    await semer();
    const { id: _i, ...g } = await adminGet('settings/general');
    await adminSet('settings/general', { ...g, caisses: { depuis: suivant, liquideDzd: 77000, baridimobDzd: 5000, usdtCents: 1234 } });
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/cloture', titre: 'Clôture du mois' });
    await page.locator('#cm-apercu-liquideDzd', { hasText: 'comptage' }).waitFor();
    assert.equal(await page.locator('#cm-avert-depart').count(), 0);
    assert.doesNotMatch(await page.locator('#cm-apercu-resultatDzd').innerText(), /comptage/);
    await controlesMiseEnPage(page);
    await page.locator('#btn-cloturer').click();
    await dlg(page).getByRole('button', { name: 'Clôturer définitivement' }).click();
    await page.locator('#cm-a-jour').waitFor();
    const p = await adminGet(`cloturesMoisPrive/${mois}`);
    assert.deepEqual([p.liquideDzd, p.baridimobDzd, p.usdtCents, p.comptage], [77000, 5000, 1234, true]);
    await page.locator(`#cm-${mois}-liquideDzd`, { hasText: 'comptage' }).waitFor({ state: 'attached' });
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });
});
