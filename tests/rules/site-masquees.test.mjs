// siteMasquees/{uid} : chaque compte équipe / admin ne lit et n'écrit que SA liste d'annulations supprimées.
import { test } from 'node:test';
import { env, U, ok, ko, seed, creer, lire, supprimer, db, getDocs, collection } from './helpers.mjs';
import { serverTimestamp } from 'firebase/firestore';

await env();
const chemin = (uid) => `siteMasquees/${uid}`;
const doc = (commandes = { cmd_a: 1 }, over = {}) => ({ commandes, majLe: serverTimestamp(), ...over });

test('équipe et admin écrivent et lisent leur liste', async () => {
  for (const uid of [U.douaa, U.admin]) {
    await ok(creer(uid, chemin(uid), doc()));
    await ok(creer(uid, chemin(uid), doc({ cmd_a: 1, cmd_b: 2 })));
    await ok(lire(uid, chemin(uid)));
    await ko(supprimer(uid, chemin(uid)));
  }
});
test('jamais la liste d\'un autre ; assistant, inactif, sans profil, anonyme refusés ; pas de liste de la collection', async () => {
  await seed(chemin(U.ryma), { commandes: {}, majLe: new Date() });
  for (const uid of [U.admin, U.douaa, U.assistant, 'anonyme']) {
    await ko(lire(uid, chemin(U.ryma)));
    await ko(creer(uid, chemin(U.ryma), doc()));
  }
  for (const uid of [U.assistant, U.inactif, U.sansProfil]) await ko(creer(uid, chemin(uid), doc()));
  for (const uid of [U.admin, U.ryma]) await ko(getDocs(collection(await db(uid), 'siteMasquees')));
});
test('forme stricte : champ en plus, liste qui n\'est pas une liste, trop grande, heure inventée', async () => {
  const c = chemin(U.douaa);
  await ko(creer(U.douaa, c, doc({ a: 1 }, { autre: 1 })));
  await ko(creer(U.douaa, c, { commandes: { a: 1 } }));
  await ko(creer(U.douaa, c, doc('cmd_a')));
  await ko(creer(U.douaa, c, doc({ a: 1 }, { majLe: new Date(2020, 0, 1) })));
  await ko(creer(U.douaa, c, doc(Object.fromEntries(Array.from({ length: 501 }, (_, i) => [`c${i}`, 1])))));
  await ok(creer(U.douaa, c, doc(Object.fromEntries(Array.from({ length: 500 }, (_, i) => [`c${i}`, 1])))));
});
