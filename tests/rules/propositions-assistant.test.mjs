// Lot 24 (D27) — saisie par le compte « assistant » en CRÉATION SEULE, « à valider » par l'admin.
// propositionsAssistant (création assistant en lot avec audit + compteur, plafond 200, anti-doublon par id, payload exact),
// décision admin (valider : vraie écriture au même id exigée ; refuser : motif, vraie écriture absente ; état figé),
// auditAssistant (création seule, admin seul lit), compteursAssistant, paieAssistant (projection admin, lue par
// l'assistant), congés (lecture assistant, aucune écriture), révocation (assistant désactivé : plus aucun droit).
import { test } from 'node:test';
import { writeBatch, serverTimestamp } from 'firebase/firestore';
import {
  env, U, AVANT_VERROU, ok, ko, seed, creer, modifier, lire, supprimer, db, getDocs, collection, query, where, nid, doc, setDoc, lireSansRegles,
} from './helpers.mjs';
import * as F from './fabriques.mjs';

await env();

const P = {
  frais: { date: '2026-12-20', categorie: 'transport', libelle: 'Taxi', caisse: 'liquide', montantDzd: 800, montantUsdCents: 0, note: '' },
  encaissement: { clientId: 'cli_1', clientNom: 'Boutique Nour', date: '2026-12-20', caisse: 'baridimob', montantDzd: 15000, montantUsdCents: 0, note: '' },
  sponsor: { clientId: null, clientNom: 'Boutique Nour', offreId: null, libelle: 'Pack 7 jours', plateforme: 'meta', prixDzd: 30000,
    budgetUsdCents: 10000, dureeJours: 7, executePar: 'douaa', note: '' },
  paie: { employeId: 'douaa', periode: '2026-12', categorie: 'salaire', date: '2026-12-20', caisse: 'liquide', montantDzd: 40000, montantUsdCents: 0, note: '' },
  achat_usd: { date: '2026-12-20', usdCents: 196998, dzd: 500000, plateforme: 'binance', reference: 'histo-2026-06', note: '' },
};
const CIBLE = { frais: 'depenses', paie: 'depenses', encaissement: 'encaissements', sponsor: 'operations', achat_usd: 'achatsUsd' };
const CPT = 'compteursAssistant/propositions';
const nCompteur = async () => (await lireSansRegles(CPT))?.n ?? 0;
const poserCompteur = (n) => seed(CPT, { n, dernier: 'pa_init' });
const cle = (p = 'k') => nid(p).replace(/[^A-Za-z0-9_-]/g, '_');

/** Lot de l'assistant : proposition + audit + compteur (chaque morceau peut être faussé pour tester un refus). */
async function proposer(uid, type, { k = cle(), payload = P[type], motif = '', over = {}, audit = {}, compteur = {}, sansAudit = false, sansCompteur = false } = {}) {
  const d = await db(uid);
  const id = `pa_${k}`;
  const b = writeBatch(d);
  b.set(doc(d, 'propositionsAssistant', id), {
    type, cle: k, payload, motif, source: 'assistant', statut: 'a_valider', createdBy: uid, creeLe: serverTimestamp(), ...over });
  if (!sansAudit) {
    b.set(doc(d, 'auditAssistant', `${id}_creation`), {
      action: 'creation', propositionId: id, type, par: uid, le: serverTimestamp(), refId: null, motif: null, ...audit });
  }
  if (!sansCompteur) b.set(doc(d, CPT), { n: (await nCompteur()) + 1, dernier: id, ...compteur });
  await b.commit();
  return id;
}
/** Proposition en attente posée sans règles (pour tester la décision de l'admin). */
async function semerProp(type, k = cle()) {
  const id = `pa_${k}`;
  await seed(`propositionsAssistant/${id}`, { type, cle: k, payload: P[type], motif: '', source: 'assistant', statut: 'a_valider',
    createdBy: U.assistant, creeLe: new Date() });
  return id;
}
async function decider(uid, id, type, { valider = true, motif = 'Doublon', over = {}, audit = {}, sansAudit = false } = {}) {
  const d = await db(uid);
  const b = writeBatch(d);
  const patch = valider
    ? { statut: 'validee', refId: id, refCollection: CIBLE[type], valideePar: uid, valideeLe: serverTimestamp(), ...over }
    : { statut: 'refusee', motifRefus: motif, refuseePar: uid, refuseeLe: serverTimestamp(), ...over };
  b.update(doc(d, 'propositionsAssistant', id), patch);
  if (!sansAudit) {
    const action = valider ? 'validation' : 'refus';
    b.set(doc(d, 'auditAssistant', `${id}_${action}`), {
      action, propositionId: id, type, par: uid, le: serverTimestamp(), refId: valider ? id : null, motif: valider ? null : motif, ...audit });
  }
  await b.commit();
}
const semerCible = (type, id) => seed(`${CIBLE[type]}/${id}`, type === 'encaissement' ? F.encaissement(U.admin)
  : type === 'sponsor' ? F.operation(U.admin) : type === 'achat_usd' ? F.achatUsd(U.admin) : F.depense(U.admin));

// ---------------------------------------------------------------------------
// Création par l'assistant
// ---------------------------------------------------------------------------
test('assistant : crée une proposition de chaque type (lot : proposition + audit + compteur +1), horodatage serveur', async () => {
  await poserCompteur(0);
  for (const type of Object.keys(P)) {
    const avant = await nCompteur();
    const id = await ok(proposer(U.assistant, type));
    void id;
    if ((await nCompteur()) !== avant + 1) throw new Error('compteur non incrémenté');
  }
});

test('assistant : rien ne compte dans l\'argent — aucune dépense, aucun encaissement, aucune opération créés', async () => {
  const k = cle('argent');
  await poserCompteur(0);
  await ok(proposer(U.assistant, 'frais', { k }));
  for (const col of ['depenses', 'encaissements', 'operations']) {
    if (await lireSansRegles(`${col}/pa_${k}`)) throw new Error(`écriture d'argent inattendue dans ${col}`);
  }
});

test('anti-doublon : rejouer la même clé est refusé (aucune modification par l\'assistant)', async () => {
  await poserCompteur(0);
  const k = cle('dbl');
  await ok(proposer(U.assistant, 'frais', { k }));
  await ko(proposer(U.assistant, 'frais', { k }));
  await ko(proposer(U.assistant, 'frais', { k, payload: { ...P.frais, montantDzd: 900 } }));
});

test('refusé : sans entrée d\'audit, sans compteur, compteur +2, compteur pointant une autre proposition', async () => {
  await poserCompteur(3);
  await ko(proposer(U.assistant, 'frais', { sansAudit: true }));
  await ko(proposer(U.assistant, 'frais', { sansCompteur: true }));
  await ko(proposer(U.assistant, 'frais', { compteur: { n: 5 } }));
  await ko(proposer(U.assistant, 'frais', { compteur: { dernier: 'pa_autre' } }));
  await ko(proposer(U.assistant, 'frais', { audit: { action: 'validation' } }));
  await ko(proposer(U.assistant, 'frais', { audit: { refId: 'pa_x' } }));
  await ko(proposer(U.assistant, 'frais', { audit: { par: U.admin } }));
  await ko(proposer(U.assistant, 'frais', { audit: { type: 'paie' } }));
});

test('plafond : 200 propositions en attente au plus', async () => {
  await poserCompteur(200);
  await ko(proposer(U.assistant, 'frais'));
  await poserCompteur(199);
  await ok(proposer(U.assistant, 'frais'));
  await ko(proposer(U.assistant, 'frais'));
});

test('refusé : payload hors contrat (champ inconnu, montants non entiers ou hors bornes, listes fermées)', async () => {
  await poserCompteur(0);
  const mauvais = [
    ['frais', { ...P.frais, solde: 1 }],
    ['frais', { ...P.frais, montantDzd: 800.5 }],
    ['frais', { ...P.frais, montantDzd: 0 }],
    ['frais', { ...P.frais, montantDzd: 100000001 }],
    ['frais', { ...P.frais, montantDzd: '800' }],
    ['frais', { ...P.frais, caisse: 'usdt', montantUsdCents: 0 }],
    ['frais', { ...P.frais, montantUsdCents: 10 }],
    ['frais', { ...P.frais, categorie: 'salaire' }],
    ['frais', { ...P.frais, libelle: '' }],
    ['frais', { ...P.frais, note: 'x'.repeat(301) }],
    ['encaissement', { ...P.encaissement, clientId: 'a/b' }],
    ['encaissement', { ...P.encaissement, date: '20/12/2026' }],
    ['sponsor', { ...P.sponsor, executePar: 'inconnu' }],
    ['sponsor', { ...P.sponsor, dureeJours: 0 }],
    ['sponsor', { ...P.sponsor, budgetUsdCents: -1 }],
    ['paie', { ...P.paie, categorie: 'avance_salaire' }],
    ['paie', { ...P.paie, periode: '2026-12-01' }],
    ['vente', P.frais],
    // Lot 35 : achat_usd — payload exact, entiers bornés, taux implicite 100..1000, plateforme et référence
    ['achat_usd', { ...P.achat_usd, taux: 253.81 }],
    ['achat_usd', { ...P.achat_usd, montantDzd: 500000 }],
    ['achat_usd', { ...P.achat_usd, usdCents: 0 }],
    ['achat_usd', { ...P.achat_usd, usdCents: 1970.5 }],
    ['achat_usd', { ...P.achat_usd, usdCents: 100000001 }],
    ['achat_usd', { ...P.achat_usd, usdCents: '196998' }],
    ['achat_usd', { ...P.achat_usd, dzd: 0 }],
    ['achat_usd', { ...P.achat_usd, dzd: -500000 }],
    ['achat_usd', { ...P.achat_usd, dzd: 500000.5 }],
    ['achat_usd', { ...P.achat_usd, dzd: 100000001 }],
    ['achat_usd', { ...P.achat_usd, usdCents: 100000, dzd: 99999 }],        // taux < 100
    ['achat_usd', { ...P.achat_usd, usdCents: 100000, dzd: 1000001 }],      // taux > 1000
    ['achat_usd', { ...P.achat_usd, plateforme: 'kraken' }],
    ['achat_usd', { ...P.achat_usd, reference: '' }],
    ['achat_usd', { ...P.achat_usd, reference: 'a b' }],
    ['achat_usd', { ...P.achat_usd, reference: 'x'.repeat(61) }],
    ['achat_usd', { ...P.achat_usd, reference: 12345 }],
    ['achat_usd', { ...P.achat_usd, date: '20/12/2026' }],
    ['achat_usd', { ...P.achat_usd, note: 'x'.repeat(301) }],
    ['achat_usd', P.frais],
  ];
  for (const [type, payload] of mauvais) await ko(proposer(U.assistant, type, { payload }));
  // payload valide d'un autre type
  await ko(proposer(U.assistant, 'paie', { payload: P.frais }));
});

test('revue lot 24 : deux propositions dans UN lot, clé mal formée, écriture d\'argent glissée dans le lot, compteur sur une proposition existante', async () => {
  await poserCompteur(0);
  const d = await db(U.assistant);
  const prop = (k) => ({ type: 'frais', cle: k, payload: P.frais, motif: '', source: 'assistant', statut: 'a_valider', createdBy: U.assistant, creeLe: serverTimestamp() });
  const audit = (id) => ({ action: 'creation', propositionId: id, type: 'frais', par: U.assistant, le: serverTimestamp(), refId: null, motif: null });
  // 1) contourner le plafond : 2 propositions + compteur +1 (ou +2) dans le même commit
  for (const n of [1, 2]) {
    const b = writeBatch(d);
    const [a1, a2] = [cle('lot1'), cle('lot2')];
    b.set(doc(d, 'propositionsAssistant', `pa_${a1}`), prop(a1));
    b.set(doc(d, 'auditAssistant', `pa_${a1}_creation`), audit(`pa_${a1}`));
    b.set(doc(d, 'propositionsAssistant', `pa_${a2}`), prop(a2));
    b.set(doc(d, 'auditAssistant', `pa_${a2}_creation`), audit(`pa_${a2}`));
    b.set(doc(d, CPT), { n, dernier: `pa_${a2}` });
    await ko(b.commit());
  }
  // 2) clés mal formées (point, espace, vide, 101 caractères) ; 100 caractères acceptés
  for (const k of ['a.b', 'a b', '', 'x'.repeat(101), 'é']) await ko(proposer(U.assistant, 'frais', { k }));
  await ok(proposer(U.assistant, 'frais', { k: 'y'.repeat(100) }));
  // 3) une vraie écriture d'argent glissée dans le même lot : tout le lot est refusé
  const k = cle('glisse');
  const b = writeBatch(d);
  b.set(doc(d, 'propositionsAssistant', `pa_${k}`), prop(k));
  b.set(doc(d, 'auditAssistant', `pa_${k}_creation`), audit(`pa_${k}`));
  b.set(doc(d, CPT), { n: (await nCompteur()) + 1, dernier: `pa_${k}` });
  b.set(doc(d, 'depenses', `pa_${k}`), F.depense(U.assistant));
  await ko(b.commit());
  if (await lireSansRegles(`propositionsAssistant/pa_${k}`)) throw new Error('lot partiellement appliqué');
  // 4) compteur +1 pointant une proposition DÉJÀ existante (sans nouvelle proposition) : refusé
  const existante = await semerProp('frais');
  await ko(creer(U.assistant, CPT, { n: (await nCompteur()) + 1, dernier: existante }));
  // 5) caisse usdt valide acceptée ; centimes négatifs refusés
  await ok(proposer(U.assistant, 'frais', { payload: { ...P.frais, caisse: 'usdt', montantUsdCents: 1500 } }));
  await ko(proposer(U.assistant, 'frais', { payload: { ...P.frais, caisse: 'usdt', montantUsdCents: -1 } }));
});

test('refusé : statut, source, auteur, horodatage, id ou motif hors contrat', async () => {
  await poserCompteur(0);
  await ko(proposer(U.assistant, 'frais', { over: { statut: 'validee' } }));
  await ko(proposer(U.assistant, 'frais', { over: { source: 'equipe' } }));
  await ko(proposer(U.assistant, 'frais', { over: { createdBy: U.admin } }));
  await ko(proposer(U.assistant, 'frais', { over: { creeLe: Date.now() } }));
  await ko(proposer(U.assistant, 'frais', { over: { cle: 'autre' } }));
  await ko(proposer(U.assistant, 'frais', { motif: 'x'.repeat(301) }));
  await ko(proposer(U.assistant, 'frais', { over: { refId: 'x' } }));
});

test('refusé : seul le rôle assistant actif propose (équipe, admin, désactivé, anonyme, sans profil)', async () => {
  await poserCompteur(0);
  for (const uid of [U.douaa, U.admin, U.assistantInactif, U.sansProfil, U.inactif, U.adminInactif]) {
    await ko(proposer(uid, 'frais'));
  }
  await ko(proposer('anonyme', 'frais'));
});

test('assistant : LIT une proposition existante, un id libre et la liste (lot 29, D31) ; ne modifie ni ne supprime jamais', async () => {
  const id = await semerProp('frais');
  await ok(lire(U.assistant, `propositionsAssistant/${id}`));
  await ok(lire(U.assistant, `propositionsAssistant/pa_${cle('libre')}`));
  await ko(modifier(U.assistant, `propositionsAssistant/${id}`, { motif: 'changé' }));
  await ko(supprimer(U.assistant, `propositionsAssistant/${id}`));
  await ok(getDocs(collection(await db(U.assistant), 'propositionsAssistant')));
  await ok(getDocs(query(collection(await db(U.assistant), 'propositionsAssistant'), where('statut', '==', 'a_valider'))));
});

test('compteur : l\'assistant le lit, ne le recule ni ne le fixe seul, ne le supprime pas ; l\'admin le recale ; l\'équipe rien', async () => {
  await poserCompteur(10);
  await ok(lire(U.assistant, CPT));
  await ko(creer(U.assistant, CPT, { n: 0, dernier: 'pa_x' }));
  await ko(creer(U.assistant, CPT, { n: 11, dernier: 'pa_inexistante' }));
  await ko(supprimer(U.assistant, CPT));
  await ok(creer(U.admin, CPT, { n: 4, dernier: 'pa_x' }));
  await ko(creer(U.admin, CPT, { n: -1, dernier: 'pa_x' }));
  await ko(creer(U.admin, CPT, { n: 1, dernier: 'pa_x', autre: 1 }));
  await ko(supprimer(U.admin, CPT));
  await ko(lire(U.douaa, CPT));
  await ko(creer(U.douaa, CPT, { n: 0, dernier: 'pa_x' }));
  await ko(getDocs(collection(await db(U.admin), 'compteursAssistant')));
  await ko(creer(U.admin, 'compteursAssistant/autre', { n: 0, dernier: 'pa_x' }));
});

// ---------------------------------------------------------------------------
// Décision de l'admin
// ---------------------------------------------------------------------------
test('admin : valide seulement si la vraie écriture existe au MÊME id (trace refId, validéPar, date serveur) + audit', async () => {
  for (const type of Object.keys(P)) {
    const id = await semerProp(type);
    await ko(decider(U.admin, id, type));                       // vraie écriture absente
    await semerCible(type, id);
    await ko(decider(U.admin, id, type, { sansAudit: true }));  // audit obligatoire
    await ko(decider(U.admin, id, type, { over: { refCollection: 'ventes' } }));
    await ko(decider(U.admin, id, type, { over: { refId: 'dep_autre' } }));
    await ko(decider(U.admin, id, type, { over: { valideePar: U.douaa } }));
    await ko(decider(U.admin, id, type, { over: { valideeLe: Date.now() } }));
    await ko(decider(U.admin, id, type, { over: { payload: { ...P[type], note: 'retouché' } } }));
    await ok(decider(U.admin, id, type));
  }
});

test('admin : refuse avec motif obligatoire, seulement si aucune vraie écriture n\'existe ; audit avec le même motif', async () => {
  const id = await semerProp('encaissement');
  await ko(decider(U.admin, id, 'encaissement', { valider: false, motif: '' }));
  await ko(decider(U.admin, id, 'encaissement', { valider: false, audit: { motif: 'Autre motif' } }));
  await ko(decider(U.admin, id, 'encaissement', { valider: false, sansAudit: true }));
  await ok(decider(U.admin, id, 'encaissement', { valider: false }));
  const id2 = await semerProp('frais');
  await semerCible('frais', id2);
  await ko(decider(U.admin, id2, 'frais', { valider: false }));
});

test('état final figé : ni re-validation, ni refus après validation, ni retour en attente ; personne ne supprime', async () => {
  const id = await semerProp('frais');
  await semerCible('frais', id);
  await ok(decider(U.admin, id, 'frais'));
  await ko(decider(U.admin, id, 'frais'));
  await ko(modifier(U.admin, `propositionsAssistant/${id}`, { statut: 'a_valider' }));
  await ko(supprimer(U.admin, `propositionsAssistant/${id}`));
  const id2 = await semerProp('paie');
  await ok(decider(U.admin, id2, 'paie', { valider: false }));
  await ko(modifier(U.admin, `propositionsAssistant/${id2}`, { motifRefus: 'autre' }));
  await semerCible('paie', id2);
  await ko(decider(U.admin, id2, 'paie'));
  await ko(supprimer(U.admin, `propositionsAssistant/${id2}`));
});

test('équipe : ne lit, ne requête, ne décide, ne supprime aucune proposition ; ne lit pas l\'audit', async () => {
  const id = await semerProp('frais');
  await semerCible('frais', id);
  await ko(lire(U.douaa, `propositionsAssistant/${id}`));
  await ko(getDocs(collection(await db(U.douaa), 'propositionsAssistant')));
  await ko(decider(U.douaa, id, 'frais'));
  await ko(decider(U.douaa, id, 'frais', { valider: false }));
  await ko(supprimer(U.douaa, `propositionsAssistant/${id}`));
  await ko(getDocs(collection(await db(U.douaa), 'auditAssistant')));
  await ok(getDocs(collection(await db(U.admin), 'propositionsAssistant')));
  await ok(getDocs(query(collection(await db(U.admin), 'propositionsAssistant'), where('statut', '==', 'a_valider'))));
});

// ---------------------------------------------------------------------------
// Journal d'audit
// ---------------------------------------------------------------------------
test('audit : admin et assistant (lot 29) lisent, l\'équipe non ; personne ne modifie ni ne supprime ; jamais d\'entrée isolée ou incohérente', async () => {
  await poserCompteur(0);
  const id = await proposer(U.assistant, 'frais');
  const chemin = `auditAssistant/${id}_creation`;
  await ok(lire(U.admin, chemin));
  await ok(getDocs(collection(await db(U.admin), 'auditAssistant')));
  await ok(lire(U.assistant, chemin));
  await ko(lire(U.douaa, chemin));
  await ok(getDocs(collection(await db(U.assistant), 'auditAssistant')));
  await ko(getDocs(collection(await db(U.douaa), 'auditAssistant')));
  await ko(modifier(U.admin, chemin, { motif: 'x' }));
  await ko(supprimer(U.admin, chemin));
  await ko(supprimer(U.assistant, chemin));
  // entrée isolée (sans changement de la proposition) : refusée pour tous
  const id2 = await semerProp('frais');
  const entree = (uid, action) => ({ action, propositionId: id2, type: 'frais', par: uid, le: serverTimestamp(),
    refId: action === 'validation' ? id2 : null, motif: action === 'refus' ? 'x' : null });
  await ko(setDoc(doc(await db(U.assistant), 'auditAssistant', `${id2}_creation`), entree(U.assistant, 'creation')));
  await ko(setDoc(doc(await db(U.admin), 'auditAssistant', `${id2}_validation`), entree(U.admin, 'validation')));
  await ko(setDoc(doc(await db(U.admin), 'auditAssistant', `${id2}_refus`), entree(U.admin, 'refus')));
  await ko(setDoc(doc(await db(U.douaa), 'auditAssistant', `${id2}_refus`), entree(U.douaa, 'refus')));
});

// ---------------------------------------------------------------------------
// Projection paie / congés
// ---------------------------------------------------------------------------
const proj = (uid, id = 'douaa', over = {}) => ({ employeId: id, nom: 'Douaa', mois: '2026-12', netDzd: 52000, payeDzd: 20000, resteDzd: 32000,
  droitConges: 30, congesPris: 4, soldeConges: 26, publieLe: serverTimestamp(), publiePar: uid, ...over });

test('paieAssistant : l\'admin publie (champs exacts, horodatage serveur), l\'assistant lit, l\'équipe n\'a aucun accès', async () => {
  const id = nid('emp');
  await ok(creer(U.admin, `paieAssistant/${id}`, proj(U.admin, id)));
  await ok(creer(U.admin, `paieAssistant/${id}`, proj(U.admin, id, { resteDzd: -500 })));
  await ok(lire(U.assistant, `paieAssistant/${id}`));
  await ok(getDocs(collection(await db(U.assistant), 'paieAssistant')));
  await ko(lire(U.douaa, `paieAssistant/${id}`));
  await ko(getDocs(collection(await db(U.douaa), 'paieAssistant')));
  await ko(creer(U.douaa, `paieAssistant/${id}`, proj(U.douaa, id)));
  await ko(creer(U.assistant, `paieAssistant/${id}`, proj(U.assistant, id)));
  await ko(supprimer(U.assistant, `paieAssistant/${id}`));
  await ko(supprimer(U.douaa, `paieAssistant/${id}`));
  await ok(supprimer(U.admin, `paieAssistant/${id}`));
});

test('paieAssistant refusé : salaire de base / prime en plus, id différent, auteur autre, horodatage client, nombres non entiers', async () => {
  const id = nid('emp');
  await ko(creer(U.admin, `paieAssistant/${id}`, proj(U.admin, id, { baseDzd: 45000 })));
  await ko(creer(U.admin, `paieAssistant/${id}`, proj(U.admin, id, { primeDzd: 7000 })));
  await ko(creer(U.admin, `paieAssistant/${id}`, proj(U.admin, 'autre')));
  await ko(creer(U.admin, `paieAssistant/${id}`, proj(U.admin, id, { publiePar: U.douaa })));
  await ko(creer(U.admin, `paieAssistant/${id}`, proj(U.admin, id, { publieLe: Date.now() })));
  await ko(creer(U.admin, `paieAssistant/${id}`, proj(U.admin, id, { netDzd: 1.5 })));
  await ko(creer(U.admin, `paieAssistant/${id}`, proj(U.admin, id, { nom: '' })));
});

test('paie et RH : l\'assistant les LIT (lot 29, D31) mais n\'y écrit jamais ; l\'équipe n\'y a toujours aucun accès', async () => {
  await seed('dossiersRh/douaa', { poste: 'x', droitAnnuel: 30 });
  await seed('contratsPaie/douaa', F.contratPaie(U.admin));
  for (const chemin of ['dossiersRh/douaa', 'contratsPaie/douaa', 'paieMois/2026-12', 'avancesSalaire/x', 'evaluationsPrimes/2026-12']) {
    await seed(chemin, { a: 1 });
    await ok(lire(U.assistant, chemin));
    await ko(lire(U.douaa, chemin));
    await ko(creer(U.assistant, `${chemin}x`, { a: 2 }));
    await ko(modifier(U.assistant, chemin, { a: 3 }));
    await ko(supprimer(U.assistant, chemin));
  }
  for (const col of ['dossiersRh', 'contratsPaie', 'paieMois', 'depenses', 'encaissements', 'clients']) {
    await ok(getDocs(collection(await db(U.assistant), col)));
  }
  for (const col of ['dossiersRh', 'contratsPaie', 'paieMois']) await ko(getDocs(collection(await db(U.douaa), col)));
});

const conge = (uid) => ({ employeId: 'douaa', type: 'annuel', du: '2026-03-01', au: '2026-03-05', jours: 5, note: '', source: 'app',
  createdAt: Date.now(), createdBy: uid, updatedAt: Date.now(), updatedBy: uid });

test('congés : l\'assistant lit (get, requête) mais n\'écrit jamais ; il crée un rappel dans les alertes', async () => {
  const id = nid('cge');
  await seed(`conges/${id}`, conge(U.admin));
  await ok(lire(U.assistant, `conges/${id}`));
  await ok(getDocs(collection(await db(U.assistant), 'conges')));
  await ok(getDocs(query(collection(await db(U.assistant), 'conges'), where('employeId', '==', 'douaa'))));
  await ko(creer(U.assistant, `conges/${nid('cge')}`, conge(U.assistant)));
  await ko(modifier(U.assistant, `conges/${id}`, { note: 'x', updatedAt: Date.now(), updatedBy: U.assistant }));
  await ko(supprimer(U.assistant, `conges/${id}`));
  await ko(getDocs(collection(await db(U.douaa), 'conges')));
  const rappel = F.alerteAssistant(U.assistant, { categorie: 'rappel', titre: 'Congé de Douaa demain', texte: 'Du 01/03 au 05/03', lien: { type: 'employe', id: 'douaa', nom: 'Douaa' } });
  await ok(creer(U.assistant, `alertes/cle_${rappel.cle}`, rappel));
});

// ---------------------------------------------------------------------------
// Révocation
// ---------------------------------------------------------------------------
test('révocation : un compte assistant DÉSACTIVÉ (Réglages › Utilisateurs › Actif : non) n\'a plus aucun droit', async () => {
  await poserCompteur(0);
  const pid = await semerProp('frais');
  const cid = nid('cge');
  await seed(`conges/${cid}`, conge(U.admin));
  const eid = nid('emp');
  await seed(`paieAssistant/${eid}`, { employeId: eid, nom: 'X' });
  const u = U.assistantInactif;
  await ko(proposer(u, 'frais'));
  await ko(lire(u, `propositionsAssistant/pa_${cle('libre')}`));
  await ko(lire(u, `propositionsAssistant/${pid}`));
  await ko(lire(u, CPT));
  await ko(lire(u, `conges/${cid}`));
  await ko(getDocs(collection(await db(u), 'conges')));
  await ko(lire(u, `paieAssistant/${eid}`));
  await ko(getDocs(collection(await db(u), 'paieAssistant')));
  const a = F.alerteAssistant(u);
  await ko(creer(u, `alertes/cle_${a.cle}`, a));
  await ko(lire(u, 'campagnesPub/meta_act_1'));
  await ko(getDocs(collection(await db(u), 'demandesActualisation')));
  // même compte réactivé : les droits reviennent (le mécanisme est bien le champ `actif`)
  await seed(`users/${u}`, { nom: u, email: `${u}@test.local`, langue: 'fr', role: 'assistant', membre: null, actif: true,
    createdAt: Date.now(), createdBy: 'console', updatedAt: Date.now(), updatedBy: 'console' });
  try {
    await ok(lire(u, `conges/${cid}`));
  } finally {
    await seed(`users/${u}`, { nom: u, email: `${u}@test.local`, langue: 'fr', role: 'assistant', membre: null, actif: false,
      createdAt: Date.now(), createdBy: 'console', updatedAt: Date.now(), updatedBy: 'console' });
  }
  await ko(lire(u, `conges/${cid}`));
});

// ---------------------------------------------------------------------------
// Lot 35 (D35) — type `achat_usd` : l'assistante propose, l'admin valide vers achatsUsd (champs facultatifs plateforme, reference)
// ---------------------------------------------------------------------------
test('lot 35 : l\'assistante crée une proposition achat_usd (3 plateformes, référence 60 caractères, bornes de taux 100 et 1000) ; rien dans achatsUsd', async () => {
  await poserCompteur(0);
  const k = cle('achat');
  await ok(proposer(U.assistant, 'achat_usd', { k }));
  if (await lireSansRegles(`achatsUsd/pa_${k}`)) throw new Error('achat créé avant validation');
  for (const plateforme of ['bybit', 'autre']) await ok(proposer(U.assistant, 'achat_usd', { payload: { ...P.achat_usd, plateforme } }));
  await ok(proposer(U.assistant, 'achat_usd', { payload: { ...P.achat_usd, reference: 'A.b_c-9'.padEnd(60, 'x') } }));
  await ok(proposer(U.assistant, 'achat_usd', { payload: { ...P.achat_usd, usdCents: 100000, dzd: 100000 } }));     // taux 100
  await ok(proposer(U.assistant, 'achat_usd', { payload: { ...P.achat_usd, usdCents: 100000, dzd: 1000000 } }));    // taux 1000
  // maximum de champs et de longueur : budget d'expressions des règles (création = ~1000 expressions)
  await ok(proposer(U.assistant, 'achat_usd', { motif: 'm'.repeat(300),
    payload: { date: '2026-12-31', usdCents: 10000000, dzd: 100000000, plateforme: 'autre', reference: 'z'.repeat(60), note: 'n'.repeat(300) } }));
});

test('lot 35 : seule l\'assistante propose un achat_usd (admin, équipe, désactivé, anonyme refusés) ; elle n\'écrit jamais dans achatsUsd', async () => {
  await poserCompteur(0);
  for (const uid of [U.admin, U.douaa, U.assistantInactif, U.sansProfil]) await ko(proposer(uid, 'achat_usd'));
  await ko(creer(U.assistant, `achatsUsd/${nid('ach')}`, F.achatUsd(U.assistant)));
  await ko(creer(U.assistant, `achatsUsd/${nid('ach')}`, F.achatUsd(U.assistant, { plateforme: 'binance', reference: 'x1' })));
  await ok(lire(U.assistant, 'achatsUsd/inexistant'));       // lecture seule (lot 29)
});

test('lot 35 : validation admin d\'un achat_usd — la vraie écriture achatsUsd au MÊME id doit exister ; refus seulement si elle n\'existe pas', async () => {
  const id = await semerProp('achat_usd');
  await ko(decider(U.admin, id, 'achat_usd'));                                      // achat absent
  await ko(decider(U.admin, id, 'achat_usd', { over: { refCollection: 'depenses' } }));
  await seed(`achatsUsd/${id}`, F.achatUsd(U.admin, { plateforme: 'binance', reference: 'histo-2026-06' }));
  await ko(decider(U.admin, id, 'achat_usd', { valider: false }));                 // l'achat existe : pas de refus
  await ok(decider(U.admin, id, 'achat_usd'));
  const id2 = await semerProp('achat_usd');
  await ok(decider(U.admin, id2, 'achat_usd', { valider: false }));                // refus : aucun achat
  await ko(supprimer(U.admin, `propositionsAssistant/${id}`));                      // jamais de suppression
});

test('lot 35 : achatsUsd — plateforme et référence facultatives, mais contrôlées quand elles sont présentes', async () => {
  await ok(creer(U.admin, `achatsUsd/${nid('ach')}`, F.achatUsd(U.admin)));         // sans les champs : inchangé
  await ok(creer(U.admin, `achatsUsd/${nid('ach')}`, F.achatUsd(U.admin, { plateforme: 'bybit', reference: 'histo-2026-06' })));
  await ok(creer(U.admin, `achatsUsd/${nid('ach')}`, F.achatUsd(U.admin, { reference: 'x'.repeat(60) })));
  for (const over of [{ plateforme: 'kraken' }, { plateforme: 5 }, { reference: 'a b' }, { reference: 'x'.repeat(61) }, { reference: 123 }, { reference: 'é' }]) {
    await ko(creer(U.admin, `achatsUsd/${nid('ach')}`, F.achatUsd(U.admin, over)));
  }
  await ko(creer(U.douaa, `achatsUsd/${nid('ach')}`, F.achatUsd(U.douaa, { plateforme: 'binance', reference: 'x1' })));
  // le verrou de date reste imposé aux achats validés (aucun contournement par la proposition)
  await ko(creer(U.admin, `achatsUsd/${nid('ach')}`, F.achatUsd(U.admin, { date: AVANT_VERROU, plateforme: 'binance', reference: 'histo-2026-06' })));
  const p = `achatsUsd/${nid('ach')}`;
  await seed(p, F.achatUsd(U.admin, { plateforme: 'binance', reference: 'histo-2026-06' }));
  await ko(modifier(U.admin, p, { plateforme: 'kraken', updatedAt: Date.now(), updatedBy: U.admin }));
});
