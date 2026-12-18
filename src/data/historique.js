// Lectures de l'historique des sponsorings (lecture seule). Période bornée + limite : on ne charge jamais tout.
import { repos } from './repo.js';
import { LIMITE_LECTURE } from '../core/historique.js';
import { fluxFirestore, totaux } from './pagination-curseur.js';

/**
 * Sponsorings dont la date est ≥ `du` ('AAAA-MM-JJ', null = tout), du plus récent au plus ancien, `limite` au plus.
 * `tronque` = true si la limite est atteinte (il en existe peut-être de plus anciens dans la période).
 * Repli sans tri serveur si l'index n'est pas disponible.
 */
export async function chargerHistorique(du, limite = LIMITE_LECTURE) {
  const where = du ? [['date', '>=', du]] : [];
  let operations;
  try {
    operations = await repos.operations.list({ where, orderBy: [['date', 'desc']], limit: limite });
  } catch {
    operations = await repos.operations.list({ where, limit: limite });
  }
  const [clients, encaissements] = await Promise.all([
    repos.clients.list(),
    repos.encaissements.list({ where, limit: limite * 4 }),
  ]);
  return { operations, clients, encaissements, tronque: operations.length >= limite };
}

// ---------------------------------------------------------------------------
// Lot 15 : lecture page par page (curseur) et totaux côté serveur.
// ---------------------------------------------------------------------------

/** Au plus 30 clients dans un filtre `in` de Firestore. Au-delà : mode borné (chargerHistorique). */
export const MAX_CLIENTS_REQUETE = 30;

/**
 * Filtres côté requête : période (date ≥ du), statut, plateforme, exécutant, clients (`in`, ≤ 30 ids).
 * Index composés : (date ↓, createdAt ↓) et (statut | plateforme | executePar | clientId, date ↓, createdAt ↓),
 * combinés par Firestore (fusion d'index) quand plusieurs filtres sont choisis.
 */
export function requeteHistorique({ du = null, statut = '', plateforme = '', executant = '', clientIds = null } = {}) {
  const where = [];
  if (du) where.push(['date', '>=', du]);
  if (statut) where.push(['statut', '==', statut]);
  if (plateforme) where.push(['plateforme', '==', plateforme]);
  if (executant) where.push(['executePar', '==', executant]);
  if (clientIds) where.push(['clientId', 'in', clientIds]);
  return where;
}

/** Sponsorings filtrés, du plus récent au plus ancien, 8 documents lus à la fois (jamais la page suivante avant le clic). */
export function fluxHistorique(filtres) {
  return fluxFirestore('operations', { where: requeteHistorique(filtres), orderBy: [['date', 'desc'], ['createdAt', 'desc']] });
}

/**
 * Totaux de l'ensemble filtré sans lire les documents : nombre, CA (hors « problème »), nombre en problème, et argent
 * encaissé sur la période (des clients filtrés si une recherche ou un filtre « dette » est actif).
 */
export async function totauxHistoriqueServeur(filtres) {
  const where = requeteHistorique(filtres);
  const vide = { n: 0, prixDzd: 0 };
  const encWhere = [];
  if (filtres.du) encWhere.push(['date', '>=', filtres.du]);
  if (filtres.clientIds) encWhere.push(['clientId', 'in', filtres.clientIds]);
  const [tous, pb, enc] = await Promise.all([
    totaux('operations', where, { sommes: ['prixDzd'] }),
    filtres.statut && filtres.statut !== 'probleme' ? vide
      : totaux('operations', filtres.statut ? where : [...where, ['statut', '==', 'probleme']], { sommes: ['prixDzd'] }),
    totaux('encaissements', encWhere, { sommes: ['montantDzd'] }),
  ]);
  return { nombre: tous.n, caDzd: tous.prixDzd - pb.prixDzd, problemes: pb.n, encaisseDzd: enc.montantDzd };
}
