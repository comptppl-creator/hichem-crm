// =============================================================================
// src/ui/carte-resultat.js — « Carte résultat » (lot 22, style Meta Ads Manager mobile).
//
// carteResultat({ id, lien, onClick, etat, texteEtat, titre, initiales, statut, sousTitre, comptePub, campagne, chiffres, bandeau, menu })
//   etat      : {clef, jours, urgence} (core/etat-fin) → badge en haut à gauche (pastille + texte), couleur d'urgence
//   menu      : [{libelle, onClick, variante}] facultatif → bouton « ⋮ » à droite (les actions s'ouvrent en fenêtre)
//   titre     : nom du sponsor / de l'offre ; vignette = initiales (core/etat-fin.initiales par défaut)
//   statut, sousTitre : ligne « Statut • Plateforme/objectif »
//   page : texte facultatif déjà traduit « Page : … » (D45, fiche client).
//   comptePub, campagne : textes facultatifs (D44) : « Compte pub : … » (nom du compte, « Organique », « Inconnu ») et « Campagne : … »
//   chiffres  : jusqu'à 3 {valeur, libelle, ton?} en colonnes (grand chiffre + légende), fournis par l'appelant
//   bandeau   : {texte, ton} facultatif, en bas avec chevron (dette, alerte…)
//   lien | onClick : TOUTE la carte est cliquable : un vrai lien <a> (ou <button>) dont la zone couvre la carte
//                    (role=link natif, clavier Entrée, nom accessible = titre, description = le reste).
// La carte est un <article> ; à mettre dans C.liste([...]) / listeCurseur comme une ligne.
// =============================================================================
import * as C from './composants.js';
import { t } from '../i18n/index.js';
import { initiales as initialesDe } from '../core/etat-fin.js';

/** Texte du badge d'état : « Se termine aujourd'hui », « 3 jours restants », « Terminé », « En retard de 2 j »… */
export function libelleEtat(etat) {
  if (!etat?.clef) return '';
  const n = Number.isInteger(etat.jours) ? etat.jours : null;
  if (etat.clef === 'restants' && n === 1) return t('carte_res.etat.restants_1');
  if (etat.clef === 'a_lancer' && n) return t('carte_res.etat.a_lancer_depuis', { n });
  return t(`carte_res.etat.${etat.clef}`, { n: n ?? '' });
}

let compteur = 0;

export function carteResultat({
  id, lien, onClick, etat = null, texteEtat, titre, initiales, statut, sousTitre, comptePub = null, campagne = null, page = null, chiffres = [], bandeau = null, menu = null,
} = {}) {
  compteur += 1;
  const base = `cres-${compteur}`;
  const urgence = etat?.urgence ?? 'neutre';
  const decrit = [];

  const texte = texteEtat ?? libelleEtat(etat);
  const badgeEtat = texte
    ? C.el('span', { class: ['carte-res-etat', `ton-${urgence}`], id: `${base}-etat` },
      C.el('span', { class: 'carte-res-pastille', aria: { hidden: 'true' } }), C.el('span', { text: texte }))
    : null;
  if (badgeEtat) decrit.push(`${base}-etat`);

  const actions = (menu ?? []).filter(Boolean);
  const boutonMenu = actions.length
    ? C.el('button', {
      type: 'button', class: 'carte-res-menu', text: '⋮', aria: { label: t('carte_res.actions', { titre }), haspopup: 'dialog' },
      on: { click: async (ev) => {
        ev.preventDefault(); ev.stopPropagation();
        const k = await C.ouvrirModale({ titre: titre ?? t('carte_res.actions_titre'),
          boutons: [...actions.map((a, i) => ({ libelle: a.libelle, variante: a.variante ?? 'secondaire', valeur: String(i) })),
            { libelle: t('bouton.annuler'), variante: 'discret', valeur: null }] });
        if (k !== null && k !== undefined) await actions[Number(k)]?.onClick?.();
      } },
    })
    : null;

  const sous = [statut, sousTitre].filter(Boolean).join(' • ');
  if (sous) decrit.push(`${base}-sous`);
  const titreEl = C.el('span', { class: 'carte-res-titre', text: titre ?? '—' });
  let principal;
  if (lien) principal = C.el('a', { class: 'carte-res-lien', href: lien }, titreEl);
  else if (onClick) principal = C.el('button', { type: 'button', class: 'carte-res-lien', on: { click: onClick } }, titreEl);
  else principal = C.el('span', { class: 'carte-res-lien carte-res-statique' }, titreEl);

  // D44 : colonne « Compte pub » (remplace le type Ouvert / Fermé dans les listes) + nom de la campagne s'il existe.
  const metas = [
    comptePub ? { cle: 'compte', texte: t('cnom.compte_carte', { nom: comptePub }) } : null,
    campagne ? { cle: 'campagne', texte: t('cnom.carte', { nom: campagne }) } : null,
    page ? { cle: 'page', texte: page } : null,                 // D45 : « Page : … » (déjà traduit par l'appelant)
  ].filter(Boolean);
  if (metas.length) decrit.push(`${base}-meta`);

  const cs = (chiffres ?? []).filter(Boolean).slice(0, 3);
  if (cs.length) decrit.push(`${base}-chiffres`);
  const blocChiffres = cs.length
    ? C.el('dl', { class: 'carte-res-chiffres', id: `${base}-chiffres`, data: { n: String(cs.length) } },
      cs.map((c) => C.el('div', { class: ['carte-res-chiffre', c.ton ? `ton-${c.ton}` : null] },
        C.el('dt', { class: 'carte-res-legende', text: c.libelle }),
        C.el('dd', { class: 'carte-res-valeur', text: String(c.valeur ?? '—') }))))
    : null;

  if (bandeau?.texte) decrit.push(`${base}-bandeau`);
  const blocBandeau = bandeau?.texte
    ? C.el('div', { class: ['carte-res-bandeau', `ton-${bandeau.ton ?? 'info'}`], id: `${base}-bandeau` },
      C.el('span', { class: 'carte-res-bandeau-texte', text: bandeau.texte }),
      lien || onClick ? C.icone('chevron', { taille: 18 }) : null)
    : null;

  if (decrit.length && principal.tagName !== 'SPAN') principal.setAttribute('aria-describedby', decrit.join(' '));

  return C.el('article', { id, class: ['carte-res', `ton-${urgence}`, lien || onClick ? 'carte-res-cliquable' : null] },
    badgeEtat || boutonMenu ? C.el('div', { class: 'carte-res-haut' }, badgeEtat ?? C.el('span', {}), boutonMenu) : null,
    C.el('div', { class: 'carte-res-entete' },
      C.el('span', { class: 'carte-res-vignette', aria: { hidden: 'true' }, text: initiales ?? initialesDe(titre) }),
      C.el('div', { class: 'carte-res-textes' }, principal,
        sous ? C.el('span', { class: 'carte-res-sous', id: `${base}-sous`, text: sous }) : null,
        metas.length ? C.el('span', { class: 'carte-res-meta', id: `${base}-meta` },
          metas.map((m) => C.el('span', { class: ['carte-res-meta-ligne', `carte-res-${m.cle}`], text: m.texte }))) : null)),
    blocChiffres, blocBandeau);
}
