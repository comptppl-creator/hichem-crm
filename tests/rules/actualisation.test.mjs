// Règles du bloc demandesActualisation (lot 20) : création seule par l'équipe/admin, id = client + jour d'Alger,
// UNE demande par client et par jour (pas d'écrasement), état initial en_attente ; évolution d'état par l'assistant
// ou l'admin seulement, champs limités, identité figée, état final définitif ; jamais de suppression.
import { test } from 'node:test';
import {
  env, U, ok, ko, seed, creer, modifier, lire, supprimer, sans, db, getDocs, collection, query, where, NOW, TODAY, nid,
} from './helpers.mjs';
import { client } from './fabriques.mjs';
import { jourDe } from '../../src/core/dates.js';

await env();
const H24 = 86_400_000;
const chemin = (d) => `demandesActualisation/${d.clientId}_${d.jour}`;
let cliId;
const nouveauClient = async () => { cliId = nid('cliact'); await seed(`clients/${cliId}`, client(U.admin)); return cliId; };
const demande = (uid, over = {}) => ({
  clientId: cliId, clientNom: 'Client Test', jour: TODAY, statut: 'en_attente', demandeLe: Date.now(), demandePar: uid, ...over,
});
const semee = async (uid = U.douaa, over = {}) => { await nouveauClient(); const d = demande(uid, over); await seed(chemin(d), d); return d; };

// ---------------------------------------------------------------------------
// Création
// ---------------------------------------------------------------------------
test('équipe et admin : créent la demande du jour (id déterministe, en_attente)', async () => {
  await nouveauClient();
  const d = demande(U.douaa);
  await ok(creer(U.douaa, chemin(d), d));
  await nouveauClient();
  const e = demande(U.admin);
  await ok(creer(U.admin, chemin(e), e));
});

test('refusé : assistant, anonyme, sans profil, comptes désactivés ne créent pas', async () => {
  await nouveauClient();
  for (const uid of [U.assistant, 'anonyme', U.sansProfil, U.inactif, U.adminInactif, U.assistantInactif]) {
    const d = demande(uid);
    await ko(creer(uid, chemin(d), d));
  }
});

test('refusé : pas de doublon — la demande du jour existe déjà (même en_attente, en cours ou terminée)', async () => {
  for (const statut of ['en_attente', 'en_cours', 'terminee', 'echouee']) {
    const d = await semee(U.douaa, statut === 'en_attente' ? {} : { statut, majLe: Date.now(), majPar: U.assistant });
    await ko(creer(U.douaa, chemin(d), demande(U.douaa)));
    await ko(creer(U.admin, chemin(d), demande(U.admin)));
  }
});

test('refusé : id non déterministe, autre jour, jour d\'hier ou de demain, jour inexistant', async () => {
  await nouveauClient();
  const d = demande(U.douaa);
  await ko(creer(U.douaa, `demandesActualisation/${cliId}_autre`, d));
  await ko(creer(U.douaa, `demandesActualisation/libre_${TODAY}`, d));
  await ko(creer(U.douaa, `demandesActualisation/${cliId}`, d));
  const hier = jourDe(NOW - H24);
  const demain = jourDe(NOW + H24);
  for (const jour of [hier, demain, '2026-13-40', '19/12/2026']) {
    const e = demande(U.douaa, { jour });
    await ko(creer(U.douaa, chemin(e), e));
  }
});

test('refusé : état initial autre que en_attente', async () => {
  for (const statut of ['en_cours', 'terminee', 'echouee', 'annulee']) {
    await nouveauClient();
    const d = demande(U.douaa, { statut });
    await ko(creer(U.douaa, chemin(d), d));
  }
});

test('refusé : client inexistant, demandePar d\'un autre, instant implausible, nom trop long, champ inconnu ou absent', async () => {
  await nouveauClient();
  const fantome = demande(U.douaa, { clientId: nid('fantome') });
  await ko(creer(U.douaa, chemin(fantome), fantome));
  const autre = demande(U.douaa, { demandePar: U.admin });
  await ko(creer(U.douaa, chemin(autre), autre));
  const vieux = demande(U.douaa, { demandeLe: 100 });
  await ko(creer(U.douaa, chemin(vieux), vieux));
  const futur = demande(U.douaa, { demandeLe: Date.now() + 3_600_000 });
  await ko(creer(U.douaa, chemin(futur), futur));
  const long = demande(U.douaa, { clientNom: 'x'.repeat(81) });
  await ko(creer(U.douaa, chemin(long), long));
  const inconnu = demande(U.douaa, { jeton: 'x' });
  await ko(creer(U.douaa, chemin(inconnu), inconnu));
  const avecMaj = demande(U.douaa, { majLe: Date.now(), majPar: U.douaa });
  await ko(creer(U.douaa, chemin(avecMaj), avecMaj));
  const d = demande(U.douaa);
  for (const champ of ['clientId', 'clientNom', 'jour', 'statut', 'demandeLe', 'demandePar']) {
    await ko(creer(U.douaa, chemin(d), sans(d, champ)));
  }
});

// ---------------------------------------------------------------------------
// Évolution de l'état
// ---------------------------------------------------------------------------
const avance = (uid, statut, extra = {}) => ({ statut, majLe: Date.now(), majPar: uid, ...extra });

test('assistant et admin : en_attente → en_cours → terminee ; en_attente → echouee avec message', async () => {
  const d = await semee();
  await ok(modifier(U.assistant, chemin(d), avance(U.assistant, 'en_cours')));
  await ok(modifier(U.assistant, chemin(d), avance(U.assistant, 'terminee', { message: 'Résultats publiés' })));
  const e = await semee();
  await ok(modifier(U.admin, chemin(e), avance(U.admin, 'echouee', { message: 'Compte pub non autorisé' })));
  const f = await semee();
  await ok(modifier(U.assistant, chemin(f), avance(U.assistant, 'terminee')));
});

test('refusé : équipe, anonyme, sans profil, comptes désactivés ne changent pas l\'état', async () => {
  const d = await semee();
  for (const uid of [U.douaa, U.ryma, 'anonyme', U.sansProfil, U.inactif, U.adminInactif, U.assistantInactif]) {
    await ko(modifier(uid, chemin(d), avance(uid, 'en_cours')));
  }
});

test('refusé : retour en arrière, même état, état inconnu, état final modifié', async () => {
  const d = await semee();
  await ko(modifier(U.assistant, chemin(d), avance(U.assistant, 'en_attente')));
  await ko(modifier(U.assistant, chemin(d), avance(U.assistant, 'annulee')));
  await ok(modifier(U.assistant, chemin(d), avance(U.assistant, 'en_cours')));
  await ko(modifier(U.assistant, chemin(d), avance(U.assistant, 'en_cours')));
  await ko(modifier(U.assistant, chemin(d), avance(U.assistant, 'en_attente')));
  await ok(modifier(U.assistant, chemin(d), avance(U.assistant, 'echouee', { message: 'Échec' })));
  for (const vers of ['en_cours', 'terminee', 'en_attente', 'echouee']) {
    await ko(modifier(U.assistant, chemin(d), avance(U.assistant, vers)));
    await ko(modifier(U.admin, chemin(d), avance(U.admin, vers)));
  }
});

test('refusé : identité figée (client, nom, jour, demandeLe, demandePar) et champ inconnu', async () => {
  const d = await semee();
  for (const patch of [{ clientId: 'autre' }, { clientNom: 'Autre' }, { jour: jourDe(NOW + H24) }, { demandeLe: 5 }, { demandePar: U.admin }, { jeton: 'x' }]) {
    await ko(modifier(U.assistant, chemin(d), { ...avance(U.assistant, 'en_cours'), ...patch }));
    await ko(modifier(U.admin, chemin(d), { ...avance(U.admin, 'en_cours'), ...patch }));
  }
});

test('refusé : majLe / majPar absents, faux ou d\'un autre ; message trop long ou non texte', async () => {
  const d = await semee();
  await ko(modifier(U.assistant, chemin(d), { statut: 'en_cours' }));
  await ko(modifier(U.assistant, chemin(d), { statut: 'en_cours', majLe: Date.now() }));
  await ko(modifier(U.assistant, chemin(d), { statut: 'en_cours', majPar: U.assistant }));
  await ko(modifier(U.assistant, chemin(d), avance(U.admin, 'en_cours')));
  await ko(modifier(U.assistant, chemin(d), { statut: 'en_cours', majLe: 100, majPar: U.assistant }));
  await ko(modifier(U.assistant, chemin(d), { statut: 'en_cours', majLe: Date.now() + 3_600_000, majPar: U.assistant }));
  await ko(modifier(U.assistant, chemin(d), avance(U.assistant, 'terminee', { message: 'x'.repeat(301) })));
  await ko(modifier(U.assistant, chemin(d), avance(U.assistant, 'terminee', { message: 42 })));
  await ok(modifier(U.assistant, chemin(d), avance(U.assistant, 'terminee', { message: 'x'.repeat(300) })));
});

test('refusé : modifier sans changer l\'état (message seul)', async () => {
  const d = await semee();
  await ko(modifier(U.assistant, chemin(d), { message: 'note', majLe: Date.now(), majPar: U.assistant }));
});

// ---------------------------------------------------------------------------
// Suppression et lecture
// ---------------------------------------------------------------------------
test('suppression : refusée à tous (admin compris), quel que soit l\'état', async () => {
  const d = await semee();
  for (const uid of [U.admin, U.douaa, U.assistant, 'anonyme', U.sansProfil]) await ko(supprimer(uid, chemin(d)));
  await ok(modifier(U.assistant, chemin(d), avance(U.assistant, 'terminee')));
  for (const uid of [U.admin, U.assistant]) await ko(supprimer(uid, chemin(d)));
});

test('lecture : get et list pour équipe, admin et assistant actifs ; refusés à anonyme, sans profil, désactivés', async () => {
  const d = await semee();
  for (const uid of [U.douaa, U.ryma, U.admin, U.assistant]) {
    await ok(lire(uid, chemin(d)));
    await ok((async () => getDocs(query(collection(await db(uid), 'demandesActualisation'), where('statut', '==', 'en_attente'))))());
  }
  for (const uid of ['anonyme', U.sansProfil, U.inactif, U.adminInactif, U.assistantInactif]) {
    await ko(lire(uid, chemin(d)));
    await ko((async () => getDocs(query(collection(await db(uid), 'demandesActualisation'), where('statut', '==', 'en_attente'))))());
  }
});

test('la demande ne touche jamais la projection tracking : aucune écriture trackingPublic par l\'assistant', async () => {
  const d = await semee();
  await ok(modifier(U.assistant, chemin(d), avance(U.assistant, 'terminee')));
  await ko(creer(U.assistant, 'trackingPublic/AAAAAAAAAAAAAAAAAAAAAA', { v: 1, actif: false, client: '', sponsors: [], autres: 0, publieLe: NOW }));
  await ko(creer(U.assistant, `trackingLiens/${cliId}`, { code: 'AAAAAAAAAAAAAAAAAAAAAA', actif: true }));
});
