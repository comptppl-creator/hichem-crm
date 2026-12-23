// =============================================================================
// src/core/anti-fautes.js — Anti-fautes de frappe d'un sponsoring (lot 28, docs/ARCHITECTURE.md §27, D33).
// Logique PURE (aucune lecture, aucune écriture). Tout est en ENTIERS : DA entiers, dollars en centimes, durée en jours.
// Les avertissements sont purement informatifs : ils ne bloquent JAMAIS l'enregistrement.
//
// Le « budget » d'un sponsoring est un TOTAL en dollars pour toute la durée (pas un montant par jour).
//   offre_inconnue   le couple (prix DA, budget USD total, durée) ne correspond à aucune offre ACTIVE du catalogue ;
//   budget_par_jour  le budget ressemble à un montant par jour : budget × durée = budget d'une offre (sens « mult »)
//                    ou budget = budget d'une offre × durée (sens « div ») ;
//   taux_incoherent  au taux du CRM, la pub (budget × taux) coûte plus de (100 + tolérance) % du prix de vente, ou moins de
//                    25 % du prix (virgule oubliée). Le prix de vente contient la marge : seule la dérive est signalée.
// Une saisie identique à une offre active ne déclenche rien. Un seul avertissement à la fois : celui d'offre (avec correction)
// prime ; le contrôle de taux ne s'applique que lorsque le catalogue n'a aucune offre active.
// =============================================================================
import { usdCentsVersDzd } from './money.js';

/** Tolérance par défaut (en %) du contrôle de taux ; réglable via `reglages.antiFautes.tolerancePct`. */
export const TOLERANCE_DEFAUT_PCT = 8;
/** Sous ce pourcentage du prix, la pub est jugée trop petite (virgule oubliée). */
export const RATIO_PUB_MIN_PCT = 25;

const entierPos = (v) => Number.isSafeInteger(v) && v > 0;

/** Budget par jour en centimes : cents ÷ jours, arrondi au plus proche (demi vers le haut), en entiers. null si invalide. */
export function diviserCents(cents, jours) {
  if (!Number.isSafeInteger(cents) || cents < 0 || !entierPos(jours)) return null;
  const q = Math.floor(cents / jours);
  const r = cents - q * jours;
  return 2 * r >= jours ? q + 1 : q;
}

/** Offres actives dont prix, budget et durée sont des entiers > 0. */
export function offresReference(offres) {
  return (Array.isArray(offres) ? offres : []).filter((o) => o && typeof o === 'object' && o.actif !== false
    && entierPos(o.prixDzd) && entierPos(o.budgetUsdCents) && entierPos(o.dureeJours));
}

const resume = (o) => ({ id: o.id ?? null, nom: o.nom ?? '', prixDzd: o.prixDzd, budgetUsdCents: o.budgetUsdCents, dureeJours: o.dureeJours });
const ecartRelatif = (a, b) => Math.abs(a - b) / Math.max(a, b);   // pour départager seulement (comparaison, pas d'argent)

/** Offre la plus proche : le plus de valeurs identiques, puis la plus petite distance relative, puis l'id. */
function plusProche(s, refs) {
  let meilleure = null;
  for (const o of refs) {
    const communs = (o.prixDzd === s.prixDzd ? 1 : 0) + (o.budgetUsdCents === s.budgetUsdCents ? 1 : 0) + (o.dureeJours === s.dureeJours ? 1 : 0);
    const dist = ecartRelatif(o.prixDzd, s.prixDzd) + ecartRelatif(o.budgetUsdCents, s.budgetUsdCents) + ecartRelatif(o.dureeJours, s.dureeJours);
    const c = { o, communs, dist };
    if (!meilleure || c.communs > meilleure.communs || (c.communs === meilleure.communs
      && (c.dist < meilleure.dist || (c.dist === meilleure.dist && String(o.id) < String(meilleure.o.id))))) meilleure = c;
  }
  return meilleure?.o ?? null;
}

/** Offre dont le budget est lié au budget saisi par la durée (même prix OU même durée que la saisie). */
function offreBudgetParJour(s, refs) {
  if (s.dureeJours < 2) return null;
  const compat = (o) => o.prixDzd === s.prixDzd || o.dureeJours === s.dureeJours;
  const cand = [];
  for (const o of refs) {
    if (!compat(o)) continue;
    if (s.budgetUsdCents * s.dureeJours === o.budgetUsdCents) cand.push({ o, sens: 'mult' });
    else if (s.budgetUsdCents === o.budgetUsdCents * s.dureeJours) cand.push({ o, sens: 'div' });
  }
  if (!cand.length) return null;
  cand.sort((a, b) => (b.o.prixDzd === s.prixDzd) - (a.o.prixDzd === s.prixDzd) || (b.o.dureeJours === s.dureeJours) - (a.o.dureeJours === s.dureeJours)
    || String(a.o.id).localeCompare(String(b.o.id)));
  return cand[0];
}

/**
 * Avertissements d'une saisie { prixDzd, budgetUsdCents, dureeJours, taux } (valeurs typées, null/NaN si vides ou illisibles).
 * Renvoie [{ code, offre?, sens?, vars? }] ; `offre` = valeurs à proposer pour « Corriger ». Tableau vide si la saisie est
 * incomplète. Options : { offres, tolerancePct }.
 */
export function analyserSaisie(saisie, { offres = [], tolerancePct = TOLERANCE_DEFAUT_PCT } = {}) {
  const s = saisie && typeof saisie === 'object' ? saisie : {};
  if (!entierPos(s.prixDzd) || !entierPos(s.budgetUsdCents) || !entierPos(s.dureeJours)) return [];
  const refs = offresReference(offres);
  if (refs.some((o) => o.prixDzd === s.prixDzd && o.budgetUsdCents === s.budgetUsdCents && o.dureeJours === s.dureeJours)) return [];

  const parJour = offreBudgetParJour(s, refs);
  if (parJour) return [{ code: 'budget_par_jour', sens: parJour.sens, offre: resume(parJour.o) }];
  if (refs.length) return [{ code: 'offre_inconnue', offre: resume(plusProche(s, refs)) }];

  const tol = Number.isSafeInteger(tolerancePct) && tolerancePct >= 0 ? tolerancePct : TOLERANCE_DEFAUT_PCT;
  if (typeof s.taux === 'number' && Number.isFinite(s.taux) && s.taux > 0) {
    const coutDzd = usdCentsVersDzd(s.budgetUsdCents, s.taux);
    if (coutDzd * 100 > s.prixDzd * (100 + tol) || coutDzd * 100 < s.prixDzd * RATIO_PUB_MIN_PCT) {
      return [{ code: 'taux_incoherent', vars: { coutDzd, prixDzd: s.prixDzd, taux: s.taux, tolerancePct: tol } }];
    }
  }
  return [];
}

/** Empreinte des trois valeurs : un « C'est voulu » ne vaut que pour la saisie qu'il a vue. */
export function signatureSaisie(s) {
  const x = s ?? {};
  return `${x.prixDzd ?? ''}|${x.budgetUsdCents ?? ''}|${x.dureeJours ?? ''}`;
}
