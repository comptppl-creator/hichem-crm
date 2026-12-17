// Dépenses, catégories, charges fixes (docs/ARCHITECTURE.md §3.8, §3.11, §7.9).

import { ErreurMetier } from './erreurs.js';
import { entier, usdCentsVersDzd } from './money.js';
import { estJour, estMois, dansPeriode } from './dates.js';
import { CATEGORIES, CATEGORIES_PAIE, CAISSES_DZD, MAX_DZD, MAX_USD_CENTS } from './constants.js';

const liste = (v) => (Array.isArray(v) ? v : []);

export function estCategoriePaie(c) {
  return CATEGORIES_PAIE.includes(c);
}

/**
 * Total des dépenses datées dans [du, au] par catégorie, trié par total décroissant
 * (à égalité : ordre de CATEGORIES). Une catégorie hors liste est regroupée dans `autre`.
 */
export function totalParCategorie(depenses, du, au) {
  const m = new Map();
  for (const d of liste(depenses)) {
    if (!d || !estJour(d.date) || !dansPeriode(d.date, du ?? null, au ?? null)) continue;
    const cat = CATEGORIES.includes(d.categorie) ? d.categorie : 'autre';
    const g = m.get(cat) ?? { categorie: cat, totalDzd: 0, n: 0 };
    g.totalDzd += entier(d.montantDzd);
    g.n += 1;
    m.set(cat, g);
  }
  return [...m.values()].sort((a, b) => b.totalDzd - a.totalDzd
    || CATEGORIES.indexOf(a.categorie) - CATEGORIES.indexOf(b.categorie));
}

/**
 * Dépenses à générer pour les charges fixes actives du mois (id déterministe
 * `cf_{chargeId}_{mois}`, idempotent). Fonction de construction : une charge active
 * invalide lève ErreurMetier (elle ne doit pas produire une dépense fausse en silence).
 */
export function depensesChargesFixes(chargesFixes, mois, existantes) {
  if (!estMois(mois)) throw new ErreurMetier('mois_invalide', { champ: 'mois' });
  const deja = new Set(liste(existantes).filter(Boolean).map((d) => d.id));
  const r = [];
  for (const c of liste(chargesFixes)) {
    if (!c || c.actif !== true) continue;
    const details = { chargeFixeId: c.id ?? null };
    if (typeof c.id !== 'string' || c.id === '') throw new ErreurMetier('requis', { ...details, champ: 'id' });
    const id = `cf_${c.id}_${mois}`;
    if (deja.has(id)) continue;
    if (!Number.isSafeInteger(c.montantDzd)) throw new ErreurMetier('montant_invalide', { ...details, champ: 'montantDzd' });
    if (c.montantDzd <= 0) throw new ErreurMetier('positif_attendu', { ...details, champ: 'montantDzd' });
    if (c.montantDzd > MAX_DZD) throw new ErreurMetier('trop_grand', { ...details, champ: 'montantDzd' });
    if (!Number.isSafeInteger(c.jour) || c.jour < 1 || c.jour > 28) {
      throw new ErreurMetier('date_invalide', { ...details, champ: 'jour' });
    }
    if (!CATEGORIES.includes(c.categorie) || estCategoriePaie(c.categorie)) {
      throw new ErreurMetier('valeur_inconnue', { ...details, champ: 'categorie' });
    }
    if (!CAISSES_DZD.includes(c.caisse)) throw new ErreurMetier('valeur_inconnue', { ...details, champ: 'caisse' });
    r.push({
      id,
      date: `${mois}-${String(c.jour).padStart(2, '0')}`,
      categorie: c.categorie,
      libelle: c.libelle ?? '',
      caisse: c.caisse,
      montantDzd: c.montantDzd,
      montantUsdCents: 0,
      employeId: null,
      periode: null,
      chargeFixeId: c.id,
      avanceId: null,
      note: '',
    });
    deja.add(id);
  }
  return r;
}

/** Valeur DZD d'une dépense en USDT (pré-remplissage). Lève sur un montant ou un taux invalide. */
export function valeurDepenseUsdt(usdCents, tauxAchat) {
  if (!Number.isSafeInteger(usdCents)) throw new ErreurMetier('montant_invalide', { champ: 'usdCents' });
  if (usdCents <= 0) throw new ErreurMetier('positif_attendu', { champ: 'usdCents' });
  if (usdCents > MAX_USD_CENTS) throw new ErreurMetier('trop_grand', { champ: 'usdCents' });
  return usdCentsVersDzd(usdCents, tauxAchat);
}

/** Seuil d'alerte d'un budget de catégorie : 80 % du plafond mensuel. */
export const SEUIL_ALERTE_BUDGET = 0.8;

/** Catégories qui peuvent avoir un plafond (les catégories de paie n'en ont pas). */
export const CATEGORIES_BUDGET = CATEGORIES.filter((c) => !CATEGORIES_PAIE.includes(c));

/**
 * Budget mensuel par catégorie. `budgets` = { categorie: plafondDzd } (0, absent ou invalide = pas de plafond).
 * Une ligne par catégorie AVEC plafond : { categorie, plafondDzd, depenseDzd, pct (arrondi à l'entier),
 * etat: 'ok' | 'alerte' (≥ 80 %) | 'depasse' (> 100 %), resteDzd (négatif si dépassé) }.
 * Ordre : celui de CATEGORIES. Les dépenses de paie sont ignorées.
 */
export function budgetsCategories(depenses, budgets, du, au) {
  const totaux = new Map(totalParCategorie(liste(depenses).filter((d) => d && !estCategoriePaie(d.categorie)), du, au)
    .map((g) => [g.categorie, g.totalDzd]));
  const b = budgets && typeof budgets === 'object' ? budgets : {};
  const r = [];
  for (const categorie of CATEGORIES_BUDGET) {
    const plafondDzd = b[categorie];
    if (!Number.isSafeInteger(plafondDzd) || plafondDzd <= 0) continue;
    const depenseDzd = totaux.get(categorie) ?? 0;
    const ratio = depenseDzd / plafondDzd;
    r.push({
      categorie, plafondDzd, depenseDzd, resteDzd: plafondDzd - depenseDzd,
      pct: Math.round(ratio * 100),
      etat: depenseDzd > plafondDzd ? 'depasse' : ratio >= SEUIL_ALERTE_BUDGET ? 'alerte' : 'ok',
    });
  }
  return r;
}
