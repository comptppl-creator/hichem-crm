// =============================================================================
// tests/e2e/ui-import-studio.test.mjs — Import studio (D48, ARCHITECTURE §41) dans un vrai navigateur, avec les vraies règles.
//
// Lancement (depuis la racine) :
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/ui-import-studio.test.mjs"
// Fixture 100 % synthétique : tests/fixtures/ancien-studio.json (aucune donnée réelle).
//
// Parcours (téléphone 390×844) : choix du départ comptable → aperçu (compteurs lus / créés / ignorés / conflits / refusés,
//   chevauchements, argent ancien / nouveau) → import réel sous les règles → documents studio écrits (ids imp_rdv_ / imp_sht_,
//   index des jours) → rapport texte sans nom de client → relance idempotente → un RDV modifié à la main n'est PAS écrasé
//   (conflit compté) → option « dette des terminés non soldés » → arabe → équipe refusée.
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fusionnerReglages } from '../../src/core/constants.js';
import { preparerImport } from '../../src/import/index.js';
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
  UIDS.douaa = await creerCompte('douaa@test.dz');
  const meta = { createdAt: now, createdBy: UIDS.admin, updatedAt: now, updatedBy: UIDS.admin };
  await adminSet(`users/${UIDS.admin}`, { nom: 'Hichem', email: 'admin@test.dz', role: 'admin', membre: 'dirigeant', actif: true, langue: 'fr', ...meta });
  await adminSet(`users/${UIDS.douaa}`, { nom: 'Douaa', email: 'douaa@test.dz', role: 'equipe', membre: 'douaa', actif: true, langue: 'fr', ...meta });
  await adminSet('settings/general', { ...fusionnerReglages({ caisses: { depuis: `${today.slice(0, 7)}-01`, liquideDzd: 0, baridimobDzd: 0, usdtCents: 0 } }), updatedAt: now, updatedBy: UIDS.admin });
}

describe('Import studio (navigateur + émulateurs)', { skip: SAUTER, timeout: 900_000 }, () => {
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

  it('admin : aperçu studio, import réel, rapport sans nom de client, relance idempotente, conflit non écrasé, option dette, arabe', async () => {
    const { page, contexte, erreurs, aller } = await nouvellePage(navigateur, base, { width: 390, height: 844 });
    await aller('#/reglages/import');
    await seConnecter(page, 'admin@test.dz');
    await page.getByRole('heading', { level: 1, name: 'Importer mes anciennes données' }).waitFor();
    await page.locator('#import-choix').waitFor();
    // champs « départ comptable » et option dette (valeurs par défaut : 2027-01-01, non)
    assert.equal(await page.locator('[name="depuis-studio"]').inputValue(), '2027-01-01');
    assert.equal(await page.locator('[name="dette-studio"]').inputValue(), 'non');
    await controlesMiseEnPage(page);
    await capture(page, 'import-studio-1-choix');

    const plan = preparerImport(await fs.readFile(FIX('ancien-studio.json'), 'utf8'), { nomFichier: 'ancien-studio.json', now, uid: UIDS.admin });
    await page.locator('input[name="fichier"]').setInputFiles(FIX('ancien-studio.json'));
    await page.locator('#import-studio').waitFor();

    // ----- aperçu : compteurs par catégorie -----
    assert.match(await texte(page, '#import-studio-rdv'), /13 lus · 9 créés · 0 ignorés \(déjà présents\) · 0 conflits · 4 refusés/);
    assert.match(await texte(page, '#import-studio-shootings'), /6 lus · 4 créés · 0 ignorés \(déjà présents\) · 0 conflits · 2 refusés/);
    assert.match(await texte(page, '#import-studio-reglages'), /1 lus · 1 créés/);
    assert.match(await texte(page, '#import-studio-jours'), /6 créés/);
    assert.match(await texte(page, '#import-studio-rdv-refuses'), /date illisible : 1/);
    assert.match(await texte(page, '#import-studio-chevauchements'), /1 chevauchement/);
    assert.match(await texte(page, '#import-studio-non-soldes'), /3 rendez-vous.*Dette créée par l’import : 5\s000\sDA/);
    assert.match(await texte(page, '#import-studio-argent-verse_total'), /ancien 31\s000\sDA · nouveau 31\s000\sDA · identique/);
    assert.match(await texte(page, '#import-studio-argent-prix_rdv'), /expliqué par les fiches refusées/);
    assert.equal(await page.locator('#import-studio-historique').count(), 1);
    await controlesMiseEnPage(page);
    await capture(page, 'import-studio-2-apercu');
    assert.equal((await adminList('rdvStudio')).length, 0, 'l’aperçu n’écrit rien');

    // ----- import réel -----
    await page.locator('#btn-importer').click();
    await page.locator('dialog.modale').getByRole('button', { name: 'Importer' }).click();
    await page.locator('#import-succes').waitFor();
    assert.equal(await page.locator('#import-avertissement').count(), 0, 'recalcul des soldes réussi');
    const rdv = await adminList('rdvStudio');
    assert.deepEqual(rdv.map((d) => d.id).sort(), plan.collections.rdvStudio.map((d) => d.id).sort());
    assert.equal((await adminList('shootingsStudio')).length, 4);
    assert.equal((await adminList('rdvStudioJours')).length, 6);
    assert.equal((await adminGet('studioReglages/general')).ouverture, '08:30');
    const f1 = await adminGet('rdvStudio/imp_rdv_stu_f1');
    assert.deepEqual([f1.importe, f1.chevauche, f1.statut, f1.venteId, f1.source], [true, true, 'confirme', null, 'import']);
    assert.deepEqual(Object.keys((await adminGet('rdvStudioJours/2027-01-05')).creneaux).sort(), ['imp_rdv_stu_f1', 'imp_rdv_stu_f2']);
    assert.equal((await adminGet('rdvStudio/imp_rdv_stu_t1')).venteId, 'ven_stu_t1_0');
    assert.equal((await adminGet('ventes/ven_stu_t3_reste')).prixDzd, 5000);
    assert.equal((await adminGet('clients/client_s2')).soldeDzd, 10000, 'dette = ancien solde 5 000 + reste du terminé 5 000');
    assert.equal(await adminGet('ventes/ven_stu_f1_0'), null, 'acompte D20 : aucune vente');
    assert.equal((await adminGet('encaissements/enc_stu_f1_0')).montantDzd, 3000);
    const imp = (await adminList('imports')).find((i) => i.etat === 'termine');
    assert.equal(imp.studio.rdv.crees, 9);
    assert.match(await texte(page, '#import-studio'), /9 créés/);
    await capture(page, 'import-studio-3-succes');

    // ----- rapport texte : compteurs, aucun nom de client -----
    const [rapport] = await Promise.all([page.waitForEvent('download'), page.locator('#btn-rapport').click()]);
    const txt = await fs.readFile(await rapport.path(), 'utf8');
    assert.match(txt, /Studio — Nouveau départ comptable/);
    assert.match(txt, /Rendez-vous : 13 lus · 9 créés/);
    assert.match(txt, /Versements \(encaissements\) : 12 lus · 11 créés/);
    assert.match(txt, /Argent du studio/);
    const studioTxt = txt.slice(txt.indexOf('Studio —'));
    for (const nom of ['Mirabelle', 'Zinnia', 'Lune']) assert.ok(!studioTxt.includes(nom), `nom de client dans le rapport : ${nom}`);

    // ----- relance idempotente : rien de plus, tout « ignoré » -----
    const avant = { rdv: (await adminList('rdvStudio')).length, ven: (await adminList('ventes')).length, enc: (await adminList('encaissements')).length };
    await page.locator('#btn-relancer-import').click();
    await page.locator('#import-succes').waitFor();
    assert.equal((await adminList('rdvStudio')).length, avant.rdv);
    assert.equal((await adminList('ventes')).length, avant.ven);
    assert.equal((await adminList('encaissements')).length, avant.enc);
    assert.equal((await adminGet('clients/client_s2')).soldeDzd, 10000, 'dette non doublée');
    const imp2 = (await adminList('imports')).filter((i) => i.etat === 'termine').sort((a, b) => b.createdAt - a.createdAt)[0];
    assert.equal(imp2.studio.rdv.crees, 0);
    assert.equal(imp2.studio.rdv.ignores, 9);
    assert.equal(imp2.studio.rdv.conflits, 0);

    // ----- un RDV modifié à la main n'est PAS écrasé : conflit compté dans l'aperçu et au résultat -----
    const t1 = await adminGet('rdvStudio/imp_rdv_stu_t1');
    await adminSet('rdvStudio/imp_rdv_stu_t1', { ...t1, note: 'corrigé à la main' });
    await page.evaluate(() => { location.hash = '#/reglages'; });
    await allerA(page, '#/reglages/import', 'Importer mes anciennes données');
    await page.locator('input[name="fichier"]').setInputFiles(FIX('ancien-studio.json'));
    await page.locator('#import-studio').waitFor();
    assert.match(await texte(page, '#import-studio-rdv'), /0 créés · 8 ignorés \(déjà présents\) · 1 conflits · 4 refusés/);
    assert.match(await texte(page, '#import-studio-rdv-conflits'), /imp_rdv_stu_t1/);
    await capture(page, 'import-studio-4-conflit');
    await page.locator('#btn-importer').click();
    await page.locator('dialog.modale').getByRole('button', { name: 'Importer' }).click();
    await page.locator('#import-succes').waitFor();
    assert.equal((await adminGet('rdvStudio/imp_rdv_stu_t1')).note, 'corrigé à la main', 'jamais écrasé');
    assert.match(await texte(page, '#import-studio'), /1 conflits/);

    // ----- option dette + départ comptable choisis -----
    await page.evaluate(() => { location.hash = '#/reglages'; });
    await allerA(page, '#/reglages/import', 'Importer mes anciennes données');
    await page.locator('[name="dette-studio"]').selectOption('oui');
    await page.locator('input[name="fichier"]').setInputFiles(FIX('ancien-studio.json'));
    await page.locator('#import-studio').waitFor();
    assert.match(await texte(page, '#import-studio-non-soldes'), /Dette créée par l’import : 11\s500\sDA/);
    assert.match(await texte(page, '#import-studio-ventes'), /2 créés/, 'ventes du reste de t2 et nf');
    await page.locator('#btn-annuler-import').click();
    await page.locator('#import-choix').waitFor();
    assert.deepEqual(erreurs, [], `erreurs JavaScript : ${erreurs.join(' | ')}`);

    // ----- arabe (la langue recharge l'écran : choisir le fichier ensuite) -----
    await page.locator('#btn-langue').click();
    await page.waitForFunction(() => document.documentElement.dir === 'rtl');
    await page.locator('#import-choix').waitFor();
    await page.locator('input[name="fichier"]').setInputFiles(FIX('ancien-studio.json'));
    await page.locator('#import-studio').waitFor();
    assert.match(await texte(page, '#import-studio'), /مقروء/);
    await controlesMiseEnPage(page);
    await capture(page, 'import-studio-5-arabe');
    await page.locator('#btn-langue').click();
    await page.waitForFunction(() => document.documentElement.dir === 'ltr');
    for (let i = 0; i < 50 && (await adminGet(`users/${UIDS.admin}`)).langue !== 'fr'; i += 1) await new Promise((r) => setTimeout(r, 100));
    await contexte.close();
  });

  it('équipe : écran d’import refusé, rien d’écrit', async () => {
    const { page, contexte, aller } = await nouvellePage(navigateur, base, { width: 390, height: 844 });
    await aller('#/reglages/import');
    await seConnecter(page, 'douaa@test.dz');
    await page.waitForTimeout(800);
    assert.equal(await page.locator('#import-studio, #btn-importer').count(), 0);
    await contexte.close();
  });
});
