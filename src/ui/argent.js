// =============================================================================
// src/ui/argent.js — Écran 3 « Argent » (question : « Où en est mon argent ? »).
//
// Sous-routes (ctx.route.sous) :
//   #/argent/recus      Reçu      : encaissements du jour et du mois, ajout, annulation
//   #/argent/depenses   Dépensé   : dépenses par catégorie, ajout rapide, charges fixes, paie liée
//   #/argent/dollars    Dollars   : achats USD (contrôle du taux), taux moyen, stock          (admin)
//   #/argent/caisses    Caisses   : comptage + écart, ajustement, transfert, verrou, départ   (admin)
//   #/argent/resultat   Résultat du mois : CA, coût, dépenses, résultat net, rentabilité     (admin)
//   « Détails » replié (Caisses) : livre de caisse et journal.
//
// Rôles : l'admin voit les 3 soldes de caisses en haut de chaque onglet et les 5 onglets. L'équipe n'a
// que Reçu et Dépensé (hors paie), sans soldes, sans annulation, sans charges fixes (docs §4.2).
// Équipe (décision D21, ARCHITECTURE §4.2) : « Reçu » devient « Mon encaissé » (seulement SES encaissements,
// createdBy = son uid, par période et par mode) et « Dépensé » ne montre que SES dépenses ; aucun total global.
// ATTENTION : c'est un masquage d'écran ; firestore.rules laisse encore l'équipe lire toute la collection
// (nécessaire aux dettes clients, à l'accueil et aux fiches) — voir D21 pour le risque restant.
//
// Données : src/data/chargements.js (lectures) ; écritures d'argent : src/data/metier.js uniquement.
// Exception documentée : les charges fixes (réglage, pas un mouvement d'argent) passent par
// repos.chargesFixes faute de fonction dédiée dans metier.js.
// Textes : src/i18n/fr.argent.js / ar.argent.js (clés « argent. »).
// =============================================================================
import { estDepenseCompte } from '../core/nos-comptes.js';
import * as C from './composants.js';
import { noteAffichable } from '../core/text.js';
import { champClient } from './recherche-client.js';
import { t, aCle, formatDate, formatHeure } from '../i18n/index.js';
import { formatDzd, formatUsd, formatTaux, lireDzd, lireUsdCents, lireTaux, usdCentsVersDzd } from '../core/money.js';
import { CAISSES, CAISSES_DZD, CATEGORIES, CATEGORIES_PAIE, MAX_DZD, MAX_USD_CENTS, TAUX_LIMITES, TAUX_PLAUSIBLE } from '../core/constants.js';
import {
  lignesCaisse, ouvertureDepuisReglages, soldes as calculerSoldes, livre, ecartComptage, alertesCaisses, valeurTotaleDzd,
} from '../core/ledger.js';
import { totalParCategorie, valeurDepenseUsdt, budgetsCategories } from '../core/expenses.js';
import { doublonEncaissement, controleEncaissement } from '../core/debts.js';
import { resultatPeriode, rentabiliteParGroupe, beneficesEncaisseEtAvecDettes, creancesFinPeriode } from '../core/resultat.js';
import { tauxActuel, tauxMoyen, controleTaux, avertissementsAchat, totalDzdAchat } from '../core/usd-purchases.js';
import { moisDe, bornesMois, decalerMois, estJour, jourDe, ajouterJours } from '../core/dates.js';
import { nouvelId } from '../core/ids.js';
import { PERIODES_ENCAISSE, bornesPeriodeEncaisse, debutChargementEncaisse, encaissementsDe, monEncaisse } from '../core/mon-encaisse.js';
import { listePaginee, listeCurseur } from './pagination.js';
import { creerPaginateur, comparerRecentsDabord } from '../core/pagination-curseur.js';
import { feter } from './fete.js';

const ONGLETS_ADMIN = ['recus', 'depenses', 'dollars', 'caisses', 'resultat'];
const ONGLETS_EQUIPE = ['recus', 'depenses'];
const ALIAS = { 'dollars-achat': 'dollars', ajustement: 'caisses' };

// -----------------------------------------------------------------------------
// Aides : formats et lecture des montants saisis
// -----------------------------------------------------------------------------
const iso = C.isoler;
const fmt = (caisse, v) => (caisse === 'usdt' ? formatUsd(v) : formatDzd(v));
const libCaisse = (c) => t(`caisse.${c}`);
const libCategorie = (c) => (aCle(`categorie.${c}`) ? t(`categorie.${c}`) : c);
const optionsCaisses = (liste) => liste.map((c) => ({ valeur: c, libelle: libCaisse(c) }));
const vide = (v) => v === null || v === undefined || String(v).trim() === '';

/** Montant en dinars saisi : {v} ou {code}. `signe` autorise un montant négatif (ajustement). */
function lectureDzd(txt, { signe = false } = {}) {
  if (vide(txt)) return { code: 'requis' };
  const s = String(txt);
  const v = lireDzd(s, { negatif: signe });
  if (v === null) return { code: /^\s*-/.test(s) ? 'positif_attendu' : 'montant_invalide' };
  if (v === 0) return { code: signe ? 'montant_invalide' : 'positif_attendu' };
  if (Math.abs(v) > MAX_DZD) return { code: 'trop_grand' };
  return { v };
}

/** Montant en dollars saisi (centimes) : {v} ou {code}. */
function lectureUsd(txt, { signe = false } = {}) {
  if (vide(txt)) return { code: 'requis' };
  let s = String(txt).trim();
  let neg = false;
  if (signe && s.startsWith('-')) { neg = true; s = s.slice(1).trim(); }
  const v = lireUsdCents(s);
  if (v === null) return { code: /^\s*-/.test(s) ? 'positif_attendu' : 'montant_invalide' };
  if (v === 0) return { code: signe ? 'montant_invalide' : 'positif_attendu' };
  if (v > MAX_USD_CENTS) return { code: 'trop_grand' };
  return { v: neg ? -v : v };
}

function lectureDate(txt, ctx, depuis) {
  if (vide(txt)) return { code: 'requis' };
  if (!estJour(txt)) return { code: 'date_invalide' };
  if (txt > ctx.today()) return { code: 'date_future' };
  if (depuis && txt < depuis) return { code: 'date_verrouillee' };
  return { v: txt };
}

function pousser(erreurs, champ, r) {
  if (r.code) erreurs.push({ champ, code: r.code });
  return r.v;
}

const champMontant = (nom, libelle, o = {}) => C.champ({
  nom, libelle, inputmode: 'decimal', autocomplete: 'off', requis: !!o.requis, aide: o.aide, placeholder: o.placeholder, valeur: o.valeur ?? '',
});

// -----------------------------------------------------------------------------
// Aide : bouton + formulaire repliable (l'action principale d'un onglet)
// -----------------------------------------------------------------------------
function panneau({ libelle, id, enfants }) {
  const zone = C.el('div', { class: 'pile', hidden: true, id: id ? `${id}-zone` : null }, enfants);
  const bascule = () => {
    zone.hidden = !zone.hidden;
    if (!zone.hidden) zone.querySelector('input:not([type="hidden"]), select, textarea')?.focus();
  };
  const b = C.bouton({ libelle, icone: 'plus', taille: 'geant', plein: true, id, onClick: bascule });
  return { el: C.el('section', { class: 'section pile' }, b, zone), fermer: () => { zone.hidden = true; }, ouvrir: () => { zone.hidden = false; } };
}

// -----------------------------------------------------------------------------
// Écran
// -----------------------------------------------------------------------------
export async function afficher(conteneur, ctx) {
  // Suivi des paiements et des frais (lecture seule) : sous-écrans dans src/ui/suivi-argent.js.
  if (ctx.route?.sous === 'paiements' || ctx.route?.sous === 'frais') return (await import('./suivi-argent.js')).afficher(conteneur, ctx);
  let actif = true;
  let reglages = ctx.reglages;
  const admin = !!ctx.estAdmin;
  const onglets = admin ? ONGLETS_ADMIN : ONGLETS_EQUIPE;
  const brut = ALIAS[ctx.route?.sous] ?? ctx.route?.sous ?? 'recus';
  const sous = ONGLETS_ADMIN.includes(brut) ? brut : 'recus';
  const moisCourant = moisDe(ctx.today());
  let moisResultat = moisCourant;
  let modules = null;

  const entete = (recharger) => C.titreEcran(t('menu.argent'), {
    sousTitre: t('argent.question'),
    actions: [
      C.lienBouton({ libelle: t('suivi.bouton_paiements'), lien: '#/argent/paiements', variante: 'secondaire', id: 'lien-suivi-paiements' }),
      admin ? C.lienBouton({ libelle: t('suivi.bouton_frais'), lien: '#/argent/frais', variante: 'secondaire', id: 'lien-suivi-frais' }) : null,
      admin ? C.lienBouton({ libelle: t('cm.lien'), lien: '#/cloture', variante: 'secondaire', id: 'lien-cloture' }) : null,   // LOT4
      C.bouton({ libelle: t('bouton.actualiser'), variante: 'discret', icone: 'rafraichir', onClick: recharger, id: 'btn-actualiser' })].filter(Boolean),
  });

  const charger = async () => {
    if (!actif) return;
    if (!onglets.includes(sous)) {
      C.vider(conteneur).append(entete(charger), C.etatVide({ titre: t('commun.reserve_titre'), texte: t('commun.reserve_texte'), icone: 'cadenas',
        action: { libelle: t('bouton.retour'), lien: '#/argent/recus' } }));
      return;
    }
    C.vider(conteneur).append(entete(charger), navOnglets(onglets, sous), C.chargement());
    try {
      if (!modules) {
        const [chargements, metier, repo, pc] = await Promise.all([import('../data/chargements.js'), import('../data/metier.js'), import('../data/repo.js'),
          import('../data/pagination-curseur.js')]);
        modules = { ...chargements, metier, repos: repo.repos, fluxFirestore: pc.fluxFirestore, totaux: pc.totaux };
      }
      const uid = ctx.session?.uid ?? null;
      const d = await lireDonnees(modules, { admin, sous, reglages, moisCourant, moisResultat, uid, today: ctx.today() });
      if (!actif) return;
      const R = { ctx, admin, uid, d, m: modules.metier, repos: modules.repos, reglages, today: ctx.today(), moisCourant, moisResultat, recharger: charger };
      const corps = [entete(charger), navOnglets(onglets, sous)];
      if (admin) corps.push(...bandeauCaisses(R));
      corps.push(rendreOnglet(sous, R, {
        majReglages: (r) => { reglages = r ?? reglages; },
        changerMois: (m) => { moisResultat = m; return charger(); },
      }));
      C.vider(conteneur).append(...corps.filter(Boolean));
    } catch (e) {
      if (!actif) return;
      C.vider(conteneur).append(entete(charger), navOnglets(onglets, sous), C.erreurLisible(e, { reessayer: charger }));
    }
  };
  await charger();
  return () => { actif = false; };
}

export const rendre = afficher;

function navOnglets(onglets, actif) {
  return C.el('nav', { class: 'section', aria: { label: t('argent.onglets') },
    attrs: { style: 'display:grid;grid-template-columns:repeat(auto-fit,minmax(112px,1fr));gap:8px' } },
  onglets.map((o) => {
    const a = C.lienBouton({ libelle: t(`argent.onglet.${o}`), lien: `#/argent/${o}`, variante: o === actif ? 'principal' : 'secondaire', plein: true, id: `onglet-${o}` });
    if (o === actif) a.setAttribute('aria-current', 'page');
    return a;
  }));
}

async function lireDonnees(M, { admin, sous, reglages, moisCourant, moisResultat, uid, today }) {
  const d = {};
  const taches = [];
  const bm = bornesMois(moisCourant);
  if (admin) taches.push(M.chargerCaisses(reglages).then((x) => { d.caisses = x; }));
  if (sous === 'recus' && admin) {
    // Lot 15 : la liste des reçus du mois se lit 8 par 8 (curseur) ; les totaux du jour et du mois sont calculés
    // par le serveur (sum/count), sans télécharger les reçus.
    const entre = [['date', '>=', bm.du], ['date', '<=', bm.au]];
    const p = creerPaginateur({ comparer: null, flux: M.fluxFirestore('encaissements',
      { where: entre, orderBy: [['date', 'desc'], ['createdAt', 'desc']], repli: { where: entre, trier: (l) => [...l].sort(comparerRecentsDabord) } }) });
    d.recus = p;
    taches.push(p.suivante().then(() => { if (p.erreur) throw p.erreur; }));
    taches.push(Promise.all([
      M.totaux('encaissements', [['date', '==', today]], { sommes: ['montantDzd'] }),
      M.totaux('encaissements', entre, { sommes: ['montantDzd'] }),
    ]).then(([jour, mois]) => { d.totauxRecus = { jour, mois }; }));
  }
  if (sous === 'recus' && !admin) {
    // Équipe : seulement SES encaissements (createdBy), depuis le début de semaine ou de mois (requête par date
    // existante, sans nouvel index) ; ceux des autres ne sont jamais gardés en mémoire de l'écran.
    taches.push(M.repos.encaissements.list({ where: [['date', '>=', debutChargementEncaisse(today)]] })
      .then((x) => { d.periode = { encaissements: encaissementsDe(x, uid) }; }));
    // Remboursements (déduits de « Mon encaissé ») : un échec de lecture est signalé à l'écran, jamais avalé en silence.
    if (!admin) taches.push(M.repos.remboursements.list({ where: [['date', '>=', debutChargementEncaisse(today)]] })
      .then((x) => { d.remboursements = x; }, () => { d.remboursements = null; }));
  }
  if (sous === 'depenses') {
    // Dépenses du mois seulement (catégories, budgets et paie ont besoin du mois entier ; pages numérotées).
    taches.push(M.repos.depenses.list({ where: [['date', '>=', bm.du], ['date', '<=', bm.au]] }).then((x) => {
      d.periode = { depenses: admin ? x : x.filter((dep) => dep && dep.createdBy === uid) };
    }));
    if (admin) taches.push(M.repos.chargesFixes.list().then((x) => { d.chargesFixes = x; }));
  }
  if (sous === 'resultat') {
    const r = bornesMois(moisResultat);
    taches.push(Promise.all([M.chargerPeriode(r.du, r.au), M.repos.remboursements.list({ where: [['date', '>=', r.du], ['date', '<=', r.au]] })])
      .then(([x, remboursements]) => { d.periode = { ...x, remboursements }; }));
    taches.push(M.repos.comptesPub.list().then((x) => { d.comptesPub = x; }, () => { d.comptesPub = []; }));
    // Lot 35 : créances à la fin du mois pour « Bénéfice avec dettes » ; illisible → on l'écrit sans bloquer l'écran.
    taches.push(M.chargerCreancesFin(r.au, today).then((x) => { d.creancesBase = x; }, () => { d.creancesBase = null; }));
  }
  if (sous === 'caisses') {
    // >>> LOT 5 : les entrées « valeurs » ont leur propre écran (Réglages › Journal des modifications)
    taches.push(M.repos.journal.list({ orderBy: [['ts', 'desc']], limit: 80 }).then((x) => { d.journal = x.filter((j) => j.action !== 'valeurs').slice(0, 25); }));
    // <<< LOT 5
  }
  await Promise.all(taches);
  return d;
}

function rendreOnglet(sous, R, actions) {
  switch (sous) {
    case 'depenses': return ongletDepenses(R);
    case 'dollars': return ongletDollars(R);
    case 'caisses': return ongletCaisses(R, actions);
    case 'resultat': return ongletResultat(R, actions);
    default: return ongletRecus(R);
  }
}

// -----------------------------------------------------------------------------
// Bandeau des caisses (admin) : 3 soldes en gros, total, alertes
// -----------------------------------------------------------------------------
function calculCaisses(R) {
  const depuis = R.reglages?.caisses?.depuis ?? null;
  const lignes = lignesCaisse(R.d.caisses ?? {}, { depuis });
  const ouverture = ouvertureDepuisReglages(R.reglages?.caisses);
  const soldes = calculerSoldes(ouverture, lignes);
  const taux = tauxActuel(R.d.caisses?.achatsUsd ?? [], R.reglages?.tauxAchat ?? 255);
  return { depuis, lignes, ouverture, soldes, taux };
}

function bandeauCaisses(R) {
  const { soldes, taux, depuis } = calculCaisses(R);
  R.calc = { soldes, taux, depuis };
  let total = null;
  try { total = valeurTotaleDzd(soldes, taux); } catch { total = null; }
  const tuiles = CAISSES.map((c) => C.grosChiffre({
    id: `caisse-${c}`, libelle: libCaisse(c), valeur: fmt(c, soldes[c]), large: true,
    detail: c === 'usdt' ? t('argent.caisse.usdt_detail', { valeur: iso(formatDzd(usdCentsVersDzd(Math.max(0, soldes.usdt), taux))), taux: formatTaux(taux) }) : null,
    ton: soldes[c] < 0 ? 'danger' : 'neutre',
  }));
  if (total !== null) {
    tuiles.push(C.grosChiffre({ id: 'caisse-total', libelle: t('argent.caisse.total'), valeur: formatDzd(total), large: true, ton: 'info',
      detail: depuis ? t('argent.caisse.depuis', { date: formatDate(depuis) }) : null }));
  }
  const alertes = alertesCaisses(soldes);
  return [
    C.el('section', { class: 'section', id: 'bandeau-caisses', aria: { label: t('argent.caisse.titre') } }, C.grilleChiffres(tuiles)),
    alertes.length ? C.carte({
      id: 'alerte-caisses', titre: t('argent.alerte.negatif_titre'), ton: 'danger',
      enfants: [C.liste(alertes.map((a) => C.ligneCliquable({
        titre: t('argent.alerte.negatif', { caisse: libCaisse(a.caisse), solde: iso(fmt(a.caisse, soldes[a.caisse])) }),
        detail: t('argent.alerte.negatif_detail'), ton: 'danger',
      })))],
    }) : null,
  ];
}

// -----------------------------------------------------------------------------
// Onglet « Reçu »
// -----------------------------------------------------------------------------
const parDateDesc = (a, b) => (b.date ?? '').localeCompare(a.date ?? '') || (b.createdAt ?? 0) - (a.createdAt ?? 0);

function ongletRecus(R) {
  if (!R.admin) return ongletMonEncaisse(R);
  const { d } = R;
  const jourDzd = d.totauxRecus?.jour?.montantDzd ?? 0;
  const moisDzd = d.totauxRecus?.mois?.montantDzd ?? 0;
  const nMois = d.totauxRecus?.mois?.n ?? 0;
  const formulaire = formulaireRecu(R);

  const ligne = (e) => C.ligneCliquable({
    id: `enc-${e.id}`,
    titre: e.clientNom || t('commun.aucun'),
    detail: [formatDate(e.date), libCaisse(e.caisse), e.caisse === 'usdt' ? iso(formatUsd(e.montantUsdCents)) : null,
      e.operationId ? t('argent.recus.avec_sponsoring') : null, noteAffichable(e.note) || null].filter(Boolean).join(' · '),
    badge: C.badge(formatDzd(e.montantDzd), 'bon'),
    action: R.admin ? { libelle: t('argent.annuler'), variante: 'discret', onClick: () => annulerEncaissement(R, e) } : null,
  });
  const liste = listeCurseur({ id: 'recus', paginateur: d.recus, rendreLigne: ligne, total: nMois, etiquette: t('argent.recus.liste_titre'),
    vide: C.etatVide({ titre: t('argent.recus.vide'), texte: t('argent.recus.vide_texte'), icone: 'vide' }) });

  return C.el('div', { class: 'pile', id: 'onglet-recus-contenu' },
    C.grilleChiffres([
      C.grosChiffre({ id: 'recu-jour', libelle: t('argent.recus.jour'), valeur: formatDzd(jourDzd), ton: 'bon', large: true }),
      C.grosChiffre({ id: 'recu-mois', libelle: t('argent.recus.mois'), valeur: formatDzd(moisDzd), ton: 'bon', large: true,
        detail: t('argent.recus.nombre', { n: nMois }) }),
    ]),
    formulaire.el,
    C.carte({ titre: t('argent.recus.liste_titre'), enfants: [liste.el] }));
}

/** Équipe : « Mon encaissé » — seulement l'argent encaissé par ce compte, par période et par mode, pages numérotées. */
function ongletMonEncaisse(R) {
  const { d, today } = R;
  const mes = d.periode?.encaissements ?? [];
  let periode = 'jour';
  const zoneTotaux = C.el('div', { id: 'mon-enc-totaux' });
  const liste = listePaginee({ id: 'mon-enc', etiquette: t('argent.moi.liste'),
    vide: C.etatVide({ titre: t('argent.moi.vide'), texte: t('argent.moi.vide_texte'), icone: 'vide' }),
    rendreLigne: (e) => (e.rendu ? C.ligneCliquable({
      id: `rmb-${e.id}`,
      titre: e.clientNom || t('commun.aucun'),
      detail: [formatDate(e.date), libCaisse(e.caisse), t('argent.moi.rendu'), e.motif || null].filter(Boolean).join(' · '),
      badge: C.badge(`−${formatDzd(e.montantDzd)}`, 'alerte') }) : C.ligneCliquable({
      id: `enc-${e.id}`,
      titre: e.clientNom || t('commun.aucun'),
      detail: [formatDate(e.date), libCaisse(e.caisse), e.caisse === 'usdt' ? iso(formatUsd(e.montantUsdCents)) : null,
        e.operationId ? t('argent.recus.avec_sponsoring') : null, noteAffichable(e.note) || null].filter(Boolean).join(' · '),
      badge: C.badge(formatDzd(e.montantDzd), 'bon') })) });
  const boutons = PERIODES_ENCAISSE.map((p) => C.bouton({ libelle: t(`argent.moi.periode.${p}`), variante: 'secondaire', plein: true,
    id: `mon-enc-periode-${p}`, onClick: () => { periode = p; maj(); } }));
  const maj = () => {
    for (const [i, b] of boutons.entries()) {
      const oui = PERIODES_ENCAISSE[i] === periode;
      b.setAttribute('aria-pressed', String(oui));
      b.classList.toggle('btn-principal', oui);
      b.classList.toggle('btn-secondaire', !oui);
    }
    const r = monEncaisse(mes, { uid: R.uid, ...bornesPeriodeEncaisse(periode, today), remboursements: d.remboursements ?? [] });
    C.vider(zoneTotaux).append(C.grilleChiffres([
      C.grosChiffre({ id: 'mon-enc-total', libelle: t('argent.moi.total'), valeur: formatDzd(r.totalDzd), ton: 'bon', large: true,
        detail: [t('argent.recus.nombre', { n: r.n }), r.renduDzd ? t('argent.moi.rendu_total', { montant: iso(formatDzd(r.renduDzd)) }) : null].filter(Boolean).join(' · ') }),
      ...r.parMode.map((m) => C.grosChiffre({ id: `mon-enc-${m.caisse}`, libelle: libCaisse(m.caisse),
        valeur: m.caisse === 'usdt' ? formatUsd(m.totalUsdCents) : formatDzd(m.totalDzd),
        detail: m.caisse === 'usdt' ? `${iso(formatDzd(m.totalDzd))} · ${t('argent.recus.nombre', { n: m.n })}` : t('argent.recus.nombre', { n: m.n }) })),
    ]));
    liste.definir(r.lignes);
  };
  maj();
  return C.el('div', { class: 'pile', id: 'onglet-recus-contenu' },
    C.carte({ id: 'mon-encaisse', titre: t('argent.moi.titre'), sousTitre: t('argent.moi.aide'), enfants: [
      C.el('div', { attrs: { role: 'group', style: 'display:grid;grid-template-columns:repeat(auto-fit,minmax(104px,1fr));gap:8px' },
        aria: { label: t('argent.moi.periode') } }, boutons),
      d.remboursements === null ? C.el('p', { class: 'texte-discret', id: 'mon-enc-avert', attrs: { role: 'alert' }, text: t('rb.avert_lecture') }) : null,
      zoneTotaux].filter(Boolean) }),
    formulaireRecu(R).el,
    C.carte({ titre: t('argent.moi.liste'), enfants: [liste.el] }));
}

function formulaireRecu(R) {
  const { ctx, d, m } = R;
  const depuis = R.reglages?.caisses?.depuis ?? null;
  const idDoc = nouvelId('enc');
  const cClient = champClient({ nom: 'clientId', libelle: t('argent.recus.client'), requis: true,
    charger: async () => (await (await import('../data/chargements.js')).chargerClients()).clients.filter((c) => !c.archive) });
  const cMontant = champMontant('montantDzd', t('argent.recus.montant'), { requis: false, aide: t('argent.recus.montant_aide'), placeholder: '12000' });
  const cCaisse = C.champ({ nom: 'caisse', libelle: t('argent.champ.caisse'), type: 'select', requis: true, options: optionsCaisses(CAISSES) });
  const cUsd = champMontant('montantUsd', t('argent.champ.montant_usd'), { aide: t('argent.recus.usd_aide'), placeholder: '100' });
  const cDate = C.champ({ nom: 'date', libelle: t('argent.champ.date'), type: 'date', requis: true, valeur: ctx.today(), max: ctx.today() });
  const cNote = C.champ({ nom: 'note', libelle: t('argent.champ.note'), longueurMax: 300 });
  let lu = null;
  let pan = null;
  const f = C.formulaire({
    id: 'form-recu',
    champs: [cClient, cMontant, cCaisse, cUsd, cDate, cNote],
    libelleEnvoyer: t('argent.recus.enregistrer'),
    annuler: () => pan?.fermer(),
    valider: (v) => {
      const e = [];
      const usdt = v.caisse === 'usdt';
      const usd = usdt ? pousser(e, 'montantUsd', lectureUsd(v.montantUsd)) : 0;
      let dzd;
      if (usdt && vide(v.montantDzd) && Number.isSafeInteger(usd)) dzd = usdCentsVersDzd(usd, R.reglages?.tauxUsdt ?? 250);
      else dzd = pousser(e, 'montantDzd', lectureDzd(v.montantDzd));
      const date = pousser(e, 'date', lectureDate(v.date, ctx, depuis));
      lu = { dzd, usd: usdt ? usd : 0, date };
      return e;
    },
    onEnvoyer: async (v) => {
      // Doublon possible (décision D4) : même client, même montant, même caisse depuis peu.
      // Responsable : la liste du mois n'est plus en mémoire (lot 15) ; on lit les reçus du jour de CE client seulement.
      const recents = R.admin
        ? await R.repos.encaissements.list({ where: [['clientId', '==', v.clientId], ['date', '==', R.today]] }).catch(() => [])
        : d.periode?.encaissements ?? [];
      const dbl = doublonEncaissement({ clientId: v.clientId, montantDzd: lu.dzd, caisse: v.caisse }, recents,
        { now: ctx.now(), doublonMinutes: R.reglages?.doublonMinutes });
      if (dbl && !(await ctx.confirmer(t('avert.doublon_encaissement', { minutes: dbl.minutes }), { titre: t('argent.dollars.avert_titre'), ok: t('bouton.confirmer') }))) return;
      // Même garde que sur la fiche client : avance ou trop-perçu à confirmer.
      const { clients } = await (await import('../data/chargements.js')).chargerClients();
      const c = clients.find((x) => x.id === v.clientId);
      const ctrl = c ? controleEncaissement(c, lu.dzd) : null;
      if (ctrl?.confirmations.includes('avance')) {
        if (!(await ctx.confirmer(t('fiche.enc_confirm_avance', { montant: iso(formatDzd(lu.dzd)) }), { titre: t('fiche.enc_titre_confirm'), ok: t('bouton.confirmer') }))) return;
      } else if (ctrl?.confirmations.includes('depasse_dette')) {
        if (!(await ctx.confirmer(t('fiche.enc_confirm_depasse', { dette: iso(formatDzd(Math.max(0, c.soldeDzd))), avance: iso(formatDzd(ctrl.avanceDzd)) }), { titre: t('fiche.enc_titre_confirm'), ok: t('bouton.confirmer') }))) return;
      }
      await m.enregistrerEncaissement({ id: idDoc, clientId: v.clientId, date: lu.date, caisse: v.caisse, montantDzd: lu.dzd,
        montantUsdCents: lu.usd, note: v.note ?? '' });
      ctx.toast(t('argent.recus.ok'), 'succes');
      feter(ctx, { type: 'tache', cle: `encaissement:${idDoc}` });
      await R.recharger();
    },
  });
  pan = panneau({ libelle: t('argent.recus.ajouter'), id: 'btn-recu-ajouter', enfants: [f.el] });
  return pan;
}

async function annulerEncaissement(R, e) {
  const ok = await R.ctx.confirmer(t('argent.recus.annuler_confirmer', { client: e.clientNom ?? '', montant: iso(formatDzd(e.montantDzd)) }),
    { titre: t('argent.annuler'), ok: t('argent.annuler_oui'), annuler: t('argent.garder'), danger: true });
  if (!ok) return;
  try {
    await R.m.supprimerEncaissement(e.id);
    R.ctx.toast(t('argent.recus.annule_ok'), 'succes');
  } catch (err) {
    R.ctx.toast(C.messageErreur(err), 'erreur');
    return;
  }
  await R.recharger();
}

// -----------------------------------------------------------------------------
// Onglet « Dépensé »
// -----------------------------------------------------------------------------
function ongletDepenses(R) {
  const { d, today, admin } = R;
  // Équipe : d.periode.depenses ne contient déjà que SES dépenses (lireDonnees) ; jamais la paie.
  const visibles = (d.periode?.depenses ?? []).filter((x) => admin || !CATEGORIES_PAIE.includes(x.categorie)).sort(parDateDesc);
  const enDollars = (x) => !admin && estDepenseCompte(x);
  const somme = (liste) => liste.reduce((s, x) => s + (Number.isSafeInteger(x.montantDzd) && !enDollars(x) ? x.montantDzd : 0), 0);
  const bm = bornesMois(R.moisCourant);
  const categories = totalParCategorie(visibles.filter((x) => !enDollars(x)), bm.du, bm.au);
  const paie = visibles.filter((x) => CATEGORIES_PAIE.includes(x.categorie));
  const formulaire = formulaireDepense(R);

  const ligneDep = (x) => C.ligneCliquable({
    id: `dep-${x.id}`,
    titre: x.libelle || libCategorie(x.categorie),
    detail: [formatDate(x.date), libCategorie(x.categorie), libCaisse(x.caisse), x.caisse === 'usdt' ? iso(formatUsd(x.montantUsdCents)) : null,
      x.chargeFixeId ? t('argent.depenses.charge_fixe') : null].filter(Boolean).join(' · '),
    badge: C.badge(enDollars(x) ? iso(formatUsd(x.montantUsdCents)) : formatDzd(x.montantDzd), CATEGORIES_PAIE.includes(x.categorie) ? 'info' : 'alerte'),
    action: admin ? { libelle: t('argent.annuler'), variante: 'discret', onClick: () => annulerDepense(R, x) } : null,
  });

  const sections = [
    C.grilleChiffres([
      C.grosChiffre({ id: 'dep-jour', libelle: t('argent.depenses.jour'), valeur: formatDzd(somme(visibles.filter((x) => x.date === today))), large: true, ton: 'alerte' }),
      C.grosChiffre({ id: 'dep-mois', libelle: t('argent.depenses.mois'), valeur: formatDzd(somme(visibles)), large: true, ton: 'alerte',
        detail: t('argent.recus.nombre', { n: visibles.length }) }),
    ]),
    admin ? null : C.el('p', { class: 'texte-discret', id: 'dep-mes-aide', text: t('argent.moi.depenses_aide') }),
    formulaire.el,
    admin ? carteBudgets(R, visibles, bm) : null,
    C.carte({ id: 'dep-categories', titre: t('argent.depenses.categories_titre'), enfants: [C.liste(
      categories.map((c) => C.ligneCliquable({ titre: libCategorie(c.categorie), detail: t('argent.recus.nombre', { n: c.n }), badge: C.badge(formatDzd(c.totalDzd), 'neutre') })),
      { etiquette: t('argent.depenses.categories_titre'), vide: C.etatVide({ titre: t('argent.depenses.vide'), texte: t('argent.depenses.vide_texte'), icone: 'vide' }) })] }),
  ];
  if (admin) sections.push(carteChargesFixes(R), cartePaie(R, paie));
  sections.push(C.carte({ titre: t('argent.depenses.liste_titre'), enfants: [listePaginee({ id: 'depenses', items: visibles, rendreLigne: ligneDep,
    etiquette: t('argent.depenses.liste_titre'),
    vide: C.etatVide({ titre: t('argent.depenses.vide'), texte: t('argent.depenses.vide_texte'), icone: 'vide' }) }).el] }));
  return C.el('div', { class: 'pile', id: 'onglet-depenses-contenu' }, ...sections);
}

/** Budgets mensuels par catégorie (plafonds facultatifs des Réglages) : barre de progression, alerte à 80 %. */
function carteBudgets(R, depenses, bm) {
  const lignes = budgetsCategories(depenses, R.reglages?.budgetsDepenses, bm.du, bm.au);
  if (lignes.length === 0) return null;
  const alertes = lignes.filter((l) => l.etat !== 'ok');
  const tons = { ok: 'bon', alerte: 'alerte', depasse: 'danger' };
  const corps = lignes.map((l) => C.el('div', { class: ['budget', `ton-${l.etat === 'ok' ? 'bon' : tons[l.etat]}`], id: `budget-${l.categorie}`, data: { etat: l.etat } },
    C.el('div', { class: 'budget-tete' },
      C.el('span', { class: 'budget-titre', text: libCategorie(l.categorie) }),
      C.badge(l.etat === 'depasse' ? t('argent.budget.depasse') : l.etat === 'alerte' ? t('argent.budget.alerte', { pct: l.pct }) : t('argent.budget.pct', { pct: l.pct }), tons[l.etat])),
    C.el('div', { class: 'budget-barre', attrs: { role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.min(100, l.pct)),
      'aria-label': libCategorie(l.categorie) } }, C.el('span', { attrs: { style: `width:${Math.min(100, l.pct)}%` } })),
    C.el('span', { class: 'budget-detail', text: l.resteDzd >= 0
      ? t('argent.budget.detail', { depense: iso(formatDzd(l.depenseDzd)), plafond: iso(formatDzd(l.plafondDzd)), reste: iso(formatDzd(l.resteDzd)) })
      : t('argent.budget.detail_depasse', { depense: iso(formatDzd(l.depenseDzd)), plafond: iso(formatDzd(l.plafondDzd)), exces: iso(formatDzd(-l.resteDzd)) }) })));
  return C.carte({ id: 'dep-budgets', titre: t('argent.budget.titre'), sousTitre: t('argent.budget.aide'), ton: alertes.length ? 'alerte' : undefined,
    enfants: [alertes.length ? C.el('p', { class: 'texte-discret', id: 'budget-alerte', attrs: { role: 'status' }, text: t('argent.budget.alerte_resume', { n: alertes.length }) }) : null, ...corps] });
}

function formulaireDepense(R) {
  const { ctx, m } = R;
  const depuis = R.reglages?.caisses?.depuis ?? null;
  const idDoc = nouvelId('dep');
  const tauxJour = tauxActuel(R.d.caisses?.achatsUsd ?? [], R.reglages?.tauxAchat ?? 255);
  const cCat = C.champ({ nom: 'categorie', libelle: t('argent.depenses.categorie'), type: 'select', requis: true,
    options: CATEGORIES.filter((c) => !CATEGORIES_PAIE.includes(c)).map((c) => ({ valeur: c, libelle: libCategorie(c) })) });
  const cLib = C.champ({ nom: 'libelle', libelle: t('argent.depenses.libelle'), longueurMax: 80 });
  const cMontant = champMontant('montantDzd', t('argent.depenses.montant'), { placeholder: '2000', aide: t('argent.depenses.montant_aide') });
  const cCaisse = C.champ({ nom: 'caisse', libelle: t('argent.champ.caisse'), type: 'select', requis: true, options: optionsCaisses(CAISSES) });
  const cUsd = champMontant('montantUsd', t('argent.champ.montant_usd'), { aide: t('argent.depenses.usd_aide'), placeholder: '10' });
  const cDate = C.champ({ nom: 'date', libelle: t('argent.champ.date'), type: 'date', requis: true, valeur: ctx.today(), max: ctx.today() });
  const cNote = C.champ({ nom: 'note', libelle: t('argent.champ.note'), longueurMax: 300 });
  let lu = null;
  let pan = null;
  const f = C.formulaire({
    id: 'form-depense',
    champs: [cCat, cLib, cMontant, cCaisse, cUsd, cDate, cNote],
    libelleEnvoyer: t('argent.depenses.enregistrer'),
    annuler: () => pan?.fermer(),
    valider: (v) => {
      const e = [];
      const usdt = v.caisse === 'usdt';
      const usd = usdt ? pousser(e, 'montantUsd', lectureUsd(v.montantUsd)) : 0;
      let dzd;
      if (usdt && vide(v.montantDzd) && Number.isSafeInteger(usd)) dzd = valeurDepenseUsdt(usd, tauxJour);
      else dzd = pousser(e, 'montantDzd', lectureDzd(v.montantDzd));
      const date = pousser(e, 'date', lectureDate(v.date, ctx, depuis));
      lu = { dzd, usd: usdt ? usd : 0, date };
      return e;
    },
    onEnvoyer: async (v) => {
      await m.enregistrerDepense({ id: idDoc, date: lu.date, categorie: v.categorie, libelle: v.libelle ?? libCategorie(v.categorie),
        caisse: v.caisse, montantDzd: lu.dzd, montantUsdCents: lu.usd, note: v.note ?? '' });
      ctx.toast(t('argent.depenses.ok'), 'succes');
      await R.recharger();
    },
  });
  pan = panneau({ libelle: t('argent.depenses.ajouter'), id: 'btn-depense-ajouter', enfants: [f.el] });
  return pan;
}

async function annulerDepense(R, x) {
  const cle = x.categorie === 'avance_salaire' && x.avanceId ? 'argent.depenses.annuler_avance_confirmer' : 'argent.depenses.annuler_confirmer';
  const ok = await R.ctx.confirmer(t(cle, { libelle: x.libelle || libCategorie(x.categorie), montant: iso(formatDzd(x.montantDzd)) }),
    { titre: t('argent.annuler'), ok: t('argent.annuler_oui'), annuler: t('argent.garder'), danger: true });
  if (!ok) return;
  try {
    await R.m.supprimerDepense(x.id);
    R.ctx.toast(t('argent.depenses.annule_ok'), 'succes');
  } catch (err) {
    R.ctx.toast(C.messageErreur(err), 'erreur');
    return;
  }
  await R.recharger();
}

function cartePaie(R, paie) {
  const total = paie.reduce((s, x) => s + (Number.isSafeInteger(x.montantDzd) ? x.montantDzd : 0), 0);
  return C.carte({ id: 'dep-paie', titre: t('argent.paie.titre'), sousTitre: t('argent.paie.aide'), enfants: [
    C.ligneCliquable({ titre: t('argent.paie.ligne', { n: paie.length }), detail: t('argent.paie.detail'), badge: C.badge(formatDzd(total), 'info'), lien: '#/equipe/paie' }),
  ] });
}

function carteChargesFixes(R) {
  const { ctx, m, repos } = R;
  const charges = (R.d.chargesFixes ?? []).slice().sort((a, b) => (a.jour ?? 0) - (b.jour ?? 0));
  const cLib = C.champ({ nom: 'libelle', libelle: t('argent.charges.libelle'), requis: true, longueurMax: 80 });
  const cCat = C.champ({ nom: 'categorie', libelle: t('argent.depenses.categorie'), type: 'select', requis: true,
    options: CATEGORIES.filter((c) => !CATEGORIES_PAIE.includes(c)).map((c) => ({ valeur: c, libelle: libCategorie(c) })) });
  const cCaisse = C.champ({ nom: 'caisse', libelle: t('argent.champ.caisse'), type: 'select', requis: true, options: optionsCaisses(CAISSES_DZD) });
  const cMontant = champMontant('montantDzd', t('argent.depenses.montant'), { requis: true, placeholder: '40000' });
  const cJour = C.champ({ nom: 'jour', libelle: t('argent.charges.jour'), aide: t('argent.charges.jour_aide'), requis: true, inputmode: 'numeric', valeur: '1' });
  let lu = null;
  let pan = null;
  const f = C.formulaire({
    id: 'form-charge',
    champs: [cLib, cCat, cCaisse, cMontant, cJour],
    libelleEnvoyer: t('argent.charges.enregistrer'),
    annuler: () => pan?.fermer(),
    valider: (v) => {
      const e = [];
      const dzd = pousser(e, 'montantDzd', lectureDzd(v.montantDzd));
      const j = /^\d{1,2}$/.test(String(v.jour ?? '')) ? Number(v.jour) : null;
      if (j === null || j < 1 || j > 28) e.push({ champ: 'jour', code: 'valeur_inconnue', message: t('argent.charges.jour_invalide') });
      lu = { dzd, jour: j };
      return e;
    },
    onEnvoyer: async (v) => {
      await repos.chargesFixes.create({ libelle: v.libelle, categorie: v.categorie, caisse: v.caisse, montantDzd: lu.dzd, jour: lu.jour, actif: true });
      ctx.toast(t('argent.charges.ok'), 'succes');
      await R.recharger();
    },
  });
  pan = panneau({ libelle: t('argent.charges.ajouter'), id: 'btn-charge-ajouter', enfants: [f.el] });

  const generer = C.bouton({ id: 'btn-charges-generer', libelle: t('argent.charges.generer', { mois: libMois(R.moisCourant) }), variante: 'secondaire', plein: true,
    desactive: !charges.some((c) => c.actif),
    onClick: async () => {
      try {
        const n = await m.genererChargesFixes(R.moisCourant);
        ctx.toast(n > 0 ? t('argent.charges.generees', { n }) : t('argent.charges.deja'), n > 0 ? 'succes' : 'info');
      } catch (err) { ctx.toast(C.messageErreur(err), 'erreur'); return; }
      await R.recharger();
    } });

  const lignes = charges.map((c) => C.ligneCliquable({
    titre: c.libelle || libCategorie(c.categorie),
    detail: [t('argent.charges.le_jour', { jour: c.jour }), libCategorie(c.categorie), libCaisse(c.caisse)].join(' · '),
    badge: C.badge(c.actif ? formatDzd(c.montantDzd) : t('argent.charges.inactive'), c.actif ? 'info' : 'neutre'),
    action: { libelle: c.actif ? t('argent.charges.arreter') : t('argent.charges.reprendre'), variante: 'discret',
      onClick: async () => {
        try { await repos.chargesFixes.update(c.id, { actif: !c.actif }); } catch (err) { ctx.toast(C.messageErreur(err), 'erreur'); return; }
        await R.recharger();
      } },
  }));
  return C.carte({ id: 'dep-charges', titre: t('argent.charges.titre'), sousTitre: t('argent.charges.aide'), enfants: [
    C.liste(lignes, { etiquette: t('argent.charges.titre'), vide: C.etatVide({ titre: t('argent.charges.vide'), icone: 'vide' }) }),
    generer, pan.el,
  ] });
}

function libMois(mois) {
  const [a, mm] = String(mois).split('-');
  return `${t(`argent.mois.${mm}`)} ${a}`;
}

// -----------------------------------------------------------------------------
// Onglet « Dollars » (admin)
// -----------------------------------------------------------------------------
function ongletDollars(R) {
  const { d } = R;
  const achats = (d.caisses?.achatsUsd ?? []).slice().sort((a, b) => parDateDesc(a, b));
  const bm = bornesMois(R.moisCourant);
  const { soldes, taux } = R.calc;
  const moyenMois = tauxMoyen(achats, bm.du, bm.au);
  const moyenTout = tauxMoyen(achats, null, null);
  const formulaire = formulaireAchat(R, taux);

  const lignes = achats.map((a) => C.ligneCliquable({
    id: `ach-${a.id}`,
    titre: t('argent.dollars.ligne', { usd: iso(formatUsd(a.usdCents)), taux: formatTaux(a.taux) }),
    detail: [formatDate(a.date), libCaisse(a.caisseDzd), a.fournisseur || null].filter(Boolean).join(' · '),
    badge: C.badge(formatDzd(a.totalDzd), 'info'),
    action: { libelle: t('argent.annuler'), variante: 'discret', onClick: () => annulerAchat(R, a) },
  }));

  return C.el('div', { class: 'pile', id: 'onglet-dollars-contenu' },
    C.grilleChiffres([
      C.grosChiffre({ id: 'usd-stock', libelle: t('argent.dollars.stock'), valeur: formatUsd(soldes.usdt), large: true, ton: soldes.usdt < 0 ? 'danger' : 'info',
        detail: t('argent.caisse.usdt_detail', { valeur: iso(formatDzd(usdCentsVersDzd(Math.max(0, soldes.usdt), taux))), taux: formatTaux(taux) }) }),
      C.grosChiffre({ id: 'usd-taux-actuel', libelle: t('argent.dollars.taux_actuel'), valeur: formatTaux(taux) }),
      C.grosChiffre({ id: 'usd-taux-moyen', libelle: t('argent.dollars.taux_moyen'), valeur: moyenMois === null ? t('argent.dollars.aucun') : formatTaux(moyenMois),
        detail: moyenTout === null ? null : t('argent.dollars.taux_moyen_total', { taux: formatTaux(moyenTout) }) }),
    ]),
    formulaire.el,
    C.carte({ titre: t('argent.dollars.liste_titre'), enfants: [C.liste(lignes, { etiquette: t('argent.dollars.liste_titre'),
      vide: C.etatVide({ titre: t('argent.dollars.vide'), texte: t('argent.dollars.vide_texte'), icone: 'vide' }) })] }));
}

function formulaireAchat(R, tauxDefaut) {
  const { ctx, m } = R;
  const depuis = R.reglages?.caisses?.depuis ?? null;
  const idDoc = nouvelId('ach');
  const cUsd = champMontant('usd', t('argent.dollars.montant_usd'), { requis: true, placeholder: '500' });
  const cTaux = C.champ({ nom: 'taux', libelle: t('argent.dollars.taux'), requis: true, inputmode: 'decimal', autocomplete: 'off', valeur: formatTaux(tauxDefaut),
    aide: t('argent.dollars.taux_aide', { min: TAUX_PLAUSIBLE.min, max: TAUX_PLAUSIBLE.max }) });
  const cCaisse = C.champ({ nom: 'caisseDzd', libelle: t('argent.dollars.paye_avec'), type: 'select', requis: true, options: optionsCaisses(CAISSES_DZD) });
  const cFour = C.champ({ nom: 'fournisseur', libelle: t('argent.dollars.fournisseur'), longueurMax: 60 });
  const cDate = C.champ({ nom: 'date', libelle: t('argent.champ.date'), type: 'date', requis: true, valeur: ctx.today(), max: ctx.today() });
  const apercu = C.el('p', { class: 'texte-discret', id: 'achat-apercu', attrs: { role: 'status' }, aria: { live: 'polite' } });
  const majApercu = () => {
    const u = lectureUsd(cUsd.lire());
    const x = lireTaux(String(cTaux.lire() ?? ''));
    let txt = '';
    if (u.v && x && controleTaux(x) !== 'impossible') {
      try { txt = t('argent.dollars.apercu', { total: iso(formatDzd(totalDzdAchat(u.v, x))) }); } catch { txt = ''; }
    }
    apercu.textContent = txt;
  };
  cUsd.input.addEventListener('input', majApercu);
  cTaux.input.addEventListener('input', majApercu);
  let lu = null;
  let pan = null;
  const f = C.formulaire({
    id: 'form-achat',
    champs: [cUsd, cTaux, cCaisse, cFour, cDate],
    libelleEnvoyer: t('argent.dollars.enregistrer'),
    annuler: () => pan?.fermer(),
    valider: (v) => {
      const e = [];
      const usd = pousser(e, 'usd', lectureUsd(v.usd));
      let taux = null;
      if (!vide(v.taux)) {
        taux = lireTaux(String(v.taux));
        if (taux === null || controleTaux(taux) === 'impossible') {
          e.push({ champ: 'taux', code: 'taux_invalide', message: t('argent.dollars.taux_impossible', { min: TAUX_LIMITES.min, max: TAUX_LIMITES.max }) });
          taux = null;
        }
      }
      const date = pousser(e, 'date', lectureDate(v.date, ctx, depuis));
      lu = { usd, taux, date };
      return e;
    },
    onEnvoyer: async (v) => {
      const avert = avertissementsAchat({ usdCents: lu.usd, taux: lu.taux });
      const messages = [];
      if (avert.includes('taux_inhabituel')) messages.push(t('argent.dollars.avert_taux', { taux: formatTaux(lu.taux), min: TAUX_PLAUSIBLE.min, max: TAUX_PLAUSIBLE.max }));
      if (avert.includes('gros_montant')) messages.push(t('argent.dollars.avert_gros', { usd: iso(formatUsd(lu.usd)) }));
      if (messages.length) {
        const ok = await ctx.confirmer(messages.join(' '), { titre: t('argent.dollars.avert_titre'), ok: t('argent.dollars.avert_ok') });
        if (!ok) return;
      }
      await m.enregistrerAchatUsd({ id: idDoc, date: lu.date, usdCents: lu.usd, taux: lu.taux, caisseDzd: v.caisseDzd, fournisseur: v.fournisseur ?? '' });
      ctx.toast(t('argent.dollars.ok'), 'succes');
      await R.recharger();
    },
  });
  pan = panneau({ libelle: t('argent.dollars.ajouter'), id: 'btn-achat-ajouter', enfants: [apercu, f.el] });
  return pan;
}

async function annulerAchat(R, a) {
  const ok = await R.ctx.confirmer(t('argent.dollars.annuler_confirmer', { usd: iso(formatUsd(a.usdCents)), total: iso(formatDzd(a.totalDzd)) }),
    { titre: t('argent.annuler'), ok: t('argent.annuler_oui'), annuler: t('argent.garder'), danger: true });
  if (!ok) return;
  try {
    await R.m.supprimerAchatUsd(a.id);
    R.ctx.toast(t('argent.dollars.annule_ok'), 'succes');
  } catch (err) {
    R.ctx.toast(C.messageErreur(err), 'erreur');
    return;
  }
  await R.recharger();
}

// -----------------------------------------------------------------------------
// Onglet « Caisses » (admin) : comptage, ajustement, transfert, verrou, nouveau départ, détails
// -----------------------------------------------------------------------------
function ongletCaisses(R, actions) {
  const { soldes, depuis } = R.calc;
  return C.el('div', { class: 'pile', id: 'onglet-caisses-contenu' },
    carteComptage(R, soldes),
    carteTransfert(R),
    carteAjustement(R),
    carteVerrou(R, soldes, depuis, actions),
    detailsCaisses(R, depuis));
}

/** Lecture d'un montant de caisse (dinars ou dollars selon la caisse). */
function lectureCaisse(caisse, txt, opts) {
  return caisse === 'usdt' ? lectureUsd(txt, opts) : lectureDzd(txt, opts);
}

function carteComptage(R, soldes) {
  const champs = CAISSES.map((c) => champMontant(`compte_${c}`, t('argent.comptage.compte', { caisse: libCaisse(c) }), {
    aide: t('argent.comptage.theorique', { montant: iso(fmt(c, soldes[c])) }), placeholder: c === 'usdt' ? '100' : '25000' }));
  const resultat = C.el('div', { class: 'pile', id: 'comptage-resultat', attrs: { role: 'status' }, aria: { live: 'polite' } });
  let lu = null;
  const f = C.formulaire({
    id: 'form-comptage',
    champs,
    libelleEnvoyer: t('argent.comptage.calculer'),
    valider: (v) => {
      const e = [];
      lu = {};
      for (const c of CAISSES) {
        const txt = v[`compte_${c}`];
        if (vide(txt)) continue;
        const r = lectureCaisse(c, txt, { signe: false });
        // Un comptage à zéro est légitime (caisse vide) : on lit « 0 » comme 0.
        if (r.code === 'positif_attendu' && /^\s*0+([.,]0+)?\s*$/.test(String(txt))) lu[c] = 0;
        else lu[c] = pousser(e, `compte_${c}`, r);
      }
      if (!Object.keys(lu).length) e.push({ champ: champs[0].nom, code: 'requis' });
      return e;
    },
    onEnvoyer: async () => {
      C.vider(resultat);
      const lignes = [];
      for (const c of CAISSES) {
        if (lu[c] === undefined) continue;
        const { ecart, conforme } = ecartComptage(soldes[c], lu[c]);
        const texte = conforme ? t('argent.comptage.conforme') : t(ecart > 0 ? 'argent.comptage.en_plus' : 'argent.comptage.en_moins', { ecart: iso(fmt(c, Math.abs(ecart))) });
        lignes.push(C.ligneCliquable({
          id: `ecart-${c}`, titre: libCaisse(c), ton: conforme ? 'bon' : 'alerte',
          detail: t('argent.comptage.ligne', { theorique: iso(fmt(c, soldes[c])), compte: iso(fmt(c, lu[c])) }),
          badge: C.badge(texte, conforme ? 'bon' : 'alerte'),
          action: conforme ? null : { libelle: t('argent.comptage.ajuster'), variante: 'principal',
            onClick: () => ajusterEcart(R, c, ecart) },
        }));
      }
      resultat.append(C.liste(lignes, { etiquette: t('argent.comptage.titre') }));
    },
  });
  return C.carte({ id: 'carte-comptage', titre: t('argent.comptage.titre'), sousTitre: t('argent.comptage.aide'), enfants: [f.el, resultat] });
}

async function ajusterEcart(R, caisse, ecart) {
  const ok = await R.ctx.confirmer(t('argent.comptage.ajuster_confirmer', { caisse: libCaisse(caisse), ecart: iso(fmt(caisse, ecart)) }),
    { titre: t('argent.comptage.ajuster'), ok: t('argent.comptage.ajuster') });
  if (!ok) return;
  try {
    await R.m.enregistrerMouvementCaisse({ type: 'ajustement', date: R.today, caisse, montant: ecart, motif: t('argent.comptage.motif', { date: formatDate(R.today) }) });
    R.ctx.toast(t('argent.ajustement.ok'), 'succes');
  } catch (err) {
    R.ctx.toast(C.messageErreur(err), 'erreur');
    return;
  }
  await R.recharger();
}

function carteAjustement(R) {
  const { ctx, m } = R;
  const depuis = R.reglages?.caisses?.depuis ?? null;
  const idDoc = nouvelId('mvt');
  const cCaisse = C.champ({ nom: 'caisse', libelle: t('argent.champ.caisse'), type: 'select', requis: true, options: optionsCaisses(CAISSES) });
  const cMontant = champMontant('montant', t('argent.ajustement.montant'), { requis: true, aide: t('argent.ajustement.montant_aide'), placeholder: '-500' });
  const cMotif = C.champ({ nom: 'motif', libelle: t('argent.ajustement.motif'), requis: true, longueurMax: 200 });
  const cDate = C.champ({ nom: 'date', libelle: t('argent.champ.date'), type: 'date', requis: true, valeur: ctx.today(), max: ctx.today() });
  let lu = null;
  let pan = null;
  const f = C.formulaire({
    id: 'form-ajustement',
    champs: [cCaisse, cMontant, cMotif, cDate],
    libelleEnvoyer: t('argent.ajustement.enregistrer'),
    annuler: () => pan?.fermer(),
    valider: (v) => {
      const e = [];
      const montant = v.caisse ? pousser(e, 'montant', lectureCaisse(v.caisse, v.montant, { signe: true })) : undefined;
      const date = pousser(e, 'date', lectureDate(v.date, ctx, depuis));
      lu = { montant, date };
      return e;
    },
    onEnvoyer: async (v) => {
      await m.enregistrerMouvementCaisse({ id: idDoc, type: 'ajustement', date: lu.date, caisse: v.caisse, montant: lu.montant, motif: v.motif });
      ctx.toast(t('argent.ajustement.ok'), 'succes');
      await R.recharger();
    },
  });
  pan = panneau({ libelle: t('argent.ajustement.ajouter'), id: 'btn-ajustement-ajouter', enfants: [f.el] });
  return C.carte({ id: 'carte-ajustement', titre: t('argent.ajustement.titre'), sousTitre: t('argent.ajustement.aide'), enfants: [pan.el] });
}

function carteTransfert(R) {
  const { ctx, m } = R;
  const depuis = R.reglages?.caisses?.depuis ?? null;
  const idDoc = nouvelId('mvt');
  const cDe = C.champ({ nom: 'de', libelle: t('argent.transfert.de'), type: 'select', requis: true, options: optionsCaisses(CAISSES_DZD) });
  const cVers = C.champ({ nom: 'vers', libelle: t('argent.transfert.vers'), type: 'select', requis: true, options: optionsCaisses(CAISSES_DZD) });
  const cMontant = champMontant('montant', t('argent.transfert.montant'), { requis: true, placeholder: '20000' });
  const cMotif = C.champ({ nom: 'motif', libelle: t('argent.transfert.motif'), longueurMax: 200 });
  const cDate = C.champ({ nom: 'date', libelle: t('argent.champ.date'), type: 'date', requis: true, valeur: ctx.today(), max: ctx.today() });
  let lu = null;
  let pan = null;
  const f = C.formulaire({
    id: 'form-transfert',
    champs: [cDe, cVers, cMontant, cMotif, cDate],
    libelleEnvoyer: t('argent.transfert.enregistrer'),
    annuler: () => pan?.fermer(),
    valider: (v) => {
      const e = [];
      if (v.de && v.vers && v.de === v.vers) e.push({ champ: 'vers', code: 'valeur_inconnue', message: t('argent.transfert.meme_caisse') });
      const montant = pousser(e, 'montant', lectureDzd(v.montant));
      const date = pousser(e, 'date', lectureDate(v.date, ctx, depuis));
      lu = { montant, date };
      return e;
    },
    onEnvoyer: async (v) => {
      const dispo = R.calc?.soldes?.[v.de];
      if (Number.isFinite(dispo) && lu.montant > dispo && !(await ctx.confirmer(t('argent.transfert.depasse', { solde: iso(formatDzd(dispo)) }),
        { titre: t('argent.dollars.avert_titre'), ok: t('bouton.confirmer') }))) return;
      await m.enregistrerMouvementCaisse({ id: idDoc, type: 'transfert', date: lu.date, de: v.de, vers: v.vers, montant: lu.montant,
        motif: v.motif ?? t('argent.transfert.motif_defaut') });
      ctx.toast(t('argent.transfert.ok'), 'succes');
      await R.recharger();
    },
  });
  pan = panneau({ libelle: t('argent.transfert.ajouter'), id: 'btn-transfert-ajouter', enfants: [f.el] });
  return C.carte({ id: 'carte-transfert', titre: t('argent.transfert.titre'), sousTitre: t('argent.transfert.aide'), enfants: [pan.el] });
}

function carteVerrou(R, soldes, depuis, actions) {
  const { ctx, m } = R;
  const demain = ajouterJours(ctx.today(), 1);
  const cDepuis = C.champ({ nom: 'depuis', libelle: t('argent.depart.date'), aide: t('argent.depart.date_aide'), type: 'date', requis: true, valeur: demain, max: demain });
  const cLiquide = champMontant('liquide', t('argent.depart.compte', { caisse: libCaisse('liquide') }), { requis: true, valeur: String(soldes.liquide) });
  const cBari = champMontant('baridimob', t('argent.depart.compte', { caisse: libCaisse('baridimob') }), { requis: true, valeur: String(soldes.baridimob) });
  const cUsdt = champMontant('usdt', t('argent.depart.compte', { caisse: libCaisse('usdt') }), { requis: true, valeur: (soldes.usdt / 100).toFixed(2) });
  let lu = null;
  let pan = null;
  const f = C.formulaire({
    id: 'form-depart',
    champs: [cDepuis, cLiquide, cBari, cUsdt],
    libelleEnvoyer: t('argent.depart.enregistrer'),
    annuler: () => pan?.fermer(),
    valider: (v) => {
      const e = [];
      let date;
      if (!vide(v.depuis)) {
        if (!estJour(v.depuis)) e.push({ champ: 'depuis', code: 'date_invalide' });
        else if (v.depuis > demain) e.push({ champ: 'depuis', code: 'date_future' });
        else date = v.depuis;
      }
      const zero = (txt) => /^\s*0+([.,]0+)?\s*$/.test(String(txt ?? ''));
      const lire = (champ, txt, usd) => {
        if (zero(txt)) return 0;
        if (usd) { const r = lectureUsd(txt, { signe: true }); return pousser(e, champ, r); }
        return pousser(e, champ, lectureDzd(txt, { signe: true }));
      };
      lu = { depuis: date, liquide: lire('liquide', v.liquide, false), baridimob: lire('baridimob', v.baridimob, false), usdt: lire('usdt', v.usdt, true) };
      return e;
    },
    onEnvoyer: async () => {
      const ok = await ctx.confirmer(t('argent.depart.confirmer', { date: formatDate(lu.depuis) }),
        { titre: t('argent.depart.titre'), ok: t('argent.depart.enregistrer'), danger: true });
      if (!ok) return;
      await m.nouveauDepartCaisses({ depuis: lu.depuis, liquideDzd: lu.liquide, baridimobDzd: lu.baridimob, usdtCents: lu.usdt });
      actions.majReglages(await ctx.rafraichirReglages());
      ctx.toast(t('argent.depart.ok'), 'succes');
      await R.recharger();
    },
  });
  pan = panneau({ libelle: t('argent.depart.ouvrir'), id: 'btn-depart-ouvrir', enfants: [C.el('p', { class: 'texte-discret', text: t('argent.depart.attention') }), f.el] });
  return C.carte({ id: 'carte-verrou', titre: t('argent.verrou.titre'), ton: 'alerte',
    sousTitre: depuis ? t('argent.verrou.actuel', { date: formatDate(depuis) }) : t('argent.verrou.aucun'),
    enfants: [C.el('p', { class: 'texte-discret', text: t('argent.verrou.aide') }), pan.el] });
}

function detailsCaisses(R, depuis) {
  const { lignes, ouverture } = calculCaisses(R);
  const blocs = CAISSES.map((c) => {
    const l = livre(lignes, c, ouverture[c]).slice(-30).reverse();
    return C.blocDetails(t('argent.livre.caisse', { caisse: libCaisse(c) }), [
      C.liste(l.map((x) => C.ligneCliquable({
        titre: [t(`argent.livre.type.${x.type}`), x.libelle].filter(Boolean).join(' · '),
        detail: [formatDate(x.date), x.entree - x.sortie > 0 ? `+${iso(fmt(c, x.entree - x.sortie))}` : `−${iso(fmt(c, x.sortie - x.entree))}`].join(' · '),   // LOT4
        ton: x.entree - x.sortie > 0 ? 'bon' : 'alerte',
        badge: C.badge(fmt(c, x.solde), x.solde < 0 ? 'danger' : 'neutre'),
      })), { etiquette: t('argent.livre.caisse', { caisse: libCaisse(c) }), vide: C.etatVide({ titre: t('argent.livre.vide'), icone: 'vide' }) }),
    ]);
  });
  const journal = (R.d.journal ?? []).map((j) => C.ligneCliquable({
    titre: aCle(`argent.journal.${j.action}`) ? t(`argent.journal.${j.action}`) : t('argent.journal.autre'),
    detail: [formatDate(jourDe(j.ts)), formatHeure(j.ts)].join(' · '),
  }));
  const ouverture0 = depuis ? t('argent.livre.depuis', { date: formatDate(depuis) }) : t('argent.livre.depuis_debut');
  return C.blocDetails(t('commun.details'), [
    C.el('p', { class: 'texte-discret', text: ouverture0 }),
    ...blocs,
    C.blocDetails(t('argent.journal.titre'), [C.liste(journal, { etiquette: t('argent.journal.titre'), vide: C.etatVide({ titre: t('argent.journal.vide'), icone: 'vide' }) })]),
  ]);
}

// -----------------------------------------------------------------------------
// Onglet « Résultat du mois » (admin)
// -----------------------------------------------------------------------------
function ongletResultat(R, actions) {
  const mois = R.moisResultat;
  const { du, au } = bornesMois(mois);
  const r = resultatPeriode(R.d.periode ?? {}, du, au);
  const aujourdhui = moisDe(R.today);
  const nav = C.el('div', { class: 'section', attrs: { style: 'display:grid;grid-template-columns:1fr auto 1fr;gap:8px;align-items:center' } },
    C.bouton({ id: 'mois-precedent', libelle: t('argent.resultat.precedent'), variante: 'secondaire', plein: true, onClick: () => actions.changerMois(decalerMois(mois, -1)) }),
    C.el('strong', { id: 'mois-libelle', text: libMois(mois) }),
    C.bouton({ id: 'mois-suivant', libelle: t('argent.resultat.suivant'), variante: 'secondaire', plein: true, desactive: mois >= aujourdhui,
      onClick: () => actions.changerMois(decalerMois(mois, 1)) }));
  const net = r.resultatDzd;
  const cr = R.d.creancesBase ? creancesFinPeriode(R.d.creancesBase, au) : null;
  const b = beneficesEncaisseEtAvecDettes(R.d.periode ?? {}, du, au, cr ? cr.creancesDzd : null);
  return C.el('div', { class: 'pile', id: 'onglet-resultat-contenu' },
    nav,
    blocEncaisseEtDettes(b, cr),
    C.grilleChiffres([
      C.grosChiffre({ id: 'res-net', libelle: t('argent.resultat.net'), valeur: formatDzd(net), large: true, ton: net < 0 ? 'danger' : 'bon',
        detail: r.margePct === null ? t('argent.resultat.rentabilite_aucune') : t('argent.resultat.rentabilite', { pct: String(r.margePct).replace('.', ',') }) }),
      C.grosChiffre({ id: 'res-ca', libelle: t('argent.resultat.ca'), valeur: formatDzd(r.caDzd), large: true,
        detail: t('argent.resultat.ca_detail', { s: r.nbSponsoring, v: r.nbVentes }) }),
      C.grosChiffre({ id: 'res-cout', libelle: t('argent.resultat.cout'), valeur: formatDzd(r.coutDzd), large: true }),
      C.grosChiffre({ id: 'res-marge', libelle: t('argent.resultat.marge'), valeur: formatDzd(r.margeBruteDzd), large: true, ton: r.margeBruteDzd < 0 ? 'danger' : 'neutre' }),
      C.grosChiffre({ id: 'res-depenses', libelle: t('argent.resultat.depenses'), valeur: formatDzd(r.depensesDzd), large: true, ton: 'alerte' }),
    ]),
    C.el('p', { class: 'texte-discret', text: t('argent.resultat.aide') }),
    blocRentabilite(R.d.periode?.operations ?? [], R.d.comptesPub ?? [], du, au));
}

/**
 * Lot 35 (D35) : « Bénéfice encaissé » et « Bénéfice avec dettes » côte à côte (core/resultat.beneficesEncaisseEtAvecDettes).
 * Les calculs du résultat net ci-dessous ne changent pas.
 */
function blocEncaisseEtDettes(b, cr) {
  const ton = (v) => (v < 0 ? 'danger' : 'bon');
  return C.carte({ id: 'carte-encaisse-dettes', titre: t('argent.resultat.ed_titre'), sousTitre: t('argent.resultat.ed_aide'), enfants: [
    C.grilleChiffres([
      C.grosChiffre({ id: 'res-encaisse', libelle: t('argent.resultat.encaisse'), valeur: formatDzd(b.beneficeEncaisseDzd), ton: ton(b.beneficeEncaisseDzd),
        detail: t('argent.resultat.encaisse_detail', { enc: iso(formatDzd(b.encaisseDzd)), cout: iso(formatDzd(b.coutDzd)), dep: iso(formatDzd(b.depensesDzd)) }) }),
      C.grosChiffre({ id: 'res-avec-dettes', libelle: t('argent.resultat.avec_dettes'),
        valeur: b.beneficeAvecDettesDzd === null ? t('argent.resultat.dettes_inconnues') : formatDzd(b.beneficeAvecDettesDzd),
        ton: b.beneficeAvecDettesDzd === null ? 'neutre' : ton(b.beneficeAvecDettesDzd),
        detail: cr ? t('argent.resultat.avec_dettes_detail', { dettes: iso(formatDzd(cr.creancesDzd)), n: cr.nbClients }) : t('argent.resultat.dettes_illisibles') }),
    ]),
  ] });
}

/** Rentabilité du mois par offre, client, compte pub et exécutant (core/resultat.rentabiliteParGroupe). */
function blocRentabilite(operations, comptesPub, du, au) {
  const nomCompte = new Map(comptesPub.map((c) => [c.id, c.nom]));
  const nomOffre = new Map();
  const nomClient = new Map();
  for (const o of operations) {
    if (o.offreId && !nomOffre.has(o.offreId)) nomOffre.set(o.offreId, o.libelle);
    if (o.clientId && !nomClient.has(o.clientId)) nomClient.set(o.clientId, o.clientNom);
  }
  const libelles = {
    offreId: (k) => nomOffre.get(k) ?? t('argent.rentab.perso'),
    clientId: (k) => nomClient.get(k) ?? k,
    comptePubId: (k) => (k ? (nomCompte.get(k) ?? k) : t('argent.rentab.sans_compte')),
    executePar: (k) => C.libelleExecutant(k) || t('executant.inconnu'),
  };
  const blocs = Object.keys(libelles).map((cle) => {
    const lignes = rentabiliteParGroupe(operations, du, au, cle).slice(0, 15).map((g) => C.ligneCliquable({
      titre: libelles[cle](g.cle),
      detail: t('argent.rentab.detail', { n: g.n, ca: iso(formatDzd(g.caDzd)), pct: g.pct === null ? '—' : String(g.pct).replace('.', ',') }),
      badge: C.badge(formatDzd(g.margeDzd), g.margeDzd < 0 ? 'danger' : 'bon'),
    }));
    return C.blocDetails(t(`argent.rentab.par.${cle}`), [C.liste(lignes, { vide: t('argent.rentab.vide') })]);
  });
  return C.carte({ id: 'res-rentabilite', titre: t('argent.rentab.titre'), sousTitre: t('argent.rentab.aide'), enfants: blocs });
}
