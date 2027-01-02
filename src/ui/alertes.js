// =============================================================================
// src/ui/alertes.js — « Alertes et suivi » (sous-écran d'Aujourd'hui, route #/alertes ; ARCHITECTURE « Alertes et suivi »).
//
// afficher(conteneur, ctx) → () => void
//   - Alertes stockées (notes de l'équipe, alertes de l'assistant) + alertes AUTOMATIQUES calculées à l'ouverture.
//   - Filtres : état (à traiter par défaut), niveau, catégorie, origine, recherche. Compteurs sur l'ensemble filtré.
//   - Liste à pages numérotées (5 sur téléphone, 8 sinon). Bouton « Résoudre » / « Rouvrir » ; détail : tous les états, modifier, supprimer (admin).
//   - « Ajouter une note » (visible par toute l'équipe ; l'admin peut la réserver au responsable).
// Pour l'accueil : boutonAlertes(n), ligneAlertesUrgentes(n). Pour app.js : afficherCompteAssistant(racine, opts).
// =============================================================================
import * as C from './composants.js';
import { t, formatDate } from '../i18n/index.js';
import { listePaginee } from './pagination.js';
import { champClient } from './recherche-client.js';
import { EXECUTANTS } from '../core/constants.js';
import { jourDe } from '../core/dates.js';
import {
  NIVEAUX_ALERTE, CATEGORIES_ALERTE, STATUTS_ALERTE, STATUTS_ACTIFS, TYPES_LIEN_ALERTE, VISIBILITES_ALERTE, LIMITES_ALERTE,
  alertesAutomatiques, trierParUrgence, filtrerAlertes, compterAlertes, statutNormalise, estActive, validerAlerte,
  cleTypeAlerte, groupesATraiter,
} from '../core/alertes.js';

const TON_NIVEAU = { urgent: 'danger', attention: 'alerte', info: 'info' };
// Contrôle interne en cours (un seul à la fois, même si l'écran est rouvert ou actualisé pendant qu'il tourne).
let controleEnVol = null;
const MAX_GROUPES_LOT = 5;   // types montrés dans « Traiter en une fois » (page courte)
const FILTRES_STATUT = ['actives', 'closes', ...STATUTS_ALERTE, 'tous'];

// -----------------------------------------------------------------------------
// Pour l'accueil et la coquille
// -----------------------------------------------------------------------------
export function boutonAlertes(nbUrgentes = 0) {
  return C.lienBouton({ libelle: nbUrgentes > 0 ? t('alertes.bouton_accueil_n', { n: nbUrgentes }) : t('alertes.bouton_accueil'),
    lien: '#/alertes', variante: nbUrgentes > 0 ? 'danger' : 'secondaire', icone: 'alerte', plein: true, id: 'btn-alertes' });
}

/** Une seule ligne « À faire » en tête de liste quand il y a des alertes urgentes. */
export function ligneAlertesUrgentes(nbUrgentes) {
  if (!(nbUrgentes > 0)) return null;
  return C.ligneCliquable({ id: 'afaire-alertes', titre: t('alertes.afaire_urgent', { n: nbUrgentes }),
    detail: t('alertes.afaire_urgent.detail'), ton: 'danger', lien: '#/alertes' });
}

/** Le compte assistant n'ouvre pas le CRM : simple message + déconnexion. */
export function afficherCompteAssistant(racine, { deconnexion }) {
  C.vider(racine).append(C.el('div', { class: 'page-centree', id: 'page-assistant' },
    C.etatVide({ titre: t('alertes.assistant.titre'), texte: t('alertes.assistant.texte'), icone: 'cadenas' }),
    C.bouton({ libelle: t('bouton.deconnexion'), variante: 'secondaire', icone: 'deconnexion', id: 'btn-deconnexion', onClick: deconnexion })));
}

// -----------------------------------------------------------------------------
// Textes d'une alerte
// -----------------------------------------------------------------------------
function varsAuto(a) {
  const v = C.varsLisibles(a.vars ?? {});
  if (a.vars?.vers) v.vers = C.libelleExecutant(a.vars.vers);
  if (a.vars?.probleme) v.probleme = t(`obs.statut.${a.vars.probleme}`);
  if (a.vars?.plateforme) v.plateforme = t(`obs.plateforme.${a.vars.plateforme}`);
  if (a.type === 'verification') v.criteres = String(a.vars?.criteres ?? '').split(',').filter(Boolean).map((k) => t(`ver.critere.${k}`)).join(', ');
  if (a.type === 'site_non_relie' && a.vars?.etat) v.etat = t(`site.etat.${a.vars.etat}`);
  return v;
}
export function titreAlerte(a) {
  return a.source === 'auto' ? t(a.cleTexte, varsAuto(a)) : (a.titre ?? '');
}
function texteAlerte(a) {
  return a.source === 'auto' ? t(`${a.cleTexte}.detail`, varsAuto(a)) : (a.texte ?? '');
}
function lienRoute(a) {
  const l = a.lien;
  if (a.type === 'reclamation') return '#/equipe/reclamations';
  if (typeof a.type === 'string' && a.type.startsWith('site_')) return '#/clients?vue=studio&onglet=rdv';       // §39 : pont du site
  if (a.type === 'verification') return a.sponsorType === 'ouvert' || a.sponsorType === 'sponsorOuvert' ? `#/sponsor-ouvert/${encodeURIComponent(a.id.replace('auto_verification_', ''))}` : (l?.id ? `#/clients/${encodeURIComponent(l.id)}` : null);
  if (a.type === 'observation') return a.sponsorType === 'ouvert' && l?.id ? `#/sponsor-ouvert/${encodeURIComponent(l.id)}` : null;
  if (!l) return null;
  if (l.type === 'client' && l.id) return `#/clients/${encodeURIComponent(l.id)}`;
  if (l.type === 'compte') return '#/pub';
  if (l.type === 'employe') return '#/equipe';
  return null;
}
function nomLien(a) {
  const l = a.lien;
  if (!l) return '';
  if (l.type === 'employe') return l.nom || C.libelleExecutant(l.id);
  return l.nom || '';
}
function resumeLigne(a) {
  const court = (s) => (s.length > 120 ? `${s.slice(0, 117)}…` : s);
  const morceaux = [
    court(texteAlerte(a)),
    [t(`alertes.categorie.${a.categorie}`), t(`alertes.source.${a.source}`), t(`alertes.statut1.${statutNormalise(a.statut)}`),
      a.date ? formatDate(a.date) : ''].filter(Boolean).join(' · '),
  ];
  const nom = nomLien(a);
  if (nom) morceaux.push(t('alertes.lien', { nom }));
  return morceaux.filter(Boolean).join(' — ');
}

// -----------------------------------------------------------------------------
// Écran
// -----------------------------------------------------------------------------
export async function afficher(conteneur, ctx) {
  // Sous-écran « Supervision » (admin, route #/alertes/supervision ; la coquille refuse déjà l'équipe).
  if (ctx.route?.sous === 'supervision') return (await import('./supervision.js')).afficher(conteneur, ctx);
  // Sous-écran « À valider par moi » (admin, lot 24 : saisies de l'assistant en attente de validation).
  if (ctx.route?.sous === 'a-valider') return (await import('./a-valider.js')).afficher(conteneur, ctx);
  let actif = true;
  let api = null;
  let donnees = null;
  let toutes = [];
  const filtres = { statut: 'actives', niveau: 'tous', categorie: 'tous', source: 'tous', q: '', type: 'tous' };
  // Bouton « À valider (N) » (admin) : N = propositions de l'assistant en attente (aggrégat count, sans bloquer l'écran).
  const boutonAValider = ctx.estAdmin ? C.bouton({ libelle: t('avalider.bouton'), variante: 'principal', icone: 'check', id: 'btn-a-valider',
    onClick: () => ctx.aller('#/alertes/a-valider') }) : null;
  if (boutonAValider) {
    import('../data/propositions.js').then((m) => m.compterEnAttente()).then((n) => {
      if (!actif || typeof n !== 'number') return;
      boutonAValider.querySelector('.btn-libelle').textContent = t('avalider.bouton_n', { n });
      // Sur téléphone le libellé est masqué (icône seule) : le nombre reste visible dans une pastille.
      if (n > 0) boutonAValider.append(C.el('span', { class: 'badge ton-alerte', aria: { hidden: 'true' }, text: String(n) }));
    }).catch(() => { /* règles non publiées : bouton sans nombre */ });
  }
  const entete = () => C.titreEcran(t('alertes.titre'), { sousTitre: t('alertes.sous_titre'), retour: '#/aujourdhui',
    actions: [ctx.estAdmin ? boutonAValider : null,
      ctx.estAdmin ? C.bouton({ libelle: t('supervision.bouton'), variante: 'secondaire', icone: 'reglages', id: 'btn-supervision', onClick: () => ctx.aller('#/alertes/supervision') }) : null,
      C.bouton({ libelle: t('bouton.actualiser'), variante: 'discret', icone: 'rafraichir', onClick: () => charger(), id: 'btn-actualiser-alertes' })].filter(Boolean) });

  const resume = C.el('p', { class: 'texte-discret', id: 'alertes-resume', attrs: { role: 'status' }, aria: { live: 'polite' } });
  const liste = listePaginee({ id: 'alertes', etiquette: t('alertes.liste'), rendreLigne: (a) => ligne(a),
    vide: C.etatVide({ titre: t('alertes.vide'), texte: t('alertes.vide_detail'), icone: 'check' }) });

  // `garder` : la liste est rechargée après une action sur une ligne → on reste sur la même page ; sinon (filtre / recherche) page 1.
  const appliquer = ({ garder = false } = {}) => {
    const l = trierParUrgence(filtrerAlertes(toutes, filtres).filter((a) => filtres.type === 'tous' || cleTypeAlerte(a) === filtres.type));
    const n = compterAlertes(l);
    resume.textContent = t('alertes.resume', { ouvertes: n.ouvertes, urgentes: n.urgentes, total: n.total });
    if (garder) liste.majDonnees(l); else liste.definir(l);
    majLot(l);
  };

  // ----- traiter en une fois (admin) : les alertes à traiter regroupées par type, résolues d'un seul geste -----
  const lot = C.el('div', { id: 'alertes-lot' });
  function sectionLot() { return lot; }
  function libelleType(cle, exemple) {
    if (cle.startsWith('controle:')) return cle.slice('controle:'.length) || t('alertes.source.controle');
    return [t(`alertes.source.${exemple.source}`), exemple.categorie ? t(`alertes.categorie.${exemple.categorie}`) : ''].filter(Boolean).join(' · ');
  }
  function majLot(affichees) {
    C.vider(lot);
    if (!ctx.estAdmin) return;
    const groupes = groupesATraiter(affichees);
    const total = groupes.reduce((n, g) => n + g.alertes.length, 0);
    if (total < 2 && filtres.type === 'tous') return;
    const lignes = groupes.slice(0, MAX_GROUPES_LOT).map((g, i) => C.ligneCliquable({
      id: `lot-groupe-${i}`, titre: libelleType(g.cle, g.alertes[0]), detail: t('alertes.lot.nb', { n: g.alertes.length }),
      onClick: filtres.type === g.cle ? undefined : () => { filtres.type = g.cle; appliquer(); },
      action: { libelle: t('alertes.lot.tout_resoudre'), onClick: () => resoudreLot(g.alertes, libelleType(g.cle, g.alertes[0])) } }));
    const reste = groupes.length - MAX_GROUPES_LOT;
    const contenu = [
      C.el('p', { class: 'texte-discret', text: t('alertes.lot.aide', { n: total }) }),
      ...lignes,
      reste > 0 ? C.el('p', { class: 'texte-discret', text: t('alertes.lot.autres', { n: reste }) }) : null,
      filtres.type !== 'tous' ? C.bouton({ libelle: t('alertes.lot.tous_types'), variante: 'discret', id: 'btn-lot-tous-types',
        onClick: () => { filtres.type = 'tous'; appliquer(); } }) : null,
      groupes.length > 1 ? C.bouton({ libelle: t('alertes.lot.resoudre_affichees', { n: total }), variante: 'secondaire', plein: true, id: 'btn-lot-affichees',
        onClick: () => resoudreLot(groupes.flatMap((g) => g.alertes), t('alertes.lot.affichees')) }) : null,
    ].filter(Boolean);
    lot.append(C.blocDetails(t('alertes.lot.titre', { n: total }), contenu, { ouvert: total >= 20 || filtres.type !== 'tous' }));
  }
  async function resoudreLot(alertes, libelle) {
    const n = alertes.length;
    if (!n) return;
    const champ = C.champ({ nom: 'resolution-lot', libelle: t('alertes.regler_note'), type: 'textarea', lignes: 2, longueurMax: LIMITES_ALERTE.resolution });
    const ok = await C.ouvrirModale({ titre: t('alertes.lot.confirmer_titre', { n }),
      contenu: [C.el('p', { class: 'modale-texte', text: t('alertes.lot.confirmer_texte', { n, type: libelle }) }), champ.el],
      boutons: [{ libelle: t('alertes.lot.confirmer_ok', { n }), valeur: true, variante: 'principal' }, { libelle: t('bouton.annuler'), valeur: false, variante: 'discret' }] });
    if (!ok) return;
    try {
      const faites = await api.resoudreParLot(alertes, champ.lire() ?? '');
      ctx.toast(t('alertes.lot.ok', { n: faites }), 'succes');
    } catch (e) {
      ctx.toast(Number.isInteger(e?.faites) && e.faites > 0 ? t('alertes.lot.partiel', { n: e.faites, total: n }) : C.messageErreur(e), 'erreur');
    }
    filtres.type = 'tous';
    await charger();
  }

  // Site de réservation (§39) : alertes calculées à l'ouverture depuis l'état du pont (jamais stockées, clés stables).
  let siteMod = null;
  let desabonnerSite = null;
  async function pontDuSite() {
    const { reglagesSite } = await import('../core/pont-site.js');
    if (!reglagesSite(ctx.reglages).complete) return null;
    const m = await import('../data/site-studio.js');
    await m.configurer(ctx.reglages);
    if (!desabonnerSite) desabonnerSite = m.surChangement(() => { if (actif && donnees) { toutes = [...donnees.stockees, ...calculerAutos(ctx.today())]; appliquer({ garder: true }); } });
    return m;
  }
  function calculerAutos(today) {
    return alertesAutomatiques({ today, now: ctx.now(), clients: donnees.clients, operations: donnees.operations,
      comptesPub: donnees.comptesPub, reclamations: donnees.reclamations, services: donnees.services, reglages: ctx.reglages, observations: donnees.observations,
      sponsorsOuverts: donnees.sponsorsOuverts, verifications: donnees.verifications, moi: { uid: ctx.session?.uid ?? null, estAdmin: !!ctx.estAdmin },
      site: siteMod ? siteMod.alertesDuSite({ now: ctx.now(), today, estAdmin: !!ctx.estAdmin }) : [] });
  }

  // L'écran s'affiche dès que les alertes sont lues. Le contrôle interne (admin) tourne ENSUITE, sans bloquer :
  // avant, l'écran attendait qu'il relise 30 jours et écrive ses alertes une par une (souvent plus de 10 s au téléphone).
  let generation = 0;
  async function charger() {
    if (!actif) return;
    const ma = ++generation;
    C.vider(conteneur).append(entete(), C.chargement());
    try {
      api = await import('../data/alertes.js');
      const today = ctx.today();
      const [lues, site] = await Promise.all([api.chargerAlertes(today), pontDuSite()]);
      if (!actif || ma !== generation) return;
      donnees = lues;
      siteMod = site;
      const autos = calculerAutos(today);
      toutes = [...donnees.stockees, ...autos];
      C.vider(conteneur).append(entete(), resume, sectionAjout(), sectionLot(), sectionFiltres(), C.carte({ id: 'carte-alertes', enfants: [liste.el] }));
      appliquer({ garder: true });
      controlerEnFond(today, ma);
    } catch (e) {
      if (!actif || ma !== generation) return;
      C.vider(conteneur).append(entete(), C.erreurLisible(e, { reessayer: charger }));
    }
  }

  // Contrôle interne (lot 17) : admin seulement, jamais bloquant ; s'il a écrit, la liste se met à jour sur place.
  function controlerEnFond(today, ma) {
    if (!ctx.estAdmin) return;
    controler(today).then((stockees) => {
      if (!stockees || !actif || ma !== generation || !donnees) return;
      donnees.stockees = stockees;
      toutes = [...donnees.stockees, ...calculerAutos(today)];
      appliquer({ garder: true });
    });
  }
  /** → nouvelles alertes stockées si le contrôle a écrit, sinon null. Un seul contrôle à la fois (partagé entre ouvertures). */
  async function controler(today) {
    if (controleEnVol) { await controleEnVol.catch(() => null); return api.listerAlertesStockees().catch(() => null); }
    controleEnVol = (async () => {
      const ctl = await import('../data/controle-interne.js');
      return ctl.executerControle({ today, now: ctx.now(), clients: donnees.clients });
    })();
    try {
      const r = await controleEnVol;
      return r.creations + r.majs > 0 ? await api.listerAlertesStockees() : null;
    } catch {
      // le contrôle ne doit jamais empêcher d'ouvrir les alertes ; l'échec est tracé pour la supervision (1 erreur, constats inconnus)
      try { await (await import('../data/supervision.js')).noterControle({ now: ctx.now(), nbConstats: null, nbErreurs: 1 }); } catch { /* rien */ }
      return null;
    } finally { controleEnVol = null; }
  }

  // ----- filtres -----
  function selectFiltre(nom, libelle, valeurs, prefixe, defaut = 'tous') {
    const c = C.champ({ nom: `filtre-${nom}`, libelle, type: 'select', valeur: defaut === 'tous' ? '' : defaut,
      options: valeurs.filter((v) => v !== 'tous').map((v) => ({ valeur: v, libelle: t(`${prefixe}${v}`) })) });
    c.input.firstElementChild.textContent = t('alertes.tous');
    c.input.id = `filtre-${nom}`;
    c.input.addEventListener('change', () => { filtres[nom] = c.input.value || 'tous'; appliquer(); });
    return c.el;
  }
  function sectionFiltres() {
    const q = C.champ({ nom: 'filtre-q', libelle: t('alertes.recherche'), type: 'search', inputmode: 'search', placeholder: t('alertes.recherche_aide'), autocomplete: 'off', valeur: filtres.q });
    q.input.id = 'filtre-q';
    q.input.addEventListener('input', () => { filtres.q = q.input.value; appliquer(); });
    return C.blocDetails(t('alertes.filtres'), [
      q.el,
      selectFiltre('statut', t('alertes.champ.statut'), FILTRES_STATUT, 'alertes.statut.', filtres.statut),
      selectFiltre('niveau', t('alertes.champ.niveau'), NIVEAUX_ALERTE, 'alertes.niveau.'),
      selectFiltre('categorie', t('alertes.champ.categorie'), CATEGORIES_ALERTE, 'alertes.categorie.'),
      selectFiltre('source', t('alertes.champ.source'), ['equipe', 'assistant', 'auto', ...(ctx.estAdmin ? ['controle'] : [])], 'alertes.source.'),
    ], { ouvert: true });
  }

  // ----- une ligne -----
  function ligne(a) {
    const badge = C.badge(t(`alertes.niveau.${a.niveau}`), TON_NIVEAU[a.niveau] ?? 'neutre');
    const base = { id: `alerte-${a.id}`, titre: titreAlerte(a), detail: resumeLigne(a), ton: estActive(a) ? TON_NIVEAU[a.niveau] : 'neutre', badge };
    if (a.source === 'auto') {
      // §39 : alerte d'argent d'une annulation → « Remboursé » (équipe et admin).
      const orderId = a.type?.startsWith('site_') ? a.id.slice(`auto_${a.type}_`.length) : null;
      const rembourse = orderId && siteMod?.remboursable(a.type, orderId)
        ? { libelle: t('site.rembourse.bouton'), onClick: async () => (await import('./site-rembourse.js')).marquerRembourse(ctx, siteMod, orderId, { apres: charger }) }
        : undefined;
      return C.ligneCliquable({ ...base, lien: lienRoute(a) ?? '#/alertes', action: rembourse });
    }
    const action = estActive(a)
      ? { libelle: t('alertes.action.resolue'), onClick: () => changerEtat(a, 'resolue') }
      : { libelle: t('alertes.action.nouvelle'), onClick: () => changerEtat(a, 'nouvelle') };
    return C.ligneCliquable({ ...base, onClick: () => detail(a), action });
  }

  async function changerEtat(a, vers) {
    let resolution = '';
    if (vers === 'resolue' || vers === 'ignoree') {
      const champ = C.champ({ nom: 'resolution', libelle: t('alertes.regler_note'), type: 'textarea', lignes: 2, longueurMax: LIMITES_ALERTE.resolution });
      const ok = await C.ouvrirModale({ titre: t('alertes.regler_titre'), contenu: [C.el('p', { class: 'modale-texte', text: titreAlerte(a) }), champ.el],
        boutons: [{ libelle: t(`alertes.action.${vers}`), valeur: true, variante: 'principal' }, { libelle: t('bouton.annuler'), valeur: false, variante: 'discret' }] });
      if (!ok) return;
      resolution = champ.lire() ?? '';
    }
    try {
      await api.changerStatutAlerte(a, vers, resolution);
      ctx.toast(t('alertes.etat_ok', { etat: t(`alertes.statut1.${vers}`) }), 'succes');
    } catch (e) { ctx.toast(C.messageErreur(e), 'erreur'); return; }
    await charger();
  }

  async function detail(a) {
    const s = statutNormalise(a.statut);
    const infos = [
      C.el('p', { class: 'modale-texte', text: texteAlerte(a) || '—' }),
      C.el('p', { class: 'texte-discret', text: [t(`alertes.niveau.${a.niveau}`), t(`alertes.categorie.${a.categorie}`),
        t(`alertes.source.${a.source}`), t(`alertes.statut1.${s}`), t(`alertes.visibilite.${a.visibilite ?? 'equipe'}`)].join(' · ') }),
      a.auteurNom ? C.el('p', { class: 'texte-discret', text: t('alertes.par', { nom: a.auteurNom }) }) : null,
      a.date ? C.el('p', { class: 'texte-discret', text: t('alertes.le', { date: formatDate(a.date) }) }) : null,
      nomLien(a) ? C.el('p', { class: 'texte-discret', text: t('alertes.lien', { nom: nomLien(a) }) }) : null,
      Number.isSafeInteger(a.resoluLe) ? C.el('p', { class: 'texte-discret', text: t('alertes.regle_par', { nom: a.resoluParNom || '—', date: formatDate(jourDe(a.resoluLe)) }) }) : null,
      a.resolution ? C.el('p', { class: 'texte-discret', text: t('alertes.resolution', { texte: a.resolution }) }) : null,
    ].filter(Boolean);
    const boutons = STATUTS_ALERTE.filter((x) => x !== s && !(x === 'nouvelle' && STATUTS_ACTIFS.includes(s)))
      .map((x) => ({ libelle: t(`alertes.action.${x}`), valeur: `etat:${x}`, variante: x === 'resolue' ? 'principal' : 'secondaire' }));
    const route = lienRoute(a);
    if (route) boutons.push({ libelle: t('alertes.voir'), valeur: 'voir', variante: 'secondaire' });
    if (a.source === 'equipe' || ctx.estAdmin) boutons.push({ libelle: t('alertes.modifier'), valeur: 'modifier', variante: 'secondaire' });
    if (ctx.estAdmin) boutons.push({ libelle: t('alertes.supprimer'), valeur: 'supprimer', variante: 'danger' });
    boutons.push({ libelle: t('bouton.fermer'), valeur: null, variante: 'discret' });
    const choix = await C.ouvrirModale({ titre: titreAlerte(a), contenu: infos, boutons });
    if (!choix) return;
    if (choix.startsWith('etat:')) return changerEtat(a, choix.slice(5));
    if (choix === 'voir') return ctx.aller(route);
    if (choix === 'modifier') return modifier(a);
    if (choix === 'supprimer') {
      if (!(await ctx.confirmer(t('alertes.supprimer_confirmer'), { ok: t('alertes.supprimer'), danger: true }))) return;
      try { await api.supprimerAlerte(a.id); ctx.toast(t('alertes.supprime_ok'), 'succes'); } catch (e) { ctx.toast(C.messageErreur(e), 'erreur'); return; }
      await charger();
    }
  }

  async function modifier(a) {
    const f = champsNote(a);
    const ok = await C.ouvrirModale({ titre: t('alertes.modifier'), contenu: f.champs.map((c) => c.el),
      boutons: [
        { libelle: t('bouton.enregistrer'), valeur: true, variante: 'principal', avant: async () => {
          const saisie = f.lire();
          const r = validerAlerte(saisie);
          if (!r.ok) { const c = f.champs.find((x) => x.nom === r.erreurs[0].champ) ?? f.champs[0]; c.erreur(t(`erreur.${r.erreurs[0].code}`)); return false; }
          try { await api.modifierNote(a.id, saisie); return true; } catch (e) { ctx.toast(C.messageErreur(e), 'erreur'); return false; }
        } },
        { libelle: t('bouton.annuler'), valeur: false, variante: 'discret' },
      ] });
    if (ok) { ctx.toast(t('alertes.modifie_ok'), 'succes'); await charger(); }
  }

  // ----- ajout / modification d'une note -----
  function champsNote(a = null) {
    const cTitre = C.champ({ nom: 'titre', libelle: t('alertes.champ.titre'), requis: true, longueurMax: LIMITES_ALERTE.titre, valeur: a?.titre ?? '' });
    const cTexte = C.champ({ nom: 'texte', libelle: t('alertes.champ.texte'), type: 'textarea', lignes: 3, longueurMax: LIMITES_ALERTE.texte, valeur: a?.texte ?? '' });
    const cNiveau = C.champ({ nom: 'niveau', libelle: t('alertes.champ.niveau'), type: 'select', requis: true, valeur: a?.niveau ?? 'info',
      options: NIVEAUX_ALERTE.map((v) => ({ valeur: v, libelle: t(`alertes.niveau.${v}`) })) });
    const cCategorie = C.champ({ nom: 'categorie', libelle: t('alertes.champ.categorie'), type: 'select', requis: true, valeur: a?.categorie ?? 'suivi',
      options: CATEGORIES_ALERTE.map((v) => ({ valeur: v, libelle: t(`alertes.categorie.${v}`) })) });
    const cVisibilite = ctx.estAdmin ? C.champ({ nom: 'visibilite', libelle: t('alertes.champ.visibilite'), type: 'select', requis: true,
      valeur: a?.visibilite ?? 'equipe', options: VISIBILITES_ALERTE.map((v) => ({ valeur: v, libelle: t(`alertes.visibilite.${v}`) })) }) : null;
    const cType = C.champ({ nom: 'lienType', libelle: t('alertes.champ.lien'), aide: t('alertes.champ.lien_aide'), type: 'select',
      valeur: a?.lien?.type ?? '', options: TYPES_LIEN_ALERTE.map((v) => ({ valeur: v, libelle: t(`alertes.lien.${v}`) })) });
    cType.input.firstElementChild.textContent = t('alertes.lien.aucun');
    const cClient = champClient({ nom: 'lienClient', libelle: t('alertes.champ.client'), clients: donnees?.clients ?? [], requis: false,
      valeur: a?.lien?.type === 'client' ? (a.lien.id ?? '') : '' });
    const cCompte = C.champ({ nom: 'lienCompte', libelle: t('alertes.champ.compte'), type: 'select',
      valeur: a?.lien?.type === 'compte' ? (a.lien.id ?? '') : '',
      options: (donnees?.comptesPub ?? []).map((c) => ({ valeur: c.id, libelle: c.nom ?? c.id })) });
    const cEmploye = C.champ({ nom: 'lienEmploye', libelle: t('alertes.champ.employe'), type: 'select',
      valeur: a?.lien?.type === 'employe' ? (a.lien.id ?? '') : '', options: EXECUTANTS.map((m) => ({ valeur: m, libelle: C.libelleExecutant(m) })) });
    const cAutre = C.champ({ nom: 'lienAutre', libelle: t('alertes.champ.autre'), longueurMax: LIMITES_ALERTE.lienNom,
      valeur: a?.lien?.type === 'autre' ? (a.lien.nom ?? '') : '' });
    const parType = { client: cClient, compte: cCompte, employe: cEmploye, autre: cAutre };
    const majType = () => { for (const [k, c] of Object.entries(parType)) c.el.hidden = cType.lire() !== k; };
    cType.input.addEventListener('change', majType);
    majType();
    const lire = () => {
      const type = cType.lire();
      let lien = null;
      if (type === 'client' && cClient.lire()) {
        const id = cClient.lire();
        lien = { type, id, nom: (donnees?.clients ?? []).find((c) => c.id === id)?.nom ?? '' };
      } else if (type === 'compte' && cCompte.lire()) {
        const id = cCompte.lire();
        lien = { type, id, nom: (donnees?.comptesPub ?? []).find((c) => c.id === id)?.nom ?? '' };
      } else if (type === 'employe' && cEmploye.lire()) {
        lien = { type, id: cEmploye.lire(), nom: C.libelleExecutant(cEmploye.lire()) };
      } else if (type === 'autre' && cAutre.lire()) {
        lien = { type, id: null, nom: cAutre.lire() };
      }
      return { titre: cTitre.lire() ?? '', texte: cTexte.lire() ?? '', niveau: cNiveau.lire(), categorie: cCategorie.lire(),
        visibilite: cVisibilite ? cVisibilite.lire() : 'equipe', lien };
    };
    return { champs: [cTitre, cTexte, cNiveau, cCategorie, cVisibilite, cType, cClient, cCompte, cEmploye, cAutre].filter(Boolean), lire };
  }

  function sectionAjout() {
    const f = champsNote();
    const form = C.formulaire({
      id: 'form-alerte', champs: f.champs, libelleEnvoyer: t('alertes.ajouter'),
      valider: () => validerAlerte(f.lire()).erreurs,
      onEnvoyer: async () => {
        await api.creerNote(f.lire());
        ctx.toast(t('alertes.cree_ok'), 'succes');
        await charger();
      },
    });
    return C.blocDetails(t('alertes.ajouter'), [C.el('p', { class: 'texte-discret', text: t('alertes.ajouter_aide') }), form.el]);
  }

  await charger();
  return () => { actif = false; if (typeof desabonnerSite === 'function') desabonnerSite(); };
}

export const rendre = afficher;
