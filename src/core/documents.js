// Documents imprimables : reçu / facture et relevé client (docs/ARCHITECTURE.md §7.19).
// Logique pure : aucun texte traduit, aucun DOM, aucune horloge, aucun hasard. Les arguments ne sont jamais modifiés.
import { entier } from './money.js';
import { estJour } from './dates.js';
import { historiqueClient } from './debts.js';
import { lienWhatsApp, noteAffichable } from './text.js';

/** Empreinte stable (FNV-1a 32 bits) d'un texte → 4 caractères [0-9A-Z]. Même texte = même résultat, toujours. */
export function codeCourt(texte) {
  let h = 0x811c9dc5;
  const s = String(texte ?? '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return (h % 1_679_616).toString(36).toUpperCase().padStart(4, '0');
}

/**
 * Numéro d'un document : « R-AAAAMMJJ-XXXX » (reçu d'un paiement) ou « F-AAAAMMJJ-XXXX » (facture d'un sponsoring ou
 * d'une vente). Dérivé du jour du document et de son identifiant : jamais aléatoire, identique à chaque impression.
 */
export function numeroDocument(type, doc) {
  const prefixe = type === 'encaissement' ? 'R' : 'F';
  const jour = estJour(doc?.date) ? doc.date.replaceAll('-', '') : '00000000';
  return `${prefixe}-${jour}-${codeCourt(doc?.id)}`;
}

/** Nom d'entreprise et coordonnées de l'en-tête, avec repli sur `nomEntreprise`. */
export function enteteEntreprise(reglages) {
  const e = reglages?.entreprise && typeof reglages.entreprise === 'object' ? reglages.entreprise : {};
  const net = (v) => (typeof v === 'string' ? v.trim() : '');
  return {
    nom: net(e.nom) || net(reglages?.nomEntreprise),
    telephone: net(e.telephone),
    adresse: net(e.adresse),
  };
}

const CLE_TYPE = { operation: 'operations', vente: 'ventes', encaissement: 'encaissements' };

/**
 * Données d'un reçu ou d'une facture. `type` : 'encaissement' | 'operation' | 'vente'.
 * `resteDuDzd` = solde du client juste après ce document (négatif = avance), tiré du relevé chronologique.
 * Renvoie null si le document est introuvable ou n'appartient pas au client.
 */
export function donneesRecu(type, id, { client, operations, ventes, encaissements, reglages, lignesOuvertes = [], remboursements = [] } = {}) {
  if (!client || !CLE_TYPE[type]) return null;
  const sources = { operations, ventes, encaissements };
  const doc = (Array.isArray(sources[CLE_TYPE[type]]) ? sources[CLE_TYPE[type]] : []).find((x) => x && x.id === id);
  if (!doc || doc.clientId !== client.id) return null;
  const histo = historiqueClient(client, operations, ventes, encaissements, lignesOuvertes, remboursements);
  let ligne = histo.find((l) => l.ref && l.ref.id === id && l.ref.col === CLE_TYPE[type]);
  // Saisie « avec paiement » : la dette et son paiement partagent date et instant ; le solde annoncé est celui
  // d'après les deux, sinon la facture réclamait la somme déjà payée.
  if (ligne && ligne.ts > 0) ligne = histo.filter((l) => l.date === ligne.date && l.ts === ligne.ts).at(-1);
  let lignes;
  let montantDzd;
  if (type === 'encaissement') {
    montantDzd = entier(doc.montantDzd);
    lignes = [{ cle: 'paiement', libelle: noteAffichable(doc.note), caisse: doc.caisse ?? null, montantDzd, montantUsdCents: entier(doc.montantUsdCents) }];
  } else if (type === 'vente') {
    montantDzd = entier(doc.prixDzd);
    lignes = [{ cle: 'vente', libelle: doc.libelle ?? '', sousType: doc.type ?? null, montantDzd }];
  } else {
    montantDzd = entier(doc.prixDzd);
    lignes = [{ cle: 'sponsoring', libelle: doc.libelle ?? '', plateforme: doc.plateforme ?? null,
      dureeJours: entier(doc.dureeJours) || null, debut: estJour(doc.jourExecution) ? doc.jourExecution : null, montantDzd }];
  }
  return {
    type,
    numero: numeroDocument(type, doc),
    date: estJour(doc.date) ? doc.date : '',
    entreprise: enteteEntreprise(reglages),
    client: { id: client.id, nom: client.nom ?? '', telephone: client.telephone ?? '' },
    lignes,
    montantDzd,
    resteDuDzd: ligne ? ligne.soldeDzd : entier(client.soldeDzd),
    annule: type === 'operation' && doc.statut === 'probleme',
  };
}

/** Lien WhatsApp d'un message : vers le client si son numéro est lisible, sinon sans destinataire (on choisit le contact). */
export function lienWhatsAppDocument(telephone, message) {
  return lienWhatsApp(telephone, message) ?? `https://wa.me/?text=${encodeURIComponent(message ?? '')}`;
}

/**
 * Relevé d'un client entre `du` et `au` (bornes incluses, facultatives).
 * `soldeDebutDzd` = solde juste avant `du` (ouverture comprise) ; `soldeFinDzd` = solde à la fin de `au`.
 * Les lignes sont celles de core/debts.historiqueClient comprises dans la période (sponsors ouverts en cours compris :
 * une ligne par sponsor, datée de son dernier jour facturé).
 */
export function releveClient({ client, operations, ventes, encaissements, lignesOuvertes = [], remboursements = [] } = {}, { du = null, au = null } = {}) {
  const histo = historiqueClient(client, operations, ventes, encaissements, lignesOuvertes, remboursements);
  const debut = estJour(du) ? du : null;
  const fin = estJour(au) ? au : null;
  let soldeDebutDzd = 0;
  let soldeFinDzd = 0;
  const lignes = [];
  for (const l of histo) {
    const avant = debut !== null && l.date < debut; // l'ouverture (date '') est toujours « avant »
    const apres = fin !== null && l.date > fin;
    if (avant) { soldeDebutDzd = l.soldeDzd; soldeFinDzd = l.soldeDzd; continue; }
    if (apres) continue;
    lignes.push(l);
    soldeFinDzd = l.soldeDzd;
  }
  if (debut === null && lignes.length) {
    // sans début : le solde de départ est celui d'avant la première ligne
    soldeDebutDzd = lignes[0].soldeDzd - lignes[0].debitDzd + lignes[0].creditDzd;
  }
  return {
    du: debut, au: fin, soldeDebutDzd, soldeFinDzd, lignes,
    totalDebitDzd: lignes.reduce((s, l) => s + l.debitDzd, 0),
    totalCreditDzd: lignes.reduce((s, l) => s + l.creditDzd, 0),
  };
}
