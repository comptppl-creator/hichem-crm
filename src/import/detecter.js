// Import de l'ancien CRM — étape 1 : détection du format (docs/ARCHITECTURE.md §10.1).
// Pur. Lève ErreurMetier('import_format_inconnu' | 'import_vide') avec un message lisible en français
// dans `details.message`.
import { ErreurMetier } from '../core/erreurs.js';
import { CLES_TECHNIQUES, estObjet } from './nettoyer.js';

export const FORMATS = ['A', 'B', 'C', 'D', 'E', 'F', 'N'];

export const LIBELLES_FORMATS = {
  A: 'Sauvegarde complète de l\'ancien CRM (« Exporter sauvegarde »)',
  B: 'Sauvegarde automatique téléchargée (ancien CRM)',
  C: 'Ancienne sauvegarde « backup_sponsor_manager »',
  D: 'Ancienne sauvegarde « hichem-sponsor-backup »',
  E: 'Enregistrement de sauvegarde automatique (navigateur)',
  F: 'Export partiel pour agents (période limitée)',
  N: 'Sauvegarde du nouveau CRM',
};

function aUnTableauDeDonnees(o) {
  return estObjet(o) && (Array.isArray(o.clients) || Array.isArray(o.transactions));
}

/**
 * @param {object} obj  JSON déjà lu
 * @param {{texte?: string, nomFichier?: string}} [ctx]  texte brut (indentation) et nom du fichier (C/D)
 * @returns {{format: string, partiel: boolean, donnees: object}}
 */
export function detecterFormat(obj, { texte = '', nomFichier = '' } = {}) {
  if (!estObjet(obj)) {
    throw new ErreurMetier('import_format_inconnu', {
      message: Array.isArray(obj)
        ? 'Le fichier contient une liste, pas une sauvegarde : format non reconnu.'
        : 'Le fichier ne contient pas un objet JSON : format non reconnu.',
    });
  }
  // 1. Notre sauvegarde
  if (obj.format === 'hichem-crm') {
    if (!estObjet(obj.collections)) {
      throw new ErreurMetier('import_vide', { message: 'Sauvegarde du nouveau CRM sans aucune collection.' });
    }
    return { format: 'N', partiel: false, donnees: obj.collections };
  }
  // 2. Enregistrement IndexedDB
  if (estObjet(obj.data) && (obj.kind !== undefined || obj.counts !== undefined)) {
    if (!aUnTableauDeDonnees(obj.data)) {
      throw new ErreurMetier('import_vide', { message: 'L\'enregistrement de sauvegarde ne contient ni clients ni ventes.' });
    }
    return { format: 'E', partiel: false, donnees: obj.data };
  }
  // 3. Export partiel pour agents
  if (obj.periode !== undefined && obj._ext !== undefined) {
    if (!aUnTableauDeDonnees(obj)) {
      throw new ErreurMetier('import_vide', { message: 'L\'export partiel ne contient ni clients ni ventes.' });
    }
    return { format: 'F', partiel: true, donnees: obj };
  }
  // 4. État complet (A, C, D) ou données seules (B)
  if (aUnTableauDeDonnees(obj)) {
    const technique = CLES_TECHNIQUES.some((k) => k in obj);
    if (!technique) return { format: 'B', partiel: false, donnees: obj };
    const debut = typeof texte === 'string' ? texte.slice(0, 200) : '';
    const indente = debut.includes('\n');
    if (!indente) return { format: 'A', partiel: false, donnees: obj };
    const nom = String(nomFichier ?? '').toLowerCase();
    if (nom.includes('backup_sponsor_manager')) return { format: 'C', partiel: false, donnees: obj };
    if (nom.includes('hichem-sponsor-backup')) return { format: 'D', partiel: false, donnees: obj };
    if ('ui' in obj) return { format: 'C', partiel: false, donnees: obj };
    return { format: 'D', partiel: false, donnees: obj };
  }
  const connu = ['clients', 'transactions', 'payments', 'offers', 'globalConfig'].some((k) => k in obj);
  if (connu) {
    throw new ErreurMetier('import_vide', {
      message: 'Le fichier ressemble à une sauvegarde mais ne contient ni liste de clients ni liste de ventes.',
    });
  }
  throw new ErreurMetier('import_format_inconnu', {
    message: 'Ce fichier n\'est pas une sauvegarde reconnue (ancien CRM ou nouveau CRM).',
  });
}
