// =============================================================================
// src/ui/suivi-argent.js — Suivi des paiements et des frais (sous-écran d'Argent, LECTURE SEULE).
//   #/argent/paiements   qui doit quoi : reste à payer par client, retards, promesses, avances, encaissements
//   #/argent/frais       où part l'argent : dépenses par catégorie, budgets, liste filtrée
// Listes à pages numérotées (listePaginee) ; totaux et pourcentages calculés sur l'ensemble filtré.
// Lectures Firestore limitées à la période choisie (dépenses, encaissements) ; les saisies restent dans Argent.
// Équipe (D21) : « Suivi des frais » réservé ; dans « Qui me doit ? », seulement SES encaissements.
// Textes : src/i18n/fr.suivi.js / ar.suivi.js (clés « suivi. »).
// =============================================================================
import * as C from './composants.js';
import { listePaginee } from './pagination.js';
import { donneesBonPaiement } from '../core/bon-paiement.js';
import { t, aCle, formatDate } from '../i18n/index.js';
import { formatDzd, formatUsd } from '../core/money.js';
import { CAISSES, CATEGORIES, CATEGORIES_PAIE } from '../core/constants.js';
import { budgetsCategories } from '../core/expenses.js';
import { PERIODES_SUIVI, periodeSuivi, dettesFiltrees, encaissementsFiltres, fraisFiltres } from '../core/suivi-argent.js';
import { encaissementsDe } from '../core/mon-encaisse.js';

const iso = C.isoler;
const libCaisse = (c) => t(`caisse.${c}`);
const libCategorie = (c) => (aCle(`categorie.${c}`) ? t(`categorie.${c}`) : c);
const MODES = ['dettes', 'retards', 'promesses', 'avances'];
const TONS_TRANCHE = { urgente: 'danger', ferme: 'alerte', douce: 'neutre' };

/** Liste déroulante de filtre. `toutLibelle` null : pas de choix « tout » (la valeur est toujours définie). */
function filtreSelect({ nom, libelle, options, valeur = '', toutLibelle, onChange }) {
  const c = C.champ({ nom, libelle, type: 'select', options, valeur });
  const premiere = c.input.options[0];
  if (toutLibelle === null) premiere.remove(); else premiere.textContent = toutLibelle;
  c.input.value = valeur;
  c.input.addEventListener('change', () => onChange(c.input.value));
  return c;
}

function filtreRecherche({ nom, libelle, aide, onChange }) {
  const c = C.champ({ nom, libelle, type: 'search', inputmode: 'search', placeholder: aide, autocomplete: 'off' });
  c.input.addEventListener('input', () => onChange(c.input.value));
  return c;
}

function navParties(actif, admin) {
  // Équipe (D21) : pas de « Suivi des frais » (total des dépenses de la société).
  const parties = admin ? ['paiements', 'frais'] : ['paiements'];
  return C.el('nav', { class: 'section', aria: { label: t('suivi.parties') },
    attrs: { style: `display:grid;grid-template-columns:repeat(${parties.length},1fr);gap:8px` } },
  parties.map((p) => {
    const a = C.lienBouton({ libelle: t(`suivi.onglet.${p}`), lien: `#/argent/${p}`, variante: p === actif ? 'principal' : 'secondaire', plein: true, id: `partie-${p}` });
    if (p === actif) a.setAttribute('aria-current', 'page');
    return a;
  }));
}

const optionsPeriode = () => PERIODES_SUIVI.map((p) => ({ valeur: p, libelle: t(`suivi.periode.${p}`) }));
const optionsCaisses = () => CAISSES.map((c) => ({ valeur: c, libelle: libCaisse(c) }));

export async function afficher(conteneur, ctx) {
  let actif = true;
  const admin = !!ctx.estAdmin;
  const partie = ctx.route?.sous === 'frais' ? 'frais' : 'paiements';
  const entete = (recharger) => C.titreEcran(t(`suivi.titre_${partie}`), {
    sousTitre: t('suivi.question'), retour: '#/argent/recus',
    actions: [C.bouton({ libelle: t('bouton.actualiser'), variante: 'discret', icone: 'rafraichir', onClick: recharger, id: 'btn-actualiser' })],
  });
  let periode = 'mois';

  const charger = async () => {
    if (!actif) return;
    if (partie === 'frais' && !admin) {
      C.vider(conteneur).append(entete(charger), C.etatVide({ titre: t('commun.reserve_titre'), texte: t('commun.reserve_texte'), icone: 'cadenas',
        action: { libelle: t('bouton.retour'), lien: '#/argent/recus' } }));
      return;
    }
    C.vider(conteneur).append(entete(charger), navParties(partie, admin), C.chargement());
    try {
      const [{ repos }, ch] = await Promise.all([import('../data/repo.js'), import('../data/chargements.js')]);
      const p = periodeSuivi(periode, ctx.today());
      const entre = { where: [['date', '>=', p.du], ['date', '<=', p.au]] };
      const d = partie === 'paiements'
        // Équipe (D21) : seulement SES encaissements (createdBy) ; les dettes des clients restent visibles (relances).
        // Lot 15 : seulement les clients qui doivent ou ont une avance (les compteurs et totaux portent sur eux).
        ? { clients: (await ch.chargerClientsNonSoldes()).clients,
          encaissements: ((l) => (admin ? l : encaissementsDe(l, ctx.session?.uid ?? null)))(await repos.encaissements.list(entre)) }
        : { depenses: await repos.depenses.list(entre) };
      if (!actif) return;
      const corps = partie === 'paiements' ? ecranPaiements(ctx, d, p, periode, changerPeriode) : ecranFrais(ctx, d, p, periode, changerPeriode);
      C.vider(conteneur).append(entete(charger), navParties(partie, admin), corps);
    } catch (e) {
      if (!actif) return;
      C.vider(conteneur).append(entete(charger), navParties(partie, admin), C.erreurLisible(e, { reessayer: charger }));
    }
  };
  function changerPeriode(code) { periode = code; return charger(); }
  await charger();
  return () => { actif = false; };
}
export const rendre = afficher;

// -----------------------------------------------------------------------------
// (A) Paiements
// -----------------------------------------------------------------------------
function ecranPaiements(ctx, d, p, codePeriode, changerPeriode) {
  const today = ctx.today();
  const f = { recherche: '', mode: 'dettes', caisse: '' };
  const zoneTotaux = C.el('div', { id: 'paiements-totaux' });
  const zoneModes = C.el('div', { class: 'section', id: 'paiements-modes', attrs: { style: 'display:grid;grid-template-columns:repeat(2,1fr);gap:8px' } });
  const aideMode = C.el('p', { class: 'texte-discret', id: 'paiements-mode-aide' });

  const ligneDette = (l) => {
    const c = l.client;
    const details = [];
    if (l.soldeDzd < 0) details.push(t('suivi.ligne.avance'));
    else if (l.jours === null) details.push(t('suivi.ligne.sans_date'));
    else details.push(t('suivi.ligne.anciennete', { jours: l.jours, tranche: t(`clients.tranche.${l.tranche}`) }));
    if (l.promesse) {
      details.push(t(l.promesseDepassee ? 'suivi.ligne.promesse_depassee' : 'suivi.ligne.promesse_en_cours',
        { montant: iso(formatDzd(l.promesse.montantDzd)), date: formatDate(l.promesse.date) }));
    }
    return C.ligneCliquable({
      id: `dette-${c.id}`, titre: c.nom || c.id, detail: details.join(' · '), lien: `#/clients/${encodeURIComponent(c.id)}`,
      badge: C.badge(formatDzd(Math.abs(l.soldeDzd)), l.soldeDzd < 0 ? 'bon' : (TONS_TRANCHE[l.tranche] ?? 'neutre')),
      ton: l.retard ? 'danger' : undefined,
    });
  };
  const dettes = listePaginee({ id: 'dettes', items: [], rendreLigne: ligneDette, etiquette: t('suivi.dettes_titre'),
    vide: C.etatVide({ titre: t('suivi.dettes_vide'), texte: t('suivi.dettes_vide_texte') }) });
  const encaisse = listePaginee({ id: 'encaissements', items: [], etiquette: t('suivi.encaissements_titre'),
    vide: C.etatVide({ titre: t('suivi.encaissements_vide'), texte: t('suivi.encaissements_vide_texte') }),
    rendreLigne: (e) => C.ligneCliquable({
      id: `enc-${e.id}`, titre: e.clientNom || t('commun.aucun'), lien: e.clientId ? `#/clients/${encodeURIComponent(e.clientId)}` : undefined,
      detail: [formatDate(e.date), libCaisse(e.caisse), e.caisse === 'usdt' ? iso(formatUsd(e.montantUsdCents)) : null].filter(Boolean).join(' · '),
      badge: C.badge(formatDzd(e.montantDzd), 'bon') }) });

  const maj = () => {
    const r = dettesFiltrees(d.clients, { today, mode: f.mode, recherche: f.recherche });
    const enc = encaissementsFiltres(d.encaissements, { du: p.du, au: p.au, caisse: f.caisse, recherche: f.recherche });
    C.vider(zoneTotaux).append(C.grilleChiffres([
      C.grosChiffre({ id: 'total-du', libelle: t(`suivi.total.${f.mode}`), valeur: formatDzd(r.totalDzd), large: true,
        ton: f.mode === 'avances' ? 'bon' : f.mode === 'dettes' ? 'alerte' : 'danger', detail: t('suivi.total.clients', { n: r.lignes.length }) }),
      C.grosChiffre({ id: 'total-encaisse', libelle: t('suivi.total_encaisse'), valeur: formatDzd(enc.totalDzd), large: true, ton: 'bon',
        detail: t('suivi.total_encaisse_detail', { n: enc.n }) }),
    ]));
    C.vider(zoneModes).append(...MODES.map((m) => C.bouton({ libelle: t(`suivi.mode.${m}`, { n: r.compteurs[m] }), id: `mode-${m}`,
      variante: m === f.mode ? 'principal' : 'secondaire', plein: true, onClick: () => { f.mode = m; maj(); } })));
    aideMode.textContent = f.mode === 'retards' ? t('suivi.mode_aide.retards') : '';
    aideMode.hidden = !aideMode.textContent;
    dettes.definir(r.lignes);
    encaisse.definir(enc.lignes);
  };

  const filtres = C.carte({ id: 'paiements-filtres', titre: t('suivi.filtres'), enfants: [
    filtreRecherche({ nom: 'rechercheClient', libelle: t('suivi.recherche_client'), aide: t('suivi.recherche_client_aide'), onChange: (v) => { f.recherche = v; maj(); } }).el,
    filtreSelect({ nom: 'periode', libelle: t('suivi.periode'), options: optionsPeriode(), valeur: codePeriode, toutLibelle: null, onChange: changerPeriode }).el,
    filtreSelect({ nom: 'caisse', libelle: t('suivi.caisse'), options: optionsCaisses(), toutLibelle: t('suivi.toutes'), onChange: (v) => { f.caisse = v; maj(); } }).el,
    zoneModes, aideMode,
  ] });
  maj();
  return C.el('div', { class: 'pile', id: 'suivi-paiements' }, filtres, zoneTotaux,
    C.carte({ titre: t('suivi.dettes_titre'), enfants: [dettes.el] }),
    C.carte({ titre: t('suivi.encaissements_titre'), enfants: [encaisse.el] }));
}

// -----------------------------------------------------------------------------
// (B) Frais
// -----------------------------------------------------------------------------
function barre({ id, titre, badgeTexte, ton, pct, detail }) {
  const w = Math.max(0, Math.min(100, pct));
  return C.el('div', { class: ['budget', `ton-${ton}`], id },
    C.el('div', { class: 'budget-tete' }, C.el('span', { class: 'budget-titre', text: titre }), C.badge(badgeTexte, ton)),
    C.el('div', { class: 'budget-barre', attrs: { role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(w), 'aria-label': titre } },
      C.el('span', { attrs: { style: `width:${w}%` } })),
    detail ? C.el('span', { class: 'budget-detail', text: detail }) : null);
}

function ecranFrais(ctx, d, p, codePeriode, changerPeriode) {
  const admin = !!ctx.estAdmin;
  const f = { recherche: '', categorie: '', caisse: '' };
  const zoneTotaux = C.el('div', { id: 'frais-totaux' });
  const zoneCategories = C.el('div', { class: 'pile', id: 'frais-categories' });
  const liste = listePaginee({ id: 'frais', items: [], etiquette: t('suivi.frais.liste'),
    vide: C.etatVide({ titre: t('suivi.frais.vide'), texte: t('suivi.frais.vide_texte') }),
    rendreLigne: (x) => C.ligneCliquable({
      id: `frais-${x.id}`, titre: x.libelle || libCategorie(x.categorie),
      detail: [formatDate(x.date), libCategorie(x.categorie), libCaisse(x.caisse), x.caisse === 'usdt' ? iso(formatUsd(x.montantUsdCents)) : null,
        x.chargeFixeId ? t('suivi.frais.charge_fixe') : null].filter(Boolean).join(' · '),
      badge: C.badge(formatDzd(x.montantDzd), CATEGORIES_PAIE.includes(x.categorie) ? 'info' : 'alerte'),
      // Admin : bon de paiement imprimable (A4) pour tout paiement sortant, avec le cachet s'il est importé.
      action: admin ? { libelle: t('bon.bouton'), onClick: async () => {
        const [ui, M] = await Promise.all([import('./bulletin-paie.js'), import('../data/cachet.js')]);
        const employe = x.employeId ? (d.employes ?? []).find((e) => e.id === x.employeId) ?? null : null;
        ui.ouvrirBonPaiement(ctx, donneesBonPaiement({ depense: x, employe, reglages: ctx.reglages, cachet: await M.lireCachet() }));
      } } : null }) });

  // Budgets mensuels : seulement quand la période est un mois entier (plafonds mensuels des Réglages).
  const budgets = () => {
    if (codePeriode !== 'mois' && codePeriode !== 'mois_prec') return C.el('p', { class: 'texte-discret', id: 'frais-budgets-note', text: t('suivi.frais.budgets_hors_mois') });
    const lignes = budgetsCategories(d.depenses, ctx.reglages?.budgetsDepenses, p.du, p.au);
    if (lignes.length === 0) return null;
    const tons = { ok: 'bon', alerte: 'alerte', depasse: 'danger' };
    return C.carte({ id: 'frais-budgets', titre: t('argent.budget.titre'), sousTitre: t('argent.budget.aide'), enfants: lignes.map((l) => barre({
      id: `budget-${l.categorie}`, titre: libCategorie(l.categorie), ton: tons[l.etat], pct: l.pct,
      badgeTexte: l.etat === 'depasse' ? t('argent.budget.depasse') : l.etat === 'alerte' ? t('argent.budget.alerte', { pct: l.pct }) : t('argent.budget.pct', { pct: l.pct }),
      detail: l.resteDzd >= 0
        ? t('argent.budget.detail', { depense: iso(formatDzd(l.depenseDzd)), plafond: iso(formatDzd(l.plafondDzd)), reste: iso(formatDzd(l.resteDzd)) })
        : t('argent.budget.detail_depasse', { depense: iso(formatDzd(l.depenseDzd)), plafond: iso(formatDzd(l.plafondDzd)), exces: iso(formatDzd(-l.resteDzd)) }) })) });
  };
  const zoneBudgets = C.el('div', { id: 'frais-budgets-zone' }, budgets());

  const maj = () => {
    const r = fraisFiltres(d.depenses, { du: p.du, au: p.au, categorie: f.categorie, caisse: f.caisse, recherche: f.recherche, inclurePaie: admin });
    C.vider(zoneTotaux).append(C.grilleChiffres([
      C.grosChiffre({ id: 'frais-total', libelle: t('suivi.frais.total'), valeur: formatDzd(r.totalDzd), large: true, ton: 'alerte',
        detail: t('suivi.frais.total_detail', { n: r.n }) }),
    ]));
    C.vider(zoneCategories);
    if (r.parCategorie.length) zoneCategories.append(C.carte({ id: 'frais-par-categorie', titre: t('suivi.frais.categories'),
      enfants: r.parCategorie.map((g) => barre({ id: `cat-${g.categorie}`, titre: libCategorie(g.categorie), ton: 'info', pct: g.pct,
        badgeTexte: formatDzd(g.totalDzd), detail: `${t('suivi.frais.part', { pct: g.pct })} · ${t('suivi.frais.total_detail', { n: g.n })}` })) }));
    liste.definir(r.lignes);
  };

  const categories = CATEGORIES.filter((c) => admin || !CATEGORIES_PAIE.includes(c)).map((c) => ({ valeur: c, libelle: libCategorie(c) }));
  const filtres = C.carte({ id: 'frais-filtres', titre: t('suivi.filtres'), enfants: [
    filtreRecherche({ nom: 'rechercheFrais', libelle: t('suivi.recherche_frais'), aide: t('suivi.recherche_frais_aide'), onChange: (v) => { f.recherche = v; maj(); } }).el,
    filtreSelect({ nom: 'periode', libelle: t('suivi.periode'), options: optionsPeriode(), valeur: codePeriode, toutLibelle: null, onChange: changerPeriode }).el,
    filtreSelect({ nom: 'categorie', libelle: t('suivi.categorie'), options: categories, toutLibelle: t('suivi.toutes'), onChange: (v) => { f.categorie = v; maj(); } }).el,
    filtreSelect({ nom: 'caisse', libelle: t('suivi.caisse'), options: optionsCaisses(), toutLibelle: t('suivi.toutes'), onChange: (v) => { f.caisse = v; maj(); } }).el,
  ] });
  maj();
  return C.el('div', { class: 'pile', id: 'suivi-frais' }, filtres, zoneTotaux, zoneBudgets, zoneCategories,
    C.carte({ titre: t('suivi.frais.liste'), enfants: [liste.el] }));
}
