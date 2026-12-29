// Validation structurelle des saisies typées (docs/ARCHITECTURE.md §7.6).
// Forme commune : valider…(saisie, ctx?) → { ok, erreurs: [{champ, code}] }.
import { validerCiblage } from './ciblage.js';
import {
  EXECUTANTS, CIBLES_SIGNALEMENT, TYPES_SIGNALEMENT, CAISSES, CAISSES_DZD, CATEGORIES, CATEGORIES_PAIE, PLATEFORMES, TYPES_VENTE,
  ROLES_COMPTES, ROLES_SANS_MEMBRE, LANGUES, PLATEFORMES_ACHAT, RE_REFERENCE_ACHAT, MAX_DZD, MAX_USD_CENTS, TAUX_LIMITES, MODES_PRIMES, POSTES_EVALUATION, CRITERES_EVALUATION,
} from './constants.js';
import { estErreurMetier } from './erreurs.js';
import { jourDe, estJour, estMois, estHeure, ajouterJours } from './dates.js';
import { validerAlias } from './campagnes.js';
import { totalCoherent } from './usd-purchases.js';
import { lienHttpsValide } from './rappel-vendredi.js';
import { validerPages, validerExtras } from './client-pages.js';
import { validerCampagne } from './campagne-nom.js';
import { normaliserPageId, MAX_REF_PAGE } from './par-page.js';

// validerTransition délègue à operations.js (autre lot). Import dynamique pour que ce module
// reste chargeable seul ; l'absence d'operations.js rend validerTransition inopérant (refus).
let transitionOperation = null;
try {
  ({ transitionOperation } = await import('./operations.js'));
} catch {
  transitionOperation = null;
}

const CINQ_MIN = 5 * 60_000;

// ---------- aides internes ----------

const vide = (v) => v === null || v === undefined || v === '' || (typeof v === 'string' && v.trim() === '');
const obj = (s) => (s !== null && typeof s === 'object' ? s : {});

function creer() {
  const erreurs = [];
  return {
    erreurs,
    err(champ, code) { erreurs.push({ champ, code }); },
    resultat() { return { ok: erreurs.length === 0, erreurs }; },
  };
}

/** Texte : requis ou facultatif, longueur maximale. */
function texte(c, champ, v, { requis = false, max = Infinity } = {}) {
  if (vide(v)) { if (requis) c.err(champ, 'requis'); return; }
  if (typeof v !== 'string') return c.err(champ, 'valeur_inconnue');
  if (v.length > max) c.err(champ, 'trop_long');
}

/** Entier (montant) borné. min = 0 (≥0) ou 1 (>0) ; signe = true : entier signé non nul. */
function montant(c, champ, v, { min = 1, max = MAX_DZD, requis = true } = {}) {
  if (vide(v)) { if (requis) c.err(champ, 'requis'); return; }
  if (typeof v !== 'number' || !Number.isInteger(v)) return c.err(champ, 'montant_invalide');
  if (v < min) return c.err(champ, 'positif_attendu');
  if (v > max) c.err(champ, 'trop_grand');
}

function enumere(c, champ, v, liste, { requis = true, codeVide = 'requis' } = {}) {
  if (vide(v)) { if (requis) c.err(champ, codeVide); return false; }
  if (!liste.includes(v)) { c.err(champ, 'valeur_inconnue'); return false; }
  return true;
}

function jour(c, champ, v, depuis = null, today = null) {
  if (vide(v)) return c.err(champ, 'requis');
  if (!estJour(v)) return c.err(champ, 'date_invalide');
  if (depuis && v < depuis) c.err(champ, 'date_verrouillee');
  else if (estJour(today) && v > today) c.err(champ, 'date_future'); // l'argent ne bouge pas avant le jour où il est reçu ou versé
}

function mois(c, champ, v) {
  if (vide(v)) return c.err(champ, 'requis');
  if (!estMois(v)) c.err(champ, 'mois_invalide');
}

function taux(c, champ, v) {
  if (vide(v)) return c.err(champ, 'requis');
  const ok = typeof v === 'number' && Number.isFinite(v)
    && v >= TAUX_LIMITES.min && v <= TAUX_LIMITES.max
    && Math.abs(v * 100 - Math.round(v * 100)) < 1e-6;
  if (!ok) c.err(champ, 'taux_invalide');
}

/** caisse + montantUsdCents (obligatoire si et seulement si usdt). */
function argentCaisse(c, p, s, { champDzd = 'montantDzd' } = {}) {
  montant(c, p + champDzd, s[champDzd], { min: 1, max: MAX_DZD });
  const caisseOk = enumere(c, p + 'caisse', s.caisse, CAISSES);
  if (caisseOk && s.caisse === 'usdt') {
    montant(c, p + 'montantUsdCents', s.montantUsdCents, { min: 1, max: MAX_USD_CENTS });
  } else if (caisseOk && !vide(s.montantUsdCents) && s.montantUsdCents !== 0) {
    c.err(p + 'montantUsdCents', 'montant_invalide');
  }
}

function paiement(c, s) {
  const p = s.paiement;
  if (p === null || p === undefined) return;
  if (typeof p !== 'object') return c.err('paiement', 'valeur_inconnue');
  argentCaisse(c, 'paiement.', p);
}

// ---------- validations ----------

export function validerClient(s) {
  s = obj(s);
  const c = creer();
  texte(c, 'nom', s.nom, { requis: true, max: 80 });
  texte(c, 'telephone', s.telephone, { max: 30 });
  texte(c, 'instagram', s.instagram, { max: 60 });
  texte(c, 'notes', s.notes, { max: 2000 });
  if (s.creditMaxDzd !== null && s.creditMaxDzd !== undefined) {
    montant(c, 'creditMaxDzd', s.creditMaxDzd, { min: 0 });
  }
  // Lot 23 : noms sous lesquels les campagnes du client existent sur la plateforme (facultatif)
  if (s.aliasCampagnes !== null && s.aliasCampagnes !== undefined) {
    for (const e of validerAlias(s.aliasCampagnes).erreurs) c.err(e.champ, e.code);
  }
  // Pages en liste, pixel, site web, plateformes voulues (D38) : tous OPTIONNELS
  if (s.pages !== null && s.pages !== undefined) for (const e of validerPages(s.pages).erreurs) c.err(e.champ, e.code);
  for (const e of validerExtras(s).erreurs) c.err(e.champ, e.code);
  // Ciblage attendu (lot ciblage, D56) : OPTIONNEL ; null = non renseigné
  if (s.ciblageAttendu !== null && s.ciblageAttendu !== undefined) for (const e of validerCiblage(s.ciblageAttendu).erreurs) c.err('ciblageAttendu', e.code);
  return c.resultat();
}

/** D45/D47 : `pageId` facultatif (texte ≤ 80 : « plateforme:pageId », ou l'ancien pageId seul). Son appartenance à `client.pages` est contrôlée par par-page.validerPageSponsor (couche data). */
function pageIdFacultatif(c, v) {
  if (v === undefined || v === null) return;
  if (typeof v !== 'string') c.err('pageId', 'valeur_inconnue');
  else if (normaliserPageId(v).length > MAX_REF_PAGE) c.err('pageId', 'trop_long');
}

export function validerOperation(s, { today = null, now = null, depuis = null } = {}) {
  s = obj(s);
  const c = creer();
  if (vide(s.clientId)) c.err('clientId', 'requis');
  texte(c, 'libelle', s.libelle, { requis: true, max: 80 });
  enumere(c, 'plateforme', s.plateforme, PLATEFORMES);
  montant(c, 'prixDzd', s.prixDzd, { min: 0 });
  montant(c, 'budgetUsdCents', s.budgetUsdCents, { min: 0, max: MAX_USD_CENTS });
  taux(c, 'tauxAchat', s.tauxAchat);

  const d = s.dureeJours;
  if (vide(d)) c.err('dureeJours', 'requis');
  else if (typeof d !== 'number' || !Number.isInteger(d)) c.err('dureeJours', 'entier_attendu');
  else if (d < 1) c.err('dureeJours', 'positif_attendu');
  else if (d > 365) c.err('dureeJours', 'trop_grand');

  if (vide(s.executePar)) c.err('executePar', 'executant_requis');
  else if (!EXECUTANTS.includes(s.executePar)) c.err('executePar', 'valeur_inconnue');

  texte(c, 'note', s.note, { max: 500 });
  for (const e of validerCampagne(s.campagne).erreurs) c.err(e.champ, e.code);      // D44 : facultatif, ≤ 120
  pageIdFacultatif(c, s.pageId);                                                     // D45 : facultatif, ≤ 64

  if (s.lanceMaintenant) {
    const de = s.dateExecution;
    if (vide(de)) c.err('dateExecution', 'date_execution_requise');
    else if (typeof de !== 'number' || !Number.isFinite(de)) c.err('dateExecution', 'date_invalide');
    else {
      let valide = true;
      try { jourDe(de); } catch { valide = false; }
      if (!valide) c.err('dateExecution', 'date_invalide');
      else {
        if (typeof now === 'number' && de > now + CINQ_MIN) c.err('dateExecution', 'date_future');
        if (depuis && jourDe(de) < depuis) c.err('dateExecution', 'date_verrouillee');
      }
    }
  }
  paiement(c, s);
  return c.resultat();
}

export function validerEncaissement(s, { depuis = null, today = null } = {}) {
  s = obj(s);
  const c = creer();
  if (vide(s.clientId)) c.err('clientId', 'requis');
  jour(c, 'date', s.date, depuis, today);
  argentCaisse(c, '', s);
  texte(c, 'note', s.note, { max: 300 });
  pageIdFacultatif(c, s.pageId);                                                     // D45 : affectation à une page, facultative
  return c.resultat();
}

export function validerVente(s, { depuis = null, today = null } = {}) {
  s = obj(s);
  const c = creer();
  if (vide(s.clientId)) c.err('clientId', 'requis');
  jour(c, 'date', s.date, depuis, today);
  enumere(c, 'type', s.type, TYPES_VENTE);
  texte(c, 'libelle', s.libelle, { requis: true, max: 80 });
  montant(c, 'prixDzd', s.prixDzd, { min: 1 });
  paiement(c, s);
  if (Number.isSafeInteger(s.prixDzd) && s.paiement?.montantDzd > s.prixDzd) c.err('paiement.montantDzd', 'trop_grand');
  return c.resultat();
}

export function validerDepense(s, { depuis = null, estAdmin = false, today = null } = {}) {
  s = obj(s);
  const c = creer();
  jour(c, 'date', s.date, depuis, today);
  const catOk = enumere(c, 'categorie', s.categorie, CATEGORIES);
  const paie = catOk && CATEGORIES_PAIE.includes(s.categorie);
  if (paie && !estAdmin) c.err('categorie', 'refuse');
  texte(c, 'libelle', s.libelle, { max: 80 });
  argentCaisse(c, '', s);
  if (paie) {
    if (vide(s.employeId)) c.err('employeId', 'requis');
    mois(c, 'periode', s.periode);
  }
  texte(c, 'note', s.note, { max: 300 });
  return c.resultat();
}

export function validerAchatUsd(s, { depuis = null, today = null } = {}) {
  s = obj(s);
  const c = creer();
  jour(c, 'date', s.date, depuis, today);
  montant(c, 'usdCents', s.usdCents, { min: 1, max: MAX_USD_CENTS });
  taux(c, 'taux', s.taux);
  enumere(c, 'caisseDzd', s.caisseDzd, CAISSES_DZD);
  texte(c, 'fournisseur', s.fournisseur, { max: 60 });
  // Lot 35 : champs facultatifs (achat proposé par l'assistante). Absents ou vides : rien à contrôler.
  enumere(c, 'plateforme', s.plateforme, PLATEFORMES_ACHAT, { requis: false });
  if (!vide(s.reference) && !(typeof s.reference === 'string' && RE_REFERENCE_ACHAT.test(s.reference))) c.err('reference', 'valeur_inconnue');
  if (!vide(s.totalDzd)) {
    montant(c, 'totalDzd', s.totalDzd, { min: 1, max: MAX_DZD });
    if (typeof s.totalDzd === 'number' && Number.isInteger(s.totalDzd) && s.totalDzd >= 1
        && Number.isSafeInteger(s.usdCents) && s.usdCents > 0 && typeof s.taux === 'number' && s.taux > 0
        && !totalCoherent(s.usdCents, s.taux, s.totalDzd)) c.err('totalDzd', 'montant_invalide');
  }
  return c.resultat();
}

export function validerMouvementCaisse(s, { depuis = null, today = null } = {}) {
  s = obj(s);
  const c = creer();
  const typeOk = enumere(c, 'type', s.type, ['ajustement', 'transfert']);
  texte(c, 'motif', s.motif, { requis: true, max: 300 });
  if (!vide(s.date) || depuis) jour(c, 'date', s.date, depuis, today);
  if (!typeOk) return c.resultat();

  if (s.type === 'ajustement') {
    const caisseOk = enumere(c, 'caisse', s.caisse, CAISSES);
    const m = s.montant;
    if (vide(m)) c.err('montant', 'requis');
    else if (typeof m !== 'number' || !Number.isInteger(m) || m === 0) c.err('montant', 'montant_invalide');
    else if (Math.abs(m) > (caisseOk && s.caisse === 'usdt' ? MAX_USD_CENTS : MAX_DZD)) c.err('montant', 'trop_grand');
  } else {
    const deOk = enumere(c, 'de', s.de, CAISSES_DZD);
    const versOk = enumere(c, 'vers', s.vers, CAISSES_DZD);
    if (deOk && versOk && s.de === s.vers) c.err('vers', 'valeur_inconnue');
    montant(c, 'montant', s.montant, { min: 1 });
  }
  return c.resultat();
}

const CHAMP_TRANSITION = {
  transition_interdite: 'statut', date_execution_requise: 'dateExecution', date_future: 'dateExecution',
  verificateur_requis: 'verifiePar', verificateur_identique: 'verifiePar', refuse: 'verifiePar',
  motif_requis: 'motif',
};

/** Délègue à operations.transitionOperation et traduit l'ErreurMetier en résultat. */
export function validerTransition(op, vers, params) {
  if (typeof transitionOperation !== 'function') {
    return { ok: false, erreurs: [{ champ: 'statut', code: 'inconnue' }] };
  }
  try {
    transitionOperation(op, vers, params);
    return { ok: true, erreurs: [] };
  } catch (e) {
    if (!estErreurMetier(e)) throw e;
    return { ok: false, erreurs: [{ champ: CHAMP_TRANSITION[e.code] ?? 'statut', code: e.code }] };
  }
}

// ---------- sponsor ouvert (§7.21, D20) ----------

/** Création d'un sponsor ouvert. Le client archivé est refusé par la couche data (valeur_inconnue : désarchiver d'abord). */
export function validerSponsorOuvert(s, { today = null, depuis = null, rattrapageMaxJours = 60, nous = false } = {}) {
  s = obj(s);
  const c = creer();
  if (vide(s.clientId)) c.err('clientId', 'requis');
  enumere(c, 'plateforme', s.plateforme, PLATEFORMES);
  if (vide(s.executePar)) c.err('executePar', 'executant_requis');
  else if (!EXECUTANTS.includes(s.executePar)) c.err('executePar', 'valeur_inconnue');
  montant(c, 'budgetUsdCents', s.budgetUsdCents, { min: 1, max: MAX_USD_CENTS });
  if (!(nous && s.tauxVente === 0)) taux(c, 'tauxVente', s.tauxVente);
  if (vide(s.debut)) c.err('debut', 'requis');
  else if (!estJour(s.debut)) c.err('debut', 'date_invalide');
  else if (estJour(today) && s.debut > today) c.err('debut', 'date_future');
  else if (depuis && s.debut < depuis) c.err('debut', 'date_verrouillee');
  else if (estJour(today) && s.debut < ajouterJours(today, -rattrapageMaxJours)) c.err('debut', 'date_invalide');
  if (!vide(s.comptePubId) && typeof s.comptePubId !== 'string') c.err('comptePubId', 'valeur_inconnue');
  texte(c, 'note', s.note, { max: 500 });
  for (const e of validerCampagne(s.campagne).erreurs) c.err(e.champ, e.code);      // D44 : facultatif, ≤ 120
  pageIdFacultatif(c, s.pageId);                                                     // D45 : facultatif, ≤ 64
  return c.resultat();
}

/** Nouveau palier : budget (équipe), taux (admin seulement), à partir d'aujourd'hui ou de demain, sponsor actif. */
export function validerChangementBudget(s, { today = null, sponsor = null, estAdmin = false } = {}) {
  s = obj(s);
  const c = creer();
  if (sponsor && sponsor.statut !== 'actif') c.err('statut', 'transition_interdite');
  montant(c, 'budgetUsdCents', s.budgetUsdCents, { min: 1, max: MAX_USD_CENTS });
  if (!vide(s.tauxVente)) {
    taux(c, 'tauxVente', s.tauxVente);
    const paliers = Array.isArray(sponsor?.paliers) ? sponsor.paliers : [];
    const dernier = paliers[paliers.length - 1];
    if (!estAdmin && dernier && s.tauxVente !== dernier.tauxVente) c.err('tauxVente', 'refuse');
  }
  if (vide(s.du)) c.err('du', 'requis');
  else if (!estJour(s.du)) c.err('du', 'date_invalide');
  else if (estJour(today) && s.du !== today && s.du !== ajouterJours(today, 1)) c.err('du', 'date_invalide');
  else if (sponsor && estJour(sponsor.debut) && s.du < sponsor.debut) c.err('du', 'date_invalide');
  return c.resultat();
}

/** Arrêt : dernier jour facturé entre le début et aujourd'hui, sponsor actif. */
export function validerArret(s, { today = null, sponsor = null } = {}) {
  s = obj(s);
  const c = creer();
  if (sponsor && sponsor.statut !== 'actif') c.err('statut', 'transition_interdite');
  if (vide(s.fin)) c.err('fin', 'requis');
  else if (!estJour(s.fin)) c.err('fin', 'date_invalide');
  else if (estJour(today) && s.fin > today) c.err('fin', 'date_future');
  else if (sponsor && estJour(sponsor.debut) && s.fin < sponsor.debut) c.err('fin', 'date_invalide');
  return c.resultat();
}

export function validerService(s) {
  s = obj(s);
  const c = creer();
  enumere(c, 'membre', s.membre, EXECUTANTS);
  const cc = obj(s.caisseComptee);
  for (const k of ['liquideDzd', 'baridimobDzd']) {
    if (cc[k] !== null && cc[k] !== undefined) montant(c, `caisseComptee.${k}`, cc[k], { min: 0 });
  }
  texte(c, 'compteRendu', s.compteRendu, { max: 2000 });
  texte(c, 'problemes', s.problemes, { max: 1000 });
  return c.resultat();
}

export function validerReclamation(s) {
  s = obj(s);
  const c = creer();
  // Champs de signalement facultatifs : un ancien document (sans cible ni type) reste valide (cible = client).
  const cibleOk = enumere(c, 'cible', s.cible, CIBLES_SIGNALEMENT, { requis: false });
  const compte = cibleOk && s.cible === 'compte';
  enumere(c, 'type', s.type, TYPES_SIGNALEMENT, { requis: false });
  enumere(c, 'plateforme', s.plateforme, PLATEFORMES, { requis: false });
  texte(c, 'comptePubId', s.comptePubId, { max: 128 });
  texte(c, 'comptePubNom', s.comptePubNom, { max: 120 });
  if (compte) {
    if (vide(s.plateforme) && vide(s.comptePubId)) c.err('plateforme', 'requis');
  } else if (vide(s.clientId)) c.err('clientId', 'requis');
  texte(c, 'motif', s.motif, { requis: true, max: 300 });
  return c.resultat();
}

function nombreBorne(c, champ, v, { min, max, minExclu = false }) {
  if (vide(v)) return c.err(champ, 'requis');
  if (typeof v !== 'number' || !Number.isFinite(v)) return c.err(champ, 'montant_invalide');
  if (minExclu ? v <= min : v < min) return c.err(champ, 'positif_attendu');
  if (v > max) c.err(champ, 'trop_grand');
}

/** Barème de primes : 1 à 4 paliers (0 à 4 si videAutorise), `min` > 0 strictement croissants, `primeDzd` ≥ 0. */
function bareme(c, champ, b, { videAutorise = false } = {}) {
  if (!Array.isArray(b) || (b.length === 0 && !videAutorise)) return c.err(champ, 'requis');
  if (b.length > 4) c.err(champ, 'trop_grand');
  let prec = 0;
  b.forEach((pal, i) => {
    pal = obj(pal);
    const ch = `${champ}[${i}]`;
    if (vide(pal.min)) c.err(`${ch}.min`, 'requis');
    else if (typeof pal.min !== 'number' || !Number.isInteger(pal.min)) c.err(`${ch}.min`, 'montant_invalide');
    else if (pal.min <= 0) c.err(`${ch}.min`, 'positif_attendu');
    else if (pal.min <= prec) c.err(`${ch}.min`, 'valeur_inconnue');
    else prec = pal.min;
    montant(c, `${ch}.primeDzd`, pal.primeDzd, { min: 0 });
  });
}

/** Entier dans [min, max] (codes : requis, montant_invalide, positif_attendu, trop_grand). */
function entierBorne(c, champ, v, min, max) {
  if (vide(v)) return c.err(champ, 'requis') ?? false;
  if (typeof v !== 'number' || !Number.isInteger(v)) return c.err(champ, 'montant_invalide') ?? false;
  if (v < min) return c.err(champ, 'positif_attendu') ?? false;
  if (v > max) return c.err(champ, 'trop_grand') ?? false;
  return true;
}

const estObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Réglage des primes évaluées (§7.20). Chaque clé est contrôlée si elle est présente (patch partiel accepté). */
function primesEvaluees(c, pe) {
  const P = 'primesEvaluees';
  if (!estObj(pe)) return c.err(P, 'valeur_inconnue');
  const has = (k) => pe[k] !== undefined;
  if (has('pctBudget')) entierBorne(c, `${P}.pctBudget`, pe.pctBudget, 0, 15); // plafond du dirigeant : 15 % au plus
  const okMin = has('primeMinDzd') && entierBorne(c, `${P}.primeMinDzd`, pe.primeMinDzd, 0, MAX_DZD);
  const okMax = has('primeMaxDzd') && entierBorne(c, `${P}.primeMaxDzd`, pe.primeMaxDzd, 0, MAX_DZD);
  if (okMin && okMax && pe.primeMinDzd > pe.primeMaxDzd) c.err(`${P}.primeMaxDzd`, 'valeur_inconnue');
  if (has('paliers')) {
    const b = pe.paliers;
    if (!Array.isArray(b) || b.length !== 4) c.err(`${P}.paliers`, 'requis');
    else {
      let precMin = -1;
      let precPrime = -1;
      b.forEach((pal, i) => {
        const ch = `${P}.paliers[${i}]`;
        const p = obj(pal);
        if (entierBorne(c, `${ch}.min`, p.min, 0, 100)) {
          if (p.min <= precMin) c.err(`${ch}.min`, 'valeur_inconnue'); else precMin = p.min;
        }
        if (entierBorne(c, `${ch}.primeDzd`, p.primeDzd, 0, MAX_DZD)) {
          if (okMin && p.primeDzd < pe.primeMinDzd) c.err(`${ch}.primeDzd`, 'positif_attendu');
          else if (okMax && p.primeDzd > pe.primeMaxDzd) c.err(`${ch}.primeDzd`, 'trop_grand');
          else if (p.primeDzd <= precPrime) c.err(`${ch}.primeDzd`, 'valeur_inconnue');
          else precPrime = p.primeDzd;
        }
      });
    }
  }
  if (has('postes')) {
    if (!estObj(pe.postes)) c.err(`${P}.postes`, 'valeur_inconnue');
    else for (const [id, v] of Object.entries(pe.postes)) {
      if (!/^[A-Za-z0-9_-]{1,120}$/.test(id) || !POSTES_EVALUATION.includes(v)) c.err(`${P}.postes.${id}`, 'valeur_inconnue');
    }
  }
  if (has('palierMax')) {
    if (!estObj(pe.palierMax)) c.err(`${P}.palierMax`, 'valeur_inconnue');
    else for (const [poste, v] of Object.entries(pe.palierMax)) {
      if (!CRITERES_EVALUATION[poste]) c.err(`${P}.palierMax.${poste}`, 'valeur_inconnue');
      else entierBorne(c, `${P}.palierMax.${poste}`, v, 1, 4);
    }
  }
  if (has('poids')) {
    if (!estObj(pe.poids)) c.err(`${P}.poids`, 'valeur_inconnue');
    else for (const [poste, w] of Object.entries(pe.poids)) {
      const ch = `${P}.poids.${poste}`;
      if (!CRITERES_EVALUATION[poste] || !estObj(w)) { c.err(ch, 'valeur_inconnue'); continue; }
      let somme = 0;
      let ok = true;
      for (const [k, v] of Object.entries(w)) {
        if (!CRITERES_EVALUATION[poste].includes(k)) { c.err(`${ch}.${k}`, 'valeur_inconnue'); ok = false; continue; }
        if (entierBorne(c, `${ch}.${k}`, v, 0, 100)) somme += v; else ok = false;
      }
      if (ok && somme !== 100) c.err(ch, 'valeur_inconnue');
    }
  }
  if (has('objectifs')) {
    if (!estObj(pe.objectifs)) c.err(`${P}.objectifs`, 'valeur_inconnue');
    else for (const [poste, v] of Object.entries(pe.objectifs)) {
      if (!CRITERES_EVALUATION[poste]) c.err(`${P}.objectifs.${poste}`, 'valeur_inconnue');
      else entierBorne(c, `${P}.objectifs.${poste}`, v, 0, 100000);
    }
  }
  const bornes = { partObjectifGerante: [0, 100], penaliteAbsence: [0, 100], penaliteRetard: [0, 100], joursOuvres: [1, 31], ajustementMax: [0, 20], arrondiDzd: [1, 1000] };
  for (const [k, [a, z]] of Object.entries(bornes)) if (has(k)) entierBorne(c, `${P}.${k}`, pe[k], a, z);
  for (const [bas, haut] of [['tauxErreurBon', 'tauxErreurMax'], ['verifBas', 'verifHaut']]) {
    const okBas = has(bas) && entierBorne(c, `${P}.${bas}`, pe[bas], 0, 100);
    const okHaut = has(haut) && entierBorne(c, `${P}.${haut}`, pe[haut], 0, 100);
    if (okBas && okHaut && pe[bas] >= pe[haut]) c.err(`${P}.${haut}`, 'valeur_inconnue');
  }
  if (has('utiliserPourPaie') && typeof pe.utiliserPourPaie !== 'boolean') c.err(`${P}.utiliserPourPaie`, 'valeur_inconnue');
}

/** Valide les champs présents (un patch partiel est accepté). */
export function validerReglages(s) {
  s = obj(s);
  const c = creer();
  const present = (k) => s[k] !== undefined;

  for (const k of ['tauxAchat', 'tauxUsdt', 'tauxVente']) if (present(k)) taux(c, k, s[k]);
  if (present('margeMinDzdParUsd')) montant(c, 'margeMinDzdParUsd', s.margeMinDzdParUsd, { min: 0 });
  if (present('seuilAlertePub')) nombreBorne(c, 'seuilAlertePub', s.seuilAlertePub, { min: 0, max: 1, minExclu: true });
  if (present('relanceEcartJours')) montant(c, 'relanceEcartJours', s.relanceEcartJours, { min: 0, max: 365 });
  if (present('doublonMinutes')) montant(c, 'doublonMinutes', s.doublonMinutes, { min: 0, max: 1440 });
  if (present('nomEntreprise')) texte(c, 'nomEntreprise', s.nomEntreprise, { requis: true, max: 60 });

  // En-tête des documents imprimés (reçu, relevé) : tout est facultatif.
  if (present('entreprise')) {
    const e = obj(s.entreprise);
    if (s.entreprise === null || typeof s.entreprise !== 'object' || Array.isArray(s.entreprise)) c.err('entreprise', 'valeur_inconnue');
    texte(c, 'entreprise.nom', e.nom, { max: 60 });
    texte(c, 'entreprise.telephone', e.telephone, { max: 30 });
    texte(c, 'entreprise.adresse', e.adresse, { max: 120 });
    texte(c, 'entreprise.activite', e.activite, { max: 80 });
    texte(c, 'entreprise.email', e.email, { max: 120 });
    texte(c, 'entreprise.adresse2', e.adresse2, { max: 120 });
    for (const k of ['nif', 'rc', 'nis', 'ai', 'cnas']) texte(c, `entreprise.${k}`, e[k], { max: 30 });
    texte(c, 'entreprise.mentionLegale', e.mentionLegale, { max: 200 });
  }

  // Coordonnées de paiement (affichées sur les documents si la case est cochée).
  if (present('paiements')) {
    const p = obj(s.paiements);
    if (s.paiements === null || typeof s.paiements !== 'object' || Array.isArray(s.paiements)) c.err('paiements', 'valeur_inconnue');
    for (const k of ['ccp', 'baridimob', 'redotpay', 'usdt']) texte(c, `paiements.${k}`, p[k], { max: 80 });
    if (p.afficherSurDocuments !== undefined && typeof p.afficherSurDocuments !== 'boolean') c.err('paiements.afficherSurDocuments', 'valeur_inconnue');
  }

  // Seuils d'alerte relationnels : entiers, 0 = pas d'alerte.
  if (present('alertes')) {
    const a = obj(s.alertes);
    if (s.alertes === null || typeof s.alertes !== 'object' || Array.isArray(s.alertes)) c.err('alertes', 'valeur_inconnue');
    if (a.clientInactifJours !== undefined) entierBorne(c, 'alertes.clientInactifJours', a.clientInactifJours, 0, 365);
    for (const k of ['priseEnChargeH', 'livraisonH']) if (a[k] !== undefined) entierBorne(c, `alertes.${k}`, a[k], 0, 720);
  }

  // Pont du site de réservation du studio (ARCHITECTURE §39) : configuration web du projet du site (valeurs PUBLIQUES de la
  // console, vides par défaut), caisse de l'acompte et lien de l'espace équipe du site.
  if (present('siteStudio')) {
    const x = obj(s.siteStudio);
    if (s.siteStudio === null || typeof s.siteStudio !== 'object' || Array.isArray(s.siteStudio)) c.err('siteStudio', 'valeur_inconnue');
    const motif = (k, re) => { const v = x[k]; if (v !== undefined && v !== null && v !== '' && !(typeof v === 'string' && re.test(v.trim()))) c.err(`siteStudio.${k}`, 'valeur_inconnue'); };
    motif('apiKey', /^[A-Za-z0-9_-]{10,120}$/);
    motif('authDomain', /^[a-z0-9]([a-z0-9.-]{2,100})[a-z0-9]$/);
    motif('projectId', /^[a-z][a-z0-9-]{3,60}[a-z0-9]$/);
    motif('appId', /^[A-Za-z0-9:_-]{10,150}$/);
    if (x.caisseAcompte !== undefined && !['liquide', 'baridimob'].includes(x.caisseAcompte)) c.err('siteStudio.caisseAcompte', 'valeur_inconnue');
    if (!vide(x.adresseEquipe) && !lienHttpsValide(String(x.adresseEquipe).trim())) c.err('siteStudio.adresseEquipe', 'valeur_inconnue');
  }

  // Messages de relance personnalisés ('' = message par défaut).
  if (present('messages')) {
    const m = obj(s.messages);
    if (s.messages === null || typeof s.messages !== 'object' || Array.isArray(s.messages)) c.err('messages', 'valeur_inconnue');
    for (const k of ['relanceDouce', 'relanceFerme', 'relanceUrgente']) texte(c, `messages.${k}`, m[k], { max: 500 });
  }

  // Lot 36 : lien de la discussion avec l'assistante (https seulement, '' = aucun) et état du rappel du vendredi.
  if (present('lienAssistant')) {
    const l = s.lienAssistant;
    if (!vide(l) && !lienHttpsValide(l)) c.err('lienAssistant', 'valeur_inconnue');
  }
  if (present('delaiVerification') && s.delaiVerification !== null) {
    if (typeof s.delaiVerification !== 'string') c.err('delaiVerification', 'valeur_inconnue');
    else if ([...s.delaiVerification].length > 200) c.err('delaiVerification', 'trop_long');
  }
  if (present('rappelVendredi')) {
    const r = obj(s.rappelVendredi);
    if (s.rappelVendredi === null || typeof s.rappelVendredi !== 'object' || Array.isArray(s.rappelVendredi)) c.err('rappelVendredi', 'valeur_inconnue');
    if (!vide(r.semaine) && !estJour(r.semaine)) c.err('rappelVendredi.semaine', 'date_invalide');
    for (const k of ['faitLe', 'reporteJusqua']) {
      if (r[k] !== undefined && (typeof r[k] !== 'number' || !Number.isInteger(r[k]) || r[k] < 0)) c.err(`rappelVendredi.${k}`, 'valeur_inconnue');
    }
  }

  // Modèles WhatsApp personnalisés (lot 26) : facultatif, '' = modèle du code.
  if (present('modelesWhatsApp')) {
    const mw = obj(s.modelesWhatsApp);
    if (s.modelesWhatsApp === null || typeof s.modelesWhatsApp !== 'object' || Array.isArray(s.modelesWhatsApp)) c.err('modelesWhatsApp', 'valeur_inconnue');
    for (const k of ['rappel', 'finSponsor', 'bienvenue', 'renouvellement', 'resultats']) texte(c, `modelesWhatsApp.${k}`, mw[k], { max: 500 });
  }

  // Plafond mensuel facultatif par catégorie de dépense (0 = pas de plafond).
  if (present('budgetsDepenses')) {
    const b = obj(s.budgetsDepenses);
    if (s.budgetsDepenses === null || typeof s.budgetsDepenses !== 'object' || Array.isArray(s.budgetsDepenses)) c.err('budgetsDepenses', 'valeur_inconnue');
    for (const [k, v] of Object.entries(b)) {
      if (!CATEGORIES.includes(k) || CATEGORIES_PAIE.includes(k)) c.err(`budgetsDepenses.${k}`, 'valeur_inconnue');
      else montant(c, `budgetsDepenses.${k}`, v, { min: 0 });
    }
  }

  if (present('primes')) {
    const p = obj(s.primes);
    if (p.mode !== undefined) enumere(c, 'primes.mode', p.mode, MODES_PRIMES);
    if (p.bareme !== undefined) bareme(c, 'primes.bareme', p.bareme);
    if (p.pctMin !== undefined || p.pctMax !== undefined) {
      const n0 = c.erreurs.length;
      nombreBorne(c, 'primes.pctMin', p.pctMin, { min: 0, max: 100 });
      nombreBorne(c, 'primes.pctMax', p.pctMax, { min: 0, max: 100 });
      if (c.erreurs.length === n0 && p.pctMin > p.pctMax) c.err('primes.pctMax', 'valeur_inconnue');
    }
    if (p.classique !== undefined) {
      const k = obj(p.classique);
      if (p.classique === null || typeof p.classique !== 'object') c.err('primes.classique', 'requis');
      if (k.tarifTacheDzd !== undefined) montant(c, 'primes.classique.tarifTacheDzd', k.tarifTacheDzd, { min: 0 });
      if (k.bareme !== undefined) bareme(c, 'primes.classique.bareme', k.bareme);
      if (k.encadrement !== undefined) {
        const e = obj(k.encadrement);
        if (k.encadrement === null || typeof k.encadrement !== 'object') c.err('primes.classique.encadrement', 'requis');
        if (e.actif !== undefined && typeof e.actif !== 'boolean') c.err('primes.classique.encadrement.actif', 'valeur_inconnue');
        if (e.tarifTacheDzd !== undefined) montant(c, 'primes.classique.encadrement.tarifTacheDzd', e.tarifTacheDzd, { min: 0 });
        if (e.bareme !== undefined) bareme(c, 'primes.classique.encadrement.bareme', e.bareme, { videAutorise: true });
        if (e.objectifPrimeDzd !== undefined) montant(c, 'primes.classique.encadrement.objectifPrimeDzd', e.objectifPrimeDzd, { min: 0 });
      }
    }
  }

  if (present('primesEvaluees')) primesEvaluees(c, s.primesEvaluees);

  if (present('passation')) {
    const p = obj(s.passation);
    let ok = true;
    for (const k of ['debut', 'fin']) {
      if (vide(p[k])) { c.err(`passation.${k}`, 'requis'); ok = false; }
      else if (!estHeure(p[k])) { c.err(`passation.${k}`, 'heure_invalide'); ok = false; }
    }
    if (ok && p.debut >= p.fin) c.err('passation.fin', 'heure_invalide');
  }

  // D55 : heure de fermeture (clôture de caisse), 'HH:MM' ; facultatif (défaut 20:00).
  if (present('heureFermeture') && !estHeure(s.heureFermeture)) c.err('heureFermeture', vide(s.heureFermeture) ? 'requis' : 'heure_invalide');

  if (present('caisses')) {
    const k = obj(s.caisses);
    if (k.depuis !== null && k.depuis !== undefined) jour(c, 'caisses.depuis', k.depuis);
    for (const [champ, max] of [['liquideDzd', MAX_DZD], ['baridimobDzd', MAX_DZD], ['usdtCents', MAX_USD_CENTS]]) {
      const v = k[champ];
      if (v === undefined) continue;
      if (vide(v)) c.err(`caisses.${champ}`, 'requis');
      else if (typeof v !== 'number' || !Number.isInteger(v)) c.err(`caisses.${champ}`, 'montant_invalide');
      else if (Math.abs(v) > max) c.err(`caisses.${champ}`, 'trop_grand');
    }
  }
  return c.resultat();
}

/** ctx.creation (défaut true) : le mot de passe est alors obligatoire (≥ 8 caractères). */
export function validerUtilisateur(s, { creation = true } = {}) {
  s = obj(s);
  const c = creer();
  if (vide(s.email)) c.err('email', 'requis');
  else if (typeof s.email !== 'string' || !/^[^@\s]+@[^@\s]+$/.test(s.email.trim())) c.err('email', 'valeur_inconnue');
  else if (s.email.length > 120) c.err('email', 'trop_long');
  texte(c, 'nom', s.nom, { requis: true, max: 60 });
  enumere(c, 'role', s.role, ROLES_COMPTES);
  if (s.membre !== null && s.membre !== undefined) {
    // Le compte assistant (« Alertes et suivi ») n'est jamais lié à un membre.
    if (ROLES_SANS_MEMBRE.includes(s.role)) c.err('membre', 'valeur_inconnue');   // LOT4
    else enumere(c, 'membre', s.membre, EXECUTANTS);
  }
  enumere(c, 'langue', s.langue, LANGUES);
  const mdp = s.motDePasse;
  if (vide(mdp)) { if (creation) c.err('motDePasse', 'requis'); }
  else if (typeof mdp !== 'string' || mdp.length < 8) c.err('motDePasse', 'valeur_inconnue');
  return c.resultat();
}
