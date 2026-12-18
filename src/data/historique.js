// Lectures de l'historique des sponsorings (lecture seule). Période bornée + limite : on ne charge jamais tout.
import { repos } from './repo.js';
import { LIMITE_LECTURE } from '../core/historique.js';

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
