// =============================================================================
// src/ui/tracking-public.js — Page publique tracking.html (lot 19, portail « Tracking client »).
//
// Le client ouvre tracking.html#<code> SANS compte : UN seul get de trackingPublic/{code} (SDK Firestore figé, cache
// mémoire, aucune persistance, aucun Firebase Auth), puis cartes résultat (ui/carte-resultat) cliquables pour le détail,
// bandeau d'alerte de fin, fraîcheur, date et heure de la dernière publication, bouton de langue fr / ar.
// Code invalide, inexistant ou révoqué : MÊME message neutre (aucune information sur la raison).
// Devise : offre standard en DZD ; offre personnalisée en USD, « Afficher en dinar » seulement si un taux est enregistré
// pour cette offre (core/tracking.montantAffiche) — le bouton ne change que l'affichage.
// Le code reste dans le fragment de l'URL : jamais envoyé au serveur web ni dans un Referer (meta referrer no-referrer).
// =============================================================================
import * as C from './composants.js';
import { t, definirLangue, langue, langueMemorisee, formatDate, formatHeure } from '../i18n/index.js';
import { carteResultat, libelleEtat } from './carte-resultat.js';
import { etatFin } from '../core/etat-fin.js';
import { jourDe } from '../core/dates.js';
import { formatMontantDevise } from '../core/observations-pub.js';
import { codeDepuisFragment, montantAffiche, fraicheurPublication, validerProjection, titreSponsor as titreGenerique } from '../core/tracking.js';
import { firebaseConfig } from '../../config/firebase-config.js';

const SDK = 'https://www.gstatic.com/firebasejs/10.14.1/';
const racine = document.getElementById('app');
let db = null;
let F = null;
let donnees = null;              // projection lue (jamais modifiée)
const enDinar = new Set();       // index des sponsors affichés en dinar (affichage seulement)

const emulateur = () => ['localhost', '127.0.0.1'].includes(location.hostname) && /[?&]emu(?:[=&]|$)/.test(location.search);

async function base() {
  if (db) return db;
  const [A, Fs] = await Promise.all([import(`${SDK}firebase-app.js`), import(`${SDK}firebase-firestore.js`)]);
  F = Fs;
  const app = A.initializeApp(globalThis.__HICHEM_CONFIG__ ?? firebaseConfig, 'suivi-client');
  db = F.initializeFirestore(app, {}); // cache mémoire : rien n'est gardé sur le téléphone du client
  if (emulateur()) F.connectFirestoreEmulator(db, '127.0.0.1', 8080);
  return db;
}

/** null = indisponible (code invalide, inexistant, révoqué ou document non conforme : même réponse). */
async function lire(code) {
  if (!code) return null;
  const d = await base();
  try {
    const snap = await F.getDoc(F.doc(d, 'trackingPublic', code));
    const p = snap.exists() ? snap.data() : null;
    // now: null : pas de borne haute sur publieLe (l'horloge du téléphone du client peut être fausse).
    return p && p.actif === true && validerProjection(p, { now: null }).ok ? p : null;
  } catch (e) {
    if (e?.code === 'permission-denied' || e?.code === 'not-found' || e?.code === 'invalid-argument') return null;
    throw e;
  }
}

const dh = (ms) => ({ date: formatDate(jourDe(ms)), heure: formatHeure(ms) });

function etatSponsor(s, today) {
  if (s.statut === 'a_lancer') return { etat: { clef: 'a_lancer', jours: null, urgence: 'info' }, texte: t('track.statut.a_lancer') };
  const e = etatFin(s.debut, s.fin, today, { termine: s.statut === 'termine' });
  // Projection publiée avant la fin : la date passée se lit « Terminé » (jamais « En retard » chez le client).
  if (e.clef === 'retard' || e.clef === 'termine') return { etat: { clef: 'termine', jours: null, urgence: 'neutre' }, texte: t('track.statut.termine') };
  if (s.statut === 'arrete' && e.clef === 'en_cours') return { etat: e, texte: t('track.statut.arrete') };
  return { etat: e, texte: libelleEtat(e) };
}

function bandeauSponsor(s, etat) {
  if (etat.clef === 'aujourdhui') return { texte: t('track.alerte.aujourdhui'), ton: 'alerte' };
  if (etat.clef === 'restants') {
    return { texte: etat.jours === 1 ? t('track.alerte.restants_1') : t('track.alerte.restants', { n: etat.jours }), ton: etat.urgence === 'alerte' ? 'alerte' : 'info' };
  }
  const ton = { a_jour: 'bon', ancien: 'alerte', echec: 'danger' }[s.fraicheur] ?? 'neutre';
  return { texte: t(`track.fraicheur.${s.fraicheur ?? 'aucune'}`), ton };
}

const montant = (s, n, i) => montantAffiche(n, s.devise, { enDinar: enDinar.has(i), tauxDzd: s.tauxDzd });
const depenseTexte = (s, i) => (s.depense === null ? '—' : (s.depenseEstimee ? t('track.estime', { montant: montant(s, s.depense, i) }) : montant(s, s.depense, i)));
const titreSponsor = (s) => titreGenerique(s, t);
/** typeResultat est une clé de liste fermée (validée) : toujours traduite, jamais affichée telle quelle. */
const typeTexte = (s) => (s.typeResultat ? t(`track.type.${s.typeResultat}`) : null);

function chiffres(s, i) {
  const depense = s.depense !== null
    ? { libelle: t('track.depense'), valeur: depenseTexte(s, i) }
    : { libelle: t('track.depense_periode'), valeur: s.depensePlateforme === null ? '—' : formatMontantDevise(s.depensePlateforme, s.devisePlateforme) };
  return [
    { libelle: s.budgetType === 'quotidien' ? t('track.budget_jour') : t('track.budget'), valeur: montant(s, s.budget, i) },
    depense,
    { libelle: s.typeResultat ? t('track.resultats_type', { type: typeTexte(s) }) : t('track.resultats'), valeur: s.resultats === null ? '—' : String(s.resultats) },
  ];
}

async function detail(s, i, texteEtat) {
  const kv = (cle, valeur) => C.el('div', { class: 'kv' }, C.el('dt', { text: t(`track.d.${cle}`) }), C.el('dd', { text: valeur }));
  const lignes = [
    kv('offre', titreSponsor(s)),
    kv('plateforme', t(`track.plateforme.${s.plateforme}`)),
    kv('statut', texteEtat),
    s.debut ? kv('debut', formatDate(s.debut)) : null,
    s.fin ? kv('fin', formatDate(s.fin)) : null,
    s.dureeJours ? kv('duree', t('track.d.duree_val', { n: s.dureeJours })) : null,
    kv('budget', montant(s, s.budget, i)),
    kv('depense', depenseTexte(s, i)),
    s.restant !== null ? kv('restant', montant(s, s.restant, i)) : null,
    kv('resultats', s.resultats === null ? '—' : [String(s.resultats), typeTexte(s)].filter(Boolean).join(' ')),
    s.depensePlateforme !== null ? kv('depense_plateforme', formatMontantDevise(s.depensePlateforme, s.devisePlateforme)) : null,
    s.budgetPlateforme !== null ? kv('budget_plateforme', formatMontantDevise(s.budgetPlateforme, s.devisePlateforme)) : null,
    s.periodeDu && s.periodeAu ? kv('periode', t('track.d.periode_val', { du: formatDate(s.periodeDu), au: formatDate(s.periodeAu) })) : null,
    s.observeLe ? kv('observe', t('track.d.date_heure', dh(s.observeLe))) : null,
    kv('fraicheur', t(`track.fraicheur.${s.fraicheur ?? 'aucune'}`)),
  ];
  await C.ouvrirModale({ titre: t('track.detail'), contenu: C.el('dl', { class: 'kv-liste', id: 'track-detail' }, lignes), boutons: [{ libelle: t('track.fermer'), valeur: null }] });
}

function carteSponsor(s, i, today) {
  const { etat, texte } = etatSponsor(s, today);
  const sous = [t(`track.plateforme.${s.plateforme}`)];
  const carte = carteResultat({
    id: `track-s${i}`, etat, texteEtat: texte, titre: titreSponsor(s), statut: texte === t(`track.statut.${s.statut}`) ? null : t(`track.statut.${s.statut}`),
    sousTitre: sous.join(' · '), chiffres: chiffres(s, i), bandeau: bandeauSponsor(s, etat), onClick: () => detail(s, i, texte),
  });
  if (s.devise !== 'USD' || !s.tauxDzd) return carte;
  const bascule = C.bouton({
    libelle: enDinar.has(i) ? t('track.afficher_usd') : t('track.afficher_dzd'), variante: 'discret', plein: true, id: `track-devise-${i}`,
    onClick: () => { if (enDinar.has(i)) enDinar.delete(i); else enDinar.add(i); dessiner(); document.getElementById(`track-devise-${i}`)?.focus(); },
  });
  bascule.setAttribute('aria-pressed', String(enDinar.has(i)));
  return C.el('div', { class: 'pile' }, carte, bascule);
}

function boutonLangue() {
  return C.bouton({
    libelle: t('track.langue'), variante: 'secondaire', id: 'track-langue',
    onClick: () => { definirLangue(langue() === 'ar' ? 'fr' : 'ar'); document.title = t('track.titre_page'); dessiner(); document.getElementById('track-langue')?.focus(); },
  });
}

function page(...enfants) {
  return C.el('main', { class: 'contenu tracking', id: 'track' },
    C.el('header', { class: 'ecran-entete tracking-entete' },
      C.el('div', { class: 'ecran-entete-textes' }, C.el('h1', { class: 'ecran-titre', text: t('track.titre_page'), tabIndex: -1 }),
        donnees?.client ? C.el('p', { class: 'ecran-sous-titre', id: 'track-client', text: donnees.client }) : null),
      C.el('div', { class: 'ecran-entete-actions' }, boutonLangue())),
    ...enfants);
}

let etatPage = 'chargement';
let erreurReseau = null;

function dessiner() {
  document.title = t('track.titre_page');
  if (etatPage === 'chargement') { C.vider(racine).append(page(C.chargement(t('track.chargement')))); return; }
  if (etatPage === 'indisponible') {
    C.vider(racine).append(page(C.el('div', { id: 'track-erreur' }, C.etatVide({ titre: t('track.indispo_titre'), texte: t('track.indispo_texte'), icone: 'info' }))));
    return;
  }
  if (etatPage === 'reseau') {
    C.vider(racine).append(page(C.el('div', { id: 'track-reseau' },
      C.etatVide({ titre: t('track.reseau_titre'), texte: t('track.reseau_texte'), icone: 'info', action: { libelle: t('track.reessayer'), onClick: demarrer } }))));
    void erreurReseau;
    return;
  }
  const now = Date.now();
  const today = jourDe(now);
  const ancienne = fraicheurPublication(donnees.publieLe, now) === 'ancien';
  C.vider(racine).append(page(
    C.el('p', { class: 'texte-discret', id: 'track-maj' }, t('track.maj', dh(donnees.publieLe)), ancienne ? ' ' : null, ancienne ? C.badge(t('track.maj_ancienne'), 'alerte') : null),
    C.liste(donnees.sponsors.map((s, i) => carteSponsor(s, i, today)), { etiquette: t('track.titre_page'), vide: C.etatVide({ titre: t('track.vide'), icone: 'vide' }) }),
    donnees.autres > 0 ? C.el('p', { class: 'texte-discret', id: 'track-autres', text: t('track.autres', { n: donnees.autres }) }) : null,
    C.el('p', { class: 'texte-discret', text: t('track.lecture_seule') })));
}

async function demarrer() {
  etatPage = 'chargement';
  donnees = null;
  enDinar.clear();
  dessiner();
  try {
    donnees = await lire(codeDepuisFragment(location.hash));
    etatPage = donnees ? 'ok' : 'indisponible';
  } catch (e) {
    erreurReseau = e;
    etatPage = 'reseau';
  }
  dessiner();
}

definirLangue(langueMemorisee() ?? (String(navigator.language ?? '').toLowerCase().startsWith('ar') ? 'ar' : 'fr'));
window.addEventListener('hashchange', demarrer);
demarrer();
