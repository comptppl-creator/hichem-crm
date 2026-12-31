// =============================================================================
// src/ui/tuto.js — Visites guidées : anneau + bulle, bouton « ? Aide », questions fréquentes (§43, D50).
//
//   lancerVisite(visite, deps) → Promise<void>   démarre une visite (une seule à la fois)
//   ouvrirAide(deps)           → Promise<void>   fenêtre « ? Aide » : recherche de questions + liste des visites du rôle
//   proposerAccueil(deps, avant) → bool          bandeau fermable à la 1re connexion (dans le flux, ne couvre rien)
//   deps = { aller(hash), uid, role, reglages, stockage (localStorage ou null), hash?() }
//
// L'étape avance quand l'utilisateur touche VRAIMENT la cible : simple écouteur (phase de capture) qui ne bloque ni
// n'intercepte rien. Cible absente (droit manquant, autre écran) → étape sautée, avec navigation par le routeur existant.
// Textes en textContent uniquement. Aucune bibliothèque.
// =============================================================================
import * as C from './composants.js';
import { t, langue } from '../i18n/index.js';
import { lienHttpsValide } from '../core/rappel-vendredi.js';
import {
  visitesPour, visiteParId, cleTexte, cleTitre, cleResume, routeCorrespond, trouverEtape,
  lireEtat, marquerVue, marquerProposee, doitProposerAccueil, chercherFaq,
} from '../core/tuto.js';

let courante = null;

export const visiteEnCours = () => courante !== null;
export function arreterVisite() { courante?.terminer('passer'); }

const attendreMs = (ms) => new Promise((r) => setTimeout(r, ms));
/** Rendu et non masqué — y compris par un bloc replié « <details> » fermé (seul son titre <summary> reste visible). */
function visible(n) {
  if (!n || !n.isConnected || n.getClientRects().length === 0 || getComputedStyle(n).visibility === 'hidden') return false;
  for (let a = n.parentElement?.closest('details'); a; a = a.parentElement?.closest('details')) {
    if (!a.open && !(n.tagName === 'SUMMARY' && n.parentElement === a)) return false;
  }
  return true;
}
/** Cible rangée dans un onglet caché (onglets internes de l'accueil) : on ouvre cet onglet pour la montrer. */
function ouvrirOngletDe(n) {
  const panneau = n?.isConnected ? n.closest('[data-onglet-panneau][hidden]') : null;
  if (panneau?.dataset.ongletBouton) document.getElementById(panneau.dataset.ongletBouton)?.click();
}
const chargementEnCours = () => !!document.querySelector('#contenu .etat-chargement, #contenu .roue');

/** Attend la cible : arrêt si elle apparaît, ou si l'écran a fini de charger sans elle (étape absente), ou après `max` ms. */
async function attendre(selecteur, max = 6000) { // `max` court si l'écran est déjà connu pour ne pas avoir cette cible
  const debut = Date.now(); let calmes = 0;
  for (;;) {
    const n = document.querySelector(selecteur);
    if (visible(n)) return n;
    ouvrirOngletDe(n);
    calmes = chargementEnCours() ? 0 : calmes + 1;
    if (Date.now() - debut >= max || (calmes >= 3 && Date.now() - debut >= 450)) return null;
    await attendreMs(100);
  }
}

/** Amène la cible au milieu de l'écran (défilement de la fenêtre, plus fiable que scrollIntoView sur certains écrans). */
function centrer(n) {
  const vh = globalThis.visualViewport?.height ?? innerHeight;
  const r = n.getBoundingClientRect();
  const dy = r.top + r.height / 2 - vh / 2;
  if (r.height > vh * 0.8) window.scrollBy(0, r.top - 70); else window.scrollBy(0, dy);
}

export async function lancerVisite(visite, deps) {
  arreterVisite();
  const hash = deps.hash ?? (() => location.hash);
  const reduit = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const etapes = visite.etapes;
  const avant = document.activeElement;

  const anneau = C.el('div', { class: ['tuto-anneau', reduit ? '' : 'tuto-pulse'], id: 'tuto-anneau', aria: { hidden: 'true' }, hidden: true });
  const compteur = C.el('p', { class: 'tuto-compteur', id: 'tuto-compteur' });
  const texte = C.el('p', { class: 'tuto-texte', id: 'tuto-texte', aria: { live: 'polite' } });
  const indice = C.el('p', { class: 'tuto-indice texte-discret', id: 'tuto-indice' });
  const bPasser = C.bouton({ libelle: t('tuto.passer'), variante: 'discret', id: 'tuto-passer', onClick: () => terminer('passer') });
  const bPrec = C.bouton({ libelle: t('tuto.precedent'), variante: 'secondaire', id: 'tuto-precedent', onClick: () => precedent() });
  const bSuiv = C.bouton({ libelle: t('tuto.suivant'), variante: 'principal', id: 'tuto-suivant', onClick: () => suivant() });
  const bulle = C.el('div', { class: 'tuto-bulle', id: 'tuto-bulle', tabIndex: -1, hidden: true,
    attrs: { role: 'dialog', 'aria-label': t('tuto.bulle'), 'aria-describedby': 'tuto-texte', 'aria-modal': 'false' } },
  compteur, texte, indice, C.el('div', { class: 'tuto-actions' }, bPasser, bPrec, bSuiv));
  document.body.append(anneau, bulle);

  let jeton = 0; let cible = null; let ecouteCible = null; let raf = 0; let affichees = 0;
  const pile = []; // index des étapes affichées (pour « Précédent »)
  let idxCourant = -1;
  let absentSur = null;
  let essaisDefilement = 0;

  const preparer = async (et) => {
    const mon = jeton;
    if (et.route && !routeCorrespond(hash(), et.route)) { deps.aller(et.route); absentSur = null; }
    const n = await attendre(et.cible, absentSur === hash() ? 600 : 6000);
    absentSur = n ? null : hash(); // écran déjà chargé sans la cible : les étapes absentes suivantes sont sautées vite
    return mon === jeton && !!n;
  };

  function detacher() { if (cible && ecouteCible) cible.removeEventListener('click', ecouteCible, true); ecouteCible = null; }
  function lier(et) {
    detacher();
    cible = et.cible ? document.querySelector(et.cible) : null;
    if (!visible(cible)) cible = null;
    if (cible && et.avance === 'clic') {
      ecouteCible = () => { setTimeout(() => { if (courante && etapes[idxCourant] === et) suivant(); }, 150); };
      cible.addEventListener('click', ecouteCible, true); // capture, sans preventDefault ni stopPropagation
    }
  }

  function positionner() {
    raf = 0;
    if (bulle.hidden) return;
    const vw = globalThis.visualViewport?.width ?? innerWidth;
    const vh = globalThis.visualViewport?.height ?? innerHeight;
    const et = etapes[idxCourant];
    if (et && et.cible && (!cible || !cible.isConnected)) lier(et);
    const w = Math.min(vw - 16, 360);
    bulle.style.width = `${w}px`;
    const h = bulle.offsetHeight;
    if (!cible) {
      anneau.hidden = true;
      bulle.style.left = `${Math.max(8, (vw - w) / 2)}px`;
      bulle.style.top = `${Math.max(8, (vh - h) / 2)}px`;
      return;
    }
    let r = cible.getBoundingClientRect();
    // Cible hors de l'écran (défilement annulé par l'écran, contenu arrivé après coup) : on la ramène, quelques essais seulement.
    if ((r.bottom < 0 || r.top > vh) && essaisDefilement < 8) {
      essaisDefilement += 1;
      centrer(cible);
      r = cible.getBoundingClientRect();
    }
    anneau.hidden = false;
    Object.assign(anneau.style, { left: `${r.left - 6}px`, top: `${r.top - 6}px`, width: `${r.width + 12}px`, height: `${r.height + 12}px` });
    bulle.style.left = `${Math.min(Math.max(8, r.left + r.width / 2 - w / 2), Math.max(8, vw - w - 8))}px`;
    let top;
    if (r.bottom + 14 + h <= vh - 8) top = r.bottom + 14;
    else if (r.top - 14 - h >= 8) top = r.top - 14 - h;
    else top = (r.top + r.bottom) / 2 > vh / 2 ? 8 : vh - h - 8;
    bulle.style.top = `${top}px`;
  }
  const planifier = () => { if (!raf) raf = requestAnimationFrame(positionner); };

  function afficher(idx) {
    const et = etapes[idx];
    idxCourant = idx;
    essaisDefilement = 0;
    affichees += 1;
    lier(et);
    compteur.textContent = t('tuto.etape', { n: idx + 1, total: etapes.length });
    texte.textContent = t(cleTexte(visite, et));
    indice.textContent = et.avance === 'clic' && cible ? t('tuto.touchez') : '';
    bPrec.hidden = pile.length < 2;
    bSuiv.querySelector('.btn-libelle').textContent = idx === etapes.length - 1 ? t('tuto.terminer') : t('tuto.suivant');
    bulle.hidden = false;
    if (cible) {
      const r = cible.getBoundingClientRect();
      const vh = globalThis.visualViewport?.height ?? innerHeight;
      if (r.top < 70 || r.bottom > vh - 90) centrer(cible);
    }
    positionner();
    bulle.focus({ preventScroll: true });
  }

  async function montrer(depuis, sens) {
    const mon = ++jeton;
    bulle.hidden = true; anneau.hidden = true; detacher(); cible = null;
    const idx = await trouverEtape(etapes, depuis, sens, async (et) => mon === jeton && await preparer(et));
    if (mon !== jeton) return;
    if (idx < 0) {
      if (sens < 0 && pile.length) { await montrer(pile[pile.length - 1], 1); return; }
      terminer(affichees > 0 ? 'fin' : 'rien');
      return;
    }
    if (pile[pile.length - 1] !== idx) pile.push(idx);
    afficher(idx);
  }
  const suivant = () => montrer(idxCourant + 1, 1);
  const precedent = () => { if (pile.length < 2) return undefined; pile.pop(); const prev = pile.pop(); return montrer(prev, -1); };

  function terminer(raison) {
    if (courante?.anneau !== anneau) return;
    jeton += 1; detacher();
    removeEventListener('resize', planifier); removeEventListener('scroll', planifier, true);
    globalThis.visualViewport?.removeEventListener('resize', planifier);
    removeEventListener('hashchange', planifier); document.removeEventListener('keydown', surTouche, true);
    obs.disconnect(); if (raf) cancelAnimationFrame(raf);
    anneau.remove(); bulle.remove(); courante = null;
    if (raison === 'fin') { marquerVue(deps.stockage, deps.uid, visite.id); C.toast(t('tuto.fini'), 'succes'); }
    if (raison === 'rien') C.toast(t('tuto.rien'), 'info');
    if (avant?.isConnected && typeof avant.focus === 'function') avant.focus({ preventScroll: true });
  }
  const surTouche = (ev) => { if (ev.key === 'Escape') terminer('passer'); };
  const obs = new MutationObserver((muts) => {
    if (muts.some((m) => !bulle.contains(m.target) && !anneau.contains(m.target))) planifier();
  });

  courante = { id: visite.id, anneau, terminer };
  addEventListener('resize', planifier);
  addEventListener('scroll', planifier, true);
  globalThis.visualViewport?.addEventListener('resize', planifier);
  addEventListener('hashchange', planifier);
  document.addEventListener('keydown', surTouche, true);
  obs.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'class', 'style'] });
  await montrer(0, 1);
}

// -----------------------------------------------------------------------------
// Fenêtre « ? Aide » : questions fréquentes + visites du rôle
// -----------------------------------------------------------------------------
async function chargerFaq() {
  try { return (await import(langue() === 'ar' ? '../i18n/ar.faq.js' : '../i18n/fr.faq.js')).default; } catch { return []; }
}

export async function ouvrirAide(deps) {
  const visites = visitesPour(deps.role);
  const etat = lireEtat(deps.stockage, deps.uid);
  const faq = await chargerFaq();
  let choix = null;
  const fermerModale = (n) => n.closest('dialog')?.dispatchEvent(new Event('cancel', { cancelable: true }));
  const lien = lienHttpsValide(deps.reglages?.lienAssistant) ? String(deps.reglages.lienAssistant).trim() : null;

  const champ = C.el('input', { type: 'search', id: 'aide-recherche', class: 'tuto-recherche', autocomplete: 'off',
    attrs: { 'aria-label': t('tuto.faq_champ'), placeholder: t('tuto.faq_champ'), enterkeyhint: 'search' } });
  const resultats = C.el('div', { id: 'aide-resultats', class: 'pile', aria: { live: 'polite' } });
  const montrer = (v) => { choix = v; fermerModale(champ); };

  const carteFaq = (x) => {
    const v = x.visite && visites.some((y) => y.id === x.visite) ? x.visite : null;
    return C.el('div', { class: 'tuto-faq', id: `aide-${x.id}` },
      C.el('p', { class: 'tuto-faq-q', text: x.q }), C.el('p', { class: 'tuto-faq-r', text: x.r }),
      v ? C.bouton({ libelle: t('tuto.faq_montrer'), variante: 'secondaire', id: `aide-montrer-${x.id}`, onClick: () => montrer(v) }) : null);
  };
  const majResultats = () => {
    C.vider(resultats);
    const q = champ.value.trim();
    if (!q) return;
    const trouves = chercherFaq(faq, deps.role, q);
    if (trouves.length) { resultats.append(...trouves.slice(0, 6).map(carteFaq)); return; }
    resultats.append(C.el('p', { id: 'aide-aucun', text: t('tuto.faq_aucun') }),
      lien
        ? C.el('a', { id: 'aide-assistante', class: 'btn btn-secondaire btn-plein', href: lien, target: '_blank', rel: 'noopener noreferrer' },
          C.el('span', { class: 'btn-libelle', text: t('tuto.faq_assistante') }))
        : C.el('p', { id: 'aide-admin', class: 'texte-discret', text: t('tuto.faq_admin') }));
  };
  champ.addEventListener('input', majResultats);

  const liste = C.el('ul', { class: 'tuto-liste', id: 'aide-visites' }, visites.map((v) => C.el('li', { class: 'tuto-visite', id: `aide-visite-${v.id}` },
    C.el('div', { class: 'tuto-visite-textes' },
      C.el('strong', { text: t(cleTitre(v)) }), C.el('span', { class: 'texte-discret', text: t(cleResume(v)) }),
      etat.vues.includes(v.id) ? C.el('span', { class: 'badge', text: t('tuto.vue') }) : null),
    C.bouton({ libelle: t('tuto.lancer'), variante: 'principal', id: `aide-lancer-${v.id}`, onClick: () => montrer(v.id) }))));

  const contenu = C.el('div', { class: 'tuto-aide' },
    C.el('h3', { class: 'tuto-sous-titre', text: t('tuto.faq_titre') }), champ, resultats,
    C.el('h3', { class: 'tuto-sous-titre', text: t('tuto.visites') }), C.el('p', { class: 'texte-discret', text: t('tuto.aide_intro') }), liste);
  await C.ouvrirModale({ titre: t('tuto.aide_titre'), contenu, boutons: [{ libelle: t('tuto.fermer'), valeur: null, variante: 'discret', id: 'aide-fermer' }] });
  const v = choix ? visiteParId(choix) : null;
  if (v) await lancerVisite(v, deps);
}

// -----------------------------------------------------------------------------
// Proposition de la visite d'accueil à la 1re connexion (dans le flux : ne couvre aucun bouton)
// -----------------------------------------------------------------------------
export function proposerAccueil(deps, avantNoeud) {
  if (!avantNoeud || !visitesPour(deps.role).some((v) => v.id === 'accueil') || !doitProposerAccueil(deps.stockage, deps.uid)) return false;
  marquerProposee(deps.stockage, deps.uid);
  const retirer = () => bandeau.remove();
  const bandeau = C.el('section', { class: 'carte ton-info tuto-proposition', id: 'tuto-proposition', aria: { label: t('tuto.propose_titre') } },
    C.el('p', { class: 'tuto-proposition-titre', text: t('tuto.propose_titre') }),
    C.el('p', { text: t('tuto.propose_texte') }),
    C.el('div', { class: 'tuto-actions' },
      C.bouton({ libelle: t('tuto.propose_non'), variante: 'discret', id: 'tuto-propose-non', onClick: retirer }),
      C.bouton({ libelle: t('tuto.propose_oui'), variante: 'principal', id: 'tuto-propose-oui', onClick: () => { retirer(); lancerVisite(visiteParId('accueil'), deps); } })));
  avantNoeud.before(bandeau);
  return true;
}
