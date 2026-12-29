// Règles paieEmploye : « mon salaire, ma prime ». L'ADMIN écrit ; chaque employé ne lit QUE son propre document
// (users/{uid}.membre == id). Jamais le document d'un autre, jamais d'écriture par l'employé, rien pour l'assistante.
import { test } from 'node:test';
import { env, U, ROLES, ROLE_UID, ok, ko, seed, creer, modifier, lire, supprimer, db, getDocs, collection } from './helpers.mjs';
import { serverTimestamp } from 'firebase/firestore';

await env();
const chemin = (id) => `paieEmploye/${id}`;
// Montants inventés.
const ligne = (id, uid, over = {}) => ({
  employeId: id, mois: '2027-01', netDzd: 50000, primeDzd: 6000, primeMinDzd: 2500, primeMaxDzd: 18000,
  publieLe: serverTimestamp(), publiePar: uid, ...over,
});

test('écriture : admin seul, champs exacts, id = employé, entiers positifs, heure du serveur', async () => {
  await ok(creer(U.admin, chemin('douaa'), ligne('douaa', U.admin)));
  await ok(modifier(U.admin, chemin('douaa'), ligne('douaa', U.admin, { primeDzd: 7000 })));
  for (const r of ROLES.filter((x) => x !== 'admin')) await ko(creer(ROLE_UID[r], chemin('x1'), ligne('x1', ROLE_UID[r])), r);
  await ko(creer(U.douaa, chemin('douaa'), ligne('douaa', U.douaa)));
  await ko(creer(U.admin, chemin('ryma'), ligne('douaa', U.admin)));
  for (const m of [{ nom: 'x' }, { netDzd: -1 }, { primeDzd: 1.5 }, { primeMaxDzd: '18000' }, { mois: 'janvier' }, { publiePar: U.douaa },
    { publieLe: new Date(0) }, { netDzd: 2000000000 }]) {
    await ko(creer(U.admin, chemin('ryma'), ligne('ryma', U.admin, m)), JSON.stringify(m));
  }
  await ko(supprimer(U.admin, chemin('douaa')), 'jamais supprimé');
});

test('lecture : chaque employé lit SON document et JAMAIS celui d\'un autre', async () => {
  await seed(chemin('douaa'), { ...ligne('douaa', U.admin), publieLe: new Date() });
  await seed(chemin('ryma'), { ...ligne('ryma', U.admin, { primeDzd: 9000 }), publieLe: new Date() });
  await ok(lire(U.douaa, chemin('douaa')));
  await ko(lire(U.douaa, chemin('ryma')));
  await ok(lire(U.ryma, chemin('ryma')));
  await ko(lire(U.ryma, chemin('douaa')));
  await ok(lire(U.admin, chemin('douaa')));
  await ok(lire(U.admin, chemin('ryma')));
});

test('lecture : jamais en liste par un employé, ni par un compte partagé, inactif ou sans profil (l'assistante lit, sans écrire) ; employé qui modifie : refusé', async () => {
  await seed(chemin('douaa'), { ...ligne('douaa', U.admin), publieLe: new Date() });
  await ko(getDocs(collection(await db(U.douaa), 'paieEmploye')));
  await ok(getDocs(collection(await db(U.admin), 'paieEmploye')));
  await ok(lire(U.assistant, chemin('douaa')));
  await ko(supprimer(U.assistant, chemin('douaa')));
  for (const u of [U.partage, U.inactif, U.sansProfil, U.assistantInactif, U.adminInactif]) await ko(lire(u, chemin('douaa')), u);
  await ko(lire(U.partage, chemin('wissem')));
  await ko(modifier(U.douaa, chemin('douaa'), { primeDzd: 99999 }));
  await ko(supprimer(U.douaa, chemin('douaa')));
});
