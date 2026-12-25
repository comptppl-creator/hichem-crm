// Recherche de clients par nom (champ « tape le nom » des formulaires). Logique pure.
import { normaliser, chiffres, numeroCherche } from './text.js';
import { tranche, TAILLE_COMBO } from './pagination.js';
import { texteRechercheSponsor } from './campagne-nom.js';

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
    const texte = `${normaliser(c.nomRecherche ?? c.nom)} ${normaliser(c.instagram)} ${normaliser(c.tel)} ${normaliser(Array.isArray(c.autresNoms) ? c.autresNoms.join(' ') : '')}`;
    const nums = chiffres(c.tel);
    return mots.every((m) => texte.includes(m) || (/^\+?\d+$/.test(m) && numeroCherche(m).length > 0 && nums.includes(numeroCherche(m))));
  });
}

/**
 * Options visibles de la combobox « Client » : clients filtrés (filtrerParNom), au plus `affiches` à la fois
 * (7 par défaut), avec le nombre restant et combien « Voir plus » en ajoute.
 */
export function optionsCombobox(clients, requete, affiches = TAILLE_COMBO) {
  const liste = (Array.isArray(clients) ? clients : []).filter(Boolean);
  return tranche(filtrerParNom(liste, requete), affiches, TAILLE_COMBO);
}

/** Option active après une flèche (sens +1 bas, -1 haut), en boucle ; -1 si aucune option. */
export function deplacerActif(index, nb, sens) {
  if (!Number.isInteger(nb) || nb <= 0) return -1;
  const i = Number.isInteger(index) && index >= 0 && index < nb ? index : (sens < 0 ? 0 : -1);
  return ((i + (sens < 0 ? -1 : 1)) % nb + nb) % nb;
}

/**
 * Sponsors (opérations ou sponsors ouverts) dont le client OU le nom de campagne contient TOUS les mots tapés
 * (« 3amo plastique » = client « 3amo… » + campagne « Plastique… »). `clientsParId` : Map id → client. Requête vide : tout.
 */
export function filtrerSponsors(sponsors, clientsParId, requete) {
  const liste = Array.isArray(sponsors) ? sponsors.filter(Boolean) : [];
  const mots = normaliser(requete).split(' ').filter(Boolean);
  if (mots.length === 0) return liste.slice();
  return liste.filter((s) => {
    const texte = texteRechercheSponsor(s, clientsParId?.get?.(s.clientId));
    return mots.every((m) => texte.includes(m));
  });
}
