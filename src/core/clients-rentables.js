// Clients rentables : classement par bénéfice réel et ventes à marge faible. Logique pure, sans I/O.
// Réutilise core/resultat.rentabiliteParGroupe (CA, coût et nombre d'opérations réalisées par client).
// Des lignes génériques {clientId, caDzd, coutDzd, jour?, id?, clientNom?, libelle?} (ex. sponsors ouverts) s'y ajoutent.

import { entier, arrondi, usdCentsVersDzd } from './money.js';
import { ajouterJours, estJour, dansPeriode } from './dates.js';
import { STATUTS_REALISES } from './constants.js';
import { normaliser } from './text.js';
import { filtrerParNom } from './recherche.js';
import { rentabiliteParGroupe } from './resultat.js';
import { construireAliases, rattacher } from './fusion-clients.js';

export const SEUIL_MARGE_DEFAUT = 10;
export const PERIODES_RENTABLES = ['30', '90', '365', 'tout'];
export const TRIS_RENTABLES = ['benefice', 'ca', 'marge'];

const liste = (v) => (Array.isArray(v) ? v : []);
const pct1 = (marge, ca) => (ca === 0 ? null : arrondi((marge * 1000) / ca) / 10);
const seuilValide = (s) => (typeof s === 'number' && Number.isFinite(s) && s >= 0 ? s : SEUIL_MARGE_DEFAUT);
/** Marge strictement sous le seuil (en entiers : marge × 100 < seuil × CA). Marge négative : toujours faible. */
const estFaible = (marge, ca, seuil) => (marge < 0 ? true : marge * 100 < seuil * ca);

/** '30' | '90' | '365' (jours inclus, aujourd'hui compris) | 'tout' → {du, au}. Valeur inconnue : 90 jours. */
export function periodeRentables(code, today) {
  if (code === 'tout') return { du: null, au: today };
  const n = { '30': 30, '90': 90, '365': 365 }[code] ?? 90;
  return { du: ajouterJours(today, -(n - 1)), au: today };
}

/** Coût DZD d'une opération (même règle que core/resultat) ; taux illisible : 0. */
export function coutLigneOperation(op) {
  const budget = entier(op?.budgetUsdCents);
  if (budget <= 0) return 0;
  try { return usdCentsVersDzd(budget, op.tauxAchat); } catch { return 0; }
}

const realisee = (o, du, au) => !!o && typeof o === 'object' && STATUTS_REALISES.includes(o.statut)
  && estJour(o.jourExecution) && dansPeriode(o.jourExecution, du ?? null, au ?? null);

/** Lignes génériques valides dans la période (sans jour : toujours incluses). */
function lignesDansPeriode(lignes, du, au) {
  return liste(lignes).filter((l) => l && typeof l === 'object' && (l.jour === undefined || l.jour === null || dansPeriode(l.jour, du ?? null, au ?? null)));
}

function nomsClients(clients, operations, lignes) {
  const m = new Map();
  for (const o of [...liste(operations), ...liste(lignes)]) {
    if (o && o.clientId && typeof o.clientNom === 'string' && o.clientNom && !m.has(o.clientId)) m.set(o.clientId, o.clientNom);
  }
  for (const c of liste(clients)) if (c && c.id) m.set(c.id, c.nom ?? c.id);
  return m;
}

function ligneClient(clientId, nom, nb, ca, cout, seuil) {
  const margeDzd = ca - cout;
  return {
    clientId, nom, nb, caDzd: ca, coutDzd: cout, margeDzd, pct: pct1(margeDzd, ca),
    perte: margeDzd < 0, faible: nb > 0 && estFaible(margeDzd, ca, seuil),
  };
}

const parNom = (a, b) => String(a.nom ?? '\uffff').localeCompare(String(b.nom ?? '\uffff'), 'fr');

/**
 * Classement des clients par bénéfice (CA − coût) sur la période, du plus rentable au moins rentable.
 * @param {{operations?:object[], lignes?:object[], clients?:object[], du?:string|null, au?:string|null, seuilPct?:number, inclureSansVente?:boolean}} p
 */
export function classementClients({ operations = [], ventes = [], lignes = [], clients = [], du = null, au = null, seuilPct, inclureSansVente = false } = {}) {
  const seuil = seuilValide(seuilPct);
  // D59 : les sponsorings d'un client fusionné comptent sur la fiche principale
  const alias = construireAliases(clients);
  const ops = rattacher(operations, alias);
  lignes = rattacher(lignes, alias);
  const noms = nomsClients(clients, ops, lignes);
  const acc = new Map();
  for (const g of rentabiliteParGroupe(ops.filter((o) => o && typeof o === 'object'), du, au, 'clientId')) {
    acc.set(g.cle, { nb: g.n, ca: g.caDzd, cout: g.coutDzd });
  }
  for (const l of lignesDansPeriode(lignes, du, au)) {
    const k = l.clientId ?? null;
    const a = acc.get(k) ?? { nb: 0, ca: 0, cout: 0 };
    a.nb += 1; a.ca += entier(l.caDzd); a.cout += entier(l.coutDzd);
    acc.set(k, a);
  }
  // Lot 4 : un sponsoring d'un mois clos contre-passé = vente négative ; le CA est annulé à sa date (le coût, réel, reste).
  for (const v of rattacher(ventes, alias)) {
    if (!v || v.inverseCol !== 'operations' || !estJour(v.date) || !dansPeriode(v.date, du ?? null, au ?? null)) continue;
    const k = v.clientId ?? null;
    const a = acc.get(k) ?? { nb: 0, ca: 0, cout: 0 };
    a.ca += entier(v.prixDzd);
    acc.set(k, a);
  }
  const rows = [...acc.entries()].map(([id, a]) => ligneClient(id, id === null ? null : (noms.get(id) ?? null), a.nb, a.ca, a.cout, seuil));
  if (inclureSansVente) {
    for (const c of liste(clients)) {
      if (c && c.id && !acc.has(c.id)) rows.push(ligneClient(c.id, c.nom ?? c.id, 0, 0, 0, seuil));
    }
  }
  const nous = new Set(liste(clients).filter((c) => c?.compteNous === true).map((c) => c.id));   // nos comptes : pas des clients
  return rows.filter((r) => !nous.has(r.clientId)).sort((a, b) => (b.nb > 0) - (a.nb > 0) || b.margeDzd - a.margeDzd || parNom(a, b));
}

/** Tri / filtres d'affichage (ne modifie pas la liste d'origine). tri : 'benefice' (défaut) | 'ca' | 'marge'. */
export function filtrerClassement(rows, { recherche = '', faibleSeulement = false, perteSeulement = false, tri = 'benefice' } = {}) {
  let l = liste(rows).filter(Boolean);
  if (normaliser(recherche)) l = filtrerParNom(l.map((r) => ({ ...r, __r: r })), recherche).map((c) => c.__r);
  if (faibleSeulement) l = l.filter((r) => r.faible);
  if (perteSeulement) l = l.filter((r) => r.perte);
  const pctDe = (r) => (r.pct === null ? -Infinity : r.pct);
  const cmp = {
    benefice: (a, b) => b.margeDzd - a.margeDzd,
    ca: (a, b) => b.caDzd - a.caDzd,
    marge: (a, b) => pctDe(b) - pctDe(a) || 0,
  }[tri] ?? ((a, b) => b.margeDzd - a.margeDzd);
  return l.sort((a, b) => cmp(a, b) || parNom(a, b));
}

/** Totaux de l'ensemble donné (à appeler sur la liste filtrée complète, jamais sur les 7 visibles). */
export function totauxClassement(rows) {
  const l = liste(rows).filter(Boolean);
  const caDzd = l.reduce((s, r) => s + r.caDzd, 0);
  const coutDzd = l.reduce((s, r) => s + r.coutDzd, 0);
  const margeDzd = caDzd - coutDzd;
  return {
    caDzd, coutDzd, margeDzd, pct: pct1(margeDzd, caDzd), nbClients: l.length,
    nbPerte: l.filter((r) => r.perte).length, nbFaible: l.filter((r) => r.faible).length,
    nbSponsors: l.reduce((s, r) => s + r.nb, 0),
  };
}

/** Ventes (opérations réalisées + lignes génériques) dont la marge est sous le seuil ; la pire d'abord. */
export function ventesMargeFaible({ operations = [], lignes = [], clients = [], du = null, au = null, seuilPct } = {}) {
  const seuil = seuilValide(seuilPct);
  const alias = construireAliases(clients);
  const ops = rattacher(operations, alias);
  lignes = rattacher(lignes, alias);
  const noms = nomsClients(clients, ops, lignes);
  const toutes = [
    ...ops.filter((o) => realisee(o, du, au)).map((o) => ({
      id: o.id ?? null, clientId: o.clientId ?? null, libelle: o.libelle ?? null, jour: o.jourExecution,
      caDzd: entier(o.prixDzd), coutDzd: coutLigneOperation(o),
    })),
    ...lignesDansPeriode(lignes, du, au).map((l) => ({
      id: l.id ?? null, clientId: l.clientId ?? null, libelle: l.libelle ?? null, jour: l.jour ?? null,
      caDzd: entier(l.caDzd), coutDzd: entier(l.coutDzd),
    })),
  ];
  return toutes
    .filter((v) => v.coutDzd > 0 && !liste(clients).some((c) => c?.id === v.clientId && c.compteNous === true) && estFaible(v.caDzd - v.coutDzd, v.caDzd, seuil))
    .map((v) => {
      const margeDzd = v.caDzd - v.coutDzd;
      return { ...v, nom: v.clientId ? (noms.get(v.clientId) ?? null) : null, margeDzd, pct: pct1(margeDzd, v.caDzd), perte: margeDzd < 0 };
    })
    .sort((a, b) => (a.pct ?? -Infinity) - (b.pct ?? -Infinity) || String(b.jour ?? '').localeCompare(String(a.jour ?? '')) || String(a.id).localeCompare(String(b.id)));
}
