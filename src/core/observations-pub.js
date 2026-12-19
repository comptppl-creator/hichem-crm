// =============================================================================
// src/core/observations-pub.js — Observations publicitaires Meta / TikTok (lot 18, mode observation). Logique pure.
//
// Un agent externe (compte Firebase au rôle 'assistant', lecture seule sur les pubs) écrit à 09 h, 11 h et 13 h
// (heure d'Alger) ce qu'il LIT sur la plateforme pour chaque sponsor suivi. Le CRM ne fait qu'afficher et comparer.
//
// Document `observationsPub/{sponsorId}_{AAAAMMJJHH}` (HISTORISÉ : création seule, jamais modifié) :
//   sponsorId str([A-Za-z0-9_-]{1,100}), sponsorType 'ouvert'|'operation', plateforme 'meta'|'tiktok',
//   comptePubId str?(id CRM), compteExterne str?, campagneId str?, annonceId str? ([A-Za-z0-9_.:-]{1,64}),
//   statutPlateforme (STATUTS_PLATEFORME), budgetType 'quotidien'|'total'|null, budgetCents int?,
//   devise 'AAA' (ISO), depenseCents int?, resultats int?, periodeDu/periodeAu jours (Alger, du ≤ au ≤ jour du créneau),
//   collecteLe ms (dans [début du créneau, +2 h[), creneau 'AAAAMMJJHH' (heure d'Alger), qualite (QUALITES_OBS),
//   source 'assistant'|'admin', createdAt ms, createdBy uid ; facultatifs typeResultat (TYPES_RESULTAT, liste fermée), erreur str(300).
//   typeResultat est une CLÉ (jamais un texte libre) : elle peut être publiée chez le client (portail lot 19), traduite par la page.
//
// Trois notions JAMAIS confondues : budget CRM (ce que nous facturons), budget plateforme (configuré sur Meta/TikTok),
// dépense réelle (cost lu sur la période). On ne compare que des notions équivalentes : budget ↔ budget de même type
// et même devise ; dépense ↔ dépense sur la même période exacte et la même devise. Sinon : {comparable: false, motif}.
// Aucune conversion de devise, aucune estimation.
// =============================================================================
import { estJour, jourDe, ajouterJours, joursEntre } from './dates.js';
import { palierAu } from './sponsors-ouverts.js';
import { formatUsd } from './money.js';

export const PLATEFORMES_OBS = Object.freeze(['meta', 'tiktok']);
export const TYPES_SPONSOR_OBS = Object.freeze(['ouvert', 'operation']);
/** Statut lu sur la plateforme (campagne ou annonce). 'refuse' / 'desactive' déclenchent une alerte. */
export const STATUTS_PLATEFORME = Object.freeze(['actif', 'en_examen', 'en_pause', 'refuse', 'desactive', 'termine', 'inconnu']);
export const STATUTS_PROBLEME = Object.freeze(['refuse', 'desactive']);
export const TYPES_BUDGET = Object.freeze(['quotidien', 'total']);
/**
 * Type de résultat, aligné sur les objectifs Meta / TikTok : messages (conversations), clics (trafic), prospects (leads),
 * achats (conversions / ventes), vues (vidéo), interactions (engagement), abonnes (mentions J'aime / abonnés), couverture (portée),
 * impressions, installations (app), autre. LISTE FERMÉE (même liste dans firestore.rules, TYPES_RESULTAT()).
 */
export const TYPES_RESULTAT = Object.freeze(['messages', 'clics', 'prospects', 'achats', 'vues', 'interactions', 'abonnes', 'couverture',
  'impressions', 'installations', 'autre']);
/**
 * complete : tout a été lu ; partielle : certains chiffres manquent (null) ; periodee : chiffres valables
 * seulement sur periodeDu..periodeAu (pas un cumul depuis le début) ; erreur : la plateforme n'a pas répondu (aucun chiffre).
 */
export const QUALITES_OBS = Object.freeze(['complete', 'partielle', 'periodee', 'erreur']);
export const SOURCES_OBS = Object.freeze(['assistant', 'admin']);
/** Heures de collecte prévues (Alger). */
export const HEURES_CRENEAUX = Object.freeze([9, 11, 13]);
export const FENETRE_CRENEAU_MS = 2 * 3_600_000;
export const MARGE_FRAICHEUR_MIN = 60;
export const MAX_CENTS_OBS = 100_000_000_000;
export const MAX_RESULTATS_OBS = 1_000_000_000;
export const LIMITES_OBS = Object.freeze({ erreur: 300, createdBy: 128 });
/** Devise du CRM pour les budgets pub (centimes USD). */
export const DEVISE_CRM = 'USD';

export const RE_ID_SPONSOR = /^[A-Za-z0-9_-]{1,100}$/;
export const RE_ID_COMPTE_CRM = /^[A-Za-z0-9_-]{1,128}$/;
export const RE_ID_EXTERNE = /^[A-Za-z0-9_.:-]{1,64}$/;
export const RE_DEVISE = /^[A-Z]{3}$/;
export const RE_CRENEAU = /^20\d{2}(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])([01]\d|2[0-3])$/;

/** Champs autorisés (même liste dans firestore.rules, bloc observationsPub). */
export const CHAMPS_OBS = Object.freeze(['sponsorId', 'sponsorType', 'plateforme', 'comptePubId', 'compteExterne', 'campagneId', 'annonceId',
  'statutPlateforme', 'budgetType', 'budgetCents', 'devise', 'depenseCents', 'resultats', 'typeResultat', 'periodeDu', 'periodeAu',
  'collecteLe', 'creneau', 'qualite', 'erreur', 'source', 'createdAt', 'createdBy']);
/** Obligatoires (la valeur null compte quand elle est permise). Facultatifs : typeResultat, erreur. */
export const CHAMPS_OBLIGATOIRES_OBS = Object.freeze(CHAMPS_OBS.filter((c) => !['typeResultat', 'erreur'].includes(c)));

const DECALAGE = 3_600_000;
const H = 3_600_000;
const MIN_MS = 1_500_000_000_000;
const AVANCE_MAX_MS = 5 * 60_000;
const nombreFini = (v) => typeof v === 'number' && Number.isFinite(v);
const liste = (v) => (Array.isArray(v) ? v : []);
const entierBorne = (v, max) => Number.isSafeInteger(v) && v >= 0 && v <= max;

// ---------------------------------------------------------------------------
// Créneaux (heure d'Alger, UTC+1 fixe) et id
// ---------------------------------------------------------------------------

/** 'AAAAMMJJHH' de l'heure d'Alger contenant `ms` ; null si invalide. */
export function creneauDe(ms) {
  if (!nombreFini(ms)) return null;
  const iso = new Date(ms + DECALAGE).toISOString();
  return iso.slice(0, 4) + iso.slice(5, 7) + iso.slice(8, 10) + iso.slice(11, 13);
}

/** Début (ms UTC) du créneau 'AAAAMMJJHH' ; null si la chaîne ou la date n'existe pas. */
export function msCreneau(creneau) {
  if (typeof creneau !== 'string' || !RE_CRENEAU.test(creneau)) return null;
  const jour = `${creneau.slice(0, 4)}-${creneau.slice(4, 6)}-${creneau.slice(6, 8)}`;
  if (!estJour(jour)) return null;
  const t = Date.UTC(Number(creneau.slice(0, 4)), Number(creneau.slice(4, 6)) - 1, Number(creneau.slice(6, 8)), Number(creneau.slice(8, 10)));
  return t - DECALAGE;
}

/** Jour 'AAAA-MM-JJ' d'un créneau. */
export const jourCreneau = (creneau) => (msCreneau(creneau) === null ? null : `${creneau.slice(0, 4)}-${creneau.slice(4, 6)}-${creneau.slice(6, 8)}`);

/** Id déterministe : `{sponsorId}_{AAAAMMJJHH}` ; null si un morceau est invalide. */
export function idObservation(sponsorId, creneau) {
  if (typeof sponsorId !== 'string' || !RE_ID_SPONSOR.test(sponsorId) || msCreneau(creneau) === null) return null;
  return `${sponsorId}_${creneau}`;
}

/** Créneau PRÉVU (09, 11 ou 13 h) dont la fenêtre de 2 h contient `ms`, sinon null. */
export function creneauPrevu(ms) {
  const c = creneauDe(ms);
  if (!c) return null;
  for (const h of HEURES_CRENEAUX) {
    const cand = c.slice(0, 8) + String(h).padStart(2, '0');
    const debut = msCreneau(cand);
    if (ms >= debut && ms < debut + FENETRE_CRENEAU_MS) return cand;
  }
  return null;
}

/** Dernier créneau prévu qui DEVRAIT déjà avoir une observation : début + marge ≤ now. */
export function dernierCreneauAttendu(now, { margeMin = MARGE_FRAICHEUR_MIN } = {}) {
  if (!nombreFini(now)) return null;
  const marge = Math.max(0, nombreFini(margeMin) ? margeMin : MARGE_FRAICHEUR_MIN) * 60_000;
  let jour = jourDe(now);
  for (let i = 0; i < 3; i += 1) {
    for (const h of [...HEURES_CRENEAUX].reverse()) {
      const c = jour.replaceAll('-', '') + String(h).padStart(2, '0');
      const debut = msCreneau(c);
      if (debut + marge <= now) return { creneau: c, ms: debut };
    }
    jour = ajouterJours(jour, -1);
  }
  return null;
}

// ---------------------------------------------------------------------------
// Validation (miroir de firestore.rules)
// ---------------------------------------------------------------------------

/**
 * validerObservation(doc, {id, now}) → {ok, erreurs: [{champ, code}]}
 * Codes : requis, champ_inconnu, valeur_invalide, entier_attendu, hors_bornes, incoherent, date_invalide, avant_debut,
 * apres_collecte, hors_creneau, futur, trop_long, chiffres_interdits.
 */
export function validerObservation(d, { id = null, now = Date.now() } = {}) {
  const erreurs = [];
  const err = (champ, code) => erreurs.push({ champ, code });
  if (!d || typeof d !== 'object' || Array.isArray(d)) return { ok: false, erreurs: [{ champ: 'document', code: 'requis' }] };

  for (const k of Object.keys(d)) if (!CHAMPS_OBS.includes(k)) err(k, 'champ_inconnu');
  for (const k of CHAMPS_OBLIGATOIRES_OBS) if (!(k in d)) err(k, 'requis');
  const present = (k) => k in d;

  if (present('sponsorId') && !(typeof d.sponsorId === 'string' && RE_ID_SPONSOR.test(d.sponsorId))) err('sponsorId', 'valeur_invalide');
  if (present('sponsorType') && !TYPES_SPONSOR_OBS.includes(d.sponsorType)) err('sponsorType', 'valeur_invalide');
  if (present('plateforme') && !PLATEFORMES_OBS.includes(d.plateforme)) err('plateforme', 'valeur_invalide');
  if (present('comptePubId') && !(d.comptePubId === null || (typeof d.comptePubId === 'string' && RE_ID_COMPTE_CRM.test(d.comptePubId)))) err('comptePubId', 'valeur_invalide');
  for (const k of ['compteExterne', 'campagneId', 'annonceId']) {
    if (present(k) && !(d[k] === null || (typeof d[k] === 'string' && RE_ID_EXTERNE.test(d[k])))) err(k, 'valeur_invalide');
  }
  if (present('statutPlateforme') && !STATUTS_PLATEFORME.includes(d.statutPlateforme)) err('statutPlateforme', 'valeur_invalide');
  if (present('budgetType') && !(d.budgetType === null || TYPES_BUDGET.includes(d.budgetType))) err('budgetType', 'valeur_invalide');
  if (present('devise') && !(typeof d.devise === 'string' && RE_DEVISE.test(d.devise))) err('devise', 'valeur_invalide');
  if (present('qualite') && !QUALITES_OBS.includes(d.qualite)) err('qualite', 'valeur_invalide');
  if (present('source') && !SOURCES_OBS.includes(d.source)) err('source', 'valeur_invalide');

  for (const [k, max] of [['budgetCents', MAX_CENTS_OBS], ['depenseCents', MAX_CENTS_OBS], ['resultats', MAX_RESULTATS_OBS]]) {
    if (!present(k) || d[k] === null) continue;
    if (!Number.isSafeInteger(d[k])) err(k, 'entier_attendu');
    else if (!entierBorne(d[k], max)) err(k, 'hors_bornes');
  }
  if (present('budgetType') && present('budgetCents') && ((d.budgetType === null) !== (d.budgetCents === null))) err('budgetType', 'incoherent');
  if (d.qualite === 'erreur' && ['budgetCents', 'depenseCents', 'resultats'].some((k) => d[k] !== null && d[k] !== undefined)) err('qualite', 'chiffres_interdits');

  if (present('typeResultat') && d.typeResultat !== null && !TYPES_RESULTAT.includes(d.typeResultat)) err('typeResultat', 'valeur_invalide');
  if (present('erreur') && d.erreur !== null) {
    if (typeof d.erreur !== 'string') err('erreur', 'valeur_invalide');
    else if (d.erreur.length > LIMITES_OBS.erreur) err('erreur', 'trop_long');
  }

  // Période
  const duOk = present('periodeDu') && estJour(d.periodeDu);
  const auOk = present('periodeAu') && estJour(d.periodeAu);
  if (present('periodeDu') && !duOk) err('periodeDu', 'date_invalide');
  if (present('periodeAu') && !auOk) err('periodeAu', 'date_invalide');
  if (duOk && auOk && d.periodeAu < d.periodeDu) err('periodeAu', 'avant_debut');

  // Créneau et collecte
  const debut = present('creneau') ? msCreneau(d.creneau) : null;
  if (present('creneau') && debut === null) err('creneau', 'valeur_invalide');
  if (auOk && debut !== null && d.periodeAu > jourCreneau(d.creneau)) err('periodeAu', 'apres_collecte');
  if (present('collecteLe')) {
    if (!Number.isSafeInteger(d.collecteLe) || d.collecteLe <= MIN_MS) err('collecteLe', 'date_invalide');
    else {
      if (nombreFini(now) && d.collecteLe > now + AVANCE_MAX_MS) err('collecteLe', 'futur');
      if (debut !== null && (d.collecteLe < debut || d.collecteLe >= debut + FENETRE_CRENEAU_MS)) err('collecteLe', 'hors_creneau');
    }
  }

  // Métadonnées
  if (present('createdBy') && !(typeof d.createdBy === 'string' && d.createdBy.length > 0 && d.createdBy.length <= LIMITES_OBS.createdBy)) err('createdBy', 'requis');
  if (present('createdAt') && !(Number.isSafeInteger(d.createdAt) && d.createdAt > MIN_MS && (!nombreFini(now) || d.createdAt <= now + AVANCE_MAX_MS))) err('createdAt', 'date_invalide');

  if (id !== null && id !== undefined && id !== idObservation(d.sponsorId, d.creneau)) err('id', 'incoherent');
  return { ok: erreurs.length === 0, erreurs };
}

// ---------------------------------------------------------------------------
// Tri, dernière observation, fraîcheur
// ---------------------------------------------------------------------------

/** Plus récente collecte d'abord, puis id décroissant (stable). */
export function trierObservations(observations) {
  return liste(observations).filter((o) => o && typeof o === 'object').slice().sort((a, b) =>
    (nombreFini(b.collecteLe) ? b.collecteLe : 0) - (nombreFini(a.collecteLe) ? a.collecteLe : 0)
    || String(b.id ?? '').localeCompare(String(a.id ?? '')));
}

/** Map sponsorId → dernière observation. */
export function derniereParSponsor(observations) {
  const m = new Map();
  for (const o of trierObservations(observations)) if (typeof o.sponsorId === 'string' && !m.has(o.sponsorId)) m.set(o.sponsorId, o);
  return m;
}

/**
 * fraicheur(observation | liste, now, {margeMin}) → {etat: 'a_jour'|'perime'|'jamais', ageMin, attendu}
 * À jour : collectée au plus tôt au début du dernier créneau attendu (09/11/13 h + marge de 60 min).
 * Jamais : aucune observation datée (rien n'est inventé).
 */
export function fraicheur(obs, now, { margeMin = MARGE_FRAICHEUR_MIN } = {}) {
  const o = Array.isArray(obs) ? trierObservations(obs)[0] : obs;
  const attendu = dernierCreneauAttendu(now, { margeMin });
  if (!o || !Number.isSafeInteger(o.collecteLe) || o.collecteLe <= MIN_MS || !nombreFini(now)) {
    return { etat: 'jamais', ageMin: null, attendu: attendu?.creneau ?? null };
  }
  const ageMin = Math.max(0, Math.floor((now - o.collecteLe) / 60_000));
  const aJour = !attendu || o.collecteLe >= attendu.ms;
  return { etat: aJour ? 'a_jour' : 'perime', ageMin, attendu: attendu?.creneau ?? null };
}

// ---------------------------------------------------------------------------
// Comparaison CRM ↔ plateforme
// ---------------------------------------------------------------------------

/**
 * Budget CRM au jour `jour` : sponsor ouvert → {type: 'quotidien', cents: palier du jour, devise: 'USD'} ;
 * sponsoring (opération) → {type: 'total', cents: budgetUsdCents, devise: 'USD'}. null si inconnu.
 */
export function budgetCrm(sponsor, sponsorType, jour) {
  if (!sponsor || typeof sponsor !== 'object') return null;
  if (sponsorType === 'ouvert') {
    const p = palierAu(sponsor, jour);
    return p && Number.isSafeInteger(p.budgetUsdCents) ? { type: 'quotidien', cents: p.budgetUsdCents, devise: DEVISE_CRM } : null;
  }
  if (sponsorType === 'operation') {
    return Number.isSafeInteger(sponsor.budgetUsdCents) && sponsor.budgetUsdCents >= 0
      ? { type: 'total', cents: sponsor.budgetUsdCents, devise: DEVISE_CRM } : null;
  }
  return null;
}

function ecartDe(plateforme, crm) {
  const cents = plateforme - crm;
  return { cents, pourcent: crm > 0 ? Math.round((cents * 100) / crm) : null, sens: cents === 0 ? 'egal' : (cents > 0 ? 'plus' : 'moins') };
}
const nonComparable = (motif) => ({ comparable: false, ecart: null, motif });

/**
 * comparerBudget(observation, budgetCrm) → {comparable, ecart: {cents, pourcent, sens} | null, motif, crmCents?, plateformeCents?}
 * Motifs : aucune_observation, qualite_erreur, observation_invalide, budget_plateforme_absent, budget_crm_absent,
 * type_budget_different (quotidien ≠ total), devise_differente. Écart = plateforme − CRM (centimes, signé).
 */
export function comparerBudget(obs, crm) {
  if (!obs || typeof obs !== 'object') return nonComparable('aucune_observation');
  if (obs.qualite === 'erreur') return nonComparable('qualite_erreur');
  if (obs.budgetCents === null || obs.budgetCents === undefined || obs.budgetType === null || obs.budgetType === undefined) return nonComparable('budget_plateforme_absent');
  if (!entierBorne(obs.budgetCents, MAX_CENTS_OBS) || !TYPES_BUDGET.includes(obs.budgetType)) return nonComparable('observation_invalide');
  if (!crm || !Number.isSafeInteger(crm.cents) || !TYPES_BUDGET.includes(crm.type)) return nonComparable('budget_crm_absent');
  if (obs.budgetType !== crm.type) return nonComparable('type_budget_different');
  if (obs.devise !== crm.devise) return nonComparable('devise_differente');
  return { comparable: true, ecart: ecartDe(obs.budgetCents, crm.cents), motif: null, crmCents: crm.cents, plateformeCents: obs.budgetCents };
}

/**
 * Dépense CRM d'un sponsor ouvert sur du..au : somme des `usdCents` de ses lignes quotidiennes.
 * complet = chaque jour de la période a sa ligne (un jour en cours n'en a jamais) ; null si la période est invalide.
 */
export function depenseCrmSponsorOuvert(lignes, du, au) {
  if (!estJour(du) || !estJour(au) || au < du) return null;
  const parJour = new Map();
  for (const l of liste(lignes)) if (l && estJour(l.jour) && l.jour >= du && l.jour <= au && Number.isSafeInteger(l.usdCents)) parJour.set(l.jour, l.usdCents);
  const nbJours = joursEntre(du, au) + 1;
  let cents = 0;
  for (const v of parJour.values()) cents += v;
  return { cents, du, au, complet: parJour.size === nbJours, devise: DEVISE_CRM, nbJours };
}

/**
 * comparerDepense(observation, depenseCrm) → même forme que comparerBudget.
 * Exige : même période EXACTE, même devise, jours CRM tous présents. Motifs : aucune_observation, qualite_erreur,
 * depense_plateforme_absente, observation_invalide, depense_crm_absente, devise_differente, periode_differente, periode_incomplete.
 */
export function comparerDepense(obs, crm) {
  if (!obs || typeof obs !== 'object') return nonComparable('aucune_observation');
  if (obs.qualite === 'erreur') return nonComparable('qualite_erreur');
  if (obs.depenseCents === null || obs.depenseCents === undefined) return nonComparable('depense_plateforme_absente');
  if (!entierBorne(obs.depenseCents, MAX_CENTS_OBS) || !estJour(obs.periodeDu) || !estJour(obs.periodeAu)) return nonComparable('observation_invalide');
  if (!crm || !Number.isSafeInteger(crm.cents)) return nonComparable('depense_crm_absente');
  if (obs.devise !== crm.devise) return nonComparable('devise_differente');
  if (obs.periodeDu !== crm.du || obs.periodeAu !== crm.au) return nonComparable('periode_differente');
  if (crm.complet !== true) return nonComparable('periode_incomplete');
  return { comparable: true, ecart: ecartDe(obs.depenseCents, crm.cents), motif: null, crmCents: crm.cents, plateformeCents: obs.depenseCents };
}

// ---------------------------------------------------------------------------
// Affichage et alertes
// ---------------------------------------------------------------------------

/** « 10,00 $ » pour USD (comme le reste du CRM), « 1 234,56 EUR » sinon ; null → « — ». */
export function formatMontantDevise(cents, devise) {
  if (!Number.isSafeInteger(cents)) return '—';
  const usd = formatUsd(cents);
  return devise === 'USD' ? usd : usd.replace(/\u00a0\$$/, `\u00a0${typeof devise === 'string' && RE_DEVISE.test(devise) ? devise : '?'}`);
}

/**
 * Problèmes CONFIRMÉS par la dernière observation lisible de chaque sponsor (qualité ≠ erreur) :
 * statut 'refuse' (annonce refusée) ou 'desactive' (compte / campagne désactivé). Une observation plus récente
 * « active » efface le problème. → [{sponsorId, sponsorType, probleme, observation}]
 */
export function problemesConfirmes(observations) {
  const lisibles = liste(observations).filter((o) => o && o.qualite !== 'erreur');
  const r = [];
  for (const o of derniereParSponsor(lisibles).values()) {
    if (STATUTS_PROBLEME.includes(o.statutPlateforme)) r.push({ sponsorId: o.sponsorId, sponsorType: o.sponsorType, probleme: o.statutPlateforme, observation: o });
  }
  return r;
}
