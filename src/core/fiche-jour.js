// Fiche du jour simple par profil (lot 10) : les blocs validés par le dirigeant, à cocher, sans note, score ni classement.
// Logique pure. Le profil est le poste du jour (core/planning) ; les libellés sont des clés `fj.ligne.<cle>`.
import { ErreurMetier } from './erreurs.js';
import { texteBorne } from './problemes.js';

export const NOTE_MAX = 140;
/** Lignes qui acceptent un texte (« qui répond » aux messages). */
export const LIGNES_AVEC_NOTE = Object.freeze(['messages']);

const CT = 'controle';
const RC = 'relation_client';
const PROD = 'production';
/** Blocs dans l'ordre validé (1 à 10) avec les profils concernés. */
export const BLOCS = Object.freeze([
  ['comptes_pub', [CT]],
  ['rappels_clients', [RC]],
  ['messages', [RC, CT]],
  ['sponsors_veille', [CT]],
  ['retour_clients', [RC]],
  ['lancement_modification', [PROD]],   // selon la charge
  ['reverification', [CT]],             // le sponsor d'un collègue, jamais le sien
  ['story', [RC, CT]],
  ['credits', [RC]],
  ['sponsors_ouverts', [RC, CT]],
]);
export const FIN_DE_JOURNEE = Object.freeze({
  jour: Object.freeze(['fin_messages', 'fin_crm', 'fin_passation']),   // messages arrêtés à 16:00, passation avant 16:30
  soir: Object.freeze(['fin_soir']),                                   // avant 23:00
});
export const CLES_FICHE = Object.freeze([...BLOCS.map(([cle]) => cle), ...FIN_DE_JOURNEE.jour, ...FIN_DE_JOURNEE.soir]);

/** null un jour de repos ; null aussi pour l'équipe de jour sans poste (planning pas encore commencé). */
export function ficheDuJour({ jour, uid, profil = null, equipe = 'jour' } = {}) {
  if (profil === 'repos' || (profil === null && equipe === 'jour')) return null;
  if (profil !== null && ![CT, RC, PROD].includes(profil)) throw new ErreurMetier('valeur_inconnue', { champ: 'profil' });
  const fin = FIN_DE_JOURNEE[equipe];
  if (!fin) throw new ErreurMetier('valeur_inconnue', { champ: 'equipe' });
  const cles = [...BLOCS.filter(([, profils]) => profils.includes(profil)).map(([cle]) => cle), ...fin];
  return { jour, uid, profil, equipe, lignes: cles.map((cle) => ({ cle, fait: false, note: '' })) };
}

function changerLigne(fiche, cle, patch) {
  if (!fiche.lignes.some((l) => l.cle === cle)) throw new ErreurMetier('valeur_inconnue', { champ: 'cle' });
  return { ...fiche, lignes: fiche.lignes.map((l) => (l.cle === cle ? { ...l, ...patch } : l)) };
}

export const cocher = (fiche, cle, fait) => changerLigne(fiche, cle, { fait: fait === true });

export function noter(fiche, cle, texte) {
  if (!LIGNES_AVEC_NOTE.includes(cle)) throw new ErreurMetier('valeur_inconnue', { champ: 'cle' });
  return changerLigne(fiche, cle, { note: texteBorne(texte, NOTE_MAX, 'note') });
}

export const resteAFaire = (fiche) => fiche.lignes.filter((l) => !l.fait).length;
