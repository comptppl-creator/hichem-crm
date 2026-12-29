// Cachet de l'entreprise : image réduite stockée dans la base (collection cachets, admin seul), jamais dans le dépôt.
// Logique pure : aucun DOM. La réduction (canvas) est dans ui/cachet.js.
export const CACHET_COTE_MAX_PX = 400;
export const CACHET_MAX_CARACTERES = 200000;
const MOTIF = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;

/** Dimensions réduites en gardant les proportions ; jamais agrandie ; au moins 1 px. */
export function dimensionsReduites(largeur, hauteur, max = CACHET_COTE_MAX_PX) {
  const w = Number(largeur);
  const h = Number(hauteur);
  if (!(w > 0) || !(h > 0)) return { largeur: 0, hauteur: 0 };
  const k = Math.min(1, max / Math.max(w, h));
  return { largeur: Math.max(1, Math.round(w * k)), hauteur: Math.max(1, Math.round(h * k)) };
}

/** Cette valeur est-elle un cachet stockable / imprimable ? (data URL d'image png, jpeg ou webp, taille bornée) */
export function cachetValide(s) {
  return typeof s === 'string' && s.length > 0 && s.length <= CACHET_MAX_CARACTERES && MOTIF.test(s);
}

/** Cachet à imprimer : la valeur si valide, sinon null (rien ne s'imprime). */
export function cachetImprimable(s) {
  return cachetValide(s) ? s : null;
}
