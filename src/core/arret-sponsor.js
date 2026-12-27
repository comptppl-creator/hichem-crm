// « Arrêter et facturer le consommé » : un sponsoring à date fixe que le client arrête en cours de route. Logique pure.
// Nouveau prix = prix × dollars consommés / budget, au dinar le plus proche. Les règles Firestore refont ce calcul.
import { ErreurMetier } from './erreurs.js';
import { entier } from './money.js';
import { estProlongation } from './prolongation.js';

const OUVERTS = ['en_attente', 'lance', 'verifie'];

export const peutArreter = (op) => !!op && !estProlongation(op) && !op.arret && (op.statut === 'lance' || op.statut === 'verifie');

/** round(prix × consommé / budget), la moitié vers le haut, en arithmétique entière exacte. */
export function prixProrata(prixDzd, consommeUsdCents, budgetUsdCents) {
  const [p, c, b] = [BigInt(prixDzd), BigInt(consommeUsdCents), BigInt(budgetUsdCents)];
  return Number((2n * p * c + b) / (2n * b));
}

/**
 * `prolongations` : lignes `pro_…` du sponsoring. Le consommé total remplit l'origine puis les prolongations dans l'ordre.
 * → { lignes: [{id, consomme, prix, avant}], totalBudget, totalAncien, totalNouveau, delta, suite: {dzd, usd} }
 */
export function planArret(origine, prolongations, consommeUsdCents) {
  const lignesProlongees = (prolongations ?? []).filter((l) => l.statut !== 'probleme')
    .sort((a, b) => entier(a.createdAt) - entier(b.createdAt) || String(a.id).localeCompare(String(b.id)));
  const closes = lignesProlongees.filter((l) => !OUVERTS.includes(l.statut));       // déjà terminées : restent dues
  const toutes = [origine, ...lignesProlongees.filter((l) => OUVERTS.includes(l.statut))];
  const somme = (l, champ) => l.reduce((t, x) => t + entier(x[champ]), 0);
  const dejaConsomme = somme(closes, 'budgetUsdCents');
  const totalBudget = somme(toutes, 'budgetUsdCents') + dejaConsomme;
  if (!Number.isSafeInteger(consommeUsdCents) || consommeUsdCents < 1) throw new ErreurMetier('montant_invalide', { champ: 'consomme' });
  if (consommeUsdCents > totalBudget) throw new ErreurMetier('consomme_trop_grand', { champ: 'consomme' });
  if (consommeUsdCents <= dejaConsomme) throw new ErreurMetier('consomme_trop_petit', { champ: 'consomme' });
  let reste = consommeUsdCents - dejaConsomme;
  const lignes = toutes.map((l) => {
    const consomme = Math.min(reste, entier(l.budgetUsdCents));
    reste -= consomme;
    return { id: l.id, consomme, prix: prixProrata(entier(l.prixDzd), consomme, entier(l.budgetUsdCents)), avant: l };
  });
  const prolonge = lignes.slice(1);
  const suite = {
    dzd: prolonge.reduce((t, l) => t + l.prix, 0) + somme(closes, 'prixDzd'),
    usd: prolonge.reduce((t, l) => t + l.consomme, 0) + dejaConsomme,
  };
  const totalAncien = somme(toutes, 'prixDzd') + somme(closes, 'prixDzd');
  const totalNouveau = lignes[0].prix + suite.dzd;
  return { lignes, totalBudget, totalAncien, totalNouveau, delta: totalNouveau - totalAncien, suite };
}
