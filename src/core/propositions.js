// =============================================================================
// src/core/propositions.js — Saisie par le compte « assistant » : propositions « à valider » (lot 24, D27).
//
// L'assistant externe ne crée JAMAIS d'argent : il dépose une PROPOSITION dans `propositionsAssistant/pa_{cle}`
// (création seule, statut `a_valider`). Rien ne compte (caisses, soldes, dettes, rapports) tant que l'admin n'a pas
// cliqué « Valider » : la validation crée alors la vraie écriture par la logique existante (data/metier.js), sous
// le MÊME identifiant que la proposition (refId = id de la proposition : trace et anti-doublon). « Refuser » pose un
// motif ; personne ne supprime.
//
// Module PUR (aucun accès réseau, aucune horloge) : contrat miroir de firestore.rules (bloc propositionsAssistant,
// paieAssistant, auditAssistant, compteursAssistant). Toute modification ici doit être reportée dans les règles.
// =============================================================================
import { CAISSES, CAISSES_DZD, CATEGORIES, CATEGORIES_PAIE, EXECUTANTS, PLATEFORMES, PLATEFORMES_ACHAT, RE_REFERENCE_ACHAT } from './constants.js';
import { estJour, estMois } from './dates.js';
import { tauxDeAchat, achatParReference } from './usd-purchases.js';
import { champCampagne } from './campagne-nom.js';
import { champPageId } from './par-page.js';
import { ACTIONS_PAGE, CHAMPS_PAGE, CHAMPS_ARCHIVE, validerPage, normaliserPage } from './client-pages.js';

// Lot 35 (D35) : `achat_usd` = achat de dollars/USDT proposé par l'assistante, validé vers `achatsUsd` (collection existante).
// D38 : `client_pages` = ajout / mise à jour d'une page (Facebook, Instagram, TikTok) dans la liste `pages` d'un client.
export const TYPES_PROPOSITION = ['frais', 'encaissement', 'sponsor', 'paie', 'achat_usd', 'client_pages'];
export const STATUTS_PROPOSITION = ['a_valider', 'validee', 'refusee'];
/** Plafond de propositions EN ATTENTE (compteur `compteursAssistant/propositions`, imposé par les règles). */
export const MAX_ATTENTE = 200;
/** Montants entiers bornés : DZD en dinars, USD en centimes (100 000 000 = 100 M DA ou 1 M $). */
export const MAX_MONTANT = 100_000_000;
export const MAX_MOTIF = 300;
export const RE_CLE = /^[A-Za-z0-9_-]{1,100}$/;
export const RE_ID_PROPOSITION = /^pa_[A-Za-z0-9_-]{1,100}$/;

/** Frais proposables : toutes les catégories SAUF la paie (la paie a son propre type, admin seulement). */
export const CATEGORIES_FRAIS = CATEGORIES.filter((c) => !CATEGORIES_PAIE.includes(c));
/** Lignes de paie proposables (l'avance sur salaire reste une action admin : elle crée un échéancier). */
export const CATEGORIES_PAIE_PROPOSABLES = ['salaire', 'acompte', 'prime'];

/** Champs EXACTS de chaque `payload` (aucun autre champ accepté). */
export const CHAMPS_PAYLOAD = {
  frais: ['date', 'categorie', 'libelle', 'caisse', 'montantDzd', 'montantUsdCents', 'note'],
  encaissement: ['clientId', 'clientNom', 'date', 'caisse', 'montantDzd', 'montantUsdCents', 'note'],
  sponsor: ['clientId', 'clientNom', 'offreId', 'libelle', 'plateforme', 'prixDzd', 'budgetUsdCents', 'dureeJours',
    'executePar', 'note'],
  paie: ['employeId', 'periode', 'categorie', 'date', 'caisse', 'montantDzd', 'montantUsdCents', 'note'],
  achat_usd: ['date', 'usdCents', 'dzd', 'plateforme', 'reference', 'note'],
  client_pages: ['clientId', 'action', 'page', 'note'],
};

/** Champs FACULTATIFS du payload : `campagne` (D44, texte ≤ 120) et `pageId` (D45, texte ≤ 80, format « plateforme:pageId », D47) pour un sponsor ; jamais exigés, jamais acceptés ailleurs. */
export const CHAMPS_PAYLOAD_FACULTATIFS = { sponsor: ['campagne', 'pageId'] };

/** Collection de la vraie écriture créée à la validation (même id que la proposition). */
export const COLLECTION_CIBLE = { frais: 'depenses', paie: 'depenses', encaissement: 'encaissements', sponsor: 'operations', achat_usd: 'achatsUsd', client_pages: 'clients' };

/** Identifiant du document cible : le même que la proposition, SAUF `client_pages` (c'est le client modifié). */
export const idCible = (prop) => (prop?.type === 'client_pages' ? prop?.payload?.clientId : prop?.id);

export const CHAMPS_CREATION = ['type', 'cle', 'payload', 'motif', 'source', 'statut', 'createdBy', 'creeLe'];
export const CHAMPS_VALIDATION = ['statut', 'refId', 'refCollection', 'valideePar', 'valideeLe'];
export const CHAMPS_REFUS = ['statut', 'motifRefus', 'refuseePar', 'refuseeLe'];

export const ACTIONS_AUDIT = ['creation', 'validation', 'refus'];
export const CHAMPS_AUDIT = ['action', 'propositionId', 'type', 'par', 'le', 'refId', 'motif'];

export const CHAMPS_PAIE_ASSISTANT = ['employeId', 'nom', 'mois', 'netDzd', 'payeDzd', 'resteDzd',
  'droitConges', 'congesPris', 'soldeConges', 'publieLe', 'publiePar'];

const estObjet = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const entier = (v) => typeof v === 'number' && Number.isSafeInteger(v);
const montantStrict = (v) => entier(v) && v > 0 && v <= MAX_MONTANT;
const montantPos = (v) => entier(v) && v >= 0 && v <= MAX_MONTANT;
const texteMax = (v, max) => typeof v === 'string' && v.length <= max;
const texteRequis = (v, max) => typeof v === 'string' && v.length > 0 && v.length <= max;
const RE_ID_DOC = /^[A-Za-z0-9_-]{1,128}$/;
const idDoc = (v) => typeof v === 'string' && RE_ID_DOC.test(v);
const idDocOuNull = (v) => v === null || idDoc(v);

/** Identifiant déterministe d'une proposition : 'pa_' + clé d'idempotence fournie par l'assistant. */
export function idProposition(cle) {
  if (typeof cle !== 'string' || !RE_CLE.test(cle)) throw new Error('cle_invalide');
  return `pa_${cle}`;
}
export const idAudit = (propositionId, action) => `${propositionId}_${action}`;

function verifierChamps(c, p, attendus, type) {
  const cles = Object.keys(p);
  const facultatifs = CHAMPS_PAYLOAD_FACULTATIFS[type] ?? [];
  for (const k of attendus) if (!(k in p)) c.push({ champ: k, code: 'requis' });
  for (const k of cles) if (!attendus.includes(k) && !facultatifs.includes(k)) c.push({ champ: k, code: 'champ_inconnu' });
}

function verifierArgent(c, p) {
  if (!CAISSES.includes(p.caisse)) c.push({ champ: 'caisse', code: 'valeur_inconnue' });
  if (!montantStrict(p.montantDzd)) c.push({ champ: 'montantDzd', code: 'montant_invalide' });
  if (p.caisse === 'usdt' ? !montantStrict(p.montantUsdCents) : p.montantUsdCents !== 0) {
    c.push({ champ: 'montantUsdCents', code: 'montant_invalide' });
  }
}

/** Valide le `payload` d'un type (miroir exact des règles). → {ok, erreurs:[{champ, code}]} */
export function validerPayload(type, p) {
  const c = [];
  if (!TYPES_PROPOSITION.includes(type)) return { ok: false, erreurs: [{ champ: 'type', code: 'valeur_inconnue' }] };
  if (!estObjet(p)) return { ok: false, erreurs: [{ champ: 'payload', code: 'requis' }] };
  verifierChamps(c, p, CHAMPS_PAYLOAD[type], type);
  if (!texteMax(p.note, MAX_MOTIF)) c.push({ champ: 'note', code: 'trop_long' });
  if (type === 'frais') {
    if (!estJour(p.date)) c.push({ champ: 'date', code: 'date_invalide' });
    if (!CATEGORIES_FRAIS.includes(p.categorie)) c.push({ champ: 'categorie', code: 'valeur_inconnue' });
    if (!texteRequis(p.libelle, 80)) c.push({ champ: 'libelle', code: 'requis' });
    verifierArgent(c, p);
  } else if (type === 'encaissement') {
    if (!idDocOuNull(p.clientId)) c.push({ champ: 'clientId', code: 'valeur_inconnue' });
    if (!texteRequis(p.clientNom, 80)) c.push({ champ: 'clientNom', code: 'requis' });
    if (!estJour(p.date)) c.push({ champ: 'date', code: 'date_invalide' });
    verifierArgent(c, p);
  } else if (type === 'sponsor') {
    if (!idDocOuNull(p.clientId)) c.push({ champ: 'clientId', code: 'valeur_inconnue' });
    if (!texteRequis(p.clientNom, 80)) c.push({ champ: 'clientNom', code: 'requis' });
    if (!idDocOuNull(p.offreId)) c.push({ champ: 'offreId', code: 'valeur_inconnue' });
    if (!texteRequis(p.libelle, 80)) c.push({ champ: 'libelle', code: 'requis' });
    if (!PLATEFORMES.includes(p.plateforme)) c.push({ champ: 'plateforme', code: 'valeur_inconnue' });
    if (!montantPos(p.prixDzd)) c.push({ champ: 'prixDzd', code: 'montant_invalide' });
    if (!montantPos(p.budgetUsdCents)) c.push({ champ: 'budgetUsdCents', code: 'montant_invalide' });
    if (!(entier(p.dureeJours) && p.dureeJours >= 1 && p.dureeJours <= 365)) c.push({ champ: 'dureeJours', code: 'valeur_inconnue' });
    if (!EXECUTANTS.includes(p.executePar)) c.push({ champ: 'executePar', code: 'valeur_inconnue' });
    // D44 : nom de la campagne FACULTATIF (texte ≤ 120 ; null / nombre refusés comme par les règles)
    if ('campagne' in p) {
      if (typeof p.campagne !== 'string' || p.campagne.length > 120) c.push({ champ: 'campagne', code: typeof p.campagne === 'string' ? 'trop_long' : 'valeur_inconnue' });
    }
    // D45/D47 : page du client FACULTATIVE : « plateforme:pageId » (ex. facebook:123) ou, ancien format, le pageId seul ; texte ≤ 80.
    // Son appartenance à client.pages (et qu'elle ne soit pas archivée) est contrôlée à la validation par l'admin.
    if ('pageId' in p) {
      if (typeof p.pageId !== 'string' || p.pageId.length > 80) c.push({ champ: 'pageId', code: typeof p.pageId === 'string' ? 'trop_long' : 'valeur_inconnue' });
    }
  } else if (type === 'paie') {
    if (!idDoc(p.employeId)) c.push({ champ: 'employeId', code: 'requis' });
    if (!estMois(p.periode)) c.push({ champ: 'periode', code: 'mois_invalide' });
    if (!CATEGORIES_PAIE_PROPOSABLES.includes(p.categorie)) c.push({ champ: 'categorie', code: 'valeur_inconnue' });
    if (!estJour(p.date)) c.push({ champ: 'date', code: 'date_invalide' });
    verifierArgent(c, p);
  } else if (type === 'achat_usd') {
    if (!estJour(p.date)) c.push({ champ: 'date', code: 'date_invalide' });
    if (!montantStrict(p.usdCents)) c.push({ champ: 'usdCents', code: 'montant_invalide' });
    if (!montantStrict(p.dzd)) c.push({ champ: 'dzd', code: 'montant_invalide' });
    else if (montantStrict(p.usdCents) && (p.dzd < p.usdCents || p.dzd > 10 * p.usdCents)) c.push({ champ: 'dzd', code: 'taux_invalide' });
    if (!PLATEFORMES_ACHAT.includes(p.plateforme)) c.push({ champ: 'plateforme', code: 'valeur_inconnue' });
    if (!(typeof p.reference === 'string' && RE_REFERENCE_ACHAT.test(p.reference))) c.push({ champ: 'reference', code: 'requis' });
  } else if (type === 'client_pages') {
    if (!idDoc(p.clientId)) c.push({ champ: 'clientId', code: 'requis' });
    if (p.action === undefined) c.push({ champ: 'action', code: 'requis' });
    else if (!ACTIONS_PAGE.includes(p.action)) c.push({ champ: 'action', code: 'valeur_inconnue' });
    if (!estObjet(p.page)) c.push({ champ: 'page', code: 'requis' });
    else {
      for (const e of validerPage(p.page).erreurs) c.push({ champ: `page.${e.champ}`, code: e.code });
      for (const k of CHAMPS_PAGE) if (!(k in p.page)) c.push({ champ: `page.${k}`, code: 'requis' });   // exactement 5 champs
      for (const k of CHAMPS_ARCHIVE) if (k in p.page) c.push({ champ: `page.${k}`, code: 'champ_inconnu' });   // D47 : l'archivage reste humain
    }
  }
  return { ok: c.length === 0, erreurs: c };
}

/**
 * Document de création (sans `creeLe`, posé par l'horodatage SERVEUR) → {id, doc}. Lève si invalide.
 * C'est exactement ce que l'assistant écrit (guide hors dépôt), avec `creeLe` = REQUEST_TIME.
 */
export function creerProposition({ type, cle, payload, motif = '' } = {}, { uid } = {}) {
  const id = idProposition(cle);
  if (typeof uid !== 'string' || !uid) throw new Error('uid_requis');
  const r = validerPayload(type, payload);
  if (!r.ok) throw Object.assign(new Error('payload_invalide'), { erreurs: r.erreurs });
  if (!texteMax(motif, MAX_MOTIF)) throw new Error('motif_trop_long');
  return { id, doc: { type, cle, payload: { ...payload }, motif, source: 'assistant', statut: 'a_valider', createdBy: uid } };
}

/** Validation complète d'une proposition lue (création ou décidée) ; `creeLe` doit être présent. */
export function validerProposition(id, d) {
  const c = [];
  if (!estObjet(d)) return { ok: false, erreurs: [{ champ: 'doc', code: 'requis' }] };
  if (typeof d.cle !== 'string' || !RE_CLE.test(d.cle) || id !== `pa_${d.cle}`) c.push({ champ: 'cle', code: 'valeur_inconnue' });
  const r = validerPayload(d.type, d.payload);
  c.push(...r.erreurs);
  if (!texteMax(d.motif, MAX_MOTIF)) c.push({ champ: 'motif', code: 'trop_long' });
  if (d.source !== 'assistant') c.push({ champ: 'source', code: 'valeur_inconnue' });
  if (!STATUTS_PROPOSITION.includes(d.statut)) c.push({ champ: 'statut', code: 'valeur_inconnue' });
  if (typeof d.createdBy !== 'string' || !d.createdBy) c.push({ champ: 'createdBy', code: 'requis' });
  if (d.creeLe == null) c.push({ champ: 'creeLe', code: 'requis' });
  const permis = [...CHAMPS_CREATION, ...(d.statut === 'validee' ? CHAMPS_VALIDATION : d.statut === 'refusee' ? CHAMPS_REFUS : [])];
  for (const k of Object.keys(d)) if (k !== 'id' && !permis.includes(k)) c.push({ champ: k, code: 'champ_inconnu' });
  if (d.statut === 'validee' && (d.refId !== idCible({ id, type: d.type, payload: d.payload }) || d.refCollection !== COLLECTION_CIBLE[d.type])) c.push({ champ: 'refId', code: 'valeur_inconnue' });
  if (d.statut === 'refusee' && !texteRequis(d.motifRefus, MAX_MOTIF)) c.push({ champ: 'motifRefus', code: 'requis' });
  return { ok: c.length === 0, erreurs: c };
}

/** Motif de refus nettoyé (1..300 caractères) ou null. */
export function motifRefusValide(m) {
  if (typeof m !== 'string') return null;
  const s = m.replace(/\s+/g, ' ').trim();
  return s.length >= 1 && s.length <= MAX_MOTIF ? s : null;
}

/**
 * Appel de la logique existante à exécuter pour VALIDER : {fonction, saisie} où `fonction` est le nom d'une
 * fonction de data/metier.js et `saisie.id` = id de la proposition (idempotent : rejouer ne double rien).
 * `clientId` : client choisi par l'admin si la proposition n'en désignait pas (ou un client inexistant).
 */
export function saisieDeValidation(prop, { reglages = {}, clientId = null, caisseDzd = null } = {}) {
  const p = prop?.payload ?? {};
  const id = prop?.id;
  if (typeof id !== 'string' || !RE_ID_PROPOSITION.test(id)) throw new Error('id_invalide');
  const usd = p.caisse === 'usdt' ? p.montantUsdCents : 0;
  switch (prop.type) {
    case 'frais':
      return { fonction: 'enregistrerDepense', saisie: {
        id, date: p.date, categorie: p.categorie, libelle: p.libelle, caisse: p.caisse, montantDzd: p.montantDzd,
        montantUsdCents: usd, employeId: null, periode: null, chargeFixeId: null, avanceId: null, note: p.note ?? '' } };
    case 'paie':
      return { fonction: 'payerSalaire', saisie: {
        id, employeId: p.employeId, periode: p.periode, categorie: p.categorie, montantDzd: p.montantDzd, caisse: p.caisse,
        montantUsdCents: usd, date: p.date, note: p.note ?? '' } };
    case 'encaissement': {
      const cli = clientId ?? p.clientId;
      if (!idDoc(cli)) throw new Error('client_requis');
      return { fonction: 'enregistrerEncaissement', saisie: {
        id, clientId: cli, date: p.date, caisse: p.caisse, montantDzd: p.montantDzd, montantUsdCents: usd, note: p.note ?? '' } };
    }
    case 'sponsor': {
      const cli = clientId ?? p.clientId;
      if (!idDoc(cli)) throw new Error('client_requis');
      return { fonction: 'enregistrerOperation', saisie: {
        id, clientId: cli, offreId: p.offreId ?? null, libelle: p.libelle, plateforme: p.plateforme, comptePubId: null,
        prixDzd: p.prixDzd, budgetUsdCents: p.budgetUsdCents, tauxAchat: reglages?.tauxAchat, dureeJours: p.dureeJours,
        executePar: p.executePar, note: p.note ?? '', ...champCampagne(p.campagne), ...champPageId(p.pageId) } };
    }
    case 'achat_usd': {
      // La caisse DZD qui a payé n'est pas dans la proposition : l'admin la choisit à la validation (jamais devinée).
      if (!CAISSES_DZD.includes(caisseDzd)) throw new Error('caisse_requise');
      return { fonction: 'enregistrerAchatUsd', saisie: {
        id, date: p.date, usdCents: p.usdCents, taux: tauxDeAchat(p.dzd, p.usdCents), totalDzd: p.dzd, caisseDzd,
        fournisseur: LIBELLE_PLATEFORME_ACHAT[p.plateforme] ?? '', plateforme: p.plateforme, reference: p.reference } };
    }
    case 'client_pages':
      // Pas d'argent : applique la page à la liste du client (data/propositions.js › transaction unique avec la décision).
      return { fonction: 'appliquerPageClient', saisie: { propositionId: id, clientId: p.clientId, action: p.action, page: normaliserPage(p.page) } };
    default:
      throw new Error('type_inconnu');
  }
}

const LIBELLE_PLATEFORME_ACHAT = { binance: 'Binance', bybit: 'Bybit', autre: 'Autre' };

/** Une date strictement avant le verrou `caisses.depuis` est refusée par la logique existante : on le dit, on ne contourne rien. */
export function dateVerrouilleeAchat(date, depuis) {
  return typeof depuis === 'string' && depuis !== '' && typeof date === 'string' && date < depuis;
}

/**
 * Validation EN LOT d'achats USD : sépare ceux qu'on peut valider de ceux qui sont bloqués, avec la raison.
 * `date_verrouillee` (avant `caisses.depuis`), `doublon_reference` (un achat de même référence existe déjà, hors celui de
 * la proposition elle-même : validation interrompue puis reprise), `doublon_lot` (même référence plus haut dans le lot).
 * Aucune écriture ici : pure.
 */
export function planifierLotAchats(propositions, { depuis = null, achatsUsd = [] } = {}) {
  const aValider = [];
  const bloquees = [];
  const vues = new Set();
  for (const p of propositions ?? []) {
    if (!p || p.type !== 'achat_usd' || p.statut !== 'a_valider') continue;
    const ref = p.payload?.reference;
    if (dateVerrouilleeAchat(p.payload?.date, depuis)) bloquees.push({ prop: p, raison: 'date_verrouillee' });
    else if (vues.has(ref)) bloquees.push({ prop: p, raison: 'doublon_lot' });
    else if (achatParReference(achatsUsd, ref, p.id)) bloquees.push({ prop: p, raison: 'doublon_reference' });
    else { aValider.push(p); vues.add(ref); }
  }
  return { aValider, bloquees };
}

/** La proposition désigne-t-elle un client à choisir par l'admin ? (encaissement / sponsor sans client connu) */
export function clientAChoisir(prop, idsClients) {
  if (!['encaissement', 'sponsor'].includes(prop?.type)) return false;
  const id = prop.payload?.clientId;
  return !id || !(idsClients instanceof Set ? idsClients.has(id) : (idsClients ?? []).includes(id));
}

/** Données d'affichage (aucun texte traduit : l'écran traduit les clés). */
export function resumeProposition(prop) {
  const p = prop?.payload ?? {};
  const montantDzd = prop?.type === 'sponsor' ? p.prixDzd : prop?.type === 'achat_usd' ? p.dzd : p.montantDzd;
  const usd = prop?.type === 'sponsor' ? p.budgetUsdCents : prop?.type === 'achat_usd' ? p.usdCents : p.montantUsdCents;
  return {
    type: prop?.type,
    montantDzd: entier(montantDzd) ? montantDzd : 0,
    montantUsdCents: entier(usd) ? usd : 0,
    date: p.date ?? null,
    libelle: p.libelle ?? '',
    clientNom: p.clientNom ?? '',
    categorie: p.categorie ?? null,
    caisse: p.caisse ?? null,
    employeId: p.employeId ?? null,
    periode: p.periode ?? null,
    plateforme: prop?.type === 'achat_usd' ? (p.plateforme ?? null) : null,
    reference: prop?.type === 'achat_usd' ? (p.reference ?? null) : null,
    taux: prop?.type === 'achat_usd' && montantStrict(p.dzd) && montantStrict(p.usdCents) ? tauxDeAchat(p.dzd, p.usdCents) : null,
    clientId: prop?.type === 'client_pages' ? (p.clientId ?? null) : null,
    action: prop?.type === 'client_pages' ? (p.action ?? null) : null,
    page: prop?.type === 'client_pages' && estObjet(p.page) ? { ...p.page } : null,
    note: p.note ?? '',
    motif: prop?.motif ?? '',
  };
}

/** Instant (ms) d'un horodatage Firestore (Timestamp, Date, ms) ; null sinon. */
export function msDe(v) {
  if (v == null) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (v instanceof Date) return v.getTime();
  if (typeof v.toMillis === 'function') return v.toMillis();
  if (typeof v.seconds === 'number') return v.seconds * 1000 + Math.floor((v.nanoseconds ?? 0) / 1e6);
  return null;
}

/** Filtre (statut, type) + tri : en attente, la plus ANCIENNE d'abord (file) ; décidées, la plus récente d'abord. */
export function filtrerPropositions(liste, { statut = 'a_valider', type = 'tous' } = {}) {
  const l = (liste ?? []).filter((p) => p && (statut === 'tous' || p.statut === statut) && (type === 'tous' || p.type === type));
  const cle = (p) => msDe(p.creeLe) ?? 0;
  return l.sort((a, b) => (statut === 'a_valider' ? cle(a) - cle(b) : cle(b) - cle(a)) || String(a.id).localeCompare(String(b.id)));
}

export function compterParStatut(liste) {
  const n = { a_valider: 0, validee: 0, refusee: 0 };
  for (const p of liste ?? []) if (p && p.statut in n) n[p.statut] += 1;
  return n;
}

/** Nouveau compteur après une décision (jamais négatif). */
export const compteurApresDecision = (n) => Math.max(0, (entier(n) ? n : 0) - 1);

// -----------------------------------------------------------------------------
// Projection paie / congés pour l'assistant (`paieAssistant/{employeId}`), construite par l'ADMIN seulement.
// Champs strictement nécessaires : net, déjà payé, reste du mois ; droit, pris et solde de congés de l'année.
// JAMAIS : salaire de base, primes, retenues, avances, absences, dossier RH (contrat, téléphone, notes).
// -----------------------------------------------------------------------------
const borne = (v, min, max) => (entier(v) ? Math.min(max, Math.max(min, v)) : 0);

export function projectionPaie({ employe, fiche, solde, mois } = {}) {
  if (!employe || !idDoc(employe.id)) throw new Error('employe_requis');
  if (!estMois(mois)) throw new Error('mois_invalide');
  const nom = String(employe.nom ?? employe.id).replace(/\s+/g, ' ').trim().slice(0, 60) || employe.id;
  return {
    employeId: employe.id,
    nom,
    mois,
    netDzd: borne(fiche?.netDzd, 0, 1_000_000_000),
    payeDzd: borne(fiche?.payeDzd, 0, 1_000_000_000),
    resteDzd: borne(fiche?.resteDzd, -1_000_000_000, 1_000_000_000),
    droitConges: borne(solde?.droit, 0, 365),
    congesPris: borne(solde?.pris, 0, 1000),
    soldeConges: borne(solde?.solde, -1000, 365),
  };
}

/** Miroir des règles `paieAssistant` (hors `publieLe`/`publiePar`, posés à l'écriture). */
export function validerProjectionPaie(id, d) {
  const c = [];
  if (!estObjet(d)) return { ok: false, erreurs: [{ champ: 'doc', code: 'requis' }] };
  for (const k of Object.keys(d)) if (!CHAMPS_PAIE_ASSISTANT.includes(k)) c.push({ champ: k, code: 'champ_inconnu' });
  if (d.employeId !== id || !idDoc(id)) c.push({ champ: 'employeId', code: 'valeur_inconnue' });
  if (!texteRequis(d.nom, 60)) c.push({ champ: 'nom', code: 'requis' });
  if (!estMois(d.mois)) c.push({ champ: 'mois', code: 'mois_invalide' });
  const dans = (v, min, max) => entier(v) && v >= min && v <= max;
  if (!dans(d.netDzd, 0, 1e9)) c.push({ champ: 'netDzd', code: 'montant_invalide' });
  if (!dans(d.payeDzd, 0, 1e9)) c.push({ champ: 'payeDzd', code: 'montant_invalide' });
  if (!dans(d.resteDzd, -1e9, 1e9)) c.push({ champ: 'resteDzd', code: 'montant_invalide' });
  if (!dans(d.droitConges, 0, 365)) c.push({ champ: 'droitConges', code: 'valeur_inconnue' });
  if (!dans(d.congesPris, 0, 1000)) c.push({ champ: 'congesPris', code: 'valeur_inconnue' });
  if (!dans(d.soldeConges, -1000, 365)) c.push({ champ: 'soldeConges', code: 'valeur_inconnue' });
  return { ok: c.length === 0, erreurs: c };
}

/** Entrée d'audit (sans `le`, horodatage serveur) → {id, doc}. */
export function entreeAudit({ action, propositionId, type, uid, motif = null, refId = null }) {
  if (!ACTIONS_AUDIT.includes(action)) throw new Error('action_inconnue');
  if (!RE_ID_PROPOSITION.test(String(propositionId))) throw new Error('id_invalide');
  if (!TYPES_PROPOSITION.includes(type)) throw new Error('type_inconnu');
  return {
    id: idAudit(propositionId, action),
    doc: { action, propositionId, type, par: uid, refId: action === 'validation' ? (refId ?? propositionId) : null, motif: action === 'refus' ? motif : null },
  };
}
