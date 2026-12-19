// =============================================================================
// tests/e2e/ui-controle-interne.test.mjs — Contrôle interne (lot 17) : à l'ouverture des Alertes par l'admin, les anomalies
// des 30 derniers jours deviennent des alertes « Contrôle » (réservées à l'admin), sans doublon, sans rouvrir ce qui est résolu,
// sans toucher à aucun montant.
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/ui-controle-interne.test.mjs"
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  SAUTER, playwright, adminSet, adminGet, adminList, viderEmulateurs, semerBase, serveurStatique, ouvrirEcran, controlesMiseEnPage,
} from './lot-ui-c-outils.mjs';
import { ajouterJours, msDe } from '../../src/core/dates.js';

let S; let urlBase;
const ctl = async () => (await adminList('alertes')).filter((a) => a.source === 'controle');

async function semer() {
  S = await semerBase();
  const { now, today, meta, uids } = S;
  await adminSet('clients/cli_c', { nom: 'Client Contrôle', nomRecherche: 'client controle', telephone: '', telKey: '', instagram: '', notes: '',
    studio: false, archive: false, soldeOuvertureDzd: 0, soldeDzd: 30000, detteDepuis: null, creditMaxDzd: null, promesse: null,
    derniereRelance: null, source: 'app', ...meta });
  const op = (id, o) => adminSet(`operations/${id}`, {
    clientId: 'cli_c', clientNom: 'Client Contrôle', offreId: null, libelle: 'Pack', plateforme: 'meta', comptePubId: null,
    prixDzd: 10000, budgetUsdCents: 2000, tauxAchat: 255, dureeJours: 7, date: today, commandeLe: now, statut: 'lance',
    executePar: 'douaa', enregistrePar: uids.admin, dateExecution: now, jourExecution: today, verifiePar: null,
    verifieParUid: null, verifieLe: null, erreur: null, nbErreurs: 0, termineLe: null, stockUsd: true, note: '', source: 'app',
    createdAt: now, createdBy: uids.admin, updatedAt: now, updatedBy: uids.admin, ...o,
  });
  // 6 opérations d'historique « normales » (10 000 DA), puis une anormale (60 000 DA) et une à prix nul.
  for (let i = 1; i <= 6; i += 1) {
    const j = ajouterJours(today, -20 + i);
    await op(`ope_h${i}`, { date: j, jourExecution: j, createdAt: msDe(j, '11:00'), commandeLe: msDe(j, '11:00'), dateExecution: msDe(j, '11:00') });
  }
  const j = ajouterJours(today, -1);
  const base = { date: j, jourExecution: j, createdAt: msDe(j, '11:30'), commandeLe: msDe(j, '11:30'), dateExecution: msDe(j, '11:30') };
  await op('ope_fort', { ...base, prixDzd: 60000, libelle: 'Gros pack' });
  await op('ope_zero', { ...base, createdAt: msDe(j, '11:40'), prixDzd: 0, libelle: 'Offert' });
}

describe('Contrôle interne (navigateur + émulateurs)', { skip: SAUTER, timeout: 600_000 }, () => {
  let navigateur, serveur;
  before(async () => {
    await viderEmulateurs();
    await semer();
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  it('admin : l\'ouverture publie les constats ; filtre « Contrôle » ; réouverture sans doublon ; rien de modifié', async () => {
    const avantOps = JSON.stringify(await adminList('operations'));
    const avantClient = JSON.stringify(await adminGet('clients/cli_c'));
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/alertes', titre: 'Alertes et suivi' });
    await page.locator('#alertes-liste').waitFor();
    await page.locator('#filtre-source').selectOption('controle');
    await page.getByText('Prix à zéro ou négatif').first().waitFor();
    await page.getByText('Prix très éloigné de l’habitude').first().waitFor();
    assert.match(await page.locator('#alertes-liste').textContent(), /Pas forcément une erreur|Prix très éloigné/);
    await controlesMiseEnPage(page);
    const premier = await ctl();
    assert.ok(premier.length >= 2);
    assert.ok(premier.every((a) => a.visibilite === 'admin' && a.cle === null && a.id.startsWith('ctl_')));
    const zero = premier.find((a) => a.id === 'ctl_prix_invalide_ope_zero');
    const fort = premier.find((a) => a.id === 'ctl_prix_ecart_fort_ope_fort');
    assert.equal(zero.niveau, 'urgent'); assert.equal(fort.niveau, 'attention');
    assert.match(fort.titre, /^À vérifier/);
    // Résoudre l'alerte « prix à zéro » depuis l'écran
    await page.locator(`#alerte-ctl_prix_invalide_ope_zero`).getByRole('button', { name: 'Résoudre' }).click();
    await page.locator('dialog.modale textarea').fill('Offert volontairement');
    await page.locator('dialog.modale').getByRole('button', { name: 'Résoudre' }).click();
    await page.locator('#alertes-liste').waitFor();
    // Actualiser deux fois : ni doublon, ni réouverture de ce qui est résolu
    for (let i = 0; i < 2; i += 1) { await page.locator('#btn-actualiser-alertes').click(); await page.locator('#alertes-liste').waitFor(); }
    const apres = await ctl();
    assert.equal(apres.length, premier.length);
    assert.equal(apres.find((a) => a.id === 'ctl_prix_invalide_ope_zero').statut, 'resolue');
    assert.deepEqual(erreurs, []);
    await contexte.close();
    assert.equal(JSON.stringify(await adminList('operations')), avantOps);
    assert.equal(JSON.stringify(await adminGet('clients/cli_c')), avantClient);
  });

  it('équipe : ne voit aucun contrôle et le filtre « Contrôle » n\'existe pas', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/alertes', titre: 'Alertes et suivi' });
    await page.locator('#alertes-resume').waitFor();
    assert.equal(await page.getByText('Prix à zéro ou négatif').count(), 0);
    assert.equal(await page.locator('#filtre-source option[value="controle"]').count(), 0);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });
});
