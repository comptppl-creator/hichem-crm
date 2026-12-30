// Bulletin de paie et reçu de paiement d'un salaire (D51, §44) — données des documents imprimables A4.
// Logique pure : aucun texte traduit, aucune horloge, aucun DOM. RIEN n'est recalculé ici : tous les chiffres viennent de la
// fiche de paie déjà calculée par core/payroll (`fichePaie` ou `ficheFigee`) ; ce module ne fait que les ranger (et
// additionne, pour l'affichage seulement, les deux lignes de primes).
// Données PRIVÉES : réservées à l'admin (`peutOuvrirBulletin`), comme l'écran Paie, `contratsPaie` et `paieMois` (règles).
import { entier } from './money.js';
import { estJour, estMois } from './dates.js';
import { codeCourt, enteteEntreprise } from './documents.js';
import { cachetImprimable } from './cachet.js';
import { cnasPropose, irgMensuel, congesMinimumLegal, SNMG_DZD } from './paie-pro.js';

export const CATEGORIES_PAIEMENT_SALAIRE = Object.freeze(['salaire', 'acompte', 'prime']);

/** Seul l'admin ouvre un bulletin ou un reçu de paie (jamais l'équipe, même le sien ; jamais l'assistante). */
export function peutOuvrirBulletin(role) {
  return role === 'admin';
}

/** Numéro stable d'un bulletin : « B-AAAAMM-XXXX » (mois + empreinte de l'employé), identique à chaque impression. */
export function numeroBulletin(employeId, mois) {
  const m = estMois(mois) ? mois.replace('-', '') : '000000';
  return `B-${m}-${codeCourt(employeId)}`;
}

/** Numéro stable d'un reçu de paiement de salaire : « P-AAAAMMJJ-XXXX ». */
export function numeroRecuPaie(depense) {
  const jour = estJour(depense?.date) ? depense.date.replaceAll('-', '') : '00000000';
  return `P-${jour}-${codeCourt(depense?.id)}`;
}

/** Paiements (salaire, acompte, prime) d'un employé pour un mois, du plus ancien au plus récent. */
export function paiementsEmploye(depenses, employeId, mois) {
  return (Array.isArray(depenses) ? depenses : [])
    .filter((d) => d && d.employeId === employeId && d.periode === mois && CATEGORIES_PAIEMENT_SALAIRE.includes(d.categorie))
    .map((d) => ({ id: d.id, date: estJour(d.date) ? d.date : '', categorie: d.categorie, caisse: d.caisse ?? null, montantDzd: entier(d.montantDzd), note: d.note ?? '' }))
    .sort((a, b) => a.date.localeCompare(b.date) || String(a.id).localeCompare(String(b.id)));
}

/**
 * Bulletin d'un employé pour un mois. `fiche` = résultat de core/payroll (déjà calculé) ; renvoie null sans fiche ou sans employé.
 * `primesDzd` = prime d'équipe + primes manuelles (somme d'affichage).
 */
/** Titre de poste (dossier RH), seulement s'il est rempli : texte nettoyé, 120 caractères au plus. */
export const posteImprimable = (poste) => (typeof poste === 'string' ? poste.replace(/\s+/g, ' ').trim().slice(0, 120) : '');

const indemnites = (f) => entier(f.indemnitePanierDzd) + entier(f.indemniteTransportDzd);
/** Partie cotisable d'une ancienne paie figée (sans champs de retenues légales). */
const sansRetenue = (f) => Math.max(0, entier(f.brutDzd) - indemnites(f) - entier(f.retenueAbsenceDzd));

export function donneesBulletin({ fiche, employe, mois, depenses = [], reglages, poste, pro = null, cachet = null } = {}) {
  if (!fiche || !employe || !estMois(mois) || fiche.employeId !== employe.id) return null;
  return {
    type: 'bulletin',
    numero: numeroBulletin(employe.id, mois),
    mois,
    entreprise: enteteEntreprise(reglages),
    employe: { id: employe.id, nom: employe.nom ?? '', poste: posteImprimable(poste || pro?.salarie?.poste) },
    pro: pro && typeof pro === 'object' ? pro : null,
    cachet: cachetImprimable(cachet),
    baseDzd: entier(fiche.baseDzd),
    primeEquipeDzd: entier(fiche.primeEquipeDzd),
    primesManuellesDzd: entier(fiche.primesManuellesDzd),
    primesDzd: entier(fiche.primeEquipeDzd) + entier(fiche.primesManuellesDzd),
    joursAbsence: entier(fiche.joursAbsence),
    retenueAbsenceDzd: entier(fiche.retenueAbsenceDzd),
    retenueAvancesDzd: entier(fiche.retenueAvancesDzd),
    indemnitePanierDzd: entier(fiche.indemnitePanierDzd),
    indemniteTransportDzd: entier(fiche.indemniteTransportDzd),
    brutDzd: entier(fiche.brutDzd),
    // Un seul salaire : retenues légales de la paie elle-même (0 si le salarié n'est pas déclaré).
    declareCnas: fiche.declareCnas === true,
    soumisDzd: entier(fiche.soumisDzd ?? sansRetenue(fiche)),
    cnasDzd: entier(fiche.cnasDzd),
    imposableDzd: entier(fiche.imposableDzd ?? sansRetenue(fiche) + indemnites(fiche)),
    irgDzd: entier(fiche.irgDzd),
    salaireNetDzd: entier(fiche.salaireNetDzd ?? sansRetenue(fiche) + indemnites(fiche)),
    chargesPatronalesDzd: entier(fiche.chargesPatronalesDzd),
    netDzd: entier(fiche.netDzd),
    payeDzd: entier(fiche.payeDzd),
    resteDzd: entier(fiche.resteDzd),
    statut: fiche.statut ?? 'rien',
    paiements: paiementsEmploye(depenses, employe.id, mois),
  };
}

/**
 * Contrôle de cohérence d'un bulletin AVANT impression. Refait chaque calcul et compare :
 *   brut = base + primes + panier + transport ; soumis (cotisable) = base + primes − absences ; CNAS = 9 % du soumis
 *   (0 si non déclaré) ; imposable = soumis − CNAS + panier + transport ; base ≥ SNMG si déclaré ;
 *   IRG = barème (0 si non déclaré) ; salaire net = imposable − IRG ; net à payer = salaire net − avances ;
 *   déjà payé = somme des paiements listés ; reste = net à payer − déjà payé ; congés : solde = droit − pris ;
 *   situation CNAS de la paie = celle du dossier RH ; pas d'ancien brut « déclaré » différent du brut de la paie.
 * `erreurs` bloquent l'impression ; `avertissements` s'impriment en note (ex. droit à congé sous le minimum légal).
 * Chaque entrée : { code, valeurs } (les textes sont traduits par l'écran).
 */
export function verifierBulletin(b) {
  const erreurs = [];
  const avertissements = [];
  if (!b || b.type !== 'bulletin') return { ok: false, erreurs: [{ code: 'absent', valeurs: {} }], avertissements };
  const ko = (code, attendu, trouve) => erreurs.push({ code, valeurs: { attendu, trouve } });
  const egal = (code, attendu, trouve) => { if (attendu !== trouve) ko(code, attendu, trouve); };
  egal('primes', b.primeEquipeDzd + b.primesManuellesDzd, b.primesDzd);
  const indem = b.indemnitePanierDzd + b.indemniteTransportDzd;
  egal('brut', b.baseDzd + b.primeEquipeDzd + b.primesManuellesDzd + indem, b.brutDzd);
  egal('soumis', Math.max(0, b.brutDzd - indem - b.retenueAbsenceDzd), b.soumisDzd);
  egal('cnas', b.declareCnas ? cnasPropose(b.soumisDzd) : 0, b.cnasDzd);
  egal('imposable', b.soumisDzd - b.cnasDzd + indem, b.imposableDzd);
  egal('irg', b.declareCnas ? irgMensuel(b.imposableDzd) : 0, b.irgDzd);
  egal('salaire_net', Math.max(0, b.imposableDzd - b.irgDzd), b.salaireNetDzd);
  egal('net', Math.max(0, b.salaireNetDzd - b.retenueAvancesDzd), b.netDzd);
  egal('paye', (b.paiements ?? []).reduce((t, p) => t + entier(p.montantDzd), 0), b.payeDzd);
  egal('reste', b.netDzd - b.payeDzd, b.resteDzd);
  const p = b.pro;
  if (p?.conges) {
    egal('conges', p.conges.droit - p.conges.pris, p.conges.solde);
    const minimum = congesMinimumLegal({ mois: b.mois, dateEmbauche: p.salarie?.dateEmbauche });
    if (p.conges.droit < minimum) avertissements.push({ code: 'conges_minimum', valeurs: { droit: p.conges.droit, minimum } });
  }
  if (p && typeof p.declareCnas === 'boolean' && p.declareCnas !== b.declareCnas) {
    erreurs.push({ code: 'cnas_dossier', valeurs: { dossier: p.declareCnas, paie: b.declareCnas } });
  }
  if (p?.declare && entier(p.declare.brutDzd) > 0 && entier(p.declare.brutDzd) !== b.brutDzd) {
    erreurs.push({ code: 'ancien_brut', valeurs: { ancien: entier(p.declare.brutDzd), paie: b.brutDzd } });
  }
  // Salarié déclaré : le salaire de base (partie cotisable du contrat) ne descend jamais sous le SNMG.
  if (b.declareCnas && b.baseDzd < SNMG_DZD) erreurs.push({ code: 'snmg', valeurs: { attendu: SNMG_DZD, trouve: b.baseDzd } });
  if (!b.declareCnas) avertissements.push({ code: 'non_declare', valeurs: {} });
  return { ok: erreurs.length === 0, erreurs, avertissements };
}

/** Reçu d'un paiement de salaire (une dépense de paie). Null si ce n'est pas un paiement de salaire de cet employé. */
export function donneesRecuPaie({ depense, employe, reglages, poste, cachet = null } = {}) {
  if (!depense || !employe || depense.employeId !== employe.id || !CATEGORIES_PAIEMENT_SALAIRE.includes(depense.categorie)) return null;
  return {
    type: 'recu_paie',
    numero: numeroRecuPaie(depense),
    date: estJour(depense.date) ? depense.date : '',
    mois: estMois(depense.periode) ? depense.periode : '',
    entreprise: enteteEntreprise(reglages),
    employe: { id: employe.id, nom: employe.nom ?? '', poste: posteImprimable(poste) },
    cachet: cachetImprimable(cachet),
    categorie: depense.categorie,
    caisse: depense.caisse ?? null,
    montantDzd: entier(depense.montantDzd),
    note: depense.note ?? '',
  };
}
