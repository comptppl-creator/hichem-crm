// =============================================================================
// src/data/propositions.js — File « À valider par moi » (admin) des propositions du compte assistant (lot 24, D27)
// et projection paie / congés pour l'assistant (`paieAssistant`).
//
// VALIDER = (1) la vraie écriture par la logique EXISTANTE de data/metier.js (enregistrerDepense, payerSalaire,
// enregistrerEncaissement, enregistrerOperation), sous le MÊME id que la proposition (idempotent : rejouer ne double
// rien) ; puis (2) une transaction : proposition → `validee` (refId, valideePar, valideeLe serveur) + audit
// `{id}_validation` + compteur −1. Si (2) échoue, la proposition reste « à valider » et un nouveau clic termine
// sans rien doubler (les règles refusent alors un « Refuser » : la vraie écriture existe).
// REFUSER = une transaction : `refusee` + motif + audit `{id}_refus` + compteur −1 (refusé si la vraie écriture existe).
// Aucune suppression. Lectures bornées, sans index composé.
// =============================================================================
import { db } from './firebase.js';
import * as S from './sdk.js';
import { sessionRequise } from './session.js';
import { ErreurMetier } from '../core/erreurs.js';
import { traduireErreur, versDoc } from './outils.js';
import * as metier from './metier.js';
import { lireReglages } from './reglages.js';
import { repos } from './repo.js';
import {
  COLLECTION_CIBLE, MAX_ATTENTE, saisieDeValidation, motifRefusValide, compteurApresDecision, entreeAudit, projectionPaie,
  validerProjectionPaie, dateVerrouilleeAchat, idCible,
} from '../core/propositions.js';
import { achatParReference } from '../core/usd-purchases.js';
import { soldeConges } from '../core/rh.js';

// >>> LOT 5 : journal des modifications
import { transactionSuivie } from './journal-modifs.js';
// <<< LOT 5

export const COL = 'propositionsAssistant';
export const MAX_HISTORIQUE = 50;
const refCompteur = () => S.doc(db, 'compteursAssistant', 'propositions');
const refProp = (id) => S.doc(db, COL, id);
const refAudit = (id) => S.doc(db, 'auditAssistant', id);

function exigerAdmin() {
  const s = sessionRequise();
  if (!s.estAdmin) throw new ErreurMetier('refuse', { raison: 'admin_requis' });
  return s;
}

/** En attente (≤ 200, égalité seule) + 50 plus récentes toutes confondues (tri sur un seul champ) + compteur. */
export async function chargerPropositions() {
  exigerAdmin();
  try {
    const [attente, recentes, cpt] = await Promise.all([
      S.getDocs(S.query(S.collection(db, COL), S.where('statut', '==', 'a_valider'), S.limit(MAX_ATTENTE))),
      S.getDocs(S.query(S.collection(db, COL), S.orderBy('creeLe', 'desc'), S.limit(MAX_HISTORIQUE))),
      S.getDoc(refCompteur()),
    ]);
    const parId = new Map();
    for (const d of [...attente.docs, ...recentes.docs]) parId.set(d.id, versDoc(d));
    return { propositions: [...parId.values()], compteur: cpt.exists() ? (cpt.data().n ?? 0) : 0, nbAttente: attente.size };
  } catch (e) { throw traduireErreur(e); }
}

/** Nombre de propositions en attente (aggrégat count, 1 lecture facturée) ; null si illisible (règles non publiées). */
export async function compterEnAttente() {
  try {
    const r = await S.getAggregateFromServer(S.query(S.collection(db, COL), S.where('statut', '==', 'a_valider')), { n: S.count() });
    return r.data().n;
  } catch { return null; }
}

/** Recale le compteur sur le nombre réel de propositions en attente (admin, si différent). */
export async function recalerCompteur(nReel) {
  exigerAdmin();
  try {
    await S.runTransaction(db, async (tx) => {
      const snap = await tx.get(refCompteur());
      const n = snap.exists() ? snap.data().n : null;
      if (n === nReel) return;
      tx.set(refCompteur(), { n: nReel, dernier: snap.exists() ? snap.data().dernier : 'pa_recalage' });
    });
  } catch (e) { throw traduireErreur(e); }
}

async function decider(prop, construire) {
  const s = exigerAdmin();
  try {
    return await transactionSuivie(async (tx) => {   // LOT 5 : + journal
      const snap = await tx.get(refProp(prop.id));
      if (!snap.exists()) throw new ErreurMetier('inconnue', { id: prop.id });
      const lu = snap.data();
      if (lu.statut !== 'a_valider') return lu.statut;     // déjà décidée (autre téléphone) : rien à refaire
      const cible = await tx.get(S.doc(db, COLLECTION_CIBLE[lu.type], prop.id));
      const cpt = await tx.get(refCompteur());
      const { patch, audit } = construire(lu, cible.exists(), s.uid);
      tx.update(refProp(prop.id), patch);
      tx.set(refAudit(audit.id), { ...audit.doc, le: S.serverTimestamp() });
      tx.set(refCompteur(), {
        n: compteurApresDecision(cpt.exists() ? cpt.data().n : 0),
        dernier: cpt.exists() ? cpt.data().dernier : prop.id,
      });
      return patch.statut;
    });
  } catch (e) { throw traduireErreur(e); }
}

/**
 * Valide : crée la vraie écriture par la logique existante (même id), puis marque la proposition « validée ».
 * `clientId` : client choisi par l'admin quand la proposition n'en désigne pas un existant.
 */
export async function validerPropositionAssistant(prop, { clientId = null, caisseDzd = null } = {}) {
  exigerAdmin();
  if (prop.type === 'client_pages') return validerPagesClient(prop);
  const reglages = prop.type === 'sponsor' || prop.type === 'achat_usd' ? await lireReglages() : null;
  if (prop.type === 'achat_usd') await controlesAchat(prop, reglages);
  let appel;
  try { appel = saisieDeValidation(prop, { reglages, clientId, caisseDzd }); } catch (e) {
    const champ = e.message === 'caisse_requise' ? 'caisseDzd' : 'clientId';
    throw new ErreurMetier(e.message === 'client_requis' ? 'client_introuvable' : 'valeur_inconnue', { champ });
  }
  // D45 : la page d'un sponsor proposé est facultative (l'assistante ne la connaît pas toujours) ; si elle est donnée, elle doit
  // appartenir à client.pages (sinon la validation est refusée : valider d'abord la proposition « Page du client »).
  await metier[appel.fonction](appel.fonction === 'enregistrerOperation' ? { ...appel.saisie, pageFacultative: true } : appel.saisie);
  return decider(prop, (lu, existe, uid) => {
    if (!existe) throw new ErreurMetier('inconnue', { raison: 'ecriture_absente' });
    return {
      patch: { statut: 'validee', refId: prop.id, refCollection: COLLECTION_CIBLE[lu.type], valideePar: uid, valideeLe: S.serverTimestamp() },
      audit: entreeAudit({ action: 'validation', propositionId: prop.id, type: lu.type, uid }),
    };
  });
}

/**
 * D38 — `client_pages` : UNE transaction écrit la page dans `clients/{clientId}.pages` (ajout ou mise à jour, anti-doublon par
 * plateforme + pageId, appliqué sur le client LU dans la transaction), marque la proposition « validée » (refId = clientId),
 * pose l'audit et décrémente le compteur. Tout ou rien : si la page est déjà présente / introuvable / hors limite, rien n'est écrit
 * et la proposition reste « à valider » (l'admin la refuse avec un motif). Aucune suppression.
 */
async function validerPagesClient(prop) {
  const s = exigerAdmin();
  const { now } = metier.contexte();
  try {
    return await transactionSuivie(async (tx) => {   // LOT 5 : + journal
      const snap = await tx.get(refProp(prop.id));
      if (!snap.exists()) throw new ErreurMetier('inconnue', { id: prop.id });
      const lu = snap.data();
      if (lu.statut !== 'a_valider') return lu.statut;
      const clientId = idCible({ type: 'client_pages', payload: lu.payload });
      const cSnap = await tx.get(S.doc(db, 'clients', clientId));
      if (!cSnap.exists()) throw new ErreurMetier('client_introuvable', { id: clientId });
      const cpt = await tx.get(refCompteur());
      metier.appliquerPageSurClient(tx, versDoc(cSnap), { action: lu.payload.action, page: lu.payload.page }, { uid: s.uid, now });
      tx.update(refProp(prop.id), { statut: 'validee', refId: clientId, refCollection: 'clients', valideePar: s.uid, valideeLe: S.serverTimestamp() });
      const audit = entreeAudit({ action: 'validation', propositionId: prop.id, type: 'client_pages', uid: s.uid, refId: clientId });
      tx.set(refAudit(audit.id), { ...audit.doc, le: S.serverTimestamp() });
      tx.set(refCompteur(), {
        n: compteurApresDecision(cpt.exists() ? cpt.data().n : 0),
        dernier: cpt.exists() ? cpt.data().dernier : prop.id,
      });
      return 'validee';
    });
  } catch (e) { throw traduireErreur(e); }
}

/** Clients concernés par un lot de propositions `client_pages` (lecture ciblée par id, ≤ 200 propositions). */
export async function lireClientsDesPages(clientIds) {
  exigerAdmin();
  try {
    const ids = [...new Set(clientIds ?? [])].filter((x) => typeof x === 'string' && x);
    const snaps = await Promise.all(ids.map((id) => S.getDoc(S.doc(db, 'clients', id))));
    return snaps.filter((x) => x.exists()).map(versDoc);
  } catch (e) { throw traduireErreur(e); }
}

/**
 * Achat USD : deux contrôles AVANT toute écriture, sans rien contourner.
 *  - verrou de date (`caisses.depuis`) : une date antérieure est refusée (`date_verrouillee`) ; la proposition reste « à valider »,
 *    l'admin décide (refuser, ou refaire le départ des caisses plus tôt) ;
 *  - anti-doublon par référence : un achat de même `reference` existant (autre que celui de cette proposition) → `doublon`.
 */
async function controlesAchat(prop, reglages) {
  if (dateVerrouilleeAchat(prop.payload?.date, reglages?.caisses?.depuis ?? null)) {
    throw new ErreurMetier('date_verrouillee', { champ: 'date', depuis: reglages.caisses.depuis });
  }
  const memes = await repos.achatsUsd.list({ where: [['reference', '==', prop.payload?.reference]] });
  const autre = achatParReference(memes, prop.payload?.reference, prop.id);
  if (autre) throw new ErreurMetier('doublon', { champ: 'reference', raison: 'reference', achatId: autre.id });
}

/** Achats USD déjà enregistrés portant une référence, pour planifier un lot (lecture, ≤ 500). */
export async function lireReferencesAchats() {
  exigerAdmin();
  try { return await repos.achatsUsd.list({ where: [['reference', '>', '']], limit: 500 }); } catch (e) { throw traduireErreur(e); }
}

/** Refuse avec un motif (1..300). Refusé si la vraie écriture existe déjà (validation interrompue : valider à nouveau). */
export async function refuserPropositionAssistant(prop, motif) {
  exigerAdmin();
  const m = motifRefusValide(motif);
  if (!m) throw new ErreurMetier('requis', { champ: 'motif' });
  return decider(prop, (lu, existe, uid) => {
    if (existe) throw new ErreurMetier('doublon', { champ: 'motif', raison: 'deja_enregistree' });
    return {
      patch: { statut: 'refusee', motifRefus: m, refuseePar: uid, refuseeLe: S.serverTimestamp() },
      audit: entreeAudit({ action: 'refus', propositionId: prop.id, type: lu.type, uid, motif: m }),
    };
  });
}

/** Journal d'audit d'une proposition (admin) : ≤ 3 entrées lues par id déterministe. */
export async function lireAudit(propositionId) {
  exigerAdmin();
  try {
    const snaps = await Promise.all(['creation', 'validation', 'refus'].map((a) => S.getDoc(refAudit(`${propositionId}_${a}`))));
    return snaps.filter((s) => s.exists()).map(versDoc);
  } catch (e) { throw traduireErreur(e); }
}

// -----------------------------------------------------------------------------
// Projection paie / congés (`paieAssistant/{employeId}`) — admin seulement
// -----------------------------------------------------------------------------
/** Documents publiés (admin ; ≤ 100). */
export async function lireProjectionPaie() {
  exigerAdmin();
  try {
    const snap = await S.getDocs(S.query(S.collection(db, 'paieAssistant'), S.limit(100)));
    return snap.docs.map(versDoc);
  } catch (e) { throw traduireErreur(e); }
}

/**
 * Publie pour l'assistant le net, le payé et le reste du mois (fiches déjà calculées par l'écran Paie) et le solde de
 * congés de l'année (dossiersRh + conges, lus ici par l'admin). Remplace la projection : les employés absents sont retirés.
 */
export async function publierProjectionPaie({ mois, fiches, employes }) {
  const s = exigerAdmin();
  const annee = String(mois).slice(0, 4);
  try {
    const [dossiers, conges, existants] = await Promise.all([
      S.getDocs(S.collection(db, 'dossiersRh')),
      S.getDocs(S.query(S.collection(db, 'conges'), S.where('du', '>=', `${annee}-01-01`), S.where('du', '<=', `${annee}-12-31`), S.limit(1000))),
      S.getDocs(S.query(S.collection(db, 'paieAssistant'), S.limit(100))),
    ]);
    const dossierDe = new Map(dossiers.docs.map((d) => [d.id, d.data()]));
    const lesConges = conges.docs.map((d) => d.data());
    const b = S.writeBatch(db);
    const gardes = new Set();
    for (const f of fiches ?? []) {
      const employe = (employes ?? []).find((e) => e.id === f.employeId);
      if (!employe) continue;
      const doc = projectionPaie({ employe, fiche: f, mois, solde: soldeConges(dossierDe.get(employe.id), lesConges, employe.id, annee) });
      const v = validerProjectionPaie(employe.id, doc);
      if (!v.ok) throw new ErreurMetier(v.erreurs[0].code, { champ: v.erreurs[0].champ });
      b.set(S.doc(db, 'paieAssistant', employe.id), { ...doc, publieLe: S.serverTimestamp(), publiePar: s.uid });
      gardes.add(employe.id);
    }
    for (const d of existants.docs) if (!gardes.has(d.id)) b.delete(d.ref);
    await b.commit();
    return gardes.size;
  } catch (e) { throw traduireErreur(e); }
}

/** Retire toute la projection (l'assistant ne voit plus rien de la paie). */
export async function retirerProjectionPaie() {
  exigerAdmin();
  try {
    const existants = await S.getDocs(S.query(S.collection(db, 'paieAssistant'), S.limit(100)));
    const b = S.writeBatch(db);
    for (const d of existants.docs) b.delete(d.ref);
    await b.commit();
    return existants.size;
  } catch (e) { throw traduireErreur(e); }
}
