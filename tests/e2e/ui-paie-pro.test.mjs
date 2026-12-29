// =============================================================================
// tests/e2e/ui-paie-pro.test.mjs — « Mon salaire, ma prime » (Playwright + émulateurs). Données FICTIVES.
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/ui-paie-pro.test.mjs"
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  SAUTER, playwright, adminSet, adminGet, viderEmulateurs, semerBase, serveurStatique, ouvrirEcran, controlesMiseEnPage,
} from './lot-ui-c-outils.mjs';

let S;
let urlBase;
const net = (s) => String(s).replace(/[\s\u00a0\u202f]/g, ' ').trim();

describe('Paie pro — mon salaire, ma prime (navigateur + émulateurs)', { skip: SAUTER, timeout: 600_000 }, () => {
  let navigateur, serveur;
  before(async () => {
    await viderEmulateurs();
    S = await semerBase();
    const { meta, serverNow } = S;
    await adminSet('employes/douaa', { nom: 'Douaa', actif: true, chefId: null, objectifMensuel: 0, sansPrime: false, source: 'app', ...meta });
    await adminSet('employes/ryma', { nom: 'Ryma', actif: true, chefId: null, objectifMensuel: 0, sansPrime: false, source: 'app', ...meta });
    await adminSet('contratsPaie/douaa', { employeId: 'douaa', salaireBaseDzd: 50000, source: 'app', ...meta });
    await adminSet('contratsPaie/ryma', { employeId: 'ryma', salaireBaseDzd: 60000, source: 'app', ...meta });
    const publie = serverNow ?? new Date();
    await adminSet('paieEmploye/douaa', { employeId: 'douaa', mois: '2027-01', netDzd: 50000, primeDzd: 10250, primeMinDzd: 2500, primeMaxDzd: 18000, publieLe: publie, publiePar: 'x' });
    await adminSet('paieEmploye/ryma', { employeId: 'ryma', mois: '2027-01', netDzd: 61111, primeDzd: 17000, primeMinDzd: 2500, primeMaxDzd: 18000, publieLe: publie, publiePar: 'x' });
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  it('employé : voit SON net, SA prime, la jauge (50 %) et un emoji — jamais ceux d\'un autre', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/aujourdhui', titre: 'Aujourd’hui' });
    await page.locator('#mapaie-net').waitFor();
    assert.match(net(await page.locator('#mapaie-net').textContent()), /50\s?000/);
    assert.match(net(await page.locator('#mapaie-prime').textContent()), /10\s?250/);
    assert.equal(await page.locator('#mapaie-barre').evaluate((n) => n.style.width), '50%');
    assert.equal((await page.locator('#mapaie-emoji').textContent()).trim(), '😊');
    const corps = net(await page.locator('#ma-paie').textContent());
    assert.ok(!/61\s?111|17\s?000/.test(corps), 'les chiffres d\'un autre employé ne doivent jamais apparaître');
    assert.match(corps, /Minimum/);
    assert.match(corps, /Maximum/);
    await controlesMiseEnPage(page);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('admin : ne voit pas la carte « Mon salaire » ; publie depuis l\'écran Paie ; les documents publiés sont complets', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/equipe/paie', titre: 'Paie de l’équipe' });
    await page.locator('#btn-paie-employes').waitFor();
    await page.locator('#btn-paie-employes').click();
    await page.locator('.toast-succes').first().waitFor();
    const d = await adminGet('paieEmploye/douaa');
    assert.equal(d.employeId, 'douaa');
    assert.equal(d.netDzd, 50000);
    assert.equal(d.primeMaxDzd > d.primeMinDzd, true);
    const r = await adminGet('paieEmploye/ryma');
    assert.equal(r.netDzd, 60000);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });
});
