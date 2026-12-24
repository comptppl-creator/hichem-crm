// Export JSON complet (§8.9), admin.
import { NOMS_COLLECTIONS, repos, creerRepo } from './repo.js';
import { sessionRequise } from './session.js';
import { ErreurMetier } from '../core/erreurs.js';

// DÉBUT lots 9, 10 et planning
export const COLLECTIONS_LOTS = Object.freeze(['planningSemaines', 'planningFeries', 'problemes', 'rapportsMidi', 'passationsSoir', 'fichesJour']);

// Tant que leurs règles ne sont pas publiées, ces collections sont refusées : la sauvegarde du reste ne doit pas échouer,
// et le fichier dit lesquelles manquent (`nonLues`). Toute autre erreur arrête la sauvegarde.
async function lireLots() {
  const collections = {};
  const nonLues = [];
  await Promise.all(COLLECTIONS_LOTS.map(async (n) => {
    try { collections[n] = await creerRepo(n).list(); } catch (e) {
      if (e.code !== 'refuse') throw e;
      nonLues.push(n);
    }
  }));
  return { collections, nonLues };
}
// FIN lots 9, 10 et planning

export async function exporterTout() {
  const s = sessionRequise();
  if (!s.estAdmin) throw new ErreurMetier('refuse');
  const noms = NOMS_COLLECTIONS.filter((n) => n !== 'imports');
  const [lots, nouveaux] = await Promise.all([Promise.all(noms.map((n) => repos[n].list())), lireLots()]);
  return {
    format: 'hichem-crm',
    version: 1,
    exporteLe: Date.now(),
    collections: { ...Object.fromEntries(noms.map((n, i) => [n, lots[i]])), ...nouveaux.collections },
    nonLues: nouveaux.nonLues,
  };
}
