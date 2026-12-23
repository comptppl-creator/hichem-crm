// =============================================================================
// tests/e2e/ui-import-corrections.test.mjs — Corrections d'import par client (D49, ARCHITECTURE §42), vrai navigateur + règles.
//
// Lancement (depuis la racine) :
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/ui-import-corrections.test.mjs"
// Fixtures 100 % synthétiques : tests/fixtures/ancien-corrections.json + corrections-exemple.json (noms inventés).
//
// Parcours (390×844) : champ « Fichier de corrections (facultatif) » → fichier refusé (JSON abîmé) → bon fichier → aperçu avec la
//   section « Corrections » (« client n°k », jamais de nom) → case « inclure les noms » → import réel → soldes imposés, client
//   exclu absent, caisses sans l'argent exclu, rapport enregistré sans nom → rapport texte → relance idempotente → arabe.
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fusionnerReglages } from '../../src/core/constants.js';
import {
  SAUTER, playwright, RACINE, adminSet, adminGet, adminList, creerCompte, viderEmulateurs, definirRegles, jourAlger, serveurStatique,
  nouvellePage, capture, seConnecter, allerA, norm, controlesMiseEnPage,
} from './ui-aide-lot-d.mjs';

const now = Date.now();
const today = jourAlger(now);
const UIDS = {};
const FIX = (nom) => path.join(RACINE, 'tests/fixtures', nom);
const texte = async (page, sel) => norm(await page.locator(sel).textContent());

async function semer() {
  UIDS.admin = await creerCompte('admin@test.dz');
  const meta = { createdAt: now, createdBy: UIDS.admin, updatedAt: now, updatedBy: UIDS.admin };
  await adminSet(`users/${UIDS.admin}`, { nom: 'Hichem', email: 'admin@test.dz', role: 'admin', membre: 'dirigeant', actif: true, langue: 'fr', ...meta });
  await adminSet('settings/general', { ...fusionnerReglages({ caisses: { depuis: `${today.slice(0, 7)}-01`, liquideDzd: 0, baridimobDzd: 0, usdtCents: 0 } }), updatedAt: now, updatedBy: UIDS.admin });
}

describe('Corrections d\'import (navigateur + émulateurs)', { skip: SAUTER, timeout: 900_000 }, () => {
  let navigateur, serveur, base;
  before(async () => {
    await viderEmulateurs();
    await definirRegles(null);
    await semer();
    serveur = await serveurStatique();
    base = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => {
    try { await definirRegles(null); } catch { /* ignoré */ }
    await navigateur?.close();
    serveur?.close();
  });

  it('admin : fichier de corrections refusé, aperçu masqué, import réel, relance idempotente, arabe', async () => {
    const { page, contexte, erreurs, aller } = await nouvellePage(navigateur, base, { width: 390, height: 844 });
    await aller('#/reglages/import');
    await seConnecter(page, 'admin@test.dz');
    await page.locator('#import-choix').waitFor();
    assert.equal(await page.locator('[name="fichier-corrections"]').count(), 1);
    await controlesMiseEnPage(page);
    await capture(page, 'import-corrections-1-choix');

    // ----- fichier de corrections abîmé : refusé, l'import ne démarre pas -----
    await page.locator('[name="fichier-corrections"]').setInputFiles({ name: 'abime.json', mimeType: 'application/json', buffer: Buffer.from('{pas du json') });
    await page.waitForFunction(() => /refusé/.test(document.querySelector('#import-corrections-etat')?.textContent ?? ''));
    assert.match(await texte(page, '#import-corrections-etat'), /pas un JSON valide/);
    await page.locator('[name="fichier"]').setInputFiles(FIX('ancien-corrections.json'));
    await page.locator('#import-erreur').waitFor();
    assert.match(await texte(page, '#import-erreur-texte'), /Fichier de corrections refusé/);
    assert.equal((await adminList('clients')).length, 0);

    // ----- bon fichier -----
    await page.locator('#import-choix').waitFor();
    await page.locator('[name="fichier-corrections"]').setInputFiles(FIX('corrections-exemple.json'));
    await page.waitForFunction(() => /lues/.test(document.querySelector('#import-corrections-etat')?.textContent ?? ''));
    assert.match(await texte(page, '#import-corrections-etat'), /Corrections lues : 6 ligne\(s\) dans « corrections-exemple\.json »/);
    await page.locator('[name="fichier"]').setInputFiles(FIX('ancien-corrections.json'));
    await page.locator('#import-corrections').waitFor();
    const carte = await texte(page, '#import-corrections');
    assert.match(carte, /4 appliquée\(s\), 0 confirmée\(s\), 2 non appliquée\(s\)/);
    assert.match(await texte(page, '#import-corrections-lignes'), /client n°1 — dette à zéro : ancien solde 30\s000\sDA → solde imposé 0\sDA \(écart -30\s000\sDA\) — appliquée/);
    assert.match(await texte(page, '#import-corrections-lignes'), /client n°4 — solde final imposé : correction non appliquée : plusieurs clients portent ce nom/);
    assert.match(await texte(page, '#import-corrections-lignes'), /client n°5 — client exclu : correction non appliquée : client introuvable/);
    assert.match(await texte(page, '#import-corrections-totaux'), /Reste à encaisser : avant 52\s000\sDA \(5 clients\) → après 15\s345\sDA \(3 clients\)/);
    assert.match(await texte(page, '#import-corrections-totaux'), /Effet sur les caisses/);
    for (const nom of ['Zinnia', 'Mimosa', 'Tulipe', 'Lilas', 'remise de test', 'dette imposée']) assert.ok(!carte.includes(nom), `nom visible par défaut : ${nom}`);
    await controlesMiseEnPage(page);
    await capture(page, 'import-corrections-2-apercu');

    // ----- case « inclure les noms (local seulement) » -----
    await page.locator('[name="noms-corrections"]').selectOption('oui');
    assert.match(await texte(page, '#import-corrections-lignes'), /client n°1 \(atelier zinnia\)/);
    assert.match(await texte(page, '#import-corrections-lignes'), /note : dette imposée pour le test/);
    await page.locator('[name="noms-corrections"]').selectOption('non');
    assert.ok(!(await texte(page, '#import-corrections-lignes')).includes('Zinnia'));
    assert.equal((await adminList('clients')).length, 0, 'l\'aperçu n\'écrit rien');

    // ----- import réel -----
    await page.locator('#btn-importer').click();
    await page.locator('dialog.modale').getByRole('button', { name: 'Importer' }).click();
    await page.locator('#import-succes').waitFor();
    assert.equal(await page.locator('#import-avertissement').count(), 0);
    assert.equal((await adminGet('clients/cl_zinnia')).soldeDzd, 0);
    assert.equal((await adminGet('clients/cl_lilas')).soldeDzd, 0);
    assert.equal((await adminGet('clients/cl_tulipe')).soldeDzd, 12345);
    assert.equal((await adminGet('clients/cl_pivoine1')).soldeDzd, 1000, 'ambigu : rien corrigé');
    assert.equal(await adminGet('clients/cl_mimosa'), null, 'client exclu non écrit');
    assert.equal((await adminList('operations')).some((o) => o.clientId === 'cl_mimosa'), false);
    assert.equal((await adminList('encaissements')).some((o) => o.clientId === 'cl_mimosa'), false);
    assert.equal((await adminGet('encaissements/pay_l1')).montantDzd, 5000, 'le paiement réel de l\'avance effacée reste');
    const caisses = (await adminGet('settings/general')).caisses;
    assert.deepEqual([caisses.liquideDzd, caisses.baridimobDzd, caisses.usdtCents], [5000, 0, -12500], 'sans l\'argent du client exclu');
    const imp = (await adminList('imports')).find((i) => i.etat === 'termine');
    assert.equal(imp.rapport.corrections.lignes.length, 6);
    assert.deepEqual(imp.rapport.corrections.exclus.clients, 1);
    const persiste = JSON.stringify(imp.rapport.corrections);
    for (const nom of ['Zinnia', 'Mimosa', 'Tulipe', 'Lilas', 'remise de test']) assert.ok(!persiste.includes(nom), `nom dans le rapport enregistré : ${nom}`);
    assert.ok(await page.locator('#import-corrections').count());
    await capture(page, 'import-corrections-3-succes');

    // ----- rapport texte : masqué par défaut -----
    const [rapport] = await Promise.all([page.waitForEvent('download'), page.locator('#btn-rapport').click()]);
    const txt = await fs.readFile(await rapport.path(), 'utf8');
    assert.match(txt, /Corrections par client \(corrections-exemple\.json\)/);
    assert.match(txt, /client n°3 — client exclu/);
    for (const nom of ['Zinnia', 'Mimosa', 'remise de test']) assert.ok(!txt.slice(txt.indexOf('Corrections par client')).split('\n\n')[0].includes(nom), `nom dans le rapport texte : ${nom}`);

    // ----- relance idempotente : mêmes documents, soldes inchangés -----
    const avant = { cl: (await adminList('clients')).length, op: (await adminList('operations')).length, enc: (await adminList('encaissements')).length };
    await page.locator('#btn-relancer-import').click();
    await page.locator('#import-succes').waitFor();
    assert.deepEqual({ cl: (await adminList('clients')).length, op: (await adminList('operations')).length, enc: (await adminList('encaissements')).length }, avant);
    assert.equal((await adminGet('clients/cl_tulipe')).soldeDzd, 12345);
    assert.equal((await adminGet('clients/cl_zinnia')).soldeDzd, 0);
    assert.deepEqual(erreurs, [], `erreurs JavaScript : ${erreurs.join(' | ')}`);

    // ----- arabe -----
    await page.evaluate(() => { location.hash = '#/reglages'; });
    await allerA(page, '#/reglages/import', 'Importer mes anciennes données');
    await page.locator('#btn-langue').click();
    await page.waitForFunction(() => document.documentElement.dir === 'rtl');
    await page.locator('#import-choix').waitFor();
    await page.locator('[name="fichier-corrections"]').setInputFiles(FIX('corrections-exemple.json'));
    await page.waitForFunction(() => /\d/.test(document.querySelector('#import-corrections-etat')?.textContent ?? ''));
    await page.locator('[name="fichier"]').setInputFiles(FIX('ancien-corrections.json'));
    await page.locator('#import-corrections').waitFor();
    assert.match(await texte(page, '#import-corrections-lignes'), /زبون رقم 1/);
    await controlesMiseEnPage(page);
    await capture(page, 'import-corrections-4-arabe');
    await page.locator('#btn-langue').click();
    await page.waitForFunction(() => document.documentElement.dir === 'ltr');
    for (let i = 0; i < 50 && (await adminGet(`users/${UIDS.admin}`)).langue !== 'fr'; i += 1) await new Promise((r) => setTimeout(r, 100));
    await contexte.close();
  });
});
