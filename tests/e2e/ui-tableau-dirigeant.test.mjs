// e2e §52 : compteurs d'activité d'un employé puis tableau de bord du dirigeant (navigateur 390 px + émulateurs).
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { SAUTER, playwright, adminSet, adminGet, viderEmulateurs, semerBase, serveurStatique, ouvrirEcran, controlesMiseEnPage } from './lot-ui-c-outils.mjs';

let S;
let urlBase;
async function semer() {
  S = await semerBase();
  const { now, today, meta, uids } = S;
  const op = (id, statut, age) => adminSet(`operations/${id}`, {
    clientId: 'cli_t', clientNom: `Client ${id}`, libelle: 'Pack', plateforme: 'meta', prixDzd: 10000, budgetUsdCents: 2000, tauxAchat: 255,
    dureeJours: 7, date: today, commandeLe: now - age, statut, executePar: 'douaa', enregistrePar: uids.douaa, source: 'app', createdAt: now - age,
    createdBy: uids.douaa, updatedAt: now, updatedBy: uids.douaa,
  });
  await op('ope_lance', 'lance', 3_600_000);
  await op('ope_vieux', 'en_attente', 48 * 3_600_000);
  void meta;
}

describe('Tableau de bord du dirigeant et compteurs d\'activité', { skip: SAUTER, timeout: 600_000 }, () => {
  let navigateur, serveur;
  before(async () => {
    await viderEmulateurs();
    await semer();
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  it('l\'employé qui ouvre le CRM a son compteur du jour ; il ne voit pas le tableau de bord', async () => {
    const { uids, today } = S;
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/', titre: 'Aujourd’hui' });
    let d = null;
    for (let i = 0; i < 100 && !d; i += 1) { d = await adminGet(`activiteJour/${uids.douaa}_${today}`); if (!d) await page.waitForTimeout(100); }
    assert.equal(d.uid, uids.douaa);
    assert.equal(d.actifMin, 0);
    assert.equal(await page.locator('#btn-tableau').count(), 0);
    await page.evaluate(() => { location.hash = '#/tableau'; });
    await page.getByText('Réservé au responsable').first().waitFor();
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('admin : à contrôler, en retard, caisse et activité ; aucun compteur pour l\'admin ; lisible à 390 px', async () => {
    const { uids, today } = S;
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/', titre: 'Aujourd’hui' });
    await page.locator('#btn-tableau').click();
    await page.locator('#dir-activite').waitFor();
    assert.match(await page.locator('#dir-controle').innerText(), /Client ope_lance[\s\S]*pas encore vérifié/);
    assert.match(await page.locator('#dir-retard').innerText(), /Client ope_vieux[\s\S]*24 h/);
    assert.ok(await page.locator('#dir-caisse-16h').isVisible());
    // 390 px : lignes de clôture de caisse sans puces, libellé et résultat sur des lignes distinctes
    assert.equal(await page.locator('#dir-caisse ul').evaluate((u) => getComputedStyle(u).listStyleType), 'none');
    assert.equal(await page.locator('#dir-caisse-16h').evaluate((li) => getComputedStyle(li).display), 'flex');
    assert.match(await page.locator(`#dir-emp-${uids.douaa}`).innerText(), /0 min actives/);
    assert.equal(await adminGet(`activiteJour/${uids.admin}_${today}`), null);
    await controlesMiseEnPage(page);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });
});
