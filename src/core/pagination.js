// Pagination d'affichage : jamais plus de 7 éléments à la fois (téléphone), puis « Voir plus ». Logique pure.

export const TAILLE_PAGE = 7;

/**
 * Tranche d'une liste : les `affiches` premiers éléments, combien il en reste et combien le prochain clic en ajoute.
 * `affiches` est arrondi à un entier ≥ 0 ; `taille` ≥ 1 (7 par défaut).
 */
export function tranche(liste, affiches = TAILLE_PAGE, taille = TAILLE_PAGE) {
  const l = Array.isArray(liste) ? liste : [];
  const t = Number.isInteger(taille) && taille >= 1 ? taille : TAILLE_PAGE;
  const n = Number.isFinite(affiches) ? Math.max(0, Math.floor(affiches)) : t;
  const visibles = l.slice(0, n);
  const reste = Math.max(0, l.length - visibles.length);
  return { visibles, reste, total: l.length, suivant: Math.min(t, reste) };
}
