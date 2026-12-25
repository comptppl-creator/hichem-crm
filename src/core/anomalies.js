// =============================================================================
// src/core/anomalies.js — Détecteur d'anomalies (logique pure, aucun accès réseau ni Firestore).
//
// Une erreur JavaScript ou une promesse rejetée non traitée sur l'appareil d'un membre devient UN petit document `anomalies`
// que l'admin lit dans « Alertes › Supervision ». Principes :
//  - AUCUNE donnée personnelle : e-mails, numéros, longues suites de chiffres et liens secrets de suivi sont effacés ; les
//    adresses sont réduites au nom du fichier ; la page est réduite à son écran (sans identifiant) ;
//  - bornes strictes (texte ≤ 200, pile ≤ 600) et au plus LIMITE_SESSION envois par session d'un appareil ;
//  - une même erreur, le même jour, n'est enregistrée qu'une fois (id = jour + empreinte), quel que soit l'appareil ;
//  - le bruit connu (extensions du navigateur, « ResizeObserver », erreurs d'un autre site sans détail) est ignoré.
// =============================================================================

export const LIMITE_SESSION = 5;
export const MAX_MESSAGE = 200;
export const MAX_PILE = 600;
export const MAX_PAGE = 60;
export const TYPES_ANOMALIE = ['js', 'promesse'];

const BRUIT = [
  /ResizeObserver loop/i,
  /^Script error\.?$/i,                          // erreur d'un autre site : le navigateur n'en donne aucun détail
  /chrome-extension:|moz-extension:|safari-extension:|safari-web-extension:/i,
  /Non-Error promise rejection captured/i,
  /^(?:undefined|null)$/i,
];

/** Efface ce qui pourrait identifier une personne ou ouvrir un accès, puis borne la longueur. */
export function nettoyer(texte, max = MAX_MESSAGE) {
  if (texte === null || texte === undefined) return '';
  let s = typeof texte === 'string' ? texte : (() => { try { return String(texte); } catch { return ''; } })();
  s = s
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[mail]')
    .replace(/https?:\/\/[^\s)'"]+/gi, (u) => { const f = u.split(/[?#]/)[0].split('/').pop(); return f ? `[url]/${f}` : '[url]'; })
    .replace(/\b\d{6,}\b/g, '[n]')
    .replace(/[A-Za-z0-9_-]{28,}/g, '[id]')
    .replace(/\s+/g, ' ')
    .trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/** Nom du fichier seul (sans dossier, sans paramètres) ; vide si inconnu. */
export function fichierDe(url) {
  if (typeof url !== 'string' || url === '') return '';
  const nom = url.split(/[?#]/)[0].split('/').filter(Boolean).pop() ?? '';
  return nettoyer(nom, 60);
}

/** Écran seul : `#/clients/abc123?x=1` → `clients` ; `#/tracking/<lien secret>` → `tracking` ; vide → `accueil`. */
export function pageDeHash(hash) {
  const h = typeof hash === 'string' ? hash.replace(/^#\/?/, '').split('?')[0] : '';
  const premier = h.split('/')[0].replace(/[^A-Za-z0-9_-]/g, '');
  return premier ? premier.slice(0, MAX_PAGE) : 'accueil';
}

/** Pile réduite : chaque ligne devient « fonction fichier:ligne » sans dossier ni adresse. */
export function pileReduite(pile) {
  if (typeof pile !== 'string' || pile === '') return '';
  const lignes = pile.split('\n').slice(0, 8).map((l) => nettoyer(l.replace(/\(?(?:https?|file):\/\/[^\s)]*\/([^\s/)?#]+)(?:[?#][^\s)]*)?/g, '$1'), 90));
  return nettoyer(lignes.join(' | '), MAX_PILE);
}

export const estBruit = (message) => BRUIT.some((r) => r.test(String(message ?? '').trim()));

/** Empreinte courte (djb2) : stable, sans dépendance, suffisante pour regrouper la même erreur. */
export function empreinte(texte) {
  let h = 5381;
  for (let i = 0; i < texte.length; i += 1) h = ((h << 5) + h + texte.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

/** Identifiant du document : une erreur donnée n'existe qu'une fois par jour (id déterministe → pas de doublon entre appareils). */
export const idAnomalie = (jour, cle) => `${jour}_${cle}`;

/**
 * Transforme ce que le navigateur donne (événement `error` ou `unhandledrejection`) en enregistrement, ou `null` si c'est du bruit.
 * @param {{type: 'js'|'promesse', message?: any, source?: string, ligne?: number, colonne?: number, pile?: string, hash?: string}} brut
 * @param {{jour: string, version?: string, role?: string, appareil?: string}} ctx
 */
export function construireAnomalie(brut, ctx) {
  if (!brut || !TYPES_ANOMALIE.includes(brut.type)) return null;
  const message = nettoyer(brut.message);
  if (message === '' || estBruit(message)) return null;
  if (estBruit(String(brut.source ?? '')) || estBruit(String(brut.pile ?? '').split('\n')[0])) return null;
  const fichier = fichierDe(brut.source);
  const ligne = Number.isSafeInteger(brut.ligne) && brut.ligne >= 0 ? brut.ligne : 0;
  const cle = empreinte(`${brut.type}|${message}|${fichier}|${ligne}`);
  return {
    id: idAnomalie(ctx.jour, cle),
    cle,
    jour: ctx.jour,
    type: brut.type,
    message,
    fichier,
    ligne,
    pile: pileReduite(brut.pile),
    page: pageDeHash(brut.hash),
    appareil: nettoyer(ctx.appareil ?? '', 40),
    version: nettoyer(ctx.version ?? '', 20),
  };
}

/** Navigateur et système en clair, sans numéro de version précis ni identifiant de l'appareil. */
export function appareilDe(userAgent) {
  const ua = String(userAgent ?? '');
  const systeme = /Android/i.test(ua) ? 'Android' : /iPhone|iPad|iPod/i.test(ua) ? 'iOS' : /Windows/i.test(ua) ? 'Windows' : /Mac OS/i.test(ua) ? 'Mac' : /Linux/i.test(ua) ? 'Linux' : '?';
  const navigateur = /Edg\//.test(ua) ? 'Edge' : /OPR\/|Opera/.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : '?';
  return `${navigateur} / ${systeme}`;
}

/** File d'envoi d'une session : refuse au-delà de la limite et les répétitions déjà vues. */
export function creerFile(limite = LIMITE_SESSION) {
  const vus = new Set();
  let envoyees = 0;
  return {
    /** true si l'anomalie doit partir. */
    accepter(a) {
      if (!a || vus.has(a.id) || envoyees >= limite) return false;
      vus.add(a.id);
      envoyees += 1;
      return true;
    },
    get envoyees() { return envoyees; },
  };
}

/** Pour l'écran admin : plus récentes d'abord, avec le nombre d'anomalies distinctes des dernières 24 h et 7 jours. */
export function resumeAnomalies(docs, { now }) {
  const liste = [...(docs ?? [])].filter((d) => d && typeof d.message === 'string')
    .sort((a, b) => (b.creeLe ?? 0) - (a.creeLe ?? 0));
  const depuis = (ms) => liste.filter((d) => (d.creeLe ?? 0) >= now - ms).length;
  return { liste, derniere24h: depuis(86_400_000), derniere7j: depuis(7 * 86_400_000), total: liste.length };
}
