// Fiche de paie mensuelle, avances, absences (docs/ARCHITECTURE.md §7.14, décisions D6 et D15).
import { entier, arrondi } from './money.js';
import { estMois } from './dates.js';
import { retenuesLegales } from './paie-pro.js';

const CATEGORIES_PAYE = ['salaire', 'acompte', 'prime'];
const JOURS_PAIE = 30; // décision D6 : journée = base / 30, quel que soit le mois

function indexMois(mois) {
  return Number(mois.slice(0, 4)) * 12 + Number(mois.slice(5, 7)) - 1;
}

/** Jours d'absence non justifiés de l'employé dans le mois (un par jour au plus). */
export function joursAbsenceNonJustifies(absences, employeId, mois) {
  const jours = new Set();
  for (const a of absences ?? []) {
    if (!a || a.employeId !== employeId || a.justifiee === true) continue;
    if (typeof a.date !== 'string' || a.date.slice(0, 7) !== mois || a.date.length !== 10) continue;
    jours.add(a.date);
  }
  return jours.size;
}

/** Retenue d'une avance pour un mois : montant réparti en n parts entières, le reste sur les premiers mois. */
export function retenueAvance(avance, mois) {
  if (!avance || avance.actif !== true) return 0;
  if (!estMois(mois) || !estMois(avance.debut)) return 0;
  const montant = entier(avance.montantDzd);
  const n = entier(avance.mois);
  if (montant <= 0 || n < 1) return 0;
  const k = indexMois(mois) - indexMois(avance.debut);
  if (k < 0 || k >= n) return 0;
  // Avance arrêtée : plus de retenue à partir de ce mois ; les mois d'avant gardent ce qui a été retenu.
  if (estMois(avance.arretMois) && mois >= avance.arretMois) return 0;
  const b = Math.floor(montant / n);
  const r = montant - b * n;
  return b + (k < r ? 1 : 0);
}

function depensesDe(depenses, employeId, mois) {
  return (depenses ?? []).filter((d) => d && d.employeId === employeId && d.periode === mois);
}

export function totalPaye(depenses, employeId, mois) {
  return depensesDe(depenses, employeId, mois)
    .filter((d) => CATEGORIES_PAYE.includes(d.categorie))
    .reduce((t, d) => t + entier(d.montantDzd), 0);
}

function statutPaie(net, paye, reste) {
  if (net === 0 && paye === 0) return 'rien';
  if (paye === 0) return 'non_paye';
  if (reste > 0) return 'partiel';
  if (reste < 0) return 'trop_paye';
  return 'solde';
}

/**
 * `avanceReporteeDzd` : reste d'avance non retenu les mois précédents (champ `avanceResteDzd` de la paie du mois précédent,
 * figée). La retenue du mois = échéance + report, plafonnée à ce que la paie peut absorber ; le surplus n'est jamais perdu :
 * il ressort en `avanceResteDzd` (à reporter sur le mois suivant).
 */
export function fichePaie({ employeId, mois, salaireBaseDzd, primeEquipeDzd, depenses = [], absences = [], avances = [], avanceReporteeDzd = 0, declareCnas = false, indemnitePanierDzd = 0, indemniteTransportDzd = 0 } = {}) {
  const base = Math.max(0, entier(salaireBaseDzd));
  const primeEquipe = Math.max(0, entier(primeEquipeDzd));
  const primesManuelles = depensesDe(depenses, employeId, mois)
    .filter((d) => d.categorie === 'prime')
    .reduce((t, d) => t + entier(d.montantDzd), 0);
  const paye = totalPaye(depenses, employeId, mois);
  const joursAbsence = joursAbsenceNonJustifies(absences, employeId, mois);
  const retenueAbsence = arrondi(base * joursAbsence / JOURS_PAIE);
  const echeance = (avances ?? [])
    .filter((a) => a && a.employeId === employeId)
    .reduce((t, a) => t + retenueAvance(a, mois), 0);
  const reportee = Math.max(0, entier(avanceReporteeDzd));
  // Indemnités de panier et de transport (montants du contrat, saisis par l'admin) : hors CNAS, imposables à l'IRG.
  const panier = Math.max(0, entier(indemnitePanierDzd));
  const transport = Math.max(0, entier(indemniteTransportDzd));
  const brut = base + primeEquipe + primesManuelles + panier + transport;
  // Salarié déclaré : CNAS 9 % sur la partie cotisable (base + primes − absences), IRG au barème sur cotisable − CNAS + indemnités.
  const legal = retenuesLegales(Math.max(0, base + primeEquipe + primesManuelles - retenueAbsence), declareCnas === true, panier + transport);
  const dues = echeance + reportee;
  const retenueAvances = Math.min(dues, legal.salaireNetDzd);
  const avanceReste = dues - retenueAvances;
  const net = Math.max(0, legal.salaireNetDzd - retenueAvances);
  const reste = net - paye;
  return {
    employeId, mois,
    baseDzd: base,
    primeEquipeDzd: primeEquipe,
    primesManuellesDzd: primesManuelles,
    indemnitePanierDzd: panier,
    indemniteTransportDzd: transport,
    joursAbsence,
    retenueAbsenceDzd: retenueAbsence,
    retenueAvancesDzd: retenueAvances,
    avanceEcheanceDzd: echeance,
    avanceReporteeDzd: reportee,
    avanceResteDzd: avanceReste,
    brutDzd: brut,
    ...legal,
    netDzd: net,
    payeDzd: paye,
    resteDzd: reste,
    statut: statutPaie(net, paye, reste),
  };
}

/**
 * Paie figée : base, prime d'équipe et retenues gardées ; payé, reste et statut recalculés depuis les dépenses. Une prime
 * manuelle versée APRÈS le gel s'ajoute au net : sinon elle serait comptée comme une avance sur le salaire figé.
 */
export function ficheFigee(ligne, depenses) {
  const primes = depensesDe(depenses, ligne?.employeId, ligne?.mois)
    .filter((d) => d.categorie === 'prime')
    .reduce((t, d) => t + entier(d.montantDzd), 0);
  const ajout = Math.max(0, primes - entier(ligne?.primesManuellesDzd));
  let net = entier(ligne?.netDzd) + ajout;
  let legal = {};
  if (ajout && ligne?.declareCnas === true) {
    // Salarié déclaré : la prime versée après le gel est soumise elle aussi (CNAS + IRG recalculés sur le nouveau soumis).
    legal = retenuesLegales(entier(ligne?.soumisDzd) + ajout, true, entier(ligne?.indemnitesDzd));
    net = Math.max(0, legal.salaireNetDzd - entier(ligne?.retenueAvancesDzd));
  }
  const paye = totalPaye(depenses, ligne?.employeId, ligne?.mois);
  const reste = net - paye;
  const primesApres = ajout
    ? { primesManuellesDzd: entier(ligne?.primesManuellesDzd) + ajout, brutDzd: entier(ligne?.brutDzd) + ajout, ...legal, netDzd: net }
    : {};
  return { ...ligne, ...primesApres, payeDzd: paye, resteDzd: reste, statut: statutPaie(net, paye, reste) };
}

/** 'depassement' si un salaire/acompte ferait payer plus que le net. */
export function avertissementPaiement(fiche, montantDzd, categorie) {
  if (categorie !== 'salaire' && categorie !== 'acompte') return null;
  return entier(fiche?.payeDzd) + entier(montantDzd) > entier(fiche?.netDzd) ? 'depassement' : null;
}
