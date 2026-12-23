// =============================================================================
// src/ui/pagination.js — listes à PAGINATION NUMÉROTÉE (style Google « < 1 2 3 … 12 > »), lot « pagination partout » (D42).
//
// listePaginee({ items, rendreLigne, taille, vide, etiquette, id, apresDessin }) → { el, definir, majDonnees, reinitialiser, page }
//   items       : tableau COMPLET (déjà filtré et trié) ; seule la page courante est dessinée.
//   rendreLigne : (item, index) → Node (le contenu d'un <li>) ; `index` = rang dans la liste complète.
//   taille      : lignes par page ; par défaut 5 si l'écran est étroit (matchMedia max-width: 640px), 8 sinon, et la page
//                 suit la rotation / le redimensionnement en gardant le premier élément visible.
//   vide        : texte ou nœud affiché quand la liste est vide (comme composants.liste)
//   id          : préfixe d'identifiants : `${id}-liste` (conteneur), `${id}-compteur` (« 9–16 sur 94 »),
//                 `${id}-pages` (<nav>), `${id}-prec`, `${id}-suiv`, `${id}-page-N`, `${id}-annonce` (« Page 2 sur 12 »)
//   apresDessin : (visibles) → void, appelé après chaque dessin (facultatif)
//   memoire     : objet { page } gardé par l'écran (facultatif) : la liste y inscrit sa page et la reprend à sa création,
//                 pour rester sur la même page quand l'écran est reconstruit après une action sur une ligne.
// `definir(nouveaux)` = nouvelles données ET retour à la page 1 (un filtre / une recherche a changé).
// `majDonnees(nouveaux)` = nouvelles données en GARDANT la page courante (une ligne a été modifiée / validée) ; si la page
//   n'existe plus, on revient à la dernière.
// Les totaux affichés ailleurs doivent être calculés sur la liste complète, pas sur la page.
// =============================================================================
import * as C from './composants.js';
import { t } from '../i18n/index.js';
import {
  LARGEUR_ETROITE, ELLIPSE, taillePage, page as pageDe, pagesAffichees, pageApresChangementTaille, nombrePagesCurseur,
} from '../core/pagination.js';

// ----- Taille selon l'écran + réaction au changement (une seule écoute pour toutes les listes) -----
const REQUETE_ETROIT = `(max-width: ${LARGEUR_ETROITE}px)`;
const abonnes = new Set();
let ecoute = false;

function tailleEcran() {
  const mq = globalThis.matchMedia?.(REQUETE_ETROIT);
  if (mq) return taillePage(mq.matches ? LARGEUR_ETROITE : LARGEUR_ETROITE + 1);
  return taillePage(globalThis.innerWidth);
}

function abonner(inst) {
  abonnes.add(inst);
  if (ecoute) return;
  const mq = globalThis.matchMedia?.(REQUETE_ETROIT);
  if (!mq) return;
  ecoute = true;
  const surChangement = () => {
    for (const x of [...abonnes]) {
      if (x.vuAttache() && !x.racine.isConnected) { abonnes.delete(x); continue; } // écran quitté : on oublie la liste
      x.surChangementTaille();
    }
  };
  if (mq.addEventListener) mq.addEventListener('change', surChangement); else mq.addListener?.(surChangement);
}

// ----- Barre de pages (commune aux deux listes) -----
/**
 * Construit le <nav> : précédent, numéros (avec « … »), suivant. `occupe` désactive tout pendant une lecture.
 * Rien n'est dessiné s'il n'y a qu'une page.
 */
function remplirBarre(nav, { id, courante, pages, occupe = false, aller }) {
  C.vider(nav);
  nav.hidden = pages <= 1;
  if (pages <= 1) return;
  nav.setAttribute('aria-busy', occupe ? 'true' : 'false');
  const bouton = (idBtn, classe, contenu, libelle, cible, extra = {}) => C.el('button', {
    type: 'button', id: idBtn, class: ['pagination-bouton', classe], disabled: occupe || extra.desactive === true,
    aria: { label: libelle, current: extra.courante ? 'page' : null },
    on: { click: () => aller(cible, idBtn) },
  }, contenu);
  const items = [];
  items.push(bouton(`${id}-prec`, 'pagination-prec', C.icone('chevron', { taille: 22 }), t('pagination.precedent'), courante - 1, { desactive: courante <= 1 }));
  for (const x of pagesAffichees(courante, pages)) {
    if (x === ELLIPSE) {
      items.push(C.el('span', { class: 'pagination-ellipse', text: '…', aria: { hidden: 'true' } }));
    } else {
      const est = x === courante;
      items.push(bouton(`${id}-page-${x}`, est ? 'pagination-numero est-courante' : 'pagination-numero', String(x), t('pagination.aller', { n: x }), x, { courante: est }));
    }
  }
  items.push(bouton(`${id}-suiv`, 'pagination-suiv', C.icone('chevron', { taille: 22 }), t('pagination.suivant'), courante + 1, { desactive: courante >= pages }));
  nav.append(C.el('div', { class: 'pagination-liste' }, items));
}

function libelleNav(etiquette) {
  return etiquette ? `${t('pagination.nav')} — ${etiquette}` : t('pagination.nav');
}

function compteurTexte({ debut, fin, total }) {
  return total === null ? t('pagination.compteur_n', { de: debut, a: fin }) : t('pagination.compteur', { de: debut, a: fin, total });
}

/** Rend le focus au bouton qui vient d'être redessiné (le DOM a été reconstruit) : le numéro courant, ou précédent/suivant s'il reste actif. */
function rendreFocus(racine, id, idClique, courante) {
  const cible = (idClique && racine.querySelector(`#${CSS.escape(idClique)}`));
  const b = cible && !cible.disabled ? cible : racine.querySelector(`#${CSS.escape(`${id}-page-${courante}`)}`);
  b?.focus?.({ preventScroll: true });
}

function remonterSiBesoin(zone) {
  const r = zone.getBoundingClientRect?.();
  if (r && r.top < 0) zone.scrollIntoView?.({ block: 'start' });
}

// =============================================================================
// listePaginee — données déjà en mémoire
// =============================================================================
export function listePaginee({ items = [], rendreLigne, taille, vide, etiquette, id = 'pg', apresDessin, memoire = null } = {}) {
  let donnees = Array.isArray(items) ? items : [];
  const fixe = Number.isInteger(taille) && taille >= 1 ? taille : null;
  let tailleActive = fixe ?? tailleEcran();
  // `memoire` ({ page }) : objet gardé par l'écran, pour retrouver la page quand l'écran se reconstruit après une action.
  let courante = Number.isInteger(memoire?.page) && memoire.page >= 1 ? memoire.page : 1;
  let vu = false;

  const racine = C.el('div', { class: 'pile', id: `${id}-liste` });
  const zone = C.el('div', { class: 'pile' });
  const compteur = C.el('p', { class: 'texte-discret', id: `${id}-compteur` });
  const nav = C.el('nav', { id: `${id}-pages`, class: 'pagination', aria: { label: libelleNav(etiquette) }, hidden: true });
  // Annonce persistante (jamais recréée) : un lecteur d'écran lit « Page 2 sur 12 » à chaque changement de page.
  const annonce = C.el('p', { class: 'pagination-annonce', id: `${id}-annonce`, attrs: { role: 'status' }, aria: { live: 'polite' } });
  racine.append(zone, compteur, nav, annonce);

  function dessiner({ annoncer = false, idClique = null, remonter = false } = {}) {
    const r = pageDe(donnees, courante, tailleActive);
    courante = r.page;
    if (memoire) memoire.page = courante;
    C.vider(zone);
    zone.append(C.liste(r.visibles.map((x, i) => rendreLigne(x, r.debut - 1 + i)), { vide, etiquette }));
    compteur.hidden = r.total === 0;
    compteur.textContent = r.total === 0 ? '' : compteurTexte({ debut: r.debut, fin: r.fin, total: r.total });
    remplirBarre(nav, { id, courante, pages: r.pages, aller });
    if (annoncer && r.pages > 1) annonce.textContent = t('pagination.page_sur', { page: courante, pages: r.pages });
    if (!annoncer) annonce.textContent = '';
    if (idClique) rendreFocus(racine, id, idClique, courante);
    if (remonter) remonterSiBesoin(zone);
    if (racine.isConnected) vu = true;
    if (apresDessin) apresDessin(r.visibles);
  }

  function aller(n, idClique) {
    if (n === courante) return;
    courante = n;
    dessiner({ annoncer: true, idClique, remonter: true });
  }

  abonner({
    racine,
    vuAttache: () => vu,
    surChangementTaille() {
      if (fixe !== null) return;
      const nouvelle = tailleEcran();
      if (nouvelle === tailleActive) return;
      courante = pageApresChangementTaille(courante, tailleActive, nouvelle);
      tailleActive = nouvelle;
      dessiner();
    },
  });
  dessiner();

  return {
    el: racine,
    /** Nouvelles données ET page 1 (filtre / recherche changé). */
    definir(nouveaux) { donnees = Array.isArray(nouveaux) ? nouveaux : []; courante = 1; dessiner(); },
    /** Nouvelles données en gardant la page courante (ligne modifiée / validée) ; page disparue → dernière page. */
    majDonnees(nouveaux) { donnees = Array.isArray(nouveaux) ? nouveaux : []; dessiner(); },
    reinitialiser() { courante = 1; dessiner(); },
    get page() { return courante; },
    get taille() { return tailleActive; },
  };
}

// =============================================================================
// listeCurseur — mêmes pages numérotées, mais les données viennent d'un paginateur à curseur
// (core/pagination-curseur.creerPaginateur) : 9 documents lus à l'ouverture (8 + 1), la suite SEULEMENT quand on ouvre
// une page qui en a besoin. Atteindre la page N lit, dans l'ordre, les pages qui la précèdent (curseur) — jamais plus loin.
//
// listeCurseur({ paginateur, rendreLigne, vide, etiquette, id, total, avantDessin, apresDessin })
//   → { el, demarrer(), redessiner(), definirTotal(n), aller(n), paginateur }
//   total       : nombre total connu (compteur côté serveur) ou null : sans total, seules les pages déjà lues + la suivante
//                 sont proposées et le compteur n'affiche pas « sur N ».
//   rendreLigne : (item, index, tous) → Node ; `index` = rang dans la liste lue jusqu'ici.
//   avantDessin : (items) → void, appelé avant chaque dessin (ex. calcul du solde cumulé de la fiche client).
//   Si la première page est déjà lue (paginateur.pages > 0), `demarrer()` ne relit rien.
// Erreur réseau : les lignes déjà là restent ; un message et un bouton « Réessayer » (`${id}-reessayer`) reprennent
// au même curseur. Les pages déjà lues ne sont jamais relues.
// =============================================================================
export function listeCurseur({ paginateur, rendreLigne, vide, etiquette, id = 'pg', total = null, avantDessin, apresDessin } = {}) {
  let totalConnu = Number.isInteger(total) ? total : null;
  let tailleActive = tailleEcran();
  let courante = 1;
  let voulue = 1;
  let occupe = false;
  let vu = false;
  // Un paginateur dont la première page est déjà lue (l'écran l'a attendue) n'est pas relu.
  let demarre = paginateur.pages > 0;

  const racine = C.el('div', { class: 'pile', id: `${id}-liste` });
  const zone = C.el('div', { class: 'pile' });
  const compteur = C.el('p', { class: 'texte-discret', id: `${id}-compteur` });
  const erreurZone = C.el('div', { class: 'pile' });
  const nav = C.el('nav', { id: `${id}-pages`, class: 'pagination', aria: { label: libelleNav(etiquette) }, hidden: true });
  const annonce = C.el('p', { class: 'pagination-annonce', id: `${id}-annonce`, attrs: { role: 'status' }, aria: { live: 'polite' } });
  racine.append(zone, compteur, erreurZone, nav, annonce);

  /** Lit, dans l'ordre, ce qu'il faut pour afficher la page `n` (s'arrête à la fin de la liste ou à la première erreur). */
  async function aller(n, idClique = null, { annoncer = true } = {}) {
    if (occupe) return;
    voulue = Math.max(1, Math.floor(n) || 1);
    const besoin = voulue * tailleActive;
    if (paginateur.items.length < besoin && paginateur.encore) {
      occupe = true;
      dessiner();
      try {
        while (paginateur.items.length < besoin && paginateur.encore && !paginateur.erreur) await paginateur.suivante();
      } finally { occupe = false; }
    }
    const maxLue = Math.max(1, Math.ceil(paginateur.items.length / tailleActive));
    courante = Math.min(voulue, maxLue);
    dessiner({ annoncer, idClique, remonter: annoncer });
  }

  function dessiner({ annoncer = false, idClique = null, remonter = false } = {}) {
    const items = paginateur.items;
    if (avantDessin) avantDessin(items);
    C.vider(zone); C.vider(erreurZone);
    if (!demarre && items.length === 0) {
      zone.append(C.chargement());
      compteur.hidden = true; nav.hidden = true;
      return;
    }
    if (items.length === 0 && paginateur.erreur) {
      zone.append(C.erreurLisible(paginateur.erreur, { reessayer: async () => { await paginateur.suivante(); dessiner(); } }));
      compteur.hidden = true; nav.hidden = true;
      return;
    }
    const pages = nombrePagesCurseur({ charges: items.length, encore: paginateur.encore, total: totalConnu, taille: tailleActive });
    courante = Math.min(Math.max(1, courante), pages);
    const r = pageDe(items, courante, tailleActive);
    zone.append(C.liste(r.visibles.map((x, i) => rendreLigne(x, r.debut - 1 + i, items)), { vide, etiquette }));
    const totalAffiche = paginateur.encore ? (totalConnu !== null ? Math.max(totalConnu, items.length) : null) : items.length;
    compteur.hidden = items.length === 0;
    compteur.textContent = items.length === 0 ? '' : compteurTexte({ debut: r.debut, fin: r.fin, total: totalAffiche });
    remplirBarre(nav, { id, courante, pages, occupe, aller });
    if (paginateur.erreur) {
      erreurZone.append(C.el('p', { class: 'champ-erreur', attrs: { role: 'alert' }, text: t('commun.suite_erreur') }),
        C.bouton({ libelle: t('bouton.reessayer'), icone: 'rafraichir', variante: 'secondaire', plein: true, id: `${id}-reessayer`, onClick: () => aller(voulue, null, { annoncer: false }) }));
    }
    if (annoncer && pages > 1) annonce.textContent = t('pagination.page_sur', { page: courante, pages });
    if (!annoncer) annonce.textContent = '';
    if (idClique) rendreFocus(racine, id, idClique, courante);
    if (remonter) remonterSiBesoin(zone);
    if (racine.isConnected) vu = true;
    if (apresDessin) apresDessin(r.visibles);
  }
  dessiner();

  abonner({
    racine,
    vuAttache: () => vu,
    surChangementTaille() {
      const nouvelle = tailleEcran();
      if (nouvelle === tailleActive) return;
      const cible = pageApresChangementTaille(courante, tailleActive, nouvelle);
      tailleActive = nouvelle;
      aller(cible, null, { annoncer: false });
    },
  });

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
    aller,
    definirTotal(n) { totalConnu = Number.isInteger(n) ? n : null; dessiner(); },
    get page() { return courante; },
  };
}
