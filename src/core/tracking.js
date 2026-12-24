// =============================================================================
// src/core/tracking.js — Portail « Tracking client » (lot 19) : logique pure, SEULE source de la projection publique.
//
// Un lien secret par client (tracking.html#<code>) montre, sans compte, le dernier résultat de ses sponsors actifs.
// Le document public `trackingPublic/{code}` est une PROJECTION reconstruite champ par champ depuis une liste blanche :
// jamais une recopie du CRM (pas de dette, solde, bénéfice, note, employé, id interne, autre client, jeton).
//
// genererCode(crypto?)            → 22 caractères base64url = 128 bits de crypto.getRandomValues (jamais Math.random)
// sponsorsSuivis({operations, sponsorsOuverts, today}) → {suivis: [{type, doc}] (≤ 8), autres}
// projeterPourClient({client, operations, sponsorsOuverts, lignes, observations, now}) → document public
// projectionRevoquee(now)         → document public vidé (lien révoqué : la page affiche le message neutre)
// validerProjection(doc, {now})   → {ok, erreurs}  (miroir de firestore.rules, bloc trackingPublic ; publieLe ≤ now + 5 min,
//                                   now: null = borne haute ignorée : la page publique ne se fie pas à l'horloge du téléphone)
// cleTitreSponsor(s), apercuClient(projection, t) → titre générique / aperçu « ce que verra le client » (fiche CRM)
// documentLien(code, {uid, now, creeLe}) → trackingLiens/{clientId} (correspondance réservée à l'équipe)
// montantAffiche(montant, devise, {enDinar, tauxDzd}) → texte ; la conversion ne change QUE l'affichage
// fraicheurPublication(publieLe, now) → 'a_jour' | 'ancien' (> 24 h) | 'inconnu'
// codeDepuisFragment(hash), lienSuivi(urlCrm, code), messageWhatsApp(tel, texte)
//
// Textes publiés : `ref` (libellé) SEULEMENT pour une offre du catalogue (offreId) ; offre personnalisée et sponsor ouvert →
// titre générique traduit par la page. typeResultat = clé d'une liste fermée (observations-pub.TYPES_RESULTAT), traduite.
//
// Devise (règle du plan) : offre standard du catalogue → DZD (prix de l'offre) ; offre personnalisée → USD (budget pub),
// bouton « Afficher en dinar » seulement si un taux est ENREGISTRÉ pour cette offre : sponsor ouvert = `tauxVente` de
// ses paliers (s'il est unique) ; sponsoring personnalisé à date fixe : aucun taux de vente dans le modèle → pas de bouton.
// Dépensé réel : sponsor ouvert = somme des lignes du CRM (estimées signalées) ; personnalisé = dépense de la dernière
// observation valide si elle est en USD et couvre le sponsor depuis son début ; standard : rien (pas d'estimation, D23).
// =============================================================================
import { totauxSponsor, estProlongation } from './prolongation.js';
import { estJour, jourDe, joursEntre } from './dates.js';
import { campagne } from './operations.js';
import { palierAu, estRecapSponsorOuvert } from './sponsors-ouverts.js';
import { validerObservation, trierObservations, fraicheur, TYPES_RESULTAT } from './observations-pub.js';
import { usdCentsVersDzd, formatDzd, formatUsd } from './money.js';
import { lienWhatsAppDocument } from './documents.js';

export const VERSION_TRACKING = 1;
export const OCTETS_CODE = 16; // 128 bits
export const LONGUEUR_CODE = 22;
export const RE_CODE = /^[A-Za-z0-9_-]{22,64}$/;
/** 8 au plus : au-delà, les règles Firestore ne peuvent plus vérifier chaque sponsor (plafond de 1 000 expressions). */
export const MAX_SPONSORS = 8;
export const JOURS_APRES_FIN = 7;
export const MAX_AUTRES = 1000;
export const LIMITES = Object.freeze({ client: 60, ref: 80 });
/** Tolérance d'horloge sur publieLe (même valeur que ms() dans firestore.rules). */
export const AVANCE_MAX_MS = 5 * 60_000;
export const MAX_MONTANT = 100_000_000_000;
export const AGE_ANCIEN_MS = 24 * 3_600_000;
/** Ouvrir la fiche republie la projection si la dernière publication a plus de 15 min (économie de lectures). */
export const DELAI_REPUBLICATION_MS = 15 * 60_000;

export const CHAMPS_PROJECTION = Object.freeze(['v', 'actif', 'client', 'sponsors', 'autres', 'publieLe']);
export const CHAMPS_SPONSOR = Object.freeze(['ref', 'plateforme', 'statut', 'debut', 'fin', 'dureeJours', 'devise', 'budget', 'budgetType',
  'depense', 'depenseEstimee', 'restant', 'tauxDzd', 'resultats', 'typeResultat', 'depensePlateforme', 'budgetPlateforme', 'devisePlateforme',
  'periodeDu', 'periodeAu', 'fraicheur', 'observeLe']);
export const CHAMPS_LIEN = Object.freeze(['code', 'actif', 'creeLe', 'majLe', 'majPar']);
export const STATUTS_CLIENT = Object.freeze(['en_cours', 'a_lancer', 'arrete', 'termine']);
export const PLATEFORMES = Object.freeze(['meta', 'tiktok', 'autre']);
export const DEVISES = Object.freeze(['DZD', 'USD']);
export const TYPES_BUDGET = Object.freeze(['total', 'quotidien']);
export const FRAICHEURS = Object.freeze(['a_jour', 'ancien', 'echec']);

const STATUTS_OP_SUIVIS = ['en_attente', 'lance', 'verifie'];
const RE_DEVISE = /^[A-Z]{3}$/;
const MIN_MS = 1_500_000_000_000;
const liste = (x) => (Array.isArray(x) ? x : []);
const entierOk = (v, max = MAX_MONTANT) => Number.isSafeInteger(v) && v >= 0 && v <= max;
const entierOuNull = (v, max) => (entierOk(v, max) ? v : null);
/** Espaces normalisés, coupé par POINTS DE CODE (jamais un emoji coupé en deux) en restant ≤ max unités UTF-16 (règles). */
function texteCourt(v, max) {
  if (typeof v !== 'string') return '';
  let r = '';
  for (const cp of v.replace(/\s+/g, ' ').trim()) {
    if (r.length + cp.length > max) break;
    r += cp;
  }
  return r.trimEnd();
}
const jourOuNull = (v) => (estJour(v) ? v : null);
const msOk = (v) => Number.isSafeInteger(v) && v > MIN_MS;
const tauxOk = (v) => typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 1000;

// ---------------------------------------------------------------------------
// Code secret
// ---------------------------------------------------------------------------
const B64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

function base64url(octets) {
  let s = '';
  for (let i = 0; i < octets.length; i += 3) {
    const n = (octets[i] << 16) | ((octets[i + 1] ?? 0) << 8) | (octets[i + 2] ?? 0);
    const reste = octets.length - i;
    s += B64URL[(n >> 18) & 63] + B64URL[(n >> 12) & 63];
    if (reste > 1) s += B64URL[(n >> 6) & 63];
    if (reste > 2) s += B64URL[n & 63];
  }
  return s;
}

/** 128 bits aléatoires (crypto.getRandomValues), encodés en base64url sans remplissage : 22 caractères. */
export function genererCode(source = globalThis.crypto) {
  if (!source || typeof source.getRandomValues !== 'function') throw new Error('crypto.getRandomValues indisponible');
  const octets = new Uint8Array(OCTETS_CODE);
  source.getRandomValues(octets);
  return base64url(octets);
}

/** Code lu dans le fragment de l'URL (« #<code> ») ; null s'il n'a pas exactement la forme attendue. */
export function codeDepuisFragment(hash) {
  if (typeof hash !== 'string') return null;
  const c = hash.startsWith('#') ? hash.slice(1) : hash;
  return RE_CODE.test(c) ? c : null;
}

/** Lien public : tracking.html à côté de la page du CRM, code dans le fragment (jamais envoyé au serveur ni en Referer). */
export function lienSuivi(urlCrm, code) {
  if (!RE_CODE.test(String(code))) throw new Error('code invalide');
  const u = new URL('tracking.html', urlCrm);
  u.search = '';
  u.hash = code;
  return u.toString();
}

/** Lien WhatsApp vers le client (numéro lisible) ou sans destinataire. */
export function messageWhatsApp(telephone, texte) {
  return lienWhatsAppDocument(telephone, texte);
}

// ---------------------------------------------------------------------------
// Sélection des sponsors actifs
// ---------------------------------------------------------------------------
function statutOperation(o, today) {
  if (o.statut === 'en_attente') return 'a_lancer';
  const c = campagne(o, today);
  return c && c.etat === 'finie' ? 'termine' : 'en_cours';
}

function statutOuvert(s, today) {
  if (s.statut === 'actif') return 'en_cours';
  return estJour(s.fin) && estJour(today) && s.fin < today ? 'termine' : 'arrete';
}

function finieDepuis(fin, today) {
  return estJour(fin) && estJour(today) && fin < today ? joursEntre(fin, today) : 0;
}

const RANG = { en_cours: 0, a_lancer: 1, arrete: 2, termine: 3 };

/** Sponsors visibles par le client : sponsorings en attente / lancés / vérifiés et sponsors ouverts vivants, finis depuis ≤ 7 j. */
export function sponsorsSuivis({ operations = [], sponsorsOuverts = [], today } = {}) {
  const r = [];
  for (const o of liste(operations)) {
    if (!o || typeof o.id !== 'string' || !STATUTS_OP_SUIVIS.includes(o.statut) || estProlongation(o) || estRecapSponsorOuvert(o)) continue;
    const c = o.statut === 'en_attente' ? null : campagne(o, today);
    if (c && finieDepuis(c.dernierJour, today) > JOURS_APRES_FIN) continue;
    r.push({ type: 'operation', doc: o, statut: statutOperation(o, today), debut: c?.debut ?? null });
  }
  for (const s of liste(sponsorsOuverts)) {
    if (!s || typeof s.id !== 'string' || !['actif', 'arrete'].includes(s.statut)) continue;
    if (finieDepuis(s.fin, today) > JOURS_APRES_FIN) continue;
    r.push({ type: 'ouvert', doc: s, statut: statutOuvert(s, today), debut: jourOuNull(s.debut) });
  }
  r.sort((a, b) => RANG[a.statut] - RANG[b.statut]
    || String(b.debut ?? '').localeCompare(String(a.debut ?? ''))
    || String(a.doc.id).localeCompare(String(b.doc.id)));
  return { suivis: r.slice(0, MAX_SPONSORS), autres: Math.max(0, r.length - MAX_SPONSORS) };
}

// ---------------------------------------------------------------------------
// Performance (dernière observation valide, lot 18)
// ---------------------------------------------------------------------------
function performance(sponsorId, sponsorType, observations, now) {
  const valides = trierObservations(liste(observations).filter((o) => o && o.sponsorId === sponsorId && o.sponsorType === sponsorType))
    .filter((o) => {
      const { id, ...d } = o;
      return validerObservation(d, { id: typeof id === 'string' ? id : null, now }).ok;
    });
  const derniere = valides[0] ?? null;
  const lisible = valides.find((o) => o.qualite !== 'erreur') ?? null;
  let etat = null;
  if (derniere) etat = derniere.qualite === 'erreur' ? 'echec' : (fraicheur(lisible, now).etat === 'a_jour' ? 'a_jour' : 'ancien');
  return { etat, obs: lisible };
}

function champsPerf(p) {
  const o = p.obs;
  return {
    resultats: entierOuNull(o?.resultats, 1_000_000_000),
    typeResultat: o && TYPES_RESULTAT.includes(o.typeResultat) ? o.typeResultat : null,
    depensePlateforme: entierOuNull(o?.depenseCents),
    budgetPlateforme: entierOuNull(o?.budgetCents),
    devisePlateforme: o && RE_DEVISE.test(String(o.devise)) ? o.devise : null,
    periodeDu: jourOuNull(o?.periodeDu),
    periodeAu: jourOuNull(o?.periodeAu),
    fraicheur: FRAICHEURS.includes(p.etat) ? p.etat : null,
    observeLe: o && msOk(o.collecteLe) ? o.collecteLe : null,
  };
}

// ---------------------------------------------------------------------------
// Projection
// ---------------------------------------------------------------------------
function sponsorOperation(o, statut, today, perf) {
  const standard = typeof o.offreId === 'string' && o.offreId !== '';
  const c = o.statut === 'en_attente' ? null : campagne(o, today);
  const total = totauxSponsor(o);   // lot 11 : origine + prolongations
  const budget = entierOuNull(standard ? total.prixDzd : total.budgetUsdCents);
  let depense = null;
  // Dépensé réel d'une offre personnalisée : observation en USD (devise du budget) couvrant le sponsor depuis son début.
  if (!standard && perf.obs && perf.obs.devise === 'USD' && entierOk(perf.obs.depenseCents) && c && estJour(perf.obs.periodeDu) && perf.obs.periodeDu <= c.debut) {
    depense = perf.obs.depenseCents;
  }
  return {
    // Libellé interne publié seulement pour une offre du catalogue ; offre personnalisée : titre générique (page).
    ref: standard ? texteCourt(o.libelle, LIMITES.ref) : '',
    plateforme: PLATEFORMES.includes(o.plateforme) ? o.plateforme : 'autre',
    statut,
    debut: c ? c.debut : null,
    fin: c ? c.dernierJour : null,
    dureeJours: entierOuNull(total.dureeJours, 365),
    devise: standard ? 'DZD' : 'USD',
    budget,
    budgetType: 'total',
    depense,
    depenseEstimee: false,
    restant: depense !== null && budget !== null ? Math.max(0, budget - depense) : null,
    tauxDzd: null,
    ...champsPerf(perf),
  };
}

function tauxUnique(s) {
  const taux = [...new Set(liste(s.paliers).map((p) => p?.tauxVente))];
  return taux.length === 1 && tauxOk(taux[0]) ? taux[0] : null;
}

function sponsorOuvert(s, statut, today, lignes, perf) {
  const siennes = liste(lignes).filter((l) => l && l.sponsorId === s.id && entierOk(l.usdCents));
  const palier = palierAu(s, estJour(s.fin) && s.fin < today ? s.fin : today);
  return {
    ref: '',
    plateforme: PLATEFORMES.includes(s.plateforme) ? s.plateforme : 'autre',
    statut,
    debut: jourOuNull(s.debut),
    fin: jourOuNull(s.fin),
    dureeJours: null,
    devise: 'USD',
    budget: entierOuNull(palier?.budgetUsdCents),
    budgetType: 'quotidien',
    depense: siennes.length ? siennes.reduce((t, l) => t + l.usdCents, 0) : null,
    depenseEstimee: siennes.some((l) => l.statut !== 'confirme'),
    restant: null,
    tauxDzd: tauxUnique(s),
    ...champsPerf(perf),
  };
}

/** Recopie champ par champ selon la liste blanche (ordre fixe, rien d'autre). */
function blanchir(s) {
  return Object.fromEntries(CHAMPS_SPONSOR.map((k) => [k, s[k] === undefined ? null : s[k]]));
}

export function projeterPourClient({ client, operations = [], sponsorsOuverts = [], lignes = [], observations = [], now } = {}) {
  if (!msOk(now)) throw new Error('now invalide');
  const today = jourDe(now);
  const { suivis, autres } = sponsorsSuivis({ operations, sponsorsOuverts, today });
  const sponsors = suivis.map(({ type, doc, statut }) => {
    const perf = performance(doc.id, type, observations, now);
    return blanchir(type === 'ouvert' ? sponsorOuvert(doc, statut, today, lignes, perf) : sponsorOperation(doc, statut, today, perf));
  });
  return { v: VERSION_TRACKING, actif: true, client: texteCourt(client?.nom, LIMITES.client), sponsors, autres: Math.min(autres, MAX_AUTRES), publieLe: now };
}

export function projectionRevoquee(now) {
  return { v: VERSION_TRACKING, actif: false, client: '', sponsors: [], autres: 0, publieLe: now };
}

export function documentLien(code, { uid, now, creeLe = now } = {}) {
  if (!RE_CODE.test(String(code))) throw new Error('code invalide');
  return { code, actif: true, creeLe, majLe: now, majPar: uid };
}

// ---------------------------------------------------------------------------
// Validation (miroir des règles)
// ---------------------------------------------------------------------------
const nul = (v) => v === null;
const texteMax = (v, max) => typeof v === 'string' && v.length <= max;

function erreursSponsor(s, i) {
  const e = [];
  const err = (champ, code) => e.push({ champ: `sponsors.${i}.${champ}`, code });
  if (!s || typeof s !== 'object' || Array.isArray(s)) return [{ champ: `sponsors.${i}`, code: 'valeur_invalide' }];
  for (const k of Object.keys(s)) if (!CHAMPS_SPONSOR.includes(k)) err(k, 'champ_inconnu');
  for (const k of CHAMPS_SPONSOR) if (!(k in s)) err(k, 'requis');
  if (!texteMax(s.ref, LIMITES.ref)) err('ref', 'valeur_invalide');
  if (!PLATEFORMES.includes(s.plateforme)) err('plateforme', 'valeur_invalide');
  if (!STATUTS_CLIENT.includes(s.statut)) err('statut', 'valeur_invalide');
  for (const k of ['debut', 'fin', 'periodeDu', 'periodeAu']) if (!(nul(s[k]) || estJour(s[k]))) err(k, 'date_invalide');
  if (!(nul(s.dureeJours) || entierOk(s.dureeJours, 365))) err('dureeJours', 'valeur_invalide');
  if (!DEVISES.includes(s.devise)) err('devise', 'valeur_invalide');
  if (!TYPES_BUDGET.includes(s.budgetType)) err('budgetType', 'valeur_invalide');
  for (const k of ['budget', 'depense', 'restant', 'depensePlateforme', 'budgetPlateforme']) if (!(nul(s[k]) || entierOk(s[k]))) err(k, 'valeur_invalide');
  if (!(nul(s.resultats) || entierOk(s.resultats, 1_000_000_000))) err('resultats', 'valeur_invalide');
  if (typeof s.depenseEstimee !== 'boolean') err('depenseEstimee', 'valeur_invalide');
  if (!(nul(s.tauxDzd) || (tauxOk(s.tauxDzd) && s.devise === 'USD'))) err('tauxDzd', 'valeur_invalide');
  if (!(nul(s.typeResultat) || TYPES_RESULTAT.includes(s.typeResultat))) err('typeResultat', 'valeur_invalide');
  if (!(nul(s.devisePlateforme) || (typeof s.devisePlateforme === 'string' && RE_DEVISE.test(s.devisePlateforme)))) err('devisePlateforme', 'valeur_invalide');
  if (!(nul(s.fraicheur) || FRAICHEURS.includes(s.fraicheur))) err('fraicheur', 'valeur_invalide');
  if (!(nul(s.observeLe) || msOk(s.observeLe))) err('observeLe', 'date_invalide');
  return e;
}

export function validerProjection(d, { now = Date.now() } = {}) {
  if (!d || typeof d !== 'object' || Array.isArray(d)) return { ok: false, erreurs: [{ champ: 'document', code: 'requis' }] };
  const erreurs = [];
  const err = (champ, code) => erreurs.push({ champ, code });
  for (const k of Object.keys(d)) if (!CHAMPS_PROJECTION.includes(k)) err(k, 'champ_inconnu');
  for (const k of CHAMPS_PROJECTION) if (!(k in d)) err(k, 'requis');
  if (d.v !== VERSION_TRACKING) err('v', 'valeur_invalide');
  if (typeof d.actif !== 'boolean') err('actif', 'valeur_invalide');
  if (!texteMax(d.client, LIMITES.client)) err('client', 'valeur_invalide');
  if (!entierOk(d.autres, MAX_AUTRES)) err('autres', 'valeur_invalide');
  if (!msOk(d.publieLe) || (Number.isFinite(now) && d.publieLe > now + AVANCE_MAX_MS)) err('publieLe', 'date_invalide');
  if (!Array.isArray(d.sponsors) || d.sponsors.length > MAX_SPONSORS) err('sponsors', 'valeur_invalide');
  else d.sponsors.forEach((s, i) => erreurs.push(...erreursSponsor(s, i)));
  if (d.actif === false && (liste(d.sponsors).length > 0 || d.client !== '' || d.autres !== 0)) err('actif', 'incoherent');
  return { ok: erreurs.length === 0, erreurs };
}

// ---------------------------------------------------------------------------
// Affichage
// ---------------------------------------------------------------------------
/** USD (centimes) affiché en dollars, ou en dinars avec le taux de CETTE offre ; DZD tel quel ; null → « — ». */
export function montantAffiche(montant, devise, { enDinar = false, tauxDzd = null } = {}) {
  if (!Number.isSafeInteger(montant)) return '—';
  if (devise === 'DZD') return formatDzd(montant);
  if (enDinar && tauxOk(tauxDzd)) return formatDzd(usdCentsVersDzd(montant, tauxDzd));
  return formatUsd(montant);
}

/** Clé i18n du titre générique (null si le sponsor a un libellé publié : offre du catalogue). */
export function cleTitreSponsor(s) {
  if (s?.ref) return null;
  return s?.budgetType === 'quotidien' ? 'track.sponsor_ouvert' : `track.plateforme.${PLATEFORMES.includes(s?.plateforme) ? s.plateforme : 'autre'}`;
}

export const titreSponsor = (s, t) => s.ref || t(cleTitreSponsor(s));

/** Aperçu, pour l'équipe, de ce que le client lira : nom affiché + titre et statut de chaque sponsor publié. */
export function apercuClient(p, t) {
  if (!p || p.actif !== true || !Array.isArray(p.sponsors)) return null;
  return {
    client: typeof p.client === 'string' ? p.client : '',
    sponsors: p.sponsors.map((s) => ({ titre: titreSponsor(s, t), statut: t(`track.statut.${s.statut}`) })),
    autres: Number.isSafeInteger(p.autres) ? p.autres : 0,
  };
}

export function fraicheurPublication(publieLe, now) {
  if (!msOk(publieLe) || !Number.isFinite(now)) return 'inconnu';
  return now - publieLe > AGE_ANCIEN_MS ? 'ancien' : 'a_jour';
}
