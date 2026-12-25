// =============================================================================
// src/ui/fete.js — Gamification : « Bravooo <prénom> ! », effet, son, badges.
//
//   feter(ctx, evenement)  → void     évènement de core/fete.noter ; ne lève JAMAIS (un effet raté ne gêne pas le travail).
//   carteBadges(ctx)       → HTMLElement   « Mes badges » (repliée) + bouton son.
//
// Rien ne bloque la saisie : le voile laisse passer les clics, seule la petite carte les reçoit ; elle se ferme seule,
// au bouton « Fermer » ou avec Échap. Mouvement réduit : carte fixe, sans animation. État : localStorage, par compte.
// Les badges gagnés suivent le compte (data/badges.js) : une lecture par jour et par appareil ; hors ligne, rien ne change.
// =============================================================================
import * as C from './composants.js';
import { t, sens } from '../i18n/index.js';
import { noter, prenom, etatDuJour, BADGES } from '../core/fete.js';
import { lancerEffets, DUREES } from './fete-effets.js';
import { preparerSon, jouerSon, couperSons, sonActif, definirSonActif } from './fete-sons.js';
import { dessinerBadge } from './fete-badges.js';

const CLE = 'hichem.fete.';
const RANG = { tache: 1, jour: 2, semaine: 3 };
const CLE_SYNC = 'hichem.fete.sync.';
const memoire = new Map(); // repli quand localStorage est indisponible
let file = Promise.resolve(); // les synchronisations des badges se suivent
let enCours = null;
let attente = null;

// Le navigateur n'autorise le son qu'après un geste : on le prépare au premier toucher / clavier.
if (typeof document !== 'undefined') {
  for (const type of ['pointerdown', 'keydown']) document.addEventListener(type, () => preparerSon(), { once: true, capture: true });
}

function lire(uid) {
  try {
    const brut = globalThis.localStorage.getItem(CLE + uid);
    if (brut) return JSON.parse(brut);
  } catch { /* stockage indisponible ou abîmé */ }
  return memoire.get(uid) ?? null;
}

function ecrire(uid, etat) {
  memoire.set(uid, etat);
  try { globalThis.localStorage.setItem(CLE + uid, JSON.stringify(etat)); } catch { /* plein ou interdit : la mémoire suffit */ }
}

function dejaSynchronise(uid, jour) {
  try { return globalThis.localStorage.getItem(CLE_SYNC + uid) === jour; } catch { return false; }
}

// Arrière-plan, jamais bloquant : au premier accueil du jour, puis à chaque nouveau badge (`force`).
function synchroniser(ctx, { force = false } = {}) {
  const uid = ctx.session.uid;
  file = file.then(async () => {
    const jour = ctx.today();
    if (!force && dejaSynchronise(uid, jour)) return;
    const { synchroniserBadges } = await import('../data/badges.js');
    const distants = await synchroniserBadges(uid, etatDuJour(lire(uid), jour).badges);
    const etat = etatDuJour(lire(uid), jour); // relu : une fête a pu avoir lieu entre-temps
    etat.badges = { ...etat.badges, ...distants };
    ecrire(uid, etat);
    rafraichirCarte(uid, etat);
    try { globalThis.localStorage.setItem(CLE_SYNC + uid, jour); } catch { /* on relira plus tard */ }
  }).catch((e) => console.warn('fete badges', e));
}

export function feter(ctx, evenement) {
  try {
    const uid = ctx.session?.uid;
    if (!uid) return;
    const r = noter(lire(uid), evenement, ctx.today());
    ecrire(uid, r.etat);
    rafraichirCarte(uid, r.etat);
    if (r.badges.length) synchroniser(ctx, { force: true });
    if (r.niveau) montrer({ niveau: r.niveau, badge: r.badges.at(-1) ?? null, objectifs: r.objectifs, prenom: prenom(ctx.session.nom) });
  } catch (e) {
    console.warn('fete', e);
  }
}

function libelleSon() {
  return t(sonActif() ? 'fete.son_couper' : 'fete.son_activer');
}

function boutonSon(id) {
  const b = C.bouton({ libelle: libelleSon(), variante: 'discret', id, onClick: () => {
    definirSonActif(!sonActif());
    preparerSon();
    for (const x of document.querySelectorAll('[data-fete-son]')) x.querySelector('span:last-child').textContent = libelleSon();
  } });
  b.classList.add('fete-son');
  b.dataset.feteSon = '';
  return b;
}

function message(f) {
  if (f.niveau === 'semaine' && f.objectifs.length === 1) return t('fete.message.semaine_type', { objectif: t(`objectifs.type.${f.objectifs[0]}`) });
  return t(`fete.message.${f.niveau}`);
}

function montrer(f) {
  if (enCours && RANG[f.niveau] < RANG[enCours.niveau]) {
    if (!attente || RANG[f.niveau] >= RANG[attente.niveau]) attente = f;
    return;
  }
  fermer({ suite: false });
  const reduit = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const rtl = sens() === 'rtl';
  const effets = C.el('div', { class: 'fete-effets', attrs: { 'aria-hidden': 'true' } });
  const x = C.bouton({ libelle: t('fete.fermer'), variante: 'secondaire', id: 'fete-fermer', onClick: () => fermer() });
  x.classList.add('fete-fermer');
  const carte = C.el('div', { class: 'fete-carte' },
    f.badge ? C.el('div', { class: 'fete-badge' }, dessinerBadge(f.badge, { obtenu: true, taille: f.niveau === 'tache' ? 72 : 120 })) : null,
    C.el('div', { class: 'fete-textes', attrs: { role: 'status' } },
      C.el('p', { class: 'fete-bravo', id: 'fete-bravo', text: f.prenom ? t('fete.bravo', { prenom: C.isoler(f.prenom) }) : t('fete.bravo_sans_nom') }),
      C.el('p', { class: 'fete-message', text: message(f) }),
      f.badge ? C.el('p', { class: 'fete-message fete-badge-nom', id: 'fete-badge-nom', text: t('fete.badge_nouveau', { nom: t(`fete.badge.${f.badge}`) }) }) : null),
    C.el('div', { class: 'fete-actions' }, x, boutonSon('fete-son')));
  const voile = C.el('div', { class: ['fete', `fete-niveau-${f.niveau}`, reduit ? 'fete-reduit' : null], id: 'fete', attrs: { dir: sens() } }, effets, carte);
  document.body.append(voile);

  const surTouche = (ev) => { if (ev.key === 'Escape') fermer(); };
  document.addEventListener('keydown', surTouche);
  let arreter = () => {};
  try { arreter = lancerEffets(effets, { niveau: f.niveau, reduit, rtl }); } catch (e) { console.warn('fete', e); }
  jouerSon(f.niveau);
  if (f.badge) jouerSon('badge', { delai: f.niveau === 'tache' ? 0.45 : 1.6 });

  const courant = { niveau: f.niveau, voile, arreter, surTouche, minuteur: null };
  // Le minuteur s'arrête tant que la carte est survolée ou a le focus : on ne retire pas un bouton sous le doigt.
  const armer = () => { clearTimeout(courant.minuteur); courant.minuteur = setTimeout(() => fermer({ couper: false }), DUREES[f.niveau] + (reduit ? 1000 : 0)); };
  const geler = () => clearTimeout(courant.minuteur);
  carte.addEventListener('pointerenter', geler);
  carte.addEventListener('pointerleave', armer);
  carte.addEventListener('focusin', geler);
  carte.addEventListener('focusout', armer);
  enCours = courant;
  armer();
}

function fermer({ suite = true, couper = true } = {}) {
  if (!enCours) return;
  const c = enCours;
  enCours = null;
  clearTimeout(c.minuteur);
  document.removeEventListener('keydown', c.surTouche);
  try { c.arreter(); } catch { /* déjà arrêté */ }
  if (couper) couperSons();
  c.voile.remove();
  if (suite && attente) {
    const f = attente;
    attente = null;
    montrer(f);
  }
}

// ---------------------------------------------------------------------------
// « Mes badges »
// ---------------------------------------------------------------------------
function grille(etat) {
  return BADGES.map((id) => {
    const gagne = !!etat.badges[id];
    return C.el('li', { class: ['fete-case', gagne ? 'fete-case-gagnee' : null], data: { badge: id, obtenu: String(gagne) } },
      dessinerBadge(id, { obtenu: gagne, taille: 72 }),
      C.el('span', { class: 'fete-case-nom', text: t(`fete.badge.${id}`) }),
      C.el('span', { class: 'fete-case-comment', text: t(`fete.badge.${id}.comment`) }),
      C.el('span', { class: 'fete-case-etat', text: t(gagne ? 'fete.badge_gagne' : 'fete.badge_a_gagner') }));
  });
}

function rafraichirCarte(uid, etat) {
  const ul = document.querySelector(`#fete-grille[data-uid="${CSS.escape(uid)}"]`);
  if (ul) C.vider(ul).append(...grille(etat));
}

export function carteBadges(ctx) {
  try {
    const uid = ctx.session?.uid;
    if (!uid) return null;
    synchroniser(ctx);
    const bloc = C.blocDetails(t('fete.badges_titre'), [
      C.el('p', { class: 'texte-discret', text: t('fete.badges_aide') }),
      C.el('ul', { class: 'fete-grille', id: 'fete-grille', data: { uid } }, ...grille(etatDuJour(lire(uid), ctx.today()))),
      boutonSon('fete-son-badges'),
      C.lienBouton({ libelle: t('fete.sons.titre'), lien: '#/sons', variante: 'discret', id: 'fete-lien-sons' }),
    ]);
    bloc.id = 'fete-badges';
    return bloc;
  } catch (e) {
    console.warn('fete', e);
    return null;
  }
}
