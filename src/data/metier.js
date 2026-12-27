// =============================================================================
// Écritures métier transactionnelles (ARCHITECTURE §8.5).
//
// Chaque fonction : (1) valide avec core/validation (ErreurMetier sinon),
// (2) écrit dans UNE transaction (runTransaction) ou un lot, (3) ajoute une ligne
// `journal` dans la même transaction, (4) renvoie l'id créé ou void.
// L'uid vient de session, l'heure de Date.now() : lus ICI seulement.
//
// Choix de conception :
//  - Les rôles ne sont PAS dupliqués en JS : c'est firestore.rules qui refuse
//    (permission-denied → ErreurMetier('refuse')). Exceptions, où les règles seules
//    laisseraient passer l'équipe : recalculerSoldesClients, modifierOperation.
//  - Idempotence : tout `enregistrer…`/`creer…` accepte `saisie.id` (id choisi par
//    l'appelant). Si le document existe déjà, la fonction renvoie l'id SANS rien
//    réappliquer (pas de double encaissement si on rejoue l'appel, même en parallèle :
//    la transaction est rejouée par Firestore et voit le document). Sans `id`, un id
//    aléatoire est tiré une fois AVANT la transaction (stable lors des rejeux internes).
//  - Cache de solde client : tout changement d'un terme de la formule §6.1 met à jour
//    clients/{id}.soldeDzd (+ detteDepuis) dans la même transaction, par variation
//    (delta) sur la valeur relue : les écritures concurrentes sur un client sont
//    sérialisées par Firestore.
//  - Verrou de date : `settings.caisses.depuis` est relu DANS la transaction, passé aux
//    validateurs de core (date_verrouillee) et, en dernier recours, appliqué par les règles.
//  - journaliser(tx, action, col, refId, details) : `tx` en 1er argument (transaction
//    ou lot), pour ne rien garder en état global.
// =============================================================================
import { peutProlonger, peutPauser, cumulProlongation, estProlongation, estEnPause, idProlongation, origineDe } from '../core/prolongation.js';
import { planArret, peutArreter } from '../core/arret-sponsor.js';
import { noterSaisie } from './activite.js';
import { db } from './firebase.js';
// >>> LOT 5 : journal des modifications
import { transactionSuivie, consignerEcritures } from './journal-modifs.js';
// <<< LOT 5
import * as S from './sdk.js';
import { sessionRequise } from './session.js';
import { repos } from './repo.js';
import { chargerLignesOuvertes } from './chargements.js';
import { lireReglages, noterEcritureReglages } from './reglages.js';
import { depuisFirestore, traduireErreur, versDoc, versFirestore } from './outils.js';
import { CATEGORIES_PAIE, fusionnerReglages } from '../core/constants.js';
import { tauxActuel } from '../core/usd-purchases.js';
import { ErreurMetier } from '../core/erreurs.js';
import { nouvelId, idSur } from '../core/ids.js';
import { jourDe, estJour, estMois, ajouterJours } from '../core/dates.js';
import { normaliser, telKey, instagramPropre } from '../core/text.js';
import {
  validerClient, validerOperation, validerEncaissement, validerVente, validerDepense, validerAchatUsd,
  validerMouvementCaisse, validerService, validerReclamation,
} from '../core/validation.js';
import { nouveauSolde, soldeClient, soldesClients, compteDansDette } from '../core/debts.js';
import {
  validerRemboursement, validerAnnulation, repartirAvance, documentRemboursement, documentAnnulation, idAnnulation, deltaSolde, rendusParCompte,
} from '../core/remboursements.js';
import { nouvelleOperation, transitionOperation, effetDette } from '../core/operations.js';
import { construireLien } from '../core/campagnes.js';
import { normaliserCiblage, validerCiblage } from '../core/ciblage.js';
import { verificationAutoOperation } from './verifications.js';
import { patchFusion, patchDefusion, validerFusion } from '../core/fusion-clients.js';
import { normaliserCampagne, validerCampagne } from '../core/campagne-nom.js';
import { champPageId, normaliserPageId, pageChoisissable, pageParDefaut, validerPageSponsor } from '../core/par-page.js';
import { appliquerPage, archiverPage, normaliserPages, normaliserVoulues } from '../core/client-pages.js';
import { totalDzdAchat } from '../core/usd-purchases.js';
import { depensesChargesFixes } from '../core/expenses.js';
import { apresPaiement } from '../core/ad-accounts.js';
import { erreursValidation, normaliserSaisies, validerSaisiesEvaluation } from '../core/evaluation-primes.js';
import { preparerRapport, idService } from '../core/services.js';

// ---------------------------------------------------------------------------
// Aides internes (exportées SANS changement de comportement pour data/sponsors-ouverts.js, D20)
// ---------------------------------------------------------------------------
const ref = (col, id) => S.doc(db, col, id);

export function contexte() {
  const s = sessionRequise();
  const now = Date.now();
  return { s, uid: s.uid, now, today: jourDe(now) };
}

export function exiger(res) {
  if (!res.ok) {
    const e = res.erreurs[0];
    throw new ErreurMetier(e.code, { champ: e.champ, erreurs: res.erreurs });
  }
}

export async function transaction(corps) {
  try {
    return await transactionSuivie(corps, { maxAttempts: 30 });   // LOT 5 : + journal des montants / statuts
  } catch (e) {
    throw traduireErreur(e);
  }
}

export function idChoisi(id, prefixe) {
  if (id === undefined || id === null) return nouvelId(prefixe);
  if (typeof id !== 'string' || !idSur(id)) throw new ErreurMetier('valeur_inconnue', { champ: 'id' });
  return id;
}

function exigerAdmin(s) {
  if (!s.estAdmin) throw new ErreurMetier('refuse', { raison: 'admin_requis' });
}

export const metaCreation = (uid, now) => ({
  source: 'app', createdAt: now, createdBy: uid, updatedAt: now, updatedBy: uid,
});
export const metaMaj = (uid, now) => ({ updatedAt: now, updatedBy: uid });

export async function lireDoc(tx, col, id, erreur) {
  const snap = await tx.get(ref(col, id));
  if (!snap.exists()) throw erreur ?? new ErreurMetier('inconnue', { col, id });
  return versDoc(snap);
}
export const lireClient = (tx, id) => lireDoc(tx, 'clients', id, new ErreurMetier('client_introuvable', { id }));
const lireOperation = (tx, id) => lireDoc(tx, 'operations', id, new ErreurMetier('operation_introuvable', { id }));

export async function lireReglagesTx(tx) {
  const snap = await tx.get(ref('settings', 'general'));
  return fusionnerReglages(snap.exists() ? depuisFirestore(snap.data()) : null);
}
const depuisDe = (reglages) => reglages?.caisses?.depuis ?? null;
// LOT4 — premier jour où l'on peut écrire : départ des caisses ou verrou de clôture (depuisDe reste pour les soldes).
import { depuisEcriture } from '../core/cloture-mois.js';
import { PREFIXE_ID as PREFIXE_SITE } from '../core/pont-site.js';

function resume(details) {
  const sortie = {};
  for (const [k, v] of Object.entries(details ?? {}).slice(0, 5)) {
    sortie[k] = (typeof v === 'number' || typeof v === 'boolean' || v === null) ? v : String(v).slice(0, 80);
  }
  return sortie;
}

/** Ajoute la ligne de journal à la transaction (ou au lot) `tx`. */
export function journaliser(tx, action, col, refId, details = {}) {
  const s = sessionRequise();
  noterSaisie(action);
  tx.set(ref('journal', nouvelId('jrn')), {
    ...versFirestore({ ts: Date.now(), uid: s.uid, action, col, refId, details: resume(details) }),
    recuLe: S.serverTimestamp(),
  });
}

/** Applique une variation de dette au client (cache de solde, §6.1). */
export function appliquerSolde(tx, client, deltaDzd, { uid, now, today }) {
  if (!deltaDzd) return;
  const n = nouveauSolde(client, deltaDzd, today);
  tx.update(ref('clients', client.id), {
    soldeDzd: n.soldeDzd, detteDepuis: n.detteDepuis, ...metaMaj(uid, now),
  });
}

/** §39 : identifiant de la commande du site liée à un encaissement ou une vente (absent si vide ; contrôlé par les règles). */
const champSiteOrderId = (v) => (typeof v === 'string' && /^[A-Za-z0-9_-]{1,90}$/.test(v) ? { siteOrderId: v } : {});

function documentEncaissement({ client, saisie, date, operationId, note, ctx, pageId = saisie?.pageId }) {
  return {
    clientId: client.id,
    clientNom: client.nom,
    date,
    caisse: saisie.caisse,
    montantDzd: saisie.montantDzd,
    montantUsdCents: saisie.caisse === 'usdt' ? saisie.montantUsdCents : 0,
    operationId: operationId ?? null,
    note: note ?? '',
    ...champPageId(pageId),            // D45 : affectation à une page du client, facultative (absente si vide)
    ...champSiteOrderId(saisie?.siteOrderId),   // §39 : commande du site de réservation (acompte, reste), facultatif
    ...metaCreation(ctx.uid, ctx.now),
  };
}

/**
 * D45 — contrôle APPLICATIF de la page d'un sponsor (les règles Firestore ne savent pas lire `client.pages`) : la page choisie
 * appartient à la fiche du client ; obligatoire dès 2 pages (sauf `facultatif` : proposition de l'assistante) ; posée
 * automatiquement s'il n'y en a qu'une. D47 : une page ARCHIVÉE ne peut pas être choisie. Renvoie la clé à écrire
 * « plateforme:pageId » ('' si aucune) ; un ancien pageId seul (non ambigu) est converti en clé composite.
 */
export function pageDuSponsor(client, pageId, { facultatif = false } = {}) {
  exiger(validerPageSponsor(client, pageId, { facultatif }));
  const choisie = pageChoisissable(client, pageId);
  return choisie ? choisie.ref : (pageParDefaut(client) || '');             // clé exacte de la fiche (casse comprise)
}

// ---------------------------------------------------------------------------
// Clients
// ---------------------------------------------------------------------------
export async function creerClient(saisie) {
  const ctx = contexte();
  const s = saisie ?? {};
  const champs = {
    nom: typeof s.nom === 'string' ? s.nom.trim() : s.nom,
    telephone: s.telephone ?? '',
    instagram: instagramPropre(s.instagram ?? ''),
    notes: s.notes ?? '',
    creditMaxDzd: s.creditMaxDzd ?? null,
  };
  exiger(validerClient(champs));
  const id = idChoisi(s.id, 'cli');
  return transaction(async (tx) => {
    if ((await tx.get(ref('clients', id))).exists()) return id;
    tx.set(ref('clients', id), versFirestore({
      nom: champs.nom,
      nomRecherche: normaliser(champs.nom),
      telephone: champs.telephone,
      telKey: telKey(champs.telephone),
      instagram: champs.instagram,
      notes: champs.notes,
      studio: s.studio === true,
      archive: false,
      soldeOuvertureDzd: 0,
      soldeDzd: 0,
      detteDepuis: null,
      creditMaxDzd: champs.creditMaxDzd,
      promesse: s.promesse ?? null,
      derniereRelance: null,
      ...metaCreation(ctx.uid, ctx.now),
    }));
    journaliser(tx, 'client.creer', 'clients', id, { nom: champs.nom });
    return id;
  });
}

const CHAMPS_CLIENT = ['nom', 'telephone', 'instagram', 'notes', 'studio', 'archive', 'creditMaxDzd', 'promesse', 'aliasCampagnes',
  'pages', 'pixel', 'siteWeb', 'plateformesVoulues', 'ciblageAttendu'];

export async function modifierClient(id, patch) {
  const { uid, now } = contexte();
  const propre = {};
  for (const k of CHAMPS_CLIENT) if (patch && k in patch) propre[k] = patch[k];
  if ('nom' in propre && typeof propre.nom === 'string') propre.nom = propre.nom.trim();
  if ('instagram' in propre) propre.instagram = instagramPropre(propre.instagram ?? '');
  // D38 : pages / pixel / site / plateformes (optionnels) — nettoyés avant validation
  if ('pages' in propre) propre.pages = normaliserPages(propre.pages);
  if ('pixel' in propre && typeof propre.pixel === 'string') propre.pixel = propre.pixel.trim();
  if ('siteWeb' in propre && typeof propre.siteWeb === 'string') propre.siteWeb = propre.siteWeb.trim();
  if ('plateformesVoulues' in propre && Array.isArray(propre.plateformesVoulues)) {
    const voulues = propre.plateformesVoulues;
    propre.plateformesVoulues = voulues.every((v) => typeof v === 'string') ? normaliserVoulues(voulues) : voulues;
  }
  if ('ciblageAttendu' in propre && propre.ciblageAttendu !== null) propre.ciblageAttendu = normaliserCiblage(propre.ciblageAttendu);
  return transaction(async (tx) => {
    const client = await lireClient(tx, id);
    exiger(validerClient({ ...client, ...propre }));
    const maj = { ...propre, ...metaMaj(uid, now) };
    if ('nom' in propre) maj.nomRecherche = normaliser(propre.nom);
    if ('telephone' in propre) maj.telKey = telKey(propre.telephone ?? '');
    if ('telephone' in propre && propre.telephone == null) maj.telephone = '';
    tx.update(ref('clients', id), versFirestore(maj));
    journaliser(tx, 'client.modifier', 'clients', id, { champs: Object.keys(propre).join(',') });
  });
}

// ---------------------------------------------------------------------------
// D59 — Fusion de doublons clients (ADMIN SEUL, non destructive) : A est archivé avec `fusionneDans: B` ; AUCUNE opération,
// aucun encaissement, aucune vente, aucune relance n'est réécrit, aucun solde stocké ne change. Réversible (défusionner).
// ---------------------------------------------------------------------------
export async function fusionnerClients(idA, idB) {
  const ctx = contexte();
  exigerAdmin(ctx.s);
  return transaction(async (tx) => {
    const a = await lireClient(tx, idA);
    const b = await lireClient(tx, idB);
    const v = validerFusion(a, b, [a, b]);
    if (!v.ok) throw new ErreurMetier('transition_interdite', { champ: 'clientId', raison: v.code });
    const patch = patchFusion(a, b, [a, b], { now: ctx.now });
    tx.update(ref('clients', idA), versFirestore({ ...patch, ...metaMaj(ctx.uid, ctx.now) }));
    journaliser(tx, 'client.fusionner', 'clients', idA, { dans: idB, nomA: a.nom, nomB: b.nom, soldeA: a.soldeDzd ?? 0, soldeB: b.soldeDzd ?? 0 });
  });
}

export async function defusionnerClient(idA) {
  const ctx = contexte();
  exigerAdmin(ctx.s);
  return transaction(async (tx) => {
    const a = await lireClient(tx, idA);
    let patch;
    try { patch = patchDefusion(a); } catch { throw new ErreurMetier('transition_interdite', { champ: 'clientId', raison: 'non_fusionne' }); }
    tx.update(ref('clients', idA), versFirestore({ ...patch, ...metaMaj(ctx.uid, ctx.now) }));
    journaliser(tx, 'client.defusionner', 'clients', idA, { ancienneCible: a.fusionneDans ?? null });
  });
}

// ---------------------------------------------------------------------------
// D38 — pages du client (Facebook / Instagram / TikTok) : ajout, mise à jour, retrait de la LIGNE (jamais du client).
// Appliqué sur le client LU dans la transaction (deux téléphones ne s'écrasent pas), liste validée avant l'écriture.
// ---------------------------------------------------------------------------
const CODES_PAGE = { deja_presente: 'page_deja_presente', introuvable: 'page_introuvable', trop_de_pages: 'trop_de_pages', page_invalide: 'page_invalide', action_inconnue: 'valeur_inconnue' };

/** Applique {action: 'ajouter'|'modifier', page} à `client.pages` (lecture + écriture dans `tx`). → 'ajoutee' | 'modifiee' */
export function appliquerPageSurClient(tx, client, { action, page }, { uid, now }) {
  const r = appliquerPage(client.pages, action, page);
  if (!r.ok) throw new ErreurMetier(CODES_PAGE[r.code] ?? 'valeur_inconnue', { champ: ['deja_presente', 'introuvable'].includes(r.code) ? 'pageId' : '_', raison: r.code });
  exiger(validerClient({ ...client, pages: r.pages }));
  tx.update(ref('clients', client.id), versFirestore({ pages: r.pages, ...metaMaj(uid, now) }));
  return r.resultat;
}

export async function appliquerPageClient({ clientId, action, page }) {
  const { uid, now } = contexte();
  return transaction(async (tx) => {
    const client = await lireClient(tx, clientId);
    const resultat = appliquerPageSurClient(tx, client, { action, page }, { uid, now });
    journaliser(tx, 'client.pages', 'clients', clientId, { action, plateforme: page?.plateforme, resultat });
    return resultat;
  });
}

/**
 * D47 — ARCHIVE (archiver = true) ou RÉACTIVE une page : la ligne n'est JAMAIS supprimée (ses sponsors et paiements gardent leur
 * nom). La page est désignée par plateforme + pageId. → 'archivee' | 'reactivee' | 'inchangee'
 */
export async function archiverPageClient(clientId, { plateforme, pageId }, archiver = true) {
  const { uid, now, today } = contexte();
  return transaction(async (tx) => {
    const client = await lireClient(tx, clientId);
    const r = archiverPage(client.pages, { plateforme, pageId }, archiver, today);
    if (!r.ok) throw new ErreurMetier(r.code === 'introuvable' ? 'page_introuvable' : 'date_invalide', { champ: 'page', raison: r.code });
    if (r.resultat === 'inchangee') return r.resultat;
    exiger(validerClient({ ...client, pages: r.pages }));
    tx.update(ref('clients', clientId), versFirestore({ pages: r.pages, ...metaMaj(uid, now) }));
    journaliser(tx, 'client.pages', 'clients', clientId, { action: archiver ? 'archiver' : 'reactiver', plateforme, resultat: r.resultat });
    return r.resultat;
  });
}

export async function noterRelance(clientId, jour) {
  const { uid, now } = contexte();
  if (!estJour(jour)) throw new ErreurMetier('date_invalide', { champ: 'jour' });
  return transaction(async (tx) => {
    await lireClient(tx, clientId);
    tx.update(ref('clients', clientId), { derniereRelance: jour, ...metaMaj(uid, now) });
    journaliser(tx, 'client.relance', 'clients', clientId, { jour });
  });
}

/** Admin. Le solde courant est ajusté de la variation du solde d'ouverture (cache exact). */
export async function corrigerSoldeOuverture(clientId, nouveauDzd) {
  const ctx = contexte();
  if (!Number.isSafeInteger(nouveauDzd)) throw new ErreurMetier('montant_invalide', { champ: 'soldeOuvertureDzd' });
  return transaction(async (tx) => {
    const client = await lireClient(tx, clientId);
    const delta = nouveauDzd - (client.soldeOuvertureDzd ?? 0);
    const n = nouveauSolde(client, delta, ctx.today);
    tx.update(ref('clients', clientId), {
      soldeOuvertureDzd: nouveauDzd, soldeDzd: n.soldeDzd, detteDepuis: n.detteDepuis, ...metaMaj(ctx.uid, ctx.now),
    });
    journaliser(tx, 'client.ouverture', 'clients', clientId, { ancien: client.soldeOuvertureDzd ?? 0, nouveau: nouveauDzd });
  });
}

// ---------------------------------------------------------------------------
// Sponsoring
// ---------------------------------------------------------------------------
export async function enregistrerOperation(saisie, { paiement = null } = {}) {
  const ctx = contexte();
  const prolonge = saisie?.prolongeDe ?? null;
  const base_ = idChoisi(saisie?.id, 'ope');
  const id = prolonge ? idProlongation(prolonge, base_.replace(/_/g, '-')) : base_;
  const idEnc = paiement ? nouvelId('enc') : null;
  const opId = await transaction(async (tx) => {
    const opRef = ref('operations', id);
    if ((await tx.get(opRef)).exists()) return id;
    const client = await lireClient(tx, saisie?.clientId ?? '__absent__');
    const reglages = await lireReglagesTx(tx);
    const depuis = depuisEcriture(reglages);

    const { id: _i, paiement: _p, pageFacultative, ...base } = saisie ?? {};
    const pageId = pageDuSponsor(client, base.pageId, { facultatif: pageFacultative === true });      // D45
    const entree = { ...base, pageId, clientNom: base.clientNom ?? client.nom, paiement: paiement ?? undefined };
    exiger(validerOperation(entree, { today: ctx.today, now: ctx.now, depuis }));
    const op = nouvelleOperation(entree, { uid: ctx.uid, now: ctx.now, today: ctx.today });
    // Lot 11 : prolongation = ligne liée + cumul sur le sponsoring d'origine (lu avant toute écriture).
    let origine = null;
    if (prolonge) {
      origine = await lireOperation(tx, prolonge);
      if (!peutProlonger(origine) || origine.clientId !== client.id) throw new ErreurMetier('transition_interdite', { champ: 'statut', statut: origine.statut });
    }

    let paye = 0;
    if (paiement) {
      const e = { clientId: client.id, date: paiement.date ?? ctx.today, ...paiement };
      exiger(validerEncaissement(e, { depuis, today: ctx.today }));
      paye = paiement.montantDzd;
      tx.set(ref('encaissements', idEnc), versFirestore(documentEncaissement({
        client, saisie: paiement, date: e.date, operationId: id, note: paiement.note ?? '', ctx, pageId,   // même page que le sponsor
      })));
    }
    tx.set(opRef, versFirestore(op));
    if (origine) {
      tx.update(ref('operations', prolonge), versFirestore({ suite: cumulProlongation(origine, { ...op, id }), ...metaMaj(ctx.uid, ctx.now) }));
      journaliser(tx, 'operation.prolonger', 'operations', prolonge, { client: client.id, jours: op.dureeJours, prix: op.prixDzd });
    }
    appliquerSolde(tx, client, op.prixDzd - paye, ctx);
    journaliser(tx, 'operation.creer', 'operations', id, {
      client: client.id, prix: op.prixDzd, statut: op.statut, paye,
    });
    return id;
  });
  // D58 : entrée de contrôle créée AUTOMATIQUEMENT si le sponsoring est lancé tout de suite (après coup, non bloquant : jamais d'exception).
  if (saisie?.lanceMaintenant === true) await verificationAutoOperation(opId);
  return opId;
}

export async function changerStatut(opId, vers, params = {}) {
  const ctx = contexte();
  await transaction(async (tx) => {
    const op = await lireOperation(tx, opId);
    const patch = transitionOperation(op, vers, {
      ...params, uid: ctx.uid, now: ctx.now, membreConnecte: ctx.s.membre ?? null,
    });
    if (vers === 'lance') {
      const depuis = depuisEcriture(await lireReglagesTx(tx));
      if (depuis && patch.jourExecution < depuis) {
        throw new ErreurMetier('date_verrouillee', { champ: 'dateExecution' });
      }
    }
    const delta = effetDette(op, patch);
    const client = delta ? await lireClient(tx, op.clientId) : null;
    // Prolongation qui entre en « problème » (ou en sort) : le cumul de l'origine suit la dette.
    const horsCumul = estProlongation({ id: opId }) && (op.statut === 'probleme') !== (vers === 'probleme');
    const origine = horsCumul ? await lireOperation(tx, origineDe(opId)) : null;
    tx.update(ref('operations', opId), versFirestore(patch));
    if (origine) corrigerCumul(tx, origineDe(opId), origine, op, { ...op, ...patch }, ctx);
    if (client) appliquerSolde(tx, client, delta, ctx);
    journaliser(tx, `operation.${vers}`, 'operations', opId, { de: op.statut, delta });
  });
  if (vers === 'lance') await verificationAutoOperation(opId);       // D58 : après coup, non bloquant
}

/**
 * Lot 23 — « Confirmer le lien de la campagne » : pose (ou remplace) le lien d'un sponsoring avec des campagnes d'un
 * compte pub (identifiants, jamais des noms). Aucun montant touché, aucune dette recalculée ; le lien se pose par
 * modification (jamais à la création : limite des règles, voir ARCHITECTURE §20). Équipe et admin.
 */
export async function lierCampagneOperation(opId, lien) {
  const ctx = contexte();
  const champs = construireLien(lien);
  return transaction(async (tx) => {
    await lireOperation(tx, opId);
    tx.update(ref('operations', opId), versFirestore({ ...champs, ...metaMaj(ctx.uid, ctx.now) }));
    journaliser(tx, 'operation.lien_campagne', 'operations', opId, {
      compte: champs.compteId, nb: champs.campagnesLiees.length, statut: champs.statutLien,
    });
  });
}

/**
 * D44 — « Nom de la campagne » d'un sponsoring (date fixe) : modifiable À TOUT MOMENT (même terminé), équipe et admin. Écrit
 * UNIQUEMENT `campagne` (+ updatedAt/updatedBy) : aucun montant, aucun statut, aucune dette, aucune caisse. '' = effacer.
 * Les règles (chemin léger) garantissent « seul ce champ change, texte ≤ 120 » ; le trim est fait ici.
 */
export async function nommerCampagneOperation(opId, valeur) {
  const ctx = contexte();
  exiger(validerCampagne(valeur));
  const campagne = normaliserCampagne(valeur);
  return transaction(async (tx) => {
    const op = await lireOperation(tx, opId);
    if (normaliserCampagne(op.campagne) === campagne) return false;
    tx.update(ref('operations', opId), versFirestore({ campagne, ...metaMaj(ctx.uid, ctx.now) }));
    journaliser(tx, 'operation.campagne', 'operations', opId, { client: op.clientId, campagne });
    return true;
  });
}

/**
 * D45 — « Rattacher à une page » : pose (ou change) la page d'un sponsoring, à tout moment (même terminé), équipe et admin,
 * UN par un (ancien historique « sans page »). Écrit UNIQUEMENT `pageId` (+ updatedAt/By) et le journal : aucun montant, statut,
 * dette ni caisse. La page doit appartenir à `client.pages` (contrôle de l'application).
 */
export async function rattacherPageOperation(opId, pageId) {
  const ctx = contexte();
  const page = normaliserPageId(pageId);
  return transaction(async (tx) => {
    const op = await lireOperation(tx, opId);
    const client = await lireClient(tx, op.clientId);
    if (!page) throw new ErreurMetier('requis', { champ: 'pageId' });
    exiger(validerPageSponsor(client, page));
    const choisie = pageChoisissable(client, page);
    if (normaliserPageId(op.pageId) === choisie.ref) return false;
    tx.update(ref('operations', opId), versFirestore({ pageId: choisie.ref, ...metaMaj(ctx.uid, ctx.now) }));
    journaliser(tx, 'operation.page', 'operations', opId, { client: op.clientId, page: choisie.ref });
    return true;
  });
}

/**
 * Ciblage attendu d'un sponsoring (date fixe) : champ facultatif, modifiable à tout moment par l'équipe et l'admin, posé APRÈS la
 * création (chemin léger des règles : `ciblageAttendu` seul + updatedAt/By ; la création évalue déjà ~1000 expressions).
 * Aucun montant, statut, dette ni caisse ne bouge. null = effacer.
 */
export async function ciblerOperation(opId, ciblage) {
  const ctx = contexte();
  const c = ciblage === null ? null : normaliserCiblage(ciblage);
  if (c) exiger(validerCiblage(c));
  return transaction(async (tx) => {
    const op = await lireOperation(tx, opId);
    tx.update(ref('operations', opId), versFirestore({ ciblageAttendu: c, ...metaMaj(ctx.uid, ctx.now) }));
    journaliser(tx, 'operation.ciblage', 'operations', opId, { client: op.clientId });
    return true;
  });
}

const CHAMPS_OPERATION_ADMIN = ['libelle', 'plateforme', 'comptePubId', 'offreId', 'prixDzd', 'budgetUsdCents', 'tauxAchat',
  'dureeJours', 'statut', 'executePar', 'dateExecution', 'jourExecution', 'verifiePar', 'verifieParUid', 'verifieLe',
  'erreur', 'nbErreurs', 'termineLe', 'note', 'commandeLe', 'stockUsd', 'clientNom'];
const dansDette = (op) => (compteDansDette(op) ? op.prixDzd : 0);

export async function modifierOperation(opId, patch) {
  const ctx = contexte();
  exigerAdmin(ctx.s);
  const propre = {};
  for (const k of CHAMPS_OPERATION_ADMIN) if (patch && k in patch) propre[k] = patch[k];
  if ('prixDzd' in propre && !Number.isSafeInteger(propre.prixDzd)) throw new ErreurMetier('montant_invalide', { champ: 'prixDzd' });
  return transaction(async (tx) => {
    const op = await lireOperation(tx, opId);
    const apres = { ...op, ...propre };
    const delta = dansDette(apres) - dansDette(op);
    const client = delta ? await lireClient(tx, op.clientId) : null;
    const origine = estProlongation({ id: opId }) ? await lireOperation(tx, origineDe(opId)) : null;
    tx.update(ref('operations', opId), versFirestore({ ...propre, ...metaMaj(ctx.uid, ctx.now) }));
    if (origine) corrigerCumul(tx, origineDe(opId), origine, op, apres, ctx);
    if (client) appliquerSolde(tx, client, delta, ctx);
    journaliser(tx, 'operation.modifier', 'operations', opId, { champs: Object.keys(propre).join(','), delta });
  });
}

/** Lot 11 (admin) : une ligne de prolongation corrigée ou supprimée ajuste le cumul de son origine. */
function corrigerCumul(tx, origineId, origine, avantBrut, apresBrut, ctx) {
  // Une ligne « en problème » est hors dette : elle ne compte pas non plus dans le cumul (totaux du sponsor, suivi client).
  const compte = (x) => (x.statut === 'probleme' ? {} : x);
  const avant = compte(avantBrut);
  const apres = compte(apresBrut);
  const suite = cumulProlongation({ suite: cumulProlongation(origine, avant, -1) }, apres, 1);
  if (origine.suite?.derniere) suite.derniere = origine.suite.derniere;
  else delete suite.derniere;
  tx.update(ref('operations', origineId), versFirestore({ suite, ...metaMaj(ctx.uid, ctx.now) }));
}

/** Lot 11 — mettre en pause / reprendre : ni la date de fin ni le prix ne changent. Tous les employés. */
export async function pauserOperation(opId, enPause) {
  const ctx = contexte();
  return transaction(async (tx) => {
    const op = await lireOperation(tx, opId);
    if (!peutPauser(op)) throw new ErreurMetier('transition_interdite', { champ: 'statut', statut: op.statut });
    if (estEnPause(op) === enPause) return false;
    const suite = { ...(op.suite ?? {}), pause: enPause, pauseLe: ctx.now, pausePar: ctx.uid };
    tx.update(ref('operations', opId), versFirestore({ suite, ...metaMaj(ctx.uid, ctx.now) }));
    journaliser(tx, enPause ? 'operation.pause' : 'operation.reprendre', 'operations', opId, { client: op.clientId });
    return true;
  });
}

/** Lignes de prolongation d'un sponsoring (lecture hors transaction ; chacune est relue dans la transaction). */
export async function lignesProlongation(op) {
  const s = await S.getDocs(S.query(S.collection(db, 'operations'), S.where('clientId', '==', op.clientId)));
  return s.docs.filter((d) => d.id.startsWith(`pro_${op.id}_`)).map((d) => ({ ...depuisFirestore(d.data()), id: d.id }));
}

/**
 * « Arrêter et facturer le consommé » (équipe et admin) : nouveau prix au prorata, dette ajustée (trop-payé = avance), sponsoring
 * clos, alerte au dirigeant. Une seule fois : déjà arrêté → false sans rien refaire. `alerte(plan, client)` → {titre, texte}.
 */
export async function arreterSponsor(opId, consommeUsdCents, alerte) {
  const ctx = contexte();
  const lu = await S.getDoc(ref('operations', opId));
  if (!lu.exists()) throw new ErreurMetier('transition_interdite', { champ: 'statut' });
  const connues = await lignesProlongation({ ...depuisFirestore(lu.data()), id: opId });
  return transaction(async (tx) => {
    const op = await lireOperation(tx, opId);
    if (op.arret) return false;
    if (!peutArreter({ ...op, id: opId })) throw new ErreurMetier('transition_interdite', { champ: 'statut', statut: op.statut });
    const lignes = [];
    for (const l of connues) lignes.push({ ...(await lireOperation(tx, l.id)), id: l.id });
    // Une prolongation ajoutée entre-temps : le cumul ne concorde plus, on recommence.
    const derniere = op.suite?.derniere;
    if (derniere && !lignes.some((l) => l.id === derniere) && (await tx.get(ref('operations', derniere))).exists()) throw new ErreurMetier('conflit', { champ: '_' });
    const client = await lireClient(tx, op.clientId);
    const plan = planArret({ ...op, id: opId }, lignes, consommeUsdCents);
    const depuisReglages = await lireReglagesTx(tx);
    const jour = op.jourExecution;
    if (jour && depuisReglages.verrouCompta && jour < depuisReglages.verrouCompta) throw new ErreurMetier('date_verrouillee', { champ: '_' });
    for (const l of plan.lignes) {
      const a = l.avant;
      const arret = { prixAvantDzd: a.prixDzd, budgetAvantUsdCents: a.budgetUsdCents, statutAvant: a.statut, le: ctx.now, par: ctx.uid };
      const suite = l.id === opId && op.suite?.jours ? { suite: { ...op.suite, ...plan.suite } } : {};
      tx.update(ref('operations', l.id), versFirestore({
        statut: 'termine', prixDzd: l.prix, budgetUsdCents: l.consomme, termineLe: ctx.now, arret, ...suite, ...metaMaj(ctx.uid, ctx.now),
      }));
    }
    const { titre, texte } = alerte(plan, client);
    tx.set(ref('alertes', `arret_${opId}_${ctx.now}`), versFirestore({
      ...metaCreation(ctx.uid, ctx.now),
      titre: titre.slice(0, 120), texte: texte.slice(0, 2000), source: 'equipe', niveau: 'urgent', categorie: 'paiement',
      lien: { type: 'client', id: op.clientId, nom: String(client.nom ?? '').slice(0, 120) }, cle: null, statut: 'nouvelle',
      visibilite: 'admin', date: ctx.today, resoluPar: null, resoluLe: null,
    }));
    appliquerSolde(tx, client, plan.delta, ctx);
    journaliser(tx, 'operation.arreter', 'operations', opId, {
      client: op.clientId, ancien: plan.totalAncien, nouveau: plan.totalNouveau, consomme: consommeUsdCents, budget: plan.totalBudget,
    });
    return true;
  });
}

/** Le dirigeant annule un arrêt : prix, budget et statut d'avant reviennent, la dette aussi. Pour corriger : annuler puis refaire. */
export async function annulerArret(opId) {
  const ctx = contexte();
  exigerAdmin(ctx.s);
  const lu = await S.getDoc(ref('operations', opId));
  const connues = lu.exists() ? await lignesProlongation({ ...depuisFirestore(lu.data()), id: opId }) : [];
  return transaction(async (tx) => {
    const op = await lireOperation(tx, opId);
    if (!op.arret) return false;
    const lignes = [];
    for (const l of connues) lignes.push({ ...(await lireOperation(tx, l.id)), id: l.id });
    const arretees = [{ ...op, id: opId }, ...lignes.filter((l) => l.arret?.le === op.arret.le)];
    const client = await lireClient(tx, op.clientId);
    let delta = 0;
    let dzd = 0;
    let usd = 0;
    for (const l of arretees) {
      const x = l.arret;
      delta += dansDette({ ...l, prixDzd: x.prixAvantDzd, statut: x.statutAvant }) - dansDette(l);
      if (l.id !== opId) { dzd += x.prixAvantDzd - l.prixDzd; usd += x.budgetAvantUsdCents - l.budgetUsdCents; }
    }
    for (const l of arretees) {
      const x = l.arret;
      const suite = l.id === opId && op.suite?.jours ? { suite: { ...op.suite, dzd: op.suite.dzd + dzd, usd: op.suite.usd + usd } } : {};
      tx.update(ref('operations', l.id), versFirestore({
        statut: x.statutAvant, prixDzd: x.prixAvantDzd, budgetUsdCents: x.budgetAvantUsdCents, termineLe: null, arret: null, ...suite,
        ...metaMaj(ctx.uid, ctx.now),
      }));
    }
    appliquerSolde(tx, client, delta, ctx);
    journaliser(tx, 'operation.arret_annuler', 'operations', opId, { client: op.clientId, delta });
    return true;
  });
}

export async function supprimerOperation(opId) {
  const ctx = contexte();
  return transaction(async (tx) => {
    const op = await lireOperation(tx, opId);
    const delta = -dansDette(op);
    const client = delta ? await lireClient(tx, op.clientId) : null;
    if (op.suite?.jours > 0) throw new ErreurMetier('transition_interdite', { champ: 'statut', raison: 'prolonge' });
    const origine = estProlongation({ id: opId }) ? await lireOperation(tx, origineDe(opId)) : null;
    tx.delete(ref('operations', opId));
    if (origine) corrigerCumul(tx, origineDe(opId), origine, op, {}, ctx);
    if (client) appliquerSolde(tx, client, delta, ctx);
    journaliser(tx, 'operation.supprimer', 'operations', opId, { client: op.clientId, delta });
  });
}

// ---------------------------------------------------------------------------
// Encaissements et ventes
// ---------------------------------------------------------------------------
export async function enregistrerEncaissement(saisie) {
  const ctx = contexte();
  const id = idChoisi(saisie?.id, 'enc');
  return transaction(async (tx) => {
    if ((await tx.get(ref('encaissements', id))).exists()) return id;
    const client = await lireClient(tx, saisie?.clientId ?? '__absent__');
    const depuis = depuisEcriture(await lireReglagesTx(tx));
    const e = { ...saisie, date: saisie?.date ?? ctx.today };
    exiger(validerEncaissement(e, { depuis, today: ctx.today }));
    // D45 : affectation à une page FACULTATIVE ; si elle est donnée, elle doit appartenir à la fiche du client
    const pageEnc = normaliserPageId(e.pageId) ? pageDuSponsor(client, e.pageId, { facultatif: true }) : '';
    tx.set(ref('encaissements', id), versFirestore(documentEncaissement({
      client, saisie: e, date: e.date, operationId: null, note: e.note ?? '', ctx, pageId: pageEnc,
    })));
    appliquerSolde(tx, client, -e.montantDzd, ctx);
    journaliser(tx, 'encaissement.creer', 'encaissements', id, { client: client.id, montant: e.montantDzd, caisse: e.caisse });
    return id;
  });
}

/**
 * D45 — « Affecter à une page » (ou retirer l'affectation avec '') : écrit UNIQUEMENT `pageId` (+ updatedAt/By) et le journal ;
 * aucun montant, date, caisse ni solde ne bouge. Équipe et admin (règles : chemin léger des encaissements).
 */
export async function affecterEncaissementPage(id, pageId) {
  const ctx = contexte();
  const page = normaliserPageId(pageId);
  return transaction(async (tx) => {
    const enc = await lireDoc(tx, 'encaissements', id);
    const client = await lireClient(tx, enc.clientId);
    let valeur = '';
    if (page) { exiger(validerPageSponsor(client, page, { facultatif: true })); valeur = pageChoisissable(client, page).ref; }
    if (normaliserPageId(enc.pageId) === valeur) return false;
    tx.update(ref('encaissements', id), versFirestore({ pageId: valeur, ...metaMaj(ctx.uid, ctx.now) }));
    journaliser(tx, 'encaissement.page', 'encaissements', id, { client: enc.clientId, page: valeur });
    return true;
  });
}

/**
 * §39 : un acompte / une vente du site annulé À LA MAIN est noté dans settings/general.siteAnnules (avec son client), pour
 * que le pont ne le recrée pas tout seul. Suppression réservée à l'admin, qui a le droit d'écrire les réglages.
 */
function noterAnnulationSite(tx, ctx, genre, id, doc) {
  const commande = doc.siteOrderId;
  if (!champSiteOrderId(commande).siteOrderId || id !== `${PREFIXE_SITE}${commande}`) return;   // un « reste » n'est jamais recréé
  tx.set(ref('settings', 'general'), { siteAnnules: { [commande]: { [genre]: doc.clientId } }, ...metaMaj(ctx.uid, ctx.now) }, { merge: true });
}

export async function supprimerEncaissement(id) {
  const ctx = contexte();
  return transaction(async (tx) => {
    const enc = await lireDoc(tx, 'encaissements', id);
    const client = await lireClient(tx, enc.clientId);
    tx.delete(ref('encaissements', id));
    noterAnnulationSite(tx, ctx, 'acompte', id, enc);
    appliquerSolde(tx, client, enc.montantDzd, ctx);
    journaliser(tx, 'encaissement.supprimer', 'encaissements', id, { client: enc.clientId, montant: enc.montantDzd });
  });
}

export async function enregistrerVente(saisie, { paiement = null } = {}) {
  const ctx = contexte();
  const id = idChoisi(saisie?.id, 'ven');
  const idEnc = paiement ? nouvelId('enc') : null;
  return transaction(async (tx) => {
    if ((await tx.get(ref('ventes', id))).exists()) return id;
    const client = await lireClient(tx, saisie?.clientId ?? '__absent__');
    const depuis = depuisEcriture(await lireReglagesTx(tx));
    const v = { ...saisie, date: saisie?.date ?? ctx.today };
    delete v.id;
    exiger(validerVente({ ...v, paiement: paiement ?? undefined }, { depuis, today: ctx.today }));
    let paye = 0;
    if (paiement) {
      const e = { clientId: client.id, date: v.date, ...paiement };
      exiger(validerEncaissement(e, { depuis, today: ctx.today }));
      paye = paiement.montantDzd;
      tx.set(ref('encaissements', idEnc), versFirestore(documentEncaissement({
        client, saisie: paiement, date: v.date, operationId: null, note: paiement.note ?? v.libelle ?? '', ctx,
      })));
    }
    tx.set(ref('ventes', id), versFirestore({
      clientId: client.id, clientNom: client.nom, date: v.date, type: v.type, libelle: v.libelle,
      prixDzd: v.prixDzd, note: v.note ?? '', ...champSiteOrderId(v.siteOrderId), ...metaCreation(ctx.uid, ctx.now),
    }));
    appliquerSolde(tx, client, v.prixDzd - paye, ctx);
    journaliser(tx, 'vente.creer', 'ventes', id, { client: client.id, prix: v.prixDzd, paye });
    return id;
  });
}

export async function supprimerVente(id) {
  const ctx = contexte();
  return transaction(async (tx) => {
    const vente = await lireDoc(tx, 'ventes', id);
    const client = await lireClient(tx, vente.clientId);
    tx.delete(ref('ventes', id));
    noterAnnulationSite(tx, ctx, 'vente', id, vente);
    appliquerSolde(tx, client, -vente.prixDzd, ctx);
    journaliser(tx, 'vente.supprimer', 'ventes', id, { client: vente.clientId, prix: vente.prixDzd });
  });
}

// ---------------------------------------------------------------------------
// Dépenses, charges fixes, achats USD, mouvements de caisse
// ---------------------------------------------------------------------------
function documentDepense(d, ctx) {
  return {
    date: d.date,
    categorie: d.categorie,
    libelle: d.libelle ?? '',
    caisse: d.caisse,
    montantDzd: d.montantDzd,
    montantUsdCents: d.caisse === 'usdt' ? d.montantUsdCents : 0,
    employeId: d.employeId ?? null,
    periode: d.periode ?? null,
    chargeFixeId: d.chargeFixeId ?? null,
    avanceId: d.avanceId ?? null,
    note: d.note ?? '',
    ...metaCreation(ctx.uid, ctx.now),
  };
}

export async function enregistrerDepense(saisie) {
  const ctx = contexte();
  const id = idChoisi(saisie?.id, 'dep');
  return transaction(async (tx) => {
    if ((await tx.get(ref('depenses', id))).exists()) return id;
    const depuis = depuisEcriture(await lireReglagesTx(tx));
    const d = { ...saisie, date: saisie?.date ?? ctx.today };
    exiger(validerDepense(d, { depuis, today: ctx.today, estAdmin: ctx.s.estAdmin }));
    tx.set(ref('depenses', id), versFirestore(documentDepense(d, ctx)));
    journaliser(tx, 'depense.creer', 'depenses', id, { categorie: d.categorie, montant: d.montantDzd, caisse: d.caisse });
    return id;
  });
}

/** « Nos comptes à sponsoriser » : liste (réglages, écrite par l'admin), dépenses pub et taux d'achat. */
export async function chargerNosComptes() {
  const [reglages, depenses, achats] = await Promise.all([
    lireReglages(),
    repos.depenses.list({ where: [['categorie', '==', 'pub_interne']] }),
    repos.achatsUsd.list({ orderBy: [['date', 'desc']], limit: 20 }),
  ]);
  return { reglages, comptes: reglages?.nosComptes ?? [], depenses, taux: tauxActuel(achats, reglages?.tauxAchat) };
}

/** Ajoute ou modifie UN compte (admin) ; les autres ne sont pas réécrits à partir d'une liste périmée. */
export async function enregistrerNotreCompte(compte) {
  const ctx = contexte();
  const id = idChoisi(compte.id, 'nc');
  await transaction(async (tx) => {
    const liste = (await lireReglagesTx(tx))?.nosComptes ?? [];
    const neuf = { id, nom: compte.nom, instagram: compte.instagram ?? '', facebook: compte.facebook ?? '', archive: compte.archive === true };
    tx.update(ref('settings', 'general'), { nosComptes: [...liste.filter((c) => c.id !== id), neuf], ...metaMaj(ctx.uid, ctx.now) });
  });
  noterEcritureReglages();
  return id;
}

/** Annulation SANS effacement : écriture inverse `inv_<id>` (admin), motif obligatoire. */
export async function annulerDepenseCompte(id, motif) {
  const ctx = contexte();
  return transaction(async (tx) => {
    const inv = ref('depenses', `inv_${id}`);
    const o = await lireDoc(tx, 'depenses', id);
    if ((await tx.get(inv)).exists()) return;
    tx.set(inv, versFirestore({ ...documentDepense({ ...o, note: motif, montantDzd: -o.montantDzd, montantUsdCents: -o.montantUsdCents }, ctx), inverseDe: id }));
    journaliser(tx, 'depense.creer', 'depenses', `inv_${id}`, { categorie: o.categorie, montant: -o.montantDzd, caisse: o.caisse });
  });
}

export async function supprimerDepense(id) {
  const ctx = contexte();
  return transaction(async (tx) => {
    const d = await lireDoc(tx, 'depenses', id);
    // Dépense d'une avance sur salaire : l'avance liée est DÉSACTIVÉE (jamais supprimée) dans la même transaction,
    // sinon la retenue continuerait sur la paie d'une avance jamais versée. Écriture tracée au journal.
    let avanceDesactivee = null;
    if (d.categorie === 'avance_salaire' && typeof d.avanceId === 'string' && d.avanceId) {
      const snap = await tx.get(ref('avancesSalaire', d.avanceId));
      if (snap.exists() && versDoc(snap).actif === true) avanceDesactivee = d.avanceId;
    }
    tx.delete(ref('depenses', id));
    if (avanceDesactivee) {
      tx.update(ref('avancesSalaire', avanceDesactivee), { actif: false, ...metaMaj(ctx.uid, ctx.now) });
      journaliser(tx, 'paie.avance_annulee', 'avancesSalaire', avanceDesactivee, { depenseId: id, montantDzd: d.montantDzd, employeId: d.employeId ?? null });
    }
    journaliser(tx, 'depense.supprimer', 'depenses', id, { categorie: d.categorie, montant: d.montantDzd });
  });
}

/** Admin. Crée les dépenses de charges fixes manquantes du mois (idempotent). Renvoie le nombre créé. */
export async function genererChargesFixes(mois) {
  const ctx = contexte();
  if (!estMois(mois)) throw new ErreurMetier('mois_invalide', { champ: 'mois' });
  const charges = await repos.chargesFixes.list();
  return transaction(async (tx) => {
    const depuis = depuisEcriture(await lireReglagesTx(tx));
    const existantes = [];
    for (const c of charges) {
      const id = `cf_${c.id}_${mois}`;
      if ((await tx.get(ref('depenses', id))).exists()) existantes.push({ id });
    }
    // Une charge n'est passée en caisse qu'à partir de son jour : avant, elle n'est pas encore payée.
    const aCreer = depensesChargesFixes(charges, mois, existantes).filter((d) => d.date <= ctx.today);
    for (const d of aCreer) {
      if (depuis && d.date < depuis) throw new ErreurMetier('date_verrouillee', { champ: 'date', id: d.id });
      const { id, ...champs } = d;
      tx.set(ref('depenses', id), versFirestore(documentDepense(champs, ctx)));
    }
    if (aCreer.length) journaliser(tx, 'charges.generer', 'depenses', mois, { mois, n: aCreer.length });
    return aCreer.length;
  });
}

export async function enregistrerAchatUsd(saisie) {
  const ctx = contexte();
  const id = idChoisi(saisie?.id, 'ach');
  return transaction(async (tx) => {
    if ((await tx.get(ref('achatsUsd', id))).exists()) return id;
    const depuis = depuisEcriture(await lireReglagesTx(tx));
    const a = { ...saisie, date: saisie?.date ?? ctx.today };
    exiger(validerAchatUsd(a, { depuis, today: ctx.today }));
    // Lot 35 : un total payé réel (déjà contrôlé cohérent par validerAchatUsd) prime sur usd × taux arrondi.
    const totalDzd = Number.isSafeInteger(a.totalDzd) ? a.totalDzd : totalDzdAchat(a.usdCents, a.taux);
    const facultatifs = {};
    if (a.plateforme) facultatifs.plateforme = a.plateforme;
    if (a.reference) facultatifs.reference = a.reference;
    tx.set(ref('achatsUsd', id), versFirestore({
      date: a.date, usdCents: a.usdCents, taux: a.taux, totalDzd, caisseDzd: a.caisseDzd,
      fournisseur: a.fournisseur ?? '', ...facultatifs, ...metaCreation(ctx.uid, ctx.now),
    }));
    journaliser(tx, 'achat.creer', 'achatsUsd', id, { usdCents: a.usdCents, taux: a.taux, totalDzd, ...(a.reference ? { reference: a.reference } : {}) });
    return id;
  });
}

export async function supprimerAchatUsd(id) {
  contexte();
  return transaction(async (tx) => {
    const a = await lireDoc(tx, 'achatsUsd', id);
    tx.delete(ref('achatsUsd', id));
    journaliser(tx, 'achat.supprimer', 'achatsUsd', id, { usdCents: a.usdCents, totalDzd: a.totalDzd });
  });
}

export async function enregistrerMouvementCaisse(saisie) {
  const ctx = contexte();
  const id = idChoisi(saisie?.id, 'mvt');
  return transaction(async (tx) => {
    if ((await tx.get(ref('mouvementsCaisse', id))).exists()) return id;
    const depuis = depuisEcriture(await lireReglagesTx(tx));
    const m = { ...saisie, date: saisie?.date ?? ctx.today };
    exiger(validerMouvementCaisse(m, { depuis, today: ctx.today }));
    const doc = m.type === 'ajustement'
      ? { type: 'ajustement', date: m.date, caisse: m.caisse, montant: m.montant, motif: m.motif }
      : { type: 'transfert', date: m.date, de: m.de, vers: m.vers, montant: m.montant, motif: m.motif };
    tx.set(ref('mouvementsCaisse', id), versFirestore({ ...doc, ...metaCreation(ctx.uid, ctx.now) }));
    journaliser(tx, 'caisse.mouvement', 'mouvementsCaisse', id, { type: m.type, montant: m.montant });
    return id;
  });
}

// ---------------------------------------------------------------------------
// Remboursement d'une avance client (admin et équipe, D51 / §44 / D61) : écriture APPEND-ONLY, jamais supprimée ni modifiée.
// ---------------------------------------------------------------------------
async function avanceCalculee(clientId) {
  try {
    const filtre = { where: [['clientId', '==', clientId]] };
    const [client, operations, ventes, encaissements, { lignesOuvertes }, remboursements] = await Promise.all([
      repos.clients.get(clientId), repos.operations.list(filtre), repos.ventes.list(filtre), repos.encaissements.list(filtre),
      chargerLignesOuvertes(clientId), repos.remboursements.list(filtre),
    ]);
    return client ? Math.max(0, -soldeClient(client, operations, ventes, encaissements, lignesOuvertes, remboursements)) : 0;
  } catch (e) {
    throw traduireErreur(e);
  }
}

/**
 * « Rendre l'avance » (admin ou équipe) : écrit `remboursements/{id}`, fait REMONTER le solde du client (son avance diminue) et journalise,
 * dans UNE transaction. Refuse un montant supérieur à l'avance relue DANS la transaction. L'avertissement « la caisse
 * deviendrait négative » est affiché par l'écran avant l'appel (core/remboursements.controleRemboursement).
 */
export async function enregistrerRemboursement(saisie) {
  const ctx = contexte();   // D61 : admin ET équipe (l'annulation, elle, reste admin seul) ; l'équipe doit écrire un motif
  const id = idChoisi(saisie?.id, 'rmb');
  const sourcesIds = Array.isArray(saisie?.sourcesIds) ? [...new Set(saisie.sourcesIds.filter((x) => typeof x === 'string' && x && x !== saisie?.clientId))] : [];
  if (sourcesIds.length) return enregistrerRemboursementFusion(ctx, id, saisie, sourcesIds);
  // Le solde en cache n'est pas une preuve : l'avance à rendre est recalculée à partir des écritures du client.
  const avance = saisie?.clientId ? await avanceCalculee(saisie.clientId) : 0;
  // §39 : remboursement d'une annulation du site → la fermeture de l'alerte est écrite dans la MÊME transaction.
  const siteCommande = saisie?.siteCommande ?? null;
  return transaction(async (tx) => {
    if ((await tx.get(ref('remboursements', id))).exists()) return id;
    if (siteCommande && (await tx.get(ref('siteRembourses', siteCommande))).exists()) return id;   // déjà fermée ailleurs
    const client = await lireClient(tx, saisie?.clientId ?? '__absent__');
    const depuis = depuisEcriture(await lireReglagesTx(tx));
    const r = { ...saisie, date: saisie?.date ?? ctx.today };
    exiger(validerRemboursement(r, { client, depuis, today: ctx.today, motifRequis: !ctx.s.estAdmin }));
    if (r.montantDzd > avance) throw new ErreurMetier('trop_grand', { champ: 'montantDzd', raison: 'solde_a_reparer' });
    const doc = documentRemboursement({ client, saisie: r });
    tx.set(ref('remboursements', id), versFirestore({ ...doc, ...metaCreation(ctx.uid, ctx.now) }));
    appliquerSolde(tx, client, deltaSolde(doc), ctx);
    journaliser(tx, 'remboursement.creer', 'remboursements', id, { client: client.id, montant: doc.montantDzd, caisse: doc.caisse });
    if (siteCommande) {
      noterAlerteFermee(tx, ctx, { commande: siteCommande, mode: 'remboursement', montantDzd: doc.montantDzd, caisse: doc.caisse, clientId: client.id, remboursementId: id });
    }
    return id;
  });
}

/** §39 : trace « qui / quand / montant / caisse » d'une alerte d'argent fermée (jamais modifiée). */
function noterAlerteFermee(tx, ctx, { commande, mode, montantDzd = 0, caisse = null, clientId = null, remboursementId = null }) {
  tx.set(ref('siteRembourses', commande), { commandeId: commande, mode, montantDzd, caisse, clientId, remboursementId, par: ctx.uid, le: ctx.now });
  journaliser(tx, 'site.rembourse', 'siteRembourses', commande, { montant: montantDzd, caisse: caisse ?? '', mode });
}

/** Ferme l'alerte d'argent d'une annulation du site SANS écriture de caisse (déjà remboursé, ou rien à écrire). */
export async function fermerAlerteSite(saisie) {
  const ctx = contexte();
  return transaction(async (tx) => {
    if ((await tx.get(ref('siteRembourses', saisie.commande))).exists()) return false;
    noterAlerteFermee(tx, ctx, saisie);
    return true;
  });
}

/** Solde SIGNÉ d'un client, recalculé à partir de ses écritures (négatif = avance). */
export async function soldeRecalcule(clientId) {
  const filtre = { where: [['clientId', '==', clientId]] };
  try {
    const [client, operations, ventes, encaissements, { lignesOuvertes }, remboursements] = await Promise.all([
      repos.clients.get(clientId), repos.operations.list(filtre), repos.ventes.list(filtre), repos.encaissements.list(filtre),
      chargerLignesOuvertes(clientId), repos.remboursements.list(filtre),
    ]);
    return client ? { client, solde: soldeClient(client, operations, ventes, encaissements, lignesOuvertes, remboursements), remboursements } : null;
  } catch (e) {
    throw traduireErreur(e);
  }
}

/**
 * D59 — « Rendre l'avance » sur une fiche FUSIONNÉE : l'avance disponible est la somme des avances du principal et de ses clients
 * absorbés (`saisie.sourcesIds`, revérifiés dans la transaction : chacun doit bien être fusionné dans le principal). Le montant est
 * réparti sur le(s) client(s) d'où vient l'avance (principal d'abord) : UN remboursement par client d'origine, chacun ≤ l'avance de
 * ce client (compatible avec les règles Firestore, inchangées), solde de ce client remonté, une ligne de journal par remboursement.
 * Id du 1er remboursement = `id` ; les suivants `<id>_2`, `<id>_3`… (rejouer la même saisie ne double rien).
 */
async function enregistrerRemboursementFusion(ctx, id, saisie, sourcesIds) {
  // Comme pour un client seul : l'avance de chaque client est RECALCULÉE à partir de ses écritures (le solde en cache n'est pas une preuve).
  const ordre = [saisie.clientId, ...sourcesIds.slice(0, 20)];
  const avances = new Map(await Promise.all(ordre.map(async (cid) => [cid, await avanceCalculee(cid)])));
  return transaction(async (tx) => {
    if ((await tx.get(ref('remboursements', id))).exists()) return id;
    const principal = await lireClient(tx, saisie.clientId);
    const sources = [];
    for (const sid of sourcesIds.slice(0, 20)) {
      let c = await lireClient(tx, sid);
      sources.push(c);
      for (let n = 0; c.fusionneDans && c.fusionneDans !== principal.id && n < 10; n += 1) c = await lireClient(tx, c.fusionneDans);   // chaîne A→B→principal
      if (c.fusionneDans !== principal.id) throw new ErreurMetier('valeur_inconnue', { champ: 'sourcesIds' });
    }
    const depuis = depuisEcriture(await lireReglagesTx(tx));
    const r = { ...saisie, date: saisie.date ?? ctx.today };
    const composants = [principal, ...sources];
    const { parts, resteDzd } = repartirAvance(composants.map((c) => ({ ...c, soldeDzd: -(avances.get(c.id) ?? 0) })), r.montantDzd);
    // validation structurelle (date, caisse, motif, montant entier) sur le principal ; plafond = avance TOTALE de la fiche fusionnée
    const erreurs = validerRemboursement(r, { client: principal, depuis, today: ctx.today, motifRequis: !ctx.s.estAdmin, plafond: false }).erreurs;
    if (!erreurs.some((e) => e.champ === 'montantDzd') && (resteDzd > 0 || !parts.length)) erreurs.push({ champ: 'montantDzd', code: 'trop_grand' });
    exiger({ ok: erreurs.length === 0, erreurs });
    parts.forEach((p, i) => {
      const client = composants.find((c) => c.id === p.id);
      const rid = i === 0 ? id : `${id}_${i + 1}`;
      const doc = documentRemboursement({ client, saisie: { ...r, clientId: client.id, montantDzd: p.montantDzd } });
      tx.set(ref('remboursements', rid), versFirestore({ ...doc, ...metaCreation(ctx.uid, ctx.now) }));
      appliquerSolde(tx, client, deltaSolde(doc), ctx);
      journaliser(tx, 'remboursement.creer', 'remboursements', rid, { client: client.id, montant: doc.montantDzd, caisse: doc.caisse, fusionDans: principal.id });
    });
    return id;
  });
}

/**
 * Corrige un remboursement SANS rien supprimer : écrit l'écriture inverse `ann_<id>` (même client, même caisse, même
 * montant), motif obligatoire. La caisse récupère la somme, l'avance du client est rétablie. Une seule annulation par
 * remboursement (l'id est déterministe : une 2ᵉ tentative trouve le document et ne fait rien).
 */
export async function annulerRemboursement(remboursementId, { date, motif, id: idSaisi } = {}) {
  const ctx = contexte();
  exigerAdmin(ctx.s);
  const id = idSaisi ?? idAnnulation(remboursementId);
  return transaction(async (tx) => {
    const original = await lireDoc(tx, 'remboursements', remboursementId, new ErreurMetier('inconnue', { col: 'remboursements', id: remboursementId }));
    if ((await tx.get(ref('remboursements', id))).exists()) throw new ErreurMetier('doublon', { champ: 'annuleId' });
    const client = await lireClient(tx, original.clientId);
    const depuis = depuisEcriture(await lireReglagesTx(tx));
    const a = { date: date ?? ctx.today, motif };
    exiger(validerAnnulation(a, { original, depuis, today: ctx.today }));
    const doc = documentAnnulation({ original, saisie: a });
    tx.set(ref('remboursements', id), versFirestore({ ...doc, ...metaCreation(ctx.uid, ctx.now) }));
    appliquerSolde(tx, client, deltaSolde(doc), ctx);
    journaliser(tx, 'remboursement.annuler', 'remboursements', id, { client: client.id, montant: doc.montantDzd, annule: remboursementId });
    return id;
  });
}

/** Admin. Recompte les caisses : nouveau solde d'ouverture ET nouveau verrou de date. */
export async function nouveauDepartCaisses({ depuis, liquideDzd, baridimobDzd, usdtCents }) {
  const ctx = contexte();
  if (!estJour(depuis)) throw new ErreurMetier('date_invalide', { champ: 'depuis' });
  // Au plus tard demain (lendemain du comptage) : plus loin, toute saisie serait verrouillée jusque-là.
  if (depuis > ajouterJours(ctx.today, 1)) throw new ErreurMetier('date_future', { champ: 'depuis' });
  for (const [champ, v] of [['liquideDzd', liquideDzd], ['baridimobDzd', baridimobDzd], ['usdtCents', usdtCents]]) {
    if (!Number.isSafeInteger(v)) throw new ErreurMetier('montant_invalide', { champ });
  }
  const res = await transaction(async (tx) => {
    const snap = await tx.get(ref('settings', 'general'));
    const courant = snap.exists() ? depuisFirestore(snap.data()) : null;
    const complet = fusionnerReglages({ ...(courant ?? {}), caisses: { depuis, liquideDzd, baridimobDzd, usdtCents } });
    tx.set(ref('settings', 'general'), versFirestore({ ...complet, ...metaMaj(ctx.uid, ctx.now) }));
    journaliser(tx, 'caisse.depart', 'settings', 'general', { depuis, liquideDzd, baridimobDzd, usdtCents });
  });
  noterEcritureReglages(ctx.now);
  return res;
}

// ---------------------------------------------------------------------------
// Paie (admin)
// ---------------------------------------------------------------------------
export async function payerSalaire(saisie) {
  const ctx = contexte();
  const { employeId, periode, categorie, montantDzd, caisse, montantUsdCents = 0, date, libelle } = saisie ?? {};
  if (!CATEGORIES_PAIE.includes(categorie)) throw new ErreurMetier('valeur_inconnue', { champ: 'categorie' });
  const id = idChoisi(saisie?.id, 'dep');
  return transaction(async (tx) => {
    if ((await tx.get(ref('depenses', id))).exists()) return id;
    const depuis = depuisEcriture(await lireReglagesTx(tx));
    const d = {
      date: date ?? ctx.today, categorie, libelle: libelle ?? `${categorie} ${periode}`, caisse, montantDzd,
      montantUsdCents, employeId, periode, note: saisie.note ?? '',
    };
    exiger(validerDepense(d, { depuis, today: ctx.today, estAdmin: ctx.s.estAdmin }));
    tx.set(ref('depenses', id), versFirestore(documentDepense(d, ctx)));
    journaliser(tx, 'paie.payer', 'depenses', id, { employeId, periode, categorie, montant: montantDzd });
    return id;
  });
}

export async function creerAvance({ employeId, montantDzd, mois, debut, caisse, montantUsdCents = 0, date, id: idSaisi }) {
  const ctx = contexte();
  const id = idChoisi(idSaisi, 'av');
  if (!Number.isSafeInteger(mois) || mois < 1 || mois > 24) throw new ErreurMetier('valeur_inconnue', { champ: 'mois' });
  if (!estMois(debut)) throw new ErreurMetier('mois_invalide', { champ: 'debut' });
  const idDep = nouvelId('dep');
  return transaction(async (tx) => {
    if ((await tx.get(ref('avancesSalaire', id))).exists()) return id;
    const depuis = depuisEcriture(await lireReglagesTx(tx));
    const d = {
      date: date ?? ctx.today, categorie: 'avance_salaire', libelle: 'Avance sur salaire', caisse, montantDzd,
      montantUsdCents, employeId, periode: debut, avanceId: id, note: '',
    };
    exiger(validerDepense(d, { depuis, today: ctx.today, estAdmin: ctx.s.estAdmin }));
    tx.set(ref('avancesSalaire', id), versFirestore({
      employeId, montantDzd, mois, debut, actif: true, ...metaCreation(ctx.uid, ctx.now),
    }));
    tx.set(ref('depenses', idDep), versFirestore(documentDepense(d, ctx)));
    journaliser(tx, 'paie.avance', 'avancesSalaire', id, { employeId, montantDzd, mois, debut });
    return id;
  });
}

export async function figerPaie(mois, fiches) {
  const ctx = contexte();
  if (!estMois(mois)) throw new ErreurMetier('mois_invalide', { champ: 'mois' });
  if (!Array.isArray(fiches) || fiches.some((f) => !f || typeof f.employeId !== 'string' || !f.employeId)) {
    throw new ErreurMetier('requis', { champ: 'fiches' });
  }
  return transaction(async (tx) => {
    if ((await tx.get(ref('paieMois', mois))).exists()) throw new ErreurMetier('doublon', { champ: 'mois', mois });
    tx.set(ref('paieMois', mois), versFirestore({
      figeLe: ctx.now, figePar: ctx.uid,
      lignes: Object.fromEntries(fiches.map((f) => [f.employeId, f])),
    }));
    journaliser(tx, 'paie.figer', 'paieMois', mois, { n: fiches.length });
  });
}

export async function rouvrirPaie(mois, motif) {
  contexte();
  if (!estMois(mois)) throw new ErreurMetier('mois_invalide', { champ: 'mois' });
  if (typeof motif !== 'string' || motif.trim() === '') throw new ErreurMetier('motif_requis', { champ: 'motif' });
  return transaction(async (tx) => {
    await lireDoc(tx, 'paieMois', mois);
    tx.delete(ref('paieMois', mois));
    journaliser(tx, 'paie.rouvrir', 'paieMois', mois, { motif: motif.trim() });
  });
}

// ---------------------------------------------------------------------------
// Primes évaluées (§7.20, collection evaluationsPrimes/{mois}) — admin
// ---------------------------------------------------------------------------
const VIDE_EVALUATION = { resultat: null, valideLe: null, valideParUid: null };

function exigerSaisies(saisies) {
  const r = validerSaisiesEvaluation(saisies);
  if (!r.ok) throw new ErreurMetier(r.erreurs[0].code, { champ: r.erreurs[0].champ, erreurs: r.erreurs });
}

/** Enregistre le brouillon du mois (saisies du responsable). Refusé si le mois est validé (figé). */
export async function enregistrerEvaluationPrimes(mois, saisies) {
  const { s, uid, now } = contexte();
  exigerAdmin(s);
  if (!estMois(mois)) throw new ErreurMetier('mois_invalide', { champ: 'mois' });
  exigerSaisies(saisies);
  return transaction(async (tx) => {
    const snap = await tx.get(ref('evaluationsPrimes', mois));
    const ancien = snap.exists() ? depuisFirestore(snap.data()) : null;
    if (ancien?.etat === 'valide') throw new ErreurMetier('transition_interdite', { champ: 'mois', mois });
    const norm = normaliserSaisies(saisies, { anciennes: ancien?.saisies ?? {}, uid, now });
    if (ancien) {
      tx.update(ref('evaluationsPrimes', mois), versFirestore({ saisies: norm, ...metaMaj(uid, now) }));
    } else {
      tx.set(ref('evaluationsPrimes', mois), versFirestore({
        mois, etat: 'brouillon', saisies: norm, ...VIDE_EVALUATION, rouverture: null,
        createdAt: now, createdBy: uid, updatedAt: now, updatedBy: uid,
      }));
    }
    journaliser(tx, 'primes.evaluation', 'evaluationsPrimes', mois, { n: Object.keys(norm).length });
  });
}

/**
 * Valide (fige) le mois : saisies + résultat calculé par core (`resultatAFiger`). L'UI a déjà vérifié
 * `erreursValidation` (justification de chaque employé) ; on la refait ici sur les lignes du résultat.
 */
export async function validerEvaluationPrimes(mois, { saisies, resultat }) {
  const { s, uid, now } = contexte();
  exigerAdmin(s);
  if (!estMois(mois)) throw new ErreurMetier('mois_invalide', { champ: 'mois' });
  exigerSaisies(saisies);
  if (!resultat || typeof resultat !== 'object' || !resultat.lignes || typeof resultat.lignes !== 'object') {
    throw new ErreurMetier('requis', { champ: 'resultat' });
  }
  const manque = erreursValidation({ lignes: Object.keys(resultat.lignes).map((employeId) => ({ employeId })) }, saisies);
  if (manque.length) throw new ErreurMetier('requis', { champ: 'justification', employeId: manque[0].employeId, erreurs: manque });
  return transaction(async (tx) => {
    const snap = await tx.get(ref('evaluationsPrimes', mois));
    const ancien = snap.exists() ? depuisFirestore(snap.data()) : null;
    if (ancien?.etat === 'valide') throw new ErreurMetier('transition_interdite', { champ: 'mois', mois });
    const doc = {
      mois, etat: 'valide', saisies: normaliserSaisies(saisies, { anciennes: ancien?.saisies ?? {}, uid, now }),
      resultat, valideLe: now, valideParUid: uid, rouverture: ancien?.rouverture ?? null,
    };
    if (ancien) tx.update(ref('evaluationsPrimes', mois), versFirestore({ ...doc, ...metaMaj(uid, now) }));
    else tx.set(ref('evaluationsPrimes', mois), versFirestore({ ...doc, createdAt: now, createdBy: uid, updatedAt: now, updatedBy: uid }));
    journaliser(tx, 'primes.valider', 'evaluationsPrimes', mois, { totalDzd: resultat.totalFinalDzd ?? 0, budgetDzd: resultat.budgetDzd ?? 0 });
  });
}

/** Rouvre un mois validé (motif obligatoire, tracé dans le document et le journal). */
export async function rouvrirEvaluationPrimes(mois, motif) {
  const { s, uid, now } = contexte();
  exigerAdmin(s);
  if (!estMois(mois)) throw new ErreurMetier('mois_invalide', { champ: 'mois' });
  if (typeof motif !== 'string' || motif.trim() === '') throw new ErreurMetier('motif_requis', { champ: 'motif' });
  return transaction(async (tx) => {
    const ancien = await lireDoc(tx, 'evaluationsPrimes', mois);
    if (ancien.etat !== 'valide') throw new ErreurMetier('transition_interdite', { champ: 'mois' });
    tx.update(ref('evaluationsPrimes', mois), versFirestore({
      etat: 'brouillon', ...VIDE_EVALUATION,
      rouverture: { le: now, parUid: uid, motif: motif.trim().slice(0, 300), ancienTotalDzd: ancien.resultat?.totalFinalDzd ?? 0 },
      ...metaMaj(uid, now),
    }));
    journaliser(tx, 'primes.rouvrir', 'evaluationsPrimes', mois, { motif: motif.trim() });
  });
}

// ---------------------------------------------------------------------------
// Comptes pub
// ---------------------------------------------------------------------------
export async function majSoldePub(compteId, soldeDuUsdCents) {
  const { uid, now } = contexte();
  if (soldeDuUsdCents !== null && (!Number.isSafeInteger(soldeDuUsdCents) || soldeDuUsdCents < 0)) {
    throw new ErreurMetier('montant_invalide', { champ: 'soldeDuUsdCents' });
  }
  return transaction(async (tx) => {
    await lireDoc(tx, 'comptesPub', compteId);
    tx.update(ref('comptesPub', compteId), { soldeDuUsdCents, soldeMisAJourLe: now, ...metaMaj(uid, now) });
    journaliser(tx, 'pub.solde', 'comptesPub', compteId, { soldeDuUsdCents });
  });
}

export async function payerComptePub(compteId, { date, usdCents, note = '', id: idSaisi } = {}) {
  const { uid, now, today } = contexte();
  const jour = date ?? today;
  if (!estJour(jour)) throw new ErreurMetier('date_invalide', { champ: 'date' });
  if (!Number.isSafeInteger(usdCents)) throw new ErreurMetier('montant_invalide', { champ: 'usdCents' });
  if (usdCents <= 0) throw new ErreurMetier('positif_attendu', { champ: 'usdCents' });
  const id = idChoisi(idSaisi, 'pp');
  return transaction(async (tx) => {
    if ((await tx.get(ref('pubPaiements', id))).exists()) return id;
    const compte = await lireDoc(tx, 'comptesPub', compteId);
    const reste = apresPaiement(compte, usdCents);
    tx.set(ref('pubPaiements', id), versFirestore({
      comptePubId: compteId, date: jour, usdCents, note, ...metaCreation(uid, now),
    }));
    tx.update(ref('comptesPub', compteId), { soldeDuUsdCents: reste, soldeMisAJourLe: now, ...metaMaj(uid, now) });
    journaliser(tx, 'pub.payer', 'pubPaiements', id, { compte: compteId, usdCents, reste });
    return id;
  });
}

// ---------------------------------------------------------------------------
// Fin de service et passation
// ---------------------------------------------------------------------------
export async function enregistrerRapportService(saisie) {
  const ctx = contexte();
  const s = saisie ?? {};
  exiger(validerService(s));
  if (!estJour(s.jour)) throw new ErreurMetier('date_invalide', { champ: 'jour' });
  const id = idService(s.jour, s.membre);

  // Instantané lu avant la transaction (les requêtes ne sont pas possibles dedans). Aucun solde de caisse : comptage à l'aveugle.
  const [duJour, enAttente, remboursements] = await Promise.all([
    repos.operations.list({ where: [['jourExecution', '==', s.jour]] }), repos.operations.list({ where: [['statut', '==', 'en_attente']] }),
    repos.remboursements.list({ where: [['date', '==', s.jour]] }),
  ]);
  const operations = [...new Map([...duJour, ...enAttente].map((o) => [o.id, o])).values()];

  const doc = preparerRapport({
    jour: s.jour, membre: s.membre, uid: ctx.uid, now: ctx.now, operations,
    caisseComptee: s.caisseComptee, compteRendu: s.compteRendu, problemes: s.problemes, passation: s.passation,
    debut: s.debut ?? null, fin: s.fin ?? null,
    rendusClients: rendusParCompte(remboursements, { uid: ctx.uid, jour: s.jour }),   // D61 : l'argent rendu aux clients par ce compte
  });

  return transaction(async (tx) => {
    const snap = await tx.get(ref('services', id));
    if (snap.exists()) {
      // Mise à jour du rapport par son auteur : on garde la création et l'état « écart traité ».
      const ancien = depuisFirestore(snap.data());
      const { createdAt, createdBy, source, ecartTraite, uid, jour, membre, ...modifiable } = doc;
      const passation = { ...modifiable.passation, confirmeeLe: ancien.passation?.confirmeeLe ?? null,
        confirmeeParUid: ancien.passation?.confirmeeParUid ?? null };
      tx.update(ref('services', id), versFirestore({ ...modifiable, passation, ...metaMaj(ctx.uid, ctx.now) }));
    } else {
      tx.set(ref('services', id), versFirestore(doc));
    }
    journaliser(tx, 'service.rapport', 'services', id, { nbLances: doc.nbLances, enAttente: doc.nbEnAttenteFin });
    return id;
  });
}

export async function confirmerPassation(serviceId) {
  const { uid, now } = contexte();
  return transaction(async (tx) => {
    const service = await lireDoc(tx, 'services', serviceId);
    const base = service.passation ?? { versMembre: null, faiteLe: null, notes: '' };
    tx.update(ref('services', serviceId), versFirestore({
      passation: { ...base, confirmeeLe: now, confirmeeParUid: uid }, ...metaMaj(uid, now),
    }));
    journaliser(tx, 'service.passation', 'services', serviceId, { par: uid });
  });
}

// ---------------------------------------------------------------------------
// Réclamations
// ---------------------------------------------------------------------------
export async function ouvrirReclamation(saisie) {
  const ctx = contexte();
  exiger(validerReclamation(saisie));
  const id = idChoisi(saisie?.id, 'rcl');
  return transaction(async (tx) => {
    if ((await tx.get(ref('reclamations', id))).exists()) return id;
    const operationId = saisie.operationId ?? null;
    const op = operationId ? await lireOperation(tx, operationId) : null;
    const date = saisie.date ?? ctx.today;
    if (!estJour(date)) throw new ErreurMetier('date_invalide', { champ: 'date' });
    const compte = saisie.cible === 'compte';
    // Champs de signalement facultatifs : absents pour une réclamation « classique » (aucun changement de forme).
    const extra = {};
    if (saisie.cible) extra.cible = saisie.cible;
    if (saisie.type) extra.type = saisie.type;
    if (saisie.plateforme) extra.plateforme = saisie.plateforme;
    if (saisie.comptePubId) extra.comptePubId = saisie.comptePubId;
    if (saisie.comptePubNom) extra.comptePubNom = saisie.comptePubNom;
    tx.set(ref('reclamations', id), versFirestore({
      ...(compte ? {} : { clientId: saisie.clientId }),
      date, operationId, executePar: op?.executePar ?? saisie.executePar ?? null,
      motif: saisie.motif, statut: 'ouverte', resolution: '', resolueLe: null, resolueParUid: null,
      ...extra, ...metaCreation(ctx.uid, ctx.now),
    }));
    journaliser(tx, 'reclamation.ouvrir', 'reclamations', id, compte
      ? { cible: 'compte', plateforme: saisie.plateforme ?? null, comptePubId: saisie.comptePubId ?? null }
      : { client: saisie.clientId, operationId, ...(saisie.type ? { type: saisie.type } : {}) });
    return id;
  });
}

export async function resoudreReclamation(id, resolution) {
  const { uid, now } = contexte();
  if (typeof resolution !== 'string' || resolution.trim() === '') throw new ErreurMetier('requis', { champ: 'resolution' });
  if (resolution.length > 500) throw new ErreurMetier('trop_long', { champ: 'resolution' });
  return transaction(async (tx) => {
    await lireDoc(tx, 'reclamations', id);
    tx.update(ref('reclamations', id), {
      statut: 'resolue', resolution, resolueLe: now, resolueParUid: uid, ...metaMaj(uid, now),
    });
    journaliser(tx, 'reclamation.resoudre', 'reclamations', id, {});
  });
}

// ---------------------------------------------------------------------------
// Réparation du cache de solde (admin)
// ---------------------------------------------------------------------------
export async function recalculerSoldesClients() {
  const { s, uid, now, today } = contexte();
  exigerAdmin(s);
  try {
    // Les lignes des sponsors ouverts non clôturés font partie de la dette (D20) : sans elles, « Réparer »
    // effacerait la dette des sponsors ouverts.
    const [clients, operations, ventes, encaissements, { lignesOuvertes }, remboursements] = await Promise.all([
      repos.clients.list(), repos.operations.list(), repos.ventes.list(), repos.encaissements.list(), chargerLignesOuvertes(),
      repos.remboursements.list(), // D51 : les avances rendues font partie du solde (sans elles, « Réparer » annulerait les remboursements)
    ]);
    const soldes = soldesClients(clients, operations, ventes, encaissements, lignesOuvertes, remboursements);
    const corrections = [];
    for (const c of clients) {
      const calcule = soldes.get(c.id) ?? 0;
      const detteDepuis = calcule > 0 ? (c.detteDepuis ?? today) : null;
      if (calcule !== c.soldeDzd || detteDepuis !== (c.detteDepuis ?? null)) {
        corrections.push({ id: c.id, soldeDzd: calcule, detteDepuis });
      }
    }
    for (let i = 0; i < corrections.length; i += 400) {
      const lot = S.writeBatch(db);
      for (const c of corrections.slice(i, i + 400)) {
        lot.update(ref('clients', c.id), { soldeDzd: c.soldeDzd, detteDepuis: c.detteDepuis, ...metaMaj(uid, now) });
      }
      await lot.commit();
    }
    // >>> LOT 5 : « Réparer » change des soldes hors transaction
    const avant = new Map(clients.map((c) => [c.id, c]));
    await consignerEcritures(corrections.map((c) => ({ col: 'clients', id: c.id, avant: avant.get(c.id), apres: { ...avant.get(c.id), ...c } })));
    // <<< LOT 5
    const lotJournal = S.writeBatch(db);
    journaliser(lotJournal, 'client.recalcul', 'clients', 'tous', { corriges: corrections.length, total: clients.length });
    await lotJournal.commit();
    return { corriges: corrections.length };
  } catch (e) {
    throw traduireErreur(e);
  }
}
