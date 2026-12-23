// =============================================================================
// src/ui/par-page.js — « Suivi par page » (D45, §38) : champ « Page » des formulaires, fenêtres « Rattacher à une page » /
// « Affecter à une page », filtre « Page » des listes et onglet « Par page » de la fiche client.
//
// Tout texte est posé par textContent (noms de pages saisis par l'équipe ou proposés par l'assistante). Boutons ≥ 48 px.
// VUE INTERNE : les dollars de l'onglet « Par page » ne sont jamais repris dans un texte destiné au client.
// =============================================================================
import * as C from './composants.js';
import { t } from '../i18n/index.js';
import { modaleSaisie } from './clients-commun.js';
import { formatDzd, formatUsd } from '../core/money.js';
import { decalerMois, moisDe } from '../core/dates.js';
import {
  SANS_PAGE, ARCHIVEES, calculerParPage, normaliserPageId, pageDe, pageChoisissable, pageObligatoire, pagesDe, pagesActives, pageParDefaut,
  predicatPage as predicatPageCore, resoudrePage,
} from '../core/par-page.js';

const dzd = (n) => C.isoler(formatDzd(n));
const usd = (c) => C.isoler(formatUsd(c));
/** « Nom (plateforme) » — la plateforme est traduite. */
export const libelleOptionPage = (p) => `${p.nom} (${t(`pages.plateforme.${p.plateforme}`)})`;
/** Choix proposés (formulaires, rattachement) : les pages NON archivées, la valeur est la clé « plateforme:pageId » (D47). */
export const optionsPages = (client) => pagesActives(client).map((p) => ({ valeur: p.ref, libelle: libelleOptionPage(p) }));

/**
 * Nom à afficher pour la page d'un sponsor / paiement : le nom de la page (« (archivée) » si elle l'est) ; « À rattacher » pour un
 * ancien identifiant partagé par deux plateformes ; `sans` (« Sans page » par défaut) sinon.
 */
export function nomPageAffiche(client, ref, sans = t('page.sans')) {
  const r = resoudrePage(client, ref);
  if (r.page) return r.page.archivee ? t('page.nom_archivee', { nom: r.page.nom }) : r.page.nom;
  return r.etat === 'ambigu' ? t('page.a_rattacher') : sans;
}

/** Texte « Page : Nom » pour une carte (null si le client n'a aucune page) ; « Sans page » si le sponsor n'en a pas. */
export function textePageCarte(client, pageId) {
  if (!pagesDe(client).length) return null;
  return t('page.carte', { nom: nomPageAffiche(client, pageId) });
}

// ---------------------------------------------------------------------------------------------------------------------
// Champ « Page » d'un formulaire de sponsor (Nouveau sponsoring, Sponsor ouvert)
// ---------------------------------------------------------------------------------------------------------------------
/**
 * Champ dynamique : suit le client choisi. ≥ 2 pages → liste obligatoire ; 1 page → texte « choisie automatiquement » (rien à
 * saisir) ; 0 → rien. `lire()` renvoie l'identifiant choisi ('' sinon : la couche data pose la page unique).
 * `maj(client)` à appeler à chaque changement de client. `valider()` → erreurs de formulaire.
 */
export function champPageSponsor({ client = null, valeur = '' } = {}) {
  const champ = C.champ({ nom: 'page', libelle: t('page.label'), type: 'select', requis: true, valeur: '', aide: t('page.aide_obligatoire') });
  champ.input.id = 'champ-page';
  const info = C.el('p', { class: 'carte ton-info', id: 'page-auto', attrs: { role: 'status' } });
  const racine = C.el('div', { class: 'pile', id: 'bloc-page' }, champ.el, info);
  let courant = null;
  const api = {
    el: racine, nom: 'page', input: champ.input, requis: false,
    lire: () => (courant && pageObligatoire(courant) ? (champ.lire() ?? '') : ''),
    ecrire: (v) => champ.ecrire(v),
    erreur: (m) => champ.erreur(m),
    focus: () => champ.focus(),
    maj(c, choisie = '') {
      courant = c ?? null;
      const deux = !!c && pageObligatoire(c);
      const une = !!c && pageParDefaut(c);
      champ.input.replaceChildren(C.el('option', { value: '', text: t('commun.choisir') }),
        ...(deux ? optionsPages(c) : []).map((o) => C.el('option', { value: o.valeur, text: o.libelle })));
      champ.input.value = deux && pageChoisissable(c, choisie) ? pageChoisissable(c, choisie).ref : '';
      champ.erreur(null);
      champ.el.hidden = !deux;
      info.hidden = !une;
      info.textContent = une ? t('page.auto', { nom: pageDe(c, une).nom }) : '';
      racine.hidden = !deux && !une;
    },
    /** Erreurs de formulaire pour la page choisie (obligatoire dès 2 pages). */
    erreurs() {
      const v = champ.lire() ?? '';
      if (courant && pageObligatoire(courant) && !v) return [{ champ: 'page', code: 'requis', message: t('page.requise') }];
      return [];
    },
  };
  api.maj(client, valeur);
  return api;
}

// ---------------------------------------------------------------------------------------------------------------------
// Fenêtres « Rattacher à une page » (sponsor) et « Affecter à une page » (paiement)
// ---------------------------------------------------------------------------------------------------------------------
/** `enregistrer(pageId)` n'écrit que la page (data/…rattacherPage…). Renvoie true si enregistré. */
export async function rattacherAUnePage({ client, actuel = '', enregistrer } = {}) {
  const options = optionsPages(client);
  if (!options.length) {
    await C.ouvrirModale({ titre: t('page.rattacher_titre'), contenu: C.el('p', { class: 'modale-texte', id: 'page-rien', text: t('page.rattacher_rien') }),
      boutons: [{ libelle: t('bouton.fermer'), variante: 'discret', valeur: null }] });
    return false;
  }
  const champ = C.champ({ nom: 'page', libelle: t('page.label'), type: 'select', requis: true, valeur: pageChoisissable(client, actuel)?.ref ?? '',
    options, aide: t('page.rattacher_aide') });
  champ.input.id = 'champ-page-modif';
  return modaleSaisie({
    titre: t('page.rattacher_titre'), champs: [champ], ok: t('page.enregistrer'),
    valider: (v) => (v.page ? [] : [{ champ: 'page', code: 'requis', message: t('page.requise') }]),
    onValider: async (v) => { await enregistrer(normaliserPageId(v.page)); return true; },
  });
}

/** Paiement : la page est FACULTATIVE (vide = « non affecté »). */
export async function affecterAUnePage({ client, actuel = '', enregistrer } = {}) {
  const options = optionsPages(client);
  if (!options.length) {
    await C.ouvrirModale({ titre: t('page.affecter_titre'), contenu: C.el('p', { class: 'modale-texte', id: 'page-rien', text: t('page.rattacher_rien') }),
      boutons: [{ libelle: t('bouton.fermer'), variante: 'discret', valeur: null }] });
    return false;
  }
  const champ = C.champ({ nom: 'page', libelle: t('page.label'), type: 'select', valeur: pageChoisissable(client, actuel)?.ref ?? '', options, aide: t('page.affecter_aide') });
  champ.input.id = 'champ-page-affecter';
  champ.input.firstElementChild.textContent = t('page.affecter_aucune');
  return modaleSaisie({
    titre: t('page.affecter_titre'), champs: [champ], ok: t('page.enregistrer'),
    onValider: async (v) => { await enregistrer(normaliserPageId(v.page)); return true; },
  });
}

/** Champ facultatif « Page » d'un paiement (création). null si le client a moins d'une page. */
export function champPagePaiement(client) {
  const options = optionsPages(client);
  if (!options.length) return null;
  const champ = C.champ({ nom: 'page', libelle: t('page.paiement_champ'), type: 'select', valeur: '', options, aide: t('page.paiement_aide') });
  champ.input.id = 'champ-page-paiement';
  champ.input.firstElementChild.textContent = t('page.affecter_aucune');
  return champ;
}

// ---------------------------------------------------------------------------------------------------------------------
// Filtre « Page » des listes (fiche client › Sponsors et Paiements)
// ---------------------------------------------------------------------------------------------------------------------
/**
 * Liste déroulante « Page » : Toutes / une entrée par page de la fiche / « Sans page » (ou « Non affecté » pour les paiements).
 * `surChoix()` après chaque changement. Renvoie null si le client n'a aucune page. `etat.page` : '' | pageId | SANS_PAGE.
 */
export function filtrePage({ client, etat, id, surChoix, paiement = false }) {
  const options = optionsPages(client);
  const archivees = pagesDe(client).some((p) => p.archivee);
  if (!options.length && !archivees) return null;
  // Les pages archivées ne sont pas listées une à une (D47) : une seule entrée « Pages archivées » quand il y en a.
  const champ = C.champ({ nom: 'page', libelle: t('page.filtre'), type: 'select', valeur: etat.page ?? '',
    options: [...options, ...(archivees ? [{ valeur: ARCHIVEES, libelle: t('page.filtre_archivees') }] : []),
      { valeur: SANS_PAGE, libelle: paiement ? t('page.filtre_non_affecte') : t('page.filtre_sans') }] });
  champ.input.id = id;
  champ.input.firstElementChild.textContent = t('page.toutes');
  champ.input.addEventListener('change', () => { etat.page = champ.input.value; surChoix(); });
  return champ.el;
}

/** Prédicat de liste selon `etat.page` ('' = tout garder) — voir core/par-page.predicatPage (clé plateforme + pageId, D47). */
export const predicatPage = predicatPageCore;

// ---------------------------------------------------------------------------------------------------------------------
// Onglet « Par page »
// ---------------------------------------------------------------------------------------------------------------------
const libelleMois = (m) => `${t(`equipe.mois.${m.slice(5, 7)}`)} ${m.slice(0, 4)}`;
const optionsMois = (today, n = 24) => Array.from({ length: n }, (_, i) => { const m = decalerMois(moisDe(today), -i); return { valeur: m, libelle: libelleMois(m) }; });

const kv = (libelle, valeur, id) => C.el('div', { class: 'kv', id }, C.el('dt', { text: libelle }), C.el('dd', { text: valeur }));

function carteChiffres(c, { titre, sousTitre, id, ton }) {
  return C.carte({
    id, titre, sousTitre,
    enfants: [C.el('dl', { class: 'kv-liste', id: id ? `${id}-chiffres` : undefined },
      kv(t('pp.sponsors'), String(c.nbSponsors), id ? `${id}-nb` : undefined),
      kv(t('pp.depense'), t('pp.depense_valeur', { dzd: dzd(c.depenseDzd), usd: usd(c.depenseUsdCents) }), id ? `${id}-depense` : undefined),
      kv(t('pp.paye'), dzd(c.payeMoisDzd), id ? `${id}-paye` : undefined),
      kv(t('pp.reste'), dzd(c.resteDuDzd), id ? `${id}-reste` : undefined))],
    ton,
  });
}

/**
 * Onglet « Par page » : mois (défaut = mois courant), puces par page, une carte par page + « sans page » + total.
 * `charger()` → { client, operations, sponsorsOuverts, lignes, encaissements } (lu UNE fois, à la première ouverture).
 * Renvoie { el, demarrer }.
 */
export function sectionParPage({ ctx, charger }) {
  const etat = { mois: moisDe(ctx.today()), puce: '' };
  const zone = C.el('div', { class: 'pile', id: 'pp-zone' });
  let donnees = null;
  let demarre = false;

  const champMois = C.champ({ nom: 'mois', libelle: t('pp.mois'), type: 'select', valeur: etat.mois, options: optionsMois(ctx.today()) });
  champMois.input.id = 'pp-mois';
  champMois.input.firstElementChild.remove();                         // pas de choix vide : un mois est toujours choisi
  champMois.input.value = etat.mois;
  champMois.input.addEventListener('change', () => { etat.mois = champMois.input.value; dessiner(); });

  function dessiner() {
    if (!donnees) return;
    let r;
    try { r = calculerParPage({ ...donnees, mois: etat.mois }); } catch { C.vider(zone).append(C.el('p', { class: 'texte-discret', text: t('pp.erreur') })); return; }
    // D47 : une page archivée reste visible (avec « (archivée) ») tant qu'elle a des sponsors ou des paiements ; sinon elle est masquée.
    const aActivite = (c) => !!(c.nbSponsors || c.duDzd || c.depenseDzd || c.payeAffecteDzd || c.partRepartieDzd);
    const visibles = r.cartes.filter((c) => !c.archivee || aActivite(c));
    const nomCarte = (c) => (c.archivee ? t('page.nom_archivee', { nom: c.nom }) : c.nom);
    const puces = [{ cle: '', libelle: t('pp.toutes') }, ...visibles.map((c) => ({ cle: c.ref, libelle: nomCarte(c) })), { cle: SANS_PAGE, libelle: t('pp.sans_page') }];
    if (!puces.some((p) => p.cle === etat.puce)) etat.puce = '';
    const zonePuces = C.el('div', { class: 'filtres', id: 'pp-puces', attrs: { role: 'group', 'aria-label': t('pp.puces') } },
      puces.map((p, i) => {
        const b = C.bouton({ libelle: p.libelle, variante: etat.puce === p.cle ? 'principal' : 'secondaire', plein: true, id: `pp-puce-${i}`,
          onClick: () => { etat.puce = p.cle; dessiner(); } });
        b.setAttribute('aria-pressed', String(etat.puce === p.cle));
        return b;
      }));
    const cartes = [];
    visibles.forEach((c, i) => {
      if (etat.puce === '' || etat.puce === c.ref) {
        cartes.push(carteChiffres(c, { id: `pp-page-${i}`, titre: nomCarte(c), sousTitre: t('pp.plateforme', { plateforme: t(`pages.plateforme.${c.plateforme}`), id: c.pageId }) }));
      }
    });
    const sansUtile = r.sansPage.nbSponsors || r.sansPage.duDzd || r.sansPage.depenseDzd || r.sansPage.payeMoisDzd || r.sansPage.resteDuDzd;
    if ((etat.puce === '' || etat.puce === SANS_PAGE) && (sansUtile || !r.aDesPages)) {
      cartes.push(carteChiffres(r.sansPage, { id: 'pp-sans-page', titre: t('pp.sans_page') }));
    }
    const aides = [
      C.el('p', { class: 'texte-discret', id: 'pp-aide-depense', text: t('pp.aide_depense') }),
      r.nonAffecte.totalDzd > 0
        ? C.el('p', { class: 'texte-discret', id: 'pp-aide-repartition', text: t('pp.aide_repartition', { montant: dzd(r.nonAffecte.totalDzd), mois: dzd(r.nonAffecte.moisDzd) }) }) : null,
      r.nonAffecte.nonRepartiDzd > 0
        ? C.el('p', { class: 'texte-discret', id: 'pp-aide-non-reparti', text: t('pp.aide_non_reparti', { montant: dzd(r.nonAffecte.nonRepartiDzd) }) }) : null,
      r.sansPage.nbSponsors || r.sansPage.duDzd ? C.el('p', { class: 'texte-discret', text: t('pp.aide_sans_page') }) : null,
      C.el('p', { class: 'texte-discret', text: t('pp.aide_hors_sponsors') }),
    ].filter(Boolean);
    C.vider(zone).append(...[
      r.aDesPages ? null : C.el('p', { class: 'carte ton-info', id: 'pp-aucune-page', text: t('pp.aucune_page') }),
      r.aDesPages ? zonePuces : null,
      ...(cartes.length ? cartes : [C.el('p', { class: 'texte-discret', text: t('pp.aucun_choix') })]),
      carteChiffres(r.total, { id: 'pp-total', titre: t('pp.total'), ton: 'info' }),
      ...aides].filter(Boolean));                                   // append(null) écrirait le mot « null »
  }

  async function lire() {
    C.vider(zone).append(C.chargement());
    try { donnees = await charger(); dessiner(); } catch (e) {
      C.vider(zone).append(C.erreurLisible(e, { reessayer: lire }));
    }
  }

  return {
    el: C.el('div', { class: 'pile', id: 'pp-section' },
      C.el('p', { class: 'carte ton-info', id: 'pp-interne', text: t('pp.interne') }), champMois.el, zone),
    demarrer: () => { if (demarre) return; demarre = true; lire(); },
  };
}
