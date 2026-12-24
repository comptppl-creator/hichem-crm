// Relances tracées (D43) — relances/{id} : l'équipe et l'admin créent LEURS relances (champs exacts et bornés, horodatage
// serveur), l'auteur ou l'admin marque l'issue UNE fois (issue / promesse / note / issueLe), jamais de suppression ;
// lecture : équipe, admin, assistant (lot 29).
import { test } from 'node:test';
import { serverTimestamp, getDocs, collection, query, where } from 'firebase/firestore';
import { PROFILS, env, U, ok, ko, seed, creer, modifier, lire, supprimer, nid, db, doc, setDoc, TODAY, NOW, jourDe, sans } from './helpers.mjs';

await env();
const H24 = 86_400_000;
const nouvelle = (uid, over = {}) => ({
  uid, nom: PROFILS[uid]?.nom ?? 'Douaa', clientId: 'cli_relance', clientNom: 'Client Relance', type: 'paiement', montantDzd: 30000, jour: TODAY,
  issue: '', promesse: '', note: '', creeLe: serverTimestamp(), issueLe: null, ...over,
});
const stockee = (uid, over = {}) => nouvelle(uid, { creeLe: NOW - 3 * H24, jour: jourDe(NOW - 3 * H24), ...over });
const chemin = () => `relances/${nid('rel')}`;
const marque = (over = {}) => ({ issue: 'repondu', issueLe: serverTimestamp(), ...over });
async function semee(uid = U.douaa, over = {}) { const c = chemin(); await seed(c, stockee(uid, over)); return c; }

test('équipe et admin : créent leur propre relance (paiement, résultats, montant 0 et maximum)', async () => {
  await ok(creer(U.douaa, chemin(), nouvelle(U.douaa)));
  await ok(creer(U.douaa, chemin(), nouvelle(U.douaa, { type: 'resultats', montantDzd: 0 })));
  await ok(creer(U.ryma, chemin(), nouvelle(U.ryma, { nom: 'Ryma', montantDzd: 0 })));
  await ok(creer(U.partage, chemin(), nouvelle(U.partage, { montantDzd: 100000000 })));
  await ok(creer(U.admin, chemin(), nouvelle(U.admin, { nom: 'Dirigeant' })));
});

test('refusé : montant négatif, > 100 000 000, décimal, texte ; résultats avec un montant', async () => {
  for (const m of [-1, 100000001, 1.5, '30000', null]) await ko(creer(U.douaa, chemin(), nouvelle(U.douaa, { montantDzd: m })));
  await ko(creer(U.douaa, chemin(), nouvelle(U.douaa, { type: 'resultats', montantDzd: 500 })));
});

test('refusé : type hors liste, issue / promesse / note / issueLe déjà remplis à la création', async () => {
  for (const type of ['autre', 'Paiement', '', 3]) await ko(creer(U.douaa, chemin(), nouvelle(U.douaa, { type })));
  await ko(creer(U.douaa, chemin(), nouvelle(U.douaa, { issue: 'repondu' })));
  await ko(creer(U.douaa, chemin(), nouvelle(U.douaa, { promesse: TODAY })));
  await ko(creer(U.douaa, chemin(), nouvelle(U.douaa, { note: 'x' })));
  await ko(creer(U.douaa, chemin(), nouvelle(U.douaa, { issueLe: serverTimestamp() })));
});

test('refusé : champ en trop ou manquant, textes trop longs, identifiants invalides', async () => {
  const d = nouvelle(U.douaa);
  await ko(creer(U.douaa, chemin(), { ...d, extra: 1 }));
  for (const k of ['uid', 'nom', 'clientId', 'clientNom', 'type', 'montantDzd', 'jour', 'issue', 'promesse', 'note', 'creeLe', 'issueLe']) {
    await ko(creer(U.douaa, chemin(), sans(d, k)));
  }
  await ko(creer(U.douaa, chemin(), nouvelle(U.douaa, { nom: 'x'.repeat(61) })));
  await ko(creer(U.douaa, chemin(), nouvelle(U.douaa, { clientNom: 'x'.repeat(121) })));
  await ko(creer(U.douaa, chemin(), nouvelle(U.douaa, { clientId: '' })));
  await ko(creer(U.douaa, chemin(), nouvelle(U.douaa, { clientId: 'x'.repeat(129) })));
  await ko(creer(U.douaa, chemin(), nouvelle(U.douaa, { clientId: 12 })));
});

test('refusé : horodatage client, jour d\'hier ou de demain, jour mal formé, uid d\'un autre', async () => {
  await ko(creer(U.douaa, chemin(), nouvelle(U.douaa, { creeLe: NOW })));
  for (const jour of [jourDe(NOW - H24), jourDe(NOW + H24), '2026-13-40', '23/12/2026', '']) {
    await ko(creer(U.douaa, chemin(), nouvelle(U.douaa, { jour })));
  }
  await ko(creer(U.douaa, chemin(), nouvelle(U.ryma)));
  await ko(creer(U.admin, chemin(), nouvelle(U.douaa)));
});

test('refusé : assistant, anonyme, sans profil, comptes désactivés ne créent pas', async () => {
  for (const uid of [U.assistant, 'anonyme', U.sansProfil, U.inactif, U.adminInactif, U.assistantInactif]) {
    await ko(creer(uid, chemin(), nouvelle(uid)));
  }
});

test('l\'auteur marque l\'issue UNE fois : a répondu, a promis (date), pas de réponse, avec note ≤ 140', async () => {
  await ok(modifier(U.douaa, await semee(), marque()));
  await ok(modifier(U.douaa, await semee(), marque({ issue: 'sans_reponse', note: 'x'.repeat(140) })));
  await ok(modifier(U.douaa, await semee(), marque({ issue: 'promis', promesse: '2026-12-30', note: 'Vendredi' })));
  const c = await semee();
  await ok(modifier(U.douaa, c, marque()));
  await ko(modifier(U.douaa, c, marque({ issue: 'sans_reponse' })));                       // pas de seconde fois
});

test('refusé : « promis » sans date valide, autre issue avec une date, issue hors liste, note 141, horodatage client', async () => {
  for (const p of ['', '30/12/2026', '2026-13-01', '2026-12-00', '2026-12-32', jourDe(NOW - 5 * H24), 5]) await ko(modifier(U.douaa, await semee(), marque({ issue: 'promis', promesse: p })));
  await ko(modifier(U.douaa, await semee(), marque({ promesse: '2026-12-30' })));          // repondu + date
  for (const issue of ['', 'paye', 'PROMIS', 3]) await ko(modifier(U.douaa, await semee(), marque({ issue })));
  await ko(modifier(U.douaa, await semee(), marque({ note: 'x'.repeat(141) })));
  await ko(modifier(U.douaa, await semee(), marque({ issueLe: NOW })));
  await ko(modifier(U.douaa, await semee(), { issue: 'repondu' }));                        // sans horodatage serveur
});

test('refusé : modifier autre chose que issue / promesse / note / issueLe (montant, client, auteur, date, type, champ neuf)', async () => {
  for (const patch of [{ montantDzd: 1 }, { clientId: 'autre' }, { clientNom: 'Autre' }, { uid: U.ryma }, { nom: 'Autre' }, { type: 'resultats' },
    { jour: TODAY }, { creeLe: serverTimestamp() }, { extra: 1 }]) {
    await ko(modifier(U.douaa, await semee(), { ...marque(), ...patch }));
  }
});

test('refusé : un autre employé, l\'assistant, un compte désactivé ne marquent pas l\'issue ; l\'admin le peut', async () => {
  for (const uid of [U.ryma, U.partage, U.assistant, U.inactif, U.assistantInactif, 'anonyme', U.sansProfil]) {
    await ko(modifier(uid, await semee(U.douaa), marque()));
  }
  await ok(modifier(U.admin, await semee(U.douaa), marque()));
  await ko(modifier(U.adminInactif, await semee(U.douaa), marque()));
});

test('jamais de suppression, pour personne', async () => {
  for (const uid of [U.douaa, U.admin, U.ryma, U.assistant, 'anonyme']) await ko(supprimer(uid, await semee(U.douaa)));
});

test('lecture : équipe, admin, assistant (get + liste) ; pas les comptes désactivés, anonymes, sans profil', async () => {
  const c = await semee(U.douaa);
  for (const uid of [U.douaa, U.ryma, U.admin, U.assistant]) {
    await ok(lire(uid, c));
    await ok(getDocs(query(collection(await db(uid), 'relances'), where('clientId', '==', 'cli_relance'))));
  }
  await ok(getDocs(query(collection(await db(U.douaa), 'relances'), where('uid', '==', U.douaa), where('jour', 'in', [TODAY, jourDe(NOW - H24)]))));
  for (const uid of [U.inactif, U.adminInactif, U.assistantInactif, 'anonyme', U.sansProfil]) {
    await ko(lire(uid, c));
    await ko(getDocs(query(collection(await db(uid), 'relances'))));
  }
});
