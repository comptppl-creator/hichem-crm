// Fiche du jour simple par profil (lot 10) : quelques lignes à cocher, sans note, score ni classement. Logique pure.
// Le profil vient du planning (core/planning : poste du jour) ; les libellés sont des clés `fiche_jour.<cle>`.
// Les listes ci-dessous sont une PROPOSITION à valider par le dirigeant.
import { ErreurMetier } from './erreurs.js';

export const LIGNES_PAR_PROFIL = Object.freeze({
  relation_client: Object.freeze(['repondre_messages', 'relancer_dettes', 'envoyer_resultats', 'noter_problemes']),
  controle: Object.freeze(['verifier_sponsors', 'verifier_comptes_pub', 'suivre_registre', 'rapport_midi']),
  production: Object.freeze(['voir_rendez_vous', 'preparer_materiel', 'livrer_fichiers']),
});

/** null un jour de repos ou sans poste (avant la rotation). */
export function ficheDuJour({ jour, uid, profil } = {}) {
  if (profil === null || profil === undefined || profil === 'repos') return null;
  const cles = LIGNES_PAR_PROFIL[profil];
  if (!cles) throw new ErreurMetier('valeur_inconnue', { champ: 'profil' });
  return { jour, uid, profil, lignes: cles.map((cle) => ({ cle, fait: false })) };
}

export function cocher(fiche, cle, fait) {
  if (!fiche.lignes.some((l) => l.cle === cle)) throw new ErreurMetier('valeur_inconnue', { champ: 'cle' });
  return { ...fiche, lignes: fiche.lignes.map((l) => (l.cle === cle ? { cle, fait: fait === true } : l)) };
}

export const resteAFaire = (fiche) => fiche.lignes.filter((l) => !l.fait).length;
