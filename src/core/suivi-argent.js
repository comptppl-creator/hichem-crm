// Suivi des paiements et des frais (lecture seule). Logique pure : aucun DOM, aucune horloge, aucun Firebase.
// Réutilise soldeDzd / detteDepuis / promesse des clients (core/debts.js) et totalParCategorie (core/expenses.js).
import { entier } from './money.js';
import { normaliser } from './text.js';
import { ajouterJours, bornesMois, decalerMois, dansPeriode, moisDe } from './dates.js';
import { ancienneteJours, tranche } from './debts.js';
import { totalParCategorie, estCategoriePaie } from './expenses.js';
import { filtrerParNom } from './recherche.js';
import { CATEGORIES } from './constants.js';

export const PERIODES_SUIVI = ['mois', 'mois_prec', '30j', '90j'];
export const SEUIL_RETARD_JOURS = 30;

/** Période {du, au} d'un choix rapide (« mois » par défaut). */
export function periodeSuivi(code, today) {
  const m = moisDe(today);
  if (code === 'mois_prec') return bornesMois(decalerMois(m, -1));
  if (code === '30j') return { du: ajouterJours(today, -29), au: today };
  if (code === '90j') return { du: ajouterJours(today, -89), au: today };
  return bornesMois(m);
}

const promesseOk = (c) => !!(c?.promesse && typeof c.promesse.date === 'string' && c.promesse.date !== '');

/**
 * Dettes et avances des clients non archivés. mode : 'dettes' | 'retards' | 'promesses' | 'avances'.
 * `compteurs` et `totalDzd` portent sur toute la liste filtrée (recherche), jamais sur les seuls éléments affichés.
 * totalDzd : somme des dettes (ou des avances en valeur positive pour 'avances') de la liste du mode.
 */
export function dettesFiltrees(clients, { today, mode = 'dettes', recherche = '' } = {}) {
  const base = filtrerParNom((Array.isArray(clients) ? clients : []).filter((c) => c && !c.archive), recherche);
  const toutes = base.map((c) => {
    const soldeDzd = entier(c.soldeDzd);
    const jours = ancienneteJours(c, today);
    const p = promesseOk(c) ? c.promesse : null;
    const promesseDepassee = !!p && p.date < today;
    return {
      client: c, soldeDzd, jours, tranche: jours === null ? null : tranche(jours),
      promesse: p ? { date: p.date, montantDzd: entier(p.montantDzd) } : null,
      promesseEnCours: !!p && p.date >= today, promesseDepassee,
      retard: soldeDzd > 0 && ((jours ?? 0) > SEUIL_RETARD_JOURS || promesseDepassee),
    };
  });
  const dettes = toutes.filter((l) => l.soldeDzd > 0);
  const parMode = {
    dettes: dettes,
    retards: toutes.filter((l) => l.retard),
    promesses: dettes.filter((l) => l.promesse),
    avances: toutes.filter((l) => l.soldeDzd < 0),
  };
  const nom = (l) => String(l.client.nom ?? '');
  const lignes = (parMode[mode] ?? parMode.dettes).slice();
  if (mode === 'promesses') lignes.sort((a, b) => a.promesse.date.localeCompare(b.promesse.date) || b.soldeDzd - a.soldeDzd);
  else if (mode === 'avances') lignes.sort((a, b) => a.soldeDzd - b.soldeDzd || nom(a).localeCompare(nom(b), 'fr'));
  else lignes.sort((a, b) => b.soldeDzd - a.soldeDzd || nom(a).localeCompare(nom(b), 'fr'));
  const totalDzd = lignes.reduce((s, l) => s + Math.abs(l.soldeDzd), 0);
  return {
    lignes, totalDzd,
    compteurs: { dettes: parMode.dettes.length, retards: parMode.retards.length, promesses: parMode.promesses.length, avances: parMode.avances.length },
  };
}

const parDateDesc = (a, b) => String(b.date ?? '').localeCompare(String(a.date ?? '')) || (b.createdAt ?? 0) - (a.createdAt ?? 0)
  || String(a.id ?? '').localeCompare(String(b.id ?? ''));

/** Encaissements d'une période, filtrés par caisse et nom de client ; total en dinars sur l'ensemble filtré. */
export function encaissementsFiltres(encaissements, { du, au, caisse = '', recherche = '' } = {}) {
  const q = normaliser(recherche);
  const lignes = (Array.isArray(encaissements) ? encaissements : []).filter((e) => e
    && dansPeriode(e.date, du ?? null, au ?? null)
    && (!caisse || e.caisse === caisse)
    && (!q || normaliser(e.clientNom).includes(q))).sort(parDateDesc);
  return { lignes, n: lignes.length, totalDzd: lignes.reduce((s, e) => s + entier(e.montantDzd), 0) };
}

/**
 * Dépenses d'une période (catégorie, caisse, libellé/note). `inclurePaie` false : la paie est écartée (équipe).
 * parCategorie : total, nombre et part (% arrondi) du total filtré, trié par total décroissant.
 */
export function fraisFiltres(depenses, { du, au, categorie = '', caisse = '', recherche = '', inclurePaie = true } = {}) {
  const q = normaliser(recherche);
  const lignes = (Array.isArray(depenses) ? depenses : []).filter((d) => d
    && dansPeriode(d.date, du ?? null, au ?? null)
    && (inclurePaie || !estCategoriePaie(d.categorie))
    && (!categorie || (CATEGORIES.includes(d.categorie) ? d.categorie : 'autre') === categorie)
    && (!caisse || d.caisse === caisse)
    && (!q || `${normaliser(d.libelle)} ${normaliser(d.note)}`.includes(q))).sort(parDateDesc);
  const totalDzd = lignes.reduce((s, d) => s + entier(d.montantDzd), 0);
  const parCategorie = totalParCategorie(lignes, du ?? null, au ?? null)
    .map((g) => ({ ...g, pct: totalDzd > 0 ? Math.round((g.totalDzd / totalDzd) * 100) : 0 }));
  return { lignes, n: lignes.length, totalDzd, parCategorie };
}
