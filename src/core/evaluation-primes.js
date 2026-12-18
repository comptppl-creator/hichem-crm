// Primes mensuelles ÉVALUÉES (docs/ARCHITECTURE.md §7.20) — logique pure.
//
// Système AJOUTÉ à côté des modes Équipe / classique (bonuses.js), qui restent inchangés.
// Chaque employé évalué (poste réglé dans `primesEvaluees.postes`) reçoit un score sur 100 calculé à partir
// des données du CRM (sponsorings exécutés, erreurs, réclamations, tâches manuelles, absences, vérifications)
// + quelques saisies du responsable (retards, erreurs non imputables, ajustement borné, justification).
// Score → palier (4 paliers fixes) → prime ; total plafonné à `pctBudget` % du bénéfice réel du mois.
//
// Tous les montants sont des dinars ENTIERS ; une valeur calculée n'est arrondie qu'une fois (money.arrondi).
import { DEFAUTS_REGLAGES, STATUTS_REALISES, CRITERES_EVALUATION, fusionnerReglages } from './constants.js';
import { entier, arrondi, round1 } from './money.js';
import { bornesMois, dansPeriode, estMois } from './dates.js';
import { tachesParEmploye } from './bonuses.js';
import { resultatPeriode } from './resultat.js';

export const LONGUEUR_MIN_JUSTIFICATION = 10;
export const ETATS_EVALUATION = ['brouillon', 'valide'];
const CRITERES_TRAVAIL = (poste) => CRITERES_EVALUATION[poste].filter((c) => c !== 'assiduite');

const liste = (v) => (Array.isArray(v) ? v : []);
const borne = (x, min, max) => Math.min(max, Math.max(min, x));
const entierPos = (v) => Math.max(0, entier(v));

/** Réglage `primesEvaluees` complet (défauts + document). Accepte les réglages complets ou `null`. */
export function reglageEvaluation(reglages) {
  return fusionnerReglages(reglages ?? {}).primesEvaluees;
}

/** Poste évalué de l'employé, ou `null` (inactif, sans prime, poste absent ou « aucun »). */
export function posteDe(employe, pe = DEFAUTS_REGLAGES.primesEvaluees) {
  if (!employe || typeof employe.id !== 'string' || employe.actif === false || employe.sansPrime === true) return null;
  const p = pe?.postes?.[employe.id];
  return p === 'gerante' || p === 'media_buyer' ? p : null;
}

/** Plus = mieux : x ≤ bas → 0 ; x ≥ haut → 100 ; linéaire entre les deux (entier). */
export function scoreLineaire(x, bas, haut) {
  if (!Number.isFinite(x)) return 0;
  if (x <= bas) return 0;
  if (x >= haut) return 100;
  return arrondi((100 * (x - bas)) / (haut - bas));
}

/** Moins = mieux : x ≤ bon → 100 ; x ≥ max → 0 ; linéaire entre les deux (entier). */
export function scoreInverse(x, bon, max) {
  if (!Number.isFinite(x)) return 0;
  if (x <= bon) return 100;
  if (x >= max) return 0;
  return arrondi((100 * (max - x)) / (max - bon));
}

/** Palier atteint (0 = sous le palier 1), limité au palier maximal du poste. */
export function palierDe(total, paliers, palierMax = 4) {
  const p = liste(paliers);
  let n = 0;
  for (let i = 0; i < p.length; i++) if (Number.isFinite(p[i]?.min) && total >= p[i].min) n = i + 1;
  return Math.min(n, borne(entier(palierMax), 0, 4));
}

/** Budget = pctBudget % du bénéfice, arrondi à l'inférieur ; bénéfice ≤ 0 ou illisible → 0. */
export function budgetPrimes(beneficeDzd, pctBudget) {
  const b = entier(beneficeDzd);
  const p = entier(pctBudget);
  if (b <= 0 || p <= 0) return 0;
  return Math.floor((b * p) / 100);
}

const versLeBas = (x, pas) => (pas > 1 ? Math.floor(x / pas) * pas : x);

/**
 * Plafonnement transparent. `lignes` = [{employeId, primeCalculeeDzd}].
 * - Total ≤ budget : rien ne change (règle 'aucune').
 * - Budget ≥ Σ minimums garantis (min(prime, primeMin) des primes > 0) : chacun garde son minimum ; la part
 *   au-dessus du minimum est réduite du même pourcentage pour tous (règle 'reduction_au_dessus_minimum').
 * - Budget < Σ minimums : le plafond prime sur le minimum ; chaque prime est réduite du même pourcentage
 *   (règle 'reduction_totale').
 * Les réductions sont arrondies à l'inférieur (`arrondiDzd`) : le total ne dépasse jamais le budget,
 * aucune prime ne dépasse sa prime calculée et l'ordre des primes est conservé.
 */
export function plafonner(lignes, budgetDzd, { primeMinDzd = 0, arrondiDzd = 1 } = {}) {
  const L = liste(lignes).map((l) => ({ employeId: l.employeId, primeCalculeeDzd: entierPos(l.primeCalculeeDzd) }));
  const B = entierPos(budgetDzd);
  const pas = Math.max(1, entier(arrondiDzd));
  const T = L.reduce((t, l) => t + l.primeCalculeeDzd, 0);
  if (T <= B) {
    return { lignes: L.map((l) => ({ ...l, primeFinaleDzd: l.primeCalculeeDzd })), totalCalculeDzd: T, totalFinalDzd: T,
      regle: 'aucune', plafonne: false, partConserveePct: 100 };
  }
  const min = entierPos(primeMinDzd);
  const garanti = (p) => (p > 0 ? Math.min(p, min) : 0);
  const G = L.reduce((t, l) => t + garanti(l.primeCalculeeDzd), 0);
  let res;
  let regle;
  let part;
  if (B >= G) {
    regle = 'reduction_au_dessus_minimum';
    const reste = B - G;
    const exces = T - G;
    part = round1((reste * 100) / exces);
    res = L.map((l) => {
      const g = garanti(l.primeCalculeeDzd);
      return { ...l, primeFinaleDzd: g + versLeBas(Math.floor(((l.primeCalculeeDzd - g) * reste) / exces), pas) };
    });
  } else {
    regle = 'reduction_totale';
    part = round1((B * 100) / T);
    res = L.map((l) => ({ ...l, primeFinaleDzd: versLeBas(Math.floor((l.primeCalculeeDzd * B) / T), pas) }));
  }
  return { lignes: res, totalCalculeDzd: T, totalFinalDzd: res.reduce((t, l) => t + l.primeFinaleDzd, 0), regle, plafonne: true, partConserveePct: part };
}

/**
 * Bénéfice réel du mois = résultat (resultat.resultatPeriode : CA − coût − dépenses) + primes payées dans le mois
 * (dépenses `prime`) : les primes se calculent AVANT primes, sinon payer une prime réduirait son propre budget.
 */
export function beneficeReelMois({ operations = [], ventes = [], depenses = [] } = {}, mois) {
  const { du, au } = bornesMois(mois);
  const r = resultatPeriode({ operations, ventes, depenses }, du, au);
  const primesPayeesDzd = liste(depenses)
    .filter((d) => d && d.categorie === 'prime' && typeof d.date === 'string' && dansPeriode(d.date, du, au))
    .reduce((t, d) => t + entier(d.montantDzd), 0);
  return { resultatDzd: r.resultatDzd, primesPayeesDzd, beneficeDzd: r.resultatDzd + primesPayeesDzd };
}

function saisieDe(saisies, id) {
  const s = saisies && typeof saisies === 'object' ? saisies[id] : null;
  const o = s && typeof s === 'object' ? s : {};
  return {
    retards: entierPos(o.retards),
    ajustement: entier(o.ajustement),
    justification: typeof o.justification === 'string' ? o.justification : '',
    exclusionsOps: new Set(liste(o.exclusionsOps).filter((x) => typeof x === 'string')),
    exclusionsRecl: new Set(liste(o.exclusionsRecl).filter((x) => typeof x === 'string')),
  };
}

const estExecutantConnu = (v) => typeof v === 'string' && v !== '' && v !== 'inconnu';

/**
 * Évalue chaque employé (voir §7.20 pour les formules). Renvoie un tableau de lignes :
 * { employeId, nom, poste, mesures, scores: {critère: int|null}, poids, scoreBrut, ajustement, total, palier,
 *   palierPlafonne, primeCalculeeDzd, manquants: string[] }.
 */
export function evaluerEmployes({ mois, employes = [], operations = [], reclamations = [], tachesPerf = [], absences = [],
  saisies = {}, reglage = DEFAUTS_REGLAGES.primesEvaluees } = {}) {
  const pe = fusionnerReglages({ primesEvaluees: reglage ?? {} }).primesEvaluees;
  const { du, au } = bornesMois(mois);
  const dansMois = (j) => typeof j === 'string' && dansPeriode(j, du, au);
  const evalues = liste(employes).map((e) => ({ e, poste: posteDe(e, pe) })).filter((x) => x.poste);
  const volumes = tachesParEmploye(operations, tachesPerf, du, au);
  const opsMois = liste(operations).filter((o) => o && dansMois(o.jourExecution));
  const reclMois = liste(reclamations).filter((r) => r && dansMois(r.date));
  const absMois = liste(absences).filter((a) => a && dansMois(a.date));

  const mb = evalues.filter((x) => x.poste === 'media_buyer');
  const moyenneMb = mb.length ? mb.reduce((t, x) => t + (volumes.get(x.e.id) ?? 0), 0) / mb.length : 0;
  const joursOuvres = Math.max(1, entier(pe.joursOuvres));

  const mesurer = (e, poste) => {
    const s = saisieDe(saisies, e.id);
    const manquants = [];
    // Qualité : erreurs imputables / sponsorings exécutés (une réclamation = une erreur, sans double compte).
    const exec = opsMois.filter((o) => o.executePar === e.id);
    const enErreur = exec.filter((o) => entier(o.nbErreurs) > 0);
    const opsErreur = enErreur.filter((o) => !s.exclusionsOps.has(o.id));
    const idsErreur = new Set(opsErreur.map((o) => o.id));
    const reclImputables = reclMois.filter((r) => r.executePar === e.id && r.cible !== 'compte'
      && !s.exclusionsRecl.has(r.id) && !(typeof r.operationId === 'string' && idsErreur.has(r.operationId)));
    const erreurs = opsErreur.length + reclImputables.length;
    const qualite = exec.length > 0 ? scoreInverse(Math.min(100, (erreurs * 100) / exec.length), entier(pe.tauxErreurBon), entier(pe.tauxErreurMax)) : null;
    if (qualite === null) manquants.push('qualite_non_mesurable');

    // Productivité : volume (sponsorings réalisés + tâches manuelles) / objectif, objectif réduit au prorata des absences.
    const volume = volumes.get(e.id) ?? 0;
    let objectif = 0;
    let objectifSource = 'aucun';
    if (entier(e.objectifMensuel) > 0) { objectif = entier(e.objectifMensuel); objectifSource = 'employe'; }
    else if (entier(pe.objectifs?.[poste]) > 0) { objectif = entier(pe.objectifs[poste]); objectifSource = 'reglage'; }
    else {
      const rel = poste === 'gerante' ? (moyenneMb * entier(pe.partObjectifGerante)) / 100 : moyenneMb;
      objectif = arrondi(rel);
      objectifSource = objectif > 0 ? 'relatif' : 'aucun';
    }
    if (objectifSource === 'aucun') manquants.push('objectif_absent');
    if (objectifSource === 'relatif') manquants.push('objectif_relatif');
    const absEmp = absMois.filter((a) => a.employeId === e.id);
    const joursAbsence = new Set(absEmp.map((a) => a.date));
    const nonJustifiees = new Set(absEmp.filter((a) => a.justifiee !== true).map((a) => a.date)).size;
    const objectifEffectif = arrondi((objectif * Math.max(0, joursOuvres - joursAbsence.size)) / joursOuvres);
    const productivite = objectifEffectif > 0 ? Math.min(100, arrondi((volume * 100) / objectifEffectif)) : null;

    // Assiduité : pénalités fixes par absence NON justifiée et par retard (saisi par le responsable).
    const assiduite = Math.max(0, 100 - entierPos(pe.penaliteAbsence) * nonJustifiees - entierPos(pe.penaliteRetard) * s.retards);

    return {
      s, manquants,
      mesures: {
        executes: exec.length, erreursOps: opsErreur.length, erreursExclues: enErreur.length - opsErreur.length,
        reclamationsImputables: reclImputables.length, volume, objectif, objectifSource, objectifEffectif,
        absencesJustifiees: joursAbsence.size - nonJustifiees, absencesNonJustifiees: nonJustifiees, retards: s.retards,
      },
      scores: { qualite, productivite, assiduite },
    };
  };

  const noter = (e, poste, m) => {
    const poids = pe.poids?.[poste] ?? {};
    let sw = 0;
    let swx = 0;
    for (const c of CRITERES_EVALUATION[poste]) {
      const v = m.scores[c];
      const w = entierPos(poids[c]);
      if (v === null || v === undefined || w === 0) continue;
      sw += w;
      swx += w * v;
    }
    const travailMesure = CRITERES_TRAVAIL(poste).some((c) => m.scores[c] !== null && m.scores[c] !== undefined);
    if (!travailMesure) m.manquants.push('aucune_mesure');
    const scoreBrut = travailMesure && sw > 0 ? arrondi(swx / sw) : 0;
    const amax = entierPos(pe.ajustementMax);
    const ajustement = borne(m.s.ajustement, -amax, amax);
    const total = borne(scoreBrut + ajustement, 0, 100);
    const sansMax = palierDe(total, pe.paliers, 4);
    const palier = palierDe(total, pe.paliers, pe.palierMax?.[poste] ?? 4);
    const prime = palier > 0 ? borne(entier(pe.paliers[palier - 1]?.primeDzd), entierPos(pe.primeMinDzd), entierPos(pe.primeMaxDzd)) : 0;
    const scores = Object.fromEntries(CRITERES_EVALUATION[poste].map((c) => [c, m.scores[c] ?? null]));
    return {
      employeId: e.id, nom: typeof e.nom === 'string' && e.nom ? e.nom : e.id, poste, mesures: m.mesures, scores,
      poids: Object.fromEntries(CRITERES_EVALUATION[poste].map((c) => [c, entierPos(poids[c])])),
      scoreBrut, ajustement, total, palier, palierPlafonne: sansMax > palier, primeCalculeeDzd: prime, manquants: m.manquants,
    };
  };

  // 1. Media buyers (leurs scores de productivité servent au critère « équipe » de la gérante).
  const res = new Map();
  for (const { e, poste } of evalues.filter((x) => x.poste === 'media_buyer')) res.set(e.id, noter(e, poste, mesurer(e, poste)));
  const prodMb = [...res.values()].map((l) => l.scores.productivite).filter((v) => v !== null);

  // 2. Gérante : + vérifications, suivi des réclamations et résultats de l'équipe.
  const realises = opsMois.filter((o) => STATUTS_REALISES.includes(o.statut) && estExecutantConnu(o.executePar));
  const verifiees = realises.filter((o) => typeof o.verifiePar === 'string' && o.verifiePar !== '').length;
  const resolues = reclMois.filter((r) => r.statut === 'resolue').length;
  for (const { e, poste } of evalues.filter((x) => x.poste === 'gerante')) {
    const m = mesurer(e, poste);
    m.mesures.opsEquipe = realises.length;
    m.mesures.opsVerifiees = verifiees;
    m.mesures.reclamationsTotal = reclMois.length;
    m.mesures.reclamationsResolues = resolues;
    m.scores.verifications = realises.length ? scoreLineaire((verifiees * 100) / realises.length, entier(pe.verifBas), entier(pe.verifHaut)) : null;
    m.scores.suivi = reclMois.length ? arrondi((resolues * 100) / reclMois.length) : null;
    m.scores.equipe = prodMb.length ? arrondi(prodMb.reduce((a, b) => a + b, 0) / prodMb.length) : null;
    for (const c of ['verifications', 'suivi', 'equipe']) if (m.scores[c] === null) m.manquants.push(`${c}_non_mesurable`);
    res.set(e.id, noter(e, poste, m));
  }
  // Ordre d'affichage : ordre des employés.
  return evalues.map((x) => res.get(x.e.id));
}

/** Évaluation complète du mois : lignes (avec prime finale) + contrôle du budget. */
export function evaluerMois(entree = {}) {
  const pe = fusionnerReglages({ primesEvaluees: entree.reglage ?? {} }).primesEvaluees;
  const lignes = evaluerEmployes({ ...entree, reglage: pe });
  const beneficeDzd = entier(entree.beneficeDzd);
  const budgetDzd = budgetPrimes(beneficeDzd, pe.pctBudget);
  const p = plafonner(lignes, budgetDzd, { primeMinDzd: pe.primeMinDzd, arrondiDzd: pe.arrondiDzd });
  const finales = new Map(p.lignes.map((l) => [l.employeId, l.primeFinaleDzd]));
  return {
    mois: entree.mois,
    lignes: lignes.map((l) => ({ ...l, primeFinaleDzd: finales.get(l.employeId) ?? 0 })),
    budget: {
      beneficeDzd, pctBudget: entier(pe.pctBudget), budgetDzd,
      totalCalculeDzd: p.totalCalculeDzd, totalFinalDzd: p.totalFinalDzd, margeDzd: budgetDzd - p.totalFinalDzd,
      regle: p.regle, plafonne: p.plafonne, partConserveePct: p.partConserveePct,
    },
  };
}

/** Ce qui empêche de valider : justification trop courte (par employé évalué), aucun employé évalué. */
export function erreursValidation(evaluation, saisies = {}) {
  const lignes = liste(evaluation?.lignes);
  if (!lignes.length) return [{ employeId: null, code: 'aucun_employe' }];
  return lignes
    .filter((l) => saisieDe(saisies, l.employeId).justification.trim().length < LONGUEUR_MIN_JUSTIFICATION)
    .map((l) => ({ employeId: l.employeId, code: 'justification_requise' }));
}

/** Résultat à figer dans `evaluationsPrimes/{mois}.resultat` : objet simple, nombres entiers seulement. */
export function resultatAFiger(evaluation, reglage = DEFAUTS_REGLAGES.primesEvaluees) {
  const pe = fusionnerReglages({ primesEvaluees: reglage ?? {} }).primesEvaluees;
  const b = evaluation.budget;
  const ints = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'number' ? entier(v) : v ?? null]));
  return {
    beneficeDzd: b.beneficeDzd, pctBudget: b.pctBudget, budgetDzd: b.budgetDzd, totalCalculeDzd: b.totalCalculeDzd,
    totalFinalDzd: b.totalFinalDzd, margeDzd: b.margeDzd, regle: b.regle, plafonne: b.plafonne === true,
    partConserveeDixiemes: arrondi((Number.isFinite(b.partConserveePct) ? b.partConserveePct : 100) * 10), // 702 = 70,2 %
    paliers: pe.paliers.map((p) => ({ min: entier(p.min), primeDzd: entier(p.primeDzd) })),
    lignes: Object.fromEntries(liste(evaluation.lignes).map((l) => [l.employeId, {
      nom: l.nom, poste: l.poste, mesures: ints(l.mesures), scores: ints(l.scores), poids: ints(l.poids),
      scoreBrut: l.scoreBrut, ajustement: l.ajustement, total: l.total, palier: l.palier, palierPlafonne: l.palierPlafonne === true,
      primeCalculeeDzd: l.primeCalculeeDzd, primeFinaleDzd: l.primeFinaleDzd,
    }])),
  };
}

/** Primes à reprendre dans la paie : Map employeId → prime finale, seulement si le mois est validé (sinon null). */
export function primesPourPaie(doc) {
  if (!doc || doc.etat !== 'valide' || !doc.resultat || typeof doc.resultat.lignes !== 'object') return null;
  return new Map(Object.entries(doc.resultat.lignes).map(([id, l]) => [id, entierPos(l?.primeFinaleDzd)]));
}

/** Historique des mois (plus récent d'abord) : état, budget, total et ligne de chaque employé. */
export function historique(docs) {
  return liste(docs)
    .filter((d) => d && estMois(d.mois ?? d.id))
    .map((d) => {
      const r = d.resultat && typeof d.resultat === 'object' ? d.resultat : null;
      return {
        mois: d.mois ?? d.id, etat: d.etat === 'valide' ? 'valide' : 'brouillon',
        valideLe: entier(d.valideLe) || null, budgetDzd: r ? entier(r.budgetDzd) : null, totalFinalDzd: r ? entier(r.totalFinalDzd) : null,
        lignes: r ? Object.entries(r.lignes ?? {}).map(([employeId, l]) => ({
          employeId, nom: l?.nom ?? employeId, total: entier(l?.total), palier: entier(l?.palier), primeFinaleDzd: entier(l?.primeFinaleDzd),
        })) : [],
      };
    })
    .sort((a, b) => b.mois.localeCompare(a.mois));
}

export const LONGUEUR_MAX_JUSTIFICATION = 1000;
const ID_SUR = /^[A-Za-z0-9_-]{1,120}$/;

/** Contrôle des saisies du responsable : {ok, erreurs: [{champ, code}]} (champ = `<employeId>.<clé>`). */
export function validerSaisiesEvaluation(saisies) {
  const erreurs = [];
  const err = (champ, code) => erreurs.push({ champ, code });
  if (!saisies || typeof saisies !== 'object' || Array.isArray(saisies)) return { ok: false, erreurs: [{ champ: 'saisies', code: 'valeur_inconnue' }] };
  for (const [id, s] of Object.entries(saisies)) {
    if (!ID_SUR.test(id) || !s || typeof s !== 'object') { err(id, 'valeur_inconnue'); continue; }
    if (s.retards !== undefined && s.retards !== null && !(Number.isInteger(s.retards) && s.retards >= 0 && s.retards <= 31)) err(`${id}.retards`, 'valeur_inconnue');
    if (s.ajustement !== undefined && s.ajustement !== null && !(Number.isInteger(s.ajustement) && Math.abs(s.ajustement) <= 20)) err(`${id}.ajustement`, 'valeur_inconnue');
    if (s.justification !== undefined && s.justification !== null) {
      if (typeof s.justification !== 'string') err(`${id}.justification`, 'valeur_inconnue');
      else if (s.justification.length > LONGUEUR_MAX_JUSTIFICATION) err(`${id}.justification`, 'trop_long');
    }
    for (const k of ['exclusionsOps', 'exclusionsRecl']) {
      if (s[k] === undefined || s[k] === null) continue;
      if (!Array.isArray(s[k]) || s[k].length > 200 || s[k].some((x) => typeof x !== 'string' || !ID_SUR.test(x))) err(`${id}.${k}`, 'valeur_inconnue');
    }
  }
  return { ok: erreurs.length === 0, erreurs };
}

/**
 * Saisies prêtes à écrire (forme complète, sans undefined) ; la trace `justifieLe` / `justifieParUid` est posée
 * quand le texte de la justification change (sinon l'ancienne trace est gardée).
 */
export function normaliserSaisies(saisies, { anciennes = {}, uid = null, now = null } = {}) {
  const sortie = {};
  for (const [id, s] of Object.entries(saisies ?? {})) {
    if (!ID_SUR.test(id) || !s || typeof s !== 'object') continue;
    const a = anciennes && typeof anciennes === 'object' && anciennes[id] && typeof anciennes[id] === 'object' ? anciennes[id] : {};
    const justification = typeof s.justification === 'string' ? s.justification.trim().slice(0, LONGUEUR_MAX_JUSTIFICATION) : '';
    const change = justification !== (typeof a.justification === 'string' ? a.justification : '');
    const uniques = (v) => [...new Set(liste(v).filter((x) => typeof x === 'string' && ID_SUR.test(x)))].slice(0, 200);
    sortie[id] = {
      retards: borne(entierPos(s.retards), 0, 31),
      ajustement: borne(entier(s.ajustement), -20, 20),
      justification,
      exclusionsOps: uniques(s.exclusionsOps),
      exclusionsRecl: uniques(s.exclusionsRecl),
      justifieLe: change ? (justification ? now : null) : (a.justifieLe ?? null),
      justifieParUid: change ? (justification ? uid : null) : (a.justifieParUid ?? null),
    };
  }
  return sortie;
}
