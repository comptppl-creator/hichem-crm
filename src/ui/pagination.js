// =============================================================================
// src/ui/pagination.js — liste courte : 7 éléments puis « Voir 7 de plus ».
//
// listePaginee({ items, rendreLigne, taille = 7, vide, etiquette, id }) → { el, definir(items), reinitialiser() }
//   items       : tableau COMPLET (déjà filtré et trié) ; seuls `taille` éléments sont dessinés à la fois.
//   rendreLigne : (item, index) → Node (le contenu d'un <li>)
//   vide        : texte ou nœud affiché quand la liste est vide (comme composants.liste)
//   id          : préfixe d'identifiants : `${id}-liste`, `${id}-plus` (bouton), `${id}-compteur`
// `definir(nouveauxItems)` remplace les données et revient aux 7 premiers (à appeler quand un filtre change).
// Les totaux affichés ailleurs doivent être calculés sur la liste complète, pas sur les éléments visibles.
// =============================================================================
import * as C from './composants.js';
import { t } from '../i18n/index.js';
import { tranche, TAILLE_PAGE } from '../core/pagination.js';

export function listePaginee({ items = [], rendreLigne, taille = TAILLE_PAGE, vide, etiquette, id = 'pg' } = {}) {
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
  };
  dessiner();

  return {
    el: racine,
    definir(nouveaux) { donnees = Array.isArray(nouveaux) ? nouveaux : []; affiches = taille; dessiner(); },
    reinitialiser() { affiches = taille; dessiner(); },
  };
}
