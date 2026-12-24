// Rapport de mi-journée (15:00) et passation jour → soir (lot 9). Logique pure : uid seulement, heure en paramètre.
// Distinct de la passation 16h-16h30 des services (core/services.js), qui porte sur la caisse : ici, aucun argent.
import { heureDe, jourDe } from './dates.js';
import { ErreurMetier } from './erreurs.js';
import { TEXTE_MAX, estOuvert, exigerUid, resumeRegistre, texteBorne } from './problemes.js';

export const HEURE_MI_JOURNEE = '15:00';

/** 'fait' | 'avant' | 'a_faire'. */
export function etatRapportMidi(now, dejaEnvoye) {
  if (dejaEnvoye) return 'fait';
  return heureDe(now) < HEURE_MI_JOURNEE ? 'avant' : 'a_faire';
}

export function preparerRapportMidi({ uid, now, fait, reste = '', problemes = [] } = {}) {
  exigerUid(uid);
  return {
    jour: jourDe(now),
    uid,
    fait: texteBorne(fait, TEXTE_MAX, 'fait', { requis: true }),
    reste: texteBorne(reste, TEXTE_MAX, 'reste'),
    registre: resumeRegistre(problemes, now),
    creeLe: now,
  };
}

/** `problemes` = le registre : les identifiants des problèmes non résolus sont transmis. */
export function preparerPassationSoir({ deUid, versUid, now, notes = '', problemes = [] } = {}) {
  exigerUid(deUid, 'deUid');
  exigerUid(versUid, 'versUid');
  if (deUid === versUid) throw new ErreurMetier('doublon', { champ: 'versUid' });
  return {
    jour: jourDe(now),
    deUid,
    versUid,
    notes: texteBorne(notes, TEXTE_MAX, 'notes'),
    problemeIds: problemes.filter(estOuvert).map((p) => p.id),
    creeLe: now,
    confirmeeLe: null,
  };
}

export function confirmerPassationSoir(passation, { uid, now } = {}) {
  if (uid !== passation.versUid || passation.confirmeeLe !== null) throw new ErreurMetier('refuse');
  return { ...passation, confirmeeLe: now };
}
