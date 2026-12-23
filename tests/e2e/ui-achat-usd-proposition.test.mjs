// =============================================================================
// tests/e2e/ui-achat-usd-proposition.test.mjs — Lot 35 (D35) :
//   1) l'assistante (REST, comme le guide) dépose des propositions `achat_usd` (proposition + audit + compteur) ;
//      rien n'entre dans achatsUsd avant validation ;
//   2) l'admin (390 px) valide ligne par ligne (choix de la caisse, taux = total ÷ dollars, total payé exact, plateforme,
//      référence) ; une date avant le verrou `caisses.depuis` est DITE et rien n'est écrit ; un doublon de référence est refusé ;
//   3) validation EN LOT : lignes bloquées listées avec la raison, les autres enregistrées ;
//   4) Argent › Résultat : « Bénéfice encaissé » et « Bénéfice avec dettes » = core/resultat ; arabe.
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/ui-achat-usd-proposition.test.mjs"
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  SAUTER, playwright, adminSet, adminGet, adminList, viderEmulateurs, semerBase, serveurStatique, ouvrirEcran, controlesMiseEnPage,
  creerCompte, FS, AU, PROJET, MDP,
} from './lot-ui-c-outils.mjs';
import { formatDzd } from '../../src/core/money.js';
import { beneficesEncaisseEtAvecDettes, creancesFinPeriode } from '../../src/core/resultat.js';
import { bornesMois, ajouterJours } from '../../src/core/dates.js';

let S;
let urlBase;
let uidAssistant;

const racineDocs = `projects/${PROJET}/databases/(default)/documents`;
const docs = () => `http://${FS}/v1/${racineDocs}`;
const valeur = (v) => {
  if (v === null) return { nullValue: null };
  if (typeof v === 'string') return { stringValue: v };
  if (typeof v === 'number') return { integerValue: String(v) };
  if (typeof v === 'object') return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, valeur(x)])) } };
  throw new Error('type non prévu');
};
const champs = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, valeur(v)]));
const rest = (jeton, url, init = {}) => fetch(url, { ...init, headers: { 'content-type': 'application/json', authorization: `Bearer ${jeton}` } });
const jetonDe = async (email) => {
  const r = await fetch(`http://${AU}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: MDP, returnSecureToken: true }) });
  return (await r.json()).idToken;
};

async function proposerRest(jeton, type, cle, payload, motif = '') {
  const id = `pa_${cle}`;
  const c = await rest(jeton, `${docs()}/compteursAssistant/propositions`);
  const n = c.status === 404 ? 0 : Number((await c.json()).fields.n.integerValue);
  const ecrire = (chemin, data, transforme, existe) => ({
    update: { name: `${racineDocs}/${chemin}`, fields: champs(data) },
    updateTransforms: [{ fieldPath: transforme, setToServerValue: 'REQUEST_TIME' }],
    currentDocument: { exists: existe },
  });
  return rest(jeton, `${docs()}:commit`, { method: 'POST', body: JSON.stringify({ writes: [
    ecrire(`propositionsAssistant/${id}`, { type, cle, payload, motif, source: 'assistant', statut: 'a_valider', createdBy: uidAssistant }, 'creeLe', false),
    ecrire(`auditAssistant/${id}_creation`, { action: 'creation', propositionId: id, type, par: uidAssistant, refId: null, motif: null }, 'le', false),
    { update: { name: `${racineDocs}/compteursAssistant/propositions`, fields: champs({ n: n + 1, dernier: id }) } },
  ] }) });
}

const achat = (date, ref, usdCents, dzd, plateforme = 'binance') => ({ date, usdCents, dzd, plateforme, reference: ref, note: '' });

describe('Achats USD par propositions + Résultat encaissé / avec dettes (navigateur + émulateurs)', { skip: SAUTER, timeout: 600_000 }, () => {
  let navigateur, serveur;
  before(async () => {
    await viderEmulateurs();
    S = await semerBase();
    uidAssistant = await creerCompte('assistant@test.dz');
    await adminSet(`users/${uidAssistant}`, { nom: 'Assistante', email: 'assistant@test.dz', role: 'assistant', membre: null, actif: true, langue: 'fr', ...S.meta });
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  it('assistante (REST) : 6 propositions achat_usd ; payload hors contrat refusé ; rien dans achatsUsd', async () => {
    const jeton = await jetonDe('assistant@test.dz');
    const j = (n) => ajouterJours(S.today, -n);
    const lignes = [
      ['achat-ordre-1', achat(j(3), 'ORD-1001', 196998, 500000)],
      ['achat-ordre-2', achat(j(2), 'ORD-1002', 1075941, 2719200, 'bybit')],
      ['achat-ancien', achat(ajouterJours(S.depuis, -30), 'histo-2026-01', 100000, 255000)],       // avant le verrou
      ['achat-lot-a', achat(j(5), 'LOT-A', 50000, 127500)],
      ['achat-lot-b', achat(j(4), 'LOT-B', 60000, 153000)],
      ['achat-doublon', achat(j(1), 'ORD-1001', 196998, 500000)],                                   // même référence que la 1re
    ];
    for (const [cle, p] of lignes) {
      const r = await proposerRest(jeton, 'achat_usd', cle, p, 'Relevé Binance');
      assert.ok(r.ok, `${cle} : ${r.status} ${await r.text()}`);
    }
    // payload hors contrat : taux fourni, plateforme inconnue, dollars non entiers → refusés
    for (const mauvais of [{ ...achat(j(1), 'X1', 1000, 255000), taux: 255 }, achat(j(1), 'X2', 1000, 255000, 'kraken'), achat(j(1), 'X3', 10.5, 2550)]) {
      assert.equal((await proposerRest(jeton, 'achat_usd', `mauvais-${mauvais.reference}`, mauvais)).ok, false);
    }
    assert.equal((await adminGet('compteursAssistant/propositions')).n, 6);
    assert.equal((await adminList('achatsUsd')).length, 0, 'rien avant validation');
  });

  it('admin (390 px) : ligne par ligne — caisse choisie, taux = total ÷ dollars, total exact, plateforme + référence ; verrou dit ; doublon refusé', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/alertes/a-valider', titre: 'À valider par moi' });
    await page.locator('#avalider-resume', { hasText: '6 à valider' }).waitFor();
    await page.locator('#avalider-filtre-type').selectOption('achat_usd');
    await page.locator('#avalider-lot-btn', { hasText: 'Valider les 6 achats en lot' }).waitFor();
    const carte = page.locator('#avalider-pa_achat-ordre-1');
    await carte.getByText(/Référence\s*:\s*\S*ORD-1001/).waitFor();
    await carte.getByText(/Plateforme\s*:\s*Binance/).waitFor();
    await carte.getByText(/Taux\s*:\s*253,81/).waitFor();
    await controlesMiseEnPage(page);

    // 1) valider l'ordre 1 : fenêtre « caisse payeuse »
    await page.locator('#avalider-ok-pa_achat-ordre-1').click();
    const dlg = page.locator('dialog.modale').last();
    await dlg.getByRole('heading', { name: 'Valider cet achat de dollars' }).waitFor();
    await dlg.locator('#avalider-achat-caisse').selectOption('liquide');
    await dlg.getByRole('button', { name: 'Valider 1 achat(s)' }).click();
    await page.getByText('Validé et enregistré.').waitFor();
    const a1 = await adminGet('achatsUsd/pa_achat-ordre-1');
    assert.equal(a1.usdCents, 196998);
    assert.equal(a1.totalDzd, 500000, 'total payé exact (pas usd × taux arrondi)');
    assert.equal(a1.taux, 253.81);
    assert.equal(a1.caisseDzd, 'liquide');
    assert.equal(a1.plateforme, 'binance');
    assert.equal(a1.reference, 'ORD-1001');
    const p1 = await adminGet('propositionsAssistant/pa_achat-ordre-1');
    assert.equal(p1.statut, 'validee');
    assert.equal(p1.refCollection, 'achatsUsd');
    assert.equal((await adminGet('auditAssistant/pa_achat-ordre-1_validation')).refId, 'pa_achat-ordre-1');

    // 2) l'ancien (avant le verrou) : dit clairement, RIEN n'est écrit, la proposition reste « à valider »
    await page.locator('#avalider-ok-pa_achat-ancien').click();
    const d2 = page.locator('dialog.modale').last();
    await d2.locator('#avalider-achat-bloquees').getByText(/avant le dernier comptage des caisses/).waitFor();
    assert.equal(await d2.locator('#avalider-achat-caisse').count(), 0, 'aucune caisse proposée : rien ne se valide');
    await d2.getByRole('button', { name: 'Compris' }).click();
    assert.equal(await adminGet('achatsUsd/pa_achat-ancien'), null);
    assert.equal((await adminGet('propositionsAssistant/pa_achat-ancien')).statut, 'a_valider');

    // 3) le doublon de référence : bloqué par le contrôle, rien d'écrit
    await page.locator('#avalider-ok-pa_achat-doublon').click();
    const d3 = page.locator('dialog.modale').last();
    await d3.locator('#avalider-achat-bloquees').getByText(/existe déjà/).waitFor();
    await d3.getByRole('button', { name: 'Compris' }).click();
    assert.equal(await adminGet('achatsUsd/pa_achat-doublon'), null);
    assert.equal((await adminGet('propositionsAssistant/pa_achat-doublon')).statut, 'a_valider');
    assert.deepEqual(erreurs.filter((e) => !/permission|insufficient/i.test(e)), []);
    await contexte.close();
  });

  it('admin : validation EN LOT — lignes bloquées listées avec la raison, les autres enregistrées une à une ; refus du doublon avec motif', async () => {
    const { page, contexte } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/alertes/a-valider', titre: 'À valider par moi' });
    await page.locator('#avalider-filtre-type').selectOption('achat_usd');
    await page.locator('#avalider-lot-btn', { hasText: 'Valider les 5 achats en lot' }).waitFor();
    await page.locator('#avalider-lot-btn').click();
    const dlg = page.locator('dialog.modale').last();
    await dlg.getByRole('heading', { name: 'Valider les achats de dollars en lot' }).waitFor();
    await dlg.locator('#avalider-achat-resume', { hasText: '3 achat(s)' }).waitFor();
    const bloquees = dlg.locator('#avalider-achat-bloquees');
    await bloquees.getByText(/histo-2026-01.*la date/).waitFor();
    await bloquees.getByText(/ORD-1001.*existe déjà/).waitFor();
    await dlg.locator('#avalider-achat-caisse').selectOption('baridimob');
    await dlg.getByRole('button', { name: 'Valider 3 achat(s)' }).click();
    await page.getByText('3 achats validés et enregistrés.').waitFor();
    const l = await adminGet('achatsUsd/pa_achat-lot-a');
    assert.deepEqual([l.totalDzd, l.caisseDzd, l.reference, l.plateforme], [127500, 'baridimob', 'LOT-A', 'binance']);
    assert.equal((await adminGet('achatsUsd/pa_achat-lot-b')).totalDzd, 153000);
    assert.equal((await adminGet('achatsUsd/pa_achat-ordre-2')).plateforme, 'bybit');
    assert.equal((await adminList('achatsUsd')).length, 4, 'ordre 1 ; puis ordre 2, lot A, lot B validés en lot');
    // refuser le doublon avec un motif (jamais de suppression)
    await page.locator('#avalider-ko-pa_achat-doublon').click();
    const dr = page.locator('dialog.modale').last();
    await dr.getByLabel('Motif du refus').fill('Doublon de ORD-1001');
    await dr.getByRole('button', { name: 'Refuser' }).click();
    await page.getByText('Proposition refusée.').waitFor();
    assert.equal((await adminGet('propositionsAssistant/pa_achat-doublon')).statut, 'refusee');
    assert.equal((await adminList('propositionsAssistant')).length, 6, 'aucune suppression');
    await contexte.close();
  });

  it('Argent › Résultat : « Bénéfice encaissé » et « Bénéfice avec dettes » = core/resultat ; fr + ar ; 390 px', async () => {
    const { today, meta, now } = S;
    await adminSet('clients/cli_r1', { nom: 'Client Dette', nomRecherche: 'client dette', telephone: '', telKey: '', instagram: '', notes: '', studio: false, archive: false,
      soldeOuvertureDzd: 0, soldeDzd: 30000, detteDepuis: today, creditMaxDzd: null, promesse: null, derniereRelance: null, source: 'app', ...meta });
    await adminSet('clients/cli_r2', { nom: 'Client Payé', nomRecherche: 'client paye', telephone: '', telKey: '', instagram: '', notes: '', studio: false, archive: false,
      soldeOuvertureDzd: 0, soldeDzd: 0, detteDepuis: null, creditMaxDzd: null, promesse: null, derniereRelance: null, source: 'app', ...meta });
    await adminSet('encaissements/enc_r1', { clientId: 'cli_r2', clientNom: 'Client Payé', date: today, caisse: 'liquide', montantDzd: 50000, montantUsdCents: 0, operationId: null, note: '', source: 'app', ...meta });
    await adminSet('depenses/dep_r1', { date: today, categorie: 'transport', libelle: 'Taxi', caisse: 'liquide', montantDzd: 4000, montantUsdCents: 0, employeId: null,
      periode: null, chargeFixeId: null, avanceId: null, note: '', source: 'app', ...meta });
    await adminSet('operations/ope_r1', { clientId: 'cli_r1', clientNom: 'Client Dette', offreId: null, libelle: 'Offre', plateforme: 'meta', comptePubId: null,
      prixDzd: 30000, budgetUsdCents: 10000, tauxAchat: 255, dureeJours: 7, date: today, commandeLe: now - 3_600_000, statut: 'lance', executePar: 'douaa',
      enregistrePar: S.uids.admin, dateExecution: now - 1_800_000, jourExecution: today, verifiePar: null, verifieParUid: null, verifieLe: null, erreur: null,
      nbErreurs: 0, termineLe: null, stockUsd: true, note: '', source: 'app', createdAt: now - 3_600_000, createdBy: S.uids.admin, updatedAt: now - 3_600_000, updatedBy: S.uids.admin });
    const { du, au } = bornesMois(today.slice(0, 7));
    const periode = { operations: await adminList('operations'), ventes: await adminList('ventes'), depenses: await adminList('depenses'), encaissements: await adminList('encaissements') };
    const cr = creancesFinPeriode({ clients: await adminList('clients'), operations: [], ventes: [], encaissements: [] }, au);
    const b = beneficesEncaisseEtAvecDettes(periode, du, au, cr.creancesDzd);
    assert.equal(cr.creancesDzd, 30000);
    assert.ok(b.encaisseDzd >= 50000);

    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/argent/resultat', titre: 'Argent' });
    await page.locator('#carte-encaisse-dettes').waitFor();
    const lire = async (id) => (await page.locator(`#${id} .chiffre-valeur`).textContent()).trim();
    assert.equal(await lire('res-encaisse'), formatDzd(b.beneficeEncaisseDzd));
    assert.equal(await lire('res-avec-dettes'), formatDzd(b.beneficeAvecDettesDzd));
    await page.locator('#res-avec-dettes', { hasText: '1 client(s)' }).waitFor();
    assert.equal(b.beneficeAvecDettesDzd - b.beneficeEncaisseDzd, 30000);
    // côte à côte à 390 px (même ligne) ; les chiffres existants sont toujours là
    const [x1, y1, x2, y2] = await page.evaluate(() => ['res-encaisse', 'res-avec-dettes'].flatMap((id) => { const r = document.getElementById(id).getBoundingClientRect(); return [r.x, r.y]; }));
    assert.equal(Math.round(y1), Math.round(y2), 'les deux bénéfices sont sur la même ligne');
    assert.notEqual(Math.round(x1), Math.round(x2));
    await page.locator('#res-net').waitFor();
    await controlesMiseEnPage(page);
    // arabe
    await page.locator('#btn-langue').click();
    await page.waitForFunction(() => document.documentElement.dir === 'rtl');
    await page.locator('#carte-encaisse-dettes').waitFor();
    await controlesMiseEnPage(page);
    await page.locator('#res-encaisse .chiffre-libelle', { hasText: 'الربح المقبوض' }).waitFor();
    await page.locator('#res-avec-dettes .chiffre-libelle', { hasText: 'الربح مع الديون' }).waitFor();
    assert.deepEqual(erreurs.filter((e) => !/permission|insufficient/i.test(e)), []);
    await contexte.close();
  });
});
