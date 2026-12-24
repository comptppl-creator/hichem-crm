// « Objectifs de la semaine » (D54, §47) — objectifsSemaine/{AAAA-Sww} (global) et {AAAA-Sww}_{uid} (par employé) :
// écriture admin seule, jamais de suppression, champs exacts bornés, horodatage serveur ; lecture : global = admin + assistant,
// par employé = admin + assistant + l'employé concerné (get seulement), jamais un collègue, jamais la liste pour l'équipe.
import { test } from 'node:test';
import { serverTimestamp, getDocs, collection, query, where } from 'firebase/firestore';
import { env, U, ok, ko, seed, creer, modifier, lire, supprimer, db, sans } from './helpers.mjs';

await env();
const S1 = '2026-S52';
const global = (over = {}) => ({ semaine: S1, uid: null, sponsors: 10, encaisseDzd: 500000, relances: 20, clients: 15, majLe: serverTimestamp(), majPar: U.admin, ...over });
const perso = (uid, over = {}) => global({ uid, sponsors: 4, encaisseDzd: 100000, relances: 8, clients: 6, ...over });
const brut = (uid, semaine = S1) => ({ semaine, uid, sponsors: 3, encaisseDzd: 1000, relances: 2, clients: 1, majLe: Date.now(), majPar: U.admin });

test('admin : crée l\'objectif global et ceux d\'un employé, puis les modifie', async () => {
  await ok(creer(U.admin, `objectifsSemaine/${S1}`, global()));
  await ok(creer(U.admin, `objectifsSemaine/${S1}_${U.douaa}`, perso(U.douaa)));
  await ok(modifier(U.admin, `objectifsSemaine/${S1}_${U.douaa}`, { sponsors: 6, majLe: serverTimestamp(), majPar: U.admin }));
  await ok(creer(U.admin, `objectifsSemaine/${S1}`, global({ sponsors: 0, encaisseDzd: 0, relances: 0, clients: 0 })));   // 0 = pas d'objectif
});

test('admin : plafonds acceptés au maximum, refusés au-delà', async () => {
  await ok(creer(U.admin, 'objectifsSemaine/2026-S51', global({ semaine: '2026-S51', sponsors: 200, encaisseDzd: 100000000, relances: 500, clients: 500 })));
  for (const [k, v] of [['sponsors', 201], ['encaisseDzd', 100000001], ['relances', 501], ['clients', 501], ['sponsors', -1], ['sponsors', 1.5], ['sponsors', '3'], ['clients', null]]) {
    await ko(creer(U.admin, 'objectifsSemaine/2026-S50', global({ semaine: '2026-S50', [k]: v })));
  }
});

test('refusé : semaine invalide, id qui ne correspond pas, uid vide ou d\'un autre document', async () => {
  for (const sem of ['2026-S00', '2026-S54', '2026-52', '26-S52', '2026-S5']) await ko(creer(U.admin, `objectifsSemaine/${sem}`, global({ semaine: sem })));
  await ko(creer(U.admin, `objectifsSemaine/2026-S49`, global()));                                  // id ≠ semaine du document
  await ko(creer(U.admin, `objectifsSemaine/${S1}_${U.ryma}`, perso(U.douaa)));                    // id d'un autre employé
  await ko(creer(U.admin, `objectifsSemaine/${S1}`, perso(U.douaa)));                              // uid renseigné mais id global
  await ko(creer(U.admin, `objectifsSemaine/${S1}_`, perso('')));
  await ko(creer(U.admin, `objectifsSemaine/${S1}_${U.douaa}`, global()));                         // uid null mais id d'employé
});

test('refusé : champ en trop ou manquant, horodatage client, auteur d\'un autre', async () => {
  const p = perso(U.douaa);
  await ko(creer(U.admin, `objectifsSemaine/${S1}_${U.douaa}`, { ...p, prime: 5 }));              // aucun lien avec les primes
  for (const k of ['semaine', 'uid', 'sponsors', 'encaisseDzd', 'relances', 'clients', 'majLe', 'majPar']) await ko(creer(U.admin, `objectifsSemaine/${S1}_${U.douaa}`, sans(p, k)));
  await ko(creer(U.admin, `objectifsSemaine/${S1}_${U.douaa}`, perso(U.douaa, { majLe: Date.now() })));
  await ko(creer(U.admin, `objectifsSemaine/${S1}_${U.douaa}`, perso(U.douaa, { majPar: U.ryma })));
});

test('équipe, assistant, anonyme, inactif : aucune écriture ; personne ne supprime (admin compris)', async () => {
  for (const uid of [U.douaa, U.partage, U.assistant, 'anonyme', U.inactif, U.adminInactif, U.sansProfil]) {
    await ko(creer(uid, `objectifsSemaine/${S1}_${U.douaa}`, perso(U.douaa)));
    await ko(creer(uid, `objectifsSemaine/${S1}`, global({ majPar: uid })));
  }
  await seed(`objectifsSemaine/2026-S48_${U.douaa}`, brut(U.douaa, '2026-S48'));
  await ko(modifier(U.douaa, `objectifsSemaine/2026-S48_${U.douaa}`, { sponsors: 99, majLe: serverTimestamp(), majPar: U.douaa }));
  await ko(supprimer(U.admin, `objectifsSemaine/2026-S48_${U.douaa}`));
  await ko(supprimer(U.douaa, `objectifsSemaine/2026-S48_${U.douaa}`));
});

test('modification : ni la semaine ni l\'employé ne changent', async () => {
  await seed(`objectifsSemaine/2026-S47_${U.douaa}`, brut(U.douaa, '2026-S47'));
  await ko(modifier(U.admin, `objectifsSemaine/2026-S47_${U.douaa}`, { uid: U.ryma, majLe: serverTimestamp(), majPar: U.admin }));
  await ko(modifier(U.admin, `objectifsSemaine/2026-S47_${U.douaa}`, { semaine: '2026-S46', majLe: serverTimestamp(), majPar: U.admin }));
  await ok(modifier(U.admin, `objectifsSemaine/2026-S47_${U.douaa}`, { relances: 9, majLe: serverTimestamp(), majPar: U.admin }));
});

test('lecture : l\'employé lit SES objectifs (même absents), pas ceux d\'un collègue, pas le global', async () => {
  await seed(`objectifsSemaine/2026-S46_${U.douaa}`, brut(U.douaa, '2026-S46'));
  await seed(`objectifsSemaine/2026-S46_${U.ryma}`, brut(U.ryma, '2026-S46'));
  await seed('objectifsSemaine/2026-S46', brut(null, '2026-S46'));
  await ok(lire(U.douaa, `objectifsSemaine/2026-S46_${U.douaa}`));
  await ok(lire(U.douaa, `objectifsSemaine/2026-S45_${U.douaa}`));        // absent : lecture permise (document inexistant)
  await ko(lire(U.douaa, `objectifsSemaine/2026-S46_${U.ryma}`));
  await ko(lire(U.douaa, 'objectifsSemaine/2026-S46'));                     // montant d'argent de la société : admin seulement
  await ko(lire(U.partage, `objectifsSemaine/2026-S46_${U.douaa}`));
  await ko(lire(U.inactif, `objectifsSemaine/2026-S46_${U.inactif}`));
  await ko(lire('anonyme', `objectifsSemaine/2026-S46_${U.douaa}`));
  await ko(lire(U.sansProfil, `objectifsSemaine/2026-S46_${U.sansProfil}`));
});

test('lecture : admin et assistant lisent tout (get + liste) ; l\'équipe ne liste pas', async () => {
  for (const uid of [U.admin, U.assistant]) {
    await ok(lire(uid, `objectifsSemaine/2026-S46_${U.douaa}`));
    await ok(lire(uid, 'objectifsSemaine/2026-S46'));
    await ok(getDocs(query(collection(await db(uid), 'objectifsSemaine'), where('semaine', '==', '2026-S46'))));
  }
  await ko(getDocs(query(collection(await db(U.douaa), 'objectifsSemaine'), where('semaine', '==', '2026-S46'))));
  await ko(getDocs(collection(await db(U.douaa), 'objectifsSemaine')));
  await ko(getDocs(query(collection(await db(U.adminInactif), 'objectifsSemaine'), where('semaine', '==', '2026-S46'))));
  await ko(getDocs(query(collection(await db('anonyme'), 'objectifsSemaine'), where('semaine', '==', '2026-S46'))));
});
