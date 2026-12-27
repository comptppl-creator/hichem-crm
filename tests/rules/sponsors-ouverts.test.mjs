// sponsorsOuverts/{id} et lignesSponsorOuvert/{sponsorId}_{jour} — sponsor ouvert (ARCHITECTURE §3.21, D20).
// Autorisé ET refusé, plus les trois points incertains de la spécification prouvés ici :
//  - découpage de liste `d.paliers[0:n]` (ajout de palier) ;
//  - `math.abs` sur un produit entier × flottant (cohérence dzd) ;
//  - nombre d'accès get()/exists() : transaction de 60 créations de lignes + client + journal, et clôture
//    (batch opération + sponsor) avec getAfter.
import { serverTimestamp } from 'firebase/firestore';
import { test } from 'node:test';
import { runTransaction, writeBatch } from 'firebase/firestore';
import {
  env, U, ROLES, ROLE_UID, seed, maj, ok, ko, creer, modifier, lire, supprimer, sans, NOW, TODAY, meta, db, doc, lireSansRegles,
  nid, jourDe, getDocs, collection, query, where,
} from './helpers.mjs';
import { client as clientDoc, operationLancee } from './fabriques.mjs';

await env();

const JOUR = 86_400_000;
const J = (n) => jourDe(NOW + n * JOUR);          // J(-1) = hier (Alger)
const HIER = J(-1);
const DEMAIN = J(1);

const palier = (uid, du, over = {}) => ({ du, budgetUsdCents: 1000, tauxVente: 357, parUid: uid, le: NOW, ...over });
const sponsorDoc = (uid, cid, over = {}) => ({
  clientId: cid, clientNom: 'Client SO', plateforme: 'meta', comptePubId: null, executePar: 'douaa', enregistrePar: uid,
  debut: J(-5), fin: null, statut: 'actif', paliers: [palier(uid, over.debut ?? J(-5))], tauxAchat: 255, note: '',
  arreteLe: null, arreteJour: null, arreteParUid: null, recapOperationId: null, recap: null, clotureLe: null, clotureParUid: null,
  // D56 : un sponsor ouvert porte son ciblage attendu — toutes les opérations ci-dessous (palier, clôture…) doivent rester possibles
  ciblageAttendu: { ageMin: 18, ageMax: 40, genre: 'femmes', placements: ['facebook'] },
  source: 'app', ...meta(uid), ...over,
});
const ligneDoc = (uid, sid, cid, jour, over = {}) => ({
  sponsorId: sid, clientId: cid, jour, estimeUsdCents: 1000, tauxVente: 357, usdCents: 1000, dzd: 3570, statut: 'estime',
  confirmeParUid: null, confirmeLe: null, source: 'app', ...meta(uid), ...over,
});
const PS = (id) => `sponsorsOuverts/${id}`;
const PL = (sid, jour) => `lignesSponsorOuvert/${sid}_${jour}`;

/** Client + sponsor semés sans règles ; renvoie {cid, sid}. */
async function preparer(over = {}, { client = {} } = {}) {
  const cid = nid('cli_so');
  const sid = nid('so');
  await seed(`clients/${cid}`, clientDoc(U.admin, client));
  await seed(PS(sid), sponsorDoc(U.douaa, cid, over));
  return { cid, sid };
}

// ------------------------------------------------------------------ matrice des rôles
for (const role of ROLES) {
  const permis = role === 'equipe' || role === 'admin';
  const lecteur = permis || role === 'assistant'; // lot 29 (D31) : l'assistant actif lit tout (jamais d'écriture)
  test(`sponsorsOuverts — lecture par ${role} : ${lecteur ? 'autorisée' : 'refusée'}`, async () => {
    const { sid } = await preparer();
    await (lecteur ? ok : ko)(lire(ROLE_UID[role], PS(sid)));
  });
  test(`sponsorsOuverts — création par ${role} : ${permis ? 'autorisée' : 'refusée'}`, async () => {
    const cid = nid('cli_so');
    await seed(`clients/${cid}`, clientDoc(U.admin));
    const uid = ROLE_UID[role];
    await (permis ? ok : ko)(creer(uid, PS(nid('so')), sponsorDoc(uid, cid, { debut: TODAY, paliers: [palier(uid, TODAY)] })));
  });
  test(`lignesSponsorOuvert — lecture par ${role} : ${lecteur ? 'autorisée' : 'refusée'}`, async () => {
    const { sid, cid } = await preparer();
    await seed(PL(sid, HIER), ligneDoc(U.douaa, sid, cid, HIER));
    await (lecteur ? ok : ko)(lire(ROLE_UID[role], PL(sid, HIER)));
  });
}
test('requêtes : équipe oui (statut in, clientId ==, sponsorId ==), anonyme non', async () => {
  const d = await db(U.douaa);
  await ok(getDocs(query(collection(d, 'sponsorsOuverts'), where('statut', 'in', ['actif', 'arrete']))));
  await ok(getDocs(query(collection(d, 'lignesSponsorOuvert'), where('clientId', '==', 'x'))));
  await ok(getDocs(query(collection(d, 'lignesSponsorOuvert'), where('sponsorId', '==', 'x'))));
  await ko(getDocs(collection(await db(null), 'sponsorsOuverts')));
});

// ------------------------------------------------------------------ création du sponsor
test('création : début passé (rattrapage) autorisé', async () => {
  const cid = nid('cli_so'); await seed(`clients/${cid}`, clientDoc(U.admin));
  await ok(creer(U.douaa, PS(nid('so')), sponsorDoc(U.douaa, cid)));
});
for (const [nom, fab] of [
  ['sans executePar', (u, c) => sponsorDoc(u, c, { executePar: null })],
  ['executePar hors liste', (u, c) => sponsorDoc(u, c, { executePar: 'bob' })],
  ['début futur', (u, c) => sponsorDoc(u, c, { debut: DEMAIN, paliers: [palier(u, DEMAIN)] })],
  ['début avant le verrou de caisse', (u, c) => sponsorDoc(u, c, { debut: '2025-12-30', paliers: [palier(u, '2025-12-30')] })],
  ['client inexistant', (u) => sponsorDoc(u, 'cli_absent_so')],
  ['statut ≠ actif', (u, c) => sponsorDoc(u, c, { statut: 'arrete' })],
  ['champ en trop', (u, c) => ({ ...sponsorDoc(u, c), extra: 1 })],
  ['champ manquant', (u, c) => sans(sponsorDoc(u, c), 'recap')],
  ['palier 0 ≠ début', (u, c) => sponsorDoc(u, c, { paliers: [palier(u, J(-4))] })],
  ['palier d\'un autre compte', (u, c) => sponsorDoc(u, c, { paliers: [palier(U.ryma, J(-5))] })],
  ['deux paliers à la création', (u, c) => sponsorDoc(u, c, { paliers: [palier(u, J(-5)), palier(u, J(-5))] })],
  ['budget 0', (u, c) => sponsorDoc(u, c, { paliers: [palier(u, J(-5), { budgetUsdCents: 0 })] })],
  ['taux client < 100', (u, c) => sponsorDoc(u, c, { paliers: [palier(u, J(-5), { tauxVente: 50 })] })],
  ['enregistrePar ≠ compte connecté', (u, c) => sponsorDoc(u, c, { enregistrePar: U.ryma })],
  ['source import', (u, c) => sponsorDoc(u, c, { source: 'import' })],
  ['déjà arrêté (fin posée)', (u, c) => sponsorDoc(u, c, { fin: HIER })],
]) {
  test(`création refusée — ${nom}`, async () => {
    const cid = nid('cli_so'); await seed(`clients/${cid}`, clientDoc(U.admin));
    await ko(creer(U.douaa, PS(nid('so')), fab(U.douaa, cid)));
  });
}
test('suppression : refusée pour tous (admin compris)', async () => {
  const { sid, cid } = await preparer();
  await seed(PL(sid, HIER), ligneDoc(U.douaa, sid, cid, HIER));
  await ko(supprimer(U.admin, PS(sid)));
  await ko(supprimer(U.admin, PL(sid, HIER)));
  await ko(supprimer(U.douaa, PS(sid)));
});

// ------------------------------------------------------------------ paliers (découpage de liste prouvé ici)
test('ajout d\'un palier (demain, aujourd\'hui) : autorisé — d.paliers[0:n] == a.paliers', async () => {
  const { sid } = await preparer();
  const a = (await lireSansRegles(PS(sid))).paliers;
  await ok(modifier(U.douaa, PS(sid), { paliers: [...a, palier(U.douaa, DEMAIN, { budgetUsdCents: 2000 })], ...maj(U.douaa) }));
  const b = (await lireSansRegles(PS(sid))).paliers;
  await ok(modifier(U.douaa, PS(sid), { paliers: [...b, palier(U.douaa, TODAY, { budgetUsdCents: 1500 })], ...maj(U.douaa) }));
});
test('paliers refusés : antidaté, ancien palier réécrit, deux d\'un coup, retrait, au nom d\'un autre', async () => {
  const { sid } = await preparer();
  const a = (await lireSansRegles(PS(sid))).paliers;
  await ko(modifier(U.douaa, PS(sid), { paliers: [...a, palier(U.douaa, HIER)], ...maj(U.douaa) }));
  await ko(modifier(U.douaa, PS(sid), { paliers: [{ ...a[0], budgetUsdCents: 500 }, palier(U.douaa, DEMAIN)], ...maj(U.douaa) }));
  await ko(modifier(U.douaa, PS(sid), { paliers: [...a, palier(U.douaa, DEMAIN), palier(U.douaa, DEMAIN)], ...maj(U.douaa) }));
  await ko(modifier(U.douaa, PS(sid), { paliers: [], ...maj(U.douaa) }));
  await ko(modifier(U.douaa, PS(sid), { paliers: [...a, palier(U.ryma, DEMAIN)], ...maj(U.douaa) }));
});
test('taux client : changé par l\'équipe comme par l\'admin (décision du 27/12), jamais sous 100', async () => {
  const { sid } = await preparer();
  const a = (await lireSansRegles(PS(sid))).paliers;
  await ko(modifier(U.douaa, PS(sid), { paliers: [...a, palier(U.douaa, DEMAIN, { tauxVente: 50 })], ...maj(U.douaa) }));
  await ok(modifier(U.douaa, PS(sid), { paliers: [...a, palier(U.douaa, DEMAIN, { tauxVente: 370 })], ...maj(U.douaa) }));
});
test('champs immuables : client, début, taux d\'achat, exécutant, plateforme, enregistrePar', async () => {
  const { sid } = await preparer();
  for (const patch of [{ clientId: 'cli_autre' }, { debut: J(-4) }, { tauxAchat: 260 }, { executePar: 'ryma' }, { plateforme: 'tiktok' }, { enregistrePar: U.ryma }]) {
    await ko(modifier(U.admin, PS(sid), { ...patch, ...maj(U.admin) }));
  }
  await ok(modifier(U.douaa, PS(sid), { note: 'Relancer jeudi', comptePubId: 'pub_1', ...maj(U.douaa) }));
});

// ------------------------------------------------------------------ arrêt, reprise, annulation
const arret = (uid, fin, over = {}) => ({ statut: 'arrete', fin, arreteLe: Date.now(), arreteJour: TODAY, arreteParUid: uid, ...maj(uid), ...over });
test('arrêt : autorisé (fin = aujourd\'hui, fin = début)', async () => {
  const a = await preparer();
  await ok(modifier(U.douaa, PS(a.sid), arret(U.douaa, TODAY)));
  const b = await preparer();
  await ok(modifier(U.douaa, PS(b.sid), arret(U.douaa, J(-5))));
});
test('arrêt refusé : fin future, fin < début, au nom d\'un autre, arreteJour faux, budget changé en même temps', async () => {
  const { sid } = await preparer();
  await ko(modifier(U.douaa, PS(sid), arret(U.douaa, DEMAIN)));
  await ko(modifier(U.douaa, PS(sid), arret(U.douaa, J(-6))));
  await ko(modifier(U.douaa, PS(sid), arret(U.ryma, TODAY)));
  await ko(modifier(U.douaa, PS(sid), arret(U.douaa, TODAY, { arreteJour: HIER })));
  const a = (await lireSansRegles(PS(sid))).paliers;
  await ko(modifier(U.douaa, PS(sid), arret(U.douaa, TODAY, { paliers: [...a, palier(U.douaa, DEMAIN)] })));
});
test('arrêté : budget refusé ; reprise (annuler l\'arrêt) autorisée', async () => {
  const { sid } = await preparer({ statut: 'arrete', fin: HIER, arreteLe: NOW, arreteJour: TODAY, arreteParUid: U.douaa });
  const a = (await lireSansRegles(PS(sid))).paliers;
  await ko(modifier(U.douaa, PS(sid), { paliers: [...a, palier(U.douaa, DEMAIN)], ...maj(U.douaa) }));
  await ko(modifier(U.douaa, PS(sid), { statut: 'actif', fin: null, ...maj(U.douaa) }), 'reprise incomplète');
  await ok(modifier(U.douaa, PS(sid), { statut: 'actif', fin: null, arreteLe: null, arreteJour: null, arreteParUid: null, ...maj(U.douaa) }));
});
test('annulation : sans ligne autorisée, avec ligne refusée', async () => {
  const a = await preparer();
  await ok(modifier(U.douaa, PS(a.sid), { statut: 'annule', ...maj(U.douaa) }));
  const b = await preparer();
  await seed(PL(b.sid, J(-5)), ligneDoc(U.douaa, b.sid, b.cid, J(-5)));
  await ko(modifier(U.douaa, PS(b.sid), { statut: 'annule', ...maj(U.douaa) }));
});
test('figé : toute modification d\'un sponsor clôturé ou annulé est refusée (admin compris)', async () => {
  for (const statut of ['cloture', 'annule']) {
    const { sid } = await preparer({ statut });
    await ko(modifier(U.admin, PS(sid), { note: 'x', ...maj(U.admin) }));
    await ko(modifier(U.admin, PS(sid), { statut: 'actif', ...maj(U.admin) }));
  }
});

// ------------------------------------------------------------------ lignes (math.abs prouvé ici)
test('ligne : création autorisée (hier, montant demi-dinar 1250 c × 357,5 = 4469)', async () => {
  const { sid, cid } = await preparer();
  await ok(creer(U.douaa, PL(sid, HIER), ligneDoc(U.douaa, sid, cid, HIER)));
  const s2 = await preparer({ paliers: [palier(U.douaa, J(-5), { budgetUsdCents: 1250, tauxVente: 357.5 })] });
  await ok(creer(U.douaa, PL(s2.sid, HIER), ligneDoc(U.douaa, s2.sid, s2.cid, HIER, { estimeUsdCents: 1250, usdCents: 1250, tauxVente: 357.5, dzd: 4469 })));
});
for (const [nom, fab] of [
  ['aujourd\'hui', (s, c) => [TODAY, ligneDoc(U.douaa, s, c, TODAY)]],
  ['demain', (s, c) => [DEMAIN, ligneDoc(U.douaa, s, c, DEMAIN)]],
  ['avant le début', (s, c) => [J(-6), ligneDoc(U.douaa, s, c, J(-6))]],
  ['client ≠ sponsor', (s) => [HIER, ligneDoc(U.douaa, s, 'cli_autre', HIER)]],
  ['dzd incohérent (+1 DA)', (s, c) => [HIER, ligneDoc(U.douaa, s, c, HIER, { dzd: 3571 })]],
  ['dzd incohérent (−1 DA)', (s, c) => [HIER, ligneDoc(U.douaa, s, c, HIER, { dzd: 3569 })]],
  ['usdCents ≠ estimé à la création', (s, c) => [HIER, ligneDoc(U.douaa, s, c, HIER, { usdCents: 900, dzd: 3213 })]],
  ['statut confirme à la création', (s, c) => [HIER, ligneDoc(U.douaa, s, c, HIER, { statut: 'confirme', confirmeParUid: U.douaa, confirmeLe: NOW })]],
  ['champ en trop', (s, c) => [HIER, { ...ligneDoc(U.douaa, s, c, HIER), x: 1 }]],
  ['createdBy d\'un autre', (s, c) => [HIER, ligneDoc(U.douaa, s, c, HIER, { createdBy: U.ryma })]],
]) {
  test(`ligne refusée — ${nom}`, async () => {
    const { sid, cid } = await preparer();
    const [jour, data] = fab(sid, cid);
    await ko(creer(U.douaa, PL(sid, jour), data));
  });
}
test('ligne refusée : id ≠ {sponsorId}_{jour}, sponsor inexistant, sponsor clôturé, après la fin, avant le verrou', async () => {
  const { sid, cid } = await preparer();
  await ko(creer(U.douaa, PL(sid, J(-2)), ligneDoc(U.douaa, sid, cid, HIER)));
  await ko(creer(U.douaa, PL('so_absent', HIER), ligneDoc(U.douaa, 'so_absent', cid, HIER)));
  const c = await preparer({ statut: 'cloture' });
  await ko(creer(U.douaa, PL(c.sid, HIER), ligneDoc(U.douaa, c.sid, c.cid, HIER)));
  const f = await preparer({ statut: 'arrete', fin: J(-3), arreteLe: NOW, arreteJour: TODAY, arreteParUid: U.douaa });
  await ko(creer(U.douaa, PL(f.sid, J(-2)), ligneDoc(U.douaa, f.sid, f.cid, J(-2))));
  await ok(creer(U.douaa, PL(f.sid, J(-3)), ligneDoc(U.douaa, f.sid, f.cid, J(-3))));
  const v = await preparer({ debut: '2025-12-30', paliers: [palier(U.douaa, '2025-12-30')] });
  await ko(creer(U.douaa, PL(v.sid, '2025-12-31'), ligneDoc(U.douaa, v.sid, v.cid, '2025-12-31')));
});
const confirmation = (uid, usdCents, dzd, over = {}) => ({ usdCents, dzd, statut: 'confirme', confirmeParUid: uid, confirmeLe: Date.now(), ...maj(uid), ...over });
test('confirmation : autorisée (8,37 $ → 2 988 DA ; 0 $), puis modifiable', async () => {
  const { sid, cid } = await preparer();
  await seed(PL(sid, HIER), ligneDoc(U.douaa, sid, cid, HIER));
  await ok(modifier(U.ryma, PL(sid, HIER), confirmation(U.ryma, 837, 2988)));
  await ok(modifier(U.douaa, PL(sid, HIER), confirmation(U.douaa, 0, 0)));
});
test('confirmation refusée : au nom d\'un autre, dzd faux, jour / taux / client modifiés, statut estime, après clôture', async () => {
  const { sid, cid } = await preparer();
  await seed(PL(sid, HIER), ligneDoc(U.douaa, sid, cid, HIER));
  await ko(modifier(U.douaa, PL(sid, HIER), confirmation(U.ryma, 837, 2988)));
  await ko(modifier(U.douaa, PL(sid, HIER), confirmation(U.douaa, 837, 2900)));
  await ko(modifier(U.douaa, PL(sid, HIER), confirmation(U.douaa, 837, 2988, { jour: J(-2) })));
  await ko(modifier(U.douaa, PL(sid, HIER), confirmation(U.douaa, 837, 3013, { tauxVente: 360 })));
  await ko(modifier(U.douaa, PL(sid, HIER), confirmation(U.douaa, 837, 2988, { clientId: 'cli_x' })));
  await ko(modifier(U.douaa, PL(sid, HIER), confirmation(U.douaa, 837, 2988, { statut: 'estime' })));
  const c = await preparer({ statut: 'cloture' });
  await seed(PL(c.sid, HIER), ligneDoc(U.douaa, c.sid, c.cid, HIER));
  await ko(modifier(U.admin, PL(c.sid, HIER), confirmation(U.admin, 0, 0)));
});

// ------------------------------------------------------------------ charge : 60 lignes dans UNE transaction
test('CHARGE — transaction de 60 créations de lignes + client + journal : autorisée (limite des accès aux documents)', async () => {
  const { sid, cid } = await preparer({ debut: J(-61), paliers: [palier(U.douaa, J(-61))] });
  const d = await db(U.douaa);
  const jours = Array.from({ length: 60 }, (_, i) => J(-61 + i));
  await ok(runTransaction(d, async (tx) => {
    for (const j of jours) await tx.get(doc(d, 'lignesSponsorOuvert', `${sid}_${j}`));
    const cl = await tx.get(doc(d, 'clients', cid));
    for (const j of jours) tx.set(doc(d, 'lignesSponsorOuvert', `${sid}_${j}`), ligneDoc(U.douaa, sid, cid, j));
    tx.update(doc(d, 'clients', cid), { soldeDzd: (cl.data().soldeDzd ?? 0) + 60 * 3570, detteDepuis: TODAY, ...maj(U.douaa) });
    tx.set(doc(d, 'journal', nid('jrn')), { ts: Date.now(), uid: U.douaa, action: 'sponsor_ouvert.lignes', col: 'sponsorsOuverts', refId: sid, details: { n: 60 }, recuLe: serverTimestamp() });
  }));
  const c = await lireSansRegles(`clients/${cid}`);
  if (c.soldeDzd !== 214200) throw new Error(`solde ${c.soldeDzd}`);
});
test('CHARGE — la même transaction avec UNE ligne invalide est refusée en entier (tout ou rien)', async () => {
  const { sid, cid } = await preparer({ debut: J(-61), paliers: [palier(U.douaa, J(-61))] });
  const d = await db(U.douaa);
  await ko(runTransaction(d, async (tx) => {
    for (let i = 0; i < 59; i++) tx.set(doc(d, 'lignesSponsorOuvert', `${sid}_${J(-61 + i)}`), ligneDoc(U.douaa, sid, cid, J(-61 + i)));
    tx.set(doc(d, 'lignesSponsorOuvert', `${sid}_${TODAY}`), ligneDoc(U.douaa, sid, cid, TODAY));
  }));
  const l = await lireSansRegles(PL(sid, J(-61)));
  if (l) throw new Error('aucune ligne ne doit avoir été écrite');
});

test('CHARGE — témoin : l\'émulateur applique bien la limite d\'accès (25 sponsors DIFFÉRENTS dans un lot : refusé)', async () => {
  // Le test des 60 lignes ci-dessus n'a de sens que si la limite existe : ici 25 get() de documents distincts
  // (+ profil + réglages) dépassent la limite de 20 et le lot est refusé, alors que 60 get() du MÊME sponsor passent
  // (les accès répétés au même document sont comptés une fois).
  const cid = nid('cli_so'); await seed(`clients/${cid}`, clientDoc(U.admin));
  const sids = [];
  for (let i = 0; i < 25; i++) { const sid = nid('so'); sids.push(sid); await seed(PS(sid), sponsorDoc(U.douaa, cid)); }
  const d = await db(U.douaa);
  const b = writeBatch(d);
  for (const sid of sids) b.set(doc(d, 'lignesSponsorOuvert', `${sid}_${HIER}`), ligneDoc(U.douaa, sid, cid, HIER));
  await ko(b.commit());
  const b5 = writeBatch(d);
  for (const sid of sids.slice(0, 5)) b5.set(doc(d, 'lignesSponsorOuvert', `${sid}_${HIER}`), ligneDoc(U.douaa, sid, cid, HIER));
  await ok(b5.commit());
});

// ------------------------------------------------------------------ clôture (getAfter prouvé ici)
async function arreteDepuis(joursAvant, over = {}) {
  return preparer({ debut: J(-20), paliers: [palier(U.douaa, J(-20))], statut: 'arrete', fin: J(-10),
    arreteLe: NOW - joursAvant * JOUR, arreteJour: J(-joursAvant), arreteParUid: U.douaa, ...over });
}
const recap = (totalDzd, totalUsdCents) => ({ du: J(-20), au: J(-10), nbJours: 11, nbEstimes: 11, totalUsdCents, totalDzd, jourRecap: J(-10) });
const cloture = (uid, sid, totalDzd, totalUsdCents, over = {}) => ({
  statut: 'cloture', recapOperationId: `ope_${sid}`, recap: recap(totalDzd, totalUsdCents), clotureLe: Date.now(), clotureParUid: uid, ...maj(uid), ...over,
});
async function cloturer(uid, sid, cid, { prix = 39270, usd = 11000, opClient = cid, opId = `ope_${sid}`, sansOp = false, patch = {} } = {}) {
  const d = await db(uid);
  const b = writeBatch(d);
  if (!sansOp) b.set(doc(d, 'operations', opId), operationLancee(uid, { clientId: opClient, prixDzd: prix, budgetUsdCents: usd, dureeJours: 1, executePar: 'douaa' }));
  b.update(doc(d, 'sponsorsOuverts', sid), cloture(uid, sid, prix, usd, patch));
  return b.commit();
}
test('clôture : J+7 avec opération récapitulative (batch opération + sponsor) autorisée, par l\'admin', async () => {
  const { sid, cid } = await arreteDepuis(7);
  await ok(cloturer(U.admin, sid, cid));
});
test('clôture refusée : avant J+7, sans opération, opération d\'un autre client, prix différent, autre id, au nom d\'un autre', async () => {
  const a = await arreteDepuis(6);
  await ko(cloturer(U.admin, a.sid, a.cid));
  const b = await arreteDepuis(8);
  await ko(cloturer(U.admin, b.sid, b.cid, { sansOp: true }));
  await ko(cloturer(U.admin, b.sid, b.cid, { opClient: 'cli_autre' }));
  await ko(cloturer(U.admin, b.sid, b.cid, { patch: { recap: recap(39000, 11000) } }));
  await ko(cloturer(U.admin, b.sid, b.cid, { opId: nid('ope'), patch: { recapOperationId: `ope_${b.sid}` } }));
  await ko(cloturer(U.admin, b.sid, b.cid, { patch: { clotureParUid: U.ryma } }));
  const c = await preparer();
  await ko(cloturer(U.admin, c.sid, c.cid), 'sponsor actif : pas de clôture');
});
test('clôture à 0 : sans opération autorisée seulement si tout vaut 0', async () => {
  const a = await arreteDepuis(9);
  await ok(modifier(U.admin, PS(a.sid), cloture(U.admin, a.sid, 0, 0, { recapOperationId: null })));
  const b = await arreteDepuis(9);
  await ko(modifier(U.admin, PS(b.sid), cloture(U.admin, b.sid, 3570, 1000, { recapOperationId: null })));
});
test('clôture refusée à l\'équipe (l\'opération récapitulative est réservée à l\'admin)', async () => {
  const { sid, cid } = await arreteDepuis(8);
  await ko(cloturer(U.ryma, sid, cid));
});
test('après clôture : la ligne ne peut plus être créée ni confirmée', async () => {
  const { sid, cid } = await arreteDepuis(8);
  await seed(PL(sid, J(-10)), ligneDoc(U.douaa, sid, cid, J(-10)));
  await ok(cloturer(U.admin, sid, cid));
  await ko(modifier(U.douaa, PL(sid, J(-10)), confirmation(U.douaa, 0, 0)));
  await ko(creer(U.douaa, PL(sid, J(-11)), ligneDoc(U.douaa, sid, cid, J(-11))));
});
void sans;
