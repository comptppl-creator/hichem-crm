// Écran « Contrôle des sponsors » (lot 7) : anomalie → correction → revérification, sur émulateurs. Noms inventés.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  SAUTER, playwright, adminSet, adminGet, viderEmulateurs, semerBase, serveurStatique, ouvrirEcran, controlesMiseEnPage, creerCompte,
} from './lot-ui-c-outils.mjs';

const dlg = (page) => page.locator('dialog.modale').last();
const fermee = (page) => page.waitForFunction(() => !document.querySelector('dialog.modale[open]'));

describe('Contrôle des sponsors (navigateur + émulateurs)', { skip: SAUTER, timeout: 600_000 }, () => {
  let navigateur, serveur, urlBase, S, uidRyma;
  const chemin = 'demandesVerification/ver_ope_1';
  before(async () => {
    await viderEmulateurs();
    S = await semerBase();
    uidRyma = await creerCompte('ryma@test.dz');
    await adminSet(`users/${uidRyma}`, { nom: 'Ryma', email: 'ryma@test.dz', role: 'equipe', membre: 'ryma', actif: true, langue: 'fr', ...S.meta });
    await adminSet(chemin, {
      sponsorId: 'ope_1', type: 'operation', clientId: 'cli_a', clientNom: 'Client Alpha', plateforme: 'meta', budgetCrmUsdCents: 1000, dateDebut: S.today,
      dateFin: null, ciblageAttendu: { ageMin: 18, ageMax: 45, genre: 'tous', placements: ['facebook'] }, etat: 'en_attente',
      demandePar: S.uids.douaa, demandeLe: S.now, source: 'crm', executant: S.uids.douaa, controleur: uidRyma,
    });
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  const ouvrir = (email) => ouvrirEcran(navigateur, urlBase, { email, hash: '#/controle', titre: 'Contrôle des sponsors' });

  it('le contrôleur trouve une anomalie puis demande la correction ; l’exécutant ne peut pas juger', async () => {
    const moi = await ouvrir('douaa@test.dz');
    await moi.page.locator('#ctl-ope_1').waitFor();
    assert.equal(await moi.page.locator('#ctl-juger-ope_1').count(), 0);
    await moi.contexte.close();

    const { page, contexte, erreurs } = await ouvrir('ryma@test.dz');
    // Les boutons empilés d'une carte ne se touchent pas (erreurs de clic au téléphone)
    const prendre = await page.locator('#ctl-prendre-ope_1').boundingBox();
    const juger = await page.locator('#ctl-juger-ope_1').boundingBox();
    assert.ok(juger.y - (prendre.y + prendre.height) >= 8, 'boutons collés');
    await page.locator('#ctl-juger-ope_1').click();
    await dlg(page).getByText('Durée — valeur attendue').waitFor();      // accord correct avec tous les points
    for (const p of ['statut', 'budget', 'dates', 'ciblage', 'plateforme']) await dlg(page).locator(`select[name="${p}"]`).selectOption(p === 'budget' ? 'ko' : 'ok');
    await dlg(page).getByRole('button', { name: 'Enregistrer' }).click();
    await dlg(page).getByText('Expliquez ce qui n’est pas conforme.').waitFor();
    await dlg(page).locator('textarea[name="note"]').fill('budget différent');
    await dlg(page).getByRole('button', { name: 'Enregistrer' }).click();
    await fermee(page);
    await page.locator('#ctl-demander_correction-ope_1').click();
    await dlg(page).getByRole('button', { name: 'Enregistrer' }).click();
    await fermee(page);
    await page.getByText('Correction demandée').first().waitFor();
    assert.equal((await adminGet(chemin)).etat, 'correction_demandee');
    await controlesMiseEnPage(page);
    // Arabe (RTL) : la flèche de la période regarde dans le sens de lecture
    await page.locator('#btn-langue').click();
    await page.waitForFunction(() => document.documentElement.dir === 'rtl');
    await page.locator('#ctl-ope_1').getByText('←').first().waitFor();
    assert.equal(await page.locator('#ctl-ope_1').getByText('→').count(), 0);
    await controlesMiseEnPage(page);
    await page.locator('#btn-langue').click();      // retour au français pour la suite
    await page.waitForFunction(() => document.documentElement.dir === 'ltr');
    await page.waitForTimeout(500);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('l’exécutant signale la correction, le contrôleur valide après correction', async () => {
    const moi = await ouvrir('douaa@test.dz');
    await moi.page.locator('#ctl-signaler_corrige-ope_1').click();
    await moi.page.getByText('Correction à revérifier').first().waitFor();
    await moi.contexte.close();
    const { page, contexte } = await ouvrir('ryma@test.dz');
    await page.locator('#ctl-juger-ope_1').click();
    for (const p of ['statut', 'budget', 'dates', 'ciblage', 'plateforme']) await dlg(page).locator(`select[name="${p}"]`).selectOption('ok');
    await dlg(page).getByRole('button', { name: 'Enregistrer' }).click();
    await fermee(page);
    await page.getByText('Validé après correction').first().waitFor();
    assert.equal((await adminGet(chemin)).etat, 'valide_apres_correction');
    await contexte.close();
  });
});
