// =============================================================================
// src/ui/pagination.js — liste courte : 7 éléments puis « Voir 7 de plus ».
//
// listePaginee({ items, rendreLigne, taille = 7, vide, etiquette, id }) → { el, definir(items), reinitialiser() }
//   items       : tableau COMPLET (déjà filtré et trié) ; seuls `taille` éléments sont dessinés à la fois.
//   rendreLigne : (item, index) → Node (le contenu d'un <li>)
//   vide        : texte ou nœud affiché quand la liste est vide (comme composants.liste)
//   id          : préfixe d'identifiants : `${id}-liste`, `${id}-plus` (bouton), `${id}-compteur`
//   apresDessin : (visibles) → void, appelé après chaque dessin (facultatif)
// `definir(nouveauxItems)` remplace les données et revient aux 7 premiers (à appeler quand un filtre change).
// Les totaux affichés ailleurs doivent être calculés sur la liste complète, pas sur les éléments visibles.
// =============================================================================
import * as C from './composants.js';
import { t } from '../i18n/index.js';
import { tranche, TAILLE_PAGE } from '../core/pagination.js';

export function listePaginee({ items = [], rendreLigne, taille = TAILLE_PAGE, vide, etiquette, id = 'pg', apresDessin } = {}) {
  let donnees = Array.isArray(items) ? items : [];
  let affiches = taille;
  const racine = C.el('div', { class: 'pile', id: `${id}-liste` });

  const dessiner = () => {
    const { visibles, reste, total, suivant } = tranche(donnees, affiches, taille);
    C.vider(racine);
    racine.append(C.liste(visibles.map((x, i) => rendreLigne(x, i)), { vide, etiquette }));
    if (total > 0) {
      racine.append(C.el('p', { class: 'texte-discret', id: `${id}-compteur`, attrs: { role: 'status' }, aria: { live: 'polite' },
        text: t('commun.affiches', { n: visibles.length, total }) }));
    }
    if (reste > 0) {
      racine.append(C.bouton({ libelle: t('commun.voir_plus', { n: suivant }), variante: 'secondaire', plein: true, id: `${id}-plus`,
        onClick: () => { affiches += taille; dessiner(); } }));
    }
    if (apresDessin) apresDessin(visibles);
  };
  dessiner();

  return {
    el: racine,
    definir(nouveaux) { donnees = Array.isArray(nouveaux) ? nouveaux : []; affiches = taille; dessiner(); },
    reinitialiser() { affiches = taille; dessiner(); },
  };
}

// =============================================================================
// listeCurseur — même rendu que listePaginee, mais les données viennent d'un paginateur à curseur
// (core/pagination-curseur.creerPaginateur) : 7 éléments lus à l'ouverture, les 7 suivants SEULEMENT au clic.
//
// listeCurseur({ paginateur, rendreLigne, vide, etiquette, id, total, avantDessin, apresDessin })
//   → { el, demarrer(), redessiner(), paginateur }
//   total       : nombre total connu (compteur côté serveur) ou null ; le compteur affiche alors « n affichés ».
//   avantDessin : (items) → void, appelé avant chaque dessin (ex. calcul du solde cumulé de la fiche client).
//   Si la première page est déjà lue (paginateur.pages > 0), `demarrer()` ne relit rien.
// Erreur réseau : les lignes déjà là restent ; un message et un bouton « Réessayer » (`${id}-reessayer`) reprennent
// au même curseur. Les pages déjà ouvertes ne sont jamais relues.
// =============================================================================
export function listeCurseur({ paginateur, rendreLigne, vide, etiquette, id = 'pg', total = null, avantDessin, apresDessin } = {}) {
  const racine = C.el('div', { class: 'pile', id: `${id}-liste` });
  let totalConnu = Number.isInteger(total) ? total : null;
  // Un paginateur dont la première page est déjà lue (l'écran l'a attendue) n'est pas relu.
  let demarre = paginateur.pages > 0;

  const suite = async () => { await paginateur.suivante(); dessiner(); };

  function dessiner() {
    const items = paginateur.items;
    if (avantDessin) avantDessin(items);
    C.vider(racine);
    if (!demarre && items.length === 0) { racine.append(C.chargement()); return; }
    if (items.length === 0 && paginateur.erreur) {
      racine.append(C.erreurLisible(paginateur.erreur, { reessayer: suite }));
      return;
    }
    racine.append(C.liste(items.map((x, i) => rendreLigne(x, i, items)), { vide, etiquette }));
    if (items.length > 0) {
      racine.append(C.el('p', { class: 'texte-discret', id: `${id}-compteur`, attrs: { role: 'status' }, aria: { live: 'polite' },
        text: totalConnu !== null ? t('commun.affiches', { n: items.length, total: Math.max(totalConnu, items.length) }) : t('commun.affiches_n', { n: items.length }) }));
    }
    if (paginateur.erreur) {
      racine.append(C.el('p', { class: 'champ-erreur', attrs: { role: 'alert' }, text: t('commun.suite_erreur') }),
        C.bouton({ libelle: t('bouton.reessayer'), icone: 'rafraichir', variante: 'secondaire', plein: true, id: `${id}-reessayer`, onClick: suite }));
    } else if (paginateur.encore) {
      const reste = totalConnu !== null ? Math.max(0, totalConnu - items.length) : TAILLE_PAGE;
      racine.append(C.bouton({ libelle: t('commun.voir_plus', { n: Math.min(TAILLE_PAGE, reste || TAILLE_PAGE) }), variante: 'secondaire', plein: true, id: `${id}-plus`,
        onClick: suite }));
    }
    if (apresDessin) apresDessin(items);
  }
  dessiner();

  return {
    el: racine,
    paginateur,
    /** Lit la première page (une seule fois) puis dessine. */
    async demarrer() {
      if (demarre) return;
      demarre = true;
      await paginateur.suivante();
      dessiner();
    },
    redessiner: dessiner,
    definirTotal(n) { totalConnu = Number.isInteger(n) ? n : null; dessiner(); },
  };
}
