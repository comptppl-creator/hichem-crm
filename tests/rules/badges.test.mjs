// Règles badges (§58) : un document par compte, lu et écrit par son seul titulaire actif ; liste fermée de badges → jour ;
// un badge ne se retire ni ne se redate ; jamais de suppression.
import { test } from 'node:test';
import { env, U, ROLES, ROLE_UID, ok, ko, seed, creer, modifier, lire, supprimer, db, getDocs, collection, TODAY } from './helpers.mjs';
import { serverTimestamp } from 'firebase/firestore';

await env();
const chemin = (uid) => `badges/${uid}`;
const doc = (badges = { 'premiere-tache': TODAY }, over = {}) => ({ badges, majLe: serverTimestamp(), ...over });

test('chaque rôle actif crée, lit et complète SES badges', async () => {
  for (const uid of [U.douaa, U.admin, U.assistant]) {
    await ok(creer(uid, chemin(uid), doc()));
    await ok(lire(uid, chemin(uid)));
    await ok(creer(uid, chemin(uid), doc({ 'premiere-tache': TODAY, lanceur: TODAY })));
  }
});
test('personne d\'autre ne lit ni n\'écrit : ni l\'admin, ni l\'assistant, ni un collègue ; pas de liste ; comptes inactifs, sans profil, anonyme refusés', async () => {
  await seed(chemin(U.ryma), { badges: { lanceur: TODAY }, majLe: new Date() });
  for (const uid of [U.admin, U.assistant, U.douaa, 'anonyme']) {
    await ko(lire(uid, chemin(U.ryma)));
    await ko(creer(uid, chemin(U.ryma), doc({ lanceur: TODAY })));
  }
  for (const uid of [U.inactif, U.adminInactif, U.assistantInactif, U.sansProfil]) {
    await ko(creer(uid, chemin(uid), doc()));
    await ko(lire(uid, chemin(uid)));
  }
  for (const uid of [U.admin, U.ryma]) await ko(getDocs(collection(await db(uid), 'badges')));
});
test('champs bornés : badge inconnu, jour faux, champ en plus ou manquant, heure inventée', async () => {
  const c = chemin(U.douaa);
  await seed(c, { badges: {}, majLe: new Date() });
  for (const d of [doc({ score: TODAY }), doc({ lanceur: 'hier' }), doc({ lanceur: 3 }), doc('x'), doc({}, { points: 10 }),
    { badges: {} }, { majLe: serverTimestamp() }, doc({}, { majLe: new Date(0) })]) {
    await ko(creer(U.douaa, c, d), JSON.stringify(d));
  }
});
test('un badge gagné ne se retire ni ne se redate ; aucune suppression', async () => {
  const c = chemin(U.douaa);
  await seed(c, { badges: { lanceur: '2027-01-01' }, majLe: new Date() });
  await ko(creer(U.douaa, c, doc({})));
  await ko(creer(U.douaa, c, doc({ lanceur: '2027-02-01' })));
  await ko(modifier(U.douaa, c, { badges: {}, majLe: serverTimestamp() }));
  for (const r of ROLES) await ko(supprimer(ROLE_UID[r], c), r);
  await ok(creer(U.douaa, c, doc({ lanceur: '2027-01-01', relanceur: TODAY })));
});
