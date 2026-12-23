// =============================================================================
// src/core/client-pages.js — Fiche client : pages en liste, pixel, site web, plateformes voulues (D38, §32).
//
// Champs OPTIONNELS du client (jamais obligatoires ; un client sans ces champs reste valide) :
//   pages              liste (≤ 20) de {plateforme: facebook|instagram|tiktok, pageId (ou identité TikTok) ≤ 64, nom ≤ 120,
//                      lien https ≤ 300 ('' = aucun), principale: bool}. Doublon (plateforme + pageId, casse ignorée) refusé ;
//                      au plus UNE principale par plateforme. Le nom du client n'a pas forcément de rapport avec celui de la page.
//   pixel              texte ≤ 64 ('' = aucun)
//   siteWeb            https ≤ 300 ('' = aucun)
//   plateformesVoulues sous-ensemble sans doublon de instagram | facebook | whatsapp | tiktok
// Module PUR. Les règles Firestore (clients/{id}) contrôlent la FORME de chaque entrée (champs exacts, bornes, https, ≤ 20) ;
// l'unicité des pageId et « une principale par plateforme » sont garanties ICI (trop coûteux à exprimer dans les règles).
// Proposition assistante `client_pages` : voir core/propositions.js (payload {clientId, action, page, note}).
// =============================================================================
export const PLATEFORMES_PAGE = ['facebook', 'instagram', 'tiktok'];
export const PLATEFORMES_VOULUES = ['instagram', 'facebook', 'whatsapp', 'tiktok'];
export const MAX_PAGES = 20;
export const MAX_PAGE_ID = 64;
export const MAX_NOM_PAGE = 120;
export const MAX_LIEN = 300;
export const MAX_PIXEL = 64;
export const CHAMPS_PAGE = ['plateforme', 'pageId', 'nom', 'lien', 'principale'];
export const ACTIONS_PAGE = ['ajouter', 'modifier'];

const estObjet = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const propre = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : v);

/** Lien : '' (aucun) ou https avec un hôte, sans espace, ≤ 300. */
export function lienHttpsPage(v) {
  if (typeof v !== 'string') return false;
  if (v === '') return true;
  if (v.length > MAX_LIEN || /\s/.test(v) || !/^https:\/\/[^/?#]+/.test(v)) return false;
  try { const u = new URL(v); return u.protocol === 'https:' && u.hostname.length > 0; } catch { return false; }
}

/** Clé d'unicité d'une page : plateforme + identifiant (casse ignorée). */
export const clePage = (p) => `${p?.plateforme}:${String(p?.pageId ?? '').trim().toLowerCase()}`;
export const pageEstPrincipale = (p) => p?.principale === true;

/** Entrée nettoyée : espaces réduits, lien '' par défaut, principale = booléen strict. */
export function normaliserPage(p) {
  const x = estObjet(p) ? p : {};
  return {
    plateforme: propre(x.plateforme) ?? '',
    pageId: propre(x.pageId) ?? '',
    nom: propre(x.nom) ?? '',
    lien: typeof x.lien === 'string' ? x.lien.trim() : '',
    principale: x.principale === true,
  };
}

export function normaliserPages(liste) {
  return Array.isArray(liste) ? liste.map(normaliserPage) : [];
}

/** Ordre canonique, sans doublon, valeurs inconnues conservées pour que la validation les refuse. */
export function normaliserVoulues(liste) {
  if (!Array.isArray(liste)) return [];
  const connues = PLATEFORMES_VOULUES.filter((x) => liste.includes(x));
  return connues;
}

/** Valide UNE entrée telle qu'elle sera stockée. → {ok, erreurs:[{champ, code}]} */
export function validerPage(p) {
  const c = [];
  if (!estObjet(p)) return { ok: false, erreurs: [{ champ: 'page', code: 'requis' }] };
  for (const k of Object.keys(p)) if (!CHAMPS_PAGE.includes(k)) c.push({ champ: k, code: 'champ_inconnu' });
  if (typeof p.plateforme !== 'string' || p.plateforme === '') c.push({ champ: 'plateforme', code: 'requis' });
  else if (!PLATEFORMES_PAGE.includes(p.plateforme)) c.push({ champ: 'plateforme', code: 'valeur_inconnue' });
  if (typeof p.pageId !== 'string' || p.pageId.trim() === '') c.push({ champ: 'pageId', code: 'requis' });
  else if (p.pageId.length > MAX_PAGE_ID) c.push({ champ: 'pageId', code: 'trop_long' });
  if (typeof p.nom !== 'string' || p.nom.trim() === '') c.push({ champ: 'nom', code: 'requis' });
  else if (p.nom.length > MAX_NOM_PAGE) c.push({ champ: 'nom', code: 'trop_long' });
  if (!lienHttpsPage(p.lien ?? '')) c.push({ champ: 'lien', code: 'lien_invalide' });
  if (typeof p.principale !== 'boolean') c.push({ champ: 'principale', code: 'valeur_inconnue' });
  return { ok: c.length === 0, erreurs: c };
}

/** Valide la LISTE : ≤ 20, chaque entrée, aucun doublon, une seule principale par plateforme. */
export function validerPages(liste) {
  if (!Array.isArray(liste)) return { ok: false, erreurs: [{ champ: 'pages', code: 'invalide' }] };
  const c = [];
  if (liste.length > MAX_PAGES) return { ok: false, erreurs: [{ champ: 'pages', code: 'trop_long' }] };
  liste.forEach((p, i) => { for (const e of validerPage(p).erreurs) c.push({ champ: `pages.${i}.${e.champ}`, code: e.code }); });
  if (c.length) return { ok: false, erreurs: c };
  const vues = new Set();
  const principales = new Set();
  let doublon = false;
  let multiple = false;
  for (const p of liste) {
    const k = clePage(p);
    if (vues.has(k)) doublon = true;
    vues.add(k);
    if (p.principale) { if (principales.has(p.plateforme)) multiple = true; principales.add(p.plateforme); }
  }
  if (doublon) c.push({ champ: 'pages', code: 'doublon' });
  if (multiple) c.push({ champ: 'pages', code: 'principale_multiple' });
  return { ok: c.length === 0, erreurs: c };
}

/** pixel, siteWeb, plateformesVoulues (chaque champ absent / null = non renseigné). */
export function validerExtras(s) {
  const c = [];
  const x = estObjet(s) ? s : {};
  if (x.pixel !== undefined && x.pixel !== null) {
    if (typeof x.pixel !== 'string') c.push({ champ: 'pixel', code: 'valeur_inconnue' });
    else if (x.pixel.length > MAX_PIXEL) c.push({ champ: 'pixel', code: 'trop_long' });
  }
  if (x.siteWeb !== undefined && x.siteWeb !== null && !lienHttpsPage(x.siteWeb)) c.push({ champ: 'siteWeb', code: 'lien_invalide' });
  if (x.plateformesVoulues !== undefined && x.plateformesVoulues !== null) {
    const l = x.plateformesVoulues;
    const bon = Array.isArray(l) && l.length <= PLATEFORMES_VOULUES.length && l.every((v) => PLATEFORMES_VOULUES.includes(v)) && new Set(l).size === l.length;
    if (!bon) c.push({ champ: 'plateformesVoulues', code: 'valeur_inconnue' });
  }
  return { ok: c.length === 0, erreurs: c };
}

/**
 * Applique UNE proposition à la liste de pages d'un client (aucune écriture). → {ok:true, pages, resultat} | {ok:false, code}
 *  - 'ajouter'  : la page (plateforme + pageId) ne doit pas déjà exister (`deja_presente`), 20 au plus (`trop_de_pages`) ;
 *  - 'modifier' : la page doit exister (`introuvable`) ; ses champs sont remplacés, les autres pages ne bougent pas.
 * Une page marquée principale retire la marque « principale » des AUTRES pages de la même plateforme.
 */
export function appliquerPage(pages, action, page) {
  if (!ACTIONS_PAGE.includes(action)) return { ok: false, code: 'action_inconnue' };
  const p = normaliserPage(page);
  if (!validerPage(p).ok) return { ok: false, code: 'page_invalide' };
  const liste = normaliserPages(pages);
  const k = clePage(p);
  const i = liste.findIndex((x) => clePage(x) === k);
  let sortie;
  if (action === 'ajouter') {
    if (i >= 0) return { ok: false, code: 'deja_presente' };
    if (liste.length >= MAX_PAGES) return { ok: false, code: 'trop_de_pages' };
    sortie = [...liste, p];
  } else {
    if (i < 0) return { ok: false, code: 'introuvable' };
    sortie = liste.map((x, j) => (j === i ? p : x));
  }
  if (p.principale) sortie = sortie.map((x) => (clePage(x) !== k && x.plateforme === p.plateforme ? { ...x, principale: false } : x));
  return { ok: true, pages: sortie, resultat: action === 'ajouter' ? 'ajoutee' : 'modifiee' };
}

/**
 * Validation EN LOT : sépare les propositions `client_pages` « à valider » applicables de celles qui sont bloquées, avec la
 * raison (`client_introuvable`, `deja_presente`, `introuvable`, `trop_de_pages`, `page_invalide`). Les propositions d'un même
 * client s'appliquent dans l'ordre, chacune sur le résultat de la précédente. Pure : ne modifie pas `clients`.
 */
export function planifierLotPages(propositions, clients) {
  const parId = new Map((clients ?? []).map((c) => [c.id, normaliserPages(c.pages)]));
  const aValider = [];
  const bloquees = [];
  for (const prop of propositions ?? []) {
    if (!prop || prop.type !== 'client_pages' || prop.statut !== 'a_valider') continue;
    const clientId = prop.payload?.clientId;
    if (!parId.has(clientId)) { bloquees.push({ prop, raison: 'client_introuvable' }); continue; }
    const r = appliquerPage(parId.get(clientId), prop.payload?.action, prop.payload?.page);
    if (!r.ok) { bloquees.push({ prop, raison: r.code }); continue; }
    parId.set(clientId, r.pages);
    aValider.push(prop);
  }
  return { aValider, bloquees };
}
