// Achats USD, taux actuel, taux moyen, contrôle de taux (docs/ARCHITECTURE.md §3.9, §7.10).

import { ErreurMetier } from './erreurs.js';
import { entier, arrondi, usdCentsVersDzd } from './money.js';
import { estJour, dansPeriode } from './dates.js';
import { TAUX_LIMITES, TAUX_PLAUSIBLE, MAX_USD_CENTS } from './constants.js';

const liste = (v) => (Array.isArray(v) ? v : []);
const tauxPositif = (t) => typeof t === 'number' && Number.isFinite(t) && t > 0;
const dansLimites = (t) => tauxPositif(t) && t >= TAUX_LIMITES.min && t <= TAUX_LIMITES.max;

/** Coût DZD d'un achat : usdCentsVersDzd. Lève sur un montant non entier / ≤ 0 / trop grand ou un taux invalide. */
export function totalDzdAchat(usdCents, taux) {
  if (!Number.isSafeInteger(usdCents)) throw new ErreurMetier('montant_invalide', { champ: 'usdCents' });
  if (usdCents <= 0) throw new ErreurMetier('positif_attendu', { champ: 'usdCents' });
  if (usdCents > MAX_USD_CENTS) throw new ErreurMetier('trop_grand', { champ: 'usdCents' });
  return usdCentsVersDzd(usdCents, taux);
}

/** Lot 4 : un achat contre-passé ne donne aucun taux — ni l'original, ni son écriture inverse. */
function sansContrepasses(achatsUsd) {
  const annules = new Set(liste(achatsUsd).map((a) => a?.inverseDe).filter(Boolean));
  return liste(achatsUsd).filter((a) => a && !a.inverseDe && !annules.has(a.id));
}

/** Taux du dernier achat (date décroissante, puis createdAt décroissant) avec taux > 0, sinon le défaut. */
export function tauxActuel(achatsUsd, tauxParDefaut) {
  let meilleur = null;
  for (const a of sansContrepasses(achatsUsd)) {
    if (!tauxPositif(a.taux)) continue;
    const date = estJour(a.date) ? a.date : '';
    const ts = entier(a.createdAt);
    if (!meilleur || date > meilleur.date || (date === meilleur.date && ts > meilleur.ts)) {
      meilleur = { date, ts, taux: a.taux };
    }
  }
  return meilleur ? meilleur.taux : tauxParDefaut;
}

/** round2(Σ totalDzd × 100 / Σ usdCents) sur les achats de la période dont le taux est dans TAUX_LIMITES. */
export function tauxMoyen(achatsUsd, du, au) {
  let totalDzd = 0;
  let cents = 0;
  for (const a of sansContrepasses(achatsUsd)) {
    if (!estJour(a.date) || !dansPeriode(a.date, du ?? null, au ?? null)) continue;
    if (!dansLimites(a.taux)) continue;
    const t = entier(a.totalDzd);
    const c = entier(a.usdCents);
    if (t <= 0 || c <= 0) continue;
    totalDzd += t;
    cents += c;
  }
  // Une seule division sur des entiers, puis un seul arrondi (évite 253,885 → 253,88 en binaire).
  return cents === 0 ? null : arrondi((totalDzd * 10000) / cents) / 100;
}

/** hors TAUX_LIMITES → impossible ; hors TAUX_PLAUSIBLE → inhabituel ; sinon ok (bornes incluses). */
export function controleTaux(taux) {
  if (!dansLimites(taux)) return 'impossible';
  if (taux < TAUX_PLAUSIBLE.min || taux > TAUX_PLAUSIBLE.max) return 'inhabituel';
  return 'ok';
}

/** Avertissements (non bloquants) d'une saisie d'achat : taux_inhabituel, gros_montant (> 5 000 $). */
export function avertissementsAchat(saisie) {
  const s = saisie && typeof saisie === 'object' ? saisie : {};
  const r = [];
  if (controleTaux(s.taux) === 'inhabituel') r.push('taux_inhabituel');
  if (Number.isSafeInteger(s.usdCents) && s.usdCents > 500000) r.push('gros_montant');
  return r;
}

/**
 * Lot 35 : taux d'un achat connu par son TOTAL payé : round2(dzd × 100 / usdCents), calculé en une division entière.
 * `(500000, 196998) = 253,81`. Lève sur un montant non entier ou ≤ 0.
 */
export function tauxDeAchat(dzd, usdCents) {
  if (!Number.isSafeInteger(dzd)) throw new ErreurMetier('montant_invalide', { champ: 'dzd' });
  if (!Number.isSafeInteger(usdCents)) throw new ErreurMetier('montant_invalide', { champ: 'usdCents' });
  if (dzd <= 0) throw new ErreurMetier('positif_attendu', { champ: 'dzd' });
  if (usdCents <= 0) throw new ErreurMetier('positif_attendu', { champ: 'usdCents' });
  return arrondi((dzd * 10000) / usdCents) / 100;
}

/**
 * Le total payé réel (`totalDzd`) est-il cohérent avec usdCents × taux (taux arrondi à 2 décimales) ? L'écart dû à
 * l'arrondi du taux est au plus usdCents / 20 000 DA (+ 1 DA d'arrondi) ; au-delà, c'est une faute de saisie.
 */
export function totalCoherent(usdCents, taux, totalDzd) {
  if (!Number.isSafeInteger(totalDzd) || totalDzd <= 0) return false;
  let calcule;
  try { calcule = totalDzdAchat(usdCents, taux); } catch { return false; }
  return Math.abs(totalDzd - calcule) <= Math.ceil(usdCents / 20000) + 1;
}

/** Premier achat portant la même `reference` (hors l'achat `exceptId`), ou null. Les achats sans référence sont ignorés. */
export function achatParReference(achatsUsd, reference, exceptId = null) {
  if (typeof reference !== 'string' || reference === '') return null;
  for (const a of liste(achatsUsd)) {
    if (a && a.reference === reference && a.id !== exceptId) return a;
  }
  return null;
}
