// =============================================================================
// src/core/etat-fin.js — Logique pure de la « carte résultat » (lot 22) et des chiffres d'un client (lot 16).
//
// etatFin(debut, fin, today, {termine}) → {clef, jours, urgence}
//   clef    : 'termine' | 'aujourdhui' | 'restants' | 'retard' | 'a_venir' | 'en_cours' (sans fin) | 'inconnu'
//             (+ 'a_lancer' et 'probleme' pour un sponsoring, voir etatOperation)
//   jours   : nombre de jours (restants, de retard, avant le début, depuis la commande) ou null
//   urgence : 'danger' (rouge) | 'alerte' (orange) | 'bon' (vert) | 'info' (bleu) | 'neutre' (gris)
// Jours 'AAAA-MM-JJ', bornes incluses : le dernier jour d'une campagne est « Se termine aujourd'hui ».
// Aucune exception : une valeur invalide donne un état neutre (données importées incomplètes).
//
// statsClient / requetesStatsClient : les 3 chiffres d'un client (total dépensé, sponsors créés, réclamations),
// calculés par le serveur avec count()/sum() — aucun document téléchargé (§16).
// =============================================================================
import { estProlongation, estEnPause } from './prolongation.js';
import { estJour, joursEntre } from './dates.js';
import { campagne } from './operations.js';
import { STATUTS_REALISES } from './constants.js';
import { entier } from './money.js';

export const URGENCES = Object.freeze(['danger', 'alerte', 'bon', 'info', 'neutre']);
/** Jours restants à partir desquels la fin devient « proche » (orange). */
export const JOURS_PROCHE = 2;

const etat = (clef, jours = null, urgence = 'neutre') => ({ clef, jours, urgence });

export function etatFin(debut, fin, today, { termine = false } = {}) {
  if (termine) return etat('termine');
  if (!estJour(today)) return etat('inconnu');
  if (estJour(debut) && today < debut) return etat('a_venir', joursEntre(today, debut), 'info');
  if (!estJour(fin)) return etat('en_cours', null, 'bon');
  if (today === fin) return etat('aujourdhui', 0, 'alerte');
  if (today < fin) {
    const n = joursEntre(today, fin);
    return etat('restants', n, n <= JOURS_PROCHE ? 'alerte' : 'bon');
  }
  return etat('retard', joursEntre(fin, today), 'danger');
}

/**
 * Sponsoring à date fixe : problème (rouge), terminé (gris), en attente = « À lancer » (orange le jour de la
 * commande, rouge ensuite), lancé / vérifié = campagne du jour d'exécution sur dureeJours (fin dépassée sans
 * clôture = « En retard »).
 */
export function etatOperation(op, today) {
  if (!op) return etat('inconnu');
  if (op.statut === 'probleme') return etat('probleme', null, 'danger');
  if (op.statut === 'termine') return etat('termine');
  if (estProlongation(op)) return etat('prolongation', null, 'info');
  // Campagne finie : la pause ne doit pas faire oublier de clôturer.
  if (estEnPause(op) && campagne(op, today)?.etat !== 'finie') return etat('pause', null, 'alerte');
  if (op.statut === 'en_attente') {
    if (!estJour(op.date) || !estJour(today)) return etat('a_lancer', null, 'alerte');
    const n = Math.max(0, joursEntre(op.date, today));
    return etat('a_lancer', n, n > 0 ? 'danger' : 'alerte');
  }
  const c = campagne(op, today);
  if (!c) return etatFin(null, null, today);
  return etatFin(c.debut, c.dernierJour, today);
}

/** Sponsor ouvert (D20) : sans fin = « En cours » ; arrêté et fini, clôturé ou annulé = « Terminé ». */
export function etatSponsorOuvert(so, today) {
  if (!so) return etat('inconnu');
  if (so.statut === 'cloture' || so.statut === 'annule') return etat('termine');
  const fin = estJour(so.fin) ? so.fin : null;
  if (so.statut === 'arrete' && fin && estJour(today) && fin < today) return etat('termine');
  return etatFin(so.debut, fin, today);
}

/** 1 ou 2 initiales en majuscules ('?' si vide). */
export function initiales(nom) {
  const mots = String(nom ?? '').trim().split(/\s+/).filter((m) => /[\p{L}\p{N}]/u.test(m));
  if (!mots.length) return '?';
  return mots.slice(0, 2).map((m) => Array.from(m)[0].toUpperCase()).join('');
}

/** Les 3 agrégats serveur d'un client (collection, filtres, sommes) — forme de data/pagination-curseur.totaux. */
export function requetesStatsClient(clientId) {
  const parClient = [['clientId', '==', clientId]];
  return {
    operations: { collection: 'operations', where: parClient, sommes: [] },
    realises: { collection: 'operations', where: [...parClient, ['statut', 'in', [...STATUTS_REALISES]]], sommes: ['prixDzd'] },
    reclamations: { collection: 'reclamations', where: parClient, sommes: [] },
  };
}

const positif = (x) => Math.max(0, entier(Math.round(Number(x) || 0)));

/**
 * Total dépensé = CA des sponsorings réalisés (lancé, vérifié, terminé ; jamais « problème » ni « en attente », §6.3),
 * sponsors créés = toutes ses opérations (récapitulatifs de sponsors ouverts clôturés compris), réclamations = toutes.
 */
export function statsClient({ operations, realises, reclamations, prolongations, inverses } = {}) {
  // Mois clos : la contre-passation d'un sponsoring est une vente négative (inverseCol 'operations').
  const annule = (inverses ?? []).reduce((s, v) => s + entier(v?.prixDzd), 0);
  return {
    totalDzd: positif((Number(realises?.prixDzd) || 0) + annule),
    nbSponsors: positif(entier(operations?.n) - entier(prolongations?.n)),
    nbReclamations: positif(reclamations?.n),
  };
}
