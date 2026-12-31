// =============================================================================
// tests/e2e/ui-fete.test.mjs — Gamification (navigateur 390 px et PC + émulateurs) : « Bravooo <prénom> ! », journée
// bouclée, objectif de la semaine, badges, bouton son, arabe RTL, mouvement réduit, saisie jamais bloquée.
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/ui-fete.test.mjs"
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  SAUTER, playwright, adminSet, viderEmulateurs, semerBase, serveurStatique, ouvrirEcran, controlesMiseEnPage, CAPTURES,
} from './lot-ui-c-outils.mjs';
import { semaineObjectifs } from '../../src/core/objectifs-semaine.js';

let S;
let urlBase;
const ajouter = (jour, n) => new Date(Date.parse(`${jour}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const PC = { width: 1280, height: 800 };

async function semer() {
  S = await semerBase();
  const { uids, now, today, meta } = S;
  await adminSet(`users/${uids.douaa}`, { nom: 'Douaa Benali', email: 'douaa@test.dz', role: 'equipe', membre: 'douaa', actif: true, langue: 'fr', ...meta });
  await adminSet('clients/cli_fete', {
    nom: 'Client Fête', nomRecherche: 'client fete', telephone: '', telKey: '', instagram: '', notes: '', studio: false, archive: false,
    soldeOuvertureDzd: 0, soldeDzd: 0, detteDepuis: null, creditMaxDzd: null, promesse: null, derniereRelance: null, source: 'app', ...meta,
  });
  for (const i of [0, 1]) {
    await adminSet(`operations/ope_fete${i}`, {
      clientId: 'cli_fete', clientNom: 'Client Fête', offreId: null, libelle: `Campagne ${i}`, plateforme: 'meta', comptePubId: null,
      prixDzd: 10000, budgetUsdCents: 2000, tauxAchat: 255, dureeJours: 7, date: today, commandeLe: now, statut: 'lance',
      executePar: 'douaa', enregistrePar: uids.admin, dateExecution: now, jourExecution: ajouter(today, -1), verifiePar: null,
      verifieParUid: null, verifieLe: null, erreur: null, nbErreurs: 0, termineLe: null, stockUsd: true, note: '', source: 'app',
      createdAt: now, createdBy: uids.douaa, updatedAt: now, updatedBy: uids.douaa,
    });
  }
}

const capture = async (page, nom) => { mkdirSync(CAPTURES, { recursive: true }); await page.screenshot({ path: join(CAPTURES, `fete-${nom}.png`) }); };
const fete = (page, niveau) => page.locator(`#fete.fete-niveau-${niveau}`);
/** La saisie n'est jamais bloquée : hors de la carte, le clic atteint la page, pas le voile. */
const horsCarte = (page) => page.evaluate(() => !document.elementFromPoint(innerWidth - 4, innerHeight - 4)?.closest('#fete'));

async function premiereTache(p, viewport) {
  await p.locator('#fin-ouvrir').click();
  await p.locator('#fin-fait-liens_ope_fete0').click();
  await fete(p, 'tache').waitFor();
  await p.waitForTimeout(450);
  assert.match(await p.locator('#fete-bravo').textContent(), /Bravooo .?Douaa.? !/);
  assert.ok(!(await p.locator('#fete').textContent()).includes('Benali'), 'le prénom seulement');
  assert.ok(await horsCarte(p), 'le voile ne doit pas capter les clics');
  await capture(p, `tache-${viewport}`);
}

describe('Gamification (navigateur + émulateurs)', { skip: SAUTER, timeout: 600_000 }, () => {
  let navigateur, serveur;
  before(async () => {
    await viderEmulateurs();
    await semer();
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  it('employé, téléphone : tâche puis journée bouclée, badges, son, Échap', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/', titre: 'Aujourd’hui', ongletAccueil: 'journee' });
    await page.locator('#mon-tableau').waitFor();
    assert.equal(await page.locator('#fete').count(), 0, 'rien à fêter à l’ouverture');
    await premiereTache(page, 'tel');
    assert.match(await page.locator('#fete-badge-nom').textContent(), /Premier pas/);
    await controlesMiseEnPage(page);
    await page.locator('#fete-fermer').click();
    assert.equal(await page.locator('#fete').count(), 0);

    // Décocher puis recocher la même tâche : pas de seconde fête
    await page.locator('#fin-fait-liens_ope_fete0').click();
    await page.locator('#fin-fait-liens_ope_fete0').click();
    assert.equal(await page.locator('#fete').count(), 0);

    await page.locator('#fin-fait-liens_ope_fete1').click();
    await fete(page, 'jour').waitFor();
    await page.waitForTimeout(1200);
    assert.match(await page.locator('#fete').textContent(), /Journée bouclée/);
    assert.doesNotMatch(await page.locator('#fete').textContent(), /\bDA\b|\d/);
    await capture(page, 'jour-tel');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#fete').count(), 0);

    await page.locator('#accueil-onglet-objectifs').click();
    await page.locator('#fete-badges summary').click();
    assert.equal(await page.locator('#fete-grille > li').count(), 7);
    assert.equal(await page.locator('#fete-grille > li[data-obtenu="true"]').count(), 2);
    await page.locator('#fete-son-badges').click();
    assert.equal(await page.evaluate(() => localStorage.getItem('hichem.fete.son')), '0');
    assert.match(await page.locator('#fete-son-badges').textContent(), /Activer le son/);
    await controlesMiseEnPage(page);
    await page.locator('#fete-badges').scrollIntoViewIfNeeded();
    await capture(page, 'badges-tel');
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('employé, PC, arabe et mouvement réduit : carte fixe, RTL, objectif de la semaine', async () => {
    const { uids, today, now } = S;
    const semaine = semaineObjectifs(today).id;
    await adminSet(`objectifsSemaine/${semaine}_${uids.douaa}`, { semaine, uid: uids.douaa, sponsors: 2, encaisseDzd: 0, relances: 0, clients: 0, majPar: uids.admin, majLe: now });
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/', titre: 'Aujourd’hui', viewport: PC, ongletAccueil: 'journee' });
    await fete(page, 'semaine').waitFor();
    await page.waitForTimeout(1800);
    assert.match(await page.locator('#fete').textContent(), /Objectif atteint/);
    await capture(page, 'semaine-pc');
    await page.locator('#fete-fermer').click();

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.locator('#btn-langue').click();
    await page.waitForFunction(() => document.documentElement.dir === 'rtl');
    await page.locator('#fin-ouvrir').click();
    await page.locator('#fin-fait-liens_ope_fete0').click();
    await fete(page, 'tache').waitFor();
    assert.match(await page.locator('#fete-bravo').textContent(), /برافووو .?Douaa.?!/);
    assert.equal(await page.evaluate(() => document.getAnimations().filter((a) => a.effect?.target?.closest('#fete') && a.playState === 'running').length), 0);
    assert.equal(await page.locator('.fete-effets *').count(), 0);
    await controlesMiseEnPage(page);
    await capture(page, 'tache-pc-ar-reduit');
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('hors « Aujourd’hui » : un encaissement est fêté sans montant, et la page « Tester les sons »', async () => {
    const { uids, now, meta } = S;
    // Le test précédent laisse le compte en arabe.
    await adminSet(`users/${uids.douaa}`, { nom: 'Douaa Benali', email: 'douaa@test.dz', role: 'equipe', membre: 'douaa', actif: true, langue: 'fr', ...meta });
    await adminSet('clients/cli_paie', {
      nom: 'Client Paie', nomRecherche: 'client paie', telephone: '', telKey: '', instagram: '', notes: '', studio: false, archive: false,
      soldeOuvertureDzd: 5000, soldeDzd: 5000, detteDepuis: now, creditMaxDzd: null, promesse: null, derniereRelance: null, source: 'app', ...meta,
    });
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/', titre: 'Aujourd’hui', ongletAccueil: 'journee' });
    // Autre appareil (stockage neuf) : les badges gagnés plus tôt reviennent du compte.
    await page.waitForFunction(() => document.querySelector('#fete-grille > li[data-badge="journee-bouclee"]')?.dataset.obtenu === 'true');
    // Sur ce nouvel appareil, l'objectif de la semaine est fêté une fois : on ferme la carte avant de continuer.
    await fete(page, 'semaine').waitFor();
    await page.locator('#fete-fermer').click();
    await page.evaluate(() => { location.hash = '#/clients/cli_paie'; });
    await page.locator('#btn-encaisser').waitFor().catch(async (e) => { await capture(page, 'echec-fiche'); throw e; });
    await page.locator('#btn-encaisser').click();
    await page.locator('dialog[open] input[name="encMontant"]').fill('2000');
    await page.locator('dialog[open]').getByRole('button', { name: /Enregistrer le paiement|سج/ }).click();
    await fete(page, 'tache').waitFor();
    assert.doesNotMatch(await page.locator('#fete').textContent(), /\bDA\b|\d/);
    assert.ok(await horsCarte(page), 'le voile ne doit pas capter les clics');
    await page.locator('#fete-fermer').click();

    await page.evaluate(() => { location.hash = '#/sons'; });
    await page.locator('#son-tache').waitFor();
    for (const id of ['tache', 'jour', 'semaine', 'badge']) await page.locator(`#son-${id}`).click();
    const avant = await page.locator('#sons-bascule').textContent();
    await page.locator('#sons-bascule').click();
    assert.notEqual(await page.locator('#sons-bascule').textContent(), avant);
    await controlesMiseEnPage(page);
    await capture(page, 'sons-tel');
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });
});
