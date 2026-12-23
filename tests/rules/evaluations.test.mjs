// evaluationsPrimes/{AAAA-MM} — primes évaluées (ARCHITECTURE §3.20) : admin seulement (lecture comprise),
// un mois validé est figé (réouverture tracée seulement), jamais supprimé. Autorisé ET refusé.
import { test } from 'node:test';
import { env, U, ROLES, ROLE_UID, seed, maj, ok, ko, creer, modifier, lire, supprimer, sans, NOW, meta, db, getDocs, collection } from './helpers.mjs';

await env();

let n = 0;
// Mois uniques par test (les fichiers partagent l'émulateur ; aucune base n'est vidée).
const moisUnique = () => { n += 1; return `20${String(30 + Math.floor(n / 12)).padStart(2, '0')}-${String((n % 12) + 1).padStart(2, '0')}`; };
const brouillon = (uid, mois, over = {}) => ({
  mois, etat: 'brouillon', saisies: { douaa: { retards: 1, ajustement: 0, justification: '', exclusionsOps: [], exclusionsRecl: [] } },
  resultat: null, valideLe: null, valideParUid: null, rouverture: null, ...meta(uid), ...over,
});
const resultat = { budgetDzd: 90000, totalFinalDzd: 30000, lignes: { douaa: { total: 79, palier: 2, primeFinaleDzd: 6000 } } };
const valide = (uid, mois, over = {}) => brouillon(uid, mois, { etat: 'valide', resultat, valideLe: NOW, valideParUid: uid, ...over });
const P = (m) => `evaluationsPrimes/${m}`;

// ------------------------------------------------------------------ lecture / matrice des rôles
for (const role of ROLES) {
  const permis = role === 'admin';
  const lecteur = permis || role === 'assistant'; // lot 29 (D31) : l'assistant actif lit tout
  test(`evaluationsPrimes — lecture par ${role} : ${lecteur ? 'autorisée' : 'refusée'}`, async () => {
    const m = moisUnique(); await seed(P(m), valide(U.admin, m));
    await (lecteur ? ok : ko)(lire(ROLE_UID[role], P(m)));
  });
  test(`evaluationsPrimes — création par ${role} : ${permis ? 'autorisée' : 'refusée'}`, async () => {
    const m = moisUnique();
    const uid = ROLE_UID[role];
    await (permis ? ok : ko)(creer(uid, P(m), brouillon(uid, m)));
  });
}
test('evaluationsPrimes — requête de la collection : admin oui, équipe non', async () => {
  await ok(getDocs(collection(await db(U.admin), 'evaluationsPrimes')));
  await ko(getDocs(collection(await db(U.douaa), 'evaluationsPrimes')));
});
test('evaluationsPrimes — l\'équipe (même la gérante) ne lit pas les primes, même un brouillon', async () => {
  const m = moisUnique(); await seed(P(m), brouillon(U.admin, m));
  await ko(lire(U.douaa, P(m)));
  await ko(lire(U.ryma, P(m)));
  await ko(modifier(U.douaa, P(m), { saisies: {}, ...maj(U.douaa) }));
});

// ------------------------------------------------------------------ création : forme
test('création validée directement par l\'admin : autorisée', async () => {
  const m = moisUnique();
  await ok(creer(U.admin, P(m), valide(U.admin, m)));
});
for (const [nom, fab] of [
  ['mois du document ≠ identifiant', (m) => [m, brouillon(U.admin, m, { mois: '2026-01' })]],
  ['identifiant qui n\'est pas un mois', () => ['mars', brouillon(U.admin, 'mars')]],
  ['état inconnu', (m) => [m, brouillon(U.admin, m, { etat: 'fige' })]],
  ['champ inconnu', (m) => [m, brouillon(U.admin, m, { prime: 5000 })]],
  ['champ requis manquant', (m) => [m, sans(brouillon(U.admin, m), 'rouverture')]],
  ['saisies non map', (m) => [m, brouillon(U.admin, m, { saisies: 'x' })]],
  ['brouillon avec résultat', (m) => [m, brouillon(U.admin, m, { resultat })]],
  ['validé sans résultat', (m) => [m, valide(U.admin, m, { resultat: null })]],
  ['validé sans date', (m) => [m, valide(U.admin, m, { valideLe: null })]],
  ['validé au nom d\'un autre', (m) => [m, valide(U.admin, m, { valideParUid: U.douaa })]],
  ['createdBy ≠ auth.uid', (m) => [m, brouillon(U.admin, m, { createdBy: U.douaa })]],
]) {
  test(`création refusée — ${nom}`, async () => {
    const [id, data] = fab(moisUnique());
    await ko(creer(U.admin, P(id), data));
  });
}

// ------------------------------------------------------------------ brouillon → validé → figé
test('brouillon : l\'admin modifie les saisies puis valide', async () => {
  const m = moisUnique(); await seed(P(m), brouillon(U.admin, m));
  await ok(modifier(U.admin, P(m), { saisies: { douaa: { retards: 2 } }, ...maj(U.admin) }));
  await ok(modifier(U.admin, P(m), { etat: 'valide', resultat, valideLe: Date.now(), valideParUid: U.admin, ...maj(U.admin) }));
});
test('mois validé : figé — modification des saisies, du résultat ou de l\'état sans réouverture refusée', async () => {
  const m = moisUnique(); await seed(P(m), valide(U.admin, m));
  await ko(modifier(U.admin, P(m), { saisies: { douaa: { retards: 0 } }, ...maj(U.admin) }));
  await ko(modifier(U.admin, P(m), { resultat: { ...resultat, totalFinalDzd: 1 }, ...maj(U.admin) }));
  await ko(modifier(U.admin, P(m), { etat: 'brouillon', resultat: null, valideLe: null, valideParUid: null, ...maj(U.admin) }));
});
test('mois validé : réouverture tracée (motif, compte connecté) autorisée', async () => {
  const m = moisUnique(); await seed(P(m), valide(U.admin, m));
  await ok(modifier(U.admin, P(m), {
    etat: 'brouillon', resultat: null, valideLe: null, valideParUid: null,
    rouverture: { le: Date.now(), parUid: U.admin, motif: 'Erreur de saisie des absences', ancienTotalDzd: 30000 }, ...maj(U.admin),
  }));
});
test('mois validé : réouverture sans motif, au nom d\'un autre ou par l\'équipe refusée', async () => {
  const m = moisUnique(); await seed(P(m), valide(U.admin, m));
  const base = { etat: 'brouillon', resultat: null, valideLe: null, valideParUid: null };
  await ko(modifier(U.admin, P(m), { ...base, rouverture: { le: Date.now(), parUid: U.admin, motif: '' }, ...maj(U.admin) }));
  await ko(modifier(U.admin, P(m), { ...base, rouverture: { le: Date.now(), parUid: U.douaa, motif: 'x' }, ...maj(U.admin) }));
  await ko(modifier(U.douaa, P(m), { ...base, rouverture: { le: Date.now(), parUid: U.douaa, motif: 'x' }, ...maj(U.douaa) }));
});
test('suppression refusée, même pour l\'admin (historique conservé)', async () => {
  const m = moisUnique(); await seed(P(m), valide(U.admin, m));
  await ko(supprimer(U.admin, P(m)));
  const m2 = moisUnique(); await seed(P(m2), brouillon(U.admin, m2));
  await ko(supprimer(U.admin, P(m2)));
  await ko(supprimer(U.douaa, P(m2)));
});
test('createdBy / createdAt immuables', async () => {
  const m = moisUnique(); await seed(P(m), brouillon(U.admin, m));
  await ko(modifier(U.admin, P(m), { createdBy: 'autre', ...maj(U.admin) }));
});
