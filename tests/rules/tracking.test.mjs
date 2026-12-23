// Règles du portail « Tracking client » (lot 19) :
//  - trackingPublic/{code} : `get` par n'importe qui (même anonyme) SEULEMENT si actif ; `list` interdit à tous
//    (ni énumération, ni requête par champ) ; écriture équipe/admin, champs stricts bornés ; seul l'admin révoque ;
//    une révocation est définitive ; suppression interdite à tous (la projection révoquée sert de pierre tombale).
//  - trackingLiens/{clientId} : correspondance client → code ; `get` équipe/admin, `list` admin seulement ; cohérente avec
//    la projection (même lot) ; suppression admin seulement si la projection est révoquée ou absente.
import { test } from 'node:test';
import { writeBatch, limit } from 'firebase/firestore';
import {
  env, U, ok, ko, seed, creer, modifier, lire, supprimer, db, getDocs, collection, query, where, doc, NOW,
} from './helpers.mjs';
import { genererCode, projeterPourClient, projectionRevoquee, documentLien, CHAMPS_SPONSOR } from '../../src/core/tracking.js';

await env();

const pub = (c) => `trackingPublic/${c}`;
const lien = (id) => `trackingLiens/${id}`;
/** Sponsor « plein » (aucun champ nul) : le pire cas pour le nombre d'expressions évaluées. */
const plein = (i = 0) => ({
  ref: `Offre ${i}`, plateforme: 'meta', statut: 'en_cours', debut: '2026-12-01', fin: '2026-12-31', dureeJours: 31, devise: 'USD',
  budget: 10000, budgetType: 'total', depense: 4200, depenseEstimee: false, restant: 5800, tauxDzd: 360.5, resultats: 33,
  typeResultat: 'messages', depensePlateforme: 4200, budgetPlateforme: 10000, devisePlateforme: 'USD', periodeDu: '2026-12-01',
  periodeAu: '2026-12-18', fraicheur: 'a_jour', observeLe: NOW - 3_600_000,
});
const projection = (over = {}) => ({ v: 1, actif: true, client: 'Boutique Test', sponsors: [plein(0), plein(1)], autres: 0, publieLe: NOW, ...over });
const actifSeme = async (over) => { const c = genererCode(); await seed(pub(c), projection(over)); return c; };
const revoqueSeme = async () => { const c = genererCode(); await seed(pub(c), projectionRevoquee(NOW)); return c; };

// ---------------------------------------------------------------------------
// Lecture publique : get seulement, actif seulement
// ---------------------------------------------------------------------------
test('get d\'une projection ACTIVE : autorisé pour anonyme, assistant, sans profil, équipe, admin', async () => {
  const c = await actifSeme();
  for (const uid of ['anonyme', U.assistant, U.sansProfil, U.inactif, U.douaa, U.admin]) await ok(lire(uid, pub(c)));
});
test('get d\'une projection RÉVOQUÉE : refusé pour anonyme, sans profil, désactivés ; équipe, admin et assistant actif (lot 29) la voient', async () => {
  const c = await revoqueSeme();
  for (const uid of ['anonyme', U.sansProfil, U.inactif, U.assistantInactif]) await ko(lire(uid, pub(c)));
  await ok(lire(U.assistant, pub(c)));
  await ok(lire(U.douaa, pub(c)));
  await ok(lire(U.admin, pub(c)));
});
test('get d\'un code INEXISTANT : même refus que révoqué pour anonyme et désactivés ; l\'assistant actif (lot 29) lit un document absent sans erreur de droit', async () => {
  for (const uid of ['anonyme', U.assistantInactif]) await ko(lire(uid, pub(genererCode())));
  await ok(lire(U.assistant, pub(genererCode())));
});
test('list interdit à tous SAUF l\'assistant actif (lot 29, D31) : collection entière, filtre actif, filtre par nom, limite 1', async () => {
  await actifSeme();
  await ok(getDocs(query(collection(await db(U.assistant), 'trackingPublic'))));
  await ko(getDocs(query(collection(await db(U.assistantInactif), 'trackingPublic'))));
  for (const uid of ['anonyme', U.sansProfil, U.douaa, U.admin]) {
    const col = collection(await db(uid), 'trackingPublic');
    await ko(getDocs(query(col)));
    await ko(getDocs(query(col, where('actif', '==', true))));
    await ko(getDocs(query(col, where('client', '==', 'Boutique Test'))));
    await ko(getDocs(query(col, limit(1))));
  }
});

// ---------------------------------------------------------------------------
// Création / modification de la projection
// ---------------------------------------------------------------------------
test('création : équipe et admin autorisés (8 sponsors pleins = pire cas accepté)', async () => {
  await ok(creer(U.douaa, pub(genererCode()), projection()));
  await ok(creer(U.admin, pub(genererCode()), projection({ sponsors: Array.from({ length: 8 }, (_, i) => plein(i)) })));
});
test('création : la vraie projection de core/tracking est acceptée', async () => {
  const p = projeterPourClient({ client: { nom: 'Client R' }, operations: [{ id: 'op1', clientId: 'c', offreId: null, libelle: 'Perso', plateforme: 'meta',
    prixDzd: 1000, budgetUsdCents: 500, dureeJours: 3, statut: 'en_attente' }], sponsorsOuverts: [], lignes: [], observations: [], now: NOW });
  await ok(creer(U.douaa, pub(genererCode()), p));
});
test('création refusée : anonyme, assistant, sans profil, comptes désactivés', async () => {
  for (const uid of ['anonyme', U.assistant, U.sansProfil, U.inactif, U.adminInactif]) await ko(creer(uid, pub(genererCode()), projection()));
});
// Les règles ne vérifient que la FORME du code (alphabet base64url, 22 à 64 caractères) ; l'entropie (128 bits) dépend de
// l'application (core/tracking.genererCode), jamais des règles : 'A'.repeat(22) serait accepté.
test('création refusée : code de forme invalide (trop court, trop long, caractère hors base64url)', async () => {
  for (const c of ['abc', 'A'.repeat(21), `${'A'.repeat(21)}.`, `${'A'.repeat(21)}=`, 'cli_123', `${'a'.repeat(65)}`]) {
    await ko(creer(U.douaa, pub(c), projection()));
  }
});
test('création refusée : champ interne ajouté (racine ou n\'importe quel sponsor, y compris le 8e)', async () => {
  for (const k of ['clientId', 'soldeDzd', 'notes', 'createdBy', 'telephone']) await ko(creer(U.douaa, pub(genererCode()), projection({ [k]: 'x' })));
  for (const k of ['executePar', 'tauxAchat', 'note', 'id', 'comptePubId', 'campagneId']) {
    const sponsors = Array.from({ length: 8 }, (_, i) => plein(i));
    sponsors[7] = { ...sponsors[7], [k]: 'x' };
    await ko(creer(U.douaa, pub(genererCode()), projection({ sponsors })));
  }
  const sansChamp = { ...plein(0) };
  delete sansChamp[CHAMPS_SPONSOR[5]];
  await ko(creer(U.douaa, pub(genererCode()), projection({ sponsors: [sansChamp] })));
});
test('création refusée : types et bornes (9 sponsors, nom > 60, ref > 80, statut/devise libres, sponsor non-map ; les autres valeurs : core/validerProjection)', async () => {
  const cas = [
    { sponsors: Array.from({ length: 9 }, (_, i) => plein(i)) },
    { client: 'x'.repeat(61) },
    { sponsors: [{ ...plein(), ref: 'x'.repeat(81) }] },
    { sponsors: [{ ...plein(), statut: 'probleme' }] },
    { sponsors: [{ ...plein(), devise: 'EUR' }] },
    { sponsors: [{ ...plein(), ref: 42 }] },
    { sponsors: [{ ...plein(), typeResultat: 'x'.repeat(41) }] },
    { sponsors: [{ ...plein(), typeResultat: 'Appelez le 0555 00 00 00' }] },
    { sponsors: [{ ...plein(), typeResultat: 'Messages' }] },
    { sponsors: ['texte'] },
    { v: 2 },
    { autres: -1 },
    { publieLe: NOW + 3_600_000 },
    { actif: false },
  ];
  for (const over of cas) await ko(creer(U.douaa, pub(genererCode()), projection(over)));
});
test('mise à jour : l\'équipe republie une projection active ; elle ne peut ni révoquer, ni réactiver', async () => {
  const c = await actifSeme();
  await ok(creer(U.douaa, pub(c), projection({ client: 'Nouveau nom', publieLe: Date.now() })));
  await ok(creer(U.ryma, pub(c), projection({ sponsors: Array.from({ length: 8 }, (_, i) => plein(i)), publieLe: Date.now() })));
  await ko(creer(U.douaa, pub(c), projectionRevoquee(Date.now())));
  const r = await revoqueSeme();
  await ko(creer(U.douaa, pub(r), projection()));
});
test('révocation : admin seulement, contenu vidé ; définitive (même l\'admin ne réactive pas)', async () => {
  const c = await actifSeme();
  await ko(creer(U.admin, pub(c), { ...projectionRevoquee(Date.now()), client: 'reste' }));
  await ko(creer(U.admin, pub(c), { ...projectionRevoquee(Date.now()), sponsors: [plein()] }));
  await ok(creer(U.admin, pub(c), projectionRevoquee(Date.now())));
  await ko(lire('anonyme', pub(c)));
  await ko(creer(U.admin, pub(c), projection()));
  await ko(modifier(U.admin, pub(c), { actif: true }));
});
test('typeResultat : chaque clé de la liste fermée est acceptée (8 sponsors pleins)', async () => {
  const types = ['messages', 'clics', 'prospects', 'achats', 'vues', 'interactions', 'abonnes', 'couverture', 'impressions', 'installations', 'autre'];
  for (let k = 0; k < types.length; k += 8) {
    const sponsors = types.slice(k, k + 8).map((typeResultat, i) => ({ ...plein(i), typeResultat }));
    await ok(creer(U.douaa, pub(genererCode()), projection({ sponsors })));
  }
  await ok(creer(U.douaa, pub(genererCode()), projection({ sponsors: [{ ...plein(), typeResultat: null }] })));
});
test('suppression de la projection : refusée à TOUS, même l\'admin (active ou révoquée : pierre tombale)', async () => {
  const c = await actifSeme();
  for (const uid of ['anonyme', U.assistant, U.douaa, U.admin]) await ko(supprimer(uid, pub(c)));
  const r = await revoqueSeme();
  for (const uid of ['anonyme', U.douaa, U.admin]) await ko(supprimer(uid, pub(r)));
});

// ---------------------------------------------------------------------------
// trackingLiens : correspondance client → code
// ---------------------------------------------------------------------------
let nClient = 0;
async function clientSeme() {
  nClient += 1;
  const id = `cli_tr_${process.pid}_${nClient}`;
  await seed(`clients/${id}`, { nom: 'Client lien' });
  return id;
}
async function lot(uid, ecritures) {
  const base = await db(uid);
  const b = writeBatch(base);
  for (const [chemin, data] of ecritures) b.set(doc(base, chemin), data);
  return b.commit();
}
const docLien = (uid, code, over = {}) => ({ ...documentLien(code, { uid, now: Date.now() }), ...over });

test('lien : l\'équipe crée lien + projection dans le même lot ; lecture équipe/admin seulement', async () => {
  const id = await clientSeme();
  const c = genererCode();
  await ok(lot(U.douaa, [[pub(c), projection()], [lien(id), docLien(U.douaa, c)]]));
  await ok(lire(U.douaa, lien(id)));
  await ok(lire(U.admin, lien(id)));
  await ok(lire(U.assistant, lien(id))); // lot 29 : l'assistant lit aussi les liens secrets (risque résiduel, §25)
  for (const uid of ['anonyme', U.sansProfil, U.inactif, U.assistantInactif]) await ko(lire(uid, lien(id)));
  await ok(getDocs(query(collection(await db(U.assistant), 'trackingLiens'))));
  await ko(getDocs(query(collection(await db('anonyme'), 'trackingLiens'))));
});
test('lien : `get` équipe autorisé, `list` équipe REFUSÉ (aucune récupération de tous les codes), `list` admin autorisé', async () => {
  const id = await clientSeme();
  const c = genererCode();
  await ok(lot(U.douaa, [[pub(c), projection()], [lien(id), docLien(U.douaa, c)]]));
  await ok(lire(U.ryma, lien(id)));
  for (const uid of [U.douaa, U.ryma]) {
    const col = collection(await db(uid), 'trackingLiens');
    await ko(getDocs(query(col)));
    await ko(getDocs(query(col, limit(1))));
    await ko(getDocs(query(col, where('actif', '==', true))));
  }
  await ok(getDocs(query(collection(await db(U.admin), 'trackingLiens'))));
});
test('lien refusé : sans projection active, client inexistant, majPar d\'un autre, champ en trop, anonyme/assistant', async () => {
  const id = await clientSeme();
  const c = genererCode();
  await ko(lot(U.douaa, [[lien(id), docLien(U.douaa, c)]]));
  await ko(lot(U.douaa, [[pub(c), projection()], [lien('cli_inexistant_tr'), docLien(U.douaa, c)]]));
  await ko(lot(U.douaa, [[pub(c), projection()], [lien(id), docLien(U.douaa, c, { majPar: U.admin })]]));
  await ko(lot(U.douaa, [[pub(c), projection()], [lien(id), docLien(U.douaa, c, { clientNom: 'x' })]]));
  for (const uid of ['anonyme', U.assistant]) await ko(lot(uid, [[pub(c), projection()], [lien(id), docLien(uid, c)]]));
});
test('lien : l\'équipe republie (majLe) ; elle ne change ni le code ni l\'état', async () => {
  const id = await clientSeme();
  const c = genererCode();
  await ok(lot(U.douaa, [[pub(c), projection()], [lien(id), docLien(U.douaa, c)]]));
  const d = await (await lire(U.douaa, lien(id))).data();
  await ok(lot(U.ryma, [[pub(c), projection({ publieLe: Date.now(), sponsors: Array.from({ length: 8 }, (_, i) => plein(i)) })], [lien(id), { ...d, majLe: Date.now(), majPar: U.ryma }]]));
  const c2 = genererCode();
  await ko(lot(U.douaa, [[pub(c), projectionRevoquee(Date.now())], [pub(c2), projection()], [lien(id), { ...d, code: c2, majLe: Date.now(), majPar: U.douaa }]]));
  await ko(lot(U.douaa, [[pub(c), projectionRevoquee(Date.now())], [lien(id), { ...d, actif: false, majLe: Date.now(), majPar: U.douaa }]]));
});
test('lien : l\'admin révoque (projection vidée dans le même lot) puis renouvelle (ancien code invalidé)', async () => {
  const id = await clientSeme();
  const c = genererCode();
  await ok(lot(U.douaa, [[pub(c), projection()], [lien(id), docLien(U.douaa, c)]]));
  const d = await (await lire(U.admin, lien(id))).data();
  // révoquer sans vider la projection : refusé
  await ko(lot(U.admin, [[lien(id), { ...d, actif: false, majLe: Date.now(), majPar: U.admin }]]));
  await ok(lot(U.admin, [[pub(c), projectionRevoquee(Date.now())], [lien(id), { ...d, actif: false, majLe: Date.now(), majPar: U.admin }]]));
  await ko(lire('anonyme', pub(c)));
  // l'équipe ne peut pas renouveler un lien révoqué
  const c2 = genererCode();
  await ko(lot(U.douaa, [[pub(c2), projection()], [lien(id), docLien(U.douaa, c2)]]));
  await ok(lot(U.admin, [[pub(c2), projection()], [lien(id), docLien(U.admin, c2)]]));
  await ok(lire('anonyme', pub(c2)));
});
test('lien : renouveler sans révoquer l\'ancienne projection est refusé', async () => {
  const id = await clientSeme();
  const c = genererCode();
  await ok(lot(U.admin, [[pub(c), projection()], [lien(id), docLien(U.admin, c)]]));
  const c2 = genererCode();
  await ko(lot(U.admin, [[pub(c2), projection()], [lien(id), docLien(U.admin, c2)]]));
  await ok(lot(U.admin, [[pub(c), projectionRevoquee(Date.now())], [pub(c2), projection()], [lien(id), docLien(U.admin, c2)]]));
});
test('lien : suppression admin seulement, et seulement si la projection est révoquée ou inexistante', async () => {
  const id = await clientSeme();
  await seed(lien(id), { code: genererCode(), actif: false, creeLe: NOW, majLe: NOW, majPar: U.admin });
  await ko(supprimer(U.douaa, lien(id)));
  await ok(supprimer(U.admin, lien(id)));
  // projection ACTIVE : supprimer le lien la rendrait orpheline (plus révocable depuis le CRM) → refusé, même à l'admin
  const idActif = await clientSeme();
  const cActif = await actifSeme();
  await seed(lien(idActif), { code: cActif, actif: true, creeLe: NOW, majLe: NOW, majPar: U.admin });
  await ko(supprimer(U.douaa, lien(idActif)));
  await ko(supprimer(U.admin, lien(idActif)));
  // projection révoquée : autorisé (admin)
  const idRev = await clientSeme();
  const cRev = await revoqueSeme();
  await seed(lien(idRev), { code: cRev, actif: false, creeLe: NOW, majLe: NOW, majPar: U.admin });
  await ko(supprimer(U.douaa, lien(idRev)));
  await ok(supprimer(U.admin, lien(idRev)));
});
