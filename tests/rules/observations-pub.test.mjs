// Règles du bloc observationsPub (lot 18, mode observation) : création seule par l'assistant ou l'admin,
// id déterministe {sponsorId}_{AAAAMMJJHH}, champs stricts bornés, source forcée, jamais de modification ;
// lecture admin + équipe ; l'assistant ne lit qu'un id INEXISTANT (idempotence), jamais une observation existante.
import { test } from 'node:test';
import {
  env, U, ok, ko, seed, creer, modifier, lire, supprimer, sans, db, getDocs, collection, query, where,
  setDoc, doc,
} from './helpers.mjs';
import { observationPub, idObs, creneauAlger } from './fabriques.mjs';

await env();
const chemin = (d) => `observationsPub/${idObs(d)}`;
const H = 3_600_000;

// ---------------------------------------------------------------------------
// Création
// ---------------------------------------------------------------------------
test('assistant : crée une observation valide (source assistant, id déterministe)', async () => {
  const d = observationPub(U.assistant);
  await ok(creer(U.assistant, chemin(d), d));
});
test('admin : crée une observation (source admin)', async () => {
  const d = observationPub(U.admin);
  await ok(creer(U.admin, chemin(d), d));
});
test('assistant : facultatifs typeResultat et erreur acceptés ; qualité erreur sans chiffres', async () => {
  const d = observationPub(U.assistant, { typeResultat: 'messages', erreur: null });
  await ok(creer(U.assistant, chemin(d), d));
  const d2 = observationPub(U.assistant, { typeResultat: 'achats', erreur: null });
  await ok(creer(U.assistant, chemin(d2), d2));
  const e = observationPub(U.assistant, { qualite: 'erreur', budgetType: null, budgetCents: null, depenseCents: null, resultats: null, erreur: 'Délai dépassé' });
  await ok(creer(U.assistant, chemin(e), e));
});
test('assistant : sponsoring (operation), TikTok, budget total en EUR, ids externes nuls : accepté', async () => {
  const d = observationPub(U.assistant, { sponsorType: 'operation', plateforme: 'tiktok', budgetType: 'total', devise: 'EUR',
    comptePubId: null, compteExterne: null, campagneId: null, annonceId: 'ad:1.2-3', statutPlateforme: 'refuse' });
  await ok(creer(U.assistant, chemin(d), d));
});

test('refusé : équipe, anonyme, sans profil, comptes désactivés', async () => {
  for (const uid of [U.douaa, 'anonyme', U.sansProfil, U.inactif, U.adminInactif, U.assistantInactif]) {
    const d = observationPub(uid, { source: 'assistant' });
    await ko(creer(uid, chemin(d), d));
  }
});
test('refusé : source forcée (assistant ≠ admin, jamais equipe/autre)', async () => {
  const a = observationPub(U.assistant, { source: 'admin' });
  await ko(creer(U.assistant, chemin(a), a));
  const b = observationPub(U.admin, { source: 'assistant' });
  await ko(creer(U.admin, chemin(b), b));
  const c = observationPub(U.assistant, { source: 'equipe' });
  await ko(creer(U.assistant, chemin(c), c));
});
test('refusé : id non déterministe (autre créneau, autre sponsor, id libre)', async () => {
  const d = observationPub(U.assistant);
  await ko(creer(U.assistant, `observationsPub/${d.sponsorId}_2026010109`, d));
  await ko(creer(U.assistant, `observationsPub/autre_${d.creneau}`, d));
  await ko(creer(U.assistant, 'observationsPub/obs_libre', d));
});
test('refusé : createdBy d\'un autre, createdAt implausible', async () => {
  const d = observationPub(U.assistant, { createdBy: U.admin });
  await ko(creer(U.assistant, chemin(d), d));
  const e = observationPub(U.assistant, { createdAt: 100 });
  await ko(creer(U.assistant, chemin(e), e));
});
test('refusé : champ inconnu (aucun secret ni jeton stocké) ou champ obligatoire absent', async () => {
  const d = observationPub(U.assistant, { jeton: 'x' });
  await ko(creer(U.assistant, chemin(d), d));
  for (const champ of ['statutPlateforme', 'devise', 'qualite', 'budgetCents', 'periodeAu', 'collecteLe', 'comptePubId']) {
    const e = sans(observationPub(U.assistant), champ);
    await ko(creer(U.assistant, chemin(e), e));
  }
});
test('refusé : listes fermées et formats (plateforme, statut, type, devise, qualité, ids externes)', async () => {
  const cas = [
    { plateforme: 'snap' }, { statutPlateforme: 'supprime' }, { sponsorType: 'client' }, { budgetType: 'mensuel' },
    { devise: 'usd' }, { devise: 'USDT' }, { qualite: 'bonne' }, { campagneId: 'a b' }, { compteExterne: 'x'.repeat(65) },
    { comptePubId: 'a/b' }, { typeResultat: 'x'.repeat(41) }, { erreur: 'x'.repeat(301) },
    // typeResultat : liste fermée (il peut être publié chez le client) — jamais de texte libre, même court
    { typeResultat: 'Appelez le 0555 00 00 00' }, { typeResultat: 'Messages' }, { typeResultat: 42 },
  ];
  for (const over of cas) {
    const d = observationPub(U.assistant, over);
    await ko(creer(U.assistant, chemin(d), d));
  }
});
test('refusé : montants non entiers, négatifs, trop grands ; budget sans type', async () => {
  for (const over of [{ budgetCents: 10.5 }, { depenseCents: -1 }, { resultats: 1.2 }, { budgetCents: 100_000_000_001 },
    { budgetCents: '1000' }, { budgetType: null }, { budgetCents: null }]) {
    const d = observationPub(U.assistant, over);
    await ko(creer(U.assistant, chemin(d), d));
  }
});
test('refusé : qualité erreur avec des chiffres', async () => {
  const d = observationPub(U.assistant, { qualite: 'erreur' });
  await ko(creer(U.assistant, chemin(d), d));
});
test('refusé : période inversée ou après le jour du créneau', async () => {
  const d0 = observationPub(U.assistant);
  const d = observationPub(U.assistant, { periodeDu: d0.periodeAu, periodeAu: '2020-01-01' });
  await ko(creer(U.assistant, chemin(d), d));
  const e = observationPub(U.assistant, { periodeAu: '2099-01-01' });
  await ko(creer(U.assistant, chemin(e), e));
});
test('refusé : collecte hors de la fenêtre de 2 h du créneau, ou dans le futur', async () => {
  const now = Date.now();
  const ancien = creneauAlger(now - 3 * H);
  const j = `${ancien.slice(0, 4)}-${ancien.slice(4, 6)}-${ancien.slice(6, 8)}`;
  const d = observationPub(U.assistant, { creneau: ancien, periodeDu: j, periodeAu: j }); // collecte = maintenant, créneau il y a 3 h
  await ko(creer(U.assistant, chemin(d), d));
  const f = observationPub(U.assistant, { collecteLe: now + 30 * 60_000 });
  await ko(creer(U.assistant, chemin(f), f));
  const g = observationPub(U.assistant, { creneau: '2026023009' });
  await ko(creer(U.assistant, chemin(g), g));
});
test('assistant : la même observation renvoyée (même id) est refusée : jamais d\'écrasement', async () => {
  const d = observationPub(U.assistant);
  await ok(creer(U.assistant, chemin(d), d));
  await ko(creer(U.assistant, chemin(d), { ...d, budgetCents: 2000 }));
  await ko(setDoc(doc(await db(U.admin), chemin(d)), { ...d, source: 'admin', createdBy: U.admin, budgetCents: 2000 }));
});

// ---------------------------------------------------------------------------
// Modification, suppression
// ---------------------------------------------------------------------------
test('modification : refusée pour tous, admin compris (historique)', async () => {
  const d = observationPub(U.assistant);
  await seed(chemin(d), d);
  for (const uid of [U.assistant, U.admin, U.douaa]) await ko(modifier(uid, chemin(d), { statutPlateforme: 'en_pause' }));
});
test('suppression : admin seulement ; jamais l\'assistant ni l\'équipe', async () => {
  const d = observationPub(U.assistant);
  await seed(chemin(d), d);
  await ko(supprimer(U.assistant, chemin(d)));
  await ko(supprimer(U.douaa, chemin(d)));
  await ok(supprimer(U.admin, chemin(d)));
});

// ---------------------------------------------------------------------------
// Lecture
// ---------------------------------------------------------------------------
test('lecture : admin, équipe et assistant actif lisent (lot 29, D31) ; anonyme, sans profil et désactivés jamais', async () => {
  const d = observationPub(U.assistant);
  await seed(chemin(d), d);
  await ok(lire(U.admin, chemin(d)));
  await ok(lire(U.douaa, chemin(d)));
  await ok(lire(U.assistant, chemin(d)));
  for (const uid of ['anonyme', U.sansProfil, U.inactif, U.assistantInactif]) await ko(lire(uid, chemin(d)));
});
test('lecture : l\'assistant peut lire un id INEXISTANT (404 = créneau libre, idempotence)', async () => {
  const d = observationPub(U.assistant);
  await ok(lire(U.assistant, chemin(d)));
  await ko(lire(U.assistantInactif, chemin(d)));
  await ko(lire('anonyme', chemin(d)));
});
test('requêtes : équipe, admin et assistant (lot 29) autorisés ; anonyme et assistant désactivé refusés', async () => {
  const d = observationPub(U.assistant);
  await seed(chemin(d), d);
  const q = async (uid) => query(collection(await db(uid), 'observationsPub'), where('sponsorId', '==', d.sponsorId));
  await ok(getDocs(await q(U.douaa)));
  await ok(getDocs(await q(U.admin)));
  await ok(getDocs(await q(U.assistant)));
  await ko(getDocs(await q('anonyme')));
  await ko(getDocs(await q(U.assistantInactif)));
  await ok(getDocs(query(collection(await db(U.assistant), 'observationsPub'), where('source', '==', 'assistant'))));
});
