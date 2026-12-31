// =============================================================================
// tests/e2e/ui-objectifs-semaine.test.mjs — « Objectifs de la semaine » (D54, §47) : navigateur 390 px + émulateurs.
//   Admin : règle les objectifs (global + un employé) ; employé : voit SEULEMENT les siens, la progression bouge après une
//   relance tracée ; aucun objectif global ni montant de la société chez l'employé ; arabe.
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/ui-objectifs-semaine.test.mjs"
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  SAUTER, playwright, adminSet, adminGet, adminList, viderEmulateurs, semerBase, serveurStatique, ouvrirEcran, controlesMiseEnPage,
  nouvellePage, seConnecter,
} from './lot-ui-c-outils.mjs';
import { ajouterJours, msDe } from '../../src/core/dates.js';
import { semaineObjectifs, idIsoHerite } from '../../src/core/objectifs-semaine.js';

let S;
let urlBase;

async function semer() {
  S = await semerBase();
  const { now, today, meta, uids } = S;
  await adminSet('clients/cli_obj', {
    nom: 'Client Objectif', nomRecherche: 'client objectif', telephone: '0555111222', telKey: '555111222', instagram: '', notes: '', studio: false, archive: false,
    soldeOuvertureDzd: 9000, soldeDzd: 9000, detteDepuis: ajouterJours(today, -20), creditMaxDzd: null, promesse: null, derniereRelance: null, source: 'app', ...meta,
  });
  // Un sponsor créé aujourd'hui par Douaa (compte pour « sponsors »), un autre créé par l'admin (ne compte pas pour elle).
  const op = (id, par) => adminSet(`operations/${id}`, {
    clientId: 'cli_obj', clientNom: 'Client Objectif', offreId: null, libelle: 'Pack', plateforme: 'autre', comptePubId: null,
    prixDzd: 10000, budgetUsdCents: 2000, tauxAchat: 255, dureeJours: 7, date: today, commandeLe: now, statut: 'lance',
    executePar: 'douaa', enregistrePar: par, dateExecution: now, jourExecution: today, verifiePar: null,
    verifieParUid: null, verifieLe: null, erreur: null, nbErreurs: 0, termineLe: null, stockUsd: true, note: '', source: 'app',
    createdAt: now, createdBy: par, updatedAt: now, updatedBy: par,
  });
  await op('ope_obj_douaa', uids.douaa);
  await op('ope_obj_admin', uids.admin);
  // Un encaissement de Douaa (compte pour « paiements encaissés »).
  await adminSet('encaissements/enc_obj', {
    clientId: 'cli_obj', clientNom: 'Client Objectif', montantDzd: 4000, montantUsdCents: 0, caisse: 'liquide', date: today, mode: 'liquide', note: '', source: 'app',
    createdAt: now, createdBy: uids.douaa, updatedAt: now, updatedBy: uids.douaa,
  });
}

describe('Objectifs de la semaine (navigateur + émulateurs)', { skip: SAUTER, timeout: 600_000 }, () => {
  let navigateur, serveur;
  before(async () => {
    await viderEmulateurs();
    await semer();
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  it('admin : règle l\'objectif global et celui de Douaa, voit la progression globale et par employé', async () => {
    const { uids, today } = S;
    const sem = semaineObjectifs(today).id;
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/', titre: 'Aujourd’hui', ongletAccueil: 'objectifs' });
    await page.locator('#objectifs-semaine').waitFor();
    assert.ok(await page.locator('#objectifs-vide').isVisible(), 'aucun objectif au départ');
    await page.locator('#objectifs-regler').click();
    const dlg = page.locator('dialog.modale');
    await dlg.getByLabel('Sponsors à lancer').fill('6');
    await dlg.getByLabel('Paiements à encaisser (DA)').fill('500 000');
    await dlg.locator('#objectifs-enregistrer').click();
    await page.locator('.toast', { hasText: 'Objectifs enregistrés' }).waitFor();
    await page.locator('#obj-global-sponsors').waitFor();
    // Douaa : 3 sponsors, 2 relances, 1 client
    await page.locator('#objectifs-regler').click();
    await dlg.getByLabel('Pour qui ?').selectOption(uids.douaa);
    await dlg.getByLabel('Sponsors à lancer').fill('3');
    await dlg.getByLabel('Relances à faire').fill('2');
    await dlg.getByLabel('Clients à contacter').fill('1');
    await dlg.locator('#objectifs-enregistrer').click();
    await page.locator(`#obj-emp-${uids.douaa}`).waitFor({ state: 'attached' });

    const g = await adminGet(`objectifsSemaine/${sem}`);
    assert.deepEqual([g.uid, g.sponsors, g.encaisseDzd, g.relances, g.clients, g.majPar], [null, 6, 500000, 0, 0, uids.admin]);
    const d = await adminGet(`objectifsSemaine/${sem}_${uids.douaa}`);
    assert.deepEqual([d.semaine, d.uid, d.sponsors, d.encaisseDzd, d.relances, d.clients], [sem, uids.douaa, 3, 0, 2, 1]);

    // Progression globale : 2 sponsors créés cette semaine sur 6, 4 000 DA sur 500 000
    assert.match(await page.locator('#obj-global-sponsors-detail').textContent(), /2 sur 6 · reste 4/);
    assert.match(await page.locator('#obj-global-encaisseDzd-detail').textContent(), /4\s?000\s?DA.*sur.*500\s?000\s?DA.*reste/);
    assert.equal(await page.locator('#obj-global-sponsors [role="progressbar"]').getAttribute('aria-valuenow'), '33');
    // Par employé (replié) : Douaa 1 sponsor sur 3
    await page.locator('#objectifs-semaine summary').first().click();
    assert.match(await page.locator(`#obj-${uids.douaa}-sponsors-detail`).textContent(), /1 sur 3 · reste 2/);
    assert.ok(await page.locator('#objectifs-semaine .budget').count() <= 5, 'au plus 5 lignes de chiffres sur l\'accueil');
    await controlesMiseEnPage(page);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('employé : voit SES objectifs seulement ; la progression bouge après une relance tracée ; rien du global', async () => {
    const { uids } = S;
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/', titre: 'Aujourd’hui', ongletAccueil: 'objectifs' });
    await page.locator('#objectifs-semaine').waitFor();
    const carte = page.locator('#objectifs-semaine');
    assert.ok((await carte.textContent()).includes('Mes objectifs de la semaine'));
    assert.match(await page.locator('#obj-sponsors-detail').textContent(), /1 sur 3 · reste 2/);
    assert.match(await page.locator('#obj-relances-detail').textContent(), /0 sur 2 · reste 2/);
    assert.match(await page.locator('#obj-clients-detail').textContent(), /0 sur 1 · reste 1/);
    assert.equal(await page.locator('#obj-encaisseDzd').count(), 0, 'pas d\'objectif d\'argent fixé pour elle');
    // Aucun objectif global ni montant de l'équipe
    const tout = await page.locator('main, .contenu').first().innerText();
    assert.ok(!/500\s?000/.test(tout) && !tout.includes('Toute l’équipe') && !tout.includes('Régler les objectifs'), 'rien du global chez l\'employé');
    assert.equal(await page.locator('#objectifs-regler').count(), 0);
    await controlesMiseEnPage(page);

    // Action : relance de paiement tracée → relances 1/2, clients 1/1 (atteint)
    await contexte.route('https://wa.me/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: 'ok' }));
    await page.locator('#accueil-onglet-journee').click();
    await page.locator('#tableau-relances').getByRole('button', { name: 'Relancer' }).first().click();
    await page.locator('#message-whatsapp').waitFor();
    const [popup] = await Promise.all([contexte.waitForEvent('page'), page.locator('#btn-relance-whatsapp').click()]);
    await popup.close();
    await page.locator('#message-whatsapp').waitFor({ state: 'detached' });
    await page.locator('#accueil-onglet-objectifs').click();
    await page.locator('#obj-relances-detail', { hasText: '1 sur 2 · reste 1' }).waitFor();
    assert.match(await page.locator('#obj-clients-detail').textContent(), /1 sur 1 · objectif atteint/);
    assert.equal(await page.locator('#obj-relances [role="progressbar"]').getAttribute('aria-valuenow'), '50');
    assert.equal(await page.locator('#obj-clients [role="progressbar"]').getAttribute('aria-valuenow'), '100');
    assert.equal((await adminList('relances')).filter((r) => r.uid === uids.douaa).length, 1);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('arabe : titre et lignes traduits, sens de lecture inversé', async () => {
    const { uids, now, meta } = S;
    // Douaa passe en arabe : la carte garde ses chiffres, les textes changent
    await adminSet(`users/${uids.douaa}`, { nom: 'Douaa', email: 'douaa@test.dz', role: 'equipe', membre: 'douaa', actif: true, langue: 'ar', ...meta, updatedAt: now });
    const { page, contexte } = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/', titre: /.+/, ongletAccueil: 'objectifs' });
    await page.locator('#objectifs-semaine').waitFor();
    assert.ok((await page.locator('#objectifs-semaine').textContent()).includes('أهدافي لهذا الأسبوع'));
    assert.equal(await page.locator('html').getAttribute('dir'), 'rtl');
    assert.ok(!/objectifs\./.test(await page.locator('#objectifs-semaine').textContent()), 'aucune clé i18n visible');
    await contexte.close();
  });

  it('REPRISE : dimanche 03/01/2027 (nouvelle semaine 2027-S02), les objectifs saisis en semaine ISO (2026-S53) s\'affichent, rien n\'est réécrit ni supprimé ; « sponsoring annulé » ne compte pas', async () => {
    await viderEmulateurs();
    await semer();
    const { uids, now, meta } = S;
    const jour = '2027-01-03';
    assert.equal(semaineObjectifs(jour).id, '2027-S02');
    assert.equal(idIsoHerite(jour), '2026-S53');
    const ancien = (id, uid, sponsors) => adminSet(`objectifsSemaine/${id}`, { semaine: '2026-S53', uid, sponsors, encaisseDzd: 0, relances: 0, clients: 0, majLe: now, majPar: uids.admin });
    await ancien('2026-S53', null, 6);
    await ancien(`2026-S53_${uids.douaa}`, uids.douaa, 3);
    // Un sponsoring créé le 04/01 puis annulé (statut probleme) : ne fait pas monter le réalisé
    const dansSemaine = msDe('2027-01-04', '10:00');
    await adminSet('operations/ope_annule', {
      clientId: 'cli_obj', clientNom: 'Client Objectif', offreId: null, libelle: 'Pack', plateforme: 'autre', comptePubId: null, prixDzd: 10000, budgetUsdCents: 2000, tauxAchat: 255,
      dureeJours: 7, date: '2027-01-04', commandeLe: dansSemaine, statut: 'probleme', executePar: 'douaa', enregistrePar: uids.douaa, dateExecution: null, jourExecution: null,
      verifiePar: null, verifieParUid: null, verifieLe: null, erreur: null, nbErreurs: 0, termineLe: null, stockUsd: true, note: '', source: 'app',
      createdAt: dansSemaine, createdBy: uids.douaa, updatedAt: dansSemaine, updatedBy: uids.douaa,
    });
    const ouvrir = async (email) => {
      const o = await nouvellePage(navigateur, urlBase, { width: 390, height: 844 }, { ongletAccueil: 'objectifs' });
      await o.contexte.clock.setFixedTime(msDe(jour, '10:00'));
      await o.aller('#/');
      await seConnecter(o.page, email);
      await o.page.locator('#app .coquille').waitFor();
      return o;
    };
    // Employée : voit SON objectif repris, 0 sur 3 (le sponsoring annulé ne compte pas)
    let o = await ouvrir('douaa@test.dz');
    await o.page.locator('#objectifs-semaine').waitFor();
    assert.match(await o.page.locator('#objectifs-semaine').textContent(), /du dimanche 03\/01 au samedi 09\/01/);
    assert.match(await o.page.locator('#obj-sponsors-detail').textContent(), /0 sur 3 · reste 3/);
    await o.contexte.close();
    // Admin : objectif global repris, puis un réglage crée le document de la NOUVELLE semaine sans toucher l'ancien
    o = await ouvrir('admin@test.dz');
    await o.page.locator('#obj-global-sponsors').waitFor();
    assert.match(await o.page.locator('#obj-global-sponsors-detail').textContent(), /0 sur 6 · reste 6/);
    await o.page.locator('#objectifs-regler').click();
    const dlg = o.page.locator('dialog.modale');
    assert.equal(await dlg.getByLabel('Sponsors à lancer').inputValue(), '6', 'le réglage est pré-rempli avec l\'objectif repris');
    await dlg.getByLabel('Sponsors à lancer').fill('7');
    await dlg.locator('#objectifs-enregistrer').click();
    await o.page.locator('.toast', { hasText: 'Objectifs enregistrés' }).waitFor();
    await o.contexte.close();
    assert.equal((await adminGet('objectifsSemaine/2027-S02')).sponsors, 7);
    assert.equal((await adminGet('objectifsSemaine/2026-S53')).sponsors, 6, 'l\'ancien document est intact');
    assert.equal((await adminGet(`objectifsSemaine/2026-S53_${uids.douaa}`)).sponsors, 3);
  });
});
