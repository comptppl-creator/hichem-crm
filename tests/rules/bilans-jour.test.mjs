// « Fin de journée » (D41) — bilansJour/{uid}_{AAAA-MM-JJ} : l'employé crée / remet à jour SEULEMENT son document du jour,
// champs exacts et bornés, horodatage serveur, jamais de suppression ; lecture : soi (get), admin et assistant (get + liste).
import { test } from 'node:test';
import { serverTimestamp, getDocs, collection, query, where } from 'firebase/firestore';
import { PROFILS, env, U, ok, ko, seed, creer, modifier, lire, supprimer, nid, db, doc, getDoc, setDoc, updateDoc, TODAY, NOW, jourDe, sans } from './helpers.mjs';
import { encoderLignes, MAX_ENTREES } from '../../src/core/bilan-jour.js';

await env();
const H24 = 86_400_000;
const entree = (i, over = {}) => ({ cle: `fins:ope_${i}`, etat: 'fait', titre: `Client ${i} — Pack`, raison: '', ...over });
const lignes = (n, over = {}) => encoderLignes(Array.from({ length: n }, (_, i) => entree(i, over)));
const chemin = (uid, jour = TODAY) => `bilansJour/${uid}_${jour}`;
const bilan = (uid, over = {}) => ({ uid, nom: PROFILS[uid]?.nom ?? 'Douaa', jour: TODAY, lignes: lignes(3), majLe: serverTimestamp(), ...over });
const brut = (uid, jour, over = {}) => ({ uid, nom: PROFILS[uid]?.nom ?? 'Douaa', jour, lignes: lignes(2), majLe: NOW, ...over });
// Chaque test utilise un uid « équipe » de départ commun (u_douaa) : on nettoie par un autre jour que TODAY quand il le faut.
async function neuf(uid = U.douaa) { await seed(chemin(uid), brut(uid, TODAY)); }

test('équipe : crée son bilan du jour (0, 3 et 60 lignes), puis le remet à jour', async () => {
  await ok(creer(U.ryma, chemin(U.ryma), bilan(U.ryma, { nom: 'Ryma', lignes: '' })));
  await ok(creer(U.ryma, chemin(U.ryma), bilan(U.ryma, { nom: 'Ryma', lignes: lignes(3) })));     // remise à jour (modification)
  await ok(creer(U.ryma, chemin(U.ryma), bilan(U.ryma, { nom: 'Ryma', lignes: lignes(MAX_ENTREES) })));
});

test('équipe : 60 lignes au maximum de longueur (clé 120, titre 80, raison 140) tiennent', async () => {
  const long = Array.from({ length: 60 }, (_, i) => ({ cle: `relances:${String(i).padStart(3, '0')}${'a'.repeat(117)}`, etat: 'reporte', titre: 't'.repeat(80), raison: 'r'.repeat(140) }));
  await ok(creer(U.partage, chemin(U.partage), bilan(U.partage, { nom: 'Partage', lignes: encoderLignes(long) })));
});

test('refusé : 61 lignes, raison 141, titre 81, état inconnu, clé invalide, « ~ » ou retour caché, ligne sans fin', async () => {
  const mauvais = [
    lignes(61),
    encoderLignes([entree(1, { etat: 'reporte', raison: 'x'.repeat(141) })]),
    encoderLignes([entree(1, { titre: 'x'.repeat(81) })]),
    encoderLignes([entree(1, { etat: 'detruit' })]),
    encoderLignes([entree(1, { cle: 'sans deux points' })]),
    encoderLignes([entree(1, { cle: `fins:${'a'.repeat(121)}` })]),
    'fins:a~fait~titre~raison~en trop\n',
    'fins:a~fait~titre~raison',
    'n’importe quoi\n',
    `${lignes(1)}\n\n`,
    'x'.repeat(24001),
  ];
  for (const l of mauvais) await ko(creer(U.douaa, chemin(U.douaa), bilan(U.douaa, { lignes: l })));
  await ko(creer(U.douaa, chemin(U.douaa), bilan(U.douaa, { lignes: 12 })));
});

test('refusé : champ en trop ou manquant, nom trop long, horodatage client, uid d\'un autre', async () => {
  const b = bilan(U.douaa);
  await ko(creer(U.douaa, chemin(U.douaa), { ...b, extra: 1 }));
  for (const k of ['uid', 'nom', 'jour', 'lignes', 'majLe']) await ko(creer(U.douaa, chemin(U.douaa), sans(b, k)));
  await ko(creer(U.douaa, chemin(U.douaa), bilan(U.douaa, { nom: 'x'.repeat(61) })));
  await ko(creer(U.douaa, chemin(U.douaa), bilan(U.douaa, { majLe: NOW })));
  await ko(creer(U.douaa, chemin(U.douaa), bilan(U.douaa, { majLe: serverTimestamp(), createdAt: NOW })));
  await ko(creer(U.douaa, chemin(U.douaa), bilan(U.ryma)));
  await ko(creer(U.douaa, chemin(U.ryma), bilan(U.ryma)));
});

test('refusé : seulement le jour d\'Alger en cours (ni hier, ni demain, ni une date absurde), id = uid + jour', async () => {
  for (const jour of [jourDe(NOW - H24), jourDe(NOW + H24), '2026-13-40', '19/12/2026']) {
    await ko(creer(U.douaa, chemin(U.douaa, jour), bilan(U.douaa, { jour })));
  }
  await ko(creer(U.douaa, `bilansJour/${U.douaa}`, bilan(U.douaa)));
  await ko(creer(U.douaa, `bilansJour/libre_${TODAY}`, bilan(U.douaa)));
  await ko(creer(U.douaa, chemin(U.douaa, jourDe(NOW - H24)), bilan(U.douaa)));   // id d'hier, jour d'aujourd'hui
});

test('refusé : un jour passé ne se modifie plus ; l\'uid d\'un bilan ne change pas', async () => {
  const hier = jourDe(NOW - H24);
  await seed(chemin(U.ryma, hier), brut(U.ryma, hier));
  await ko(modifier(U.ryma, chemin(U.ryma, hier), { lignes: lignes(1), majLe: serverTimestamp() }));
  await neuf(U.ryma);
  await ko(modifier(U.ryma, chemin(U.ryma), { uid: U.douaa, majLe: serverTimestamp() }));
  await ko(modifier(U.ryma, chemin(U.ryma), { lignes: lignes(1) }));                 // horodatage client
  await ok(modifier(U.ryma, chemin(U.ryma), { lignes: lignes(1), majLe: serverTimestamp() }));
});

test('refusé : admin, assistant, anonyme, sans profil, comptes désactivés n\'écrivent pas ; personne ne supprime', async () => {
  for (const uid of [U.admin, U.assistant, 'anonyme', U.sansProfil, U.inactif, U.adminInactif, U.assistantInactif]) {
    await ko(creer(uid, chemin(uid), bilan(uid)));
  }
  await neuf(U.douaa);
  for (const uid of [U.douaa, U.admin, U.assistant, U.ryma]) await ko(supprimer(uid, chemin(U.douaa)));
  // un autre employé ne modifie pas celui de Douaa
  await ko(modifier(U.ryma, chemin(U.douaa), { lignes: lignes(1), majLe: serverTimestamp() }));
  await ko(modifier(U.admin, chemin(U.douaa), { lignes: lignes(1), majLe: serverTimestamp() }));
});

test('lecture : soi-même (même un jour sans document), admin et assistant (get + liste) ; pas les autres', async () => {
  await neuf(U.douaa);
  await ok(lire(U.douaa, chemin(U.douaa)));
  await ok(lire(U.douaa, chemin(U.douaa, '2020-01-01')));            // inexistant : pas d'erreur de règle
  await ko(lire(U.ryma, chemin(U.douaa)));
  await ko(lire(U.inactif, chemin(U.inactif)));
  await ko(lire('anonyme', chemin(U.douaa)));
  await ko(lire(U.sansProfil, chemin(U.douaa)));
  for (const uid of [U.admin, U.assistant]) {
    await ok(lire(uid, chemin(U.douaa)));
    await ok(getDocs(query(collection(await db(uid), 'bilansJour'), where('jour', '==', TODAY))));
  }
  for (const uid of [U.douaa, U.ryma, 'anonyme', U.inactif, U.adminInactif, U.assistantInactif]) {
    await ko(getDocs(query(collection(await db(uid), 'bilansJour'), where('jour', '==', TODAY))));
  }
});
