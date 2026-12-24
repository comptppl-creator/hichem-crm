// Bout en bout sur l'ÉMULATEUR (jamais la vraie base) : vraies règles firestore.rules, faux claude.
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
import { demarrerRelais } from '../lib/relais.mjs';
import { chargerConfig } from '../lib/config.mjs';
import { DEMANDE, EXTRACTION } from './donnees.mjs';

assert.ok(process.env.FIRESTORE_EMULATOR_HOST && process.env.FIREBASE_AUTH_EMULATOR_HOST, 'à lancer avec npm run test:emulateur');
const PROJET = 'demo-crm';
const dossier = mkdtempSync(join(tmpdir(), 'relais-'));
const trace = join(dossier, 'trace.jsonl');
const scenario = join(dossier, 'scenario.json');
process.env.FAUX_CLAUDE_SCENARIO = scenario;
process.env.RELAIS_MOT_DE_PASSE = 'ne-doit-pas-passer';
const config = chargerConfig({ RELAIS_EMAIL: 'relais@x.test', RELAIS_MOT_DE_PASSE: 'motdepasse-test', RELAIS_MCP_META: 'm', RELAIS_MCP_TIKTOK: 't',
  RELAIS_CLAUDE: fileURLToPath(new URL('./faux-claude.mjs', import.meta.url)) });

let env, app, db, uid, relais;
const messages = [];
const journal = (m) => messages.push(m);
const jouer = (s) => writeFileSync(scenario, JSON.stringify({ trace, sortie: EXTRACTION, ...s }));
const appels = () => (existsSync(trace) ? readFileSync(trace, 'utf8').split('\n').filter(Boolean).map(JSON.parse) : []);

before(async () => {
  env = await initializeTestEnvironment({ projectId: PROJET, firestore: { rules: readFileSync(new URL('../../../firestore.rules', import.meta.url), 'utf8') } });
  await env.clearFirestore();
  app = initializeApp({ apiKey: 'demo', projectId: PROJET }, 'relais-test');
  const auth = getAuth(app);
  connectAuthEmulator(auth, `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}`, { disableWarnings: true });
  const cred = await createUserWithEmailAndPassword(auth, config.email, config.motDePasse)
    .catch(() => signInWithEmailAndPassword(auth, config.email, config.motDePasse));
  uid = cred.user.uid;
  db = initializeFirestore(app, {});
  const [h, p] = process.env.FIRESTORE_EMULATOR_HOST.split(':');
  connectFirestoreEmulator(db, h, Number(p));
  await semer(`users/${uid}`, { role: 'assistant', actif: true, membre: null });
});
afterEach(async () => { await relais?.arreter(); relais = null; });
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
    for (const d of (await c.firestore().collection('demandesVerification').get()).docs) await d.ref.delete();
  });
  messages.length = 0;
  writeFileSync(trace, '');
  writeFileSync(join(dossier, 'en-cours.json'), '[]');
}
// L'émulateur coupe parfois l'écoute (« RESOURCE_EXHAUSTED … larger than max ») : le SDK attend alors jusqu'à 90 s avant de se
// reconnecter. On patiente donc plus longtemps que ça ; quand tout va bien, la condition est vraie en quelques millisecondes.
async function jusqua(condition, quoi) {
  for (const fin = Date.now() + 150_000; Date.now() < fin;) {
    const r = await condition();
    if (r) return r;
    await new Promise((f) => setTimeout(f, 50));
  }
  throw new Error(`attendu en vain : ${quoi}\n${messages.join('\n')}`);
}
const CHEMIN = 'demandesVerification/ver_ope_1';
const etatEst = (etat, chemin = CHEMIN) => jusqua(async () => { const d = await lire(chemin); return d?.etat === etat && d; }, etat);
// « client hors ligne » juste après une coupure : en vrai, demarrer.bat relance le relais ; ici on réessaie le démarrage.
const lancer = (options = {}) => jusqua(async () => {
  try { relais = await demarrerRelais({ db, uid, config, journal, dossier, ...options }); return true; }
  catch (e) { if (e.code === 'unavailable') return false; throw e; }
}, 'démarrage du relais');

test('une demande en attente reçoit un verdict « vérifié » (règles réelles respectées)', async () => {
  await vider(); jouer();
  await lancer();
  await semer(CHEMIN, DEMANDE);
  const d = await etatEst('verifie');
  assert.equal(d.verdict, 'ok');
  assert.equal(d.verifiePar, uid);
  assert.ok(d.priseEnChargeLe <= d.verifieLe);
  const [a] = appels();
  assert.deepEqual(a.env, []);
  assert.match(a.args[a.args.indexOf('--allowedTools') + 1], /^mcp__m__ads_get_/);
});
test('écart de budget → « ecart » ; le nom de campagne et le compte pub du CRM sont transmis', async () => {
  await vider(); jouer({ sortie: { ...EXTRACTION, budgetUsdCents: 9999 } });
  await semer('operations/ope_1', { campagne: 'Promo hiver', lienPlateforme: 'meta', compteId: 'act_77', campagnesLiees: ['111'], statutLien: 'confirme' });
  await semer(CHEMIN, DEMANDE);
  await lancer();
  const d = await etatEst('ecart');
  assert.equal(d.criteres.budget.plateforme, 9999);
  assert.match(appels()[0].prompt, /Promo hiver[\s\S]*111/);
  assert.match(appels()[0].prompt, /act_77/);
});
for (const [titre, s, code] of [
  ['claude en panne', { plante: true }, 'claude_erreur'],
  ['campagne introuvable', { sortie: { ...EXTRACTION, trouve: false, raison: 'campagne_introuvable' } }, 'campagne_introuvable'],
  ['réponse hors format', { sortie: { verdict: 'ok' } }, 'format_invalide'],
]) {
  test(`${titre} : aucun verdict, la demande revient en attente et n'est pas relancée en boucle`, async () => {
    await vider(); jouer(s);
    await semer(CHEMIN, DEMANDE);
    await lancer();
    await jusqua(() => messages.some((m) => m.includes(code)), code);
    await new Promise((f) => setTimeout(f, 800));
    const d = await lire(CHEMIN);
    assert.equal(d.etat, 'en_attente');
    assert.equal(d.verdict, undefined);
    assert.equal(appels().length, 1);
  });
}
test('trois essais au plus, puis la demande est laissée à un humain', async () => {
  await vider(); jouer({ plante: true });
  await semer(CHEMIN, DEMANDE);
  await lancer({ pauseMs: 100 });
  await jusqua(() => appels().length === 3, '3 essais');
  await new Promise((f) => setTimeout(f, 800));
  assert.equal(appels().length, 3);
  assert.equal((await lire(CHEMIN)).etat, 'en_attente');
});
test('reprise au démarrage : une demande restée « en cours » est reprise ; une prise récente par quelqu\'un d\'autre est laissée', async () => {
  await vider(); jouer();
  await semer(CHEMIN, { ...DEMANDE, etat: 'en_cours', priseEnChargeLe: Date.now() - 3_600_000 });
  await semer('demandesVerification/ver_ope_2', { ...DEMANDE, sponsorId: 'ope_2', etat: 'en_cours', priseEnChargeLe: Date.now() });
  await semer('demandesVerification/ver_ope_3', { ...DEMANDE, sponsorId: 'ope_3', etat: 'en_cours', priseEnChargeLe: Date.now() });
  writeFileSync(join(dossier, 'en-cours.json'), '["ver_ope_3"]');       // celle-ci, c'est le relais qui l'avait prise
  await lancer();
  await etatEst('verifie');
  await etatEst('verifie', 'demandesVerification/ver_ope_3');
  assert.equal((await lire('demandesVerification/ver_ope_2')).etat, 'en_cours');
});
test('reprise en marche : une demande restée « en cours » (coupure réseau) est reprise sans redémarrer', async () => {
  await vider(); jouer();
  await lancer({ repriseMs: 200 });
  writeFileSync(join(dossier, 'en-cours.json'), '["ver_ope_1"]');
  await semer(CHEMIN, { ...DEMANDE, etat: 'en_cours', priseEnChargeLe: Date.now() });
  await etatEst('verifie');
});
test('reprise : une vieille « en cours » confiée à un contrôleur humain lui reste', async () => {
  await vider(); jouer();
  await semer(CHEMIN, { ...DEMANDE, controleur: 'u_controleur', executant: 'u_equipe', etat: 'en_cours', priseEnChargeLe: Date.now() - 3_600_000 });
  await lancer();
  assert.equal((await lire(CHEMIN)).etat, 'en_cours');
});
test('arrêt pendant une vérification : la demande revient en attente', async () => {
  await vider(); jouer({ attendreMs: 20_000 });
  await semer(CHEMIN, DEMANDE);
  await lancer();
  await jusqua(() => appels().length === 1, 'appel');
  await relais.arreter(); relais = null;
  assert.equal((await lire(CHEMIN)).etat, 'en_attente');
});
test('un compte qui n\'est pas l\'assistant est refusé', async () => {
  await vider();
  await semer(`users/${uid}`, { role: 'equipe', actif: true, membre: null });
  await assert.rejects(demarrerRelais({ db, uid, config, journal, dossier }), /assistant/);
  await semer(`users/${uid}`, { role: 'assistant', actif: true, membre: null });
});
test('une demande confiée à un contrôleur humain n\'est pas prise par le relais', async () => {
  await vider(); jouer();
  await semer(CHEMIN, { ...DEMANDE, controleur: 'u_controleur', executant: 'u_equipe', demandeLe: DEMANDE.demandeLe - 1 });
  await semer('demandesVerification/ver_ope_2', { ...DEMANDE, sponsorId: 'ope_2', controleur: 'assistant', executant: 'u_equipe' });
  await lancer();
  await etatEst('verifie', 'demandesVerification/ver_ope_2');
  assert.equal((await lire(CHEMIN)).etat, 'en_attente');
  assert.equal(appels().length, 1);
});
