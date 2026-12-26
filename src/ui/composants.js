// =============================================================================
// src/ui/composants.js — Briques d'affichage partagées par tous les écrans.
//
// SÉCURITÉ (XSS) : tout est construit avec document.createElement + textContent.
// Aucune fonction de ce fichier n'utilise innerHTML/outerHTML/insertAdjacentHTML,
// et les écrans NE DOIVENT PAS en utiliser non plus. Passez des chaînes : elles
// deviennent des nœuds texte. Les liens `javascript:` sont refusés par el().
//
// CONVENTIONS
//   - Tous les textes visibles viennent de t() (src/i18n) : passez des textes déjà traduits.
//   - Tons : 'neutre' | 'bon' | 'alerte' | 'danger' | 'info'.
//   - Variantes de bouton : 'principal' | 'secondaire' | 'discret' | 'danger'.
//   - Tailles de bouton : 'normal' (48 px mini) | 'geant' (action principale de l'écran).
//
// API EXPORTÉE (signatures stables)
//   el(tag, props?, ...enfants)                      → HTMLElement
//   vider(noeud)                                     → noeud
//   icone(nom, {taille?=24, titre?})                 → SVGElement   (noms : ICONES)
//   bouton({libelle, onClick?, variante?, taille?, icone?, type?, desactive?, plein?, titre?, id?}) → HTMLButtonElement
//         onClick peut renvoyer une promesse : le bouton reste « occupé » (désactivé) jusqu'à la fin.
//   lienBouton({libelle, lien, variante?, taille?, icone?, plein?}) → HTMLAnchorElement
//   occuper(bouton, oui: bool, texte?)               → void
//   titreEcran(titre, {sousTitre?, retour?: '#/…', actions?: Node[]}) → HTMLElement
//   carte({titre?, sousTitre?, enfants?, ton?, id?}) → HTMLElement
//   grosChiffre({libelle, valeur, detail?, ton?, lien?, onClick?, id?, large?}) → HTMLElement
//         (lien → <a>, onClick → <button> ; large : pleine largeur sur téléphone, pour les montants)
//   grilleChiffres(tuiles: Node[])                   → HTMLElement
//   badge(texte, ton?)                               → HTMLElement
//   liste(elements: Node[], {vide?: Node|string, etiquette?}) → HTMLElement
//   ligneCliquable({titre, detail?, ton?, lien?, onClick?, action?: {libelle, onClick, variante?, icone?}, badge?, id?}) → HTMLElement
//   champ({nom, libelle, type?, valeur?, requis?, aide?, placeholder?, options?, inputmode?,
//          autocomplete?, min?, max?, pas?, lignes?, longueurMax?}) → Champ
//   selecteurExecutant({nom?, libelle?, aide?, exclure?, requis?, valeur?, membres?}) → Champ
//         AUCUNE valeur présélectionnée par défaut (règle métier : executePar sans défaut).
//   Champ = {el, input, nom, lire() → valeur|null, ecrire(v), erreur(texte|null), focus()}
//   formulaire({champs, libelleEnvoyer?, onEnvoyer, valider?, annuler?, id?}) → Formulaire
//   Formulaire = {el, valeurs() → object, afficherErreurs(erreurs), effacerErreurs()}
//         valider(valeurs) → Array<{champ, code}> (forme de core/validation) ; onEnvoyer(valeurs) async.
//         Une ErreurMetier levée par onEnvoyer est affichée sur le champ `details.champ` s'il existe.
//   afficherErreurs(champs: Champ[], erreurs, resume?: HTMLElement) → bool (true s'il y a des erreurs)
//   toast(message, type?='info'|'succes'|'erreur'|'alerte', {duree?}) → void
//   ouvrirModale({titre, contenu?, boutons: [{libelle, valeur, variante?, avant?: async () => bool}]}) → Promise<valeur|null>
//   confirmer(message, {titre?, ok?, annuler?, danger?}) → Promise<bool>
//   blocDetails(titre, contenu: Node|Node[], {ouvert?}) → HTMLDetailsElement
//   etatVide({titre, texte?, action?: {libelle, lien?|onClick?}, icone?}) → HTMLElement
//   chargement(texte?)                               → HTMLElement   (role=status)
//   erreurLisible(erreur, {reessayer?: fn, titre?})  → HTMLElement   (role=alert)
//   messageErreur(erreur)                            → string        (ErreurMetier → t('erreur.<code>'))
//   libelleExecutant(slug)                           → string
//   varsLisibles(vars)                               → object  (…Dzd → « 12 000 DA », …UsdCents → « 10,06 $ »,
//                                                              executePar/membre → nom, date/dernierJour → JJ/MM/AAAA)
//   dureeLisible(minutes)                            → string  (« 45 min », « 2 h 05 min », « 3 j »)
//   isoler(texte)                                    → string  (montant isolé U+2066…U+2069 : « 12 000 DA »
//                                                              garde son ordre dans une phrase arabe)
//   ecranBientot(conteneur, titre)                   → void    (gabarit « bientôt » des écrans à venir)
// =============================================================================
import { t, formatDate } from '../i18n/index.js';
import { liensContact } from '../core/text.js';
import { EXECUTANTS } from '../core/constants.js';
import { formatDzd, formatUsd } from '../core/money.js';

const SVG = 'http://www.w3.org/2000/svg';
let compteurId = 0;
const nouvelIdDom = (p) => `${p}-${++compteurId}`;

// -----------------------------------------------------------------------------
// DOM de base
// -----------------------------------------------------------------------------
function lienSur(url) {
  const u = String(url ?? '').trim();
  // Le navigateur ignore tabulations, retours à la ligne et caractères de contrôle dans le schéma
  // (« java\tscript: » = « javascript: ») : on les refuse purement et simplement.
  if (/[\u0000-\u001F\u007F]/.test(u)) return '#';
  if (u === '' || u.startsWith('#') || u.startsWith('./') || u.startsWith('?')) return u;
  if (/^(https?:|mailto:|tel:)/i.test(u)) return u;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(u)) return u; // chemin relatif
  return '#';
}

function ajouterEnfants(parent, enfants) {
  for (const e of enfants) {
    if (e === null || e === undefined || e === false) continue;
    if (Array.isArray(e)) { ajouterEnfants(parent, e); continue; }
    parent.append(e instanceof Node ? e : document.createTextNode(String(e)));
  }
}

/**
 * Crée un élément. props : class (string|string[]), text, id, type, name, value, href, role, hidden,
 * disabled, tabIndex, on: {evt: fn}, aria: {label: '…'}, data: {cle: '…'}, attrs: {nom: valeur}.
 */
export function el(tag, props = {}, ...enfants) {
  const n = document.createElement(tag);
  const p = props ?? {};
  for (const [k, v] of Object.entries(p)) {
    if (v === undefined || v === null || v === false) continue;
    switch (k) {
      case 'class': n.className = Array.isArray(v) ? v.filter(Boolean).join(' ') : String(v); break;
      case 'text': n.textContent = String(v); break;
      case 'href': n.setAttribute('href', lienSur(v)); break;
      case 'on': for (const [evt, fn] of Object.entries(v)) if (fn) n.addEventListener(evt, fn); break;
      case 'aria': for (const [a, x] of Object.entries(v)) if (x !== null && x !== undefined) n.setAttribute(`aria-${a}`, String(x)); break;
      case 'data': for (const [a, x] of Object.entries(v)) if (x !== null && x !== undefined) n.dataset[a] = String(x); break;
      case 'attrs': for (const [a, x] of Object.entries(v)) {
        if (x === null || x === undefined || x === false) continue;
        if (/^on/i.test(a)) continue; // jamais de gestionnaire en attribut
        n.setAttribute(a, x === true ? '' : String(x));
      } break;
      case 'disabled': case 'hidden': case 'required': case 'checked': case 'readOnly': case 'open':
        n[k] = !!v; break;
      case 'value': n.value = String(v); break;
      default: n[k] = v;
    }
  }
  ajouterEnfants(n, enfants);
  return n;
}

export function vider(noeud) {
  while (noeud?.firstChild) noeud.removeChild(noeud.firstChild);
  return noeud;
}

// -----------------------------------------------------------------------------
// Icônes (tracés statiques, 24×24, trait)
// -----------------------------------------------------------------------------
export const ICONES = {
  aujourdhui: ['M12 3v2', 'M12 19v2', 'M4.9 4.9l1.4 1.4', 'M17.7 17.7l1.4 1.4', 'M3 12h2', 'M19 12h2', 'M4.9 19.1l1.4-1.4', 'M17.7 6.3l1.4-1.4', 'C12 12 4'],
  clients: ['C9 8 3.5', 'M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6', 'M16 4.6a3.5 3.5 0 0 1 0 6.8', 'M18 14.3c2.1.7 3.5 2.8 3.5 5.7'],
  argent: ['M3 7h18v12H3z', 'M3 7l2-3h14l2 3', 'C12 13 2.5', 'M6.5 10.5v5', 'M17.5 10.5v5'],
  pub: ['M3 10v4a1 1 0 0 0 1 1h3l6 4V5L7 9H4a1 1 0 0 0-1 1z', 'M17 9a4 4 0 0 1 0 6', 'M19.5 6.5a7.5 7.5 0 0 1 0 11'],
  equipe: ['C12 7 3', 'M6 20c0-3.3 2.7-6 6-6s6 2.7 6 6', 'C4.5 10 2', 'C19.5 10 2', 'M1.5 18c0-2 1.2-3.6 3-4', 'M22.5 18c0-2-1.2-3.6-3-4'],
  reglages: ['M4 6h9', 'M17 6h3', 'C15 6 2', 'M4 12h3', 'M11 12h9', 'C9 12 2', 'M4 18h11', 'M19 18h1', 'C17 18 2'],
  plus: ['M12 5v14', 'M5 12h14'],
  deconnexion: ['M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3', 'M10 17l-5-5 5-5', 'M5 12h11'],
  langue: ['C12 12 9', 'M3 12h18', 'M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9', 'M12 3c-2.5 2.6-3.8 5.6-3.8 9s1.3 6.4 3.8 9'],
  chevron: ['M9 5l7 7-7 7'],
  retour: ['M15 5l-7 7 7 7'],
  alerte: ['M12 3l10 18H2z', 'M12 10v5', 'M12 18v.5'],
  info: ['C12 12 9', 'M12 11v6', 'M12 7.5v.5'],
  check: ['M5 12.5l4.5 4.5L19 7.5'],
  croix: ['M6 6l12 12', 'M18 6L6 18'],
  oeil: ['M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z', 'C12 12 3'],
  rafraichir: ['M20 11a8 8 0 1 0-2.3 5.7', 'M20 5v6h-6'],
  horloge: ['C12 12 9', 'M12 7v5l3 2'],
  sablier: ['M6 3h12', 'M6 21h12', 'M7 3c0 5 10 5 10 9s-10 4-10 9', 'M17 3c0 5-10 5-10 9s10 4 10 9'],
  cadenas: ['M5 11h14v10H5z', 'M8 11V7a4 4 0 0 1 8 0v4'],
  vide: ['M4 7h16l-1.5 13h-13z', 'M9 7V5a3 3 0 0 1 6 0v2'],
};

export function icone(nom, { taille = 24, titre } = {}) {
  const s = document.createElementNS(SVG, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('width', String(taille));
  s.setAttribute('height', String(taille));
  s.setAttribute('fill', 'none');
  s.setAttribute('stroke', 'currentColor');
  s.setAttribute('stroke-width', '2');
  s.setAttribute('stroke-linecap', 'round');
  s.setAttribute('stroke-linejoin', 'round');
  s.setAttribute('class', `icone icone-${nom}`);
  if (titre) {
    s.setAttribute('role', 'img');
    const ti = document.createElementNS(SVG, 'title');
    ti.textContent = titre;
    s.append(ti);
  } else {
    s.setAttribute('aria-hidden', 'true');
    s.setAttribute('focusable', 'false');
  }
  for (const tr of ICONES[nom] ?? ICONES.info) {
    if (tr.startsWith('C')) {
      const [cx, cy, r] = tr.slice(1).trim().split(/\s+/);
      const c = document.createElementNS(SVG, 'circle');
      c.setAttribute('cx', cx); c.setAttribute('cy', cy); c.setAttribute('r', r);
      s.append(c);
    } else {
      const p = document.createElementNS(SVG, 'path');
      p.setAttribute('d', tr);
      s.append(p);
    }
  }
  return s;
}

// -----------------------------------------------------------------------------
// Boutons
// -----------------------------------------------------------------------------
function classesBouton(variante = 'principal', taille = 'normal', plein = false) {
  return ['btn', `btn-${variante}`, taille === 'geant' ? 'btn-geant' : null, plein ? 'btn-plein' : null];
}

export function occuper(b, oui, texte) {
  if (!b) return;
  if (oui) {
    b.dataset.occupe = '1';
    b.disabled = true;
    b.setAttribute('aria-busy', 'true');
    if (texte) {
      const lib = b.querySelector('.btn-libelle');
      if (lib) { b.dataset.libelleAvant = lib.textContent; lib.textContent = texte; }
    }
  } else {
    delete b.dataset.occupe;
    b.disabled = b.dataset.desactive === '1';
    b.removeAttribute('aria-busy');
    const lib = b.querySelector('.btn-libelle');
    if (lib && b.dataset.libelleAvant !== undefined) { lib.textContent = b.dataset.libelleAvant; delete b.dataset.libelleAvant; }
  }
}

export function bouton({ libelle, onClick, variante = 'principal', taille = 'normal', icone: ic, type = 'button',
  desactive = false, plein = false, titre, id } = {}) {
  const b = el('button', {
    type, id, class: classesBouton(variante, taille, plein), disabled: desactive,
    attrs: { title: titre }, data: { desactive: desactive ? '1' : null },
  },
  ic ? icone(ic, { taille: taille === 'geant' ? 28 : 22 }) : null,
  el('span', { class: 'btn-libelle', text: libelle ?? '' }));
  if (onClick) {
    b.addEventListener('click', async (ev) => {
      if (b.dataset.occupe) return;
      const r = onClick(ev);
      if (r && typeof r.then === 'function') {
        occuper(b, true);
        try { await r; } finally { if (b.isConnected) occuper(b, false); }
      }
    });
  }
  return b;
}

export function lienBouton({ libelle, lien, variante = 'principal', taille = 'normal', icone: ic, plein = false, id } = {}) {
  return el('a', { href: lien, id, class: classesBouton(variante, taille, plein) },
    ic ? icone(ic, { taille: taille === 'geant' ? 28 : 22 }) : null,
    el('span', { class: 'btn-libelle', text: libelle ?? '' }));
}

/** WhatsApp · Appeler · Instagram d'un client ; null s'il n'a aucune coordonnée exploitable. */
export function boutonsContact(client, { id } = {}) {
  const l = liensContact(client);
  const lien = (href, libelle, dehors) => (href ? el('a', { class: 'btn btn-secondaire', href, attrs: dehors ? { target: '_blank', rel: 'noopener' } : {} },
    el('span', { class: 'btn-libelle', text: libelle })) : null);
  const liens = [lien(l.whatsapp, 'WhatsApp', true), lien(l.appel, t('contact.appeler'), false), lien(l.instagram, 'Instagram', true)].filter(Boolean);
  return liens.length ? el('div', { id, class: 'contacts' }, liens) : null;
}

// -----------------------------------------------------------------------------
// Mise en page
// -----------------------------------------------------------------------------
export function titreEcran(titre, { sousTitre, retour, actions } = {}) {
  return el('header', { class: 'ecran-entete' },
    retour ? el('a', { class: 'btn btn-discret btn-icone', href: retour, aria: { label: t('bouton.retour') } }, icone('retour')) : null,
    el('div', { class: 'ecran-entete-textes' },
      el('h1', { class: 'ecran-titre', text: titre, tabIndex: -1 }),
      sousTitre ? el('p', { class: 'ecran-sous-titre', text: sousTitre }) : null),
    actions?.length ? el('div', { class: 'ecran-entete-actions' }, actions) : null);
}

export function carte({ titre, sousTitre, enfants = [], ton, id } = {}) {
  const idTitre = titre ? nouvelIdDom('carte') : null;
  return el('section', { id, class: ['carte', ton ? `ton-${ton}` : null], aria: { labelledby: idTitre } },
    titre ? el('h2', { class: 'carte-titre', id: idTitre, text: titre }) : null,
    sousTitre ? el('p', { class: 'carte-sous-titre', text: sousTitre }) : null,
    enfants);
}

export function badge(texte, ton = 'neutre') {
  return el('span', { class: ['badge', `ton-${ton}`], text: texte });
}

export function grosChiffre({ libelle, valeur, detail, ton = 'neutre', lien, onClick, id, large = false } = {}) {
  const contenu = [
    el('span', { class: 'chiffre-libelle', text: libelle }),
    el('span', { class: 'chiffre-valeur', text: valeur }),
    detail ? el('span', { class: 'chiffre-detail', text: detail }) : null,
  ];
  const cls = ['chiffre', `ton-${ton}`, large ? 'chiffre-large' : null];
  if (lien) return el('a', { id, href: lien, class: [...cls, 'chiffre-lien'] }, contenu);
  if (onClick) return el('button', { id, type: 'button', class: [...cls, 'chiffre-lien'], on: { click: onClick } }, contenu);
  return el('div', { id, class: cls }, contenu);
}

export function grilleChiffres(tuiles) {
  return el('div', { class: 'grille-chiffres' }, tuiles);
}

export function liste(elements, { vide, etiquette } = {}) {
  const items = (elements ?? []).filter(Boolean);
  if (items.length === 0 && vide) {
    return typeof vide === 'string' ? etatVide({ titre: vide }) : vide;
  }
  return el('ul', { class: 'liste', aria: { label: etiquette } }, items.map((x) => el('li', { class: 'liste-item' }, x)));
}

export function ligneCliquable({ titre, detail, ton, lien, onClick, action, badge: b, id } = {}) {
  const textes = [
    el('span', { class: 'ligne-titre', text: titre }),
    detail ? el('span', { class: 'ligne-detail', text: detail }) : null,
  ];
  let principal;
  if (lien) {
    principal = el('a', { class: 'ligne-principal', href: lien }, el('span', { class: 'ligne-textes' }, textes),
      b ?? null, action ? null : icone('chevron', { taille: 20 }));
  } else if (onClick) {
    principal = el('button', { type: 'button', class: 'ligne-principal', on: { click: onClick } },
      el('span', { class: 'ligne-textes' }, textes), b ?? null, action ? null : icone('chevron', { taille: 20 }));
  } else {
    principal = el('div', { class: 'ligne-principal ligne-statique' }, el('span', { class: 'ligne-textes' }, textes), b ?? null);
  }
  return el('div', { id, class: ['ligne', ton ? `ton-${ton}` : null] },
    principal,
    action ? bouton({ libelle: action.libelle, onClick: action.onClick, variante: action.variante ?? 'secondaire', icone: action.icone }) : null);
}

// -----------------------------------------------------------------------------
// Formulaires
// -----------------------------------------------------------------------------
function enveloppeChamp({ nom, libelle, requis, aide, idInput, groupe = false }) {
  const idAide = aide ? `${idInput}-aide` : null;
  const idErreur = `${idInput}-erreur`;
  const etiquette = groupe
    ? el('legend', { class: 'champ-libelle' }, libelle, requis ? el('span', { class: 'champ-requis', text: ` (${t('commun.obligatoire')})` }) : null)
    : el('label', { class: 'champ-libelle', attrs: { for: idInput } }, libelle, requis ? el('span', { class: 'champ-requis', text: ` (${t('commun.obligatoire')})` }) : null);
  const aideEl = aide ? el('p', { class: 'champ-aide', id: idAide, text: aide }) : null;
  const erreurEl = el('p', { class: 'champ-erreur', id: idErreur, hidden: true, attrs: { role: 'alert' } });
  const racine = el(groupe ? 'fieldset' : 'div', { class: 'champ', data: { champ: nom } });
  return { racine, etiquette, aideEl, erreurEl, idAide, idErreur };
}

/** Un champ de saisie avec libellé, aide et message d'erreur visibles. */
export function champ({ nom, libelle, type = 'text', valeur = '', requis = false, aide, placeholder, options,
  inputmode, autocomplete, min, max, pas, lignes, longueurMax } = {}) {
  const idInput = nouvelIdDom(`ch-${nom}`);
  const env = enveloppeChamp({ nom, libelle, requis, aide, idInput });
  const decrit = [env.idAide].filter(Boolean).join(' ') || null;
  let input;
  if (type === 'select') {
    input = el('select', { id: idInput, name: nom, required: requis, aria: { describedby: decrit } },
      el('option', { value: '', text: t('commun.choisir') }),
      (options ?? []).map((o) => el('option', { value: o.valeur, text: o.libelle })));
    if (valeur !== null && valeur !== undefined) input.value = String(valeur);
  } else if (type === 'textarea') {
    input = el('textarea', { id: idInput, name: nom, required: requis, rows: lignes ?? 3,
      attrs: { placeholder, maxlength: longueurMax }, aria: { describedby: decrit } });
    input.value = valeur ?? '';
  } else {
    input = el('input', { id: idInput, name: nom, type, required: requis,
      attrs: { placeholder, inputmode, autocomplete, min, max, step: pas, maxlength: longueurMax },
      aria: { describedby: decrit } });
    input.value = valeur ?? '';
  }
  env.racine.append(env.etiquette, env.aideEl ?? '', input, env.erreurEl);
  const c = {
    el: env.racine, input, nom,
    lire() {
      if (type === 'checkbox') return input.checked;
      const v = input.value;
      if (typeof v !== 'string') return v;
      if (v.trim() === '') return null;
      return type === 'password' ? v : v.trim();
    },
    ecrire(v) { if (type === 'checkbox') input.checked = !!v; else input.value = v ?? ''; },
    erreur(texte) { poserErreur(c, env, texte, [env.idAide]); },
    focus() { input.focus(); },
    requis,
  };
  input.addEventListener('input', () => c.erreur(null));
  input.addEventListener('change', () => c.erreur(null));
  return c;
}

function poserErreur(c, env, texte, autresIds) {
  const cibles = c.input instanceof Element ? [c.input] : [];
  if (texte) {
    env.erreurEl.textContent = texte;
    env.erreurEl.hidden = false;
    env.racine.classList.add('champ-invalide');
    for (const i of cibles) {
      i.setAttribute('aria-invalid', 'true');
      i.setAttribute('aria-describedby', [...autresIds, env.idErreur].filter(Boolean).join(' '));
    }
  } else {
    env.erreurEl.textContent = '';
    env.erreurEl.hidden = true;
    env.racine.classList.remove('champ-invalide');
    for (const i of cibles) {
      i.removeAttribute('aria-invalid');
      const d = autresIds.filter(Boolean).join(' ');
      if (d) i.setAttribute('aria-describedby', d); else i.removeAttribute('aria-describedby');
    }
  }
}

export function libelleExecutant(slug) {
  if (!slug) return '';
  const k = `executant.${slug}`;
  const v = t(k);
  return v === k ? String(slug) : v;
}

/**
 * Sélecteur « Exécuté par » : 4 gros boutons radio, AUCUN choisi au départ (sauf `valeur` explicite).
 * `exclure` retire des membres (ex. l'exécutant pour « Vérifié par »).
 */
export function selecteurExecutant({ nom = 'executePar', libelle = t('champ.execute_par'), aide = t('champ.execute_par_aide'),
  exclure = [], requis = true, valeur = null, membres = EXECUTANTS } = {}) {
  const idBase = nouvelIdDom(`ch-${nom}`);
  const env = enveloppeChamp({ nom, libelle, requis, aide, idInput: idBase, groupe: true });
  const choix = membres.filter((m) => !exclure.includes(m));
  const radios = [];
  const grille = el('div', { class: 'choix-grille', attrs: { role: 'radiogroup' }, aria: { describedby: env.idAide, required: requis ? 'true' : null } },
    choix.map((m) => {
      const r = el('input', { type: 'radio', name: `${nom}-${idBase}`, value: m, class: 'choix-radio', id: `${idBase}-${m}` });
      if (valeur === m) r.checked = true;
      radios.push(r);
      return el('label', { class: 'choix', attrs: { for: `${idBase}-${m}` } }, r, el('span', { class: 'choix-texte', text: libelleExecutant(m) }));
    }));
  env.racine.append(env.etiquette, env.aideEl ?? '', grille, env.erreurEl);
  const c = {
    el: env.racine, input: grille, nom, requis,
    lire() { return radios.find((r) => r.checked)?.value ?? null; },
    ecrire(v) { for (const r of radios) r.checked = r.value === v; },
    erreur(texte) {
      poserErreur(c, env, texte, [env.idAide]);
      for (const r of radios) { if (texte) r.setAttribute('aria-invalid', 'true'); else r.removeAttribute('aria-invalid'); }
    },
    focus() { (radios.find((r) => r.checked) ?? radios[0])?.focus(); },
  };
  for (const r of radios) r.addEventListener('change', () => c.erreur(null));
  return c;
}

/** Affiche les erreurs `[{champ, code}]` (forme de core/validation). Renvoie true s'il y en a. */
export function afficherErreurs(champs, erreurs, resume) {
  const parNom = new Map(champs.map((c) => [c.nom, c]));
  for (const c of champs) c.erreur(null);
  let premier = null;
  const orphelines = [];
  for (const e of erreurs ?? []) {
    const c = parNom.get(e.champ);
    const texte = e.message ?? t(`erreur.${e.code}`);
    if (c) { c.erreur(texte); premier ??= c; } else orphelines.push(texte);
  }
  if (resume) {
    vider(resume);
    if ((erreurs ?? []).length) {
      resume.append(el('strong', { text: t('commun.formulaire_erreurs') }));
      for (const o of orphelines) resume.append(el('span', { class: 'resume-ligne', text: o }));
      resume.hidden = false;
    } else resume.hidden = true;
  }
  if (premier) premier.focus(); else if (resume && !resume.hidden) resume.focus();
  return (erreurs ?? []).length > 0;
}

/** Champ masqué (hidden / display:none, lui-même ou un ancêtre) : il n'est pas exigé à l'envoi. */
function estMasque(c) {
  const e = c.el;
  if (!(e instanceof Element) || !e.isConnected) return false;
  for (let n = e; n && n.nodeType === 1; n = n.parentElement) {
    if (n.hidden) return true;
    if (typeof getComputedStyle === 'function' && getComputedStyle(n).display === 'none') return true;
  }
  return false;
}

/**
 * Sans internet, une écriture reste en attente sans rien dire et se perd si la page est rechargée :
 * tant qu'elle n'est pas confirmée, on le dit et on demande confirmation avant de quitter la page.
 */
async function surveillerHorsLigne(promesse, delai = 1500) {
  const w = globalThis.window;
  if (!w?.addEventListener) return promesse;
  const retenir = (ev) => { ev.preventDefault(); ev.returnValue = ''; };
  let enCours = true;
  const avertir = () => {
    if (!enCours || globalThis.navigator?.onLine !== false) return;
    toast(t('commun.attente_reseau'), 'alerte', { duree: 10000 });
    w.addEventListener('beforeunload', retenir);
  };
  const minuteur = setTimeout(avertir, delai);
  w.addEventListener('offline', avertir);
  try {
    return await promesse;
  } finally {
    enCours = false;
    clearTimeout(minuteur);
    w.removeEventListener('offline', avertir);
    w.removeEventListener('beforeunload', retenir);
  }
}

/**
 * Formulaire avec validation visible. Les champs requis vides sont signalés avant `valider`.
 */
export function formulaire({ champs, libelleEnvoyer = t('bouton.enregistrer'), onEnvoyer, valider, annuler, id } = {}) {
  const resume = el('div', { class: 'form-resume', hidden: true, tabIndex: -1, attrs: { role: 'alert' } });
  const envoyer = bouton({ libelle: libelleEnvoyer, type: 'submit', plein: true });
  const valeurs = () => Object.fromEntries(champs.map((c) => [c.nom, c.lire()]));
  const form = el('form', { id, class: 'formulaire', attrs: { novalidate: true } },
    resume,
    champs.map((c) => c.el),
    el('div', { class: 'form-actions' },
      envoyer,
      annuler ? bouton({ libelle: t('bouton.annuler'), variante: 'discret', onClick: annuler, plein: true }) : null));
  const api = {
    el: form,
    valeurs,
    afficherErreurs: (erreurs) => afficherErreurs(champs, erreurs, resume),
    effacerErreurs: () => afficherErreurs(champs, [], resume),
  };
  // Le résumé disparaît dès qu'aucun champ n'est plus signalé (et qu'il ne reste aucune erreur « orpheline »).
  const majResume = () => {
    if (resume.hidden) return;
    if (!form.querySelector('.champ-invalide') && !resume.querySelector('.resume-ligne')) resume.hidden = true;
  };
  form.addEventListener('input', () => setTimeout(majResume, 0));
  form.addEventListener('change', () => setTimeout(majResume, 0));
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (envoyer.dataset.occupe) return;
    const v = valeurs();
    const erreurs = champs.filter((c) => c.requis && !estMasque(c) && (v[c.nom] === null || v[c.nom] === '' || v[c.nom] === false))
      .map((c) => ({ champ: c.nom, code: c.nom === 'executePar' ? 'executant_requis' : 'requis' }));
    const deja = new Set(erreurs.map((e) => e.champ));
    if (valider) for (const e of valider(v) ?? []) if (!deja.has(e.champ)) erreurs.push(e);
    if (api.afficherErreurs(erreurs)) return;
    occuper(envoyer, true, t('commun.envoi'));
    try {
      await surveillerHorsLigne(onEnvoyer?.(v));
    } catch (e) {
      const champErr = e?.details?.champ;
      if (champErr && champs.some((c) => c.nom === champErr)) {
        api.afficherErreurs([{ champ: champErr, code: e?.code ?? 'inconnue', message: messageErreur(e) }]);
      } else {
        // Erreur qui ne concerne aucun champ (lecture, réseau, exception inattendue) : seulement un message clair,
        // jamais « Corrigez les champs signalés en rouge ».
        api.afficherErreurs([]);
        resume.append(el('strong', { text: messageErreur(e) }));
        resume.hidden = false;
        resume.focus();
      }
    } finally {
      if (envoyer.isConnected) occuper(envoyer, false);
    }
  });
  return api;
}

// -----------------------------------------------------------------------------
// Messages : toast, modale, confirmation
// -----------------------------------------------------------------------------
function zoneToasts() {
  let z = document.getElementById('toasts');
  if (!z) {
    z = el('div', { id: 'toasts', class: 'toasts', attrs: { role: 'status' }, aria: { live: 'polite' } });
    document.body.append(z);
  }
  return z;
}

export function toast(message, type = 'info', { duree } = {}) {
  const ic = { succes: 'check', erreur: 'alerte', alerte: 'alerte', info: 'info' }[type] ?? 'info';
  const n = el('div', { class: ['toast', `toast-${type}`] }, icone(ic), el('span', { text: message }));
  zoneToasts().append(n);
  const ms = duree ?? (type === 'erreur' ? 7000 : 3500);
  setTimeout(() => { n.classList.add('toast-sortie'); setTimeout(() => n.remove(), 300); }, ms);
}

export function ouvrirModale({ titre, contenu, boutons = [] } = {}) {
  return new Promise((resoudre) => {
    const avant = document.activeElement;
    const idTitre = nouvelIdDom('modale');
    let fini = false;
    let surRetour = null;
    const dlg = el('dialog', { class: 'modale', aria: { labelledby: idTitre } });
    const fermer = (valeur) => {
      if (fini) return;
      fini = true;
      window.removeEventListener('hashchange', surRetour);
      try { dlg.close(); } catch { /* déjà fermée */ }
      dlg.remove();
      if (avant && avant.isConnected && typeof avant.focus === 'function') avant.focus();
      resoudre(valeur);
    };
    // Pendant l'enregistrement, ni « Annuler » ni Échap ne ferment la fenêtre : sinon l'écriture partait sans
    // aucun retour, et la même somme pouvait être saisie une seconde fois.
    let occupe = false;
    const btns = boutons.map((b) => bouton({
      libelle: b.libelle, variante: b.variante ?? 'secondaire', plein: true, desactive: b.desactive === true, id: b.id,
      onClick: async () => {
        if (occupe) return;
        if (b.avant) {
          occupe = true;
          const autres = btns.filter((x) => !x.disabled && x !== btns[boutons.indexOf(b)]);
          for (const x of autres) x.disabled = true;
          let ok = false;
          try {
            ok = await surveillerHorsLigne(b.avant());
          } finally {
            occupe = false;
            for (const x of autres) x.disabled = false;
          }
          if (!ok) return;
        }
        fermer(b.valeur ?? null);
      },
    }));
    const actions = el('div', { class: 'modale-actions' }, btns);
    // Le second tap d'un double tap ne doit pas répondre « Oui » à une question pas encore lue.
    actions.style.pointerEvents = 'none';
    setTimeout(() => { actions.style.pointerEvents = ''; }, 400);
    dlg.append(
      el('h2', { class: 'modale-titre', id: idTitre, text: titre }),
      el('div', { class: 'modale-contenu' }, contenu ?? null),
      actions);
    dlg.addEventListener('cancel', (ev) => { ev.preventDefault(); if (!occupe) fermer(null); });
    // « Retour » du navigateur : l'écran change dessous, la fenêtre se ferme avec lui.
    const hashOuverture = location.hash;
    surRetour = () => { if (location.hash !== hashOuverture && !occupe) fermer(null); };
    window.addEventListener('hashchange', surRetour);
    document.body.append(dlg);
    dlg.showModal();
    const cible = dlg.querySelector('input, select, textarea') ?? btns[0];
    cible?.focus();
  });
}

export function confirmer(message, { titre = t('bouton.confirmer'), ok = t('bouton.confirmer'), annuler = t('bouton.annuler'), danger = false } = {}) {
  return ouvrirModale({
    titre,
    contenu: el('p', { class: 'modale-texte', text: message }),
    boutons: [
      { libelle: ok, valeur: true, variante: danger ? 'danger' : 'principal' },
      { libelle: annuler, valeur: false, variante: 'discret' },
    ],
  }).then((v) => v === true);
}

// -----------------------------------------------------------------------------
// États : détails repliés, vide, chargement, erreur
// -----------------------------------------------------------------------------
export function blocDetails(titre, contenu, { ouvert = false } = {}) {
  return el('details', { class: 'details', open: ouvert },
    el('summary', { class: 'details-titre' }, el('span', { text: titre }), icone('chevron', { taille: 20 })),
    el('div', { class: 'details-contenu' }, contenu));
}

export function etatVide({ titre, texte, action, icone: ic = 'vide' } = {}) {
  return el('div', { class: 'etat etat-vide' },
    icone(ic, { taille: 40 }),
    el('p', { class: 'etat-titre', text: titre }),
    texte ? el('p', { class: 'etat-texte', text: texte }) : null,
    action ? (action.lien
      ? lienBouton({ libelle: action.libelle, lien: action.lien, variante: 'secondaire' })
      : bouton({ libelle: action.libelle, onClick: action.onClick, variante: 'secondaire' })) : null);
}

export function chargement(texte = t('commun.chargement')) {
  return el('div', { class: 'etat etat-chargement', attrs: { role: 'status' }, aria: { live: 'polite' } },
    el('span', { class: 'roue', aria: { hidden: 'true' } }),
    el('p', { class: 'etat-texte', text: texte }));
}

/**
 * Rechargement d'un écran après une saisie. S'il est déjà affiché, on le GARDE (plus d'écran vide à attendre), mais les
 * montants et détails sont masqués et rien n'est cliquable : jamais un ancien solde montré comme à jour. Au premier
 * chargement, affiche `sinon()`. Si c'est long, on le dit et on propose de recharger la page.
 */
export function actualiser(zone, sinon, { delai = 10_000 } = {}) {
  const contenu = [...zone.children].filter((x) => !x.matches('.etat-actualisation'));
  if (!contenu.length || contenu.some((x) => x.matches('.etat-chargement, .etat-erreur'))) {
    vider(zone).append(...[sinon()].flat().filter(Boolean));
    return false;
  }
  zone.querySelector(':scope > .etat-actualisation')?.remove();
  for (const x of contenu) { x.inert = true; x.classList.add('en-actualisation'); }
  const texte = el('p', { text: t('commun.actualisation') });
  const bandeau = el('div', { class: 'etat-actualisation', attrs: { role: 'status' } }, texte);
  zone.prepend(bandeau);
  setTimeout(() => {
    if (!bandeau.isConnected) return;
    texte.textContent = t('commun.actualisation_longue');
    bandeau.append(bouton({ libelle: t('commun.recharger_page'), variante: 'secondaire', onClick: () => location.reload() }));
  }, delai);
  return true;
}

export function messageErreur(e) {
  const code = e?.code;
  if (typeof code === 'string') {
    const k = `erreur.${code}`;
    const v = t(k);
    if (v !== k) return v;
  }
  return t('erreur.inconnue');
}

export function erreurLisible(erreur, { reessayer, titre = t('commun.erreur_titre') } = {}) {
  return el('div', { class: 'etat etat-erreur', attrs: { role: 'alert' } },
    icone('alerte', { taille: 40 }),
    el('p', { class: 'etat-titre', text: titre }),
    el('p', { class: 'etat-texte', text: messageErreur(erreur) }),
    reessayer ? bouton({ libelle: t('bouton.reessayer'), icone: 'rafraichir', variante: 'secondaire', onClick: reessayer }) : null);
}

// -----------------------------------------------------------------------------
// Mise en forme des variables (core → textes i18n)
// -----------------------------------------------------------------------------
export function dureeLisible(minutes) {
  if (!Number.isFinite(minutes)) return '';
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) return t('duree.minutes', { n: m });
  if (m < 48 * 60) return t('duree.heures', { h: Math.floor(m / 60), m: String(m % 60).padStart(2, '0') });
  return t('duree.jours', { n: Math.floor(m / 1440) });
}

/** Isole un texte de gauche à droite (montant, numéro) pour qu'il reste lisible dans une phrase arabe. */
export function isoler(texte) {
  return `\u2066${texte}\u2069`;
}

export function varsLisibles(vars = {}) {
  const sortie = {};
  for (const [k, v] of Object.entries(vars ?? {})) {
    if (v === null || v === undefined) { sortie[k] = ''; continue; }
    if (/Dzd$/.test(k) && Number.isFinite(v)) sortie[k] = isoler(formatDzd(v));
    else if (/UsdCents$/.test(k) && Number.isFinite(v)) sortie[k] = isoler(formatUsd(v));
    else if ((k === 'executePar' || k === 'membre' || k === 'verifiePar') && typeof v === 'string') sortie[k] = libelleExecutant(v);
    else if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) sortie[k] = formatDate(v);
    else sortie[k] = v;
  }
  return sortie;
}

/** Gabarit commun des écrans pas encore livrés. */
export function ecranBientot(conteneur, titre) {
  vider(conteneur);
  conteneur.append(
    titreEcran(titre),
    etatVide({ titre: t('commun.bientot_titre'), texte: t('commun.bientot_texte'), icone: 'sablier',
      action: { libelle: t('bouton.accueil'), lien: '#/aujourdhui' } }));
}
