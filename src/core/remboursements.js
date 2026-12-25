// Remboursement d'une avance client (docs/ARCHITECTURE.md §44, décision D51).
// Logique pure : aucun texte traduit, aucune horloge, aucun DOM, aucun Firebase. Les arguments ne sont jamais modifiés.
//
// Modèle d'argent : un client en AVANCE a un solde < 0 (§6.1). « Rendre l'avance » = une écriture APPEND-ONLY dans la
// collection `remboursements` : la caisse qui paie DIMINUE (ligne 'RMB', sortie) et le solde du client REMONTE d'autant
// (l'avance diminue). Les deux effets se recalculent à partir des écritures (debts.soldesClients, ledger.lignesCaisse).
// Aucune suppression, aucune modification : une erreur se corrige par une écriture inverse (type 'annulation', motif
// obligatoire, id déterministe `ann_<id du remboursement>` → impossible d'annuler deux fois la même écriture).
import { entier } from './money.js';
import { estJour } from './dates.js';
import { CAISSES_DZD, MAX_DZD } from './constants.js';

export const TYPES_REMBOURSEMENT = Object.freeze(['remboursement', 'annulation']);
/** Caisses qui peuvent payer un remboursement : celles qui existent en dinars (liquide, BaridiMob). */
export const CAISSES_REMBOURSEMENT = CAISSES_DZD;
export const MAX_MOTIF_REMBOURSEMENT = 200;

const liste = (v) => (Array.isArray(v) ? v : []);
const vide = (v) => v === null || v === undefined || (typeof v === 'string' && v.trim() === '');

/** Avance disponible d'un client (DA) : max(0, −solde). 0 si le client doit de l'argent ou est soldé. */
export function avanceDisponibleDzd(client) {
  return Math.max(0, -entier(client?.soldeDzd));
}

/**
 * Fiche FUSIONNÉE (D59) : avance disponible = SOMME des avances de chaque client (principal + absorbés), chacune = max(0, −solde propre).
 * Ce n'est pas le solde net affiché : le plafond des règles Firestore est PAR CLIENT visé (montant ≤ avance de ce client).
 * `composants` = [{ id, nom, soldeDzd }] (soldes enregistrés de chaque client, le principal en premier).
 */
export function avanceFusionDzd(composants) {
  return liste(composants).reduce((s, c) => s + avanceDisponibleDzd(c), 0);
}

/**
 * Répartit `montantDzd` entre les clients d'origine (principal d'abord, puis les absorbés dans l'ordre reçu) : chaque part ≤ l'avance
 * de son client, donc un remboursement par client d'origine, compatible avec les règles. → { parts: [{ id, nom, montantDzd }], resteDzd }
 * (`resteDzd` > 0 = le montant dépasse l'avance totale : à refuser). N'écrit rien, ne modifie pas ses arguments.
 */
export function repartirAvance(composants, montantDzd) {
  let reste = Number.isInteger(montantDzd) && montantDzd > 0 ? montantDzd : 0;
  const parts = [];
  for (const c of liste(composants)) {
    if (reste <= 0) break;
    const p = Math.min(reste, avanceDisponibleDzd(c));
    if (p > 0) { parts.push({ id: c.id, nom: String(c.nom ?? ''), montantDzd: p }); reste -= p; }
  }
  return { parts, resteDzd: reste };
}

/** Variation du solde client portée par une écriture : remboursement +montant (l'avance diminue), annulation −montant. */
export function deltaSolde(r) {
  if (!r) return 0;
  const m = entier(r.montantDzd);
  if (m <= 0) return 0;
  return r.type === 'annulation' ? -m : r.type === 'remboursement' ? m : 0;
}

/** Id déterministe de l'écriture inverse d'un remboursement : une seule annulation possible par remboursement. */
export const idAnnulation = (idRemboursement) => `ann_${idRemboursement}`;

/** Est-ce un remboursement qui a déjà été annulé ? `toutes` = écritures de la collection (au moins celles du client). */
export function estAnnule(remboursement, toutes) {
  if (!remboursement || remboursement.type !== 'remboursement') return false;
  return liste(toutes).some((x) => x && x.type === 'annulation' && x.annuleId === remboursement.id);
}

/**
 * Validation structurelle d'une saisie de remboursement (erreurs {champ, code}, codes de core/erreurs).
 * `motifRequis` (D61) : un employé (rôle équipe) DOIT écrire un motif ; l'admin peut le laisser vide (comportement D51).
 */
export function validerRemboursement(saisie, { client, depuis = null, today = null, motifRequis = false, plafond = true } = {}) {
  const s = saisie !== null && typeof saisie === 'object' ? saisie : {};
  const erreurs = [];
  const err = (champ, code) => erreurs.push({ champ, code });
  if (!client || vide(s.clientId) || s.clientId !== client.id) err('clientId', 'client_introuvable');
  if (vide(s.date)) err('date', 'requis');
  else if (!estJour(s.date)) err('date', 'date_invalide');
  else if (depuis && s.date < depuis) err('date', 'date_verrouillee');
  else if (today && s.date > today) err('date', 'date_future');      // l'argent sort le jour où il est rendu
  if (vide(s.caisse)) err('caisse', 'requis');
  else if (!CAISSES_REMBOURSEMENT.includes(s.caisse)) err('caisse', 'valeur_inconnue');
  if (vide(s.montantDzd)) err('montantDzd', 'requis');
  else if (typeof s.montantDzd !== 'number' || !Number.isInteger(s.montantDzd)) err('montantDzd', 'montant_invalide');
  else if (s.montantDzd < 1) err('montantDzd', 'positif_attendu');
  else if (s.montantDzd > MAX_DZD) err('montantDzd', 'trop_grand');
  else if (plafond && client && s.montantDzd > avanceDisponibleDzd(client)) err('montantDzd', 'trop_grand'); // plafond : jamais plus que l'avance
  if (!vide(s.motif)) {
    if (typeof s.motif !== 'string') err('motif', 'valeur_inconnue');
    else if (s.motif.length > MAX_MOTIF_REMBOURSEMENT) err('motif', 'trop_long');
  } else if (motifRequis) err('motif', 'motif_requis');
  return { ok: erreurs.length === 0, erreurs };
}

/**
 * Validation d'une annulation (écriture inverse). `original` = le remboursement à corriger ; `toutes` = écritures connues
 * du client (pour refuser une 2ᵉ annulation). Motif OBLIGATOIRE.
 */
export function validerAnnulation(saisie, { original, toutes = [], depuis = null, today = null } = {}) {
  const s = saisie !== null && typeof saisie === 'object' ? saisie : {};
  const erreurs = [];
  const err = (champ, code) => erreurs.push({ champ, code });
  if (!original || original.type !== 'remboursement') err('annuleId', 'inconnue');
  else if (estAnnule(original, toutes)) err('annuleId', 'doublon');
  if (vide(s.date)) err('date', 'requis');
  else if (!estJour(s.date)) err('date', 'date_invalide');
  else if (depuis && s.date < depuis) err('date', 'date_verrouillee');
  else if (today && s.date > today) err('date', 'date_future');
  else if (original && estJour(original.date) && s.date < original.date) err('date', 'date_invalide');
  if (vide(s.motif)) err('motif', 'motif_requis');
  else if (typeof s.motif !== 'string') err('motif', 'valeur_inconnue');
  else if (s.motif.length > MAX_MOTIF_REMBOURSEMENT) err('motif', 'trop_long');
  return { ok: erreurs.length === 0, erreurs };
}

/**
 * Aperçu AVANT l'écriture : avance restante, solde de la caisse après paiement, et les confirmations à demander
 * (`caisse_negative` : la caisse deviendrait négative → avertissement, pas un blocage). `soldesCaisses` = { liquide, baridimob, usdt }.
 */
export function controleRemboursement({ client, montantDzd, caisse, soldesCaisses } = {}) {
  const montant = entier(montantDzd);
  const avance = avanceDisponibleDzd(client);
  const s = soldesCaisses && typeof soldesCaisses === 'object' ? soldesCaisses : null;
  const caisseApresDzd = s && CAISSES_REMBOURSEMENT.includes(caisse) ? entier(s[caisse]) - montant : null;
  const confirmations = [];
  if (caisseApresDzd !== null && caisseApresDzd < 0) confirmations.push('caisse_negative');
  return { avanceDzd: avance, avanceApresDzd: Math.max(0, avance - montant), caisseApresDzd, confirmations };
}

/** Document stocké (sans métadonnées) d'un remboursement. */
export function documentRemboursement({ client, saisie }) {
  return {
    clientId: client.id,
    clientNom: String(client.nom ?? '').slice(0, 80),
    type: 'remboursement',
    date: saisie.date,
    caisse: saisie.caisse,
    montantDzd: saisie.montantDzd,
    motif: typeof saisie.motif === 'string' ? saisie.motif.trim() : '',
    annuleId: null,
  };
}

/** Document stocké (sans métadonnées) de l'écriture inverse d'un remboursement. */
export function documentAnnulation({ original, saisie }) {
  return {
    clientId: original.clientId,
    clientNom: String(original.clientNom ?? '').slice(0, 80),
    type: 'annulation',
    date: saisie.date,
    caisse: original.caisse,
    montantDzd: original.montantDzd,
    motif: String(saisie.motif).trim(),
    annuleId: original.id,
  };
}

/** Écritures d'un client, de la plus récente à la plus ancienne (date, puis createdAt, puis id). */
export function remboursementsDuClient(clientId, toutes) {
  return liste(toutes).filter((x) => x && x.clientId === clientId).sort((a, b) => {
    const d = String(b.date ?? '').localeCompare(String(a.date ?? ''));
    if (d !== 0) return d;
    const t = entier(b.createdAt) - entier(a.createdAt);
    return t !== 0 ? t : String(b.id ?? '').localeCompare(String(a.id ?? ''));
  });
}

/** Total net rendu à un client (remboursements − annulations), en DA. */
export function totalRenduDzd(clientId, toutes) {
  let s = 0;
  for (const x of liste(toutes)) if (x && x.clientId === clientId) s += deltaSolde(x);
  return s;
}

/**
 * Remboursements saisis par un compte (`createdBy === uid`) le jour `jour`, hors ceux déjà annulés (D61, rapport de fin de service :
 * l'argent rendu sort de SA caisse). → { nb, totalDzd, liquideDzd, baridimobDzd }. `toutes` = écritures de la collection.
 */
export function rendusParCompte(toutes, { uid, jour } = {}) {
  const res = { nb: 0, totalDzd: 0, liquideDzd: 0, baridimobDzd: 0 };
  if (!uid || !estJour(jour)) return res;
  const l = liste(toutes);
  for (const r of l) {
    if (!r || r.type !== 'remboursement' || r.createdBy !== uid || r.date !== jour || estAnnule(r, l)) continue;
    const m = entier(r.montantDzd);
    if (m <= 0) continue;
    res.nb += 1;
    res.totalDzd += m;
    if (r.caisse === 'liquide') res.liquideDzd += m;
    else if (r.caisse === 'baridimob') res.baridimobDzd += m;
  }
  return res;
}
