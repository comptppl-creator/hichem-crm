// Règles cachets/entreprise : l'ADMIN seul lit, écrit et retire. Ni équipe, ni assistante, ni comptable, ni inactif.
import { test } from 'node:test';
import { env, U, ROLES, ROLE_UID, ok, ko, seed, creer, modifier, lire, supprimer, db, getDocs, collection } from './helpers.mjs';
import { serverTimestamp } from 'firebase/firestore';

await env();
const IMG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const doc = (uid, over = {}) => ({ image: IMG, majLe: serverTimestamp(), majPar: uid, ...over });

test('écriture : admin seul, id « entreprise », data URL d\'image bornée, heure du serveur', async () => {
  await ok(creer(U.admin, 'cachets/entreprise', doc(U.admin)));
  await ok(modifier(U.admin, 'cachets/entreprise', doc(U.admin)));
  for (const r of ROLES.filter((x) => x !== 'admin')) await ko(creer(ROLE_UID[r], 'cachets/entreprise', doc(ROLE_UID[r])), r);
  await ko(creer(U.admin, 'cachets/autre', doc(U.admin)));
  for (const m of [{ image: 'http://exemple.dz/c.png' }, { image: 'data:text/html;base64,AAAA' }, { image: '' }, { image: 'data:image/png;base64,' + 'A'.repeat(200000) },
    { image: 12 }, { nom: 'x' }, { majPar: U.douaa }, { majLe: new Date(0) }]) {
    await ko(creer(U.admin, 'cachets/entreprise', doc(U.admin, m)), JSON.stringify(m).slice(0, 60));
  }
});

test('lecture et retrait : admin seul ; équipe, assistante, comptable, inactifs, sans profil : refusé', async () => {
  await seed('cachets/entreprise', { image: IMG, majLe: new Date(), majPar: U.admin });
  await ok(lire(U.admin, 'cachets/entreprise'));
  await ok(getDocs(collection(await db(U.admin), 'cachets')));
  for (const u of [U.douaa, U.assistant]) await ko(getDocs(collection(await db(u), 'cachets')), `liste ${u}`);
  for (const u of [U.douaa, U.ryma, U.partage, U.assistant, U.assistantInactif, U.inactif, U.adminInactif, U.sansProfil]) await ko(lire(u, 'cachets/entreprise'), u);
  for (const u of [U.douaa, U.assistant, U.inactif]) await ko(supprimer(u, 'cachets/entreprise'), u);
  await ok(supprimer(U.admin, 'cachets/entreprise'));
});
