// =============================================================================
// src/core/bilan-jour.js — « Fin de journée » (docs/ARCHITECTURE.md §34, décision D41).
// Logique pure : en fin de journée, chaque employé passe en revue SES tâches de « Mon tableau du jour »
// (core/mon-tableau) et marque chacune « fait » ou « reporté à demain » (raison facultative ≤ 140 caractères) ;
// le reste est « non traité ». Aucun calcul d'argent, aucune suppression, rien de bloquant.
//
// Persistance (data/bilans-jour.js) : UN document `bilansJour/{uid}_{AAAA-MM-JJ}` ; les entrées y sont stockées dans UN texte
// (une ligne par entrée « cle~etat~titre~raison », `~` et retours à la ligne interdits dans les textes) parce que les règles
// Firestore ne savent pas parcourir une liste : une expression régulière borne tout le texte en une seule expression.
// Aucun accès réseau ici.
// =============================================================================
import { ErreurMetier } from './erreurs.js';
import { ajouterJours, estJour } from './dates.js';

export const ETATS = Object.freeze(['fait', 'reporte', 'non_traite']);
export const RAISON_MAX = 140;
export const TITRE_MAX = 80;
export const MAX_ENTREES = 60;
export const JOURS_HISTORIQUE = 7;
const RE_CLE = /^[a-z]{3,12}:[A-Za-z0-9_.:-]{1,120}$/;

const liste = (v) => (Array.isArray(v) ? v : []);
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

export function idBilan(uid, jour) {
  if (typeof uid !== 'string' || uid.length === 0 || !estJour(jour)) throw new ErreurMetier('requis', { uid, jour });
  return `${uid}_${jour}`;
}

export const jourPrecedent = (jour) => ajouterJours(jour, -1);
/** Aujourd'hui puis les jours précédents (7 jours en tout, aujourd'hui compris). */
export function joursChoix(today, n = JOURS_HISTORIQUE) {
  return Array.from({ length: n }, (_, i) => ajouterJours(today, -i));
}

/** Texte sûr pour le stockage : sans retour à la ligne, tabulation, `~` ni espaces multiples ; borné. */
export function nettoyerTexte(valeur, max) {
  if (typeof valeur !== 'string') return '';
  return valeur.replace(/[\r\n\t~]+/g, ' ').replace(/\s{2,}/g, ' ').trim().slice(0, max).trim();
}

function titreDe(l) {
  const v = l?.vars ?? {};
  if (typeof v.titre === 'string' && v.titre) return nettoyerTexte(v.titre, TITRE_MAX);
  if (l?.type === 'relances') return nettoyerTexte(v.client, TITRE_MAX);
  return nettoyerTexte([v.client, v.libelle].filter(Boolean).join(' — '), TITRE_MAX);
}

/** Les tâches du jour (aplaties, dans l'ordre du tableau), au plus MAX_ENTREES ; `tronque` = celles qui dépassent. */
export function tachesDuBilan(tableau) {
  const toutes = [];
  for (const g of liste(tableau?.groupes)) {
    for (const l of liste(g?.lignes)) {
      if (l && typeof l.id === 'string' && RE_CLE.test(l.id)) toutes.push({ cle: l.id, type: l.type ?? g.type ?? '', titre: titreDe(l) });
    }
  }
  return { taches: toutes.slice(0, MAX_ENTREES), tronque: Math.max(0, toutes.length - MAX_ENTREES) };
}

/** `marques` = { cle: {etat, raison} } ; tout ce qui n'est pas marqué est « non traité ». */
export function construireEntrees(taches, marques = {}) {
  return liste(taches).map((tache) => {
    const m = marques?.[tache.cle];
    const etat = ETATS.includes(m?.etat) ? m.etat : 'non_traite';
    return { cle: tache.cle, etat, titre: nettoyerTexte(tache.titre, TITRE_MAX), raison: etat === 'reporte' ? nettoyerTexte(m?.raison, RAISON_MAX) : '' };
  });
}

export function encoderLignes(entrees) {
  return liste(entrees).map((e) => `${e.cle}~${e.etat}~${e.titre ?? ''}~${e.raison ?? ''}\n`).join('');
}

export function decoderLignes(texte) {
  if (typeof texte !== 'string' || !texte) return [];
  const sortie = [];
  for (const brut of texte.split('\n')) {
    const p = brut.split('~');
    if (p.length !== 4 || !RE_CLE.test(p[0]) || !ETATS.includes(p[1]) || p[2].length > TITRE_MAX || p[3].length > RAISON_MAX) continue;
    sortie.push({ cle: p[0], etat: p[1], titre: p[2], raison: p[3] });
  }
  return sortie;
}

/** { ok, erreurs: [{champ, code}] } — même contrat que les règles Firestore. */
export function validerEntrees(entrees) {
  const erreurs = [];
  if (!Array.isArray(entrees)) return { ok: false, erreurs: [{ champ: 'entrees', code: 'requis' }] };
  if (entrees.length > MAX_ENTREES) erreurs.push({ champ: 'entrees', code: 'trop_grand' });
  const vues = new Set();
  entrees.forEach((e, i) => {
    if (typeof e?.cle !== 'string' || !RE_CLE.test(e.cle)) erreurs.push({ champ: `entrees.${i}.cle`, code: 'valeur_inconnue' });
    else if (vues.has(e.cle)) erreurs.push({ champ: `entrees.${i}.cle`, code: 'doublon' });
    else vues.add(e.cle);
    if (!ETATS.includes(e?.etat)) erreurs.push({ champ: `entrees.${i}.etat`, code: 'valeur_inconnue' });
    if (typeof e?.raison !== 'string' || e.raison.length > RAISON_MAX || /[\n~]/.test(e.raison)) erreurs.push({ champ: `entrees.${i}.raison`, code: 'trop_long' });
    if (typeof e?.titre !== 'string' || e.titre.length > TITRE_MAX || /[\n~]/.test(e.titre)) erreurs.push({ champ: `entrees.${i}.titre`, code: 'trop_long' });
  });
  return { ok: erreurs.length === 0, erreurs };
}

export function resumeEntrees(entrees) {
  const r = { faits: 0, reportes: 0, nonTraites: 0, total: 0 };
  for (const e of liste(entrees)) {
    if (e?.etat === 'fait') r.faits += 1;
    else if (e?.etat === 'reporte') r.reportes += 1;
    else if (e?.etat === 'non_traite') r.nonTraites += 1;
    else continue;
    r.total += 1;
  }
  return r;
}

/**
 * Une ligne par personne. `bilans` = documents lus (lignes en texte) ; `equipe` (facultatif) = [{uid, nom}] : les membres
 * sans bilan apparaissent avec `aBilan: false`. Tri par nom.
 */
export function resumeParPersonne(bilans, { equipe = null } = {}) {
  const parUid = new Map();
  for (const b of liste(bilans)) {
    if (!b?.uid) continue;
    const entrees = decoderLignes(b.lignes);
    parUid.set(b.uid, { uid: b.uid, nom: b.nom || b.uid, jour: b.jour ?? null, aBilan: true, entrees, ...resumeEntrees(entrees) });
  }
  for (const m of liste(equipe)) {
    if (m?.uid && !parUid.has(m.uid)) parUid.set(m.uid, { uid: m.uid, nom: m.nom || m.uid, jour: null, aBilan: false, entrees: [], faits: 0, reportes: 0, nonTraites: 0, total: 0 });
  }
  return [...parUid.values()].sort((a, b) => cmp(String(a.nom).toLowerCase(), String(b.nom).toLowerCase()) || cmp(a.uid, b.uid));
}

/** Parties à afficher dans la phrase d'une ligne : seulement les nombres non nuls, ordre fixe. */
export function partiesResume(r) {
  return [['faits', r?.faits ?? 0], ['reportes', r?.reportes ?? 0], ['non_traites', r?.nonTraites ?? 0]].filter(([, n]) => n > 0);
}

/** Clés des tâches « reportées » dans le bilan de la veille. */
export function cleReportees(bilan) {
  return new Set(decoderLignes(bilan?.lignes).filter((e) => e.etat === 'reporte').map((e) => e.cle));
}

/**
 * Copie du tableau où chaque ligne porte, si besoin, `reporteeHier` (+ `raisonReport`) et `faitAujourdhui`.
 * Aucune ligne n'est retirée ni modifiée dans l'original.
 */
export function annoterTableau(tableau, { hier = null, aujourdhui = null } = {}) {
  if (!tableau || !Array.isArray(tableau.groupes)) return { groupes: [], total: 0 };
  const reportees = new Map(decoderLignes(hier?.lignes).filter((e) => e.etat === 'reporte').map((e) => [e.cle, e.raison]));
  const faits = new Set(decoderLignes(aujourdhui?.lignes).filter((e) => e.etat === 'fait').map((e) => e.cle));
  return {
    ...tableau,
    groupes: tableau.groupes.map((g) => ({
      ...g,
      lignes: liste(g.lignes).map((l) => {
        const copie = { ...l };
        if (reportees.has(l.id)) { copie.reporteeHier = true; copie.raisonReport = reportees.get(l.id); }
        if (faits.has(l.id)) copie.faitAujourdhui = true;
        return copie;
      }),
    })),
  };
}

/**
 * Remise à jour dans la même journée : les nouvelles entrées d'abord ; celles déjà enregistrées dont la tâche a disparu du
 * tableau depuis (ex. client qui a payé) sont gardées, jusqu'à MAX_ENTREES au total.
 */
export function fusionnerEntrees(nouvelles, existantes) {
  const cles = new Set(liste(nouvelles).map((e) => e.cle));
  return [...liste(nouvelles), ...liste(existantes).filter((e) => !cles.has(e.cle))].slice(0, MAX_ENTREES);
}
