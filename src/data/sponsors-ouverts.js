// =============================================================================
// src/data/sponsors-ouverts.js — Sponsor ouvert : écritures transactionnelles (ARCHITECTURE §7.21, §8.5, D20).
//
// Mêmes principes que metier.js : validation core, UNE transaction, journal dans la transaction, id renvoyé.
// Génération quotidienne SANS serveur : executerSponsorsOuverts() est lancée par l'application (ouverture,
// retour au premier plan si le jour a changé, écran du sponsor). Idempotence : id de ligne déterministe
// `{sponsorId}_{AAAA-MM-JJ}` + transaction (lecture des lignes absentes → précondition « n'existe pas ») + règle
// serveur « jour terminé » (heure du serveur). Deux téléphones ouverts en même temps ne facturent jamais deux fois.
//
// Une transaction par sponsor et par lot (≤ SPONSOR_OUVERT.lotJours lignes) : lignes + client (solde, par variation)
// + journal. Un seul sponsor par transaction : les règles lisent ce sponsor une fois (limite d'accès aux documents).
// =============================================================================
import { db } from './firebase.js';
import * as S from './sdk.js';
import { repos } from './repo.js';
import { lireReglages } from './reglages.js';
import { versDoc, versFirestore } from './outils.js';
import {
  contexte, transaction, exiger, appliquerSolde, lireClient, lireDoc, lireReglagesTx, idChoisi, metaCreation, metaMaj, journaliser, pageDuSponsor,
} from './metier.js';
import * as SO from '../core/sponsors-ouverts.js';
import { fusionnerReglages, VIVANTS_SPONSOR_OUVERT } from '../core/constants.js';
import { validerSponsorOuvert, validerChangementBudget, validerArret, validerOperation } from '../core/validation.js';
import { nouvelleOperation } from '../core/operations.js';
import { tauxActuel } from '../core/usd-purchases.js';
import { ajouterJours, joursEntre } from '../core/dates.js';
import { ErreurMetier, estErreurMetier } from '../core/erreurs.js';
import { champCampagne, normaliserCampagne, validerCampagne } from '../core/campagne-nom.js';
import { champPageId, normaliserPageId, pageChoisissable, validerPageSponsor } from '../core/par-page.js';
import { normaliserCiblage, validerCiblage } from '../core/ciblage.js';
import { verificationAutoSponsorOuvert } from './verifications.js';

const ref = (col, id) => S.doc(db, col, id);
const refSo = (id) => ref('sponsorsOuverts', id);
const refLigne = (sponsorId, jour) => ref('lignesSponsorOuvert', SO.idLigne(sponsorId, jour));
const depuisDe = (reglages) => reglages?.caisses?.depuis ?? null;
const lireSponsor = (tx, id) => lireDoc(tx, 'sponsorsOuverts', id, new ErreurMetier('inconnue', { col: 'sponsorsOuverts', id }));
/** Identifiant du sponsor d'une ligne `{sponsorId}_{AAAA-MM-JJ}`. */
export const sponsorDeLigne = (ligneId) => String(ligneId ?? '').slice(0, -11);

async function reglagesCourants() {
  return (await lireReglages()) ?? fusionnerReglages(null);
}
async function joursExistants(sponsorId) {
  const ls = await repos.lignesSponsorOuvert.list({ where: [['sponsorId', '==', sponsorId]] });
  return ls;
}

// ---------------------------------------------------------------------------
// Création
// ---------------------------------------------------------------------------
/**
 * Crée un sponsor ouvert (palier 0 = budget et taux client saisis, à partir du début). Le taux d'achat est figé à la
 * création (dernier achat USD, sinon réglage). Puis génère tout de suite les jours déjà terminés (début passé).
 * Renvoie l'id. Saisie : {clientId, plateforme, comptePubId?, executePar, debut, budgetUsdCents, tauxVente, note?, id?}.
 */
export async function creerSponsorOuvert(saisie) {
  const ctx = contexte();
  const s = saisie ?? {};
  const id = idChoisi(s.id, 'so');
  const achats = await repos.achatsUsd.list({ orderBy: [['date', 'desc']], limit: 20 }).catch(() => []);
  const cree = await transaction(async (tx) => {
    if ((await tx.get(refSo(id))).exists()) return false;
    const client = await lireClient(tx, s.clientId ?? '__absent__');
    if (client.archive === true) throw new ErreurMetier('valeur_inconnue', { champ: 'clientId', raison: 'client_archive' });
    const reglages = await lireReglagesTx(tx);
    const prm = SO.parametres(reglages);
    const nous = client.compteNous === true;
    const tauxVente = nous ? 0 : s.tauxVente;              // compte à nous : jamais facturé
    exiger(validerSponsorOuvert({ ...s, tauxVente }, { today: ctx.today, depuis: depuisDe(reglages), rattrapageMaxJours: prm.rattrapageMaxJours, nous }));
    const pageId = pageDuSponsor(client, s.pageId);          // D45 : ∈ client.pages, obligatoire dès 2 pages, auto s'il n'y en a qu'une
    const tauxAchat = tauxActuel(achats, reglages.tauxAchat);
    tx.set(refSo(id), versFirestore({
      clientId: client.id, clientNom: String(client.nom ?? '').slice(0, 80), plateforme: s.plateforme,
      comptePubId: s.comptePubId || null, executePar: s.executePar, enregistrePar: ctx.uid,
      debut: s.debut, fin: null, statut: 'actif',
      paliers: [{ du: s.debut, budgetUsdCents: s.budgetUsdCents, tauxVente, parUid: ctx.uid, le: ctx.now, ...(nous ? { nous: true } : {}) }],
      tauxAchat, note: typeof s.note === 'string' ? s.note : '',
      ...champCampagne(s.campagne),      // D44 : facultatif (absent si vide)
      ...champPageId(pageId),            // D45 : page du client, facultative en base (absente si vide)
      arreteLe: null, arreteJour: null, arreteParUid: null, recapOperationId: null, recap: null, clotureLe: null, clotureParUid: null,
      ...metaCreation(ctx.uid, ctx.now),
    }));
    journaliser(tx, 'sponsor_ouvert.creer', 'sponsorsOuverts', id, {
      client: client.id, budget: s.budgetUsdCents, taux: tauxVente,
      // Trace (le journal garde 5 valeurs) : taux proposé automatiquement et taux finalement saisi, quand la personne l'a changé.
      ...(Number.isFinite(s.tauxPropose) && s.tauxPropose !== s.tauxVente ? { tauxPropose: s.tauxPropose, tauxModifie: true } : {}),
      debut: s.debut, executePar: s.executePar,
    });
    return true;
  });
  if (cree) {
    await genererLignes({ sponsorId: id }).catch(() => null);
    await verificationAutoSponsorOuvert(id);          // D58 : entrée de contrôle automatique, non bloquante (jamais d'exception)
  }
  return id;
}

// ---------------------------------------------------------------------------
// Génération des lignes quotidiennes
// ---------------------------------------------------------------------------
async function genererPour(sponsor, ctx, prm, depuis) {
  const existants = new Set((await joursExistants(sponsor.id)).map((l) => l.jour));
  let crees = 0;
  for (let lot = 0; lot < prm.lotsParExecution; lot += 1) {
    const candidats = SO.joursAFacturer(sponsor, existants, ctx.today, { max: prm.lotJours, depuis });
    if (candidats.length === 0) break;
    const n = await transaction(async (tx) => {
      const sp = versDoc(await tx.get(refSo(sponsor.id)));
      if (!SO.estVivant(sp)) return 0;
      const dep = depuisDe(await lireReglagesTx(tx));
      const client = await lireClient(tx, sp.clientId);
      // Recalculés depuis le sponsor relu (fin, verrou) : seuls les jours encore facturables.
      const permis = new Set(SO.joursAFacturer(sp, new Set(), ctx.today, { max: 100_000, depuis: dep }));
      const aLire = candidats.filter((j) => permis.has(j));
      const manquants = [];
      for (const j of aLire) if (!(await tx.get(refLigne(sp.id, j))).exists()) manquants.push(j);
      if (manquants.length === 0) return 0;
      const lignes = manquants.map((j) => SO.ligneQuotidienne(sp, j, { uid: ctx.uid, now: ctx.now }));
      let total = 0;
      for (const l of lignes) { tx.set(refLigne(sp.id, l.jour), versFirestore(l)); total += l.dzd; }
      appliquerSolde(tx, client, total, ctx);
      journaliser(tx, 'sponsor_ouvert.lignes', 'sponsorsOuverts', sp.id, {
        client: sp.clientId, n: lignes.length, du: manquants[0], au: manquants[manquants.length - 1], dzd: total,
      });
      return lignes.length;
    });
    for (const j of candidats) existants.add(j);
    crees += n;
    if (candidats.length < prm.lotJours) break;
  }
  return crees;
}

/**
 * Crée les lignes manquantes (jours terminés) de tous les sponsors vivants, ou d'un seul (`sponsorId`).
 * Erreurs isolées par sponsor : {crees, sponsors, erreurs: [{id, code}]}.
 */
export async function genererLignes({ sponsorId = null } = {}) {
  const ctx = contexte();
  const reglages = await reglagesCourants();
  const prm = SO.parametres(reglages);
  const depuis = depuisDe(reglages);
  const sponsors = sponsorId
    ? [await repos.sponsorsOuverts.get(sponsorId)].filter(Boolean)
    : await repos.sponsorsOuverts.list({ where: [['statut', 'in', VIVANTS_SPONSOR_OUVERT]] });
  const r = { crees: 0, sponsors: 0, erreurs: [] };
  for (const s of sponsors.filter(SO.estVivant)) {
    try {
      const n = await genererPour(s, ctx, prm, depuis);
      r.crees += n;
      if (n) r.sponsors += 1;
    } catch (e) {
      r.erreurs.push({ id: s.id, code: estErreurMetier(e) ? e.code : 'inconnue' });
    }
  }
  return r;
}

// ---------------------------------------------------------------------------
// Confirmation de la dépense réelle
// ---------------------------------------------------------------------------
/** Confirme des lignes ([{ligneId, usdCents}]) : une transaction par sponsor (lignes + client + journal). */
export async function confirmerLignes(liste) {
  const ctx = contexte();
  const items = Array.isArray(liste) ? liste.filter((x) => x && typeof x.ligneId === 'string') : [];
  if (items.length === 0) throw new ErreurMetier('requis', { champ: 'lignes' });
  for (const x of items) {
    if (!Number.isSafeInteger(x.usdCents)) throw new ErreurMetier('montant_invalide', { champ: 'usdCents', ligneId: x.ligneId });
    if (x.usdCents < 0) throw new ErreurMetier('positif_attendu', { champ: 'usdCents', ligneId: x.ligneId });
  }
  const parSponsor = new Map();
  for (const x of items) {
    const sid = sponsorDeLigne(x.ligneId);
    parSponsor.set(sid, [...(parSponsor.get(sid) ?? []), x]);
  }
  let confirmees = 0;
  let deltaDzd = 0;
  for (const [sid, groupe] of parSponsor) {
    const r = await transaction(async (tx) => {
      const sp = await lireSponsor(tx, sid);
      if (!SO.estVivant(sp)) throw new ErreurMetier('transition_interdite', { champ: 'statut', statut: sp.statut });
      const lignes = [];
      for (const x of groupe) lignes.push(await lireDoc(tx, 'lignesSponsorOuvert', x.ligneId));
      const client = await lireClient(tx, sp.clientId);
      let delta = 0;
      groupe.forEach((x, i) => {
        const { patch, deltaDzd: d } = SO.confirmationLigne(lignes[i], x.usdCents, { uid: ctx.uid, now: ctx.now });
        tx.update(ref('lignesSponsorOuvert', x.ligneId), patch);
        delta += d;
      });
      appliquerSolde(tx, client, delta, ctx);
      journaliser(tx, 'sponsor_ouvert.confirmer', 'sponsorsOuverts', sid, { client: sp.clientId, n: groupe.length, delta });
      return { n: groupe.length, delta };
    });
    confirmees += r.n;
    deltaDzd += r.delta;
  }
  return { confirmees, deltaDzd };
}

export const confirmerLigne = (ligneId, usdCents) => confirmerLignes([{ ligneId, usdCents }]);

// ---------------------------------------------------------------------------
// Budget, arrêt, reprise, annulation
// ---------------------------------------------------------------------------
/**
 * Ajoute un palier (budget, et taux pour l'admin) à partir d'aujourd'hui ou de demain (défaut). Les lignes déjà créées
 * ne changent jamais. Taux par défaut : celui du DERNIER palier (règle `tauxInchange`).
 */
export async function changerBudget(id, { budgetUsdCents, tauxVente = null, du } = {}) {
  const ctx = contexte();
  return transaction(async (tx) => {
    const sp = await lireSponsor(tx, id);
    const jour = du ?? ajouterJours(ctx.today, 1);
    exiger(validerChangementBudget({ budgetUsdCents, tauxVente, du: jour }, { today: ctx.today, sponsor: sp, estAdmin: ctx.s.estAdmin }));
    const paliers = Array.isArray(sp.paliers) ? sp.paliers : [];
    if (paliers.length >= 100) throw new ErreurMetier('trop_grand', { champ: 'paliers' });
    const taux = tauxVente ?? paliers[paliers.length - 1]?.tauxVente;
    const nouveau = { du: jour, budgetUsdCents, tauxVente: taux, parUid: ctx.uid, le: ctx.now, ...(taux === 0 ? { nous: true } : {}) };
    tx.update(refSo(id), versFirestore({ paliers: [...paliers, nouveau], ...metaMaj(ctx.uid, ctx.now) }));
    journaliser(tx, 'sponsor_ouvert.budget', 'sponsorsOuverts', id, { du: jour, budget: budgetUsdCents, taux });
  });
}

/** Aperçu (rien n'est écrit) du changement de taux : voir core/sponsors-ouverts.planTaux. */
export async function apercuTaux(id, { tauxVente, portee }) {
  const ctx = contexte();
  const reglages = await reglagesCourants();
  const [sponsor, lignes] = await Promise.all([repos.sponsorsOuverts.get(id), joursExistants(id)]);
  return SO.planTaux(sponsor, lignes, { tauxVente, portee, today: ctx.today, depuis: depuisDe(reglages), verrou: reglages.verrouCompta ?? null, uid: ctx.uid, now: ctx.now });
}

/**
 * Change le taux client (dirigeant et équipe). `portee` 'avenir' : palier à partir de demain. 'tout' : paliers et lignes des mois
 * ouverts, et la dette du client suit (les encaissements ne bougent pas). Les jours terminés manquants sont facturés avant.
 */
export async function changerTaux(id, { tauxVente, portee }) {
  const ctx = contexte();
  await genererLignes({ sponsorId: id });
  const ids = (await joursExistants(id)).map((l) => l.id);
  if (ids.length > 400) throw new ErreurMetier('trop_grand', { champ: 'lignes', n: ids.length }); // une seule transaction
  return transaction(async (tx) => {
    const sp = await lireSponsor(tx, id);
    const reglages = await lireReglagesTx(tx);
    const lignes = [];
    for (const lid of ids) lignes.push(await lireDoc(tx, 'lignesSponsorOuvert', lid));
    const client = await lireClient(tx, sp.clientId);
    const plan = SO.planTaux(sp, lignes, { tauxVente, portee, today: ctx.today, depuis: depuisDe(reglages), verrou: reglages.verrouCompta ?? null, uid: ctx.uid, now: ctx.now });
    for (const l of plan.lignes) tx.update(ref('lignesSponsorOuvert', l.id), { tauxVente: l.tauxVente, dzd: l.dzd, ...metaMaj(ctx.uid, ctx.now) });
    tx.update(refSo(id), versFirestore({ paliers: plan.paliers, ...metaMaj(ctx.uid, ctx.now) }));
    if (plan.delta) appliquerSolde(tx, client, plan.delta, ctx);
    journaliser(tx, 'sponsor_ouvert.taux', 'sponsorsOuverts', id, {
      client: sp.clientId, portee, ancien: plan.ancienTaux, taux: tauxVente, du: plan.du, n: plan.lignes.length,
      avantDzd: plan.avantDzd, apresDzd: plan.apresDzd, delta: plan.delta, joursClos: plan.nbClos,
    });
    return plan;
  });
}

/**
 * Arrête le sponsor : `fin` = dernier jour facturé (≤ aujourd'hui, ≥ début, ≥ dernière ligne existante). Les lignes
 * jusqu'à `fin` seront encore créées si elles manquent ; clôture automatique 7 jours après l'arrêt.
 */
export async function arreter(id, fin) {
  const ctx = contexte();
  await transaction(async (tx) => {
    const sp = await lireSponsor(tx, id);
    exiger(validerArret({ fin }, { today: ctx.today, sponsor: sp }));
    // Aucune ligne après `fin` (sinon elle compterait dans la dette sans entrer dans le récapitulatif).
    const hier = ajouterJours(ctx.today, -1);
    let n = 0;
    for (let j = ajouterJours(fin, 1); j <= hier && n < SO.parametres(null).maxJoursCloture; j = ajouterJours(j, 1), n += 1) {
      if ((await tx.get(refLigne(id, j))).exists()) throw new ErreurMetier('date_invalide', { champ: 'fin', min: j });
    }
    tx.update(refSo(id), {
      statut: 'arrete', fin, arreteLe: ctx.now, arreteJour: ctx.today, arreteParUid: ctx.uid, ...metaMaj(ctx.uid, ctx.now),
    });
    journaliser(tx, 'sponsor_ouvert.arreter', 'sponsorsOuverts', id, { fin, client: sp.clientId });
  });
  await genererLignes({ sponsorId: id }).catch(() => null);
}

/**
 * D44 — « Nom de la campagne » d'un sponsor ouvert : modifiable À TOUT MOMENT (actif, arrêté, clôturé, annulé), équipe et admin.
 * N'écrit QUE `campagne` : ne rouvre rien, ne touche ni budget, ni taux, ni lignes, ni opération récapitulative, aucune écriture
 * d'argent (règles : chemin léger). '' = effacer.
 */
export async function nommerCampagneSponsorOuvert(id, valeur) {
  const ctx = contexte();
  exiger(validerCampagne(valeur));
  const campagne = normaliserCampagne(valeur);
  return transaction(async (tx) => {
    const sp = await lireSponsor(tx, id);
    if (normaliserCampagne(sp.campagne) === campagne) return false;
    tx.update(refSo(id), { campagne, ...metaMaj(ctx.uid, ctx.now) });
    journaliser(tx, 'sponsor_ouvert.campagne', 'sponsorsOuverts', id, { client: sp.clientId, campagne });
    return true;
  });
}

/** Ciblage attendu d'un sponsor ouvert (facultatif, tous états) : n'écrit QUE `ciblageAttendu` (+ updatedAt/By). null = effacer. */
export async function cibler(id, ciblage) {
  const ctx = contexte();
  const c = ciblage === null ? null : normaliserCiblage(ciblage);
  if (c) exiger(validerCiblage(c));
  return transaction(async (tx) => {
    const sp = await lireSponsor(tx, id);
    tx.update(refSo(id), versFirestore({ ciblageAttendu: c, ...metaMaj(ctx.uid, ctx.now) }));
    journaliser(tx, 'sponsor_ouvert.ciblage', 'sponsorsOuverts', id, { client: sp.clientId });
    return true;
  });
}

/**
 * D45 — « Rattacher à une page » : pose (ou change) la page d'un sponsor ouvert, à tout moment (actif, arrêté, clôturé, annulé),
 * UN par un (ancien historique « sans page »). Écrit UNIQUEMENT `pageId` (+ updatedAt/By) et le journal ; aucune ligne, aucun
 * montant, aucune dette ne bouge. S'il est clôturé, son opération récapitulative est rattachée à la même page dans la même
 * transaction (même chemin léger : `pageId` seul), pour que l'Historique reste cohérent.
 */
export async function rattacherPageSponsorOuvert(id, pageId) {
  const ctx = contexte();
  const page = normaliserPageId(pageId);
  return transaction(async (tx) => {
    const sp = await lireSponsor(tx, id);
    const client = await lireClient(tx, sp.clientId);
    if (!page) throw new ErreurMetier('requis', { champ: 'pageId' });
    exiger(validerPageSponsor(client, page));
    const choisie = pageChoisissable(client, page).ref;
    if (normaliserPageId(sp.pageId) === choisie) return false;
    let recap = null;
    if (sp.recapOperationId) {
      const snap = await tx.get(ref('operations', sp.recapOperationId));
      if (snap.exists()) recap = sp.recapOperationId;
    }
    tx.update(refSo(id), versFirestore({ pageId: choisie, ...metaMaj(ctx.uid, ctx.now) }));
    if (recap) tx.update(ref('operations', recap), versFirestore({ pageId: choisie, ...metaMaj(ctx.uid, ctx.now) }));
    journaliser(tx, 'sponsor_ouvert.page', 'sponsorsOuverts', id, { client: sp.clientId, page: choisie, recap });
    return true;
  });
}

/** Annule l'arrêt (reprise) : les jours de fin+1 à hier seront facturés au prochain passage. */
export async function reprendre(id) {
  const ctx = contexte();
  await transaction(async (tx) => {
    const sp = await lireSponsor(tx, id);
    if (sp.statut !== 'arrete') throw new ErreurMetier('transition_interdite', { champ: 'statut', statut: sp.statut });
    tx.update(refSo(id), { statut: 'actif', fin: null, arreteLe: null, arreteJour: null, arreteParUid: null, ...metaMaj(ctx.uid, ctx.now) });
    journaliser(tx, 'sponsor_ouvert.reprendre', 'sponsorsOuverts', id, { ancienneFin: sp.fin ?? null });
  });
  await genererLignes({ sponsorId: id }).catch(() => null);
  await verificationAutoSponsorOuvert(id);              // D58 : reprise = nouvelle entrée de contrôle si la précédente est jugée
}

/** Annule un sponsor créé par erreur : seulement s'il n'a AUCUNE ligne. */
export async function annuler(id) {
  const ctx = contexte();
  const lignes = await joursExistants(id);
  if (lignes.length) throw new ErreurMetier('transition_interdite', { champ: 'statut', raison: 'lignes', n: lignes.length });
  await transaction(async (tx) => {
    const sp = await lireSponsor(tx, id);
    if (sp.statut !== 'actif') throw new ErreurMetier('transition_interdite', { champ: 'statut', statut: sp.statut });
    if ((await tx.get(refLigne(id, sp.debut))).exists()) throw new ErreurMetier('transition_interdite', { champ: 'statut', raison: 'lignes' });
    tx.update(refSo(id), { statut: 'annule', ...metaMaj(ctx.uid, ctx.now) });
    journaliser(tx, 'sponsor_ouvert.annuler', 'sponsorsOuverts', id, { client: sp.clientId });
  });
}

// ---------------------------------------------------------------------------
// Clôture (J + délai après l'arrêt)
// ---------------------------------------------------------------------------
async function cloturerUn(sponsor, ctx) {
  // Garde-fou : une ligne APRÈS la fin compterait dans la dette sans entrer dans le récapitulatif → on suspend.
  const toutes = await joursExistants(sponsor.id);
  const apres = toutes.filter((l) => l.jour > sponsor.fin);
  if (apres.length) throw new ErreurMetier('date_invalide', { champ: 'fin', apres: apres.length });
  return transaction(async (tx) => {
    const sp = await lireSponsor(tx, sponsor.id);
    if (sp.statut !== 'arrete') return false;                             // déjà clôturé par une autre session
    const opId = SO.idOperationRecap(sp.id);
    const opSnap = await tx.get(ref('operations', opId));
    const reglages = await lireReglagesTx(tx);
    const depuis = depuisDe(reglages);
    let recap;
    let recapOperationId = null;
    if (opSnap.exists()) {
      // Reprise après panne : l'opération existe déjà, on pose seulement l'état clôturé (même total).
      const op = versDoc(opSnap);
      recap = { du: sp.debut, au: sp.fin, nbJours: 0, nbEstimes: 0, totalUsdCents: op.budgetUsdCents ?? 0, totalDzd: op.prixDzd ?? 0, jourRecap: op.jourExecution ?? ctx.today };
      recapOperationId = opId;
    } else {
      const maxJours = SO.parametres(reglages).maxJoursCloture;
      if (joursEntre(sp.debut, sp.fin) + 1 > maxJours) throw new ErreurMetier('trop_grand', { champ: 'fin', maxJours });
      const lignes = [];
      for (let j = sp.debut; j <= sp.fin; j = ajouterJours(j, 1)) {
        const snap = await tx.get(refLigne(sp.id, j));
        if (snap.exists()) lignes.push(versDoc(snap));
      }
      const client = await lireClient(tx, sp.clientId);
      const r = SO.recapCloture({ ...sp, clientNom: client.nom ?? sp.clientNom }, lignes, { depuis, verrou: reglages.verrouCompta ?? null, today: ctx.today, now: ctx.now });
      recap = r.recap;
      if (r.saisieOperation) {
        const { id: _id, ...saisie } = r.saisieOperation;
        exiger(validerOperation(saisie, { today: ctx.today, now: ctx.now, depuis }));
        const op = nouvelleOperation(saisie, { uid: ctx.uid, now: ctx.now, today: ctx.today });
        const somme = lignes.reduce((t, l) => t + (Number.isSafeInteger(l.dzd) ? l.dzd : 0), 0);
        if (op.prixDzd !== somme || op.prixDzd !== recap.totalDzd) throw new ErreurMetier('inconnue', { raison: 'ecart_cloture', prix: op.prixDzd, somme });
        tx.set(ref('operations', opId), versFirestore(op));
        recapOperationId = opId;
      }
    }
    // Pas d'écriture client : la dette ne bouge pas (les lignes cessent de compter, l'opération prend le relais).
    tx.update(refSo(sp.id), versFirestore({
      statut: 'cloture', recapOperationId, recap, clotureLe: ctx.now, clotureParUid: ctx.uid, ...metaMaj(ctx.uid, ctx.now),
    }));
    journaliser(tx, 'sponsor_ouvert.cloturer', 'sponsorsOuverts', sp.id, {
      client: sp.clientId, jours: recap.nbJours, dzd: recap.totalDzd, usdCents: recap.totalUsdCents, operation: recapOperationId,
    });
    return true;
  });
}

/** Clôture les sponsors arrêtés dont le délai est écoulé. {clotures, suspendus: [{id, code}]}. */
export async function cloturerDus({ sponsorId = null } = {}) {
  const ctx = contexte();
  // La clôture écrit l'opération récapitulative : réservée à l'admin (règles). L'équipe n'essaie pas.
  if (!ctx.s.estAdmin) return { clotures: 0, suspendus: [] };
  const reglages = await reglagesCourants();
  const sponsors = sponsorId
    ? [await repos.sponsorsOuverts.get(sponsorId)].filter(Boolean)
    : await repos.sponsorsOuverts.list({ where: [['statut', '==', 'arrete']] });
  const r = { clotures: 0, suspendus: [] };
  for (const s of sponsors) {
    const jour = SO.jourCloture(s, reglages);
    if (!jour || ctx.today < jour) continue;
    try {
      if (await cloturerUn(s, ctx)) r.clotures += 1;
    } catch (e) {
      r.suspendus.push({ id: s.id, code: estErreurMetier(e) ? e.code : 'inconnue' });
    }
  }
  return r;
}

// ---------------------------------------------------------------------------
// Exécution complète (déclencheur de l'application)
// ---------------------------------------------------------------------------
let enCours = null;
let dernierJourExecute = null;

/** Jour (Alger) de la dernière exécution réussie dans cet onglet (null au départ). */
export const dernierJour = () => dernierJourExecute;

/**
 * Génère les lignes manquantes puis clôture les sponsors dus. Une seule exécution à la fois par onglet (les appels
 * concurrents reçoivent la même promesse). Ne lève jamais : {crees, clotures, erreurs, suspendus}.
 */
export function executerSponsorsOuverts() {
  if (enCours) return enCours;
  enCours = (async () => {
    try {
      const g = await genererLignes();
      const c = await cloturerDus();
      dernierJourExecute = contexte().today;
      return { crees: g.crees, clotures: c.clotures, erreurs: g.erreurs, suspendus: c.suspendus };
    } catch (e) {
      return { crees: 0, clotures: 0, erreurs: [{ id: null, code: estErreurMetier(e) ? e.code : 'inconnue' }], suspendus: [] };
    } finally {
      enCours = null;
    }
  })();
  return enCours;
}
