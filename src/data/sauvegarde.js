// Export JSON complet (§8.9), admin.
import { NOMS_COLLECTIONS, repos } from './repo.js';
import { sessionRequise } from './session.js';
import { ErreurMetier } from '../core/erreurs.js';

export async function exporterTout() {
  const s = sessionRequise();
  if (!s.estAdmin) throw new ErreurMetier('refuse');
  const noms = NOMS_COLLECTIONS.filter((n) => n !== 'imports');
  const lots = await Promise.all(noms.map((n) => repos[n].list()));
  return {
    format: 'hichem-crm',
    version: 1,
    exporteLe: Date.now(),
    collections: Object.fromEntries(noms.map((n, i) => [n, lots[i]])),
  };
}
