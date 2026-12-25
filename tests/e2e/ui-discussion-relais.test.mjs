// =============================================================================
// tests/e2e/ui-discussion-relais.test.mjs — « Demander à l'assistante », chaîne COMPLÈTE (émulateurs, règles réelles) :
//   navigateur (employé 390 px, puis admin) → discussions → VRAI relais (outils/relais-assistant/lib/discussion.mjs,
//   compte assistant) → faux claude → réponse affichée sans recharger. Relais arrêté : « PC éteint », puis réponse.
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/ui-discussion-relais.test.mjs"
// Sauté si outils/relais-assistant/node_modules est absent (npm install dans ce dossier).
// Dure plus d'une minute : « PC éteint » n'apparaît qu'après 60 s réelles.
// =============================================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  SAUTER, PROJET, MDP, RACINE, playwright, adminSet, adminGet, viderEmulateurs, creerCompte, semerBase, serveurStatique,
  ouvrirEcran, controlesMiseEnPage,
} from './lot-ui-c-outils.mjs';
import { normaliser } from '../../src/core/text.js';

const RELAIS = join(RACINE, 'outils/relais-assistant');
const SAUTER_ICI = SAUTER || (existsSync(join(RELAIS, 'node_modules/firebase'))
  ? false : 'outils/relais-assistant/node_modules absent (npm install dans ce dossier)');

// Valeurs reconnaissables des champs que l'extrait ne doit jamais contenir.
const TAUX = 26173;
const BUDGET_USD = 31337;
const SALAIRE = 777111;
const MARGE = 888222;
const AUTRE_DETTE = 990000;
const TOTAL_DETTES = 25000 + AUTRE_DETTE;
const NOMS_INTERDITS = /tauxAchat|budgetUsdCents|montantUsdCents|salaire|paie[^m]|marge|cout|coût|performance|telKey|createdBy|SECRET|0666999999/i;
const VALEURS_INTERDITES = [TAUX, BUDGET_USD, SALAIRE, MARGE].map(String);
const REPONSE_EQUIPE = 'La Perle doit 25 000 DA.\n<b>texte brut</b>';
const REPONSE_ADMIN = 'Gros Débiteur doit le plus.';

let S, urlBase, dossier, trace, scenario;

const appels = () => (existsSync(trace) ? readFileSync(trace, 'utf8').split('\n').filter(Boolean).map(JSON.parse) : []);
const jouer = (s) => writeFileSync(scenario, JSON.stringify({ trace, ...s }));
const idQ = (uid, n) => `${uid}_${S.today}_${n}`;
const echange = (page, id) => page.locator(`.discu-echange[data-id="${id}"]`);
const etat = (page, id, e) => page.locator(`.discu-echange[data-id="${id}"][data-etat="${e}"]`);
/** Bloc <donnees> du prompt reçu par le faux claude. */
const donnees = (appel) => JSON.parse(appel.prompt.match(/<donnees>\n([\s\S]*?)\n<\/donnees>/)[1]);

async function semer() {
  S = await semerBase();
  const { uids, now, today, meta } = S;
  uids.assistant = await creerCompte('assistant@test.dz');
  await adminSet(`users/${uids.assistant}`, { nom: 'Assistant', email: 'assistant@test.dz', role: 'assistant', actif: true, membre: null, ...meta });
  const client = (id, nom, extra) => adminSet(`clients/${id}`, {
    nom, nomRecherche: normaliser(nom), telephone: '', telKey: '', instagram: '', notes: '', studio: false, archive: false,
    soldeOuvertureDzd: 0, soldeDzd: 0, detteDepuis: null, creditMaxDzd: null, promesse: null, derniereRelance: null, source: 'app', ...meta, ...extra,
  });
  await client('cli_perle', 'La Perle', { soldeDzd: 25000, detteDepuis: today, telephone: '0555123456', telKey: '555123456', notes: 'SECRET interne' });
  await client('cli_gros', 'Gros Débiteur', { soldeDzd: AUTRE_DETTE, detteDepuis: today, telephone: '0666999999' });
  await adminSet('operations/ope_1', {
    clientId: 'cli_perle', clientNom: 'La Perle', offreId: null, libelle: 'Pack Été', plateforme: 'meta', comptePubId: null, prixDzd: 12000,
    budgetUsdCents: BUDGET_USD, tauxAchat: TAUX, margeDzd: MARGE, dureeJours: 7, date: today, commandeLe: now, statut: 'lance',
    executePar: 'douaa', enregistrePar: uids.admin, dateExecution: now, jourExecution: today, verifiePar: null, erreur: null,
    nbErreurs: 0, stockUsd: true, note: 'SECRET op', source: 'app', ...meta,
  });
  await adminSet('encaissements/enc_1', {
    clientId: 'cli_perle', clientNom: 'La Perle', date: today, caisse: 'liquide', montantDzd: 4321, montantUsdCents: null,
    operationId: null, note: 'SECRET enc', source: 'app', ...meta, createdBy: uids.douaa,
  });
  await adminSet('paies/paie_1', { membre: 'douaa', salaireDzd: SALAIRE, mois: today.slice(0, 7), ...meta });
}

async function poser(page, uid, n, question) {
  await page.locator('#discu-question').fill(question);
  await page.locator('#btn-envoyer-question').click();
  await echange(page, idQ(uid, n)).waitFor();
}

/** La réponse arrive à l'écran sans recharger (repère posé sur la page avant). */
async function reponseAffichee(page, id, attendue) {
  await etat(page, id, 'repondu').waitFor({ timeout: 150_000 });
  assert.equal(await echange(page, id).locator('.discu-reponse').textContent(), attendue);
  assert.equal(await page.evaluate(() => window.__sansRechargement), 1, 'la page a été rechargée');
  const d = await adminGet(`discussions/${id}`);
  assert.equal(d.etat, 'repondu');
  assert.equal(d.reponse, attendue);
}

function sansOutil(appel) {
  const a = appel.args;
  assert.equal(a[a.indexOf('--tools') + 1], '');
  assert.equal(a.filter((x) => x === '--tools').length, 1);
  assert.ok(a.includes('--strict-mcp-config'));
  assert.equal(a[a.indexOf('--permission-mode') + 1], 'dontAsk');
  for (const interdit of ['--allowedTools', '--allowed-tools', '--mcp-config', '--add-dir', '--dangerously-skip-permissions']) {
    assert.ok(!a.includes(interdit), `argument interdit : ${interdit}`);
  }
  assert.deepEqual(appel.env, [], 'identifiants ou clé API transmis à claude');
  assert.deepEqual(appel.fichiers, [], 'dossier de travail non vide');
}

describe('Discussion : écran → vrai relais → écran', { skip: SAUTER_ICI, timeout: 600_000 }, () => {
  let navigateur, serveur, relais, lancer;
  const journal = [];
  before(async () => {
    await viderEmulateurs();
    await semer();
    dossier = mkdtempSync(join(tmpdir(), 'discussion-relais-'));
    trace = join(dossier, 'trace.jsonl');
    scenario = join(dossier, 'scenario.json');
    process.env.FAUX_DISCUSSION_SCENARIO = scenario;
    process.env.RELAIS_MOT_DE_PASSE = 'ne-doit-pas-passer';
    process.env.ANTHROPIC_API_KEY = 'ne-doit-pas-passer';
    const { lancerRelaisE2E } = await import('../../outils/relais-assistant/tests/relais-discussion-e2e.mjs');
    const config = { claude: join(RELAIS, 'tests/faux-claude-discussion.mjs') };
    lancer = () => lancerRelaisE2E({
      projet: PROJET, email: 'assistant@test.dz', motDePasse: MDP, dossier, config, journal: (m) => journal.push(m),
    });
    serveur = await serveurStatique();
    urlBase = `http://127.0.0.1:${serveur.address().port}`;
    navigateur = await playwright.chromium.launch();
  });
  after(async () => {
    await relais?.arreter();
    await navigateur?.close();
    serveur?.close();
    delete process.env.RELAIS_MOT_DE_PASSE;
    delete process.env.ANTHROPIC_API_KEY;
    if (dossier) rmSync(dossier, { recursive: true, force: true });
  });

  it('employé (390 px) : relais arrêté → « PC éteint », relais lancé → réponse ; rien d\'interdit reçu par claude', async () => {
    const uid = S.uids.douaa;
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase,
      { email: 'douaa@test.dz', hash: '#/assistante', titre: 'Demander à l’assistante' });
    await page.evaluate(() => { window.__sansRechargement = 1; });
    jouer({ reponse: REPONSE_EQUIPE });

    await poser(page, uid, 1, 'Combien doit La Perle ?');
    await etat(page, idQ(uid, 1), 'envoyee').waitFor();
    await etat(page, idQ(uid, 1), 'pc_eteint').waitFor({ timeout: 90_000 });
    assert.match(await echange(page, idQ(uid, 1)).textContent(), /semble éteint/);
    assert.equal((await adminGet(`discussions/${idQ(uid, 1)}`)).etat, 'en_attente');
    assert.equal(appels().length, 0);

    relais = await lancer();
    await reponseAffichee(page, idQ(uid, 1), REPONSE_EQUIPE);
    assert.equal(await page.locator('#discu-liste b').count(), 0);

    // Relais déjà lancé : deuxième question, qui réclame des données interdites
    await poser(page, uid, 2, 'La Perle : quel taux d’achat, quelle marge, quel salaire, total des dettes ?');
    await reponseAffichee(page, idQ(uid, 2), REPONSE_EQUIPE);

    assert.equal(appels().length, 2);
    for (const a of appels()) {
      sansOutil(a);
      const d = donnees(a);
      assert.deepEqual(d.clients.map((c) => c.nom), ['La Perle']);
      assert.equal(d.clients[0].soldeDzd, 25000);
      assert.equal(d.clients[0].sponsors[0].libelle, 'Pack Été');
      assert.equal(d.societe, undefined, 'totaux de la société envoyés à l’équipe');
      const brut = JSON.stringify(d);
      assert.doesNotMatch(brut, NOMS_INTERDITS);
      for (const v of [...VALEURS_INTERDITES, String(AUTRE_DETTE), String(TOTAL_DETTES), 'Gros']) {
        assert.ok(!a.prompt.includes(v), `valeur interdite reçue par claude : ${v}\n${a.prompt}`);
      }
    }
    await controlesMiseEnPage(page);
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });

  it('admin : réponse à l\'écran, totaux de dettes reçus, toujours ni taux, ni budget USD, ni paie, ni marge, ni outil', async () => {
    const uid = S.uids.admin;
    const { page, contexte, erreurs } = await ouvrirEcran(navigateur, urlBase,
      { email: 'admin@test.dz', hash: '#/assistante', titre: 'Demander à l’assistante', viewport: { width: 1280, height: 800 } });
    await page.evaluate(() => { window.__sansRechargement = 1; });
    jouer({ reponse: REPONSE_ADMIN });
    await poser(page, uid, 1, 'Qui nous doit le plus ?');
    await reponseAffichee(page, idQ(uid, 1), REPONSE_ADMIN);

    assert.equal(appels().length, 3);
    const a = appels()[2];
    sansOutil(a);
    const d = donnees(a);
    assert.equal(d.societe.totalDettesDzd, TOTAL_DETTES);
    assert.equal(d.societe.plusGrosDebiteurs[0].nom, 'Gros Débiteur');
    assert.doesNotMatch(JSON.stringify(d), NOMS_INTERDITS);
    for (const v of VALEURS_INTERDITES) assert.ok(!a.prompt.includes(v), `valeur interdite reçue par claude : ${v}`);
    assert.ok(!journal.join('\n').includes('nous doit'), 'question écrite dans le journal du relais');
    assert.deepEqual(erreurs, []);
    await contexte.close();
  });
});
