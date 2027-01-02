// =============================================================================
// src/ui/aujourdhui.js — Écran 1 « Aujourd'hui » (question : « Qu'est-ce que je fais maintenant ? »).
//
// afficher(conteneur, ctx) → () => void
//   - Gros bouton « Nouveau sponsoring » (→ #/nouveau-sponsoring).
//   - Les chiffres du jour (§6.4) : 4 tuiles pour l'équipe, 5 pour l'admin (« À décider »).
//   - « Mon tableau du jour » (lot 27, ui/mon-tableau.js) : sponsors qui finissent, clients à relancer, liens à confirmer, rappels.
//   - « À décider » (admin) : core/dashboard.casADecider.
//   - « À faire » : core/dashboard.aFaire, chaque ligne porte son action directe
//     (Lancer, Vérifier, Clôturer ici même ; Relancer, Payer, Passation → écran concerné).
//   - « Détails » replié : chiffres secondaires.
// Page courte (demande de Hichem, 31/12/2026 : « pas de page trop longue ») : en haut, toujours visibles, le bouton
// « Nouveau sponsoring », les raccourcis (2 par ligne) et les chiffres compacts ; le reste est rangé dans des onglets
// internes (À faire · Ma journée · Objectifs/Ma prime · Plus) : un seul onglet affiché à la fois, l'onglet choisi est
// gardé pendant la session (même après une action qui recharge l'accueil). Les listes longues sont paginées.
// Données : src/data/chargements.chargerAccueil ; écritures : src/data/metier.changerStatut.
// =============================================================================
import { blocFicheDuJour, liensOrganisation } from './journee.js'; // lots 9, 10
import * as C from './composants.js';
import { t, formatDate, formatHeure } from '../i18n/index.js';
import { formatDzd } from '../core/money.js';
import { chiffresAccueil, casADecider, aFaire } from '../core/dashboard.js';
import { encaissementsDe } from '../core/mon-encaisse.js';
import { comptesEnAlerte } from '../core/ad-accounts.js';
import { lancementParDefaut, lireDateLancement } from '../core/date-lancement.js';
import { boutonAlertes, ligneAlertesUrgentes } from './alertes.js';
import { alertesStudio, tacheStudio } from '../core/studio.js';
import { sectionMonTableau } from './mon-tableau.js';
import { tableauDuJour } from '../core/mon-tableau.js';
import { annoterTableau } from '../core/bilan-jour.js';
import { blocTerminerJournee, carteFinDeJournee } from './bilan-jour.js';
import { preparerObjectifs, sectionObjectifs } from './objectifs-semaine.js';
import { ROLES_DISCUSSION } from '../core/discussion.js';
import { preparerCloture, sectionCloture, carteEcartsCaisse } from './cloture-caisse.js';
import { feter, carteBadges } from './fete.js';
import { carteMaPaie } from './ma-paie.js';
import { listePaginee } from './pagination.js';

const ACTIONS = {
  passation: { libelle: 'bouton.passation', ton: 'alerte' },
  lancer: { libelle: 'bouton.lancer', ton: 'info' },
  verifier: { libelle: 'bouton.verifier', ton: 'info' },
  payer_pub: { libelle: 'bouton.payer', ton: 'danger' },
  relancer: { libelle: 'bouton.relancer', ton: 'alerte' },
  fin_campagne: { libelle: 'bouton.voir', ton: 'neutre' },
  cloturer: { libelle: 'bouton.cloturer', ton: 'neutre' },
  renouveler: { libelle: 'bouton.voir', ton: 'info' },
  confirmer_ouverts: { libelle: 'bouton.voir', ton: 'info' },
  studio: { libelle: 'bouton.voir', ton: 'alerte' },
};
/** Tâches récapitulatives (une ligne) → un filtre de Clients. */
const LIENS_TACHES = {
  renouveler: '#/clients?filtre=renouveler',
  confirmer_ouverts: '#/clients?filtre=ouverts&vue=confirmer',
};

export async function afficher(conteneur, ctx) {
  let actif = true;
  let metier = null;
  const memoiresTableau = {}; // pages de « Mon tableau du jour », gardées quand l’accueil se recharge après une action
  const memoiresListes = { afaire: {}, decider: {} }; // pages de « À faire » et « À décider », gardées de même
  const charger = async () => {
    if (!actif) return;
    C.vider(conteneur).append(entete(ctx, charger), boutonNouveau(), C.chargement());
    try {
      const [{ chargerAccueil }, m] = await Promise.all([import('../data/chargements.js'), import('../data/metier.js')]);
      metier = m;
      const today = ctx.today();
      const now = ctx.now();
      // Studio : une seule ligne « À faire » de plus ; une panne de lecture ne bloque pas l'accueil.
      const studio = import('../data/studio.js').then((M) => M.chargerAlertesStudio(today)).catch(() => null);
      // Vitesse (02/01/2027) : toutes les lectures « jamais bloquantes » partent EN MÊME TEMPS que chargerAccueil,
      // au lieu d'attendre l'une après l'autre. Mêmes lectures, mêmes replis qu'avant.
      // Lot 27 : rappels actifs (lecture bornée) ; la même lecture sert au nombre d'alertes urgentes.
      const alertesLues = import('../data/alertes.js').then((M) => ({ M, ...M.lireAlertesUrgentes({ today, now }) }));
      alertesLues.catch(() => {});
      const rappels = alertesLues.then((x) => x.rappels).catch(() => []);
      // D43 : relances tracées des 22 derniers jours (employé : les siennes ; admin : toutes), jamais bloquant.
      const relancesLues = import('../data/relances.js').then((M) => M.chargerRelancesRecentes({ uid: ctx.session?.uid ?? null, estAdmin: !!ctx.estAdmin, today })).catch(() => []);
      const bilansLus = ctx.estAdmin ? Promise.resolve({ hier: null, aujourdhui: null })
        : import('../data/bilans-jour.js').then((M) => M.lireBilansProches(ctx.session?.uid ?? null, today)).catch(() => ({ hier: null, aujourdhui: null }));
      const objectifsLus = relancesLues.then((relances) => preparerObjectifs(ctx, { today, relances }));
      const clotureLue = preparerCloture(ctx, { today, now });
      const d = await chargerAccueil(today, ctx.session.membre ?? null);
      const alertes = await studio;
      if (!actif) return;
      const aDecider = ctx.estAdmin
        ? casADecider({ today, operations: d.operations, clients: d.clients, reclamations: d.reclamations, services: d.services, reglages: ctx.reglages,
          sponsorsOuverts: d.sponsorsOuverts ?? [] })
        : [];
      // Équipe (D21) : la tuile « Reçu » ne compte que l'argent encaissé par ce compte, jamais celui de la société.
      const encChiffres = ctx.estAdmin ? d.encaissements : encaissementsDe(d.encaissements, ctx.session?.uid ?? null);
      const chiffres = chiffresAccueil({ today, encaissements: encChiffres, clients: d.clients, operations: d.operations,
        comptesPub: d.comptesPub, reglages: ctx.reglages, aDecider });
      const tableau = tableauDuJour({ today, membre: ctx.session.membre ?? null, uid: ctx.session?.uid ?? null, estAdmin: !!ctx.estAdmin,
        operations: d.operations, clients: d.clients, alertes: await rappels, reglages: ctx.reglages, relances: await relancesLues, now });
      // Fin de journée (D41) : 2 lectures d'un document chacune (hier, aujourd'hui) pour l'employé seulement ; jamais bloquant.
      const bilans = await bilansLus;
      const tableauJour = annoterTableau(tableau, bilans);
      // D54 : objectifs de la semaine (lecture bornée, calcul à l'ouverture, jamais bloquant : null en cas de panne).
      const objectifs = await objectifsLus;
      // D55 : clôture de caisse (2 lectures d'un document ; admin : + écarts des 7 derniers jours), jamais bloquant.
      const cloture = await clotureLue;
      const nbUrgentes = await alertesLues
        .then((x) => x.M.nbAlertesUrgentes({ today, now, d, reglages: ctx.reglages, lues: x.lectures }))
        .catch(async () => (await import('../data/alertes.js')).nbAlertesUrgentes({ today, now, d, reglages: ctx.reglages }));
      if (!actif) return;
      const taches = aFaire({ now, today, membre: ctx.session.membre ?? null, operations: d.operations, clients: d.clients,
        comptesPub: d.comptesPub, servicesDuJour: d.servicesDuJour, reglages: ctx.reglages,
        sponsorsOuverts: d.sponsorsOuverts ?? [], lignesSo: d.lignesSo ?? [] });
      const ligneStudio = alertes ? tacheStudio(alertesStudio({ today, ...alertes })) : null;
      if (ligneStudio) taches.push(ligneStudio);
      // (Node.append écrirait « null » : on filtre les sections absentes.)
      const panneaux = {
        afaire: [
          ctx.estAdmin && aDecider.length ? sectionDecider(aDecider, d, { ctx, recharger: charger, memoire: memoiresListes.decider }) : null,
          sectionAFaire(ctx, taches, d, () => metier, charger, ligneAlertesUrgentes(nbUrgentes), memoiresListes.afaire)],
        journee: [
          sectionCloture(ctx, cloture, { recharger: charger }),
          sectionMonTableau(ctx, tableauJour, { metier: () => metier, recharger: charger, memoires: memoiresTableau,
            bilan: ctx.estAdmin ? null : blocTerminerJournee(ctx, tableauJour, { aujourdhui: bilans.aujourdhui, today, recharger: charger }) }),
          // DÉBUT lots 9, 10 : fiche du jour (à côté de « Terminer ma journée »).
          ctx.estAdmin ? null : blocFicheDuJour(ctx),
          // FIN lots 9, 10
          ctx.estAdmin ? carteFinDeJournee(ctx) : null,
          carteEcartsCaisse(ctx, cloture)],
        objectifs: [
          sectionObjectifs(ctx, objectifs, { recharger: charger }),
          carteMaPaie(ctx),
          carteBadges(ctx)],
        plus: [
          liensOrganisation({ admin: ctx.estAdmin }),
          sectionDetails(ctx, chiffres, d, now)],
      };
      const compteurs = { afaire: taches.length + aDecider.length, journee: tableauJour.total ?? 0 };
      const onglets = ongletsAccueil(ctx, panneaux, compteurs);
      C.vider(conteneur).append(...[
        entete(ctx, charger),
        boutonNouveau(),
        raccourcis(ctx, nbUrgentes),
        sectionChiffres(ctx, chiffres, onglets.montrer),
        onglets.barre,
        ...onglets.panneaux,
      ].filter(Boolean));
      // Gamification : journée bouclée (tableau vidé) et objectifs de la semaine, à partir de ce qui est DÉJÀ lu.
      feter(ctx, { type: 'tableau', total: tableauJour.total });
      const lignesObj = (ctx.estAdmin ? objectifs?.lignesGlobal : objectifs?.lignes) ?? [];
      if (objectifs) feter(ctx, { type: 'objectifs', semaine: objectifs.semaine.id, atteints: lignesObj.filter((l) => l.atteint).map((l) => l.type) });
    } catch (e) {
      if (!actif) return;
      C.vider(conteneur).append(entete(ctx, charger), boutonNouveau(), C.erreurLisible(e, { reessayer: charger }));
    }
  };
  await charger();
  return () => { actif = false; };
}

/** Lignes par page dans « À faire » et « À décider » (assez pour l'essentiel, sans allonger la page). */
const TAILLE_LISTE = 6;
const ORDRE_ONGLETS = ['afaire', 'journee', 'objectifs', 'plus'];
const CLE_ONGLET = 'hs.accueil.onglet';
let ongletMemo = null; // onglet choisi, gardé pendant la session (navigation et rechargements de l'accueil)

function lireOnglet() {
  if (ongletMemo) return ongletMemo;
  try { return globalThis.sessionStorage?.getItem(CLE_ONGLET) || null; } catch { return null; }
}
function noterOnglet(k) {
  ongletMemo = k;
  try { globalThis.sessionStorage?.setItem(CLE_ONGLET, k); } catch { /* stockage indisponible : mémoire seule */ }
}

/**
 * Onglets internes de l'accueil. `panneaux` : { cle: [Node|null…] } ; un onglet sans contenu n'est pas affiché.
 * → { barre, panneaux: [section…], montrer(cle, idCible?) }. Tous les panneaux sont construits (les identifiants
 * restent dans la page pour la visite guidée), un seul est visible.
 */
function ongletsAccueil(ctx, contenus, compteurs = {}) {
  const ordre = ORDRE_ONGLETS.filter((k) => (contenus[k] ?? []).some(Boolean));
  if (ordre.length === 0) return { barre: null, panneaux: [], montrer: () => {} };
  const boutons = {};
  const sections = {};
  const libelle = (k) => t(k === 'objectifs' && !ctx.estAdmin && ctx.session?.membre ? 'accueil.onglet.prime' : `accueil.onglet.${k}`);
  const montrer = (k, idCible = null) => {
    if (!sections[k]) k = ordre[0];
    noterOnglet(k);
    for (const cle of ordre) {
      const oui = cle === k;
      const b = boutons[cle];
      b.className = b.className.replace(/btn-(principal|secondaire)/, oui ? 'btn-principal' : 'btn-secondaire');
      b.setAttribute('aria-selected', String(oui));
      b.tabIndex = oui ? 0 : -1;
      sections[cle].hidden = !oui;
    }
    sections[k].dispatchEvent(new CustomEvent('onglet-visible', { bubbles: true }));
    if (idCible) document.getElementById(idCible)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const barre = C.el('div', { class: 'accueil-onglets', id: 'accueil-onglets', attrs: { role: 'tablist', 'aria-label': t('accueil.onglets') } },
    ordre.map((k) => {
      const b = C.bouton({ libelle: libelle(k), variante: 'secondaire', id: `accueil-onglet-${k}`, onClick: () => montrer(k) });
      // Compteur en pastille dans le coin (il ne prend pas de place dans le libellé)
      const n = compteurs[k];
      if (Number.isFinite(n) && n > 0) {
        b.append(C.el('span', { class: 'accueil-onglet-nb', id: `accueil-onglet-${k}-nb`, text: n > 99 ? '99+' : String(n) }));
        b.setAttribute('aria-label', `${libelle(k)} (${n})`);
      }
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-controls', `accueil-panneau-${k}`);
      b.addEventListener('keydown', (ev) => {
        const pas = { ArrowRight: 1, ArrowLeft: -1 }[ev.key];
        if (!pas) return;
        const sensRtl = document.documentElement.dir === 'rtl' ? -1 : 1;
        const suivant = ordre[(ordre.indexOf(k) + pas * sensRtl + ordre.length) % ordre.length];
        montrer(suivant); boutons[suivant].focus(); ev.preventDefault();
      });
      boutons[k] = b;
      return b;
    }));
  for (const k of ordre) {
    sections[k] = C.el('section', { class: 'accueil-panneau pile', id: `accueil-panneau-${k}`,
      data: { ongletPanneau: k, ongletBouton: `accueil-onglet-${k}` },
      attrs: { role: 'tabpanel', 'aria-labelledby': `accueil-onglet-${k}` } }, ...contenus[k].filter(Boolean));
  }
  montrer(ordre.includes(lireOnglet()) ? lireOnglet() : ordre[0]);
  return { barre, panneaux: ordre.map((k) => sections[k]), montrer };
}

/** Raccourcis de l'accueil : 2 par ligne sur téléphone (au lieu d'un bouton pleine largeur chacun). */
function raccourcis(ctx, nbUrgentes) {
  const liens = [
    boutonAlertes(nbUrgentes),
    ROLES_DISCUSSION.includes(ctx.session?.role)
      ? C.lienBouton({ libelle: t('discu.bouton'), lien: '#/assistante', variante: 'secondaire', plein: true, id: 'btn-assistante' }) : null,
    ctx.estAdmin ? C.lienBouton({ libelle: t('dirigeant.bouton'), lien: '#/tableau', variante: 'secondaire', plein: true, id: 'btn-tableau' }) : null,
    C.lienBouton({ libelle: t('ctl.bouton'), lien: '#/controle', variante: 'secondaire', plein: true, id: 'btn-controle' }),
  ].filter(Boolean);
  return C.el('div', { class: 'accueil-raccourcis' }, liens);
}

function entete(ctx, recharger) {
  const nom = ctx.session?.nom ? t('commun.bonjour', { nom: ctx.session.nom }) : '';
  const date = formatDate(ctx.today());
  return C.titreEcran(t('accueil.titre'), {
    sousTitre: [nom, date].filter(Boolean).join(' · '),
    actions: [C.bouton({ libelle: t('bouton.actualiser'), variante: 'discret', icone: 'rafraichir', onClick: recharger, id: 'btn-actualiser' })],
  });
}

function boutonNouveau() {
  return C.lienBouton({ libelle: t('bouton.nouveau_sponsoring'), lien: '#/nouveau-sponsoring', taille: 'geant', icone: 'plus', plein: true, id: 'btn-nouveau-sponsoring' });
}

function sectionChiffres(ctx, ch, montrer = () => {}) {
  const tuiles = [
    C.grosChiffre({ id: 'chiffre-encaisse', libelle: t(ctx.estAdmin ? 'accueil.encaisse' : 'accueil.mon_encaisse'), valeur: formatDzd(ch.encaisse.jourDzd),
      detail: t('accueil.encaisse_detail', { montant: C.isoler(formatDzd(ch.encaisse.moisDzd)) }), ton: 'bon', lien: '#/argent', large: true }),
    C.grosChiffre({ id: 'chiffre-a-encaisser', libelle: t('accueil.a_encaisser'), valeur: formatDzd(ch.aEncaisser.totalDzd),
      detail: t('accueil.a_encaisser_detail', { n: ch.aEncaisser.nbARelancer }),
      ton: ch.aEncaisser.nbARelancer > 0 ? 'alerte' : 'neutre', lien: '#/clients?filtre=dettes', large: true }),
    C.grosChiffre({ id: 'chiffre-lances', libelle: t('accueil.lances'), valeur: String(ch.sponsoring.lancesAujourdhui),
      detail: t('accueil.lances_detail', { n: ch.sponsoring.enAttente }), ton: ch.sponsoring.enAttente > 0 ? 'info' : 'neutre',
      onClick: () => montrer('afaire', 'a-faire') }),
    C.grosChiffre({ id: 'chiffre-pub', libelle: t('accueil.pub'), valeur: String(ch.pub.nbAlerte),
      detail: t('accueil.pub_detail'), ton: ch.pub.nbAlerte > 0 ? 'danger' : 'neutre', lien: '#/pub' }),
  ];
  if (ctx.estAdmin) {
    tuiles.push(C.grosChiffre({ id: 'chiffre-decider', libelle: t('accueil.decider'), valeur: String(ch.aDecider.nb),
      detail: t('accueil.decider_detail'), ton: ch.aDecider.nb > 0 ? 'danger' : 'neutre',
      onClick: ch.aDecider.nb > 0 ? () => montrer('afaire', 'a-decider') : null }));
  }
  return C.el('section', { class: 'section accueil-chiffres', aria: { label: t('accueil.chiffres') } }, C.grilleChiffres(tuiles));
}

/** Lien vers la fiche client d'une référence {col, id}, si on peut la retrouver. */
function lienFiche(ref, d) {
  if (!ref) return null;
  if (ref.col === 'clients') return `#/clients/${encodeURIComponent(ref.id)}`;
  if (ref.col === 'operations') {
    const op = d.operations.find((o) => o.id === ref.id);
    return op?.clientId ? `#/clients/${encodeURIComponent(op.clientId)}` : null;
  }
  if (ref.col === 'reclamations') {
    const r = d.reclamations.find((x) => x.id === ref.id);
    return r?.clientId ? `#/clients/${encodeURIComponent(r.clientId)}` : null;
  }
  if (ref.col === 'sponsorsOuverts') return `#/sponsor-ouvert/${encodeURIComponent(ref.id)}`;
  if (ref.col === 'comptesPub') return '#/pub';
  if (ref.col === 'services') return '#/equipe';
  return null;
}

function texteDecider(cas) {
  const v = C.varsLisibles(cas.vars);
  const extra = {
    solde: v.soldeDzd, plafond: v.creditMaxDzd, limite: v.limiteDzd, marge: cas.vars.margeParDollar, liquide: v.liquideDzd || '—', baridimob: v.baridimobDzd || '—',
  };
  const vars = { ...v, ...extra };
  let detail = t(`${cas.cle}.detail`, vars);
  if (cas.type === 'operation_probleme' && Number.isFinite(cas.vars.soldeClientDzd) && cas.vars.soldeClientDzd < 0) {
    detail = `${detail} — ${t('decider.operation_probleme.avance')}`;
  }
  return { titre: t(cas.cle, vars), detail };
}

/** D51 : client en avance (solde < 0) d'un cas « opération en problème » — pour « Rendre l'avance » (admin seulement). */
function clientEnAvanceDuCas(c, d) {
  if (c.type !== 'operation_probleme' || !(Number.isFinite(c.vars.soldeClientDzd) && c.vars.soldeClientDzd < 0)) return null;
  const op = (d.operations ?? []).find((o) => o.id === c.ref.id);
  return (d.clients ?? []).find((x) => x.id === op?.clientId) ?? null;
}

function sectionDecider(cas, d, { ctx = null, recharger = null, memoire = null } = {}) {
  return C.carte({
    id: 'a-decider', titre: t('accueil.a_decider_titre'), ton: 'danger',
    enfants: [listePaginee({ id: 'decider', taille: TAILLE_LISTE, memoire, etiquette: t('accueil.a_decider_titre'), items: cas, rendreLigne: (c) => {
      const { titre, detail } = texteDecider(c);
      const client = ctx ? clientEnAvanceDuCas(c, d) : null;   // D61 : l'employé peut rendre l'avance aussi
      return C.ligneCliquable({
        id: `decider-${c.ref.id}`, titre, detail, ton: c.type === 'marge_faible' || c.type === 'ecart_caisse' ? 'alerte' : 'danger', lien: lienFiche(c.ref, d),
        action: client ? { libelle: t('rb.bouton'), onClick: async () => {
          const m = await import('./remboursement.js');
          await m.rendreAvance(ctx, { client, apres: async (message) => { if (message) ctx.toast(message, 'succes'); if (recharger) await recharger(); } });
        } } : undefined,
      });
    } }).el],
  });
}

function texteTache(tache) {
  const v = C.varsLisibles(tache.vars);
  const vars = {
    ...v,
    executant: v.executePar || t('executant.inconnu'),
    attente: Number.isFinite(tache.vars.attenteMin) ? C.dureeLisible(tache.vars.attenteMin) : '—',
    montant: v.soldeDzd || v.soldeDuUsdCents || '',
    date: v.dernierJour || '',
  };
  let cleDetail = `${tache.cle}.detail`;
  if (tache.type === 'relancer' && Number.isFinite(tache.vars.jours) && tache.vars.jours > 0) cleDetail = 'afaire.relancer.detail_jours';
  // D44 : le nom de la campagne (s'il existe) complète la ligne d'un sponsor à lancer / vérifier / clôturer
  const campagne = typeof tache.vars.campagne === 'string' && tache.vars.campagne ? ` · ${t('cnom.carte', { nom: tache.vars.campagne })}` : '';
  return { titre: t(tache.cle, vars), detail: t(cleDetail, vars) + campagne };
}

function sectionAFaire(ctx, taches, d, metier, recharger, enTete = null, memoire = null) {
  const lignes = taches.map((tache) => {
    const { titre, detail } = texteTache(tache);
    const conf = ACTIONS[tache.type] ?? { libelle: 'bouton.voir', ton: 'neutre' };
    // « À renouveler » : une seule ligne récapitulative → le filtre « À renouveler » de Clients
    const lien = tache.type === 'studio'
      ? `#/clients?vue=studio&onglet=${tache.vars.retard + tache.vars.bientot > 0 && tache.vars.aujourdhui + tache.vars.demain + tache.vars.solde === 0 ? 'shooting' : 'rdv'}`
      : (LIENS_TACHES[tache.type] ?? lienFiche(tache.ref, d));
    return C.ligneCliquable({
      titre, detail, ton: conf.ton, lien,
      action: { libelle: t(conf.libelle), variante: tache.type === 'lancer' ? 'principal' : 'secondaire',
        onClick: () => agir(ctx, tache, d, metier(), recharger, lien) },
    });
  });
  if (enTete) lignes.unshift(enTete); // « Alertes urgentes : n » (« Alertes et suivi »), une seule ligne
  return C.carte({
    id: 'a-faire', titre: t('accueil.a_faire_titre'),
    enfants: [listePaginee({ id: 'afaire', taille: TAILLE_LISTE, memoire, items: lignes, rendreLigne: (x) => x,
      etiquette: t('accueil.a_faire_titre'),
      vide: C.etatVide({ titre: t('accueil.a_faire_vide'), texte: t('accueil.a_faire_vide_detail'), icone: 'check' }),
    }).el],
  });
}

async function agir(ctx, tache, d, metier, recharger, lien) {
  const op = tache.ref?.col === 'operations' ? d.operations.find((o) => o.id === tache.ref.id) : null;
  const vars = { client: op?.clientNom ?? tache.vars.client ?? '', libelle: op?.libelle ?? tache.vars.libelle ?? '' };
  try {
    switch (tache.type) {
      case 'lancer': {
        const dateExecution = await choisirDateLancement(ctx, vars);   // « Lancé le » : maintenant par défaut, antidatable
        if (dateExecution === null) return;
        await metier.changerStatut(tache.ref.id, 'lance', { dateExecution });
        ctx.toast(t('accueil.lancer_ok'), 'succes');
        feter(ctx, { type: 'tache', cle: `lancer:${tache.ref.id}`, genre: 'lancer' });
        break;
      }
      case 'verifier': {
        const verifiePar = await choisirVerificateur(ctx, op ?? { executePar: tache.vars.executePar }, vars);
        if (!verifiePar) return;
        await metier.changerStatut(tache.ref.id, 'verifie', { verifiePar });
        ctx.toast(t('accueil.verifier_ok'), 'succes');
        feter(ctx, { type: 'tache', cle: `verifier:${tache.ref.id}`, genre: 'verifier' });
        break;
      }
      case 'cloturer':
        if (!(await ctx.confirmer(t('accueil.cloturer_confirmer', vars), { titre: t('bouton.cloturer'), ok: t('bouton.cloturer') }))) return;
        await metier.changerStatut(tache.ref.id, 'termine', {});
        ctx.toast(t('accueil.cloturer_ok'), 'succes');
        feter(ctx, { type: 'tache', cle: `cloturer:${tache.ref.id}` });
        break;
      case 'passation': ctx.aller('#/equipe/service'); return;
      case 'payer_pub': ctx.aller('#/pub'); return;
      default: if (lien) ctx.aller(lien); return;
    }
  } catch (e) {
    ctx.toast(C.messageErreur(e), 'erreur');
    return;
  }
  await recharger();
}

/**
 * Demande « Lancé le » (jour + heure, Alger), pré-rempli avec maintenant. Toute l'équipe peut antidater, jamais avant le
 * départ des caisses ni dans un mois clôturé, jamais dans le futur (mêmes bornes que metier.changerStatut et les règles).
 * → instant en ms, ou null si annulé.
 */
async function choisirDateLancement(ctx, vars) {
  const now = ctx.now();
  const depuis = ctx.reglages?.caisses?.depuis ?? null;
  const verrou = ctx.reglages?.verrouCompta ?? null;
  const defaut = lancementParDefaut(now);
  const min = [depuis, verrou].filter(Boolean).sort().pop();
  const jour = C.champ({ nom: 'lanceLeJour', libelle: t('accueil.lancer_le'), type: 'date', valeur: defaut.jour, requis: true,
    aide: min ? t('accueil.lancer_le_aide', { depuis: formatDate(min) }) : undefined, min, max: defaut.jour });
  const heure = C.champ({ nom: 'lanceLeHeure', libelle: t('accueil.lancer_heure'), type: 'time', valeur: defaut.heure, requis: true });
  let resultat = null;
  const ok = await C.ouvrirModale({
    titre: t('bouton.lancer'),
    contenu: [C.el('p', { class: 'modale-texte', text: t('accueil.lancer_question', vars) }), jour.el, heure.el],
    boutons: [
      { libelle: t('bouton.lancer'), variante: 'principal', valeur: 'ok',
        avant: async () => {
          const r = lireDateLancement({ jour: jour.lire(), heure: heure.lire() }, { now: ctx.now(), depuis, verrou });
          if (r.erreur) {
            const v = { depuis: r.vars.depuis ? formatDate(r.vars.depuis) : '', verrou: r.vars.verrou ? formatDate(r.vars.verrou) : '' };
            const cible = r.champ === 'heure' ? heure : jour;
            cible.erreur(t(`erreur.${r.erreur}`, v));
            cible.focus();
            return false;
          }
          resultat = r.ms;
          return true;
        } },
      { libelle: t('bouton.annuler'), valeur: null, variante: 'discret' },
    ],
  });
  return ok === 'ok' ? resultat : null;
}

/**
 * Demande « Vérifié par ». Un compte rattaché à un membre vérifie en son propre nom (règle Firestore) :
 * on confirme simplement. Un compte partagé choisit dans la liste, sans valeur présélectionnée,
 * en excluant l'exécutant.
 */
async function choisirVerificateur(ctx, op, vars) {
  const texte = C.el('p', { class: 'modale-texte', text: t('accueil.verifier_texte', { ...vars, executant: C.libelleExecutant(op.executePar) || t('executant.inconnu') }) });
  const membre = ctx.session?.membre ?? null;
  if (membre) {
    const ok = await C.ouvrirModale({
      titre: t('accueil.verifier_titre'),
      contenu: [texte, C.el('p', { class: 'modale-texte', text: t('accueil.verifier_soi', { membre: C.libelleExecutant(membre) }) })],
      boutons: [{ libelle: t('bouton.verifier'), valeur: true, variante: 'principal' }, { libelle: t('bouton.annuler'), valeur: false, variante: 'discret' }],
    });
    return ok ? membre : null;
  }
  const choix = C.selecteurExecutant({ nom: 'verifiePar', libelle: t('champ.verifie_par'), aide: t('champ.verifie_par_aide'),
    exclure: op.executePar ? [op.executePar] : [] });
  return C.ouvrirModale({
    titre: t('accueil.verifier_titre'),
    contenu: [texte, choix.el],
    boutons: [
      { libelle: t('bouton.verifier'), variante: 'principal', valeur: 'ok',
        avant: async () => { if (choix.lire()) return true; choix.erreur(t('erreur.verificateur_requis')); choix.focus(); return false; } },
      { libelle: t('bouton.annuler'), valeur: null, variante: 'discret' },
    ],
  }).then((v) => (v === 'ok' ? choix.lire() : null));
}

function sectionDetails(ctx, ch, d, now) {
  const alertes = comptesEnAlerte(d.comptesPub ?? [], ctx.reglages?.seuilAlertePub ?? 0.8);
  const ligne = (libelle, valeur) => C.el('div', { class: 'kv' }, C.el('dt', { text: libelle }), C.el('dd', { text: valeur }));
  return C.blocDetails(t('accueil.details'), [
    C.el('dl', { class: 'kv-liste' },
      ligne(t('accueil.details_mois'), C.isoler(formatDzd(ch.encaisse.moisDzd))),
      ligne(t('accueil.details_en_attente'), String(ch.sponsoring.enAttente)),
      ligne(t('accueil.details_relancer'), String(ch.aEncaisser.nbARelancer)),
      ligne(t('accueil.details_pub'), alertes.length ? alertes.map((a) => a.compte.nom).join(', ') : t('commun.aucun'))),
    C.el('p', { class: 'texte-discret', text: t('accueil.details_maj', { heure: formatHeure(now) }) }),
  ]);
}

export const rendre = afficher;
