// Discussion de bout en bout sur l'ÉMULATEUR (jamais la vraie base) : vraies règles firestore.rules, faux claude.
import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { initializeApp, deleteApp } from 'firebase/app';
import { getAuth, connectAuthEmulator, createUserWithEmailAndPassword, signInWithEmailAndPassword } from 'firebase/auth';
import { initializeFirestore, connectFirestoreEmulator, terminate } from 'firebase/firestore';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { demarrerDiscussion } from '../lib/discussion.mjs';
import { demarrerRelais } from '../lib/relais.mjs';
import { jourDe } from '../../../src/core/dates.js';
import { DEMANDE, EXTRACTION } from './donnees.mjs';

assert.ok(process.env.FIRESTORE_EMULATOR_HOST && process.env.FIREBASE_AUTH_EMULATOR_HOST, 'à lancer avec npm run test:emulateur');
const PROJET = 'demo-crm';
const dossier = mkdtempSync(join(tmpdir(), 'discussion-'));
const trace = join(dossier, 'trace.jsonl');
const scenario = join(dossier, 'scenario.json');
process.env.FAUX_DISCUSSION_SCENARIO = scenario;
process.env.RELAIS_MOT_DE_PASSE = 'ne-doit-pas-passer';
const config = { claude: fileURLToPath(new URL('./faux-claude-discussion.mjs', import.meta.url)) };

let env, app, db, uid, discussion, verification;
const messages = [];
const journal = (m) => messages.push(m);
const jouer = (s) => writeFileSync(scenario, JSON.stringify({ trace, ...s }));
const appels = () => (existsSync(trace) ? readFileSync(trace, 'utf8').split('\n').filter(Boolean).map(JSON.parse) : []);
const pause = (ms) => new Promise((f) => setTimeout(f, ms));

before(async () => {
  env = await initializeTestEnvironment({ projectId: PROJET, firestore: { rules: readFileSync(new URL('../../../firestore.rules', import.meta.url), 'utf8') } });
  await env.clearFirestore();
  app = initializeApp({ apiKey: 'demo', projectId: PROJET }, 'discussion-test');
  const auth = getAuth(app);
  connectAuthEmulator(auth, `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}`, { disableWarnings: true });
  const [email, mdp] = ['relais-discussion@x.test', 'motdepasse-test'];
  const cred = await createUserWithEmailAndPassword(auth, email, mdp).catch(() => signInWithEmailAndPassword(auth, email, mdp));
  uid = cred.user.uid;
  db = initializeFirestore(app, {});
  const [h, p] = process.env.FIRESTORE_EMULATOR_HOST.split(':');
  connectFirestoreEmulator(db, h, Number(p));
  await semer(`users/${uid}`, { role: 'assistant', actif: true, membre: null });
  await semer('users/u_eq', { role: 'equipe', actif: true });
  await semer('users/u_adm', { role: 'admin', actif: true });
  await semer('users/u_off', { role: 'equipe', actif: false });
  await semer('users/u_cpt', { role: 'comptable', actif: true });
});
afterEach(async () => { await discussion?.arreter(); await verification?.arreter(); discussion = verification = null; });
after(async () => { await terminate(db); await deleteApp(app); await env.cleanup(); });

async function semer(chemin, donnees) {
  await env.withSecurityRulesDisabled((c) => c.firestore().doc(chemin).set(donnees));
}
async function lire(chemin) {
  let d;
  await env.withSecurityRulesDisabled(async (c) => { d = (await c.firestore().doc(chemin).get()).data(); });
  return d;
}
async function vider() {
  await env.withSecurityRulesDisabled(async (c) => {
    const base = c.firestore();                        // une seule fois par contexte
    for (const col of ['discussions', 'demandesVerification']) {
      for (const d of (await base.collection(col).get()).docs) await d.ref.delete();
    }
  });
  messages.length = 0;
  writeFileSync(trace, '');
  for (const f of ['discussion-en-cours.json', 'discussion-jour.json', 'en-cours.json']) writeFileSync(join(dossier, f), f.includes('jour') ? '{}' : '[]');
}
// Attente longue : l'émulateur coupe parfois l'écoute, le SDK met alors jusqu'à 90 s à se reconnecter.
async function jusqua(condition, quoi) {
  for (const fin = Date.now() + 150_000; Date.now() < fin;) {
    const r = await condition();
    if (r) return r;
    await pause(50);
  }
  throw new Error(`attendu en vain : ${quoi}\n${messages.join('\n')}`);
}
const contexte = JSON.stringify({ compteurs: { sponsorsActifs: 4 }, societe: { totalDettesDzd: 90000 }, tauxAchat: 'SECRET' });
let n = 0;
async function poser(auteur, over = {}) {
  const creeLe = over.creeLe ?? Date.now();
  const chemin = `discussions/${auteur}_${jourDe(creeLe)}_${++n}`;
  await semer(chemin, { uid: auteur, auteurNom: auteur, jour: jourDe(creeLe), question: 'combien de sponsors actifs ?', contexte, langue: 'fr', creeLe, etat: 'en_attente', ...over });
  return chemin;
}
const etatEst = (etat, chemin) => jusqua(async () => { const d = await lire(chemin); return d?.etat === etat && d; }, `${chemin} ${etat}`);
const lancer = (options = {}) => { discussion = demarrerDiscussion({ db, config, journal, dossier, pauseMs: 50, ...options }); };

test('une question reçoit sa réponse (règles réelles), avec un contexte re-filtré selon le rôle', async () => {
  await vider(); jouer({});
  lancer();
  const eq = await poser('u_eq');
  const d = await etatEst('repondu', eq);
  assert.equal(d.reponse, 'Il y a 4 sponsors actifs.');
  assert.ok(d.priseLe <= d.reponduLe);
  await etatEst('repondu', await poser('u_adm'));
  const [a, b] = appels();
  assert.deepEqual(a.env, []);
  assert.deepEqual(a.fichiers, []);
  assert.equal(a.args[a.args.indexOf('--tools') + 1], '');
  assert.match(a.prompt, /sponsorsActifs/);
  assert.doesNotMatch(a.prompt, /SECRET|90000/);        // équipe : pas de totaux de la société
  assert.match(b.prompt, /90000/);
  assert.doesNotMatch(b.prompt, /SECRET/);
  assert.doesNotMatch(messages.join('\n'), /combien|sponsors actifs/);   // le journal ne garde ni question ni réponse
});

for (const [titre, auteur, over, code] of [
  ['compte désactivé', 'u_off', {}, 'compte_refuse'],
  ['comptable', 'u_cpt', {}, 'compte_refuse'],
  ['compte sans profil', 'u_rien', {}, 'compte_refuse'],
  ['question de plus de 24 h', 'u_eq', { creeLe: Date.now() - 25 * 3_600_000 }, 'trop_ancienne'],
  ['contexte illisible', 'u_eq', { contexte: 'pas du json' }, 'contexte_invalide'],
]) {
  test(`${titre} : erreur ${code}, claude n'est pas appelé`, async () => {
    await vider(); jouer({});
    const c = await poser(auteur, over);
    lancer();
    assert.equal((await etatEst('erreur', c)).erreur, code);
    assert.equal(appels().length, 0);
  });
}

for (const [titre, s, code] of [
  ['claude en panne', { plante: true }, 'claude_erreur'],
  ['claude annonce un outil', { tools: ['Read'] }, 'outil_non_autorise'],
  ['claude annonce un connecteur', { mcp: [{ name: 'x' }] }, 'outil_non_autorise'],
  ['claude appelle un outil', { outil: 'Bash' }, 'outil_non_autorise'],
]) {
  test(`${titre} : deux essais puis erreur, jamais de réponse`, async () => {
    await vider(); jouer(s);
    const c = await poser('u_eq');
    lancer();
    const d = await etatEst('erreur', c);
    assert.equal(d.erreur, code);
    assert.equal(d.reponse, undefined);
    assert.equal(appels().length, 2);
  });
}

test('limite du jour : au-delà, erreur sans appeler claude, même après un redémarrage', async () => {
  await vider(); jouer({});
  lancer({ maxParJour: 1 });
  await etatEst('repondu', await poser('u_eq'));
  await discussion.arreter();
  lancer({ maxParJour: 1 });
  assert.equal((await etatEst('erreur', await poser('u_eq'))).erreur, 'limite_jour');
  assert.equal(appels().length, 1);
});

test('reprise : les « en cours » interrompues ou abandonnées sont reprises, une prise récente d\'un autre est laissée', async () => {
  await vider(); jouer({});
  const vieille = await poser('u_eq', { etat: 'en_cours', priseLe: Date.now() - 3_600_000, creeLe: Date.now() - 3_600_000 });
  const mienne = await poser('u_eq', { etat: 'en_cours', priseLe: Date.now() });
  const autre = await poser('u_eq', { etat: 'en_cours', priseLe: Date.now() });
  writeFileSync(join(dossier, 'discussion-en-cours.json'), JSON.stringify([mienne.split('/')[1]]));
  lancer();
  await etatEst('repondu', vieille);
  await etatEst('repondu', mienne);
  assert.equal((await lire(autre)).etat, 'en_cours');
});

test('arrêt pendant une réponse : la question revient en attente', async () => {
  await vider(); jouer({ attendreMs: 20_000 });
  const c = await poser('u_eq');
  lancer();
  await jusqua(() => appels().length === 1, 'appel');
  await discussion.arreter(); discussion = null;
  assert.equal((await lire(c)).etat, 'en_attente');
});

test('une seule question à la fois, dans l\'ordre', async () => {
  await vider(); jouer({ attendreMs: 2500 }); // assez long pour voir « en_cours » même sur une machine chargée
  const a = await poser('u_eq', { creeLe: Date.now() - 2000 });
  const b = await poser('u_eq');
  lancer();
  await etatEst('en_cours', a);
  assert.equal((await lire(b)).etat, 'en_attente');
  await etatEst('repondu', b);
});

test('une question n\'attend pas derrière une vérification de sponsor', async () => {
  await vider(); jouer({});
  const lente = join(dossier, 'verif.json');
  process.env.FAUX_CLAUDE_SCENARIO = lente;
  writeFileSync(lente, JSON.stringify({ trace: join(dossier, 'verif.jsonl'), sortie: EXTRACTION, attendreMs: 60_000 }));
  await semer('demandesVerification/ver_ope_1', DEMANDE);
  const cfg = { claude: fileURLToPath(new URL('./faux-claude.mjs', import.meta.url)), serveurMeta: 'm', serveurTiktok: 't', delaiMs: 300_000 };
  verification = await demarrerRelais({ db, uid, config: cfg, journal, dossier });
  await etatEst('en_cours', 'demandesVerification/ver_ope_1');
  lancer();
  await etatEst('repondu', await poser('u_eq'));
  assert.equal((await lire('demandesVerification/ver_ope_1')).etat, 'en_cours');
});

test('écoute refusée (règles absentes, compte retiré) : écrit au journal et réessaie, sans rien arrêter', async () => {
  await vider(); jouer({});
  await semer(`users/${uid}`, { role: 'assistant', actif: false, membre: null });
  const c = await poser('u_eq');
  lancer({ reecouteMs: 200 });
  await jusqua(() => messages.some((m) => m.includes('discussion indisponible')), 'indisponible');
  await semer(`users/${uid}`, { role: 'assistant', actif: true, membre: null });
  await etatEst('repondu', c);
});
