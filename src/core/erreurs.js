// Erreurs métier : classe + liste fermée des codes (docs/ARCHITECTURE.md §2.5, §7.17).

export const CODES = Object.freeze([
  'requis', 'montant_invalide', 'entier_attendu', 'positif_attendu', 'trop_grand', 'trop_long',
  'date_invalide', 'heure_invalide', 'mois_invalide', 'valeur_inconnue', 'executant_requis',
  'verificateur_identique', 'verificateur_requis', 'motif_requis', 'transition_interdite', 'reactivation_rembourse',
  'date_execution_requise', 'date_future', 'date_verrouillee', 'taux_invalide', 'client_introuvable',
  'operation_introuvable', 'doublon', 'refuse', 'hors_ligne', 'profil_absent', 'compte_inactif',
  'connexion_refusee', 'profil_non_cree', 'import_format_inconnu', 'import_vide', 'inconnue',
]);

export class ErreurMetier extends Error {
  /**
   * @param {string} code  code de la liste CODES (clé i18n `erreur.<code>`)
   * @param {object} [details]
   */
  constructor(code, details = {}) {
    super(code);
    this.name = 'ErreurMetier';
    this.code = code;
    this.details = details ?? {};
  }
}

export function estErreurMetier(e) {
  return e instanceof ErreurMetier;
}
