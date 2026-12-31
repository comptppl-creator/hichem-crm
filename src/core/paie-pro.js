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

/** Prime à partir de laquelle l'employé est « extrêmement heureux » (🤩), quels que soient le minimum et le maximum. */
export const PRIME_JOIE_MAX_DZD = 7000;

/**
 * Emoji de plus en plus souriant quand la prime monte (aucun classement, aucune comparaison).
 * 🤩 dès PRIME_JOIE_MAX_DZD ; en dessous, la progression va du minimum jusqu'à ce seuil.
 */
export function emojiPrime({ primeDzd, minDzd } = {}) {
  const p = posInt(primeDzd);
  if (p >= PRIME_JOIE_MAX_DZD) return '🤩';
  if (p <= 0) return '😐';
  const mn = Math.min(posInt(minDzd), PRIME_JOIE_MAX_DZD - 1);
  const f = p <= mn ? 0 : (p - mn) / (PRIME_JOIE_MAX_DZD - mn);
  if (f >= 2 / 3) return '😄';
  if (f >= 1 / 3) return '😊';
  return '🙂';
}

/** Ligne publiée pour UN employé (collection paieEmploye/{employeId}). Pure : l'horodatage est ajouté par l'écriture. */
export function lignePaieEmploye({ employeId, mois, netDzd, primeDzd, primeMinDzd, primeMaxDzd } = {}) {
  return {
    employeId: String(employeId), mois,
    netDzd: posInt(netDzd), primeDzd: posInt(primeDzd), primeMinDzd: posInt(primeMinDzd), primeMaxDzd: posInt(primeMaxDzd),
  };
}

const txt = (v, max = 120) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

/**
 * Données « fiche de paie professionnelle » : employeur (réglages), salarié (dossier RH), salaire déclaré, congés, charges
 * patronales estimées. Pure : n'invente rien (champ absent = vide). Les montants déclarés viennent de l'admin, jamais recalculés.
 */
export function fichePro({ reglages, employe, dossier, soldeConges } = {}) {
  const e = reglages?.entreprise && typeof reglages.entreprise === 'object' ? reglages.entreprise : {};
  const d = dossier && typeof dossier === 'object' ? dossier : {};
  const declare = d.declare === true && [d.brutDzd, d.netDeclareDzd].every((v) => Number.isSafeInteger(v) && v > 0);
  const brut = declare ? d.brutDzd : 0;
  return {
    employeur: {
      raisonSociale: txt(e.nom, 60) || txt(reglages?.nomEntreprise, 60), adresse: [txt(e.adresse), txt(e.adresse2)].filter(Boolean).join(' — '),
      rc: txt(e.rc, 30), nif: txt(e.nif, 30), nis: txt(e.nis, 30), ai: txt(e.ai, 30), cnas: txt(e.cnas, 30),
    },
    salarie: {
      nom: txt(employe?.nom, 60), poste: txt(d.poste), matricule: txt(d.matricule, 30), numSs: txt(d.numSs, 30),
      contrat: txt(d.contrat, 30), dateEmbauche: typeof d.dateEmbauche === 'string' ? d.dateEmbauche : '',
    },
    // Situation CNAS du dossier : décide des retenues légales de la paie (le bulletin vérifie que les deux concordent).
    declareCnas: d.declare === true,
    // Ancienne saisie manuelle (brut/CNAS/IRG/net « déclarés ») : n'est plus imprimée ; gardée seulement pour signaler un écart.
    declare: declare ? {
      brutDzd: d.brutDzd, cnasDzd: posInt(d.cnasDzd), irgDzd: posInt(d.irgDzd), netDzd: d.netDeclareDzd,
      ...controleSalaireDeclare({ brutDzd: d.brutDzd, cnasDzd: d.cnasDzd, irgDzd: d.irgDzd, netDzd: d.netDeclareDzd }),
    } : null,
    conges: soldeConges ? { droit: posInt(soldeConges.droit), pris: posInt(soldeConges.pris), solde: Number.isSafeInteger(soldeConges.solde) ? soldeConges.solde : 0 } : null,
    chargesPatronalesDzd: declare ? chargesPatronalesEstimees(brut) : 0,
  };
}

// -----------------------------------------------------------------------------
// Retenues légales calculées (bulletin unique et cohérent, 30/12/2026).
// UN SEUL salaire par bulletin : brut = base + primes (− absences), puis CNAS salarié 9 %, imposable, IRG au barème,
// salaire net, avances, net à payer. Aucun montant « déclaré » séparé du salaire réellement payé.
// IRG : barème mensuel de l'article 104 du CIDTA (loi de finances 2022), abattement de 40 % (1 000 à 1 500 DA par mois),
// exonération jusqu'à 30 000 DA imposables, lissage entre 30 001 et 35 000 DA (× 137/51 − 27 925/8).
// À FAIRE VALIDER par le comptable (arrondi, primes non soumises, régimes particuliers non gérés ici).
// -----------------------------------------------------------------------------

/** Tranches mensuelles : [plafond de la tranche (DA), taux %]. */
export const BAREME_IRG_MENSUEL = Object.freeze([[20000, 0], [40000, 23], [80000, 27], [160000, 30], [320000, 33], [Infinity, 35]]);
export const SEUIL_EXONERATION_IRG = 30000;
export const FIN_LISSAGE_IRG = 35000;
export const ABATTEMENT_IRG = Object.freeze({ pct: 40, minDzd: 1000, maxDzd: 1500 });

/** Imposable arrondi à la dizaine de dinars inférieure (pratique des tables de la DGI). */
export const imposableArrondi = (imposableDzd) => Math.floor(posInt(imposableDzd) / 10) * 10;

/** Impôt du barème (avant abattement), en DA, non arrondi. */
export function irgBareme(imposableDzd) {
  const r = imposableArrondi(imposableDzd);
  let bas = 0;
  let impot = 0;
  for (const [plafond, taux] of BAREME_IRG_MENSUEL) {
    if (r <= bas) break;
    impot += (Math.min(r, plafond) - bas) * taux / 100;
    bas = plafond;
  }
  return impot;
}

/** IRG mensuel retenu sur un salaire imposable (DA entiers, jamais négatif). */
export function irgMensuel(imposableDzd) {
  const r = imposableArrondi(imposableDzd);
  if (r <= SEUIL_EXONERATION_IRG) return 0;
  const bareme = irgBareme(r);
  const abattement = Math.min(ABATTEMENT_IRG.maxDzd, Math.max(ABATTEMENT_IRG.minDzd, bareme * ABATTEMENT_IRG.pct / 100));
  let irg = Math.max(0, bareme - abattement);
  if (r <= FIN_LISSAGE_IRG) irg = Math.max(0, irg * 137 / 51 - 27925 / 8);
  return Math.round(irg);
}

/** Salaire national minimum garanti (décret présidentiel 26-01, en vigueur au 1er janvier 2026). */
export const SNMG_DZD = 24000;

/**
 * Retenues légales. `soumisDzd` = partie cotisable (base + primes − absences) ; `indemnitesDzd` = panier + transport :
 * HORS assiette CNAS mais imposables à l'IRG. Salarié non déclaré : aucune retenue (le bulletin le signale).
 * Renvoie { declareCnas, soumisDzd, indemnitesDzd, cnasDzd, imposableDzd, irgDzd, salaireNetDzd, chargesPatronalesDzd }.
 */
export function retenuesLegales(soumisDzd, declareCnas, indemnitesDzd = 0) {
  const soumis = posInt(soumisDzd);
  const indem = posInt(indemnitesDzd);
  if (declareCnas !== true) {
    return { declareCnas: false, soumisDzd: soumis, indemnitesDzd: indem, cnasDzd: 0, imposableDzd: soumis + indem, irgDzd: 0, salaireNetDzd: soumis + indem, chargesPatronalesDzd: 0 };
  }
  const cnas = cnasPropose(soumis);
  const imposable = soumis - cnas + indem;
  const irg = irgMensuel(imposable);
  return {
    declareCnas: true, soumisDzd: soumis, indemnitesDzd: indem, cnasDzd: cnas, imposableDzd: imposable, irgDzd: irg,
    salaireNetDzd: Math.max(0, imposable - irg), chargesPatronalesDzd: chargesPatronalesEstimees(soumis),
  };
}

/**
 * Jours de congé annuel acquis au minimum légal (loi 90-11, art. 41 : 2,5 jours par mois de travail, 30 jours au plus),
 * de janvier (ou du mois d'embauche) jusqu'au mois du bulletin inclus. Sert seulement à AVERTIR si le droit saisi est plus bas.
 */
export function congesMinimumLegal({ mois, dateEmbauche } = {}) {
  if (typeof mois !== 'string' || !/^\d{4}-\d{2}$/.test(mois)) return 0;
  const annee = Number(mois.slice(0, 4));
  const fin = Number(mois.slice(5, 7));
  let debut = 1;
  if (typeof dateEmbauche === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateEmbauche)) {
    const a = Number(dateEmbauche.slice(0, 4));
    if (a > annee) return 0;
    if (a === annee) debut = Number(dateEmbauche.slice(5, 7)) + (Number(dateEmbauche.slice(8, 10)) > 1 ? 1 : 0);
  }
  const moisTravailles = Math.max(0, fin - debut + 1);
  return Math.min(30, Math.floor(moisTravailles * 2.5));
}
