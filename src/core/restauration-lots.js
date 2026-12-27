// Restauration des données des lots 9, 10 et du planning depuis une sauvegarde JSON (docs/restauration-lots.md).
// Logique pure : transforme le fichier en écritures. `heure` : majLe à réécrire ; `auteur` : majPar à réécrire.
import { ErreurMetier } from './erreurs.js';

export const COLLECTIONS_RESTAURABLES = Object.freeze([
  'planningSemaines', 'planningHoraires', 'planningConges', 'planningFeries', 'problemes', 'rapportsMidi', 'passationsSoir', 'fichesJour',
]);
const SIGNEES = { planningSemaines: { heure: true, auteur: true }, planningHoraires: { heure: true, auteur: true }, planningConges: { heure: true, auteur: true }, planningFeries: { heure: true, auteur: true }, fichesJour: { heure: true, auteur: false } };

export function ecrituresRestauration(sauvegarde) {
  if (sauvegarde?.format !== 'hichem-crm') throw new ErreurMetier('valeur_inconnue', { champ: 'format' });
  return COLLECTIONS_RESTAURABLES.flatMap((col) => (sauvegarde.collections?.[col] ?? []).map((entree) => {
    const { id, ...reste } = entree ?? {};
    // Deux formes acceptées : { id, ...champs } (ancienne) et { id, data } (sauvegarde du lot 3).
    const champs = reste.data && typeof reste.data === 'object' && Object.keys(reste).length === 1 ? reste.data : reste;
    if (typeof id !== 'string' || !id || id.includes('/')) throw new ErreurMetier('requis', { champ: 'id', col });
    const { heure = false, auteur = false } = SIGNEES[col] ?? {};
    const data = { ...champs };
    if (heure) delete data.majLe;
    if (auteur) delete data.majPar;
    return { col, id, data, heure, auteur };
  }));
}
