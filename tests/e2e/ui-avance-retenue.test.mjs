// =============================================================================
// tests/e2e/ui-avance-retenue.test.mjs — retenue d'avance : report du surplus et annulation de la dépense d'avance.
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test --test-concurrency=1 tests/e2e/ui-avance-retenue.test.mjs"
// Données inventées. 390 px. Admin.
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  SAUTER, playwright, adminSet, adminGet, adminList, viderEmulateurs, semerBase, serveurStatique, ouvrirEcran, controlesMiseEnPage,
} from './lot-ui-c-outils.mjs';
import { decalerMois } from '../../src/core/dates.js';

let S;
let urlBase;
const net = (s) => s.replace(/[\u2066-\u2069]/g, '').replace(/[\s\u00A0\u202F]+/g, ' ').trim();

async function semer() {
  S = await semerBase();
  const { now, today, meta } = S;
  const mois = today.slice(0, 7);
  const prec0 = decalerMois(mois, -1);
  await adminSet('employes/emp1', { nom: 'Employé Test', actif: true, chefId: null, objectifMensuel: 0, sansPrime: true, source: 'app', ...meta });
  await adminSet('contratsPaie/emp1', { salaireBaseDzd: 40000, source: 'app', ...meta });
  // avance de 150 000 DA retenue en 1 mois (> salaire) : 40 000 retenus, 110 000 à reporter
  await adminSet('avancesSalaire/av_gros', { employeId: 'emp1', montantDzd: 150000, mois: 1, debut: prec0, actif: true, caisse: 'liquide', source: 'app', ...meta });
  // avance dont la dépense sera annulée
  await adminSet('employes/emp2', { nom: 'Employée Deux', actif: true, chefId: null, objectifMensuel: 0, sansPrime: true, source: 'app', ...meta });
  await adminSet('contratsPaie/emp2', { salaireBaseDzd: 30000, source: 'app', ...meta });
  await adminSet('avancesSalaire/av_ann', { employeId: 'emp2', montantDzd: 9000, mois: 3, debut: mois, actif: true, caisse: 'liquide', source: 'app', ...meta });
  await adminSet('depenses/dep_av_ann', {
    date: today, categorie: 'avance_salaire', libelle: 'Avance sur salaire', caisse: 'liquide', montantDzd: 9000, montantUsdCents: 0, employeId: 'emp2',
    periode: mois, chargeFixeId: null, avanceId: 'av_ann', note: '', source: 'app', ...meta,
  });
  // paie du mois PRÉCÉDENT figée avec un reste d'avance de 110 000 (l'avance de 150 000 y avait débuté)
  const prec = decalerMois(mois, -1);
  await adminSet(`paieMois/${prec}`, { figeLe: now, figePar: S.uids.admin, lignes: {
    emp1: { employeId: 'emp1', mois: prec, baseDzd: 40000, primeEquipeDzd: 0, primesManuellesDzd: 0, joursAbsence: 0, retenueAbsenceDzd: 0, retenueAvancesDzd: 40000,
      avanceEcheanceDzd: 150000, avanceReporteeDzd: 0, avanceResteDzd: 110000, brutDzd: 40000, netDzd: 0, payeDzd: 0, resteDzd: 0, statut: 'rien' } } });
}

describe('Retenue d\'avance : report et annulation (navigateur + émulateurs)', { skip: SAUTER, timeout: 600_000 }, () => {
  let navigateur, serveur;
  before(async () => {
    await viderEmulateurs();
    await semer();
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  it('mois suivant : le reste d\'avance du mois figé est reporté, affiché, et plafonné au salaire', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/equipe/paie', titre: 'Paie de l’équipe' });
    await page.locator('#paie-emp1').waitFor();
    assert.equal(net(await page.locator('#paie-avance-reportee-emp1 dd').textContent()), '110 000 DA');
    assert.match(net(await page.locator('#paie-emp1').textContent()), /Retenue d’avances − 40 000 DA/);
    assert.equal(net(await page.locator('#paie-avance-reste-emp1 dd').textContent()), '70 000 DA');
    assert.equal(net(await page.locator('#paie-net-emp1 dd').textContent()), '0 DA');
    await controlesMiseEnPage(page);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('annuler la dépense d\'une avance désactive l\'avance (sans la supprimer) et trace l\'écriture', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/argent/depenses', titre: 'Argent' });
    await page.locator('#dep-dep_av_ann').waitFor();
    await page.locator('#dep-dep_av_ann').getByRole('button', { name: 'Annuler' }).click();
    const modale = page.locator('dialog.modale').last();
    assert.match(net(await modale.textContent()), /La retenue sur la paie s’arrête/);
    await modale.getByRole('button', { name: 'Oui, annuler' }).click();
    await page.locator('.toast', { hasText: 'Dépense annulée' }).waitFor();
    const av = await adminGet('avancesSalaire/av_ann');
    assert.equal(av.actif, false, 'avance désactivée');
    assert.equal(av.montantDzd, 9000, 'avance conservée');
    assert.equal(await adminGet('depenses/dep_av_ann'), null);
    const jrn = (await adminList('journal')).filter((j) => j.action === 'paie.avance_annulee' && j.refId === 'av_ann');
    assert.equal(jrn.length, 1);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('paie de l\'employée dont l\'avance est annulée : plus aucune retenue', async () => {
    const { page, contexte } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/equipe/paie', titre: 'Paie de l’équipe' });
    await page.locator('#paie-emp2').waitFor();
    assert.equal(net(await page.locator('#paie-net-emp2 dd').textContent()), '30 000 DA');
    assert.doesNotMatch(net(await page.locator('#paie-emp2').textContent()), /Retenue d’avances/);
    await contexte.close();
  });
});
