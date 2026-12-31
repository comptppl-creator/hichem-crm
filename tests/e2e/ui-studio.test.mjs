// =============================================================================
// tests/e2e/ui-studio.test.mjs — Clients › Studio (rendez-vous, shooting) et ligne « À faire » de l'accueil.
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/ui-studio.test.mjs"
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  SAUTER, playwright, adminSet, adminGet, adminList, viderEmulateurs, semerBase, serveurStatique, ouvrirEcran, controlesMiseEnPage,
} from './lot-ui-c-outils.mjs';
import { ajouterJours } from '../../src/core/dates.js';

let S;
let urlBase;

async function semer() {
  S = await semerBase();
  const { meta, today } = S;
  const client = (id, nom) => adminSet(`clients/${id}`, {
    nom, nomRecherche: nom.toLowerCase(), telephone: '0555 12 34 56', telKey: '555123456', instagram: '', notes: '',
    studio: true, archive: false, soldeOuvertureDzd: 0, soldeDzd: 0, detteDepuis: null,
    creditMaxDzd: null, promesse: null, derniereRelance: null, source: 'app', ...meta,
  });
  await client('cli_a', 'Client Alpha');
  await client('cli_b', 'Client Beta');
  // 9 rendez-vous passés de la semaine dernière à J-1… : on les met sur le jour de demain + 1 (pagination)
  const j = ajouterJours(today, 1);
  const creneaux = {};
  for (let i = 0; i < 9; i += 1) {
    const debut = 8 * 60 + i * 60;
    const h = `${String(Math.floor(debut / 60)).padStart(2, '0')}:00`;
    await adminSet(`rdvStudio/rdv_p${i}`, {
      clientId: 'cli_b', clientNom: 'Client Beta', telephone: '', date: j, heure: h, dureeMin: 60, debut, fin: debut + 60,
      type: '', prixDzd: 1000, versements: [], statut: 'confirme', venteId: null, note: '', source: 'app', ...meta,
    });
    creneaux[`rdv_p${i}`] = { debut, fin: debut + 60 };
  }
  await adminSet(`rdvStudioJours/${j}`, { creneaux, updatedAt: S.now, updatedBy: S.uids.admin });
  await adminSet('shootingsStudio/sht_retard', {
    clientId: 'cli_a', clientNom: 'Client Alpha', telephone: '', produit: 'Montre', dateShooting: null,
    dateRemise: ajouterJours(today, -2), prixDzd: 0, versements: [], statut: 'a_faire', livreLe: null, venteId: null, note: '',
    source: 'app', ...meta,
  });
}

const memeMois = (today, n) => { const d = ajouterJours(today, n); return d.slice(0, 7) === today.slice(0, 7) ? d : today; }; // évite que « demain » tombe dans le mois suivant (dernier jour du mois)
describe('Clients › Studio (navigateur + émulateurs)', { skip: SAUTER, timeout: 600_000 }, () => {
  let navigateur, serveur;
  before(async () => {
    await viderEmulateurs();
    await semer();
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  it('rendez-vous : réserver avec acompte, chevauchement refusé, terminer crée la vente', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/clients', titre: 'Clients' });
    await page.locator('#btn-studio').click();
    await page.getByRole('heading', { level: 1, name: 'Studio' }).waitFor();
    await controlesMiseEnPage(page);

    const reserver = async (heure) => {
      await page.locator('#btn-rdv-nouveau').click();
      const m = page.locator('dialog.modale');
      await m.locator('[data-champ="clientId"] [role="combobox"]').fill('alpha');
      await m.getByRole('option', { name: 'Client Alpha', exact: true }).click();
      await m.locator('[name="date"]').fill(S.today);
      await m.locator('[name="heure"]').fill(heure);
      await m.locator('[name="duree"]').fill('2');
      await m.locator('[name="prix"]').fill('15000');
      return m;
    };
    let m = await reserver('10:00');
    await m.locator('[name="verseMontant"]').fill('5000');
    await m.locator('[name="verseCaisse"]').selectOption('liquide');
    await m.getByRole('button', { name: 'Réserver le créneau' }).click();
    await page.getByText('Rendez-vous enregistré.').waitFor();
    const rdvs = (await adminList('rdvStudio')).filter((r) => r.clientId === 'cli_a');
    assert.equal(rdvs.length, 1);
    assert.equal(rdvs[0].fin, 720);
    assert.equal(rdvs[0].versements.length, 1);
    assert.equal((await adminGet('clients/cli_a')).soldeDzd, -5000, 'acompte = encaissement (avance)');
    assert.equal((await adminList('encaissements')).length, 1);

    m = await reserver('11:00');
    await m.getByRole('button', { name: 'Réserver le créneau' }).click();
    await m.getByText(/Créneau déjà pris : Client Alpha de 10:00 à 12:00/).waitFor();
    await m.getByRole('button', { name: 'Annuler' }).click();
    assert.equal((await adminList('rdvStudio')).filter((r) => r.clientId === 'cli_a').length, 1, 'aucun rendez-vous en double');

    await page.locator('#rdv-periode').selectOption('jour');
    await page.locator(`#rdv-${rdvs[0].id}`).getByRole('button').first().click();
    await page.locator('dialog.modale').getByRole('button', { name: 'Terminé' }).click();
    await page.locator('dialog.modale').getByRole('button', { name: 'Terminé' }).click();
    await page.getByText('Rendez-vous terminé.').waitFor();
    const r = await adminGet(`rdvStudio/${rdvs[0].id}`);
    assert.equal(r.statut, 'termine');
    assert.ok(r.venteId);
    assert.equal((await adminGet(`ventes/${r.venteId}`)).type, 'studio');
    assert.equal((await adminGet('clients/cli_a')).soldeDzd, 10000, 'prix 15 000 − acompte 5 000');
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('liste paginée : 5 rendez-vous puis la page 2 (4) ; total calculé sur les 9', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/clients?vue=studio&onglet=rdv', titre: 'Studio' });
    // Demain peut tomber dans la semaine suivante (vendredi, fin de mois) : on cible le jour exact.
    await page.locator('#rdv-periode').selectOption('jour');
    await page.locator('#rdv-jour').fill(ajouterJours(S.today, 1));
    await page.locator('#rdv-client').selectOption({ label: 'Client Beta' });
    await page.locator('#resume-rdv').getByText(/^9 rendez-vous/).waitFor();
    assert.match(await page.locator('#resume-rdv').textContent(), /9\s000/);
    assert.equal(await page.locator('#rdv-liste .liste-item').count(), 5);
    assert.match(await page.locator('#rdv-compteur').textContent(), /1–5 sur 9/);
    await page.locator('#rdv-page-2').click();
    assert.equal(await page.locator('#rdv-liste .liste-item').count(), 4);
    assert.match(await page.locator('#rdv-compteur').textContent(), /6–9 sur 9/);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('shooting : créer une fiche, filtre « En cours », livraison', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/clients?vue=studio&onglet=shooting', titre: 'Studio' });
    await page.locator('#sht-sht_retard').getByText('En retard de 2 j').waitFor();
    await page.locator('#btn-shooting-nouveau').click();
    const m = page.locator('dialog.modale');
    await m.locator('[name="produit"]').fill('Parfum');
    await m.locator('[data-champ="clientId"] [role="combobox"]').fill('beta');
    await m.getByRole('option', { name: 'Client Beta', exact: true }).click();
    await m.locator('[name="dateShooting"]').fill(ajouterJours(S.today, 5));
    await m.locator('[name="dateRemise"]').fill(memeMois(S.today, 1));
    await m.locator('[name="prix"]').fill('8000');
    await m.getByRole('button', { name: 'Créer la fiche' }).click();
    await m.getByText('La remise doit être après le shooting (ou le même jour).').waitFor();
    await m.locator('[name="dateShooting"]').fill(S.today);
    await m.getByRole('button', { name: 'Créer la fiche' }).click();
    await page.getByText('Fiche enregistrée.').waitFor();
    const f = (await adminList('shootingsStudio')).find((x) => x.produit === 'Parfum');
    assert.equal(f.statut, 'a_faire');
    await page.locator(`#sht-${f.id}`).getByRole('button').first().click();
    await page.locator('dialog.modale').getByRole('button', { name: '→ Livré' }).click();
    await page.locator('dialog.modale').getByRole('button', { name: 'Livré' }).click();
    await page.getByText('Statut changé.').waitFor();
    const g = await adminGet(`shootingsStudio/${f.id}`);
    assert.equal(g.statut, 'livre');
    assert.equal((await adminGet(`ventes/${g.venteId}`)).prixDzd, 8000);
    await page.locator('#filtre-sht-livres').click();
    await page.locator(`#sht-${f.id}`).waitFor();
    await controlesMiseEnPage(page);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('accueil : une seule ligne « Studio » dans « À faire »', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/aujourdhui', titre: 'Aujourd’hui' });
    const ligne = page.locator('#a-faire').getByText(/^Studio : \d+ point\(s\) à voir$/);
    await ligne.waitFor();
    assert.equal(await ligne.count(), 1);
    assert.equal(await page.locator('.grille-chiffres .chiffre').count(), 5, '5 chiffres inchangés');
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });
});
