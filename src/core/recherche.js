// Recherche de clients par nom (champ « tape le nom » des formulaires). Logique pure.
import { normaliser, chiffres } from './text.js';

/**
 * Garde les clients dont le nom (ou téléphone, ou Instagram) contient TOUS les mots tapés,
 * sans tenir compte des accents ni de la casse. Requête vide : tout est renvoyé, ordre conservé.
 */
export function filtrerParNom(clients, requete) {
  const liste = Array.isArray(clients) ? clients : [];
  const mots = normaliser(requete).split(' ').filter(Boolean);
  if (mots.length === 0) return liste.slice();
  return liste.filter((c) => {
    if (!c) return false;
    const texte = `${normaliser(c.nomRecherche ?? c.nom)} ${normaliser(c.instagram)} ${normaliser(c.tel)}`;
    const nums = chiffres(c.tel);
    return mots.every((m) => texte.includes(m) || (/^\d+$/.test(m) && nums.includes(m)));
  });
}
