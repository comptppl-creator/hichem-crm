// =============================================================================
// src/ui/equipe-evaluation.js — Équipe › Évaluation des primes (admin), ARCHITECTURE §7.20 et §9.
//
// Un mois : contrôle du budget (bénéfice réel, plafond), récapitulatif des employés, grille de chaque employé
// (scores calculés depuis les données + saisies du responsable : retards, erreurs non imputables, ajustement
// borné, justification obligatoire), validation (le mois est alors figé), réouverture tracée, historique,
// méthode et réglages de la grille. Calculs : core/evaluation-primes.js. Écritures : data/metier.js.
// Aucune entrée de menu en plus : sous-route #/equipe/evaluation, réservée à l'admin (SOUS_ROUTES_ADMIN).
// =============================================================================
import * as C from './composants.js';
import { t, formatDate } from '../i18n/index.js';
import { CRITERES_EVALUATION, POSTES_EVALUATION } from '../core/constants.js';
import { formatDzd } from '../core/money.js';
import { decalerMois, jourDe, moisDe } from '../core/dates.js';
import {
  beneficeReelMois, erreursValidation, evaluerMois, historique, reglageEvaluation, resultatAFiger, LONGUEUR_MIN_JUSTIFICATION,
} from '../core/evaluation-primes.js';
import { validerReglages } from '../core/validation.js';

let modulesData = null;
function donnees() {
  modulesData ??= Promise.all([import('../data/metier.js'), import('../data/chargements.js'), import('../data/reglages.js')])
    .then(([m, c, r]) => ({ metier: m, chargements: c, reglages: r }))
    .catch((e) => { modulesData = null; throw e; });
  return modulesData;
}

const dzd = (n) => C.isoler(formatDzd(n));
const kv = (libelle, valeur, id) => C.el('div', { class: 'kv', id }, C.el('dt', { text: libelle }), ' ', C.el('dd', { text: valeur }));
const listeKv = (...lignes) => C.el('dl', { class: 'kv-liste' }, lignes.filter(Boolean));
const discret = (texte, id) => C.el('p', { class: 'texte-discret', text: texte, id });
const libelleMois = (mois) => `${t(`equipe.mois.${mois.slice(5, 7)}`)} ${mois.slice(0, 4)}`;
const nomDe = (id, employes) => employes.find((e) => e.id === id)?.nom || C.libelleExecutant(id) || id;
const pct = (dixiemes) => String(dixiemes / 10).replace('.', ',');

function optionsMois(today, n = 12) {
  const courant = moisDe(today);
  return Array.from({ length: n }, (_, i) => { const m = decalerMois(courant, -i); return { valeur: m, libelle: libelleMois(m) }; });
}

// =============================================================================
// Écran
// =============================================================================
export async function ecranEvaluation(conteneur, ctx) {
  const vie = { actif: true };
  const today = ctx.today();
  const cMois = C.champ({ nom: 'mois', libelle: t('equipe.perf.mois'), type: 'select', options: optionsMois(today) });
  cMois.input.removeChild(cMois.input.firstElementChild);
  cMois.input.value = moisDe(today);
  const zone = C.el('div', { class: 'pile', id: 'eval-zone' });

  const charger = async () => {
    const mois = cMois.lire() ?? moisDe(today);
    C.vider(zone).append(C.chargement());
    try {
      const d = await donnees();
      const lu = await d.chargements.chargerEvaluation(mois);
      if (!vie.actif) return;
      C.vider(zone).append(...rendre(lu, mois, d, ctx, charger));
    } catch (e) {
      if (!vie.actif) return;
      console.error(e);
      C.vider(zone).append(C.erreurLisible(e, { reessayer: charger }));
    }
  };
  cMois.input.addEventListener('change', charger);
  C.vider(conteneur).append(C.titreEcran(t('equipe.eval.titre'), { sousTitre: t('equipe.eval.sous_titre'), retour: '#/equipe' }),
    C.el('div', { class: 'pile' }, C.carte({ enfants: [cMois.el] }), zone));
  await charger();
  return () => { vie.actif = false; };
}

function rendre(lu, mois, d, ctx, recharger) {
  const pe = reglageEvaluation(ctx.reglages);
  const doc = lu.evaluation;
  const fige = doc?.etat === 'valide' && doc.resultat && typeof doc.resultat === 'object';
  const employes = lu.employes ?? [];
  const benef = beneficeReelMois({ operations: lu.operations, ventes: lu.ventes, depenses: lu.depensesMois }, mois);
  const provisoire = mois >= moisDe(ctx.today());

  // Saisies en cours (modifiables seulement en brouillon) : copie des saisies enregistrées.
  const saisies = JSON.parse(JSON.stringify(doc?.saisies ?? {}));
  const calculer = () => evaluerMois({
    mois, employes, operations: lu.operations, reclamations: lu.reclamations, tachesPerf: lu.tachesPerf,
    absences: lu.absences ?? [], saisies, reglage: pe, beneficeDzd: benef.beneficeDzd,
  });

  // Ordre d'affichage : la gérante d'abord, puis par nom.
  const rang = (l) => (l.poste === 'gerante' ? 0 : 1);
  const ordre = (a, b) => rang(a) - rang(b) || nomDe(a.employeId, employes).localeCompare(nomDe(b.employeId, employes));
  // Vue figée : le résultat enregistré à la validation (aucun recalcul).
  const vue = () => {
    if (!fige) { const ev = calculer(); return { ...ev, lignes: [...ev.lignes].sort(ordre) }; }
    const r = doc.resultat;
    return {
      lignes: Object.entries(r.lignes ?? {}).map(([employeId, l]) => ({ employeId, ...l, manquants: [] })).sort(ordre),
      budget: { ...r, partConserveePct: (r.partConserveeDixiemes ?? 1000) / 10 },
    };
  };

  const zBudget = C.el('div', { class: 'pile' });
  const zRecap = C.el('div', { class: 'pile' });
  const zScores = new Map();
  const rafraichir = () => {
    const ev = vue();
    C.vider(zBudget).append(carteBudget(ev.budget, { provisoire: provisoire && !fige, fige, benef }));
    C.vider(zRecap).append(carteRecap(ev.lignes, employes));
    for (const l of ev.lignes) zScores.get(l.employeId)?.replaceChildren(...blocScores(l, pe));
    return ev;
  };

  const ev0 = vue();
  const cartesEmployes = ev0.lignes.map((l) => {
    const z = C.el('div', { class: 'pile' });
    zScores.set(l.employeId, z);
    return carteEmploye(l, { z, lu, mois, pe, fige, doc, saisies, rafraichir, employes });
  });
  rafraichir();

  const etat = carteEtat({ doc, fige, mois, d, ctx, recharger, saisies, calculer, pe, provisoire, nbLignes: ev0.lignes.length });
  const sansEvalues = ev0.lignes.length === 0
    ? C.etatVide({ titre: t('equipe.eval.aucun'), texte: t('equipe.eval.aucun_aide'), icone: 'equipe' }) : null;
  return [
    // PC : état + budget à côté du récapitulatif, fiches des employés en grille.
    C.el('div', { class: 'col-pc' }, etat, zBudget),
    C.el('div', { class: 'col-pc' }, zRecap),
    sansEvalues,
    cartesEmployes.length ? C.el('div', { class: 'eval-grille' }, cartesEmployes) : null,
    carteHistorique(lu.evaluations ?? [], employes),
    carteMethode(pe),
    carteReglages(pe, employes, d, ctx, recharger),
  ].filter(Boolean);
}

// -----------------------------------------------------------------------------
// État du mois + actions (enregistrer, valider, rouvrir)
// -----------------------------------------------------------------------------
function carteEtat({ doc, fige, mois, d, ctx, recharger, saisies, calculer, pe, provisoire, nbLignes }) {
  const enfants = [];
  if (fige) {
    enfants.push(C.el('p', {}, C.badge(t('equipe.eval.etat.valide', { date: formatDate(jourDe(doc.valideLe)) }), 'bon')),
      discret(t('equipe.eval.fige_aide')),
      C.bouton({ libelle: t('equipe.eval.rouvrir'), variante: 'secondaire', id: 'btn-eval-rouvrir', onClick: () => rouvrir(mois, d, ctx, recharger) }));
  } else {
    enfants.push(C.el('p', {}, C.badge(t('equipe.eval.etat.brouillon'), 'alerte')));
    if (doc?.rouverture?.motif) {
      enfants.push(discret(t('equipe.eval.rouvert', { date: formatDate(jourDe(doc.rouverture.le)), motif: doc.rouverture.motif })));
    }
    if (provisoire) enfants.push(discret(t('equipe.eval.provisoire_aide')));
    if (nbLignes) {
      enfants.push(
        C.bouton({ libelle: t('equipe.eval.enregistrer'), variante: 'secondaire', id: 'btn-eval-enregistrer', plein: true,
          onClick: async () => {
            try { await d.metier.enregistrerEvaluationPrimes(mois, saisies); ctx.toast(t('equipe.eval.enregistre_ok'), 'succes'); await recharger(); } catch (e) { ctx.toast(C.messageErreur(e), 'erreur'); }
          } }),
        C.bouton({ libelle: t('equipe.eval.valider'), variante: 'principal', id: 'btn-eval-valider', plein: true,
          onClick: () => valider({ mois, d, ctx, recharger, saisies, calculer, pe, provisoire }) }),
        discret(t('equipe.eval.valider_aide', { n: LONGUEUR_MIN_JUSTIFICATION })));
    }
  }
  return C.carte({ id: 'eval-etat', titre: libelleMois(mois), ton: fige ? undefined : 'alerte', enfants });
}

async function valider({ mois, d, ctx, recharger, saisies, calculer, pe, provisoire }) {
  const ev = calculer();
  const manque = erreursValidation(ev, saisies);
  if (manque.length) {
    for (const m of manque) {
      const champ = document.querySelector(`[name="eval-justif-${m.employeId}"]`);
      champ?.closest('.champ')?.classList.add('champ-invalide');
      const err = champ?.closest('.champ')?.querySelector('.champ-erreur');
      if (err) { err.textContent = t('equipe.eval.justif_requise', { n: LONGUEUR_MIN_JUSTIFICATION }); err.hidden = false; }
    }
    document.querySelector(`[name="eval-justif-${manque[0].employeId}"]`)?.focus();
    ctx.toast(t('equipe.eval.justif_manquantes', { n: manque.length }), 'erreur');
    return;
  }
  const message = t(provisoire ? 'equipe.eval.valider_confirmer_provisoire' : 'equipe.eval.valider_confirmer',
    { mois: libelleMois(mois), total: dzd(ev.budget.totalFinalDzd), budget: dzd(ev.budget.budgetDzd) });
  if (!(await ctx.confirmer(message, { ok: t('equipe.eval.valider') }))) return;
  try {
    await d.metier.validerEvaluationPrimes(mois, { saisies, resultat: resultatAFiger(ev, pe) });
    ctx.toast(t('equipe.eval.valide_ok'), 'succes');
    await recharger();
  } catch (e) { ctx.toast(C.messageErreur(e), 'erreur'); }
}

async function rouvrir(mois, d, ctx, recharger) {
  const cMotif = C.champ({ nom: 'motif', libelle: t('equipe.eval.motif_rouvrir'), requis: true, longueurMax: 300 });
  const resume = C.el('div', { class: 'form-resume', hidden: true, tabIndex: -1, attrs: { role: 'alert' } });
  const ok = await C.ouvrirModale({
    titre: t('equipe.eval.rouvrir'),
    contenu: C.el('div', { class: 'formulaire' }, C.el('p', { class: 'modale-texte', text: t('equipe.eval.rouvrir_aide') }), resume, cMotif.el),
    boutons: [
      { libelle: t('equipe.eval.rouvrir'), valeur: 'ok', variante: 'principal',
        avant: async () => {
          if (!cMotif.lire()) { cMotif.erreur(t('erreur.requis')); cMotif.focus(); return false; }
          try { await d.metier.rouvrirEvaluationPrimes(mois, cMotif.lire()); return true; } catch (e) {
            C.vider(resume).append(C.el('strong', { text: C.messageErreur(e) })); resume.hidden = false; return false;
          }
        } },
      { libelle: t('bouton.annuler'), valeur: null, variante: 'discret' },
    ],
  });
  if (ok === 'ok') { ctx.toast(t('equipe.eval.rouvert_ok'), 'succes'); await recharger(); }
}

// -----------------------------------------------------------------------------
// Budget et récapitulatif
// -----------------------------------------------------------------------------
function carteBudget(b, { provisoire, fige, benef }) {
  const respecte = b.totalFinalDzd <= b.budgetDzd;
  const regle = t(`equipe.eval.regle.${b.regle}`, { part: pct(Math.round((b.partConserveePct ?? 100) * 10)) });
  return C.carte({
    id: 'eval-budget', titre: t('equipe.eval.budget.titre'),
    enfants: [
      listeKv(
        kv(provisoire ? t('equipe.eval.budget.benefice_provisoire') : t('equipe.eval.budget.benefice'), dzd(b.beneficeDzd), 'eval-benefice'),
        kv(t('equipe.eval.budget.plafond', { pct: b.pctBudget }), dzd(b.budgetDzd), 'eval-plafond'),
        kv(t('equipe.eval.budget.calcule'), dzd(b.totalCalculeDzd), 'eval-total-calcule'),
        kv(t('equipe.eval.budget.final'), dzd(b.totalFinalDzd), 'eval-total-final'),
        kv(t('equipe.eval.budget.marge'), dzd(b.margeDzd), 'eval-marge')),
      C.el('p', {}, C.badge(respecte ? t('equipe.eval.budget.respecte') : t('equipe.eval.budget.depasse'), respecte ? 'bon' : 'danger')),
      discret(regle, 'eval-regle'),
      fige ? null : discret(t('equipe.eval.budget.source', { primes: dzd(benef.primesPayeesDzd) })),
    ],
  });
}

function carteRecap(lignes, employes) {
  const items = lignes.map((l) => C.ligneCliquable({
    id: `eval-recap-${l.employeId}`,
    titre: `${nomDe(l.employeId, employes)} — ${dzd(l.primeFinaleDzd)}`,
    detail: [
      t(`equipe.eval.poste.${l.poste}`), t('equipe.eval.sur100', { n: l.total }), t(`equipe.eval.palier.${l.palier}`),
      l.primeFinaleDzd !== l.primeCalculeeDzd ? t('equipe.eval.avant_plafond', { montant: dzd(l.primeCalculeeDzd) }) : null,
    ].filter(Boolean).join(' · '),
    ton: l.primeFinaleDzd > 0 ? 'bon' : 'neutre',
  }));
  return C.carte({ id: 'eval-recap', titre: t('equipe.eval.recap'), enfants: [C.liste(items, { etiquette: t('equipe.eval.recap') })] });
}

// -----------------------------------------------------------------------------
// Grille d'un employé
// -----------------------------------------------------------------------------
function detailCritere(c, m) {
  switch (c) {
    case 'qualite': return m.executes ? t('equipe.eval.mesure.qualite', { erreurs: (m.erreursOps ?? 0) + (m.reclamationsImputables ?? 0), n: m.executes, exclues: m.erreursExclues ?? 0 }) : t('equipe.eval.mesure.non_mesurable');
    case 'productivite': return m.objectifEffectif ? t('equipe.eval.mesure.productivite', { volume: m.volume ?? 0, objectif: m.objectifEffectif, source: t(`equipe.eval.source.${m.objectifSource ?? 'aucun'}`) }) : t('equipe.eval.mesure.sans_objectif');
    case 'assiduite': return t('equipe.eval.mesure.assiduite', { nj: m.absencesNonJustifiees ?? 0, j: m.absencesJustifiees ?? 0, r: m.retards ?? 0 });
    case 'verifications': return m.opsEquipe ? t('equipe.eval.mesure.verifications', { v: m.opsVerifiees ?? 0, n: m.opsEquipe }) : t('equipe.eval.mesure.non_mesurable');
    case 'suivi': return m.reclamationsTotal ? t('equipe.eval.mesure.suivi', { r: m.reclamationsResolues ?? 0, n: m.reclamationsTotal }) : t('equipe.eval.mesure.non_mesurable');
    case 'equipe': return t('equipe.eval.mesure.equipe');
    default: return '';
  }
}

function blocScores(l, pe) {
  const m = l.mesures ?? {};
  const lignes = (CRITERES_EVALUATION[l.poste] ?? []).map((c) => {
    const s = l.scores?.[c];
    return C.el('div', { class: 'pile', id: `eval-${l.employeId}-${c}` },
      kv(t('equipe.eval.critere_poids', { critere: t(`equipe.eval.critere.${c}`), poids: l.poids?.[c] ?? 0 }),
        s === null || s === undefined ? t('equipe.eval.non_mesurable') : t('equipe.eval.sur100', { n: s })),
      discret(detailCritere(c, m)));
  });
  const max = pe.palierMax?.[l.poste] ?? 4;
  return [
    C.el('dl', { class: 'kv-liste' }, lignes),
    listeKv(
      kv(t('equipe.eval.score_brut'), t('equipe.eval.sur100', { n: l.scoreBrut })),
      l.ajustement ? kv(t('equipe.eval.ajustement'), (l.ajustement > 0 ? '+' : '') + String(l.ajustement)) : null,
      kv(t('equipe.eval.total'), t('equipe.eval.sur100', { n: l.total }), `eval-total-${l.employeId}`),
      kv(t('equipe.eval.palier_titre'), t(`equipe.eval.palier.${l.palier}`), `eval-palier-${l.employeId}`),
      kv(t('equipe.eval.prime_calculee'), dzd(l.primeCalculeeDzd)),
      kv(t('equipe.eval.prime_finale'), dzd(l.primeFinaleDzd), `eval-prime-${l.employeId}`)),
    l.palierPlafonne ? discret(t('equipe.eval.palier_plafonne', { n: max, poste: t(`equipe.eval.poste.${l.poste}`) })) : null,
    (l.manquants ?? []).includes('objectif_relatif') ? discret(t('equipe.eval.note.objectif_relatif')) : null,
    (l.manquants ?? []).includes('aucune_mesure') ? discret(t('equipe.eval.note.aucune_mesure')) : null,
  ].filter(Boolean);
}

function carteEmploye(l, { z, lu, mois, pe, fige, doc, saisies, rafraichir, employes }) {
  const id = l.employeId;
  const enfants = [z];
  if (fige) {
    const s = doc.saisies?.[id] ?? {};
    enfants.push(C.el('div', { class: 'pile', id: `eval-justif-fige-${id}` },
      C.el('p', { class: 'champ-libelle', text: t('equipe.eval.justification') }),
      C.el('p', { text: s.justification || '—' }),
      s.justifieLe ? discret(t('equipe.eval.justifie_le', { date: formatDate(jourDe(s.justifieLe)) })) : null));
  } else {
    enfants.push(formulaireSaisie(l, { lu, mois, pe, saisies, rafraichir }));
  }
  return C.carte({ id: `eval-${id}`, titre: nomDe(id, employes), sousTitre: t(`equipe.eval.poste.${l.poste}`), enfants });
}

function formulaireSaisie(l, { lu, mois, pe, saisies, rafraichir }) {
  const id = l.employeId;
  saisies[id] ??= {};
  const s = saisies[id];
  const maj = () => rafraichir();
  const amax = pe.ajustementMax ?? 0;

  const cRetards = C.champ({ nom: `eval-retards-${id}`, libelle: t('equipe.eval.retards'), aide: t('equipe.eval.retards_aide', { n: pe.penaliteRetard }),
    inputmode: 'numeric', valeur: String(s.retards ?? 0) });
  cRetards.input.addEventListener('input', () => {
    const v = cRetards.lire();
    if (v === null || /^\d{1,2}$/.test(v)) { cRetards.erreur(null); s.retards = v === null ? 0 : Math.min(31, Number(v)); maj(); } else cRetards.erreur(t('erreur.entier_attendu'));
  });
  const opts = [];
  for (let k = -amax; k <= amax; k++) opts.push({ valeur: String(k), libelle: k > 0 ? `+${k}` : String(k) });
  const cAjust = amax > 0 ? C.champ({ nom: `eval-ajust-${id}`, libelle: t('equipe.eval.ajustement'), aide: t('equipe.eval.ajustement_aide', { n: amax }),
    type: 'select', options: opts, valeur: String(Math.max(-amax, Math.min(amax, s.ajustement ?? 0))) }) : null;
  if (cAjust) {
    cAjust.input.removeChild(cAjust.input.firstElementChild);
    cAjust.input.value = String(Math.max(-amax, Math.min(amax, s.ajustement ?? 0)));
    cAjust.input.addEventListener('change', () => { s.ajustement = Number(cAjust.input.value); maj(); });
  }

  // Erreurs et réclamations de l'employé : case « non imputable » (erreur d'organisation, exclue du calcul).
  const opsErr = (lu.operations ?? []).filter((o) => o.executePar === id && Number(o.nbErreurs) > 0 && String(o.jourExecution ?? '').slice(0, 7) === mois);
  const recl = (lu.reclamations ?? []).filter((r) => r.executePar === id && r.cible !== 'compte' && String(r.date ?? '').slice(0, 7) === mois);
  const caseExclusion = (cle, item, libelle) => {
    s[cle] ??= [];
    const entree = C.el('input', { type: 'checkbox', id: `excl-${id}-${item.id}`, class: 'ver-case', checked: s[cle].includes(item.id), aria: { label: libelle } });
    entree.addEventListener('change', () => {
      s[cle] = entree.checked ? [...new Set([...s[cle], item.id])] : s[cle].filter((x) => x !== item.id);
      maj();
    });
    return C.el('label', { class: 'ver-select', attrs: { for: `excl-${id}-${item.id}` } }, entree, C.el('span', { text: libelle }));
  };
  const exclusions = [
    ...opsErr.map((o) => caseExclusion('exclusionsOps', o, t('equipe.eval.excl_op', { client: o.clientNom ?? '', date: formatDate(o.jourExecution), motif: o.erreur?.motif ?? '' }))),
    ...recl.map((r) => caseExclusion('exclusionsRecl', r, t('equipe.eval.excl_recl', { date: formatDate(r.date), motif: r.motif ?? '' }))),
  ];

  const cJustif = C.champ({ nom: `eval-justif-${id}`, libelle: t('equipe.eval.justification'), aide: t('equipe.eval.justification_aide', { n: LONGUEUR_MIN_JUSTIFICATION }),
    type: 'textarea', requis: true, longueurMax: 1000, valeur: s.justification ?? '' });
  cJustif.input.addEventListener('input', () => { s.justification = cJustif.input.value; });

  return C.blocDetails(t('equipe.eval.saisie_titre'), [
    C.el('div', { class: 'formulaire' }, cRetards.el, cAjust?.el ?? null,
      exclusions.length ? C.el('div', { class: 'pile' }, C.el('p', { class: 'champ-libelle', text: t('equipe.eval.exclusions') }), discret(t('equipe.eval.exclusions_aide')), ...exclusions) : null,
      cJustif.el),
  ], { ouvert: !s.justification });
}

// -----------------------------------------------------------------------------
// Historique, méthode, réglages
// -----------------------------------------------------------------------------
function carteHistorique(docs, employes) {
  const h = historique(docs);
  const items = h.map((x) => C.ligneCliquable({
    id: `eval-hist-${x.mois}`,
    titre: `${libelleMois(x.mois)} — ${x.etat === 'valide' ? dzd(x.totalFinalDzd ?? 0) : t('equipe.eval.etat.brouillon')}`,
    detail: x.lignes.map((l) => t('equipe.eval.hist_ligne', { nom: nomDe(l.employeId, employes), total: l.total, palier: l.palier, prime: dzd(l.primeFinaleDzd) })).join(' · '),
    ton: x.etat === 'valide' ? 'bon' : 'neutre',
  }));
  return C.carte({ id: 'eval-historique', titre: t('equipe.eval.historique'), enfants: [C.liste(items, { vide: t('equipe.eval.historique_vide') })] });
}

function carteMethode(pe) {
  const p = pe.paliers;
  const lignes = [
    t('equipe.eval.methode.score'),
    ...p.map((x, i) => t('equipe.eval.methode.palier', { n: i + 1, libelle: t(`equipe.eval.palier.${i + 1}`), min: x.min, prime: dzd(x.primeDzd) })),
    t('equipe.eval.methode.sous', { min: p[0].min }),
    t('equipe.eval.methode.postes', { max: pe.palierMax.media_buyer }),
    t('equipe.eval.methode.poids_mb', { ...pe.poids.media_buyer }),
    t('equipe.eval.methode.poids_g', { ...pe.poids.gerante }),
    t('equipe.eval.methode.qualite', { bon: pe.tauxErreurBon, max: pe.tauxErreurMax }),
    t('equipe.eval.methode.productivite', { part: pe.partObjectifGerante, jours: pe.joursOuvres }),
    t('equipe.eval.methode.assiduite', { abs: pe.penaliteAbsence, retard: pe.penaliteRetard }),
    t('equipe.eval.methode.gerante', { bas: pe.verifBas, haut: pe.verifHaut }),
    t('equipe.eval.methode.budget', { pct: pe.pctBudget, min: dzd(pe.primeMinDzd), max: dzd(pe.primeMaxDzd) }),
    t('equipe.eval.methode.organisation'),
  ];
  return C.carte({ id: 'eval-methode', enfants: [C.blocDetails(t('equipe.eval.methode.titre'), lignes.map((x) => C.el('p', { text: x })))] });
}

const nomChamp = (chemin) => chemin.replace(/^primesEvaluees\./, 'pe_').replace(/\[(\d)\]\./g, '_$1_').replace(/\./g, '_');

function carteReglages(pe, employes, d, ctx, recharger) {
  const champs = [];
  const nombre = (chemin, libelle, valeur, aide) => {
    const c = C.champ({ nom: nomChamp(`primesEvaluees.${chemin}`), libelle, aide, inputmode: 'numeric', requis: true, valeur: String(valeur) });
    champs.push(c);
    return c;
  };
  const choix = (chemin, libelle, valeur, options) => {
    const c = C.champ({ nom: nomChamp(`primesEvaluees.${chemin}`), libelle, type: 'select', requis: true, valeur, options });
    champs.push(c);
    return c;
  };
  const titre = (cle) => C.el('h3', { class: 'carte-titre', text: t(cle) });
  const blocs = [];
  blocs.push(titre('equipe.eval.reg.g_budget'),
    nombre('pctBudget', t('equipe.eval.reg.pct'), pe.pctBudget, t('equipe.eval.reg.pct_aide')).el,
    nombre('primeMinDzd', t('equipe.eval.reg.min'), pe.primeMinDzd).el,
    nombre('primeMaxDzd', t('equipe.eval.reg.max'), pe.primeMaxDzd).el,
    nombre('arrondiDzd', t('equipe.eval.reg.arrondi'), pe.arrondiDzd).el,
    choix('utiliserPourPaie', t('equipe.eval.reg.paie'), pe.utiliserPourPaie ? 'oui' : 'non',
      [{ valeur: 'non', libelle: t('bouton.non') }, { valeur: 'oui', libelle: t('bouton.oui') }]).el,
    discret(t('equipe.eval.reg.paie_aide')));
  blocs.push(titre('equipe.eval.reg.g_paliers'));
  pe.paliers.forEach((p, i) => {
    blocs.push(nombre(`paliers[${i}].min`, t('equipe.eval.reg.palier_min', { n: i + 1, libelle: t(`equipe.eval.palier.${i + 1}`) }), p.min).el,
      nombre(`paliers[${i}].primeDzd`, t('equipe.eval.reg.palier_prime', { n: i + 1 }), p.primeDzd).el);
  });
  blocs.push(titre('equipe.eval.reg.g_postes'));
  const ids = [...new Set([...employes.filter((e) => e.actif !== false && e.sansPrime !== true).map((e) => e.id), ...Object.keys(pe.postes ?? {})])];
  const optPostes = POSTES_EVALUATION.map((p) => ({ valeur: p, libelle: t(`equipe.eval.poste.${p}`) }));
  for (const id of ids) blocs.push(choix(`postes.${id}`, nomDe(id, employes), pe.postes?.[id] ?? 'aucun', optPostes).el);
  for (const poste of ['gerante', 'media_buyer']) {
    blocs.push(nombre(`palierMax.${poste}`, t('equipe.eval.reg.palier_max', { poste: t(`equipe.eval.poste.${poste}`) }), pe.palierMax[poste]).el);
  }
  for (const poste of ['media_buyer', 'gerante']) {
    blocs.push(titre(`equipe.eval.reg.g_poids_${poste}`), discret(t('equipe.eval.reg.poids_aide')));
    for (const c of CRITERES_EVALUATION[poste]) blocs.push(nombre(`poids.${poste}.${c}`, t(`equipe.eval.critere.${c}`), pe.poids[poste]?.[c] ?? 0).el);
  }
  blocs.push(titre('equipe.eval.reg.g_seuils'),
    nombre('objectifs.media_buyer', t('equipe.eval.reg.objectif', { poste: t('equipe.eval.poste.media_buyer') }), pe.objectifs.media_buyer, t('equipe.eval.reg.objectif_aide')).el,
    nombre('objectifs.gerante', t('equipe.eval.reg.objectif', { poste: t('equipe.eval.poste.gerante') }), pe.objectifs.gerante, t('equipe.eval.reg.objectif_aide')).el,
    nombre('partObjectifGerante', t('equipe.eval.reg.part_gerante'), pe.partObjectifGerante).el,
    nombre('tauxErreurBon', t('equipe.eval.reg.erreur_bon'), pe.tauxErreurBon).el,
    nombre('tauxErreurMax', t('equipe.eval.reg.erreur_max'), pe.tauxErreurMax).el,
    nombre('verifBas', t('equipe.eval.reg.verif_bas'), pe.verifBas).el,
    nombre('verifHaut', t('equipe.eval.reg.verif_haut'), pe.verifHaut).el,
    nombre('penaliteAbsence', t('equipe.eval.reg.pen_absence'), pe.penaliteAbsence).el,
    nombre('penaliteRetard', t('equipe.eval.reg.pen_retard'), pe.penaliteRetard).el,
    nombre('joursOuvres', t('equipe.eval.reg.jours'), pe.joursOuvres).el,
    nombre('ajustementMax', t('equipe.eval.reg.ajust_max'), pe.ajustementMax).el);

  const lire = (v) => {
    const n = (nom) => { const x = v[nomChamp(`primesEvaluees.${nom}`)]; return x !== null && /^-?\d{1,10}$/.test(String(x)) ? Number(x) : x; };
    return {
      pctBudget: n('pctBudget'), primeMinDzd: n('primeMinDzd'), primeMaxDzd: n('primeMaxDzd'), arrondiDzd: n('arrondiDzd'),
      utiliserPourPaie: v[nomChamp('primesEvaluees.utiliserPourPaie')] === 'oui',
      paliers: pe.paliers.map((_, i) => ({ min: n(`paliers[${i}].min`), primeDzd: n(`paliers[${i}].primeDzd`) })),
      postes: Object.fromEntries(ids.map((id) => [id, v[nomChamp(`primesEvaluees.postes.${id}`)]])),
      palierMax: { gerante: n('palierMax.gerante'), media_buyer: n('palierMax.media_buyer') },
      poids: Object.fromEntries(['media_buyer', 'gerante'].map((p) => [p, Object.fromEntries(CRITERES_EVALUATION[p].map((c) => [c, n(`poids.${p}.${c}`)]))])),
      objectifs: { media_buyer: n('objectifs.media_buyer'), gerante: n('objectifs.gerante') },
      partObjectifGerante: n('partObjectifGerante'), tauxErreurBon: n('tauxErreurBon'), tauxErreurMax: n('tauxErreurMax'),
      verifBas: n('verifBas'), verifHaut: n('verifHaut'), penaliteAbsence: n('penaliteAbsence'), penaliteRetard: n('penaliteRetard'),
      joursOuvres: n('joursOuvres'), ajustementMax: n('ajustementMax'),
    };
  };
  const noms = new Set(champs.map((c) => c.nom));
  const versChamp = (chemin) => {
    const nom = nomChamp(chemin);
    if (noms.has(nom)) return nom;
    return champs.find((c) => c.nom.startsWith(`${nom}_`))?.nom ?? nom;
  };
  const form = C.formulaire({
    id: 'form-eval-reglages', champs, libelleEnvoyer: t('bouton.enregistrer'),
    valider: (v) => validerReglages({ primesEvaluees: lire(v) }).erreurs.map((e) => ({
      champ: versChamp(e.champ), code: e.code,
      message: /^primesEvaluees\.poids\.[a-z_]+$/.test(e.champ) ? t('equipe.eval.reg.somme100') : undefined,
    })),
    onEnvoyer: async (v) => {
      await d.reglages.ecrireReglages({ primesEvaluees: lire(v) });
      await ctx.rafraichirReglages();
      ctx.toast(t('equipe.eval.reg.ok'), 'succes');
      await recharger();
    },
  });
  // Les intertitres et aides s'insèrent avant les champs, dans l'ordre de `blocs`.
  const zoneChamps = C.el('div', { class: 'pile' }, blocs);
  form.el.insertBefore(zoneChamps, form.el.querySelector('.form-actions'));
  return C.carte({ id: 'eval-reglages', enfants: [C.blocDetails(t('equipe.eval.reg.titre'), [discret(t('equipe.eval.reg.aide')), form.el])] });
}

