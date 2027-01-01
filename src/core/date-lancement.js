// Date de lancement d'un sponsoring (« Lancé le ») : par défaut maintenant, antidatable par toute l'équipe.
// Bornes (les mêmes que metier.changerStatut et firestore.rules) : pas dans le futur (5 min de marge d'horloge),
// pas avant le départ des caisses (caisses.depuis), pas dans un mois clôturé (verrouCompta).
import { jourDe, heureDe, msDe, estJour, estHeure } from './dates.js';

const AVANCE_MAX_MS = 5 * 60_000;

/** Valeurs de départ des champs : le jour et l'heure (Alger) de `now`. */
export function lancementParDefaut(now) {
  return { jour: jourDe(now), heure: heureDe(now) };
}

/**
 * Lit la saisie { jour: 'AAAA-MM-JJ', heure: 'HH:MM' }.
 * → { ms } si la date est acceptée, sinon { erreur, champ, vars } (codes : date_execution_requise, heure_invalide,
 *   lancement_futur, lancement_avant_caisses, lancement_mois_clos).
 */
export function lireDateLancement({ jour, heure } = {}, { now, depuis = null, verrou = null } = {}) {
  if (!estJour(jour)) return { erreur: 'date_execution_requise', champ: 'jour', vars: {} };
  if (!estHeure(heure)) return { erreur: 'heure_invalide', champ: 'heure', vars: {} };
  let ms;
  try { ms = msDe(jour, heure); } catch { return { erreur: 'date_execution_requise', champ: 'jour', vars: {} }; }
  if (typeof now === 'number' && ms > now + AVANCE_MAX_MS) return { erreur: 'lancement_futur', champ: 'heure', vars: {} };
  if (estJour(depuis) && jour < depuis) return { erreur: 'lancement_avant_caisses', champ: 'jour', vars: { depuis } };
  if (estJour(verrou) && jour < verrou) return { erreur: 'lancement_mois_clos', champ: 'jour', vars: { verrou } };
  return { ms };
}
