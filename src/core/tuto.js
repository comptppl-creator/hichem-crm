// =============================================================================
// src/core/tuto.js — Visites guidées : catalogue, filtrage par rôle, moteur d'étapes, mémorisation « vu » (§43, D50).
// Module PUR (aucun DOM, aucun Firebase) : le rendu est dans src/ui/tuto.js.
//
//   Étape = { cible: sélecteur CSS | null (bulle centrée), route?: '#/…' (écran où se trouve la cible),
//             avance: 'clic' (l'étape avance quand l'utilisateur touche vraiment la cible) | 'suivant' }
//   Texte d'une étape : clé i18n `tuto.<visite>.<id>` ; titre `tuto.<visite>.titre`, résumé `tuto.<visite>.resume`.
// =============================================================================

export const ROLES = ['admin', 'equipe', 'assistant'];

const e = (id, cible, extra = {}) => ({ id, cible, avance: cible ? 'clic' : 'suivant', ...extra });
const S = (id, cible, extra = {}) => e(id, cible, { avance: 'suivant', ...extra });

const MENU = (m) => `.menu-lien[data-menu="${m}"]`;

/** Catalogue des visites. `roles` = qui la voit. Cibles = ids existants des écrans (aucune modification de leur HTML). */
export const VISITES = [
  { id: 'accueil', roles: ['admin', 'equipe'], etapes: [
    S('bienvenue', null),
    S('nouveau', '#btn-nouveau-sponsoring', { route: '#/aujourdhui' }),
    e('clients', MENU('clients')),
    S('client_ajout', '#btn-client-nouveau', { route: '#/clients' }),
    S('argent', MENU('argent')),
    S('aide', '#btn-aide', { route: '#/aujourdhui' }),
  ] },
  { id: 'saisir_sponsor', roles: ['admin', 'equipe'], etapes: [
    e('ouvrir', '#btn-nouveau-sponsoring', { route: '#/aujourdhui' }),
    S('client', '#form-sponsoring input.combo-saisie', { route: '#/nouveau-sponsoring' }),
    S('prix', '#form-sponsoring [name="prix"]', { route: '#/nouveau-sponsoring' }),
    S('budget', '#form-sponsoring [name="budget"]', { route: '#/nouveau-sponsoring' }),
    S('duree', '#form-sponsoring [name="duree"]', { route: '#/nouveau-sponsoring' }),
    e('enregistrer', '#form-sponsoring button[type="submit"]', { route: '#/nouveau-sponsoring' }),
  ] },
  { id: 'encaisser', roles: ['admin', 'equipe'], etapes: [
    e('argent', MENU('argent')),
    e('ajouter', '#btn-recu-ajouter', { route: '#/argent/recus' }),
    S('formulaire', '#form-recu', { route: '#/argent/recus' }),
    e('enregistrer', '#form-recu button[type="submit"]', { route: '#/argent/recus' }),
  ] },
  { id: 'fin_journee', roles: ['admin', 'equipe'], etapes: [
    e('ouvrir', '#fin-ouvrir', { route: '#/aujourdhui' }),
    S('liste', '#fin-liste-liste', { route: '#/aujourdhui' }),
    e('enregistrer', '#fin-enregistrer', { route: '#/aujourdhui' }),
    S('admin', '#fin-journee-admin', { route: '#/aujourdhui' }),
  ] },
  { id: 'rdv_studio', roles: ['admin', 'equipe'], etapes: [
    e('clients', MENU('clients')),
    e('studio', '#btn-studio', { route: '#/clients' }),
    e('nouveau', '#btn-rdv-nouveau', { route: '#/clients?vue=studio' }),
  ] },
  { id: 'rattacher_page', roles: ['admin', 'equipe'], etapes: [
    e('clients', MENU('clients')),
    e('client', '#zone-clients a[href^="#/clients/"]', { route: '#/clients' }),
    e('details', '#section-resume details:has(#btn-page-ajouter) > summary'),
    e('ajouter', '#btn-page-ajouter'),
  ] },
  { id: 'valider_propositions', roles: ['admin'], etapes: [
    e('ouvrir', '#btn-a-valider', { route: '#/alertes' }),
    S('liste', '#avalider-liste', { route: '#/alertes/a-valider' }),
    S('actualiser', '#btn-actualiser-avalider', { route: '#/alertes/a-valider' }),
  ] },
  // Nouveautés du 24/12 : une cible absente (aucun sponsor à contrôler, client sans avance…) est sautée sans bruit.
  { id: 'controle_sponsors', roles: ['admin', 'equipe'], etapes: [
    e('ouvrir', '#btn-controle', { route: '#/aujourdhui' }),
    S('ecran', '.ecran[data-route="controle"] h1', { route: '#/controle' }),
    S('carte', '.ecran[data-route="controle"] [id^="ctl-"]', { route: '#/controle' }),
  ] },
  { id: 'rembourser_avance', roles: ['admin', 'equipe'], etapes: [
    e('clients', MENU('clients')),
    e('client', '#zone-clients a[href^="#/clients/"]', { route: '#/clients' }),
    S('rendre', '#btn-rendre-avance'),
  ] },
  { id: 'doublons', roles: ['admin'], etapes: [
    e('clients', MENU('clients')),
    e('ouvrir', '#btn-doublons', { route: '#/clients' }),
    S('groupe', '#doublon-groupe-0', { route: '#/clients?vue=doublons' }),
    S('faites', '#fusions-faites', { route: '#/clients?vue=doublons' }),
  ] },
  { id: 'journal', roles: ['admin'], etapes: [
    e('reglages', MENU('reglages')),
    e('ouvrir', '#reglages-lien-journal', { route: '#/reglages' }),
    S('filtres', '#journal-du', { route: '#/reglages/journal' }),
    S('liste', '#journal-lus', { route: '#/reglages/journal' }),
  ] },
  { id: 'objectifs', roles: ['admin', 'equipe'], etapes: [
    S('presentation', null),
    S('carte', '#objectifs-semaine', { route: '#/aujourdhui' }),
    S('regler', '#objectifs-regler', { route: '#/aujourdhui' }),
  ] },
];

export const idsVisites = () => VISITES.map((v) => v.id);
export const visiteParId = (id) => VISITES.find((v) => v.id === id) ?? null;
/** Visites visibles pour un rôle (les autres n'apparaissent jamais). */
export const visitesPour = (role) => VISITES.filter((v) => v.roles.includes(role));
export const cleTexte = (visite, etape) => `tuto.${visite.id}.${etape.id}`;
export const cleTitre = (visite) => `tuto.${visite.id}.titre`;
export const cleResume = (visite) => `tuto.${visite.id}.resume`;
/** Toutes les clés i18n qu'exigent les visites (pour le test de parité fr/ar). */
export function clesRequises() {
  const cles = [];
  for (const v of VISITES) { cles.push(cleTitre(v), cleResume(v)); for (const et of v.etapes) cles.push(cleTexte(v, et)); }
  return cles;
}

// -----------------------------------------------------------------------------
// Routes : « #/clients?vue=studio » correspond-il à l'écran courant ?
// -----------------------------------------------------------------------------
function lire(hash) {
  const [chemin, requete = ''] = String(hash ?? '').replace(/^#\/?/, '').split('?');
  return { chemin: chemin.split('/').filter(Boolean).join('/') || 'aujourdhui', params: Object.fromEntries(new URLSearchParams(requete)) };
}
/** Même chemin, et chaque paramètre demandé par la cible est présent à l'identique. */
export function routeCorrespond(hashCourant, routeCible) {
  if (!routeCible) return true;
  const c = lire(hashCourant); const r = lire(routeCible);
  if (c.chemin !== r.chemin) return false;
  return Object.entries(r.params).every(([k, v]) => c.params[k] === v);
}

// -----------------------------------------------------------------------------
// Moteur d'étapes : première étape utilisable à partir de `depuis` dans le sens donné.
// `preparer(etape, i)` (async) navigue si besoin et renvoie true si la cible est là (une étape sans cible est toujours là).
// Une étape absente est sautée sans bruit. Renvoie l'index, ou -1 s'il n'en reste aucune.
// -----------------------------------------------------------------------------
export async function trouverEtape(etapes, depuis, sens, preparer) {
  const pas = sens < 0 ? -1 : 1;
  for (let i = depuis; i >= 0 && i < etapes.length; i += pas) {
    if (etapes[i].cible === null || await preparer(etapes[i], i)) return i;
  }
  return -1;
}

// -----------------------------------------------------------------------------
// Mémorisation locale « vu » par utilisateur (clé par uid) — aucune écriture Firestore.
// -----------------------------------------------------------------------------
export const cleStockage = (uid) => `hichem.tuto.${uid}`;

export function lireEtat(stockage, uid) {
  const vide = { vues: [], proposee: false };
  if (!uid) return vide;
  try {
    const brut = stockage?.getItem(cleStockage(uid));
    if (!brut) return vide;
    const o = JSON.parse(brut);
    return { vues: Array.isArray(o?.vues) ? o.vues.filter((x) => typeof x === 'string') : [], proposee: o?.proposee === true };
  } catch { return vide; }
}
function ecrireEtat(stockage, uid, etat) {
  if (!uid) return;
  try { stockage?.setItem(cleStockage(uid), JSON.stringify(etat)); } catch { /* stockage plein ou privé : ignoré */ }
}
export function marquerVue(stockage, uid, id) {
  const etat = lireEtat(stockage, uid);
  if (!etat.vues.includes(id)) etat.vues.push(id);
  ecrireEtat(stockage, uid, etat);
}
export function marquerProposee(stockage, uid) {
  const etat = lireEtat(stockage, uid);
  etat.proposee = true;
  ecrireEtat(stockage, uid, etat);
}
/** Proposer la visite d'accueil ? Une seule fois par utilisateur et par appareil, jamais si déjà faite. */
export function doitProposerAccueil(stockage, uid) {
  if (!uid) return false;
  const etat = lireEtat(stockage, uid);
  return !etat.proposee && !etat.vues.includes('accueil');
}

// -----------------------------------------------------------------------------
// Questions fréquentes : recherche locale tolérante (minuscules, accents, ponctuation, une faute par mot).
// -----------------------------------------------------------------------------
/** Minuscules, sans accents latins ni voyelles brèves arabes, ponctuation → espace, lettres arabes « alif » unifiées. */
export function normaliser(s) {
  return String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[ً-ٰٟ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/œ/g, 'oe')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}
export const mots = (s) => normaliser(s).split(' ').filter(Boolean);

/** Distance d'édition ≤ 1 (insertion, suppression, substitution, ou deux lettres échangées). */
export function distanceUn(a, b) {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  if (a.length === b.length) {
    if (a.slice(i + 1) === b.slice(i + 1)) return true;
    return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
  }
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : b.slice(i + 1) === a.slice(i);
}

/** Un mot saisi correspond-il à un mot de référence ? exact, début de mot (≥ 3 lettres) ou une faute (mots ≥ 4 lettres). */
export function motCorrespond(saisi, ref) {
  if (saisi === ref) return true;
  if (saisi.length >= 3 && ref.startsWith(saisi)) return true;
  return saisi.length >= 4 && ref.length >= 4 && distanceUn(saisi, ref);
}

/** Entrées visibles pour un rôle. */
export const faqPour = (entrees, role) => (entrees ?? []).filter((x) => x.roles.includes(role));

/** Recherche : chaque mot saisi doit correspondre à un mot de la question, des mots-clés ou de la réponse. Classé par score. */
export function chercherFaq(entrees, role, requete) {
  const saisis = mots(requete);
  if (!saisis.length) return [];
  const res = [];
  for (const x of faqPour(entrees, role)) {
    const qm = mots(x.q); const km = (x.mots ?? []).flatMap(mots); const rm = mots(x.r);
    let score = 0; let tous = true;
    for (const w of saisis) {
      if (qm.some((m) => motCorrespond(w, m)) || km.some((m) => motCorrespond(w, m))) score += 3;
      else if (rm.some((m) => motCorrespond(w, m))) score += 1;
      else { tous = false; break; }
    }
    if (tous) res.push({ entree: x, score });
  }
  return res.sort((a, b) => b.score - a.score).map((r) => r.entree);
}

/** Contrôle de schéma d'un fichier de questions (utilisé par le test) → liste d'erreurs lisibles. */
export function erreursSchemaFaq(entrees, { visites = idsVisites() } = {}) {
  const err = []; const ids = new Set();
  if (!Array.isArray(entrees)) return ['pas un tableau'];
  for (const x of entrees) {
    const id = x?.id;
    if (typeof id !== 'string' || !/^faq_[a-z0-9_]+$/.test(id)) err.push(`id invalide : ${id}`);
    else if (ids.has(id)) err.push(`id en double : ${id}`); else ids.add(id);
    if (!Array.isArray(x?.roles) || !x.roles.length || x.roles.some((r) => !ROLES.includes(r))) err.push(`${id} : rôles invalides`);
    if (x?.visite !== null && x?.visite !== undefined && !visites.includes(x.visite)) err.push(`${id} : visite inconnue ${x.visite}`);
    if (typeof x?.q !== 'string' || !x.q.trim()) err.push(`${id} : question vide`);
    if (typeof x?.r !== 'string' || !x.r.trim()) err.push(`${id} : réponse vide`);
    if (!Array.isArray(x?.mots) || x.mots.some((m) => typeof m !== 'string' || !m.trim())) err.push(`${id} : mots invalides`);
    if (/<\/?[a-zA-Z!]/.test(`${x?.q}${x?.r}`)) err.push(`${id} : HTML interdit`);
    if (/\$|\d\s*(usd|usdt|dollars?)\b|\b(usd|usdt)\s*\d/i.test(`${x?.q}${x?.r}`)) err.push(`${id} : montant en dollars interdit`);
  }
  return err;
}
