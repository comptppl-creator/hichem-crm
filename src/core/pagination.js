// Pagination d'affichage NUMÉROTÉE (style Google « < 1 2 3 … 12 > »). Logique pure, sans DOM.
// Lignes par page : 5 sur écran étroit (≤ 640 px), 8 sinon. Aucun « Voir plus » : on change de page.

/** Lignes par page sur écran large (et taille maximale d'une page). */
export const TAILLE_PAGE = 8;
/** Lignes par page sur écran étroit. */
export const TAILLE_MOBILE = 5;
/** Largeur (px) jusqu'à laquelle l'écran est « étroit » (media query `(max-width: 640px)`). */
export const LARGEUR_ETROITE = 640;
/** Options visibles à la fois dans un menu déroulant de recherche (combobox : ce n'est pas une liste de pages). */
export const TAILLE_COMBO = 7;

/** Lignes par page selon la largeur de l'écran en px (largeur inconnue → écran large). */
export function taillePage(largeur) {
  return Number.isFinite(largeur) && largeur > 0 && largeur <= LARGEUR_ETROITE ? TAILLE_MOBILE : TAILLE_PAGE;
}

function entierPositif(x, repli) {
  return Number.isInteger(x) && x >= 1 ? x : repli;
}

/** Nombre de pages (≥ 1 même pour une liste vide, pour que « page 1 sur 1 » reste cohérent). */
export function nombrePages(total, taille = TAILLE_PAGE) {
  const n = Number.isFinite(total) ? Math.max(0, Math.floor(total)) : 0;
  return Math.max(1, Math.ceil(n / entierPositif(taille, TAILLE_PAGE)));
}

/** Ramène une page demandée dans [1, pages] (valeur invalide → 1). */
export function pageValide(n, pages) {
  const p = Number.isFinite(n) ? Math.floor(n) : 1;
  return Math.min(Math.max(1, p), Math.max(1, entierPositif(pages, 1)));
}

/**
 * Page `n` d'une liste. `n` hors limites est ramenée dans [1, pages].
 * → { visibles, page, pages, total, debut, fin, taille } ; `debut`/`fin` : rangs 1-based du premier/dernier élément
 * affiché (0 et 0 si la liste est vide) pour le compteur « 9–16 sur 94 ».
 */
export function page(items, n = 1, taille = TAILLE_PAGE) {
  const l = Array.isArray(items) ? items : [];
  const t = entierPositif(taille, TAILLE_PAGE);
  const pages = nombrePages(l.length, t);
  const p = pageValide(n, pages);
  const visibles = l.slice((p - 1) * t, p * t);
  return { visibles, page: p, pages, total: l.length, debut: visibles.length ? (p - 1) * t + 1 : 0, fin: visibles.length ? (p - 1) * t + visibles.length : 0, taille: t };
}

export const ELLIPSE = 'ellipse';

/**
 * Numéros à afficher dans la barre, avec des ellipses : jusqu'à 5 pages tout est montré ; au-delà, toujours la première,
 * la dernière, la courante et ses voisines ; un trou d'une seule page est comblé (jamais « … » pour un seul numéro).
 * Ex. (1, 12) → [1, 2, 'ellipse', 12] ; (6, 12) → [1, 'ellipse', 5, 6, 7, 'ellipse', 12].
 */
export function pagesAffichees(courante, total) {
  const n = Number.isFinite(total) ? Math.max(0, Math.floor(total)) : 0;
  if (n <= 0) return [];
  if (n <= 5) return Array.from({ length: n }, (_, i) => i + 1);
  const c = pageValide(courante, n);
  const set = new Set([1, n, c, c - 1, c + 1].filter((x) => x >= 1 && x <= n));
  // Près d'un bord, on garde quatre numéros d'un côté pour que la barre ne saute pas d'une page à l'autre.
  if (c <= 3) { set.add(2); set.add(3); set.add(4); }
  if (c >= n - 2) { set.add(n - 1); set.add(n - 2); set.add(n - 3); }
  const tri = [...set].sort((a, b) => a - b);
  const sortie = [];
  for (let i = 0; i < tri.length; i += 1) {
    if (i > 0) {
      const ecart = tri[i] - tri[i - 1];
      if (ecart === 2) sortie.push(tri[i] - 1);
      else if (ecart > 2) sortie.push(ELLIPSE);
    }
    sortie.push(tri[i]);
  }
  return sortie;
}

/**
 * Changement de taille de page (rotation, redimensionnement) : la page qui contient le premier élément visible
 * avant le changement. `courante`/`ancienneTaille` : état avant ; `nouvelleTaille` : après.
 */
export function pageApresChangementTaille(courante, ancienneTaille, nouvelleTaille) {
  const premier = (pageValide(courante, Number.MAX_SAFE_INTEGER) - 1) * entierPositif(ancienneTaille, TAILLE_PAGE);
  return Math.floor(premier / entierPositif(nouvelleTaille, TAILLE_PAGE)) + 1;
}

/**
 * Tranche d'un menu déroulant (combobox) : les `affiches` premiers éléments, combien il en reste et combien le prochain
 * clic en ajoute. Ce n'est PAS une pagination de liste (le menu s'allonge dans son cadre).
 */
export function tranche(liste, affiches = TAILLE_COMBO, taille = TAILLE_COMBO) {
  const l = Array.isArray(liste) ? liste : [];
  const t = Number.isInteger(taille) && taille >= 1 ? taille : TAILLE_COMBO;
  const n = Number.isFinite(affiches) ? Math.max(0, Math.floor(affiches)) : t;
  const visibles = l.slice(0, n);
  const reste = Math.max(0, l.length - visibles.length);
  return { visibles, reste, total: l.length, suivant: Math.min(t, reste) };
}

/**
 * Nombre de pages d'une liste lue à curseur (on ne connaît pas toujours le total sans tout lire).
 * `charges` : éléments déjà lus ; `encore` : il en reste au moins un à lire ; `total` : total connu (compteur serveur) ou null.
 * Tout lu → pages exactes ; sinon au moins une page de plus que ce qui est lu, ou davantage si le total connu le dit.
 */
export function nombrePagesCurseur({ charges, encore, total = null, taille = TAILLE_PAGE }) {
  const t = entierPositif(taille, TAILLE_PAGE);
  const lus = Number.isFinite(charges) ? Math.max(0, Math.floor(charges)) : 0;
  if (!encore) return Math.max(1, Math.ceil(lus / t));
  const minimum = Math.ceil((lus + 1) / t);
  const connu = Number.isInteger(total) && total > 0 ? Math.ceil(total / t) : 0;
  return Math.max(1, minimum, connu);
}
