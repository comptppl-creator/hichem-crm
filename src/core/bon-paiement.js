// Bon de paiement (A4) : pièce justificative d'un paiement SORTANT (salaire, acompte, prime, frais…). Admin seul.
// Logique pure : aucun DOM, aucune horloge. Le numéro est dérivé du paiement (identique à chaque impression).
import { entier } from './money.js';
import { estJour } from './dates.js';
import { codeCourt, enteteEntreprise } from './documents.js';
import { cachetImprimable } from './cachet.js';

/** « BP-AAAAMMJJ-XXXX » : jour du paiement + empreinte de son identifiant. */
export function numeroBonPaiement(depense) {
  const jour = estJour(depense?.date) ? depense.date.replaceAll('-', '') : '00000000';
  return `BP-${jour}-${codeCourt(depense?.id)}`;
}

const net = (v, max = 200) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

/**
 * Données du bon : bénéficiaire (employé s'il y en a un, sinon le libellé de la dépense), montant, motif, mode (caisse), cachet.
 * Retourne null si la dépense est absente ou sans montant positif.
 */
export function donneesBonPaiement({ depense, employe = null, reglages, cachet = null } = {}) {
  if (!depense || !(entier(depense.montantDzd) > 0)) return null;
  const beneficiaire = net(employe?.nom, 60) || net(depense.libelle, 80);
  return {
    type: 'bon_paiement',
    numero: numeroBonPaiement(depense),
    date: estJour(depense.date) ? depense.date : '',
    entreprise: enteteEntreprise(reglages),
    beneficiaire,
    montantDzd: entier(depense.montantDzd),
    categorie: depense.categorie ?? '',
    motif: [net(depense.libelle), net(depense.note)].filter(Boolean).filter((x, i, a) => a.indexOf(x) === i).join(' — '),
    caisse: depense.caisse ?? null,
    periode: typeof depense.periode === 'string' ? depense.periode : '',
    cachet: cachetImprimable(cachet),
  };
}
