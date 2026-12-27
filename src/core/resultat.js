// Chiffre d'affaires, coût, résultat d'une période (docs/ARCHITECTURE.md §6.3, §7.9).

import { ErreurMetier } from './erreurs.js';
import { deltaSolde } from './remboursements.js';
import { entier, arrondi, usdCentsVersDzd } from './money.js';
import { estJour, dansPeriode } from './dates.js';
import { STATUTS_REALISES } from './constants.js';
import { soldesClients } from './debts.js';
import { construireAliases, rattacher } from './fusion-clients.js';
import { dettesApres } from './sponsors-ouverts.js';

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
    // Facturé 0 DA (nos propres comptes) : ce n'est pas une vente, son coût est une charge (pub pour nous).
    if (o.prixDzd === 0) { depensesDzd += coutOperation(o); continue; }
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

// -----------------------------------------------------------------------------
// Lot 35 (D35) — « Bénéfice encaissé » et « Bénéfice avec dettes ». Fonctions AJOUTÉES : `resultatPeriode` (§6.3, au fait
// générateur) et `rentabiliteParGroupe` ne changent pas. Entiers uniquement.
//   encaissé     = Σ encaissements réels de la période − coûts pub de la période − dépenses de la période
//   avec dettes  = encaissé + créances clients non encaissées à la FIN de la période
// -----------------------------------------------------------------------------

/**
 * Bénéfice encaissé et bénéfice avec dettes d'une période. Le coût et les dépenses sont EXACTEMENT ceux de
 * `resultatPeriode` (mêmes opérations réalisées, mêmes dépenses). `creancesDzd` : `creancesFinPeriode(...)` ;
 * `null` = non lisible → `beneficeAvecDettesDzd` est `null` (on n'invente rien).
 */
export function beneficesEncaisseEtAvecDettes({ operations = [], ventes = [], depenses = [], encaissements = [], remboursements = [] } = {}, du, au, creancesDzd = null) {
  const { coutDzd, depensesDzd } = resultatPeriode({ operations, ventes, depenses }, du, au);
  let encaisseDzd = 0;
  let nbEncaissements = 0;
  for (const e of liste(encaissements)) {
    if (!e || !dans(e.date, du, au)) continue;
    encaisseDzd += entier(e.montantDzd);
    nbEncaissements += 1;
  }
  // Les avances rendues sur la période ressortent de l'argent reçu (leur annulation les y remet).
  for (const r of liste(remboursements)) {
    if (r && dans(r.date, du, au)) encaisseDzd -= deltaSolde(r);
  }
  const beneficeEncaisseDzd = encaisseDzd - coutDzd - depensesDzd;
  const creances = creancesDzd === null || creancesDzd === undefined ? null : entier(creancesDzd);
  return {
    encaisseDzd,
    nbEncaissements,
    coutDzd,
    depensesDzd,
    beneficeEncaisseDzd,
    creancesDzd: creances,
    beneficeAvecDettesDzd: creances === null ? null : beneficeEncaisseDzd + creances,
  };
}

/**
 * Créances clients non encaissées à la fin de la période `au` : Σ max(0, solde du client à `au`).
 * Solde à `au` = solde actuel en cache (`client.soldeDzd`) − les mouvements POSTÉRIEURS à `au` (calculés par
 * `debts.soldesClients`, donc avec ses règles : une opération `probleme` ne compte pas ; vente = dette ; encaissement
 * = moins de dette). Opérations : date de commande `date` ; ventes et encaissements : `date`. Pour le mois en cours
 * il n'y a aucun mouvement postérieur : c'est la somme des soldes positifs. Sponsors ouverts (D20) : leurs lignes
 * postérieures à `au` sont retirées (voir sponsors-ouverts.dettesApres). D61 : `remboursements` (avances rendues) postérieurs à `au` sont retirés aussi.
 */
export function creancesFinPeriode({
  clients = [], operations = [], ventes = [], encaissements = [], remboursements = [], lignesSo, lignesOuvertes = [],
} = {}, au) {
  const apres = (x) => !!x && estJour(x.date) && x.date > au;
  // D59 : un mouvement d'un client fusionné compte sur la fiche principale (là où son solde est affiché)
  const alias = construireAliases(clients);
  const retenus = (l) => rattacher(liste(l).filter(apres), alias);
  const zeros = liste(clients).filter((c) => c && c.id !== undefined && c.id !== null).map((c) => ({ id: c.id, soldeOuvertureDzd: 0 }));
  // D61 : les avances rendues après `au` font remonter le solde actuel ; on les retire aussi (remboursement +, annulation −)
  const dettes = dettesApres(operations, lignesSo, lignesOuvertes, au);
  const delta = soldesClients(zeros, rattacher(dettes.operations, alias), retenus(ventes), retenus(encaissements),
    rattacher(dettes.lignes, alias), retenus(remboursements));
  let creancesDzd = 0;
  let nbClients = 0;
  for (const c of liste(clients)) {
    if (!c || !delta.has(c.id)) continue;
    const soldeFin = entier(c.soldeDzd) - delta.get(c.id);
    if (soldeFin > 0) { creancesDzd += soldeFin; nbClients += 1; }
  }
  return { creancesDzd, nbClients };
}
