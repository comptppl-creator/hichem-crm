// Lot 11 — un employé met un sponsor en pause, le reprend, puis le prolonge (payant). Navigateur + émulateurs, données inventées.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { SAUTER, playwright, adminSet, adminGet, adminList, viderEmulateurs, semerBase, serveurStatique, ouvrirEcran, nouvellePage } from './lot-ui-c-outils.mjs';

const dlg = (page) => page.locator('dialog.modale').last();

describe('Prolonger et mettre en pause (navigateur + émulateurs)', { skip: SAUTER, timeout: 600_000 }, () => {
  let S, navigateur, serveur, urlBase;
  before(async () => {
    await viderEmulateurs();
    S = await semerBase();
    const { meta, uids, now, today } = S;
    await adminSet('clients/cli_a', { nom: 'Client Alpha', nomRecherche: 'client alpha', telephone: '0555 12 34 56', telKey: '555123456', instagram: '',
      notes: '', studio: false, archive: false, soldeOuvertureDzd: 0, soldeDzd: 10000, detteDepuis: today, creditMaxDzd: null, promesse: null,
      derniereRelance: null, source: 'app', ...meta });
    await adminSet('operations/ope_1', { clientId: 'cli_a', clientNom: 'Client Alpha', offreId: null, libelle: 'Pack', plateforme: 'meta', comptePubId: null,
      prixDzd: 10000, budgetUsdCents: 2000, tauxAchat: 255, dureeJours: 7, date: today, commandeLe: now - 3_600_000, statut: 'lance', executePar: 'douaa',
      enregistrePar: uids.admin, dateExecution: now - 3_000_000, jourExecution: today, verifiePar: null, verifieParUid: null, verifieLe: null, erreur: null,
      nbErreurs: 0, termineLe: null, stockUsd: true, note: '', source: 'app', createdAt: now - 3_600_000, createdBy: uids.admin, updatedAt: now,
      updatedBy: uids.admin });
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  const attendre = async (page, lire, ok) => {
    for (let i = 0; i < 60; i += 1) { const x = await lire(); if (ok(x)) return x; await page.waitForTimeout(250); }
    return lire();
  };
  const ouvrirSponsor = async (page) => { await page.locator('#onglet-sponsors').click(); await page.locator('#fsp-ope_1 .carte-res-titre').click(); await dlg(page).waitFor(); };

  it('employé : pause puis reprise (fin et prix inchangés), puis prolongation liée et payée en dette', async () => {
    const { page, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/clients/cli_a', titre: 'Fiche client' });
    await page.locator('#btn-suivi-client').click();
    await page.locator('#btn-suivi-creer').click();
    const lien = await attendre(page, () => adminGet('trackingLiens/cli_a'), (x) => x?.actif === true);
    const publie = () => adminGet(`trackingPublic/${lien.code}`);
    const avant = (await publie()).sponsors[0];
    assert.equal(avant.statut, 'en_cours');

    await ouvrirSponsor(page);
    await dlg(page).locator('#btn-pause').click();
    let o = await attendre(page, () => adminGet('operations/ope_1'), (x) => x.suite?.pause === true);
    assert.equal(o.suite.pause, true);
    assert.deepEqual([o.dureeJours, o.prixDzd], [7, 10000]);
    const enPause = (await attendre(page, publie, (p) => p.sponsors[0].statut === 'pause')).sponsors[0];
    assert.deepEqual([enPause.statut, enPause.fin, enPause.devise], ['pause', avant.fin, 'DZD']);
    const { page: client, contexte: cxClient } = await nouvellePage(navigateur, urlBase, { width: 390, height: 844 });
    await client.goto(`${urlBase}/tracking.html?emu#${lien.code}`);
    await client.locator('#track-s0').getByText('En pause').first().waitFor();
    await client.locator('#track-langue').click();
    await client.locator('#track-s0').getByText('متوقف مؤقتًا').first().waitFor();
    await cxClient.close();
    await ouvrirSponsor(page);
    await dlg(page).locator('#btn-pause').click();
    o = await attendre(page, () => adminGet('operations/ope_1'), (x) => x.suite?.pause === false);
    assert.equal(o.suite.pause, false);
    await attendre(page, publie, (p) => p.sponsors[0].statut === 'en_cours');
    assert.equal((await publie()).sponsors[0].statut, 'en_cours');

    await ouvrirSponsor(page);
    await dlg(page).locator('#btn-prolonger').click();
    const form = page.locator('#form-sponsoring');
    await form.waitFor();
    await form.locator('[name=duree]').fill('3');
    await form.locator('[name=prix]').fill('4500');
    await form.locator('[name=budget]').fill('9');
    await form.locator('input.choix-radio[value=douaa]').check({ force: true });
    await form.getByRole('button', { name: 'Enregistrer' }).click();
    const confirmer = page.getByRole('button', { name: 'Confirmer quand même' });
    await Promise.race([confirmer.waitFor().then(() => confirmer.click()), page.getByText('Sponsor prolongé').waitFor()]).catch(() => {});
    o = await attendre(page, () => adminGet('operations/ope_1'), (x) => x.suite?.jours === 3);
    assert.deepEqual([o.suite.jours, o.suite.dzd, o.suite.usd, o.dureeJours, o.prixDzd], [3, 4500, 900, 7, 10000]);
    assert.match(o.suite.derniere, /^pro_ope_1_/);
    const ligne = await adminGet(`operations/${o.suite.derniere}`);
    assert.deepEqual([ligne.statut, ligne.prixDzd, ligne.clientId], ['lance', 4500, 'cli_a']);
    assert.equal((await adminGet('clients/cli_a')).soldeDzd, 14500);
    assert.equal((await adminList('demandesVerification')).filter((d) => String(d.sponsorId).startsWith('pro_')).length, 0);
    assert.deepEqual(erreurs, []);
  });
});
