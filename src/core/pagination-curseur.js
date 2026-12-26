// =============================================================================
// src/core/pagination-curseur.js — Pagination à curseur (logique pure, sans Firestore).
//
// But : ne JAMAIS lire la page 2 ou 3 tant qu'on ne l'a pas ouverte. On lit un « lot » de 8 documents
// (8 affichés + 1 pour savoir s'il en reste), puis un autre lot seulement quand on ouvre la page qui l'exige.
//
//   lirePage(n) → Promise<{ docs, fin }>   fourni par src/data/pagination-curseur.js (requête Firestore
//                                          orderBy + startAfter(dernier document) + limit(n)), ou par pagesMemoire.
//   creerFlux(lirePage, {lot, filtre})     une source triée lue paresseusement ; `filtre` (facultatif) écarte
//                                          des documents qu'on ne peut pas filtrer dans la requête.
//   creerPaginateur({flux, comparer})      les éléments affichés ; `suivante()` ajoute 8 éléments (une seule
//                                          lecture en cours à la fois, les pages déjà lues ne sont jamais relues).
//                                          Plusieurs flux + `comparer` = fusion triée (ex. fiche client).
//   lecteurAvecRepli(serveur, toutLire)    si l'index composé manque (pas encore publié), lit tout une fois
//                                          (requête simple) et sert ensuite les pages depuis la mémoire.
// =============================================================================
import { TAILLE_PAGE } from './pagination.js'; // 8 : taille maximale d'une page ; le lot lit 8 + 1

/** 8 affichés + 1 pour savoir s'il en reste. */
export const LOT_PAGE = TAILLE_PAGE + 1;
/** Lot plus grand quand un filtre local écarte des documents. */
export const LOT_FILTRE = 20;

/** Source triée lue par lots. `lus` = tous les documents lus jusqu'ici (pris ou en attente). */
export function creerFlux(lirePage, { lot = null, filtre = null } = {}) {
  const tampon = [];
  const lus = [];
  let fini = false;
  // Lot : 8 ; 20 par défaut avec un filtre local (qui écarte beaucoup), sauf lot donné (filtre qui écarte peu).
  const taille = Math.max(1, Math.floor(Number.isInteger(lot) && lot > 0 ? lot : (filtre ? LOT_FILTRE : LOT_PAGE)));
  async function remplir() {
    while (tampon.length === 0 && !fini) {
      const r = await lirePage(taille);
      const docs = Array.isArray(r?.docs) ? r.docs : [];
      fini = r?.fin === true || docs.length < taille;
      for (const d of docs) {
        lus.push(d);
        if (!filtre || filtre(d)) tampon.push(d);
      }
    }
  }
  return {
    async tete() { await remplir(); return tampon.length ? tampon[0] : null; },
    prendre() { return tampon.shift(); },
    /** Représente depuis le début les documents déjà lus (aucune nouvelle lecture) ; le curseur serveur reste où il est. */
    rembobiner() { tampon.length = 0; tampon.push(...(filtre ? lus.filter(filtre) : lus)); },
    get fini() { return fini && tampon.length === 0; },
    get lus() { return lus; },
  };
}

/** Plusieurs flux lus l'un après l'autre (le suivant n'est lu que quand le précédent est épuisé). */
export function enchainerFlux(liste) {
  const sources = (liste ?? []).filter(Boolean);
  let i = 0;
  return {
    async tete() {
      while (i < sources.length) {
        const x = await sources[i].tete();
        if (x !== null) return x;
        i += 1;
      }
      return null;
    },
    prendre() { return sources[i]?.prendre(); },
    get fini() { return sources.every((s) => s.fini); },
    get lus() { return sources.flatMap((s) => s.lus); },
  };
}

/**
 * Plusieurs flux déjà triés fusionnés en UN flux trié par `comparer` (fiche d'un client qui a absorbé des doublons : D59).
 * Un seul flux : renvoyé tel quel. `lus` / `fini` = ceux de l'ensemble.
 */
export function fusionnerFlux(liste, comparer = comparerRecentsDabord) {
  const sources = (liste ?? []).filter(Boolean);
  if (sources.length === 1) return sources[0];
  const meilleur = async () => {
    const tetes = await Promise.all(sources.map((s) => s.tete()));
    let k = -1;
    for (let i = 0; i < tetes.length; i += 1) {
      if (tetes[i] === null) continue;
      if (k < 0 || comparer(tetes[i], tetes[k]) < 0) k = i;
    }
    return k;
  };
  let choisi = -1;
  return {
    async tete() { choisi = await meilleur(); return choisi < 0 ? null : sources[choisi].tete(); },
    prendre() { return sources[choisi]?.prendre(); },
    get fini() { return sources.every((s) => s.fini); },
    get lus() { return sources.flatMap((s) => s.lus); },
  };
}

/**
 * Éléments lus par lots de 8. `items`, `encore` (il reste des éléments), `erreur` (dernière erreur, null sinon),
 * `pages` (nombre de pages ouvertes), `enCours`. `suivante()` ne rejette jamais : l'erreur est dans `erreur`.
 */
export function creerPaginateur({ flux, comparer = null, taille = TAILLE_PAGE } = {}) {
  const sources = (Array.isArray(flux) ? flux : [flux]).filter(Boolean);
  const t = Number.isInteger(taille) && taille >= 1 ? taille : TAILLE_PAGE;
  const etat = { items: [], encore: true, erreur: null, pages: 0, enCours: null };

  async function meilleur() {
    const tetes = await Promise.all(sources.map((s) => s.tete()));
    let k = -1;
    for (let i = 0; i < tetes.length; i += 1) {
      if (tetes[i] === null) continue;
      if (k < 0 || (comparer && comparer(tetes[i], tetes[k]) < 0)) k = i;
    }
    return k;
  }

  async function charger() {
    etat.erreur = null;
    try {
      for (let n = 0; n < t; n += 1) {
        const k = await meilleur();
        if (k < 0) break;
        etat.items.push(sources[k].prendre());
      }
      etat.encore = (await meilleur()) >= 0;
      etat.pages += 1;
    } catch (e) {
      etat.erreur = e;
    }
  }

  return {
    get items() { return etat.items; },
    get encore() { return etat.encore; },
    get erreur() { return etat.erreur; },
    get pages() { return etat.pages; },
    get enCours() { return etat.enCours !== null; },
    get sources() { return sources; },
    /** Ajoute la page suivante (rien si tout est déjà affiché). */
    suivante() {
      if (etat.enCours) return etat.enCours;
      if (!etat.encore && etat.erreur === null) return Promise.resolve();
      const p = charger().finally(() => { etat.enCours = null; });
      etat.enCours = p;
      return p;
    },
  };
}

/** lirePage sur un tableau déjà en mémoire (listes bornées, repli, tests). */
export function pagesMemoire(liste) {
  const l = Array.isArray(liste) ? liste : [];
  let pos = 0;
  return async (n) => {
    const docs = l.slice(pos, pos + n);
    pos += docs.length;
    return { docs, fin: pos >= l.length };
  };
}

/**
 * lirePage avec repli : `serveur(n)` (requête à curseur) ; si elle échoue faute d'index composé au PREMIER lot,
 * `toutLire()` (requête simple, index automatique) est appelé une fois, trié par `trier`, puis servi par pages.
 * `lire.repli` vaut true après le repli. Toute autre erreur est remontée.
 */
export function lecteurAvecRepli(serveur, toutLire, { trier = (l) => l, estIndexManquant = () => false } = {}) {
  let memoire = null;
  let premier = true;
  const lire = async (n) => {
    if (memoire) return memoire(n);
    try {
      const r = await serveur(n);
      premier = false;
      return r;
    } catch (e) {
      if (!premier || !toutLire || !estIndexManquant(e)) throw e;
      memoire = pagesMemoire(trier(await toutLire()));
      lire.repli = true;
      return memoire(n);
    }
  };
  lire.repli = false;
  return lire;
}

const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
// Ligne ou document qui DIMINUE la dette (paiement, annulation de remboursement).
const estCredit = (x) => Number(x?.creditDzd) > 0 || (Number(x?.montantDzd) > 0 && !!x?.caisse && x?.type !== 'remboursement');
/**
 * Plus récent d'abord : date ('AAAA-MM-JJ') décroissante, puis createdAt décroissant ; à égalité (saisie avec paiement : même
 * instant) le paiement est le plus récent, donc la dette précède (sinon le solde après la ligne est faux) ; puis id décroissant.
 */
export function comparerRecentsDabord(a, b) {
  return cmp(String(b?.date ?? ''), String(a?.date ?? ''))
    || (Number(b?.createdAt) || 0) - (Number(a?.createdAt) || 0)
    || estCredit(b) - estCredit(a)
    || cmp(String(b?.id ?? ''), String(a?.id ?? ''));
}
