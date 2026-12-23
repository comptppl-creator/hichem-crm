// =============================================================================
// tests/e2e/ui-par-page.test.mjs — D45 : « Suivi par page » (navigateur + émulateurs). Noms et montants INVENTÉS.
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/ui-par-page.test.mjs"
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  SAUTER, playwright, adminSet, adminGet, adminList, viderEmulateurs, semerBase, serveurStatique, ouvrirEcran, controlesMiseEnPage,
} from './lot-ui-c-outils.mjs';

let S;
let urlBase;
const dlg = (page) => page.locator('dialog.modale').last();
const chiffres = (s) => s.replace(/[\s\u00a0\u202f]/g, '');
const entier = (s) => Number((chiffres(s).match(/-?\d+/) ?? ['NaN'])[0]);
async function terminer(page, titre) {
  const quand = page.getByRole('button', { name: 'Enregistrer quand même' });
  const h = page.getByRole('heading', { level: 1, name: titre });
  await Promise.race([quand.waitFor({ timeout: 15_000 }), h.waitFor({ timeout: 15_000 })]).catch(() => null);
  if (await quand.isVisible().catch(() => false)) await quand.click();
  await h.waitFor();
}

describe('Suivi par page (navigateur + émulateurs)', { skip: SAUTER, timeout: 600_000 }, () => {
  let navigateur, serveur;
  before(async () => {
    await viderEmulateurs();
    S = await semerBase();
    const { meta, uids, now, today } = S;
    const pg = (plateforme, pageId, nom, principale = false) => ({ plateforme, pageId, nom, lien: '', principale });
    const client = (id, nom, pages) => adminSet(`clients/${id}`, {
      nom, nomRecherche: nom.toLowerCase(), telephone: '', telKey: '', instagram: '', notes: '', studio: false, archive: false,
      soldeOuvertureDzd: 0, soldeDzd: 0, detteDepuis: null, creditMaxDzd: null, promesse: null, derniereRelance: null, source: 'app',
      ...(pages ? { pages } : {}), ...meta });
    await client('cli_deux', 'Boutique Deux', [pg('facebook', 'pgA', 'Page Alpha', true), pg('instagram', 'pgB', '<b>Page Beta</b>')]);
    await client('cli_une', 'Café Une', [pg('facebook', 'pgU', 'Page Unique', true)]);
    await client('cli_zero', 'Atelier Zéro', null);
    const op = (id, clientId, clientNom, o = {}) => adminSet(`operations/${id}`, {
      clientId, clientNom, offreId: null, libelle: 'Pack', plateforme: 'meta', comptePubId: null,
      prixDzd: 10000, budgetUsdCents: 10000, tauxAchat: 255, dureeJours: 7, date: today, commandeLe: now - 3_600_000, statut: 'termine',
      executePar: 'douaa', enregistrePar: uids.admin, dateExecution: now - 3_600_000, jourExecution: today, verifiePar: 'ryma',
      verifieParUid: uids.admin, verifieLe: now - 1000, erreur: null, nbErreurs: 0, termineLe: now - 500, stockUsd: true, note: '', source: 'app',
      createdAt: now - 3_600_000, createdBy: uids.admin, updatedAt: now, updatedBy: uids.admin, ...o });
    await op('ope_a', 'cli_deux', 'Boutique Deux', { prixDzd: 20000, budgetUsdCents: 7000, pageId: 'pgA', createdAt: now });
    await op('ope_b', 'cli_deux', 'Boutique Deux', { prixDzd: 6000, budgetUsdCents: 2200, pageId: 'pgB', createdAt: now - 1000 });
    await op('ope_old', 'cli_deux', 'Boutique Deux', { prixDzd: 3600, budgetUsdCents: 1450, createdAt: now - 2000 });      // ancien : sans page
    await op('ope_une', 'cli_une', 'Café Une', { prixDzd: 4000, budgetUsdCents: 1000, pageId: 'pgU' });
    const enc = (id, clientId, clientNom, montantDzd, o = {}) => adminSet(`encaissements/${id}`, {
      clientId, clientNom, date: today, caisse: 'liquide', montantDzd, montantUsdCents: 0, operationId: null, note: '', source: 'app',
      createdAt: now, createdBy: uids.admin, updatedAt: now, updatedBy: uids.admin, ...o });
    await enc('enc_a', 'cli_deux', 'Boutique Deux', 5000, { pageId: 'pgA' });
    await enc('enc_n', 'cli_deux', 'Boutique Deux', 2000);
    await adminSet('clients/cli_deux', { ...(await adminGet('clients/cli_deux')), soldeDzd: 29600 - 7000 });
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  it('onglet « Par page » (390 px) : cartes, chiffres réels, puces, total, XSS inoffensif, « sans page », aucun écrit', async () => {
    const avant = JSON.stringify(await adminList('operations'));
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/clients/cli_deux', titre: 'Fiche client' });
    await page.locator('#onglet-parpage').click();
    await page.locator('#pp-page-0').waitFor();
    await page.locator('#pp-interne').waitFor();
    assert.equal(await page.locator('#pp-mois').inputValue(), S.today.slice(0, 7), 'mois courant par défaut');
    assert.equal((await page.locator('#pp-page-0-nb').textContent()).includes('1'), true);
    assert.ok(chiffres(await page.locator('#pp-page-0-depense').textContent()).includes('20000'), 'dépensé A = 20 000 DA réels');
    assert.ok(chiffres(await page.locator('#pp-page-0-depense').textContent()).includes('70'), 'USD réel A');
    assert.ok(chiffres(await page.locator('#pp-page-1-depense').textContent()).includes('6000'));
    assert.ok(chiffres(await page.locator('#pp-sans-page-depense').textContent()).includes('3600'));
    assert.ok(chiffres(await page.locator('#pp-total-depense').textContent()).includes('29600'));
    const resteA = entier(await page.locator('#pp-page-0-reste').textContent());
    assert.ok(resteA > 13000 && resteA < 15000, `reste dû A = 15 000 − part des non affectés (${resteA})`);
    // payé du mois A ≥ 5000 (affecté) + part du pool
    assert.ok(entier(await page.locator('#pp-page-0-paye').textContent()) >= 5000);
    await page.locator('#pp-aide-repartition').waitFor();
    // page au nom piégé : texte brut, pas de balise
    assert.equal(await page.locator('#pp-page-1 b').count(), 0);
    assert.ok((await page.locator('#pp-page-1').textContent()).includes('<b>Page Beta</b>'));
    await controlesMiseEnPage(page);
    // puces : une seule page
    await page.locator('#pp-puce-1').click();
    assert.equal(await page.locator('#pp-page-0').count(), 1);
    assert.equal(await page.locator('#pp-sans-page').count(), 0);
    await page.locator('#pp-puce-0').click();
    // autre mois : rien dépensé, mais total présent
    const autre = await page.locator('#pp-mois option').nth(3).getAttribute('value');
    await page.locator('#pp-mois').selectOption(autre);
    assert.equal((await page.locator('#pp-total-nb').textContent()).includes('0'), true);
    assert.deepEqual(erreurs, []);
    await contexte.close();
    assert.equal(JSON.stringify(await adminList('operations')), avant, 'lecture seule : aucune opération modifiée');
    assert.equal((await adminGet('encaissements/enc_n')).pageId, undefined, 'le non affecté n\'est jamais écrit');
  });

  it('client sans page : onglet absent ; une seule page : onglet présent', async () => {
    let r = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/clients/cli_zero', titre: 'Fiche client' });
    await r.page.locator('#onglet-paiements').waitFor();
    assert.equal(await r.page.locator('#onglet-parpage').count(), 0);
    await r.contexte.close();
    r = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/clients/cli_une', titre: 'Fiche client' });
    await r.page.locator('#onglet-parpage').click();
    await r.page.locator('#pp-page-0').waitFor();
    await r.contexte.close();
  });

  it('rattacher un ancien sponsor fermé à une page (équipe) : n\'écrit que pageId ; filtre Page des Sponsors', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/clients/cli_deux', titre: 'Fiche client' });
    await page.locator('#onglet-sponsors').click();
    await page.locator('#fsp-ope_old').waitFor();
    await page.locator('#fsp-page').selectOption({ label: 'Sans page' });
    await page.locator('#fsp-ope_old').waitFor();
    await page.waitForFunction(() => !document.querySelector('#fsp-ope_a'));
    await page.locator('#fsp-page').selectOption('');
    await page.locator('#fsp-ope_old .carte-res-lien').click();
    await page.locator('#btn-rattacher-page').click();
    assert.ok((await dlg(page).locator('#champ-page-modif').boundingBox()).height >= 47.5);
    await dlg(page).locator('#champ-page-modif').selectOption('instagram:pgB');
    await dlg(page).getByRole('button', { name: 'Enregistrer la page' }).click();
    const apres = await (async () => { for (let i = 0; i < 60; i += 1) { const o = await adminGet('operations/ope_old'); if (o.pageId) return o; await new Promise((r) => setTimeout(r, 100)); } throw new Error('pageId non écrit'); })();
    assert.equal(apres.pageId, 'instagram:pgB', 'D47 : clé plateforme:pageId');
    assert.equal(apres.prixDzd, 3600); assert.equal(apres.statut, 'termine');
    assert.equal((await adminGet('clients/cli_deux')).soldeDzd, 29600 - 7000, 'aucune dette touchée');
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('paiements : affecter à une page (montant intact), filtre Page', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/clients/cli_deux', titre: 'Fiche client' });
    await page.locator('#onglet-paiements').click();
    await page.locator('#fpa-enc_n').waitFor();
    await page.locator('#fpa-page').selectOption({ label: 'Non affecté' });
    await page.waitForFunction(() => !document.querySelector('#fpa-enc_a'));
    await page.locator('#fpa-page').selectOption('');
    await page.locator('#fpa-enc_n .carte-res-lien, #fpa-enc_n').first().click();
    await dlg(page).locator('#champ-page-affecter').selectOption('facebook:pgA');
    await dlg(page).getByRole('button', { name: /Enregistrer|Affecter/ }).last().click();
    for (let i = 0; i < 60 && !(await adminGet('encaissements/enc_n')).pageId; i += 1) await new Promise((r) => setTimeout(r, 100));
    const e = await adminGet('encaissements/enc_n');
    assert.equal(e.pageId, 'facebook:pgA'); assert.equal(e.montantDzd, 2000);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('créer un sponsoring : page obligatoire avec 2 pages, automatique avec 1, absente avec 0 ; sponsor ouvert idem', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/nouveau-sponsoring', titre: 'Nouveau sponsoring' });
    const f = page.locator('#form-sponsoring');
    await f.waitFor();
    const base = async (nom, tape) => {
      await f.locator('[data-champ="client"] [role="combobox"]').fill(tape);
      await f.getByRole('option', { name: nom, exact: true }).click();
      await f.locator('select[name="offre"]').selectOption('perso');
      await f.locator('input[name="libelle"]').fill(`Pack ${tape}`);
      await f.locator('input[name="prix"]').fill('30000');
      await f.locator('input[name="budget"]').fill('100');
      await f.locator('input[name="duree"]').fill('7');
      await f.locator('label.choix', { hasText: 'Douaa' }).click();
    };
    await base('Boutique Deux', 'Boutique');
    await f.locator('#champ-page').waitFor();
    await controlesMiseEnPage(page);
    await f.getByRole('button', { name: 'Enregistrer le sponsoring' }).click();
    await page.getByText('Choisissez la page de ce sponsor.').first().waitFor();
    assert.equal((await adminList('operations')).filter((o) => o.libelle === 'Pack Boutique').length, 0, 'refusé sans page');
    await f.locator('#champ-page').selectOption('instagram:pgB');
    await f.getByRole('button', { name: 'Enregistrer le sponsoring' }).click();
    await terminer(page, 'Fiche client');
    assert.equal((await adminList('operations')).find((o) => o.libelle === 'Pack Boutique').pageId, 'instagram:pgB');
    // une seule page : automatique
    await page.evaluate(() => { location.hash = '#/nouveau-sponsoring'; });
    await f.waitFor();
    await base('Café Une', 'Café');
    await f.locator('#page-auto').waitFor();
    assert.equal(await f.locator('#champ-page').isVisible(), false);
    await f.getByRole('button', { name: 'Enregistrer le sponsoring' }).click();
    await terminer(page, 'Fiche client');
    assert.equal((await adminList('operations')).find((o) => o.libelle === 'Pack Café').pageId, 'facebook:pgU');
    // aucune page : ni champ ni info
    await page.evaluate(() => { location.hash = '#/nouveau-sponsoring'; });
    await f.waitFor();
    await base('Atelier Zéro', 'Atelier');
    assert.equal(await f.locator('#champ-page').isVisible() || await f.locator('#page-auto').isVisible(), false);
    await f.getByRole('button', { name: 'Enregistrer le sponsoring' }).click();
    await terminer(page, 'Fiche client');
    assert.equal('pageId' in (await adminList('operations')).find((o) => o.libelle === 'Pack Atelier'), false);
    // sponsor ouvert, 2 pages
    await page.evaluate(() => { location.hash = '#/nouveau-sponsoring'; });
    await page.locator('#btn-type-ouvert').click();
    const o = page.locator('#form-sponsor-ouvert');
    await o.waitFor();
    await o.locator('[data-champ="client"] [role="combobox"]').fill('Boutique');
    await o.getByRole('option', { name: 'Boutique Deux', exact: true }).click();
    await o.locator('input[name="debut"]').fill(S.today);
    await o.locator('input[name="budget"]').fill('10');
    await o.locator('label.choix', { hasText: 'Douaa' }).click();
    await o.locator('#champ-page').selectOption('facebook:pgA');
    await o.getByRole('button', { name: 'Démarrer le sponsor ouvert' }).click();
    await terminer(page, 'Sponsor ouvert');
    const so = (await adminList('sponsorsOuverts')).find((x) => x.clientId === 'cli_deux');
    assert.equal(so.pageId, 'facebook:pgA');
    // rattacher à une autre page depuis l'écran du sponsor
    await page.locator('#so-page').waitFor();
    await page.locator('#btn-so-page').click();
    await dlg(page).locator('#champ-page-modif').selectOption('instagram:pgB');
    await dlg(page).getByRole('button', { name: 'Enregistrer la page' }).click();
    for (let i = 0; i < 60 && (await adminGet(`sponsorsOuverts/${so.id}`)).pageId !== 'instagram:pgB'; i += 1) await new Promise((r) => setTimeout(r, 100));
    assert.equal((await adminGet(`sponsorsOuverts/${so.id}`)).pageId, 'instagram:pgB');
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('arabe 390 px : onglet « Par page » traduit, sans clé visible ni défilement horizontal', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/clients', titre: 'Clients' });
    await page.locator('#btn-langue').click();
    await page.waitForFunction(() => document.documentElement.lang === 'ar');
    await page.evaluate(() => { location.hash = '#/clients/cli_deux'; });
    await page.locator('#onglet-parpage').click();
    await page.locator('#pp-page-0').waitFor();
    const texte = await page.locator('#section-parpage').innerText();
    assert.doesNotMatch(texte, /\b(pp|page)\.[a-z_]+/);
    await controlesMiseEnPage(page);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });
});
