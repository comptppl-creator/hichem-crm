// =============================================================================
// tests/e2e/ui-a-valider.test.mjs — Lot 24 (D27) « À valider par moi » :
//   1) l'assistant (REST, comme le guide) dépose 4 propositions par `documents:commit` (proposition + audit + compteur,
//      horodatage serveur) ; rejouer la même clé est refusé ; rien n'entre dans l'argent ; il lit les congés ;
//   2) l'admin (écran 390 px) voit « À valider (4) », valide un frais (dépense au même id, trace refId / validéPar /
//      date, audit, compteur −1), un paiement (solde du client), un sponsor sans client connu (choix du client),
//      refuse une ligne de paie (motif obligatoire, aucune dépense) ; jamais de suppression ;
//   3) Paie › « Envoyer à l'assistant » : projection sans salaire de base ni primes ; l'assistant la lit, l'équipe non ;
//   4) l'équipe voit « Réservé au responsable » ; arabe ; mise en page (48 px, pas de défilement horizontal).
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/ui-a-valider.test.mjs"
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  SAUTER, playwright, adminSet, adminList, adminGet, viderEmulateurs, semerBase, serveurStatique, ouvrirEcran, controlesMiseEnPage,
  creerCompte, choisirClient, FS, AU, PROJET, MDP,
} from './lot-ui-c-outils.mjs';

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

/** Exactement ce que fait l'assistant (guide) : lit le compteur, puis UN commit de 3 écritures. */
async function proposerRest(jeton, type, cle, payload, motif = '') {
  const id = `pa_${cle}`;
  const c = await rest(jeton, `${docs()}/compteursAssistant/propositions`);
  const n = c.status === 404 ? 0 : Number((await c.json()).fields.n.integerValue);
  const ecrire = (chemin, data, transforme, existe) => ({
    update: { name: `${racineDocs}/${chemin}`, fields: champs(data) },
    updateTransforms: [{ fieldPath: transforme, setToServerValue: 'REQUEST_TIME' }].filter((x) => x.fieldPath),
    ...(existe === undefined ? {} : { currentDocument: { exists: existe } }),
  });
  const corps = { writes: [
    ecrire(`propositionsAssistant/${id}`, { type, cle, payload, motif, source: 'assistant', statut: 'a_valider', createdBy: uidAssistant }, 'creeLe', false),
    ecrire(`auditAssistant/${id}_creation`, { action: 'creation', propositionId: id, type, par: uidAssistant, refId: null, motif: null }, 'le', false),
    { update: { name: `${racineDocs}/compteursAssistant/propositions`, fields: champs({ n: n + 1, dernier: id }) } },
  ] };
  return rest(jeton, `${docs()}:commit`, { method: 'POST', body: JSON.stringify(corps) });
}

const P = (today) => ({
  frais: { date: today, categorie: 'transport', libelle: 'Taxi livraison', caisse: 'liquide', montantDzd: 1200, montantUsdCents: 0, note: 'ticket' },
  encaissement: { clientId: 'cli_nour', clientNom: 'Boutique Nour', date: today, caisse: 'baridimob', montantDzd: 15000, montantUsdCents: 0, note: '' },
  sponsor: { clientId: null, clientNom: 'Nour (boutique)', offreId: 'off_pack7', libelle: 'Pack 7 jours', plateforme: 'meta', prixDzd: 30000,
    budgetUsdCents: 10000, dureeJours: 7, executePar: 'douaa', note: '' },
  paie: { employeId: 'douaa', periode: today.slice(0, 7), categorie: 'acompte', date: today, caisse: 'liquide', montantDzd: 10000, montantUsdCents: 0, note: '' },
});

async function semer() {
  S = await semerBase();
  const { meta, now } = S;
  uidAssistant = await creerCompte('assistant@test.dz');
  await adminSet(`users/${uidAssistant}`, { nom: 'Assistant', email: 'assistant@test.dz', role: 'assistant', membre: null, actif: true, langue: 'fr', ...meta });
  await adminSet('clients/cli_nour', {
    nom: 'Boutique Nour', nomRecherche: 'boutique nour', telephone: '', telKey: '', instagram: '', notes: '', studio: false, archive: false,
    soldeOuvertureDzd: 0, soldeDzd: 20000, detteDepuis: S.today, creditMaxDzd: null, promesse: null, derniereRelance: null, source: 'app', ...meta });
  await adminSet('offres/off_pack7', { nom: 'Pack 7 jours', prixDzd: 30000, budgetUsdCents: 10000, dureeJours: 7, actif: true, source: 'app', ...meta });
  await adminSet('employes/douaa', { nom: 'Douaa', actif: true, chefId: null, objectifMensuel: 0, sansPrime: false, ...meta });
  await adminSet('contratsPaie/douaa', { salaireBaseDzd: 45678, ...meta });
  await adminSet('dossiersRh/douaa', { poste: 'Media buyer', contrat: 'CDI', droitAnnuel: 30, telephone: '0555 SECRET', notes: 'note RH privée', ...meta, source: 'app' });
  await adminSet('conges/cg_1', { employeId: 'douaa', type: 'annuel', du: `${S.today.slice(0, 4)}-03-01`, au: `${S.today.slice(0, 4)}-03-05`, jours: 4, note: '', source: 'app', ...meta });
  void now;
}

describe('À valider par moi (navigateur + émulateurs)', { skip: SAUTER, timeout: 600_000 }, () => {
  let navigateur, serveur;
  before(async () => {
    await viderEmulateurs();
    await semer();
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => { await navigateur?.close(); serveur?.close(); });

  it('assistant (REST) : 4 propositions en un commit chacune, doublon refusé, rien dans l\'argent, tout lisible (lot 29), aucune écriture ailleurs', async () => {
    const jeton = await jetonDe('assistant@test.dz');
    assert.ok(jeton);
    const p = P(S.today);
    for (const type of ['frais', 'encaissement', 'sponsor', 'paie']) {
      const r = await proposerRest(jeton, type, `e2e-${type}`, p[type], type === 'frais' ? 'Photo du ticket reçue' : '');
      assert.ok(r.ok, `${type} : ${r.status} ${await r.text()}`);
    }
    // rejouer la même clé : refusé (aucune modification possible)
    assert.equal((await proposerRest(jeton, 'frais', 'e2e-frais', p.frais)).ok, false);
    // sans compteur : refusé (plafond imposé)
    const sans = await rest(jeton, `${docs()}:commit`, { method: 'POST', body: JSON.stringify({ writes: [{
      update: { name: `${racineDocs}/propositionsAssistant/pa_e2e-seul`, fields: champs({ type: 'frais', cle: 'e2e-seul', payload: p.frais, motif: '', source: 'assistant', statut: 'a_valider', createdBy: uidAssistant }) },
      updateTransforms: [{ fieldPath: 'creeLe', setToServerValue: 'REQUEST_TIME' }] }] }) });
    assert.equal(sans.ok, false);
    assert.equal((await adminGet('compteursAssistant/propositions')).n, 4);
    for (const col of ['depenses', 'encaissements', 'operations']) assert.equal((await adminList(col)).length, 0, col);
    assert.equal((await adminGet('clients/cli_nour')).soldeDzd, 20000);
    // congés, paie, RH, proposition et audit : LISIBLES (lot 29, D31 « Tout lire ») ; jamais modifiables ni supprimables
    assert.equal((await rest(jeton, `${docs()}/conges/cg_1`)).status, 200);
    assert.notEqual((await rest(jeton, `${docs()}/dossiersRh/douaa`)).status, 403);
    assert.notEqual((await rest(jeton, `${docs()}/contratsPaie/douaa`)).status, 403);
    assert.equal((await rest(jeton, `${docs()}/conges/cg_1`, { method: 'DELETE' })).status, 403);
    assert.equal((await rest(jeton, `${docs()}/propositionsAssistant/pa_e2e-frais`)).status, 200);
    assert.equal((await rest(jeton, `${docs()}/propositionsAssistant/pa_e2e-frais`, { method: 'DELETE' })).status, 403);
    assert.equal((await rest(jeton, `${docs()}/auditAssistant/pa_e2e-frais_creation`)).status, 200);
    assert.equal((await rest(jeton, `${docs()}/auditAssistant/pa_e2e-frais_creation`, { method: 'DELETE' })).status, 403);
    assert.equal((await adminList('auditAssistant')).length, 4);
  });

  it('admin (390 px) : « À valider (4) », valider frais / paiement / sponsor (choix du client), refuser la paie avec motif', async () => {
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/alertes', titre: 'Alertes et suivi' });
    await page.locator('#btn-a-valider', { hasText: 'À valider (4)' }).waitFor();
    await page.locator('#btn-a-valider').click();
    await page.getByRole('heading', { level: 1, name: 'À valider par moi' }).waitFor();
    await page.locator('#avalider-resume', { hasText: '4 à valider (au plus 200)' }).waitFor();
    assert.equal(await page.locator('[id^="avalider-pa_"]').count(), 4);
    await controlesMiseEnPage(page);

    // 1. Frais
    assert.equal(await adminGet('depenses/pa_e2e-frais'), null, 'rien avant validation');
    await page.locator('#avalider-ok-pa_e2e-frais').click();
    await page.locator('dialog.modale').getByRole('button', { name: 'Valider' }).click();
    await page.getByText('Validé et enregistré.').waitFor();
    const dep = await adminGet('depenses/pa_e2e-frais');
    assert.equal(dep.montantDzd, 1200);
    assert.equal(dep.categorie, 'transport');
    const pf = await adminGet('propositionsAssistant/pa_e2e-frais');
    assert.equal(pf.statut, 'validee');
    assert.equal(pf.refId, 'pa_e2e-frais');
    assert.equal(pf.refCollection, 'depenses');
    assert.ok(pf.valideePar);
    assert.ok(await adminGet('auditAssistant/pa_e2e-frais_validation'));
    assert.equal((await adminGet('compteursAssistant/propositions')).n, 3);

    // 2. Paiement reçu (client connu) : le solde du client baisse
    await page.locator('#avalider-ok-pa_e2e-encaissement').click();
    await page.locator('dialog.modale').getByRole('button', { name: 'Valider' }).click();
    await page.getByText('Validé et enregistré.').first().waitFor();
    await page.locator('#avalider-ok-pa_e2e-encaissement').waitFor({ state: 'detached' });
    assert.equal((await adminGet('encaissements/pa_e2e-encaissement')).montantDzd, 15000);
    assert.equal((await adminGet('clients/cli_nour')).soldeDzd, 5000);

    // 3. Sponsor sans client connu : l'admin choisit le client
    await page.locator('#avalider-ok-pa_e2e-sponsor').click();
    const dlg = page.locator('dialog.modale').last();
    await dlg.getByRole('heading', { name: 'Choisir le client' }).waitFor();
    await dlg.getByText('L’assistant a écrit : « Nour (boutique) ».').waitFor();
    await choisirClient(dlg, 'clientId', 'Nour', 'Boutique Nour');
    await dlg.getByRole('button', { name: 'Valider' }).click();
    await page.locator('dialog.modale').last().getByRole('button', { name: 'Valider' }).click();
    await page.locator('#avalider-ok-pa_e2e-sponsor').waitFor({ state: 'detached' });
    const op = await adminGet('operations/pa_e2e-sponsor');
    assert.equal(op.clientId, 'cli_nour');
    assert.equal(op.statut, 'en_attente');
    assert.equal(op.tauxAchat > 0, true);
    assert.equal((await adminGet('clients/cli_nour')).soldeDzd, 35000);

    // 4. Refuser la paie : motif obligatoire
    await page.locator('#avalider-ko-pa_e2e-paie').click();
    const dr = page.locator('dialog.modale').last();
    await dr.getByRole('button', { name: 'Refuser' }).click();
    await dr.getByText('Ce champ est obligatoire.').waitFor();
    await dr.getByLabel('Motif du refus').fill('Acompte déjà versé en main propre');
    await dr.getByRole('button', { name: 'Refuser' }).click();
    await page.getByText('Proposition refusée.').waitFor();
    const pp = await adminGet('propositionsAssistant/pa_e2e-paie');
    assert.equal(pp.statut, 'refusee');
    assert.equal(pp.motifRefus, 'Acompte déjà versé en main propre');
    assert.equal(await adminGet('depenses/pa_e2e-paie'), null);
    assert.equal((await adminGet('auditAssistant/pa_e2e-paie_refus')).motif, 'Acompte déjà versé en main propre');
    assert.equal((await adminGet('compteursAssistant/propositions')).n, 0);
    await page.locator('#avalider-resume', { hasText: '0 à valider' }).waitFor();

    // historique : toutes les propositions restent (aucune suppression), avec leur trace
    await page.locator('#avalider-filtre-etat').selectOption('tous');
    assert.equal(await page.locator('[id^="avalider-trace-"]').count(), 4);
    await page.locator('#avalider-trace-pa_e2e-paie', { hasText: 'Acompte déjà versé' }).waitFor();
    assert.equal((await adminList('propositionsAssistant')).length, 4);
    await controlesMiseEnPage(page);
    assert.deepEqual(erreurs.filter((e) => !/permission|insufficient/i.test(e)), []);
    await contexte.close();
  });

  it('Paie › « Envoyer à l\'assistant » : net / payé / reste et congés seulement ; l\'assistant lit, l\'équipe non', async () => {
    const { page, contexte } = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/equipe/paie', titre: 'Paie de l’équipe' });
    await page.locator('#btn-paie-assistant').click();
    await page.getByText('Envoyé à l’assistant (1 employés).').waitFor();
    const proj = await adminGet('paieAssistant/douaa');
    assert.deepEqual(Object.keys(proj).filter((k) => k !== 'id').sort(),
      ['congesPris', 'droitConges', 'employeId', 'mois', 'netDzd', 'nom', 'payeDzd', 'publieLe', 'publiePar', 'resteDzd', 'soldeConges']);
    assert.equal(proj.netDzd, 45678);
    assert.equal(proj.droitConges, 30);
    assert.equal(proj.congesPris, 4);
    assert.equal(proj.soldeConges, 26);
    const brut = JSON.stringify(proj);
    assert.ok(!brut.includes('SECRET') && !brut.includes('note RH'), 'aucune donnée du dossier RH');
    const jeton = await jetonDe('assistant@test.dz');
    assert.equal((await rest(jeton, `${docs()}/paieAssistant/douaa`)).status, 200);
    const equipe = await jetonDe('douaa@test.dz');
    assert.equal((await rest(equipe, `${docs()}/paieAssistant/douaa`)).status, 403);
    assert.equal((await rest(equipe, `${docs()}/propositionsAssistant/pa_e2e-frais`)).status, 403);
    // retrait : l'assistant ne voit plus rien
    await page.locator('#btn-paie-assistant-retirer').click();
    await page.locator('dialog.modale').getByRole('button', { name: 'Retirer pour l’assistant' }).click();
    await page.getByText('Retiré : l’assistant ne voit plus la paie.').waitFor();
    assert.equal((await adminList('paieAssistant')).length, 0);
    await contexte.close();
  });

  it('équipe : « Réservé au responsable » ; pas de bouton À valider ; arabe (admin, 360 px)', async () => {
    const o = await ouvrirEcran(navigateur, urlBase, { email: 'douaa@test.dz', hash: '#/alertes', titre: 'Alertes et suivi' });
    assert.equal(await o.page.locator('#btn-a-valider').count(), 0);
    await o.page.evaluate(() => { location.hash = '#/alertes/a-valider'; });
    await o.page.getByText('Réservé au responsable').waitFor();
    await o.contexte.close();

    await adminSet(`users/${S.uids.admin}`, { nom: 'Hichem', email: 'admin@test.dz', role: 'admin', membre: 'dirigeant', actif: true, langue: 'ar', ...S.meta });
    const a = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/alertes/a-valider', titre: 'للمصادقة من طرفي', viewport: { width: 360, height: 800 } });
    await a.page.locator('#avalider-filtre-etat').selectOption('tous');
    await a.page.getByText('صودق عليها').first().waitFor();
    assert.equal(await a.page.evaluate(() => document.documentElement.dir), 'rtl');
    await controlesMiseEnPage(a.page);
    await a.contexte.close();
  });

  it('double validation (deux écrans en même temps, puis reprise après coupure) : l\'argent n\'est écrit qu\'une fois', async () => {
    const jeton = await jetonDe('assistant@test.dz');
    const r = await proposerRest(jeton, 'frais', 'e2e-double', P(S.today).frais);
    assert.ok(r.ok, `${r.status} ${await r.text()}`);
    await adminSet(`users/${S.uids.admin}`, { nom: 'Hichem', email: 'admin@test.dz', role: 'admin', membre: 'dirigeant', actif: true, langue: 'fr', ...S.meta });
    const nb = async () => (await adminList('depenses')).length;
    const avant = await nb();
    const ecran = async () => {
      const o = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/alertes/a-valider', titre: 'À valider par moi' });
      await o.page.locator('#avalider-ok-pa_e2e-double').click();
      return o;
    };
    const [a, b] = [await ecran(), await ecran()];
    await Promise.all([a, b].map((o) => o.page.locator('dialog.modale').getByRole('button', { name: 'Valider' }).dblclick()));
    await Promise.all([a, b].map((o) => o.page.getByText('Validé et enregistré.').waitFor()));
    assert.equal(await nb(), avant + 1, 'une seule dépense malgré quatre clics');
    assert.equal((await adminGet('propositionsAssistant/pa_e2e-double')).statut, 'validee');
    await a.contexte.close();
    await b.contexte.close();

    // Coupure entre l'écriture et le marquage « validée » : la dépense existe, la proposition est encore « à valider ».
    const r2 = await proposerRest(jeton, 'frais', 'e2e-reprise', P(S.today).frais);
    assert.ok(r2.ok, `${r2.status} ${await r2.text()}`);
    await adminSet('depenses/pa_e2e-reprise', await adminGet('depenses/pa_e2e-double'));
    const c = await ouvrirEcran(navigateur, urlBase, { email: 'admin@test.dz', hash: '#/alertes/a-valider', titre: 'À valider par moi' });
    await c.page.locator('#avalider-ok-pa_e2e-reprise').click();
    await c.page.locator('dialog.modale').getByRole('button', { name: 'Valider' }).click();
    await c.page.getByText('Validé et enregistré.').waitFor();
    assert.equal(await nb(), avant + 2, 'la reprise retrouve la dépense existante au lieu d\'en écrire une autre');
    assert.equal((await adminGet('propositionsAssistant/pa_e2e-reprise')).statut, 'validee');
    await c.contexte.close();
  });
});
