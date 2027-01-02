// =============================================================================
// tests/e2e/ui-supervision.test.mjs — Supervision admin (lot 21) : l'admin voit santé, assistant, contrôle et matrice ;
// l'équipe est refusée. Le contrôle exécuté à l'ouverture des Alertes est tracé dans settings/controle.
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { SAUTER, playwright, adminSet, adminGet, viderEmulateurs, semerBase, serveurStatique, ouvrirEcran, controlesMiseEnPage } from './lot-ui-c-outils.mjs';

let S; let urlBase;
const H = 3_600_000;

async function semer() {
  S = await semerBase();
  const { now, today, meta, uids } = S;
  const al = (id, o) => adminSet(`alertes/${id}`, { titre: id, texte: '', source: 'equipe', niveau: 'info', categorie: 'suivi', lien: null, cle: null,
    statut: 'nouvelle', visibilite: 'equipe', date: today, resoluPar: null, resoluLe: null, ...meta, ...o });
  // 9 alertes actives anciennes (pagination 7 + « voir plus »), 1 résolue, 1 de l'assistant écrite il y a 10 h (en retard)
  for (let i = 1; i <= 9; i += 1) await al(`alr_old${i}`, { titre: `Ancienne ${i}`, date: `2026-01-0${i}`, niveau: i === 1 ? 'urgent' : 'info' });
  await al('alr_close', { titre: 'Close', statut: 'resolue', resoluPar: uids.admin, resoluLe: now });
  await al('cle_a1', { titre: 'De l\'assistant', source: 'assistant', cle: 'a1', createdAt: now - 10 * H, updatedAt: now - 10 * H });
}

describe('Supervision admin (navigateur + émulateurs)', { skip: SAUTER, timeout: 600_000 }, () => {
  let navigateur, serveur;
  before(async () => {
    await viderEmulateurs();
    await semer();
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  it('admin : santé, assistant en retard, contrôle jamais exécuté, matrice ; 7 par 7 ; seuil réglable', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/alertes/supervision', titre: 'Supervision' });
    await page.locator('#sup-sante').waitFor();
    assert.match(await page.locator('#sup-resume').textContent(), /10 à traiter · 11 au total/);
    assert.match(await page.locator('#sup-etat').textContent(), /Résolue1/);
    assert.match(await page.locator('#sup-origine').textContent(), /Assistant1/);
    // pages numérotées : 5 lignes visibles sur téléphone (21 anciennes au plus : 5 pages)
    assert.equal(await page.locator('#sup-anciennes-liste li').count(), 5);
    assert.match(await page.locator('#sup-assistant-carte').textContent(), /En retard/);
    assert.match(await page.locator('#sup-assistant-detail').textContent(), /il y a 10 h/);
    assert.match(await page.locator('#sup-controle-date').textContent(), /Jamais exécuté/);
    for (const r of ['admin', 'equipe', 'assistant', 'comptable']) await page.locator(`#sup-role-${r}`).waitFor();
    assert.match(await page.locator('#sup-role-assistant').textContent(), /Aucun écran du CRM/);
    assert.match(await page.locator('#sup-role-comptable').textContent(), /Lecture seule[\s\S]*Aucun écran du CRM/);
    assert.match(await page.locator('#sup-role-equipe').textContent(), /Refusé/);
    await controlesMiseEnPage(page);
    // seuil porté à 12 h : l'assistant devient « À jour »
    await page.locator('#sup-seuil').fill('12');
    await page.locator('#sup-seuil-ok').click();
    await page.locator('#sup-assistant-carte').getByText('À jour').waitFor();
    assert.equal((await adminGet('settings/controle')).seuilAssistantHeures, 12);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('admin : ouvrir Alertes trace le contrôle ; la supervision l\'affiche', async () => {
    const { page, contexte } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/alertes', titre: 'Alertes et suivi' });
    await page.locator('#alertes-liste').waitFor();
    // Le contrôle tourne après l'affichage (02/01/2027) : on attend sa trace.
    let c = null;
    for (let i = 0; i < 50 && !Number.isSafeInteger(c?.dernierLe); i += 1) { c = await adminGet('settings/controle'); if (!Number.isSafeInteger(c?.dernierLe)) await page.waitForTimeout(200); }
    assert.ok(Number.isSafeInteger(c.dernierLe) && c.nbErreurs === 0 && Number.isSafeInteger(c.nbConstats));
    assert.equal(c.seuilAssistantHeures, 12, 'le seuil réglé est conservé');
    await page.locator('#btn-supervision').click();
    await page.locator('#sup-controle-n').waitFor();
    assert.match(await page.locator('#sup-controle-n').textContent(), /constat\(s\) · 0 erreur\(s\)/);
    await contexte.close();
  });

  it('équipe : refusée (pas de bouton, route réservée)', async () => {
    const { page, contexte } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/alertes', titre: 'Alertes et suivi' });
    await page.locator('#alertes-resume').waitFor();
    assert.equal(await page.locator('#btn-supervision').count(), 0);
    await page.evaluate(() => { location.hash = '#/alertes/supervision'; });
    await page.getByText('Réservé au responsable').waitFor();
    assert.equal(await page.locator('#sup-sante').count(), 0);
    await contexte.close();
  });
});
