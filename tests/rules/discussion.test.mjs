// Discussion avec l'assistante (core/discussion.js, docs/discussion-assistante.md) : droits sur `discussions`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  env, U, seed, ok, ko, creer, modifier, lire, supprimer, db, getDocs, collection, query, where, sans, jourDe,
  lireSansRegles, deleteField,
} from './helpers.mjs';

await env();

// Comptes propres à ce fichier : les identifiants `uid_jour_n` ne se marchent jamais dessus.
const EQ = 'disc_equipe';
const EQ2 = 'disc_equipe2';
const COMPTA = 'disc_compta';
const profilDe = (nom, role, actif = true) => ({ nom, role, actif, membre: null, email: `${nom}@test.local`, langue: 'fr' });
await seed(`users/${EQ}`, profilDe('Douaa test', 'equipe'));
await seed(`users/${EQ2}`, profilDe('Ryma test', 'equipe'));
await seed(`users/${COMPTA}`, profilDe('Compta test', 'comptable'));
const NOMS = { [EQ]: 'Douaa test', [EQ2]: 'Ryma test', [COMPTA]: 'Compta test', [U.admin]: 'Dirigeant', [U.assistant]: U.assistant, [U.inactif]: 'x' };

const question = (uid, over = {}) => {
  const creeLe = over.creeLe ?? Date.now();
  return {
    uid, auteurNom: NOMS[uid] ?? 'x', jour: jourDe(creeLe), question: 'combien de sponsors actifs ?',
    contexte: '{"compteurs":{"sponsorsActifs":4}}', langue: 'fr', creeLe, etat: 'en_attente', ...over,
  };
};
const chemin = (d, n, uid = d.uid) => `discussions/${uid}_${d.jour}_${n}`;
const poser = (uid, n, over = {}) => { const d = question(uid, over); return creer(uid, chemin(d, n), d); };
let rang = 0;
/** Question semée sans règles, pour les lectures et les réponses. */
async function semee(uid, over = {}) {
  const d = question(uid, over);
  const c = `discussions/${uid}_${d.jour}_s${++rang}`;
  await seed(c, d);
  return c;
}

test('création : admin et équipe actifs, n de 1 à 20', async () => {
  for (const [uid, n] of [[EQ, 1], [EQ, 9], [EQ, 10], [EQ, 19], [EQ, 20], [U.admin, 1]]) await ok(poser(uid, n));
  await ok(poser(EQ, 2, { question: 'q'.repeat(500), contexte: 'c'.repeat(20000), langue: 'ar' }));
});

test('création refusée : numéro hors 1..20 ou mal écrit', async () => {
  for (const n of [0, 21, 100, '01', '020', '1a', 'a', '', '1_1', -1]) await ko(poser(EQ2, n));
  const d = question(EQ2);
  await ko(creer(EQ2, `discussions/${EQ2}_${d.jour}`, d));
  await ko(creer(EQ2, 'discussions/libre', d));
  await ko(creer(EQ2, `discussions/${EQ2}_2020-01-01_1`, d));            // jour de l'id ≠ jour du document
});

test('création refusée : au nom d\'un autre, comptable, assistant, désactivé, sans profil, anonyme', async () => {
  const autre = question(EQ);
  await ko(creer(EQ2, chemin(autre, 3), autre));                          // uid et id d'un autre
  await ko(creer(EQ2, chemin(autre, 3, EQ2), autre));                     // mon id, uid d'un autre
  await ko(creer(EQ2, chemin(autre, 3), { ...autre, uid: EQ2, auteurNom: NOMS[EQ2] }));   // id d'un autre
  for (const uid of [COMPTA, U.assistant, U.inactif, U.adminInactif, U.sansProfil]) await ko(poser(uid, 3));
  const d = question(EQ);
  await ko(creer('anonyme', chemin(d, 3), d));
});

test('création refusée : champs, types, tailles, dates', async () => {
  const essai = async (patch, enleve) => {
    let d = { ...question(EQ2), ...patch };
    if (enleve) d = sans(d, enleve);
    await ko(creer(EQ2, `discussions/${EQ2}_${patch.jour ?? question(EQ2).jour}_4`, d));
  };
  for (const champ of ['uid', 'auteurNom', 'jour', 'question', 'contexte', 'langue', 'creeLe', 'etat']) await essai({}, champ);
  for (const patch of [
    { reponse: 'déjà répondu' }, { priseLe: Date.now() }, { plus: 1 },
    { etat: 'en_cours' }, { etat: 'repondu' }, { langue: 'en' }, { auteurNom: 'Dirigeant' }, { auteurNom: 5 },
    { question: '' }, { question: 'q'.repeat(501) }, { question: 5 }, { question: ['q'] },
    { contexte: 'c'.repeat(20001) }, { contexte: '' }, { contexte: { a: 1 } },
    { creeLe: Date.now() - 3_600_000 }, { creeLe: Date.now() + 3_600_000 }, { creeLe: 'hier' },
    { jour: '2020-01-01' }, { jour: jourDe(Date.now() + 2 * 86_400_000) },
  ]) await essai(patch);
});

test('une question posée ne se réécrit pas et ne se supprime pas', async () => {
  const d = question(EQ);
  await ok(creer(EQ, chemin(d, 5), d));
  await ko(creer(EQ, chemin(d, 5), { ...d, question: 'autre' }));
  for (const uid of [EQ, U.admin]) await ko(modifier(uid, chemin(d, 5), { question: 'autre' }));
  for (const uid of [EQ, U.admin]) await ko(modifier(uid, chemin(d, 5), { etat: 'repondu', reponse: 'x', reponduLe: Date.now() }));
  for (const uid of [EQ, U.admin, U.assistant]) await ko(supprimer(uid, chemin(d, 5)));
});

test('lecture : les siennes, l\'admin et l\'assistant ; jamais comptable, désactivé, sans profil, anonyme', async () => {
  const c = await semee(EQ);
  for (const uid of [EQ, U.admin, U.assistant]) await ok(lire(uid, c));
  for (const uid of [EQ2, COMPTA, U.assistantInactif, U.inactif, U.adminInactif, U.sansProfil, 'anonyme']) await ko(lire(uid, c));
  // un compte comptable ou désactivé ne lit même pas un document à son nom
  await ko(lire(COMPTA, await semee(COMPTA)));
  await ko(lire(U.inactif, await semee(U.inactif)));
});

test('listes : exactement les requêtes de l\'écran et du relais', async () => {
  const c = await semee(EQ);
  const { jour } = await lireSansRegles(c);
  const chercher = async (uid, ...filtres) => getDocs(query(collection(await db(uid), 'discussions'), ...filtres.map(([k, v]) => where(k, '==', v))));
  const r = await ok(chercher(EQ, ['uid', EQ], ['jour', jour]));
  assert.ok(r.docs.every((d) => d.data().uid === EQ) && r.size > 0);
  await ok(chercher(U.admin, ['uid', U.admin], ['jour', jour]));
  await ok(chercher(U.admin, ['jour', jour]));
  await ok(chercher(U.assistant, ['etat', 'en_attente']));
  await ok(chercher(U.assistant, ['etat', 'en_cours']));
  await ko(chercher(EQ2, ['uid', EQ], ['jour', jour]));
  await ko(chercher(EQ, ['jour', jour]));
  await ko(chercher(EQ, ['etat', 'en_attente']));
  await ko(chercher(EQ));
  for (const uid of [COMPTA, U.inactif]) await ko(chercher(uid, ['uid', uid], ['jour', jour]));
  await ko(chercher(U.assistantInactif, ['etat', 'en_attente']));
  await ko(chercher('anonyme', ['etat', 'en_attente']));
});

test('relais : prendre, rendre, reprendre, répondre ; la réponse est figée', async () => {
  const c = await semee(EQ);
  const relais = (patch) => modifier(U.assistant, c, patch);
  await ok(relais({ etat: 'en_cours', priseLe: Date.now() }));
  await ok(relais({ etat: 'en_attente' }));
  await ok(relais({ etat: 'en_cours', priseLe: Date.now() }));
  await ok(relais({ etat: 'repondu', reponse: 'r'.repeat(4000), reponduLe: Date.now() }));
  for (const patch of [
    { etat: 'en_attente' }, { etat: 'en_cours', priseLe: Date.now() }, { reponse: 'autre' },
    { etat: 'erreur', erreur: 'x', reponduLe: Date.now() }, { reponse: deleteField() },
  ]) await ko(relais(patch));
});

test('relais : une erreur est définitive', async () => {
  const c = await semee(EQ, { etat: 'en_cours', priseLe: Date.now() });
  await ok(modifier(U.assistant, c, { etat: 'erreur', erreur: 'e'.repeat(80), reponduLe: Date.now() }));
  await ko(modifier(U.assistant, c, { etat: 'en_attente' }));
  await ko(modifier(U.assistant, c, { etat: 'repondu', reponse: 'x', reponduLe: Date.now() }));
});

test('relais : transitions, champs et tailles refusés', async () => {
  const attente = await semee(EQ);
  for (const patch of [
    { etat: 'repondu', reponse: 'x', reponduLe: Date.now() }, { etat: 'erreur', erreur: 'x', reponduLe: Date.now() },
    { etat: 'en_cours' }, { etat: 'en_cours', priseLe: 'x' }, { etat: 'en_cours', priseLe: Date.now() + 3_600_000 },
    { etat: 'en_cours', priseLe: Date.now() - 3_600_000 }, { etat: 'en_cours', priseLe: Date.now(), question: 'autre' },
    { priseLe: Date.now() }, { contexte: '{}' },
  ]) await ko(modifier(U.assistant, attente, patch));
  const prise = await semee(EQ, { etat: 'en_cours', priseLe: Date.now() });
  const fin = { etat: 'repondu', reponse: 'x', reponduLe: Date.now() };
  for (const patch of [
    { ...fin, reponse: 'r'.repeat(4001) }, { ...fin, reponse: '' }, { ...fin, reponse: 5 }, sans(fin, 'reponse'), sans(fin, 'reponduLe'),
    { ...fin, uid: EQ2 }, { ...fin, question: 'autre' }, { ...fin, contexte: '{}' }, { ...fin, creeLe: Date.now() },
    { ...fin, auteurNom: 'x' }, { ...fin, plus: 1 }, { ...fin, erreur: 'x' }, { ...fin, etat: 'autre' },
    { etat: 'erreur', erreur: 'e'.repeat(81), reponduLe: Date.now() }, { etat: 'erreur', reponduLe: Date.now() },
    { etat: 'en_attente', reponse: 'x' }, { priseLe: Date.now() + 1 },
  ]) await ko(modifier(U.assistant, prise, patch));
  for (const uid of [EQ, EQ2, U.admin, COMPTA, U.assistantInactif, 'anonyme']) await ko(modifier(uid, prise, fin));
  await ko(modifier(U.admin, attente, { etat: 'en_cours', priseLe: Date.now() }));
});
