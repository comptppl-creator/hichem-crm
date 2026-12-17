// Chiffre d'affaires, coût, résultat d'une période (docs/ARCHITECTURE.md §6.3, §7.9).

import { ErreurMetier } from './erreurs.js';
import { entier, arrondi, usdCentsVersDzd } from './money.js';
import { estJour, dansPeriode } from './dates.js';
import { STATUTS_REALISES } from './constants.js';

const liste = (v) => (Array.isArray(v) ? v : []);
/** round1(a × 100 / b) calculé en une seule division entière : arrondi(a × 1000 / b) / 10. */
const pct1 = (a, b) => arrondi((a * 1000) / b) / 10;
const CLES_GROUPE = ['offreId', 'clientId', 'comptePubId', 'executePar'];

function dans(jour, du, au) {
  return estJour(jour) && dansPeriode(jour, du ?? null, au ?? null);
}

/** Opération réalisée (lance, verifie, termine) dont jourExecution est dans la période. */
function realiseeDansPeriode(op, du, au) {
  return !!op && STATUTS_REALISES.includes(op.statut) && dans(op.jourExecution, du, au);
}

/** Coût DZD d'une opération, arrondi ligne par ligne. Taux illisible : 0 (calcul sans erreur, §2.5). */
function coutOperation(op) {
  const budget = entier(op.budgetUsdCents);
  if (budget <= 0) return 0;
  try {
    return usdCentsVersDzd(budget, op.tauxAchat);
  } catch {
    return 0;
  }
}

export function resultatPeriode({ operations = [], ventes = [], depenses = [] } = {}, du, au) {
  let caDzd = 0;
  let coutDzd = 0;
  let nbSponsoring = 0;
  let nbVentes = 0;
  let depensesDzd = 0;
  for (const o of liste(operations)) {
    if (!realiseeDansPeriode(o, du, au)) continue;
    caDzd += entier(o.prixDzd);
    coutDzd += coutOperation(o);
    nbSponsoring += 1;
  }
  for (const v of liste(ventes)) {
    if (!v || !dans(v.date, du, au)) continue;
    caDzd += entier(v.prixDzd);
    nbVentes += 1;
  }
  for (const d of liste(depenses)) {
    if (!d || !dans(d.date, du, au)) continue;
    depensesDzd += entier(d.montantDzd);
  }
  const margeBruteDzd = caDzd - coutDzd;
  return {
    caDzd,
    coutDzd,
    margeBruteDzd,
    depensesDzd,
    resultatDzd: margeBruteDzd - depensesDzd,
    nbSponsoring,
    nbVentes,
    margePct: caDzd === 0 ? null : pct1(margeBruteDzd, caDzd),
  };
}

/**
 * Rentabilité des opérations réalisées de la période, groupées par `cle`
 * (valeur absente → groupe `null` : offre personnalisée, organique…). Tri par marge décroissante.
 */
export function rentabiliteParGroupe(operations, du, au, cle) {
  if (!CLES_GROUPE.includes(cle)) throw new ErreurMetier('valeur_inconnue', { champ: 'cle' });
  const m = new Map();
  for (const o of liste(operations)) {
    if (!realiseeDansPeriode(o, du, au)) continue;
    const k = o[cle] ?? null;
    const g = m.get(k) ?? { cle: k, caDzd: 0, coutDzd: 0, margeDzd: 0, pct: null, n: 0 };
    g.caDzd += entier(o.prixDzd);
    g.coutDzd += coutOperation(o);
    g.n += 1;
    m.set(k, g);
  }
  const r = [...m.values()].map((g) => {
    const margeDzd = g.caDzd - g.coutDzd;
    return { ...g, margeDzd, pct: g.caDzd === 0 ? null : pct1(margeDzd, g.caDzd) };
  });
  r.sort((a, b) => b.margeDzd - a.margeDzd
    || String(a.cle ?? '\uffff').localeCompare(String(b.cle ?? '\uffff')));
  return r;
}
