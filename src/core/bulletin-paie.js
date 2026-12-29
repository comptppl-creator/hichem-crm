// Bulletin de paie et reçu de paiement d'un salaire (D51, §44) — données des documents imprimables A4.
// Logique pure : aucun texte traduit, aucune horloge, aucun DOM. RIEN n'est recalculé ici : tous les chiffres viennent de la
// fiche de paie déjà calculée par core/payroll (`fichePaie` ou `ficheFigee`) ; ce module ne fait que les ranger (et
// additionne, pour l'affichage seulement, les deux lignes de primes).
// Données PRIVÉES : réservées à l'admin (`peutOuvrirBulletin`), comme l'écran Paie, `contratsPaie` et `paieMois` (règles).
import { entier } from './money.js';
import { estJour, estMois } from './dates.js';
import { codeCourt, enteteEntreprise } from './documents.js';
import { cachetImprimable } from './cachet.js';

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
    brutDzd: entier(fiche.brutDzd),
    netDzd: entier(fiche.netDzd),
    payeDzd: entier(fiche.payeDzd),
    resteDzd: entier(fiche.resteDzd),
    statut: fiche.statut ?? 'rien',
    paiements: paiementsEmploye(depenses, employe.id, mois),
  };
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
