// =============================================================================
// tests/e2e/ui-fin-de-journee.test.mjs — « Fin de journée » (D41) : navigateur 390 px + émulateurs.
//   Employé (Douaa) : « Terminer ma journée », Fait / Reporté (raison), enregistrement, badge « reportée hier », arabe ;
//   admin : récap d'une ligne par personne, détail au toucher, jour choisi, « bilan non fait ».
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/ui-fin-de-journee.test.mjs"
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  SAUTER, playwright, adminSet, adminGet, viderEmulateurs, semerBase, serveurStatique, ouvrirEcran, controlesMiseEnPage,
} from './lot-ui-c-outils.mjs';

let S;
let urlBase;
const ajouter = (jour, n) => new Date(Date.parse(`${jour}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

async function semer() {
  S = await semerBase();
  const { uids, now, today, meta } = S;
  await adminSet('clients/cli_fin', { nom: 'Client Fin', nomRecherche: 'client fin', telephone: '', telKey: '', instagram: '', notes: '', studio: false, archive: false,
    soldeOuvertureDzd: 0, soldeDzd: 0, detteDepuis: null, creditMaxDzd: null, promesse: null, derniereRelance: null, source: 'app', ...meta });
  const op = (id, extra) => adminSet(`operations/${id}`, {
    clientId: 'cli_fin', clientNom: 'Client Fin', offreId: null, libelle: 'Pack', plateforme: 'autre', comptePubId: null,
    prixDzd: 10000, budgetUsdCents: 2000, tauxAchat: 255, dureeJours: 7, date: today, commandeLe: now, statut: 'lance',
    executePar: 'douaa', enregistrePar: uids.admin, dateExecution: now, jourExecution: ajouter(today, -6), verifiePar: null,
    verifieParUid: null, verifieLe: null, erreur: null, nbErreurs: 0, termineLe: null, stockUsd: true, note: '', source: 'app',
    createdAt: now, createdBy: uids.admin, updatedAt: now, updatedBy: uids.admin, ...extra,
  });
  await op('ope_fin0', { libelle: 'Fin zéro' });
  await op('ope_fin2', { libelle: 'Fin deux', jourExecution: ajouter(today, -4) });
  await op('ope_lien0', { libelle: 'Campagne lien', plateforme: 'meta', jourExecution: ajouter(today, -1) });
  // Une collègue sans bilan, et le bilan de HIER de Douaa : « Fin deux » reportée.
  await adminSet('users/uid_ryma_sans_bilan', { nom: 'Ryma', email: 'ryma@test.dz', role: 'equipe', membre: 'ryma', actif: true, langue: 'fr', ...meta });
  const hier = ajouter(today, -1);
  await adminSet(`bilansJour/${uids.douaa}_${hier}`, { uid: uids.douaa, nom: 'Douaa', jour: hier,
    lignes: 'fins:ope_fin2~reporte~Client Fin — Fin deux~Client injoignable\nfins:ope_fin0~fait~Client Fin — Fin zéro~\n', majLe: now });
}

describe('Fin de journée (navigateur + émulateurs)', { skip: SAUTER, timeout: 600_000 }, () => {
  let navigateur, serveur;
  before(async () => {
    await viderEmulateurs();
    await semer();
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  it('employé : badge « reportée hier », Fait / Reporté + raison, enregistrement, badge « fait », arabe', async () => {
    const { uids, today } = S;
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/', titre: 'Aujourd’hui', ongletAccueil: 'journee' });
    await page.locator('#mon-tableau').waitFor();
    // Reportée hier : la ligne « Fin deux » porte le badge et la raison
    const fins = await page.locator('#tableau-fins').textContent();
    assert.ok(fins.includes('Reportée hier') && fins.includes('Client injoignable'), fins);
    assert.equal(await page.locator('#tableau-fins .badge', { hasText: 'Reportée hier' }).count(), 1);

    await page.locator('#fin-ouvrir').click();
    await page.locator('#fin-panneau').waitFor();
    assert.equal(await page.locator('#fin-liste-liste ul.liste > li').count(), 3);
    assert.match(await page.locator('#fin-compteur').textContent(), /0 fait.*0 reporté.*3 non traité/);
    await page.locator('#fin-fait-fins_ope_fin0').click();
    await page.locator('#fin-reporte-fins_ope_fin2').click();
    await page.locator('#fin-raison-fins_ope_fin2').fill('Attendre le client');
    assert.match(await page.locator('#fin-compteur').textContent(), /1 fait.*1 reporté.*1 non traité/);
    assert.equal(await page.locator('#fin-fait-fins_ope_fin0').getAttribute('aria-pressed'), 'true');
    await controlesMiseEnPage(page);
    await page.locator('#fin-enregistrer').click();
    await page.locator('#mon-tableau').waitFor();
    await page.locator('.toast', { hasText: 'Bilan enregistré' }).waitFor();

    const doc = await adminGet(`bilansJour/${uids.douaa}_${today}`);
    assert.ok(doc, 'bilan écrit');
    const lignes = (doc.lignes?.stringValue ?? doc.lignes).split('\n').filter(Boolean);
    assert.equal(lignes.length, 3);
    assert.ok(lignes.some((l) => l.startsWith('fins:ope_fin0~fait~')));
    assert.ok(lignes.some((l) => l.startsWith('fins:ope_fin2~reporte~') && l.endsWith('~Attendre le client')));
    assert.ok(lignes.some((l) => l.startsWith('liens:ope_lien0~non_traite~')));
    // Après rechargement : « Fait aujourd'hui » sur la ligne, bilan déjà là
    await page.locator('#tableau-fins .badge', { hasText: 'Fait aujourd’hui' }).waitFor();
    assert.equal(await page.locator('#tableau-fins .badge', { hasText: 'Fait aujourd’hui' }).count(), 1);
    await page.locator('#fin-ouvrir').click();
    await page.locator('#fin-deja').waitFor();
    assert.equal(await page.locator('#fin-raison-fins_ope_fin2').inputValue(), 'Attendre le client');

    // Arabe : mêmes éléments, RTL, pas de défilement horizontal
    await page.locator('#btn-langue').click();
    await page.waitForFunction(() => document.documentElement.dir === 'rtl');
    await page.locator('#fin-ouvrir, #fin-panneau').first().waitFor();
    assert.ok((await page.locator('.fin-bloc').textContent()).includes('تم') || (await page.locator('.fin-bloc').textContent()).includes('إنهاء'));
    await controlesMiseEnPage(page);
    await page.locator('#btn-langue').click();
    await page.waitForFunction(() => document.documentElement.dir !== 'rtl');
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('admin : une ligne par personne, détail au toucher, jour choisi, « bilan non fait », pas de bouton employé', async () => {
    const { today } = S;
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/', titre: 'Aujourd’hui', ongletAccueil: 'journee' });
    await page.locator('#fin-journee-admin').waitFor();
    assert.equal(await page.locator('#fin-ouvrir').count(), 0);
    await page.locator('#fin-personne-' + S.uids.douaa).waitFor();
    assert.match(await page.locator('#fin-personne-' + S.uids.douaa).textContent(), /Douaa : 1 fait, 1 reporté, 1 non traité/);
    assert.match(await page.locator('#fin-journee-admin').textContent(), /Ryma : bilan non fait/);
    await page.locator('#fin-personne-' + S.uids.douaa).click();
    const detail = await page.locator('#fin-detail-' + S.uids.douaa).textContent();
    assert.ok(detail.includes('Fin deux') && detail.includes('Attendre le client') && detail.includes('Non traité'), detail);
    await controlesMiseEnPage(page);
    // Hier : la ligne de Douaa vient du document de hier ; plus de « bilan non fait »
    await page.locator('#fin-jour').selectOption(ajouter(today, -1));
    await page.locator('#fin-recap :text("Douaa : 1 fait, 1 reporté")').waitFor();
    assert.ok(!(await page.locator('#fin-journee-admin').textContent()).includes('bilan non fait'));
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });
});
