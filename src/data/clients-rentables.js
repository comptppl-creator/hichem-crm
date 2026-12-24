// Lecture de « Clients rentables » : sponsorings réalisés depuis `du` (pas tout l'historique par défaut) + clients.
import { repos } from './repo.js';

/** du = 'AAAA-MM-JJ' (début de période) ou null (depuis le début). Lecture seule. */
export async function chargerRentables(du) {
  const filtre = du ? { where: [['jourExecution', '>=', du]] } : { where: [['jourExecution', '!=', null]] };
  // Lot 4 : les « avoirs » (sponsorings contre-passés) annulent le CA ; la période est filtrée par core.
  const [operations, ventes, clients] = await Promise.all([
    repos.operations.list(filtre), repos.ventes.list({ where: [['inverseCol', '==', 'operations']] }), repos.clients.list(),
  ]);
  return { operations, ventes, clients };
}
