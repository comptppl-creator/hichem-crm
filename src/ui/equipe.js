// =============================================================================
// src/ui/equipe.js — Écran 5 « Équipe » (ARCHITECTURE §9, §7.12 à §7.15).
//
// Sous-écrans (ctx.route.sous) :
//   (aucun)       accueil de l'équipe : passation du jour + liens
//   service       Passation 16h-16h30 et compte rendu de fin de service
//   indicateurs   sponsoring exécutés, taux d'erreur, délai, vérifications, traçabilité, réclamations
//   verifier      sponsorings à vérifier (« Vérifié par » ≠ exécutant)
//   reclamations  créer / résoudre
//   performance   membres et tâches manuelles (ajout réservé à l'admin)
//   paie          (admin) fiche mensuelle, avances 1-24 mois, absences, paie figée
//   primes        (admin) primes du mois (mode Équipe ou classique selon le réglage) + simulateur
//   evaluation    (admin) primes ÉVALUÉES : score /100, palier, budget 15 %, validation, historique (equipe-evaluation.js)
//
// afficher(conteneur, ctx) → () => void ; `rendre` est un alias.
// Briques : composants.js seulement (DOM sans innerHTML). Textes : t('equipe.*').
// Données : src/data (repo, chargements, metier). Calculs : src/core.
// La garde par rôle d'app.js (SOUS_ROUTES_ADMIN) est doublée ici : paie et primes refusent l'équipe.
// =============================================================================
import * as C from './composants.js';
import { champClient } from './recherche-client.js';
import { t, formatDate, formatHeure } from '../i18n/index.js';
import { EXECUTANTS } from '../core/constants.js';
import { formatDzd, lireDzd } from '../core/money.js';
import { ajouterJours, bornesMois, bornesSemaine, decalerMois, estJour, jourDe, moisDe } from '../core/dates.js';
import { etatPassation } from '../core/services.js';
import { rendusParCompte } from '../core/remboursements.js';
import { indicateurs, performanceMembres } from '../core/operations.js';
import { calculerPrimes, primeClassique, simulation, tachesParEmploye } from '../core/bonuses.js';
import { avertissementPaiement, ficheFigee, fichePaie, retenueAvance, totalPaye } from '../core/payroll.js';
import { donneesBulletin, donneesRecuPaie, paiementsEmploye } from '../core/bulletin-paie.js';
import { fichePro } from '../core/paie-pro.js';
import { donneesBonPaiement } from '../core/bon-paiement.js';
import { soldeConges } from '../core/rh.js';
import { validerReclamation } from '../core/validation.js';
import { signalement } from './signalement.js';
import { ecranEvaluation } from './equipe-evaluation.js';
import { ecranRh } from './equipe-rh.js';
import { listePaginee } from './pagination.js';
import { TAILLE_PAGE } from '../core/pagination.js';
import { lireAvecRepli } from '../data/outils.js';
import { primesPourPaie, reglageEvaluation } from '../core/evaluation-primes.js';
import { feter } from './fete.js';

const SOUS_ADMIN = new Set(['paie', 'primes', 'evaluation', 'rh']);

// -----------------------------------------------------------------------------
// Chargement paresseux de la couche data
// -----------------------------------------------------------------------------
let modulesData = null;
function donnees() {
  modulesData ??= Promise.all([import('../data/repo.js'), import('../data/metier.js'), import('../data/chargements.js')])
    .then(([r, m, c]) => ({ repos: r.repos, metier: m, chargements: c }))
    .catch((e) => { modulesData = null; throw e; });
  return modulesData;
}

// -----------------------------------------------------------------------------
// Aides d'affichage
// -----------------------------------------------------------------------------
const kv = (libelle, valeur, id) => C.el('div', { class: 'kv', id }, C.el('dt', { text: libelle }), ' ', C.el('dd', { text: valeur }));
const liste_kv = (...lignes) => C.el('dl', { class: 'kv-liste' }, lignes.filter(Boolean));
const pile = (...enfants) => C.el('div', { class: 'pile' }, enfants.flat().filter(Boolean));
const pct = (x) => (x === null || x === undefined ? '—' : t('equipe.pct', { n: String(x).replace('.', ',') }));
const dzd = (n) => C.isoler(formatDzd(n));
const nomEmploye = (id, employes = []) => employes.find((e) => e.id === id)?.nom || C.libelleExecutant(id) || id;
const parDateDesc = (a, b) => String(b.date ?? b.jour ?? '').localeCompare(String(a.date ?? a.jour ?? ''));

function libelleMois(mois) {
  return `${t(`equipe.mois.${mois.slice(5, 7)}`)} ${mois.slice(0, 4)}`;
}
function optionsMois(today, n = 12) {
  const courant = moisDe(today);
  return Array.from({ length: n }, (_, i) => { const m = decalerMois(courant, -i); return { valeur: m, libelle: libelleMois(m) }; });
}
const optionsMembres = () => EXECUTANTS.map((m) => ({ valeur: m, libelle: C.libelleExecutant(m) }));

/** Squelette commun : titre, zone de contenu rechargeable, nettoyage. */
async function monter(conteneur, ctx, { titre, sousTitre, retour = '#/equipe', actions, charger, rendre }) {
  const vie = { actif: true };
  const corps = C.el('div', { class: 'pile' });
  C.vider(conteneur).append(C.titreEcran(titre, { sousTitre, retour, actions: actions?.(() => lancer()) }), corps);
  async function lancer() {
    C.vider(corps).append(C.chargement());
    try {
      const d = await donnees();
      const data = await charger(d);
      if (!vie.actif) return;
      C.vider(corps).append(...[].concat(rendre(data, d, lancer, corps)).flat().filter(Boolean));
    } catch (e) {
      if (!vie.actif) return;
      console.error(e);
      C.vider(corps).append(C.erreurLisible(e, { reessayer: lancer }));
    }
  }
  await lancer();
  return () => { vie.actif = false; };
}

/** Modale contenant des champs ; `enregistrer(valeurs)` lève une ErreurMetier pour afficher l'erreur. */
function modaleFormulaire({ titre, champs, ok, intro, enregistrer, valider }) {
  const resume = C.el('div', { class: 'form-resume', hidden: true, tabIndex: -1, attrs: { role: 'alert' } });
  const contenu = C.el('div', { class: 'formulaire' }, intro ? C.el('p', { class: 'modale-texte', text: intro }) : null, resume, champs.map((c) => c.el));
  return C.ouvrirModale({
    titre, contenu,
    boutons: [
      { libelle: ok, valeur: 'ok', variante: 'principal',
        avant: async () => {
          const v = Object.fromEntries(champs.map((c) => [c.nom, c.lire()]));
          const manquants = champs.filter((c) => c.requis && (v[c.nom] === null || v[c.nom] === '')).map((c) => ({ champ: c.nom, code: 'requis' }));
          const erreurs = manquants.length ? manquants : (valider?.(v) ?? []);
          if (C.afficherErreurs(champs, erreurs, resume)) return false;
          try { await enregistrer(v); return true; } catch (e) {
            if (e?.code === 'annule') return false;
            const champ = champs.find((c) => c.nom === e?.details?.champ);
            if (champ) { champ.erreur(C.messageErreur(e)); champ.focus(); } else {
              C.vider(resume).append(C.el('strong', { text: C.messageErreur(e) }));
              resume.hidden = false; resume.focus();
            }
            return false;
          }
        } },
      { libelle: t('bouton.annuler'), valeur: null, variante: 'discret' },
    ],
  }).then((v) => v === 'ok');
}

// =============================================================================
// Point d'entrée
// =============================================================================
const ECRANS = {
  service: ecranService,
  indicateurs: ecranIndicateurs,
  verifier: ecranVerifier,
  reclamations: ecranReclamations,
  performance: ecranPerformance,
  paie: ecranPaie,
  primes: ecranPrimes,
  evaluation: ecranEvaluation,
  rh: ecranRh,
};

export async function afficher(conteneur, ctx) {
  const sous = ctx.route?.sous ?? null;
  if (!sous) return ecranAccueil(conteneur, ctx);
  const ecran = ECRANS[sous];
  if (!ecran) {
    conteneur.append(C.titreEcran(t('commun.introuvable_titre'), { retour: '#/equipe' }),
      C.etatVide({ titre: t('commun.introuvable_texte'), icone: 'info', action: { libelle: t('equipe.retour'), lien: '#/equipe' } }));
    return undefined;
  }
  if (SOUS_ADMIN.has(sous) && !ctx.estAdmin) {
    conteneur.append(C.titreEcran(t('menu.equipe'), { retour: '#/equipe' }),
      C.etatVide({ titre: t('commun.reserve_titre'), texte: t('commun.reserve_texte'), icone: 'cadenas',
        action: { libelle: t('bouton.accueil'), lien: '#/aujourdhui' } }));
    return undefined;
  }
  return ecran(conteneur, ctx);
}
export const rendre = afficher;

// =============================================================================
// Accueil de l'équipe
// =============================================================================
async function ecranAccueil(conteneur, ctx) {
  const membre = ctx.session?.membre ?? null;
  const entrees = [
    ['service', 'equipe.service.titre', 'equipe.service.resume'],
    ['indicateurs', 'equipe.ind.titre', 'equipe.ind.resume'],
    ['verifier', 'equipe.verif.titre', 'equipe.verif.resume'],
    ['reclamations', 'equipe.recl.titre', 'equipe.recl.resume'],
    ['performance', 'equipe.perf.titre', 'equipe.perf.resume'],
  ];
  if (ctx.estAdmin) entrees.push(['paie', 'equipe.paie.titre', 'equipe.paie.resume'], ['primes', 'equipe.primes.titre', 'equipe.primes.resume'], ['rh', 'rh.titre', 'rh.resume']);
  return monter(conteneur, ctx, {
    titre: t('menu.equipe'), sousTitre: t('equipe.sous_titre'), retour: null,
    charger: (d) => d.repos.services.list({ where: [['jour', '==', ctx.today()]] }),
    rendre: (servicesDuJour) => {
      const aRapport = membre ? servicesDuJour.some((s) => s.membre === membre) : false;
      const etat = etatPassation(ctx.now(), ctx.reglages.passation, aRapport);
      const ton = { avant: 'neutre', maintenant: 'alerte', en_retard: 'danger', faite: 'bon' }[etat];
      return [
        C.carte({
          id: 'carte-passation', titre: t('equipe.passation.titre'), ton: etat === 'maintenant' || etat === 'en_retard' ? ton : undefined,
          sousTitre: t('equipe.passation.fenetre', { debut: ctx.reglages.passation.debut, fin: ctx.reglages.passation.fin }),
          enfants: [
            C.el('p', {}, C.badge(t(`equipe.passation.etat.${etat}`), ton)),
            etat === 'faite' ? null : C.lienBouton({ libelle: t('bouton.passation'), lien: '#/equipe/service', plein: true, id: 'btn-passation' }),
          ],
        }),
        C.liste(entrees.map(([cle, titre, detail]) => C.ligneCliquable({ titre: t(titre), detail: t(detail), lien: `#/equipe/${cle}`, id: `equipe-lien-${cle}` })),
          { etiquette: t('menu.equipe') }),
      ];
    },
  });
}

// =============================================================================
// Fin de service et passation
// =============================================================================
async function ecranService(conteneur, ctx) {
  const membreSession = ctx.session?.membre ?? null;
  return monter(conteneur, ctx, {
    titre: t('equipe.service.titre'), sousTitre: t('equipe.service.sous_titre'),
    charger: async (d) => {
      const today = ctx.today();
      let rendusLecture = true;      // D61 : lecture des remboursements du jour (jamais avalée : sinon avertissement visible)
      const [services, enAttente, clients, comptesPub, rendusJour] = await Promise.all([
        d.repos.services.list({ where: [['jour', '>=', ajouterJours(today, -2)]] }),
        d.repos.operations.list({ where: [['statut', '==', 'en_attente']] }),
        d.repos.clients.list().catch(() => []),          // le signalement reste possible sans ces listes
        d.repos.comptesPub.list().catch(() => []),
        d.repos.remboursements.list({ where: [['date', '==', today]] }).catch(() => { rendusLecture = false; return []; }),
      ]);
      const clientsTries = clients.filter((c) => c.archive !== true)
        .sort((a, b) => String(a.nomRecherche ?? a.nom).localeCompare(String(b.nomRecherche ?? b.nom)));
      const { completerServices } = await import('../data/caisse-aveugle.js');
      return { services: (await completerServices(services)).sort((a, b) => parDateDesc(a, b) || String(a.membre).localeCompare(String(b.membre))), enAttente, clients: clientsTries, comptesPub, rendusJour, rendusLecture };
    },
    rendre: ({ services, enAttente, clients, comptesPub, rendusJour, rendusLecture }, d, recharger) => {
      const today = ctx.today();
      const mien = membreSession ? services.find((s) => s.jour === today && s.membre === membreSession) : null;
      const etat = etatPassation(ctx.now(), ctx.reglages.passation, !!mien);
      const ton = { avant: 'neutre', maintenant: 'alerte', en_retard: 'danger', faite: 'bon' }[etat];

      // ----- Formulaire -----
      const cMembre = membreSession ? null : C.selecteurExecutant({ nom: 'membre', libelle: t('equipe.service.membre'), aide: t('equipe.service.membre_aide') });
      const existant = mien;
      const cRendu = C.champ({ nom: 'compteRendu', libelle: t('equipe.service.compte_rendu'), aide: t('equipe.service.compte_rendu_aide'), type: 'textarea', lignes: 4, requis: true, longueurMax: 2000, valeur: existant?.compteRendu ?? '' });
      const cProblemes = C.champ({ nom: 'problemes', libelle: t('equipe.service.problemes'), type: 'textarea', lignes: 3, longueurMax: 1000, valeur: existant?.problemes ?? '' });
      const cLiquide = C.champ({ nom: 'caisseLiquide', libelle: t('equipe.service.liquide'), aide: t('equipe.service.caisse_aide'), inputmode: 'numeric', valeur: existant?.caisseComptee?.liquideDzd ?? '' });
      const cBaridi = C.champ({ nom: 'caisseBaridimob', libelle: t('equipe.service.baridimob'), inputmode: 'numeric', valeur: existant?.caisseComptee?.baridimobDzd ?? '' });
      const cVers = C.selecteurExecutant({ nom: 'versMembre', libelle: t('equipe.service.vers'), aide: t('equipe.service.vers_aide'),
        requis: false, exclure: membreSession ? [membreSession] : [], valeur: existant?.passation?.versMembre ?? null });
      const cNotes = C.champ({ nom: 'notesPassation', libelle: t('equipe.service.notes'), type: 'textarea', lignes: 3, longueurMax: 1000, valeur: existant?.passation?.notes ?? '' });
      // Passation : on garde Notes et Liquide compté ; le reste (compte rendu, autres problèmes, BaridiMob, relais)
      // est replié dans « Plus de détails » (rien n'est supprimé). Le bloc s'ouvre seul s'il y a déjà du contenu
      // ou si une erreur s'y trouve.
      const aDetails = !!(existant?.compteRendu || existant?.problemes || existant?.caisseComptee?.baridimobDzd != null || existant?.passation?.versMembre);
      const champs = [cMembre, cNotes, cLiquide, cRendu, cProblemes, cBaridi, cVers].filter(Boolean);
      const form = C.formulaire({
        id: 'form-service', champs, libelleEnvoyer: existant ? t('equipe.service.mettre_a_jour') : t('equipe.service.envoyer'),
        valider: (v) => {
          const e = [];
          for (const c of ['caisseLiquide', 'caisseBaridimob']) if (v[c] !== null && lireDzd(String(v[c])) === null) e.push({ champ: c, code: 'montant_invalide' });
          return e;
        },
        onEnvoyer: async (v) => {
          const membre = membreSession ?? v.membre;
          const lire = (x) => (x === null || x === '' ? null : lireDzd(String(x)));
          await d.metier.enregistrerRapportService({
            jour: ctx.today(), membre,
            caisseComptee: { liquideDzd: lire(v.caisseLiquide), baridimobDzd: lire(v.caisseBaridimob) },
            compteRendu: v.compteRendu ?? '', problemes: v.problemes ?? '',
            passation: { versMembre: v.versMembre ?? null, notes: v.notesPassation ?? '' },
          });
          ctx.toast(t('equipe.service.envoye'), 'succes');
          feter(ctx, { type: 'tache', cle: `service:${ctx.today()}` });
          await recharger();
        },
      });

      // Les 4 champs repliés sont déplacés dans « Plus de détails » (la validation et la lecture des valeurs restent celles du formulaire).
      const blocPlus = C.blocDetails(t('equipe.service.plus'), [cRendu.el, cProblemes.el, cBaridi.el, cVers.el], { ouvert: aDetails });
      blocPlus.id = 'details-passation';
      form.el.querySelector('.form-actions').before(blocPlus);
      form.el.addEventListener('submit', () => { if (blocPlus.querySelector('.champ-invalide')) blocPlus.open = true; });

      // D61 : argent rendu aux clients par CE compte aujourd'hui (déjà déduit du théorique de la caisse) ; échec de lecture = avertissement
      const rendus = rendusParCompte(rendusJour, { uid: ctx.session?.uid, jour: today });
      const recapRendus = !rendusLecture
        ? C.el('p', { class: 'texte-erreur', id: 'service-rendus-avert', attrs: { role: 'alert' }, text: t('rb.service_rendus_avert') })
        : rendus.nb > 0 ? C.el('p', { class: 'texte-discret', id: 'service-rendus', text: t('rb.service_rendus', { n: rendus.nb, total: dzd(rendus.totalDzd) }) }) : null;

      // ----- En attente -----
      const attente = C.carte({
        id: 'carte-attente', titre: t('equipe.service.attente_titre'), sousTitre: t('equipe.service.attente_aide'),
        enfants: [C.liste(enAttente.slice(0, 10).map((o) => C.ligneCliquable({
          titre: o.clientNom, detail: t('equipe.service.attente_detail', { libelle: o.libelle, executant: C.libelleExecutant(o.executePar) }), lien: `#/clients/${encodeURIComponent(o.clientId)}`,
        })), { vide: t('equipe.service.attente_vide') }),
        enAttente.length > 10 ? C.el('p', { class: 'texte-discret', text: t('equipe.service.attente_plus', { n: enAttente.length - 10 }) }) : null],
      });

      // ----- Rapports récents -----
      const lignesRapports = services.map((s) => ligneRapport(s, ctx, d, recharger));
      return [
        C.carte({ id: 'carte-etat', titre: t('equipe.passation.titre'),
          sousTitre: t('equipe.passation.fenetre', { debut: ctx.reglages.passation.debut, fin: ctx.reglages.passation.fin }),
          enfants: [C.el('p', {}, C.badge(t(`equipe.passation.etat.${etat}`), ton)),
            C.el('p', { class: 'texte-discret', text: t('equipe.service.heure', { heure: formatHeure(ctx.now()) }) })] }),
        attente,
        signalement({ d, ctx, clients, comptesPub }),
        C.carte({ id: 'carte-rapport', titre: existant ? t('equipe.service.rapport_modifier') : t('equipe.service.rapport_titre'), enfants: [recapRendus, form.el].filter(Boolean) }),
        C.carte({ id: 'carte-rapports', titre: t('equipe.service.recents'),
          enfants: [C.liste(lignesRapports, { vide: t('equipe.service.recents_vide'), etiquette: t('equipe.service.recents') })] }),
      ];
    },
  });
}

function ligneRapport(s, ctx, d, recharger) {
  const ecL = s.ecart?.liquideDzd ?? null;
  const ecB = s.ecart?.baridimobDzd ?? null;
  const aEcart = (ecL ?? 0) !== 0 || (ecB ?? 0) !== 0;
  const p = s.passation ?? {};
  const textes = [
    t('equipe.service.rapport_detail', { lances: s.nbLances ?? 0, attente: s.nbEnAttenteFin ?? 0 }),
    s.rendusClients?.nb > 0 ? t('rb.service_rendus_ligne', { n: s.rendusClients.nb, total: dzd(s.rendusClients.totalDzd) }) : null,
    aEcart ? t('equipe.service.ecart', { liquide: ecL === null ? '—' : dzd(ecL), baridimob: ecB === null ? '—' : dzd(ecB) }) : null,
    p.versMembre ? t(p.confirmeeLe ? 'equipe.service.passation_confirmee' : 'equipe.service.passation_attente', { membre: C.libelleExecutant(p.versMembre) }) : null,
    s.compteRendu || null,
    s.problemes || null,
    p.notes || null,
  ].filter(Boolean);
  const peutConfirmer = p.versMembre && !p.confirmeeLe && s.uid !== ctx.session.uid
    && (ctx.session.membre === null || ctx.session.membre === p.versMembre);
  const peutTraiter = ctx.estAdmin && aEcart && !s.ecartTraite;
  const action = peutConfirmer
    ? { libelle: t('equipe.service.confirmer'), variante: 'principal',
      onClick: async () => {
        try { await d.metier.confirmerPassation(s.id); ctx.toast(t('equipe.service.confirmee'), 'succes'); await recharger(); } catch (e) { ctx.toast(C.messageErreur(e), 'erreur'); }
      } }
    : peutTraiter
      ? { libelle: t('equipe.service.ecart_traite'), variante: 'secondaire',
        onClick: async () => {
          try { await d.repos.services.update(s.id, { ecartTraite: true }); ctx.toast(t('equipe.service.ecart_ok'), 'succes'); await recharger(); } catch (e) { ctx.toast(C.messageErreur(e), 'erreur'); }
        } }
      : null;
  return C.ligneCliquable({
    id: `rapport-${s.id}`, titre: `${C.libelleExecutant(s.membre)} · ${formatDate(s.jour)}`, detail: textes.join(' · '),
    ton: aEcart && !s.ecartTraite ? 'alerte' : p.versMembre && !p.confirmeeLe ? 'info' : 'bon', action,
    badge: s.ecartTraite && aEcart ? C.badge(t('equipe.service.traite'), 'bon') : null,
  });
}

// =============================================================================
// Indicateurs
// =============================================================================
function bornesPeriode(cle, today, du, au) {
  switch (cle) {
    case 'aujourdhui': return { du: today, au: today };
    case 'semaine': return bornesSemaine(today);
    case 'mois': return bornesMois(moisDe(today));
    case 'mois_precedent': return bornesMois(decalerMois(moisDe(today), -1));
    default: return estJour(du) && estJour(au) && du <= au ? { du, au } : null;
  }
}

async function chargerSurPeriode(d, du, au) {
  const entre = (champ) => ({ where: [[champ, '>=', du], [champ, '<=', au]] });
  const [operations, services, reclamations] = await Promise.all([
    d.repos.operations.list(entre('jourExecution')), d.repos.services.list(entre('jour')), d.repos.reclamations.list(entre('date')),
  ]);
  return { operations, services, reclamations };
}

async function ecranIndicateurs(conteneur, ctx) {
  const vie = { actif: true };
  const today = ctx.today();
  const cPeriode = C.champ({ nom: 'periode', libelle: t('equipe.ind.periode'), type: 'select', valeur: 'mois',
    options: ['aujourdhui', 'semaine', 'mois', 'mois_precedent', 'perso'].map((p) => ({ valeur: p, libelle: t(`equipe.periode.${p}`) })) });
  const cMembre = C.champ({ nom: 'membre', libelle: t('equipe.ind.membre'), type: 'select', valeur: '',
    options: optionsMembres() });
  cMembre.input.firstElementChild.textContent = t('equipe.ind.tous');
  cMembre.input.firstElementChild.value = '';
  const cDu = C.champ({ nom: 'du', libelle: t('equipe.ind.du'), type: 'date', valeur: bornesMois(moisDe(today)).du });
  const cAu = C.champ({ nom: 'au', libelle: t('equipe.ind.au'), type: 'date', valeur: today });
  const zonePerso = C.el('div', { class: 'pile', hidden: true }, cDu.el, cAu.el);
  const resultat = C.el('div', { class: 'pile', id: 'ind-resultat' });
  let donneesPeriode = null;
  let cle = '';

  const afficherResultat = () => {
    C.vider(resultat);
    if (!donneesPeriode) return;
    const m = cMembre.lire() || null;
    const { du, au } = donneesPeriode.bornes;
    const ind = indicateurs(donneesPeriode, { du, au, executePar: m });
    const delai = ind.delai;
    resultat.append(
      C.el('p', { class: 'texte-discret', id: 'ind-periode', text: t('equipe.ind.du_au', { du: formatDate(du), au: formatDate(au), membre: m ? C.libelleExecutant(m) : t('equipe.ind.tous') }) }),
      C.grilleChiffres([
        C.grosChiffre({ id: 'ind-executes', libelle: t('equipe.ind.executes'), valeur: String(ind.executes), detail: t('equipe.ind.executes_detail') }),
        C.grosChiffre({ id: 'ind-erreur', libelle: t('equipe.ind.erreur'), valeur: pct(ind.tauxErreurPct),
          detail: t('equipe.ind.erreur_detail', { n: ind.enErreur }), ton: ind.enErreur > 0 ? 'alerte' : 'neutre' }),
        C.grosChiffre({ id: 'ind-delai', libelle: t('equipe.ind.delai'), valeur: delai.moyenneMin === null ? '—' : C.dureeLisible(delai.moyenneMin),
          detail: delai.n ? t('equipe.ind.delai_detail', { mediane: C.dureeLisible(delai.medianeMin), n: delai.n }) : t('equipe.ind.delai_vide') }),
        C.grosChiffre({ id: 'ind-verifiees', libelle: t('equipe.ind.verifiees'), valeur: pct(ind.verifieesPct),
          detail: t('equipe.ind.verifiees_detail', { n: ind.verifiees, total: ind.executes }), ton: ind.verifieesPct !== null && ind.verifieesPct < 100 ? 'alerte' : 'neutre' }),
        C.grosChiffre({ id: 'ind-attente', libelle: t('equipe.ind.attente'), valeur: ind.enAttenteFinService.dernier === null ? '—' : String(ind.enAttenteFinService.dernier),
          detail: t('equipe.ind.attente_detail', { rapports: ind.enAttenteFinService.rapports, total: ind.enAttenteFinService.total }) }),
        C.grosChiffre({ id: 'ind-tracables', libelle: t('equipe.ind.tracables'), valeur: pct(ind.tracablesPct),
          detail: t('equipe.ind.tracables_detail', { n: ind.tracables, total: ind.executes }) }),
        C.grosChiffre({ id: 'ind-reclamations', libelle: t('equipe.ind.reclamations'), valeur: String(ind.reclamations.total),
          detail: t('equipe.ind.reclamations_detail', { n: ind.reclamations.ouvertes }), ton: ind.reclamations.ouvertes > 0 ? 'danger' : 'neutre' }),
      ]),
      C.carte({ id: 'ind-par-membre', titre: t('equipe.ind.par_membre'), enfants: [C.liste(EXECUTANTS.map((x) => {
        const i = indicateurs(donneesPeriode, { du, au, executePar: x });
        return C.ligneCliquable({ id: `ind-membre-${x}`, titre: C.libelleExecutant(x),
          detail: t('equipe.ind.membre_detail', { executes: i.executes, erreur: pct(i.tauxErreurPct), delai: i.delai.moyenneMin === null ? '—' : C.dureeLisible(i.delai.moyenneMin),
            verifiees: pct(i.verifieesPct), tracables: pct(i.tracablesPct), reclamations: i.reclamations.total }) });
      }), { etiquette: t('equipe.ind.par_membre') })] }));
  };

  const charger = async () => {
    const k = cPeriode.lire() ?? 'mois';
    zonePerso.hidden = k !== 'perso';
    const b = bornesPeriode(k, ctx.today(), cDu.lire(), cAu.lire());
    if (!b) { donneesPeriode = null; C.vider(resultat).append(C.el('p', { class: 'champ-erreur', text: t('equipe.ind.periode_invalide') })); return; }
    const nouvelleCle = `${b.du}|${b.au}`;
    if (nouvelleCle === cle && donneesPeriode) { afficherResultat(); return; }
    C.vider(resultat).append(C.chargement());
    try {
      const d = await donnees();
      const lu = await chargerSurPeriode(d, b.du, b.au);
      if (!vie.actif) return;
      cle = nouvelleCle;
      donneesPeriode = { ...lu, bornes: b };
      afficherResultat();
    } catch (e) {
      if (!vie.actif) return;
      C.vider(resultat).append(C.erreurLisible(e, { reessayer: charger }));
    }
  };
  cPeriode.input.addEventListener('change', charger);
  cDu.input.addEventListener('change', charger);
  cAu.input.addEventListener('change', charger);
  cMembre.input.addEventListener('change', afficherResultat);

  C.vider(conteneur).append(
    C.titreEcran(t('equipe.ind.titre'), { sousTitre: t('equipe.ind.sous_titre'), retour: '#/equipe',
      actions: [C.bouton({ libelle: t('bouton.actualiser'), variante: 'discret', icone: 'rafraichir', id: 'btn-actualiser', onClick: () => { cle = ''; return charger(); } })] }),
    C.el('div', { class: 'pile' }, C.carte({ id: 'ind-filtres', enfants: [C.el('div', { class: 'pile' }, cPeriode.el, zonePerso, cMembre.el)] }), resultat));
  await charger();
  return () => { vie.actif = false; };
}

// =============================================================================
// Opérations à vérifier
// =============================================================================
async function choisirVerificateur(ctx, op) {
  const texte = C.el('p', { class: 'modale-texte', text: t('equipe.verif.texte', { client: op.clientNom, libelle: op.libelle, executant: C.libelleExecutant(op.executePar) || t('executant.inconnu') }) });
  const membre = ctx.session?.membre ?? null;
  if (membre) {
    const ok = await C.ouvrirModale({
      titre: t('equipe.verif.modale'),
      contenu: [texte, C.el('p', { class: 'modale-texte', text: t('equipe.verif.soi', { membre: C.libelleExecutant(membre) }) })],
      boutons: [{ libelle: t('bouton.verifier'), valeur: true, variante: 'principal' }, { libelle: t('bouton.annuler'), valeur: false, variante: 'discret' }],
    });
    return ok ? membre : null;
  }
  const choix = C.selecteurExecutant({ nom: 'verifiePar', libelle: t('champ.verifie_par'), aide: t('champ.verifie_par_aide'), exclure: op.executePar ? [op.executePar] : [] });
  const v = await C.ouvrirModale({
    titre: t('equipe.verif.modale'), contenu: [texte, choix.el],
    boutons: [
      { libelle: t('bouton.verifier'), variante: 'principal', valeur: 'ok',
        avant: async () => { if (choix.lire()) return true; choix.erreur(t('erreur.verificateur_requis')); choix.focus(); return false; } },
      { libelle: t('bouton.annuler'), valeur: null, variante: 'discret' },
    ],
  });
  return v === 'ok' ? choix.lire() : null;
}

async function ecranVerifier(conteneur, ctx) {
  const membre = ctx.session?.membre ?? null;
  const pageVerif = { page: 1 }; // gardée quand l'écran se recharge après une vérification
  return monter(conteneur, ctx, {
    titre: t('equipe.verif.titre'), sousTitre: t('equipe.verif.sous_titre'),
    actions: (recharger) => [C.bouton({ libelle: t('bouton.actualiser'), variante: 'discret', icone: 'rafraichir', id: 'btn-actualiser', onClick: recharger })],
    charger: async (d) => {
      // Lancées : petite liste par nature (en attente de vérification), lue entière (sélection « Tout ») et
      // affichée en pages numérotées. Déjà vérifiées : seulement les 7 plus récentes (lot 15 : la liste grossit sans limite) ;
      // repli si l'index (statut, verifieLe ↓) n'est pas publié : lecture simple puis tri ici.
      const parVerif = (l) => [...l].sort((a, b) => (b.verifieLe ?? 0) - (a.verifieLe ?? 0));
      const [lancees, verifiees] = await Promise.all([
        d.repos.operations.list({ where: [['statut', '==', 'lance']] }),
        lireAvecRepli(() => d.repos.operations.list({ where: [['statut', '==', 'verifie']], orderBy: [['verifieLe', 'desc']], limit: TAILLE_PAGE }),
          () => d.repos.operations.list({ where: [['statut', '==', 'verifie']] }), parVerif),
      ]);
      return {
        lancees: lancees.sort((a, b) => (a.dateExecution ?? 0) - (b.dateExecution ?? 0)),
        verifiees: parVerif(verifiees).slice(0, TAILLE_PAGE),
      };
    },
    rendre: ({ lancees, verifiees }, d, recharger) => {
      // Sélection multiple : « Sélectionner » affiche des cases ; « Tout sélectionner » coche toutes les lignes vérifiables.
      const verifiables = lancees.filter((o) => !(membre !== null && membre === o.executePar));
      const choisies = new Set();
      let modeSelection = false;
      const barre = C.el('div', { class: 'ver-barre', id: 'ver-barre' });
      const cases = new Map();
      const btnMode = C.bouton({ libelle: t('equipe.verif.selectionner'), variante: 'secondaire', id: 'btn-selectionner', onClick: () => { modeSelection = !modeSelection; if (!modeSelection) choisies.clear(); maj(); } });
      const btnTout = C.bouton({ libelle: t('equipe.verif.tout'), variante: 'secondaire', id: 'btn-tout-selectionner',
        onClick: () => { if (choisies.size === verifiables.length) choisies.clear(); else for (const o of verifiables) choisies.add(o.id); maj(); } });
      const btnLot = C.bouton({ libelle: t('equipe.verif.verifier_n', { n: 0 }), variante: 'principal', id: 'btn-verifier-selection',
        onClick: async () => {
          const ops = verifiables.filter((o) => choisies.has(o.id));
          if (!ops.length) return;
          let verifiePar = membre;
          if (!verifiePar) {
            const executants = new Set(ops.map((o) => o.executePar).filter(Boolean));
            const choix = C.selecteurExecutant({ nom: 'verifiePar', libelle: t('champ.verifie_par'), aide: t('champ.verifie_par_aide'), exclure: executants.size < 4 ? [...executants] : [] });
            const v = await C.ouvrirModale({
              titre: t('equipe.verif.modale'), contenu: [C.el('p', { class: 'modale-texte', text: t('equipe.verif.lot_texte', { n: ops.length }) }), choix.el],
              boutons: [
                { libelle: t('bouton.verifier'), variante: 'principal', valeur: 'ok',
                  avant: async () => { if (choix.lire()) return true; choix.erreur(t('erreur.verificateur_requis')); choix.focus(); return false; } },
                { libelle: t('bouton.annuler'), valeur: null, variante: 'discret' }],
            });
            if (v !== 'ok') return;
            verifiePar = choix.lire();
          } else if (!(await ctx.confirmer(t('equipe.verif.lot_texte', { n: ops.length }), { ok: t('bouton.verifier') }))) return;
          let ok = 0; let ignores = 0;
          for (const o of ops) {
            if (o.executePar && o.executePar === verifiePar) { ignores++; continue; }
            try { await d.metier.changerStatut(o.id, 'verifie', { verifiePar }); ok++; } catch (e) { ctx.toast(C.messageErreur(e), 'erreur'); }
          }
          if (ok) { ctx.toast(t('equipe.verif.lot_ok', { n: ok }), 'succes'); feter(ctx, { type: 'tache', cle: `verifier-lot:${ops[0].id}`, genre: 'verifier' }); }
          if (ignores) ctx.toast(t('equipe.verif.lot_ignores', { n: ignores }), 'alerte');
          await recharger();
        } });
      const maj = () => {
        const poser = (b, texte) => { const l = b.querySelector('.btn-libelle'); if (l) l.textContent = texte; };
        poser(btnMode, modeSelection ? t('equipe.verif.terminer') : t('equipe.verif.selectionner'));
        btnTout.hidden = !modeSelection || verifiables.length === 0;
        poser(btnTout, choisies.size === verifiables.length && verifiables.length > 0 ? t('equipe.verif.aucun') : t('equipe.verif.tout'));
        btnLot.hidden = !modeSelection;
        btnLot.disabled = choisies.size === 0;
        poser(btnLot, t('equipe.verif.verifier_n', { n: choisies.size }));
        for (const [id, c] of cases) { c.hidden = !modeSelection; c.querySelector('input').checked = choisies.has(id); }
      };
      barre.append(btnMode, btnTout, btnLot);
      const ligneLancee = (o) => {
        const sonPropre = membre !== null && membre === o.executePar;
        const detail = t('equipe.verif.detail', { libelle: o.libelle, executant: C.libelleExecutant(o.executePar) || t('executant.inconnu'), heure: formatHeure(o.dateExecution) });
        const ligne = C.ligneCliquable({
          id: `verif-${o.id}`, titre: o.clientNom, ton: 'info',
          detail: sonPropre ? `${detail} — ${t('equipe.verif.pas_soi')}` : detail,
          action: sonPropre ? null : { libelle: t('bouton.verifier'), variante: 'principal',
            onClick: async () => {
              const verifiePar = await choisirVerificateur(ctx, o);
              if (!verifiePar) return;
              try { await d.metier.changerStatut(o.id, 'verifie', { verifiePar }); ctx.toast(t('equipe.verif.ok'), 'succes'); feter(ctx, { type: 'tache', cle: `verifier:${o.id}`, genre: 'verifier' }); await recharger(); } catch (e) { ctx.toast(C.messageErreur(e), 'erreur'); }
            } },
        });
        if (sonPropre) return ligne;
        const entree = C.el('input', { type: 'checkbox', id: `sel-${o.id}`, class: 'ver-case', aria: { label: o.clientNom } });
        entree.addEventListener('change', () => { if (entree.checked) choisies.add(o.id); else choisies.delete(o.id); maj(); });
        const etiquette = C.el('label', { class: 'ver-select', attrs: { for: `sel-${o.id}` }, hidden: true }, entree, C.el('span', { text: t('equipe.verif.choisir_ligne') }));
        cases.set(o.id, etiquette);
        return C.el('div', { class: 'pile' }, etiquette, ligne);
      };
      // Pages numérotées ; la page est gardée après une vérification ; « Tout sélectionner » porte sur TOUTES les lancées (même celles pas encore affichées).
      const listeLancees = listePaginee({ id: 'verif', items: lancees, rendreLigne: ligneLancee, etiquette: t('equipe.verif.a_verifier'),
        vide: C.etatVide({ titre: t('equipe.verif.vide'), icone: 'check' }), apresDessin: () => maj(), memoire: pageVerif });
      maj();
      return [
        C.carte({ id: 'carte-a-verifier', titre: t('equipe.verif.a_verifier'), sousTitre: t('equipe.verif.regle'),
          enfants: [lancees.length ? barre : '', listeLancees.el] }),
        verifiees.length ? C.carte({ id: 'carte-verifiees', titre: t('equipe.verif.deja'),
          enfants: [C.liste(verifiees.map((o) => C.ligneCliquable({
            id: `verifiee-${o.id}`, titre: o.clientNom, ton: 'bon',
            detail: t('equipe.verif.detail_fait', { libelle: o.libelle, executant: C.libelleExecutant(o.executePar) || t('executant.inconnu'), verifiePar: C.libelleExecutant(o.verifiePar), heure: formatHeure(o.verifieLe) }),
          })))] }) : null,
      ];
    },
  });
}

// =============================================================================
// Réclamations
// =============================================================================
/** Titre d'une ligne : nom du client, ou « Compte <plateforme> · <compte pub> » pour un signalement de compte. */
function titreSignalement(r, noms) {
  if (r.cible === 'compte') {
    const plat = r.plateforme ? t('equipe.signal.compte_titre', { plateforme: t(`pub.plateforme.${r.plateforme}`) }) : t('equipe.signal.cible.compte');
    return r.comptePubNom ? `${plat} · ${r.comptePubNom}` : plat;
  }
  return noms.get(r.clientId) ?? r.clientId ?? '';
}

async function ecranReclamations(conteneur, ctx) {
  let filtre = 'ouverte';
  return monter(conteneur, ctx, {
    titre: t('equipe.recl.titre'), sousTitre: t('equipe.recl.sous_titre'),
    charger: async (d) => {
      const [reclamations, clients] = await Promise.all([d.repos.reclamations.list(), d.repos.clients.list()]);
      return { reclamations: reclamations.sort((a, b) => parDateDesc(a, b) || b.createdAt - a.createdAt), clients: clients.sort((a, b) => String(a.nomRecherche ?? a.nom).localeCompare(String(b.nomRecherche ?? b.nom))) };
    },
    rendre: ({ reclamations, clients }, d, recharger, corps) => {
      const noms = new Map(clients.map((c) => [c.id, c.nom]));
      // ----- Nouvelle réclamation -----
      const cClient = champClient({ nom: 'clientId', libelle: t('equipe.recl.client'), requis: true, clients });
      const cOp = C.champ({ nom: 'operationId', libelle: t('equipe.recl.operation'), aide: t('equipe.recl.operation_aide'), type: 'select', options: [] });
      const cExec = C.selecteurExecutant({ nom: 'executePar', libelle: t('equipe.recl.executant'), aide: t('equipe.recl.executant_aide'), requis: false });
      const cMotif = C.champ({ nom: 'motif', libelle: t('equipe.recl.motif'), type: 'textarea', lignes: 3, requis: true, longueurMax: 300 });
      let operations = [];
      cClient.input.addEventListener('change', async () => {
        const id = cClient.lire();
        while (cOp.input.options.length > 1) cOp.input.remove(1);
        if (!id) return;
        try {
          operations = (await d.repos.operations.list({ where: [['clientId', '==', id]] })).sort(parDateDesc);
          for (const o of operations) cOp.input.append(C.el('option', { value: o.id, text: `${formatDate(o.date)} · ${o.libelle} · ${formatDzd(o.prixDzd)}` }));
        } catch (e) { ctx.toast(C.messageErreur(e), 'erreur'); }
      });
      const form = C.formulaire({
        id: 'form-reclamation', champs: [cClient, cOp, cExec, cMotif], libelleEnvoyer: t('equipe.recl.creer'),
        valider: (v) => validerReclamation({ clientId: v.clientId, motif: v.motif }).erreurs,
        onEnvoyer: async (v) => {
          await d.metier.ouvrirReclamation({ clientId: v.clientId, operationId: v.operationId ?? null, executePar: v.executePar ?? null, motif: v.motif });
          ctx.toast(t('equipe.recl.creee'), 'succes');
          await recharger();
        },
      });
      // ----- Liste -----
      const cFiltre = C.champ({ nom: 'filtre', libelle: t('equipe.recl.filtre'), type: 'select', valeur: filtre,
        options: ['ouverte', 'resolue', 'toutes'].map((f) => ({ valeur: f, libelle: t(`equipe.recl.f.${f}`) })) });
      const zone = C.el('div', { id: 'recl-liste' });
      const remplir = () => {
        const lues = reclamations.filter((r) => filtre === 'toutes' || r.statut === filtre);
        C.vider(zone).append(C.liste(lues.map((r) => C.ligneCliquable({
          id: `recl-${r.id}`, titre: `${titreSignalement(r, noms)} · ${formatDate(r.date)}`,
          detail: [r.type && r.cible !== 'compte' ? t(`equipe.signal.type.${r.type}`) : null, r.motif, r.executePar ? t('equipe.recl.exec_detail', { executant: C.libelleExecutant(r.executePar) }) : null, r.statut === 'resolue' && r.resolution ? t('equipe.recl.resolution_detail', { texte: r.resolution }) : null].filter(Boolean).join(' — '),
          ton: r.statut === 'ouverte' ? 'danger' : 'bon', lien: r.cible === 'compte' || !r.clientId ? undefined : `#/clients/${encodeURIComponent(r.clientId)}`,
          badge: C.badge(t(`equipe.recl.statut.${r.statut}`), r.statut === 'ouverte' ? 'danger' : 'bon'),
        })).map((ligne, i) => {
          const r = lues[i];
          if (r.statut !== 'ouverte') return ligne;
          return C.el('div', { class: 'pile' }, ligne, C.bouton({ libelle: t('equipe.recl.resoudre'), variante: 'secondaire', id: `btn-resoudre-${r.id}`,
            onClick: async () => {
              const cRes = C.champ({ nom: 'resolution', libelle: t('equipe.recl.resolution'), type: 'textarea', lignes: 3, requis: true, longueurMax: 500 });
              const ok = await modaleFormulaire({ titre: t('equipe.recl.resoudre'), champs: [cRes], ok: t('equipe.recl.resoudre'), intro: `${titreSignalement(r, noms)} — ${r.motif}`,
                enregistrer: (v) => d.metier.resoudreReclamation(r.id, v.resolution) });
              if (ok) { ctx.toast(t('equipe.recl.resolue'), 'succes'); feter(ctx, { type: 'tache', cle: `reclamation:${r.id}` }); await recharger(); }
            } }));
        }), { vide: C.etatVide({ titre: t('equipe.recl.vide'), icone: 'check' }), etiquette: t('equipe.recl.titre') }));
      };
      cFiltre.input.addEventListener('change', () => { filtre = cFiltre.lire() ?? 'ouverte'; remplir(); });
      remplir();
      void corps;
      return [
        C.blocDetails(t('equipe.recl.nouvelle'), [form.el], { ouvert: false }),
        C.carte({ id: 'carte-reclamations', titre: t('equipe.recl.liste'), enfants: [cFiltre.el, zone] }),
      ];
    },
  });
}

// =============================================================================
// Performance des membres et tâches manuelles
// =============================================================================
async function ecranPerformance(conteneur, ctx) {
  const vie = { actif: true };
  const cMois = C.champ({ nom: 'mois', libelle: t('equipe.perf.mois'), type: 'select', valeur: moisDe(ctx.today()), options: optionsMois(ctx.today()) });
  cMois.input.removeChild(cMois.input.firstElementChild); // pas de « Choisir » : un mois est toujours sélectionné
  cMois.input.value = moisDe(ctx.today());
  const zone = C.el('div', { class: 'pile', id: 'perf-zone' });

  const charger = async () => {
    const mois = cMois.lire() ?? moisDe(ctx.today());
    C.vider(zone).append(C.chargement());
    try {
      const d = await donnees();
      const lu = await d.chargements.chargerEquipe(mois);
      if (!vie.actif) return;
      const { du, au } = bornesMois(mois);
      const lignes = performanceMembres(lu, { du, au });
      const cartes = lignes.map((l) => C.carte({
        id: `perf-${l.membre}`, titre: nomEmploye(l.membre, lu.employes),
        enfants: [liste_kv(
          kv(t('equipe.perf.executes'), String(l.executes)),
          kv(t('equipe.perf.erreurs'), `${l.erreurs} (${pct(l.tauxErreurPct)})`),
          kv(t('equipe.perf.verifications'), String(l.verificationsFaites)),
          kv(t('equipe.perf.taches'), String(l.taches)),
          kv(t('equipe.perf.reclamations'), String(l.reclamations)))],
      }));
      C.vider(zone).append(...cartes, ...(ctx.estAdmin ? [sectionTaches(lu, mois, d, ctx, charger)] : []));   // append(null) écrirait « null »
    } catch (e) {
      if (!vie.actif) return;
      C.vider(zone).append(C.erreurLisible(e, { reessayer: charger }));
    }
  };
  cMois.input.addEventListener('change', charger);
  C.vider(conteneur).append(C.titreEcran(t('equipe.perf.titre'), { sousTitre: t('equipe.perf.sous_titre'), retour: '#/equipe' }),
    C.el('div', { class: 'pile' }, C.carte({ enfants: [cMois.el] }), zone));
  await charger();
  return () => { vie.actif = false; };
}

function sectionTaches(lu, mois, d, ctx, recharger) {
  const employes = lu.employes.length ? lu.employes.filter((e) => e.actif !== false) : EXECUTANTS.map((m) => ({ id: m, nom: C.libelleExecutant(m) }));
  const cEmp = C.champ({ nom: 'employeId', libelle: t('equipe.taches.membre'), type: 'select', requis: true, options: employes.map((e) => ({ valeur: e.id, libelle: e.nom })) });
  const cNb = C.champ({ nom: 'nombre', libelle: t('equipe.taches.nombre'), requis: true, inputmode: 'numeric' });
  const cDate = C.champ({ nom: 'date', libelle: t('equipe.taches.date'), type: 'date', requis: true, valeur: moisDe(ctx.today()) === mois ? ctx.today() : bornesMois(mois).du });
  const cNote = C.champ({ nom: 'note', libelle: t('equipe.taches.note'), longueurMax: 200 });
  const form = C.formulaire({
    id: 'form-taches', champs: [cEmp, cNb, cDate, cNote], libelleEnvoyer: t('equipe.taches.ajouter'),
    valider: (v) => {
      const e = [];
      if (v.nombre !== null && !/^\d{1,4}$/.test(String(v.nombre))) e.push({ champ: 'nombre', code: 'entier_attendu' });
      else if (v.nombre !== null && Number(v.nombre) < 1) e.push({ champ: 'nombre', code: 'positif_attendu', message: t('equipe.taches.au_moins_une') });
      if (v.date !== null && !estJour(v.date)) e.push({ champ: 'date', code: 'date_invalide' });
      return e;
    },
    onEnvoyer: async (v) => {
      await d.repos.tachesPerf.create({ employeId: v.employeId, date: v.date, nombre: Number(v.nombre), note: v.note ?? '' });
      ctx.toast(t('equipe.taches.ajoutee'), 'succes');
      await recharger();
    },
  });
  const lignes = lu.tachesPerf.slice().sort(parDateDesc).map((x) => C.ligneCliquable({
    id: `tache-${x.id}`, titre: `${nomEmploye(x.employeId, lu.employes)} · ${t('equipe.taches.n', { n: x.nombre })}`,
    detail: [formatDate(x.date), x.note].filter(Boolean).join(' — '),
    action: { libelle: t('equipe.taches.supprimer'), variante: 'discret',
      onClick: async () => {
        if (!(await ctx.confirmer(t('equipe.taches.supprimer_confirmer'), { danger: true, ok: t('equipe.taches.supprimer') }))) return;
        try { await d.repos.tachesPerf.remove(x.id); await recharger(); } catch (e) { ctx.toast(C.messageErreur(e), 'erreur'); }
      } },
  }));
  return C.carte({ id: 'carte-taches', titre: t('equipe.taches.titre'), sousTitre: t('equipe.taches.aide'),
    enfants: [C.liste(lignes, { vide: t('equipe.taches.vide') }), C.blocDetails(t('equipe.taches.ajouter'), [form.el])] });
}

// =============================================================================
// Paie (admin)
// =============================================================================
async function ecranPaie(conteneur, ctx) {
  const vie = { actif: true };
  const today = ctx.today();
  const cMois = C.champ({ nom: 'mois', libelle: t('equipe.perf.mois'), type: 'select', options: optionsMois(today) });
  cMois.input.removeChild(cMois.input.firstElementChild);
  cMois.input.value = moisDe(today);
  const zone = C.el('div', { class: 'pile', id: 'paie-zone' });

  const charger = async () => {
    const mois = cMois.lire() ?? moisDe(today);
    C.vider(zone).append(C.chargement());
    try {
      const d = await donnees();
      const lu = await d.chargements.chargerEquipe(mois);
      if (!vie.actif) return;
      C.vider(zone).append(...rendrePaie(lu, mois, d, ctx, charger));
    } catch (e) {
      if (!vie.actif) return;
      console.error(e);
      C.vider(zone).append(C.erreurLisible(e, { reessayer: charger }));
    }
  };
  cMois.input.addEventListener('change', charger);
  C.vider(conteneur).append(C.titreEcran(t('equipe.paie.titre'), { sousTitre: t('equipe.paie.sous_titre'), retour: '#/equipe' }),
    C.el('div', { class: 'pile' }, C.carte({ enfants: [cMois.el] }), zone));
  await charger();
  return () => { vie.actif = false; };
}

function ficheDe(e, mois, lu, primes, ctx) {
  const figee = lu.paieMois?.lignes?.[e.id];
  if (lu.paieMois) return figee ? ficheFigee(figee, lu.depenses) : null;
  const contrat = lu.contratsPaie.find((c) => c.id === e.id || c.employeId === e.id);
  return fichePaie({
    employeId: e.id, mois, salaireBaseDzd: contrat?.salaireBaseDzd ?? 0, primeEquipeDzd: primes.get(e.id)?.primeDzd ?? 0,
    depenses: lu.depenses, absences: lu.absences, avances: lu.avancesSalaire,
    avanceReporteeDzd: lu.paieMoisPrec?.lignes?.[e.id]?.avanceResteDzd ?? 0,
    declareCnas: lu.dossiersRh?.[e.id]?.declare === true,
    indemnitePanierDzd: contrat?.indemnitePanierDzd ?? 0,
    indemniteTransportDzd: contrat?.indemniteTransportDzd ?? 0,
  });
}

const TON_STATUT = { rien: 'neutre', non_paye: 'alerte', partiel: 'info', trop_paye: 'danger', solde: 'bon' };

function rendrePaie(lu, mois, d, ctx, recharger) {
  const figee = !!lu.paieMois;
  // Sans la situation CNAS des salariés, le net serait faux pour un salarié déclaré : on ne calcule rien (bouton Réessayer).
  if (!figee && !lu.dossiersRh) throw Object.assign(new Error('dossiers_illisibles'), { code: 'dossiers_illisibles' });
  const { du, au } = bornesMois(mois);
  const taches = tachesParEmploye(lu.operations, lu.tachesPerf, du, au);
  const primes = calculerPrimes({ employes: lu.employes, taches, primes: ctx.reglages.primes });
  // Option « primes évaluées utilisées pour la paie » (désactivée par défaut) : prime = prime finale du mois VALIDÉ,
  // 0 tant que le mois n'est pas validé (on ne paie jamais une prime non validée).
  const utiliseEval = reglageEvaluation(ctx.reglages).utiliserPourPaie === true;
  const evalPaie = utiliseEval ? primesPourPaie(lu.evaluationPrimes) : null;
  if (utiliseEval) for (const e of lu.employes) primes.set(e.id, { mode: 'evaluation', primeDzd: evalPaie?.get(e.id) ?? 0 });
  // Un employé archivé reste visible les mois où il a encore une paie, une retenue d'avance ou une absence.
  const aDuMois = (e) => lu.depenses.some((x) => x.employeId === e.id && x.periode === mois) || lu.absences.some((a) => a.employeId === e.id && String(a.date).slice(0, 7) === mois)
    || lu.avancesSalaire.some((a) => a.employeId === e.id && retenueAvance(a, mois) > 0);
  const employes = (figee ? lu.employes.filter((e) => lu.paieMois.lignes?.[e.id]) : lu.employes.filter((e) => e.actif !== false || aDuMois(e)));
  if (!employes.length) {
    return [C.etatVide({ titre: t('equipe.paie.vide'), texte: t('equipe.paie.vide_aide'), icone: 'equipe', action: { libelle: t('equipe.paie.aller_membres'), lien: '#/reglages/membres' } })];
  }
  const fiches = employes.map((e) => ({ e, f: ficheDe(e, mois, lu, primes, ctx) })).filter((x) => x.f);
  const totaux = fiches.reduce((a, { f }) => ({ net: a.net + f.netDzd, paye: a.paye + f.payeDzd, reste: a.reste + f.resteDzd }), { net: 0, paye: 0, reste: 0 });
  // Le reste d'avance non retenu n'est reporté que par une paie FIGÉE : sans elle, il serait perdu sans le dire.
  const precAFiger = !figee && !lu.paieMoisPrec && lu.avancesSalaire.some((a) => a.actif === true && a.debut < mois);
  const entete = C.carte({
    id: 'paie-resume', titre: libelleMois(mois),
    ton: figee ? undefined : 'alerte',
    enfants: [
      C.el('p', {}, C.badge(figee ? t('equipe.paie.figee_le', { date: formatDate(jourDe(lu.paieMois.figeLe)) }) : t('equipe.paie.en_cours'), figee ? 'bon' : 'alerte')),
      liste_kv(kv(t('equipe.paie.total_net'), dzd(totaux.net), 'paie-total-net'), kv(t('equipe.paie.total_paye'), dzd(totaux.paye), 'paie-total-paye'), kv(t('equipe.paie.total_reste'), dzd(totaux.reste), 'paie-total-reste')),
      figee
        ? C.bouton({ libelle: t('equipe.paie.rouvrir'), variante: 'secondaire', id: 'btn-rouvrir-paie', onClick: () => rouvrir(mois, d, ctx, recharger) })
        : C.bouton({ libelle: t('equipe.paie.figer'), variante: 'principal', id: 'btn-figer-paie', onClick: () => figer(mois, fiches.map((x) => x.f), d, ctx, recharger) }),
      figee ? null : C.el('p', { class: 'texte-discret', text: t('equipe.paie.figer_aide') }),
      precAFiger ? C.el('p', { id: 'paie-prec-non-figee', attrs: { role: 'alert' } },
        C.el('strong', { text: t('equipe.paie.prec_non_figee', { mois: libelleMois(decalerMois(mois, -1)) }) })) : null,
      utiliseEval && !figee ? C.el('p', { class: 'texte-discret', id: 'paie-source-eval',
        text: t(evalPaie ? 'equipe.paie.source_eval' : 'equipe.paie.source_eval_absente') }) : null,
    ],
  });
  // Lot 24 (D27) : projection minimale pour le compte assistant (net, payé, reste ; solde de congés), écrite par l'admin.
  // (bloc DANS la carte résumé : le nombre de cartes de l'écran Paie ne change pas)
  const projection = C.el('div', { class: 'pile', id: 'paie-assistant' },
    C.el('h3', { class: 'titre-section', text: t('avalider.paie.titre') }),
    C.el('p', { class: 'texte-discret', text: t('avalider.paie.aide') }),
    C.el('div', { class: 'actions-grille' },
      C.bouton({ libelle: t('avalider.paie.publier'), variante: 'secondaire', id: 'btn-paie-assistant', onClick: async () => {
        try {
          const api = await import('../data/propositions.js');
          const n = await api.publierProjectionPaie({ mois, fiches: fiches.map((x) => x.f), employes: lu.employes });
          ctx.toast(t('avalider.paie.publiee', { n }), 'succes');
        } catch (e) { console.error(e); ctx.toast(C.messageErreur(e), 'erreur'); }
      } }),
      C.bouton({ libelle: t('avalider.paie.retirer'), variante: 'discret', id: 'btn-paie-assistant-retirer', onClick: async () => {
        if (!(await ctx.confirmer(t('avalider.paie.retirer_confirmer'), { ok: t('avalider.paie.retirer') }))) return;
        try {
          const api = await import('../data/propositions.js');
          await api.retirerProjectionPaie();
          ctx.toast(t('avalider.paie.retiree'), 'succes');
        } catch (e) { console.error(e); ctx.toast(C.messageErreur(e), 'erreur'); }
      } })));
  // « Mon salaire, ma prime » : l'admin publie, chaque employé lit SEUL son document (règles Firestore).
  const pe = reglageEvaluation(ctx.reglages);
  const publierEmployes = C.el('div', { class: 'pile', id: 'paie-employes' },
    C.el('h3', { class: 'titre-section', text: t('mapaie.publier') }),
    C.el('p', { class: 'texte-discret', text: t('mapaie.publier_aide') }),
    C.bouton({ libelle: t('mapaie.publier'), variante: 'secondaire', id: 'btn-paie-employes', onClick: async () => {
      try {
        const api = await import('../data/paie-employe.js');
        const n = await api.publierPaieEmployes({ mois, fiches: fiches.map((x) => x.f), primes, minDzd: pe.primeMinDzd, maxDzd: pe.primeMaxDzd });
        ctx.toast(t('mapaie.publiee', { n }), 'succes');
      } catch (e) { console.error(e); ctx.toast(C.messageErreur(e), 'erreur'); }
    } }));
  entete.append(projection, publierEmployes);
  // Mise à jour automatique chez les employés : la paie est calculée ici, donc ce qu'ils voient suit sans clic (silencieux si échec).
  import('../data/paie-employe.js').then((M) => M.synchroniserPaieEmployes({ mois, fiches: fiches.map((x) => x.f), primes, minDzd: pe.primeMinDzd, maxDzd: pe.primeMaxDzd }))
    .catch((e) => console.warn('paie-employe', e));
  const cartes = fiches.map(({ e, f }) => carteFiche(e, f, mois, lu, d, ctx, recharger, figee));
  return [entete, ...cartes];
}

async function figer(mois, fiches, d, ctx, recharger) {
  if (!(await ctx.confirmer(t('equipe.paie.figer_confirmer', { mois: libelleMois(mois) }), { ok: t('equipe.paie.figer') }))) return;
  try { await d.metier.figerPaie(mois, fiches); ctx.toast(t('equipe.paie.figee_ok'), 'succes'); await recharger(); } catch (e) { ctx.toast(C.messageErreur(e), 'erreur'); }
}

async function rouvrir(mois, d, ctx, recharger) {
  const cMotif = C.champ({ nom: 'motif', libelle: t('equipe.paie.motif_rouvrir'), requis: true, longueurMax: 200 });
  const ok = await modaleFormulaire({ titre: t('equipe.paie.rouvrir'), champs: [cMotif], ok: t('equipe.paie.rouvrir'), intro: t('equipe.paie.rouvrir_aide'),
    enregistrer: (v) => d.metier.rouvrirPaie(mois, v.motif) });
  if (ok) { ctx.toast(t('equipe.paie.rouverte'), 'succes'); await recharger(); }
}

function carteFiche(e, f, mois, lu, d, ctx, recharger, figee) {
  const absences = lu.absences.filter((a) => a.employeId === e.id && String(a.date).slice(0, 7) === mois).sort((a, b) => a.date.localeCompare(b.date));
  const avances = lu.avancesSalaire.filter((a) => a.employeId === e.id && a.actif === true && !a.arretMois);
  const lignes = [
    kv(t('equipe.paie.base'), dzd(f.baseDzd)),
    kv(t('equipe.paie.prime_equipe'), dzd(f.primeEquipeDzd)),
    f.primesManuellesDzd ? kv(t('equipe.paie.primes_manuelles'), dzd(f.primesManuellesDzd)) : null,
    f.indemnitePanierDzd ? kv(t('bp.panier'), dzd(f.indemnitePanierDzd)) : null,
    f.indemniteTransportDzd ? kv(t('bp.transport'), dzd(f.indemniteTransportDzd)) : null,
    f.joursAbsence ? kv(t('equipe.paie.absences', { n: f.joursAbsence }), `− ${dzd(f.retenueAbsenceDzd)}`) : null,
    f.avanceReporteeDzd ? kv(t('equipe.paie.avance_reportee'), dzd(f.avanceReporteeDzd), `paie-avance-reportee-${e.id}`) : null,
    f.retenueAvancesDzd ? kv(t('equipe.paie.retenue_avances'), `− ${dzd(f.retenueAvancesDzd)}`) : null,
    f.avanceResteDzd ? kv(t('equipe.paie.avance_reste'), dzd(f.avanceResteDzd), `paie-avance-reste-${e.id}`) : null,
    kv(t('equipe.paie.brut'), dzd(f.brutDzd)),
    // Salarié déclaré : mêmes retenues légales que sur le bulletin (un seul salaire, mêmes chiffres partout).
    f.declareCnas ? kv(t('bp.cnas_salarie'), `− ${dzd(f.cnasDzd)}`, `paie-cnas-${e.id}`) : null,
    f.declareCnas ? kv(t('bp.irg'), `− ${dzd(f.irgDzd)}`, `paie-irg-${e.id}`) : null,
    kv(t('equipe.paie.net'), dzd(f.netDzd), `paie-net-${e.id}`),
    kv(t('equipe.paie.paye'), dzd(f.payeDzd), `paie-paye-${e.id}`),
    kv(t('equipe.paie.reste'), dzd(f.resteDzd), `paie-reste-${e.id}`),
  ];
  const actions = [
    C.bouton({ libelle: t('equipe.paie.payer'), variante: 'principal', id: `btn-payer-${e.id}`, onClick: () => payer(e, f, mois, d, ctx, recharger) }),
    figee ? null : C.bouton({ libelle: t('equipe.paie.avance'), variante: 'secondaire', id: `btn-avance-${e.id}`, onClick: () => avance(e, mois, d, ctx, recharger) }),
    figee ? null : C.bouton({ libelle: t('equipe.paie.absence'), variante: 'secondaire', id: `btn-absence-${e.id}`, onClick: () => absence(e, mois, d, ctx, recharger) }),
    // D51 : bulletin imprimable (A4) — admin seulement (cet écran l'est déjà) ; les chiffres sont ceux de la fiche ci-dessus
    C.bouton({ libelle: t('bp.bouton'), variante: 'secondaire', id: `btn-bulletin-${e.id}`, onClick: async () => {
      const [ui, rh] = await Promise.all([import('./bulletin-paie.js'), import('../data/rh.js')]);
      const [{ dossier, conges }, cachet] = await Promise.all([rh.lireDossierPourPaie(e.id), import('../data/cachet.js').then((M) => M.lireCachet())]);
      const pro = fichePro({ reglages: ctx.reglages, employe: e, dossier, soldeConges: soldeConges(dossier, conges, e.id, mois.slice(0, 4)) });
      ui.ouvrirBulletin(ctx, donneesBulletin({ fiche: f, employe: e, mois, depenses: lu.depenses, reglages: ctx.reglages, poste: dossier?.poste ?? '', pro, cachet }));
    } }),
  ];
  const details = [];
  if (absences.length) {
    details.push(C.blocDetails(t('equipe.paie.absences_liste', { n: absences.length }), [C.liste(absences.map((a) => C.ligneCliquable({
      id: `absence-${a.id}`, titre: formatDate(a.date), detail: [a.motif, t(a.justifiee ? 'equipe.paie.justifiee' : 'equipe.paie.non_justifiee')].filter(Boolean).join(' — '),
      onClick: figee ? null : () => gererAbsence(a, d, ctx, recharger),
    })))]));
  }
  const paiements = paiementsEmploye(lu.depenses, e.id, mois);
  if (paiements.length) {
    details.push(C.blocDetails(t('bp.paiements_liste', { n: paiements.length }), [C.liste(paiements.map((p) => C.ligneCliquable({
      id: `paiement-${p.id}`, titre: `${t(`categorie.${p.categorie}`)} — ${dzd(p.montantDzd)}`, detail: [formatDate(p.date), p.caisse ? t(`caisse.${p.caisse}`) : null].filter(Boolean).join(' · '),
      action: { libelle: t('bp.recu_bouton'), onClick: async () => {
        const [ui, rh, cachet] = await Promise.all([import('./bulletin-paie.js'), import('../data/rh.js'), import('../data/cachet.js').then((M) => M.lireCachet())]);
        const dep = lu.depenses.find((x) => x.id === p.id);
        const bon = C.bouton({ libelle: t('bon.bouton'), variante: 'secondaire', plein: true, id: 'btn-doc-bon', onClick: () => ui.ouvrirBonPaiement(ctx, donneesBonPaiement({ depense: dep, employe: e, reglages: ctx.reglages, cachet })) });
        ui.ouvrirRecuPaie(ctx, donneesRecuPaie({ depense: dep, employe: e, reglages: ctx.reglages, poste: await rh.lirePoste(e.id), cachet }), { boutonsExtra: [bon] });
      } },
    })))]));
  }
  if (avances.length) {
    details.push(C.blocDetails(t('equipe.paie.avances_liste', { n: avances.length }), [C.liste(avances.map((a) => C.ligneCliquable({
      id: `avance-${a.id}`, titre: dzd(a.montantDzd), detail: t('equipe.paie.avance_detail', { mois: a.mois, debut: libelleMois(a.debut), retenue: dzd(retenueAvance(a, mois)) }),
      onClick: figee ? null : () => arreterAvance(a, d, ctx, recharger),
    })))]));
  }
  return C.carte({
    id: `paie-${e.id}`, titre: e.nom || C.libelleExecutant(e.id),
    enfants: [C.el('p', {}, C.badge(t(`equipe.paie.statut.${f.statut}`), TON_STATUT[f.statut])), liste_kv(...lignes), C.el('div', { class: 'pile' }, actions), ...details],
  });
}

async function payer(e, f, mois, d, ctx, recharger) {
  const cCat = C.champ({ nom: 'categorie', libelle: t('equipe.paie.categorie'), type: 'select', requis: true, valeur: 'salaire',
    options: ['salaire', 'acompte', 'prime'].map((c) => ({ valeur: c, libelle: t(`categorie.${c}`) })) });
  const cMontant = C.champ({ nom: 'montantDzd', libelle: t('equipe.paie.montant'), requis: true, inputmode: 'numeric', valeur: f.resteDzd > 0 ? f.resteDzd : '' });
  const cCaisse = C.champ({ nom: 'caisse', libelle: t('equipe.paie.caisse'), type: 'select', requis: true, valeur: 'liquide',
    options: ['liquide', 'baridimob'].map((c) => ({ valeur: c, libelle: t(`caisse.${c}`) })) });
  const cDate = C.champ({ nom: 'date', libelle: t('equipe.paie.date'), type: 'date', requis: true, valeur: ctx.today() });
  const ok = await modaleFormulaire({
    titre: t('equipe.paie.payer_titre', { nom: e.nom || C.libelleExecutant(e.id) }), champs: [cCat, cMontant, cCaisse, cDate], ok: t('equipe.paie.payer'),
    valider: (v) => {
      const err = [];
      const m = lireDzd(String(v.montantDzd ?? ''));
      if (m === null) err.push({ champ: 'montantDzd', code: 'montant_invalide' }); else if (m <= 0) err.push({ champ: 'montantDzd', code: 'positif_attendu' });
      if (!estJour(v.date)) err.push({ champ: 'date', code: 'date_invalide' });
      return err;
    },
    enregistrer: async (v) => {
      const montantDzd = lireDzd(String(v.montantDzd));
      // « Déjà payé » est RELU au moment de payer : un autre écran (ou appareil) a pu payer depuis l'ouverture.
      const frais = await d.repos.depenses.list({ where: [['periode', '==', mois]] });
      const paye = totalPaye(frais, e.id, mois);
      if (avertissementPaiement({ ...f, payeDzd: paye }, montantDzd, v.categorie) === 'depassement') {
        if (!(await ctx.confirmer(t('equipe.paie.depassement', { net: dzd(f.netDzd), paye: dzd(paye) }), { danger: true, ok: t('equipe.paie.payer') }))) throw Object.assign(new Error('annule'), { code: 'annule', details: {} });
      }
      await d.metier.payerSalaire({ employeId: e.id, periode: mois, categorie: v.categorie, montantDzd, caisse: v.caisse, date: v.date, libelle: `${t(`categorie.${v.categorie}`)} ${mois}` });
    },
  });
  if (ok) { ctx.toast(t('equipe.paie.paye_ok'), 'succes'); await recharger(); }
}

async function avance(e, mois, d, ctx, recharger) {
  const cMontant = C.champ({ nom: 'montantDzd', libelle: t('equipe.paie.montant'), requis: true, inputmode: 'numeric' });
  const cMois = C.champ({ nom: 'mois', libelle: t('equipe.paie.avance_mois'), aide: t('equipe.paie.avance_mois_aide'), requis: true, inputmode: 'numeric', valeur: '1' });
  const cDebut = C.champ({ nom: 'debut', libelle: t('equipe.paie.avance_debut'), type: 'select', requis: true, valeur: mois,
    options: [0, 1, 2, 3].map((i) => decalerMois(mois, i)).map((m) => ({ valeur: m, libelle: libelleMois(m) })) });
  const cCaisse = C.champ({ nom: 'caisse', libelle: t('equipe.paie.caisse'), type: 'select', requis: true, valeur: 'liquide',
    options: ['liquide', 'baridimob'].map((c) => ({ valeur: c, libelle: t(`caisse.${c}`) })) });
  const ok = await modaleFormulaire({
    titre: t('equipe.paie.avance_titre', { nom: e.nom || C.libelleExecutant(e.id) }), champs: [cMontant, cMois, cDebut, cCaisse], ok: t('equipe.paie.avance_ok_bouton'),
    valider: (v) => {
      const err = [];
      const m = lireDzd(String(v.montantDzd ?? ''));
      if (m === null) err.push({ champ: 'montantDzd', code: 'montant_invalide' }); else if (m <= 0) err.push({ champ: 'montantDzd', code: 'positif_attendu' });
      const n = /^\d{1,2}$/.test(String(v.mois ?? '')) ? Number(v.mois) : NaN;
      if (!(n >= 1 && n <= 24)) err.push({ champ: 'mois', code: 'valeur_inconnue' });
      return err;
    },
    enregistrer: (v) => d.metier.creerAvance({ employeId: e.id, montantDzd: lireDzd(String(v.montantDzd)), mois: Number(v.mois), debut: v.debut, caisse: v.caisse, date: ctx.today() }),
  });
  if (ok) { ctx.toast(t('equipe.paie.avance_cree'), 'succes'); await recharger(); }
}

async function absence(e, mois, d, ctx, recharger) {
  const cDate = C.champ({ nom: 'date', libelle: t('equipe.paie.absence_date'), type: 'date', requis: true, valeur: moisDe(ctx.today()) === mois ? ctx.today() : bornesMois(mois).du });
  const cJust = C.champ({ nom: 'justifiee', libelle: t('equipe.paie.absence_justifiee'), type: 'select', requis: true, valeur: 'non',
    options: [{ valeur: 'non', libelle: t('bouton.non') }, { valeur: 'oui', libelle: t('bouton.oui') }] });
  const cMotif = C.champ({ nom: 'motif', libelle: t('equipe.paie.absence_motif'), longueurMax: 200 });
  const ok = await modaleFormulaire({
    titre: t('equipe.paie.absence_titre', { nom: e.nom || C.libelleExecutant(e.id) }), champs: [cDate, cJust, cMotif], ok: t('bouton.enregistrer'),
    valider: (v) => (estJour(v.date) ? [] : [{ champ: 'date', code: 'date_invalide' }]),
    enregistrer: async (v) => {
      if (v.date > ctx.today() && !(await ctx.confirmer(t('equipe.paie.absence_future', { date: formatDate(v.date) })))) {
        throw Object.assign(new Error('annule'), { code: 'annule' });
      }
      const id = `${e.id}_${v.date}`;
      // Ressaisir un jour écrasait l'absence sans le dire, donc la retenue sur salaire changeait en silence.
      if (await d.repos.absences.get(id)) {
        cDate.erreur(t('equipe.paie.absence_existe'));
        throw Object.assign(new Error('absence_existe'), { code: 'annule' }); // la fenêtre reste ouverte, message déjà affiché
      }
      await d.repos.absences.create({ employeId: e.id, date: v.date, justifiee: v.justifiee === 'oui', motif: v.motif ?? '' }, { id });
    },
  });
  if (ok) { ctx.toast(t('equipe.paie.absence_ok'), 'succes'); await recharger(); }
}

async function gererAbsence(a, d, ctx, recharger) {
  const choix = await C.ouvrirModale({
    titre: t('equipe.paie.absence_gerer', { date: formatDate(a.date) }),
    contenu: C.el('p', { class: 'modale-texte', text: t(a.justifiee ? 'equipe.paie.justifiee' : 'equipe.paie.non_justifiee') }),
    boutons: [
      { libelle: t(a.justifiee ? 'equipe.paie.marquer_non_justifiee' : 'equipe.paie.marquer_justifiee'), valeur: 'bascule', variante: 'principal' },
      { libelle: t('equipe.paie.absence_supprimer'), valeur: 'supprime', variante: 'danger' },
      { libelle: t('bouton.fermer'), valeur: null, variante: 'discret' },
    ],
  });
  try {
    if (choix === 'bascule') await d.repos.absences.update(a.id, { justifiee: !a.justifiee });
    else if (choix === 'supprime') await d.repos.absences.remove(a.id);
    else return;
    await recharger();
  } catch (e) { ctx.toast(C.messageErreur(e), 'erreur'); }
}

async function arreterAvance(a, d, ctx, recharger) {
  if (!(await ctx.confirmer(t('equipe.paie.avance_arreter_confirmer'), { danger: true, ok: t('equipe.paie.avance_arreter') }))) return;
  try { await d.repos.avancesSalaire.update(a.id, { arretMois: moisDe(ctx.today()) }); await recharger(); } catch (e) { ctx.toast(C.messageErreur(e), 'erreur'); }
}

// =============================================================================
// Primes (admin)
// =============================================================================
async function ecranPrimes(conteneur, ctx) {
  const vie = { actif: true };
  const today = ctx.today();
  const primesReglage = ctx.reglages.primes;
  const mode = primesReglage.mode === 'classique' ? 'classique' : 'equipe';
  const cMois = C.champ({ nom: 'mois', libelle: t('equipe.perf.mois'), type: 'select', options: optionsMois(today) });
  cMois.input.removeChild(cMois.input.firstElementChild);
  cMois.input.value = moisDe(today);
  const zone = C.el('div', { class: 'pile', id: 'primes-zone' });

  const charger = async () => {
    const mois = cMois.lire() ?? moisDe(today);
    C.vider(zone).append(C.chargement());
    try {
      const d = await donnees();
      const lu = await d.chargements.chargerEquipe(mois);
      if (!vie.actif) return;
      const { du, au } = bornesMois(mois);
      const taches = tachesParEmploye(lu.operations, lu.tachesPerf, du, au);
      const primes = calculerPrimes({ employes: lu.employes, taches, primes: primesReglage });
      const employes = lu.employes.filter((e) => e.actif !== false);
      let total = 0;
      const lignes = employes.map((e) => {
        const p = primes.get(e.id);
        total += p?.primeDzd ?? 0;
        const detail = mode === 'equipe'
          ? t('equipe.primes.detail_equipe', { own: p?.own ?? 0, points: p?.points ?? 0, role: t(`equipe.primes.role.${p?.role ?? 'seul'}`), pct: p?.pct === null || p?.pct === undefined ? '—' : pct(p.pct) })
          : t('equipe.primes.detail_classique', { own: p?.own ?? 0, gain: dzd(p?.gainDzd ?? 0), perf: dzd(p?.primePerfDzd ?? 0), encadrement: dzd(p?.encadrementDzd ?? 0) });
        return C.ligneCliquable({ id: `prime-${e.id}`, titre: `${e.nom || C.libelleExecutant(e.id)} — ${dzd(p?.primeDzd ?? 0)}`, detail, ton: (p?.primeDzd ?? 0) > 0 ? 'bon' : 'neutre' });
      });
      // Si la paie utilise les primes ÉVALUÉES, les montants de cet écran ne sont pas ceux qui seront payés : on le dit.
      const autreSource = reglageEvaluation(ctx.reglages).utiliserPourPaie === true;
      C.vider(zone).append(...[
        autreSource ? C.carte({ id: 'primes-non-payees', ton: 'alerte', enfants: [C.el('p', { attrs: { role: 'alert' }, text: t('equipe.primes.non_payees') }),
          C.lienBouton({ libelle: t('equipe.primes.voir_evaluation'), lien: '#/equipe/evaluation', variante: 'secondaire' })] }) : null,
        C.el('div', { class: 'col-pc' },
        C.carte({ id: 'primes-mode', titre: t('equipe.primes.mode'),
          enfants: [C.el('p', {}, C.badge(t(`equipe.primes.mode.${mode}`), 'info')), C.el('p', { class: 'texte-discret', text: t(`equipe.primes.mode_aide.${mode}`) }),
            C.lienBouton({ libelle: t('equipe.primes.changer'), lien: '#/reglages/primes', variante: 'discret' }),
            C.lienBouton({ libelle: t('equipe.primes.voir_evaluation'), lien: '#/equipe/evaluation', variante: 'secondaire', id: 'lien-evaluation' })] }),
        C.carte({ id: 'primes-liste', titre: libelleMois(mois),
          enfants: [C.liste(lignes, { vide: t('equipe.paie.vide'), etiquette: t('equipe.primes.titre') }), liste_kv(kv(t('equipe.primes.total'), dzd(total), 'primes-total'))] })),
      C.el('div', { class: 'col-pc' }, simulateur(primesReglage, mode, lu.employes.filter((e) => e.actif !== false).length))].filter(Boolean));
    } catch (e) {
      if (!vie.actif) return;
      console.error(e);
      C.vider(zone).append(C.erreurLisible(e, { reessayer: charger }));
    }
  };
  cMois.input.addEventListener('change', charger);
  C.vider(conteneur).append(C.titreEcran(t('equipe.primes.titre'), { sousTitre: t('equipe.primes.sous_titre'), retour: '#/equipe' }),
    C.el('div', { class: 'pile' }, C.carte({ enfants: [cMois.el] }), zone));
  await charger();
  return () => { vie.actif = false; };
}

function simulateur(primes, mode, nbEmployes) {
  const sortie = C.el('div', { id: 'simu-sortie', class: 'pile', attrs: { role: 'status' }, aria: { live: 'polite' } });
  const entier = (v) => (v !== null && /^\d{1,7}$/.test(String(v)) ? Number(v) : null);
  let champs;
  let calculer;
  if (mode === 'equipe') {
    const cPoints = C.champ({ nom: 'points', libelle: t('equipe.simu.points'), inputmode: 'numeric', valeur: '250' });
    const cMembres = C.champ({ nom: 'membres', libelle: t('equipe.simu.membres'), inputmode: 'numeric', valeur: String(Math.max(0, nbEmployes - 1) || 2) });
    const cPct = C.champ({ nom: 'pct', libelle: t('equipe.simu.pct'), aide: t('equipe.simu.pct_aide'), inputmode: 'decimal', valeur: String(Math.round((primes.pctMin + primes.pctMax) / 2)) });
    champs = [cPoints, cMembres, cPct];
    calculer = () => {
      const p = entier(cPoints.lire()); const n = entier(cMembres.lire());
      const x = cPct.lire() === null ? null : Number(String(cPct.lire()).replace(',', '.'));
      if (p === null || n === null || x === null || !Number.isFinite(x)) return [C.el('p', { class: 'texte-discret', text: t('equipe.simu.saisir') })];
      const r = simulation(p, n, x, primes.bareme);
      return [liste_kv(kv(t('equipe.simu.prime_chef'), dzd(r.primeChef), 'simu-chef'), kv(t('equipe.simu.prime_membre'), dzd(r.primeMembre), 'simu-membre'), kv(t('equipe.simu.cout'), dzd(r.coutTotal), 'simu-cout'))];
    };
  } else {
    const cTaches = C.champ({ nom: 'taches', libelle: t('equipe.simu.taches'), inputmode: 'numeric', valeur: '150' });
    champs = [cTaches];
    calculer = () => {
      const n = entier(cTaches.lire());
      if (n === null) return [C.el('p', { class: 'texte-discret', text: t('equipe.simu.saisir') })];
      const r = primeClassique(n, { tarifTacheDzd: primes.classique.tarifTacheDzd, bareme: primes.classique.bareme });
      return [liste_kv(kv(t('equipe.simu.gain'), dzd(r.gainDzd), 'simu-gain'), kv(t('equipe.simu.prime'), dzd(r.primeDzd), 'simu-prime'))];
    };
  }
  const maj = () => C.vider(sortie).append(...calculer());
  for (const c of champs) c.input.addEventListener('input', maj);
  maj();
  return C.carte({ id: 'primes-simulateur', titre: t('equipe.simu.titre'), sousTitre: t(`equipe.simu.aide.${mode}`), enfants: [C.el('div', { class: 'formulaire' }, champs.map((c) => c.el)), sortie] });
}
