// Règles activiteJour (§52) : chacun écrit SEULEMENT ses compteurs du jour, qui ne peuvent que monter, avec des bornes ;
// lecture : soi (get), admin et assistant ; jamais de suppression.
import { test } from 'node:test';
import { env, U, ROLES, ROLE_UID, ok, ko, seed, creer, modifier, lire, supprimer, db, getDocs, collection, query, where, TODAY } from './helpers.mjs';
import { serverTimestamp } from 'firebase/firestore';

await env();
const chemin = (uid, jour = TODAY) => `activiteJour/${uid}_${jour}`;
const doc = (uid, over = {}) => ({ uid, jour: TODAY, premiereLe: serverTimestamp(), derniereLe: serverTimestamp(), actifMin: 0, saisies: 0, ...over });
const semer = (uid, over = {}) => seed(chemin(uid), { uid, jour: TODAY, premiereLe: new Date(Date.now() - 3 * 3_600_000), derniereLe: new Date(), actifMin: 10, saisies: 5, ...over });

test('création : un employé, pour lui, aujourd\'hui, actif à 0', async () => {
  await ok(creer(U.douaa, chemin(U.douaa), doc(U.douaa, { saisies: 3 })));
});
test('création refusée : pour un autre, autre jour, admin, assistant, compte coupé, champ en plus, compteurs gonflés, heure inventée', async () => {
  await ko(creer(U.ryma, chemin(U.partage), doc(U.partage)));
  await ko(creer(U.ryma, chemin(U.ryma, '2026-01-02'), doc(U.ryma, { jour: '2026-01-02' })));
  for (const r of ROLES.filter((x) => x !== 'equipe')) await ko(creer(ROLE_UID[r], chemin(ROLE_UID[r]), doc(ROLE_UID[r])));
  for (const m of [{ nom: 'x' }, { actifMin: 30 }, { saisies: 500 }, { saisies: -1 }, { saisies: 1.5 }, { premiereLe: new Date(0) }]) {
    await ko(creer(U.ryma, chemin(U.ryma), doc(U.ryma, m)), JSON.stringify(m));
  }
});
test('mise à jour : les compteurs montent d\'un pas borné ; jamais en arrière, jamais la première activité', async () => {
  await semer(U.partage);
  const maj = (over) => ({ derniereLe: serverTimestamp(), actifMin: 14, saisies: 8, ...over });
  await ok(modifier(U.partage, chemin(U.partage), maj()));
  for (const m of [{ actifMin: 13 }, { actifMin: 21 }, { saisies: 7 }, { saisies: 300 }, { premiereLe: serverTimestamp() }, { uid: U.douaa }, { derniereLe: new Date(0) }]) {
    await ko(modifier(U.partage, chemin(U.partage), maj({ actifMin: 15, saisies: 9, ...m })), JSON.stringify(m));
  }
  await ko(modifier(U.douaa, chemin(U.partage), maj({ actifMin: 15, saisies: 9 })));
  await ko(modifier(U.admin, chemin(U.partage), maj({ actifMin: 15, saisies: 9 })));
});
test('lecture : soi, admin, assistant ; pas un collègue ; liste admin / assistant ; jamais de suppression', async () => {
  await semer(U.partage);
  await ok(lire(U.partage, chemin(U.partage)));
  await ok(lire(U.partage, chemin(U.partage, '2026-01-03')));        // absent : permis pour soi (transaction)
  await ko(lire(U.ryma, chemin(U.partage)));
  for (const uid of [U.admin, U.assistant]) {
    await ok(lire(uid, chemin(U.partage)));
    await ok(getDocs(query(collection(await db(uid), 'activiteJour'), where('jour', '==', TODAY))));
  }
  await ko(getDocs(query(collection(await db(U.partage), 'activiteJour'), where('jour', '==', TODAY))));
  for (const r of ROLES) await ko(supprimer(ROLE_UID[r], chemin(U.partage)));
});

test('temps actif : jamais plus que le temps écoulé depuis la première saisie (marge de 10 min)', async () => {
  await semer(U.douaa, { premiereLe: new Date(), actifMin: 8 });
  await ko(modifier(U.douaa, chemin(U.douaa), { actifMin: 14, derniereLe: serverTimestamp() }));
  await ok(modifier(U.douaa, chemin(U.douaa), { actifMin: 10, derniereLe: serverTimestamp() }));
});
