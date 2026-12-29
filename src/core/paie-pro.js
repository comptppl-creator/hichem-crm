// Paie « pro » : salaire déclaré (brut / CNAS / IRG / net saisis par l'admin), jauge de prime de l'employé.
// Logique pure : aucun DOM, aucune horloge. L'application ne recalcule JAMAIS le net à la place de l'admin :
// elle propose la CNAS (9 % du brut) et signale seulement un écart brut − CNAS − IRG ≠ net.
import { entier } from './money.js';

export const TAUX_CNAS_SALARIE_PCT = 9;
/** Part patronale CNAS indicative (affichée « estimée » sur la fiche de paie ; l'admin peut la saisir exactement). */
export const TAUX_CNAS_PATRONAL_PCT = 26;

const posInt = (v) => (Number.isSafeInteger(v) && v >= 0 ? v : 0);

/** CNAS salarié proposée : 9 % du brut, arrondie au dinar. Simple proposition : l'admin la modifie. */
export function cnasPropose(brutDzd) {
  return Math.round(posInt(brutDzd) * TAUX_CNAS_SALARIE_PCT / 100);
}

/** Part patronale estimée (arrondie au dinar). */
export function chargesPatronalesEstimees(brutDzd) {
  return Math.round(posInt(brutDzd) * TAUX_CNAS_PATRONAL_PCT / 100);
}

/** Écart = brut − CNAS − IRG − net saisi. 0 = cohérent. Positif : le net saisi est plus bas que le calcul. */
export function ecartSalaire({ brutDzd, cnasDzd, irgDzd, netDzd } = {}) {
  return entier(brutDzd) - entier(cnasDzd) - entier(irgDzd) - entier(netDzd);
}

/** Contrôle d'un salaire déclaré : { complet, ecart, coherent }. Pas de blocage : c'est une alerte. */
export function controleSalaireDeclare(s = {}) {
  const complet = [s.brutDzd, s.netDzd].every((v) => Number.isSafeInteger(v) && v > 0);
  const ecart = complet ? ecartSalaire(s) : 0;
  return { complet, ecart, coherent: complet && ecart === 0 };
}

/** Jauge de prime : 0–100 (% entre le minimum et le maximum), jamais hors bornes. */
export function jaugePrime({ primeDzd, minDzd, maxDzd } = {}) {
  const p = posInt(primeDzd);
  const mn = posInt(minDzd);
  const mx = posInt(maxDzd);
  if (mx <= mn) return p > 0 ? 100 : 0;
  if (p <= mn) return 0;
  if (p >= mx) return 100;
  return Math.round(((p - mn) / (mx - mn)) * 100);
}

/** Emoji de plus en plus souriant quand la prime monte (aucun classement, aucune comparaison). */
export function emojiPrime(pct) {
  const x = Number.isFinite(pct) ? pct : 0;
  if (x >= 90) return '🤩';
  if (x >= 60) return '😄';
  if (x >= 30) return '😊';
  if (x > 0) return '🙂';
  return '😐';
}

/** Ligne publiée pour UN employé (collection paieEmploye/{employeId}). Pure : l'horodatage est ajouté par l'écriture. */
export function lignePaieEmploye({ employeId, mois, netDzd, primeDzd, primeMinDzd, primeMaxDzd } = {}) {
  return {
    employeId: String(employeId), mois,
    netDzd: posInt(netDzd), primeDzd: posInt(primeDzd), primeMinDzd: posInt(primeMinDzd), primeMaxDzd: posInt(primeMaxDzd),
  };
}
