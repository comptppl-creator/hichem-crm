// =============================================================================
// src/ui/app.js — Démarrage, session, routeur par hash, menu des 6 entrées.
//
// ROUTES (ARCHITECTURE §9)
//   #/aujourdhui                    → aujourdhui.js     (accueil, route par défaut)
//   #/clients                       → clients.js
//   #/clients/{id}                  → client-fiche.js   (ctx.route.id = id)
//   #/nouveau-sponsoring?client={id}→ operation-form.js (ctx.route.params.client)
//   #/argent[/{sous}]               → argent.js         (ctx.route.sous = 'recus' | 'depenses' | …)
//   #/pub[/{sous}]                  → pub.js
//   #/equipe[/{sous}]               → equipe.js
//   #/reglages[/{sous}]             → reglages.js
//   #/assistante                    → discussion.js (admin et équipe)
//
// CONTRAT D'UN ÉCRAN : le module exporte
//   async function afficher(conteneur: HTMLElement, ctx: Ctx) → (() => void) | void
// (l'alias `rendre` est aussi accepté). La fonction renvoyée est appelée quand on quitte l'écran
// (désabonnements). Le conteneur est neuf à chaque affichage : s'il est détaché pendant un
// chargement, l'écran peut continuer sans risque (rien ne s'affiche).
//
//   Ctx = { session, reglages, t, aller(route), toast(message, type?), confirmer(message, opts?) → Promise<bool>,
//           now() → Ms, today() → Jour, estAdmin: bool, langue: 'fr'|'ar',
//           route: { chemin, segments, params, id, sous },
//           rafraichirReglages() → Promise<Reglages|null> }
//
// GARDE PAR RÔLE : une entrée `admin: true` dans ROUTES, ou une sous-route listée dans
// SOUS_ROUTES_ADMIN (« equipe/paie »…), affiche « Réservé au responsable » à l'équipe.
// Les autres développeurs AJOUTENT leurs sous-routes admin ici. Le vrai contrôle reste
// firestore.rules : la garde évite seulement d'afficher un écran inutilisable.
//
// Firebase (src/data) est chargé dynamiquement : une panne réseau au démarrage
// donne un écran d'erreur lisible avec « Réessayer », jamais une page blanche.
// =============================================================================
import { t, definirLangue, langue, langueMemorisee, formatDate } from '../i18n/index.js';
import * as C from './composants.js';
import { jourDe } from '../core/dates.js';
import { surveillerNouveauJour } from './nouveau-jour.js';

/** Les 6 entrées du menu, dans l'ordre. Ni plus, ni moins. */
export const MENU = [
  { cle: 'aujourdhui', icone: 'aujourdhui' },
  { cle: 'clients', icone: 'clients' },
  { cle: 'argent', icone: 'argent' },
  { cle: 'pub', icone: 'pub' },
  { cle: 'equipe', icone: 'equipe' },
  { cle: 'reglages', icone: 'reglages' },
];

/** Table des routes : premier segment du hash → module + entrée de menu active. */
export const ROUTES = {
  'aujourdhui': { module: () => import('./aujourdhui.js'), menu: 'aujourdhui', titre: 'menu.aujourdhui' },
  'clients': { module: () => import('./clients.js'), menu: 'clients', titre: 'menu.clients',
    moduleId: () => import('./client-fiche.js'), titreId: 'ecran.fiche_client' },
  'nouveau-sponsoring': { module: () => import('./operation-form.js'), menu: 'aujourdhui', titre: 'ecran.nouveau_sponsoring' },
  // Sponsor ouvert (D20) : #/sponsor-ouvert/{id}, menu actif « Clients » (pas de 7e entrée de menu).
  'sponsor-ouvert': { module: () => import('./sponsor-ouvert.js'), menu: 'clients', titre: 'ecran.sponsor_ouvert',
    moduleId: () => import('./sponsor-ouvert.js'), titreId: 'ecran.sponsor_ouvert' },
  'alertes': { module: () => import('./alertes.js'), menu: 'aujourdhui', titre: 'ecran.alertes', sousRoutes: true },
  // DÉBUT lots 9, 10 et planning
  'journee': { module: () => import('./journee.js'), menu: 'aujourdhui', titre: 'menu.aujourdhui' },
  'problemes': { module: () => import('./problemes.js'), menu: 'aujourdhui', titre: 'menu.aujourdhui' },
  'planning': { module: () => import('./planning.js'), menu: 'equipe', titre: 'menu.equipe' },
  // FIN lots 9, 10 et planning
  'controle': { module: () => import('./controle-sponsors.js'), menu: 'aujourdhui', titre: 'ctl.titre' },
  'argent': { module: () => import('./argent.js'), menu: 'argent', titre: 'menu.argent', sousRoutes: true },
  'pub': { module: () => import('./pub.js'), menu: 'pub', titre: 'menu.pub', sousRoutes: true },
  // Tableau de bord du dirigeant (§52) : #/tableau, admin ; pas de 7e entrée de menu.
  'tableau': { module: () => import('./tableau-dirigeant.js'), menu: 'aujourdhui', titre: 'ecran.tableau', admin: true },
  'equipe': { module: () => import('./equipe.js'), menu: 'equipe', titre: 'menu.equipe', sousRoutes: true },
  'reglages': { module: () => import('./reglages.js'), menu: 'reglages', titre: 'menu.reglages', sousRoutes: true },
  // « Demander à l'assistante » : admin et équipe ; bouton sur l'accueil, pas de 7e entrée de menu.
  'assistante': { module: () => import('./discussion.js'), menu: 'aujourdhui', titre: 'ecran.assistante', roles: ['admin', 'equipe'] },
  // « Tester les sons » : ouvert depuis « Mes badges » ; aucune donnée.
  'sons': { module: () => import('./sons.js'), menu: 'aujourdhui', titre: 'fete.sons.titre' },
  'cloture': { module: () => import('./cloture-mois.js'), menu: 'argent', titre: 'cm.titre', admin: true },   // LOT4
};

/** Sous-routes réservées à l'admin (« entrée/sous »). À compléter par chaque écran. */
export const SOUS_ROUTES_ADMIN = new Set([
  'equipe/paie', 'equipe/primes', 'equipe/evaluation', 'equipe/rh',
  'reglages/taux', 'reglages/entreprise', 'reglages/budgets', 'reglages/passation', 'reglages/caisses', 'reglages/primes', 'reglages/utilisateurs',
  'reglages/legal', 'reglages/paiements', 'reglages/relances', 'reglages/alertes', 'reglages/assistant',
  'reglages/membres', 'reglages/sauvegarde', 'reglages/import', 'reglages/controle', 'reglages/site_studio',
  'alertes/supervision', 'alertes/a-valider',
  'reglages/journal',   // LOT 5
  'argent/dollars', 'argent/caisses', 'argent/resultat', 'argent/dollars-achat', 'argent/ajustement',
]);

export const ROUTE_DEFAUT = 'aujourdhui';

/** Découpe un hash « #/clients/abc?x=1 » → {chemin, segments, params, id, sous}. */
export function lireRoute(hash) {
  const brut = String(hash ?? '').replace(/^#\/?/, '');
  const [chemin, requete = ''] = brut.split('?');
  const segments = chemin.split('/').filter(Boolean).map((s) => { try { return decodeURIComponent(s); } catch { return s; } });
  const params = Object.fromEntries(new URLSearchParams(requete));
  if (segments.length === 0) segments.push(ROUTE_DEFAUT);
  const def = ROUTES[segments[0]];
  return {
    chemin: segments.join('/'),
    segments,
    params,
    id: def?.moduleId ? (segments[1] ?? null) : null,
    sous: def?.sousRoutes ? (segments[1] ?? null) : null,
  };
}

/** L'utilisateur peut-il voir cette route ? */
export function routeAutorisee(route, session) {
  const def = ROUTES[route.segments[0]];
  if (def?.roles && !def.roles.includes(session?.role)) return false;
  if (session?.estAdmin) return true;
  if (def?.admin) return false;
  if (route.segments.length >= 2 && SOUS_ROUTES_ADMIN.has(`${route.segments[0]}/${route.segments[1]}`)) return false;
  return true;
}

// -----------------------------------------------------------------------------
// État de l'application
// -----------------------------------------------------------------------------
const racine = typeof document !== 'undefined' ? document.getElementById('app') : null;
const etat = {
  vue: null,            // 'demarrage' | 'connexion' | 'premier' | 'app' | 'erreur'
  session: null,
  reglages: null,
  data: null,           // { session: module, reglages: module }
  nettoyage: null,      // fonction de nettoyage de l'écran courant
  dejaNavigue: false,
  elMenu: null, elContenu: null, elBarre: null,
};

const now = () => Date.now();
const today = () => jourDe(Date.now());

function aller(route) {
  const r = String(route ?? '');
  const cible = r.startsWith('#') ? r : `#/${r.replace(/^\/+/, '')}`;
  if (location.hash === cible) afficherRoute(); else location.hash = cible;
}

function ctxDeBase() {
  return {
    session: etat.session, t, aller, now, today,
    toast: C.toast, confirmer: C.confirmer,
    estAdmin: !!etat.session?.estAdmin, langue: langue(),
    // Toujours à jour après rafraichirReglages(). Le setter garde compatibles les écrans qui écrivent
    // `ctx.reglages = …` (strict mode : un accesseur sans setter lèverait une erreur).
    get reglages() { return etat.reglages; },
    set reglages(v) { etat.reglages = v; },
    rafraichirReglages: async () => {
      etat.reglages = await etat.data.reglages.lireReglages();
      const marque = document.querySelector('.marque-nom');
      if (marque) marque.textContent = etat.reglages?.nomEntreprise || t('app.nom');
      return etat.reglages;
    },
  };
}

function nettoyer() {
  const n = etat.nettoyage;
  etat.nettoyage = null;
  if (typeof n === 'function') { try { n(); } catch { /* écran fautif ignoré */ } }
}

// -----------------------------------------------------------------------------
// Démarrage
// -----------------------------------------------------------------------------
async function demarrer() {
  definirLangue(langueMemorisee() ?? 'fr');
  etat.vue = 'demarrage';
  C.vider(racine).append(C.el('div', { class: 'page-centree' }, C.chargement(t('app.chargement'))));
  try {
    const [session, reglages] = await Promise.all([import('../data/session.js'), import('../data/reglages.js')]);
    etat.data = { session, reglages };
  } catch (e) {
    afficherErreurDemarrage(e);
    return;
  }
  etat.data.session.surSession((s) => { surChangementSession(s).catch(afficherErreurDemarrage); });
  import('../data/anomalies.js').then((m) => m.demarrerSurveillance({ window })).catch(() => { /* détecteur d'anomalies : jamais bloquant */ });
  window.addEventListener('hashchange', () => { if (etat.vue === 'app') afficherRoute(); });
  window.addEventListener('online', majHorsLigne);
  window.addEventListener('offline', majHorsLigne);
  surveillerNouveauJour({
    jour: today,
    actif: () => etat.vue === 'app',
    rafraichir: () => { lancerSponsorsOuverts(); afficherRoute(); },
    prevenir: (j) => C.toast(t('app.nouveau_jour', { date: formatDate(j) }), 'alerte', { duree: 10000 }),
  });
}

function afficherErreurDemarrage(e) {
  nettoyer();
  etat.vue = 'erreur';
  C.vider(racine).append(C.el('div', { class: 'page-centree' },
    C.erreurLisible(e?.code ? e : { code: 'hors_ligne' }, {
      titre: t('app.demarrage_erreur'),
      reessayer: () => location.reload(),
    }),
    C.el('p', { class: 'etat-texte', text: t('app.demarrage_aide') })));
}

async function surChangementSession(s) {
  if (!s) {
    etat.session = null;
    etat.reglages = null;
    arreterPontSite();
    arreterSuiviActivite?.();
    arreterSuiviActivite = null;
    if (etat.vue === 'connexion') return; // garder le message d'erreur affiché
    await afficherConnexion();
    return;
  }
  const memeCompte = etat.session?.uid === s.uid;
  const ancienne = etat.session;
  etat.session = s;
  if (s.langue && s.langue !== langue()) definirLangue(s.langue);
  // Compte « assistant » (« Alertes et suivi ») : n'ouvre pas le CRM (il n'écrit que des alertes, par l'API).
  if (s.role === 'assistant') {
    nettoyer(); etat.vue = 'assistant';
    (await import('./alertes.js')).afficherCompteAssistant(racine, { deconnexion: () => etat.data.session.deconnexion() });
    return;
  }
  // LOT4 début — le comptable a son écran en lecture seule (ni réglages, ni CRM).
  if (s.role === 'comptable') {
    nettoyer(); etat.vue = 'comptable';
    (await import('./comptable.js')).afficherComptable(racine, { deconnexion: () => etat.data.session.deconnexion() });
    return;
  }
  // LOT4 fin
  if (memeCompte && etat.vue === 'app') {
    if (ancienne.langue !== s.langue || ancienne.role !== s.role || ancienne.nom !== s.nom) monterCoquille();
    return;
  }
  etat.reglages = await etat.data.reglages.lireReglages();
  if (etat.reglages === null) { await afficherPremierDemarrage(); return; }
  monterCoquille();
}

async function afficherConnexion() {
  nettoyer();
  etat.vue = 'connexion';
  const mod = await import('./connexion.js');
  const conteneur = C.el('div', { class: 'page-connexion' });
  C.vider(racine).append(conteneur);
  etat.nettoyage = await mod.afficher(conteneur, {
    t, toast: C.toast, langue: langue(),
    connecter: (email, mdp) => etat.data.session.connexion(email, mdp),
    demanderReinitialisation: async (email) => (await import('../data/mot-de-passe.js')).demander(email),
    changerLangue: (l) => { definirLangue(l); afficherConnexion(); },
  }) ?? null;
}

async function afficherPremierDemarrage() {
  nettoyer();
  etat.vue = 'premier';
  const mod = await import('./connexion.js');
  const conteneur = C.el('div', { class: 'page-connexion' });
  C.vider(racine).append(conteneur);
  await mod.afficherPremierDemarrage(conteneur, {
    t, session: etat.session, toast: C.toast,
    initialiser: async () => {
      await etat.data.reglages.initialiserReglages(today());
      etat.reglages = await etat.data.reglages.lireReglages();
      C.toast(t('premier.cree'), 'succes');
      monterCoquille();
    },
    deconnexion: () => etat.data.session.deconnexion(),
  });
}

// -----------------------------------------------------------------------------
// Coquille : barre du haut, menu, zone de contenu
// -----------------------------------------------------------------------------
function majHorsLigne() {
  const b = document.getElementById('bandeau-hors-ligne');
  if (b) b.hidden = navigator.onLine !== false;
}

async function basculerLangue() {
  const nouvelle = langue() === 'ar' ? 'fr' : 'ar';
  definirLangue(nouvelle);
  if (etat.session) {
    etat.session = { ...etat.session, langue: nouvelle };
    etat.data.session.changerLangue(nouvelle).catch((e) => C.toast(C.messageErreur(e), 'erreur'));
  }
  monterCoquille();
}

async function seDeconnecter() {
  if (!(await C.confirmer(t('app.deconnexion_confirmer'), { titre: t('bouton.deconnexion'), ok: t('bouton.deconnexion') }))) return;
  nettoyer();
  etat.vue = null;
  try { await etat.data.session.deconnexion(); } catch (e) { C.toast(C.messageErreur(e), 'erreur'); }
}

function monterCoquille() {
  nettoyer();
  etat.vue = 'app';
  const s = etat.session;
  const marque = C.el('a', { class: 'marque', href: '#/aujourdhui' },
    C.el('span', { class: 'marque-logo', aria: { hidden: 'true' }, text: 'HS' }),
    C.el('span', { class: 'marque-nom', text: etat.reglages?.nomEntreprise || t('app.nom') }));
  etat.elBarre = C.el('header', { class: 'barre-haut' },
    marque,
    C.el('div', { class: 'barre-outils' },
      C.el('span', { class: 'barre-utilisateur', text: s?.nom || s?.email || '' }),
      C.bouton({ libelle: t('tuto.aide'), variante: 'discret', icone: 'info', onClick: ouvrirAideTuto, id: 'btn-aide', titre: t('tuto.aide_titre') }),
      C.bouton({ libelle: t('bouton.langue_autre'), variante: 'discret', icone: 'langue', onClick: basculerLangue, titre: t('bouton.langue_aide'), id: 'btn-langue' }),
      C.bouton({ libelle: t('bouton.deconnexion'), variante: 'discret', icone: 'deconnexion', onClick: seDeconnecter, id: 'btn-deconnexion' })));
  etat.elMenu = C.el('nav', { class: 'menu', aria: { label: t('menu.titre') } },
    C.el('ul', { class: 'menu-liste' }, MENU.map((m) => C.el('li', {},
      C.el('a', { class: 'menu-lien', href: `#/${m.cle}`, data: { menu: m.cle } },
        C.icone(m.icone, { taille: 26 }),
        C.el('span', { class: 'menu-court', text: t(`menu.court.${m.cle}`) }),
        C.el('span', { class: 'menu-long', text: t(`menu.${m.cle}`) }))))));
  etat.elContenu = C.el('main', { id: 'contenu', class: 'contenu', tabIndex: -1 });
  const bandeau = C.el('div', { id: 'bandeau-hors-ligne', class: 'bandeau-hors-ligne', hidden: true, attrs: { role: 'status' } },
    C.icone('alerte', { taille: 20 }), C.el('span', { text: t('app.hors_ligne') }));
  const notifSite = C.el('section', { id: 'notif-site', class: 'notif-site', hidden: true, attrs: { role: 'status' } });
  C.vider(racine).append(C.el('div', { class: 'coquille' },
    C.el('a', { class: 'lien-evitement', href: '#contenu', text: t('app.aller_contenu'),
      on: { click: (ev) => { ev.preventDefault(); etat.elContenu.focus(); } } }),
    etat.elBarre, etat.elMenu, C.el('div', { class: 'zone' }, bandeau, notifSite, etat.elContenu)));
  majHorsLigne();
  if (!location.hash || location.hash === '#' || location.hash === '#/') history.replaceState(null, '', '#/aujourdhui');
  afficherRoute();
  lancerSponsorsOuverts();
  lancerRappelVendredi(false);
  lancerPontSite();
  lancerSuiviActivite();
  proposerTuto();
}

// -----------------------------------------------------------------------------
// Visites guidées (§43, D50) : bouton « ? Aide » dans l'en-tête (pas de 7e entrée de menu) ; la visite d'accueil est proposée
// une seule fois par utilisateur (mémoire locale par uid, aucune écriture Firestore). Chargé à la demande.
// -----------------------------------------------------------------------------
function depsTuto() {
  let stockage = null;
  try { stockage = window.localStorage; } catch { /* stockage indisponible */ }
  return { aller, uid: etat.session?.uid, role: etat.session?.role === 'admin' ? 'admin' : etat.session?.role, reglages: etat.reglages, stockage };
}
async function ouvrirAideTuto() {
  try { await (await import('./tuto.js')).ouvrirAide(depsTuto()); } catch (e) { console.error(e); }
}
async function proposerTuto() {
  try {
    const d = depsTuto();
    if (d.stockage?.getItem('crm.sansTuto') === '1') return; // test seulement (comme le rappel du vendredi)
    (await import('./tuto.js')).proposerAccueil(d, etat.elContenu);
  } catch (e) { console.error(e); }
}

// -----------------------------------------------------------------------------
// Pont du site de réservation du studio (§39) : démarré en arrière-plan SEULEMENT si Réglages › Site de réservation est complet
// (sinon rien n'est chargé). Lecture seule du site ; jamais bloquant. Arrêté à la déconnexion du CRM.
// -----------------------------------------------------------------------------
let pontSiteCharge = false;
async function lancerPontSite() {
  if (etat.vue !== 'app' || !etat.session) return;
  try {
    const { reglagesSite } = await import('../core/pont-site.js');
    if (!reglagesSite(etat.reglages).complete) { if (pontSiteCharge) (await import('../data/site-studio.js')).configurer(etat.reglages); return; }
    pontSiteCharge = true;
    const site = await import('../data/site-studio.js');
    (await import('./notif-site.js')).demarrer(site);
    await site.configurer(etat.reglages);
  } catch (e) { console.error(e); }
}
async function arreterPontSite() {
  if (!pontSiteCharge) return;
  try { (await import('./notif-site.js')).arreter(); } catch { /* ignoré */ }
  try { await (await import('../data/site-studio.js')).arreter(); } catch { /* ignoré */ }
}

// -----------------------------------------------------------------------------
// Sponsors ouverts (D20) : jours terminés et clôtures dues, en arrière-plan, en silence (jamais d'erreur affichée,
// jamais bloquant). À l'ouverture de session, puis au retour sur l'onglet si la date a changé.
// -----------------------------------------------------------------------------
let jourSponsorsOuverts = null;
function lancerSponsorsOuverts() {
  if (etat.vue !== 'app' || !etat.session) return;
  jourSponsorsOuverts = today();
  import('../data/sponsors-ouverts.js')
    .then((m) => m.executerSponsorsOuverts())
    .catch(() => { /* silencieux : l'écran du sponsor refait le rattrapage à l'ouverture */ });
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && etat.vue === 'app' && jourSponsorsOuverts !== today()) lancerSponsorsOuverts();
  if (document.visibilityState === 'visible') lancerRappelVendredi(true);
});

// -----------------------------------------------------------------------------
// Rappel du vendredi 20h (lot 36, D36) : à l'ouverture de l'app et au retour sur l'onglet. Calcul local sur settings/general
// (déjà lu) ; aucune lecture ajoutée à l'ouverture, une seule relecture de ce document au retour sur l'onglet si le rappel est dû.
// Jamais bloquant en cas de panne : toute erreur est ignorée en silence.
// -----------------------------------------------------------------------------
let rappelOuvert = false;
async function lancerRappelVendredi(relire) {
  if (etat.vue !== 'app' || !etat.session || rappelOuvert) return;
  rappelOuvert = true;
  try {
    const mod = await import('./rappel-vendredi.js');
    let memoire = null;
    try { memoire = window.localStorage; } catch { /* stockage indisponible */ }
    const ctxRappel = () => ({ session: etat.session, reglages: etat.reglages, maintenant: now(), memoire });
    if (!mod.rappelAMontrer(ctxRappel())) return;
    if (relire) { try { etat.reglages = (await etat.data.reglages.lireReglages()) ?? etat.reglages; } catch { /* on garde le cache */ } }
    await mod.afficherRappelVendredi({
      session: etat.session, reglages: etat.reglages, now, memoire,
      ecrire: async (patch) => { await etat.data.reglages.ecrireReglages(patch); etat.reglages = (await etat.data.reglages.lireReglages()) ?? etat.reglages; },
    });
  } catch (e) { console.error(e); } finally { rappelOuvert = false; }
}

// Compteurs d'activité légers (§52) : employés seulement, en arrière-plan, jamais bloquants.
let arreterSuiviActivite = null;
async function lancerSuiviActivite() {
  if (etat.session?.role !== 'equipe' || arreterSuiviActivite) return;
  try { arreterSuiviActivite = (await import('../data/activite.js')).demarrerSuivi({ document }); } catch (e) { console.error(e); }
}

let generation = 0;
async function afficherRoute() {
  if (etat.vue !== 'app' || !etat.elContenu) return;
  const ma = ++generation;
  nettoyer();
  const route = lireRoute(location.hash);
  const def = ROUTES[route.segments[0]];
  // menu actif
  for (const a of etat.elMenu.querySelectorAll('.menu-lien')) {
    if (def && a.dataset.menu === def.menu) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  const conteneur = C.el('div', { class: 'ecran', data: { route: route.segments[0] } });
  C.vider(etat.elContenu).append(conteneur);
  window.scrollTo(0, 0);
  const titre = def ? t(route.id && def.titreId ? def.titreId : def.titre) : t('commun.introuvable_titre');
  document.title = `${titre} · ${t('app.nom')}`;

  if (!def) {
    conteneur.append(C.titreEcran(t('commun.introuvable_titre')),
      C.etatVide({ titre: t('commun.introuvable_texte'), icone: 'info', action: { libelle: t('bouton.accueil'), lien: '#/aujourdhui' } }));
    focaliserTitre(conteneur);
    return;
  }
  if (!routeAutorisee(route, etat.session)) {
    conteneur.append(C.titreEcran(titre),
      C.etatVide({ titre: t('commun.reserve_titre'), texte: t('commun.reserve_texte'), icone: 'cadenas',
        action: { libelle: t('bouton.accueil'), lien: '#/aujourdhui' } }));
    focaliserTitre(conteneur);
    return;
  }
  conteneur.append(C.chargement());
  try {
    const mod = await (route.id && def.moduleId ? def.moduleId() : def.module());
    if (ma !== generation) return;
    C.vider(conteneur);
    const fn = mod.afficher ?? mod.rendre;
    const nettoyage = await fn(conteneur, Object.assign(ctxDeBase(), { route }));
    if (ma !== generation) { if (typeof nettoyage === 'function') nettoyage(); return; }
    etat.nettoyage = nettoyage ?? null;
    focaliserTitre(conteneur);
  } catch (e) {
    if (ma !== generation) return;
    console.error(e);
    C.vider(conteneur).append(C.erreurLisible(navigator.onLine === false ? { code: 'hors_ligne' } : e, { reessayer: () => afficherRoute() }));
  }
}

function focaliserTitre(conteneur) {
  if (!etat.dejaNavigue) { etat.dejaNavigue = true; return; }
  const h = conteneur.querySelector('h1');
  if (h) h.focus({ preventScroll: true });
}

// Démarre seulement dans la page (index.html contient <div id="app">) : importer ce module
// ailleurs (tests) ne lance rien.
if (racine) demarrer();
