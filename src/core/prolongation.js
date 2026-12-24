// =============================================================================
// src/core/prolongation.js — Lot 11 : prolonger (payant) et mettre en pause un sponsoring à date fixe. Logique pure.
// Une prolongation est une LIGNE liée, reconnue à son identifiant `pro_{origine}_{…}` : argent, dette, caisse et rapports suivent
// les chemins habituels. L'origine porte un seul champ `suite` = { jours, dzd, usd, derniere, pause, pauseLe, pausePar } : même
// sponsor, même lien de suivi, fin repoussée. La pause ne change ni la date de fin ni le prix.
// =============================================================================
const PEUT = ['lance', 'verifie'];
const n = (v) => (Number.isSafeInteger(v) && v > 0 ? v : 0);

export const estProlongation = (op) => typeof op?.id === 'string' && op.id.startsWith('pro_');
export const idProlongation = (origineId, suffixe) => `pro_${origineId}_${suffixe}`;
/** Id du sponsoring d'origine d'une ligne (le suffixe ne contient pas de « _ »). */
export const origineDe = (ligneId) => ligneId.slice(4, ligneId.lastIndexOf('_'));
export const peutProlonger = (op) => !!op && !estProlongation(op) && PEUT.includes(op.statut);
export const peutPauser = peutProlonger;
export const estEnPause = (op) => op?.suite?.pause === true;

/** `suite` de l'origine après lui avoir ajouté (`signe` 1) ou retiré (-1) la ligne `ligne`. */
export function cumulProlongation(origine, ligne, signe = 1) {
  const s = origine?.suite ?? {};
  const c = (cle, champ) => Math.max(0, n(s[cle]) + signe * n(ligne[champ]));
  return { ...s, jours: c('jours', 'dureeJours'), dzd: c('dzd', 'prixDzd'), usd: c('usd', 'budgetUsdCents'), ...(signe > 0 ? { derniere: ligne.id } : {}) };
}

/** Totaux affichés au client et comparés à la plateforme : origine + prolongations. */
export const totauxSponsor = (op) => ({
  dureeJours: n(op?.dureeJours) + n(op?.suite?.jours),
  prixDzd: n(op?.prixDzd) + n(op?.suite?.dzd),
  budgetUsdCents: n(op?.budgetUsdCents) + n(op?.suite?.usd),
});
