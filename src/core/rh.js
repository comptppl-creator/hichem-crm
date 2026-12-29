// Section RH (admin) — logique pure : jours ouvrés, soldes de congés, alertes, filtres, validation.
// Aucune dépendance au DOM ni à Firebase. Semaine de travail algérienne : le vendredi et le samedi sont chômés.
import { ajouterJours, estJour, joursEntre } from './dates.js';

export const DROIT_DEFAUT = 30;
export const CONTRATS = ['CDI', 'CDD', 'Stage', 'Freelance', 'Essai'];
export const TYPES_CONGE = ['annuel', 'maladie', 'sans_solde', 'autre'];
export const FENETRE_ALERTE = 30;     // jours
export const SEUIL_ABSENCES = 3;      // absences dans le mois
export const MAX_JOURS_CONGE = 90;    // calendaires, par congé

const jourSemaine = (jour) => new Date(`${jour}T00:00:00Z`).getUTCDay(); // 0 = dimanche
const entier = (n) => Number.isInteger(n);

/** Jours ouvrés (hors vendredi et samedi) entre deux jours, bornes incluses. 0 si invalide ou inversé. */
export function joursOuvres(du, au) {
  if (!estJour(du) || !estJour(au) || au < du) return 0;
  let n = 0;
  for (let j = du; j <= au; j = ajouterJours(j, 1)) {
    const d = jourSemaine(j);
    if (d !== 5 && d !== 6) n += 1;
  }
  return n;
}

export function droitAnnuel(dossier) {
  const d = dossier?.droitAnnuel;
  return entier(d) && d >= 0 && d <= 365 ? d : DROIT_DEFAUT;
}

/** Jours de congé annuel pris dans l'année (selon la date de début). */
export function congesPris(conges, employeId, annee) {
  let n = 0;
  for (const c of conges ?? []) {
    if (!c || c.employeId !== employeId || c.type !== 'annuel') continue;
    if (String(c.du).slice(0, 4) !== String(annee)) continue;
    n += entier(c.jours) ? c.jours : 0;
  }
  return n;
}

export function soldeConges(dossier, conges, employeId, annee) {
  const droit = droitAnnuel(dossier);
  const pris = congesPris(conges, employeId, annee);
  return { droit, pris, solde: droit - pris };
}

/** Avertissement (pas un blocage) : le congé demandé dépasse-t-il le solde ? */
export function verifierSolde(solde, jours) {
  const apres = solde - jours;
  return { suffisant: apres >= 0, manque: apres < 0 ? -apres : 0, soldeApres: apres };
}

/** Un congé existe-t-il déjà sur ces dates pour cet employé ? `sauf` = id d'un congé à ignorer. */
export function chevauche(conges, employeId, du, au, sauf = null) {
  return (conges ?? []).some((c) => c && c.employeId === employeId && c.id !== sauf && !(au < c.du || du > c.au));
}

function anniversaireProchain(dateEmbauche, today) {
  const md = dateEmbauche.slice(5);
  const an = Number(today.slice(0, 4));
  for (const a of [an, an + 1]) {
    let j = `${a}-${md}`;
    if (!estJour(j)) j = `${a}-02-28`; // 29 février
    if (j >= today) return { jour: j, annees: a - Number(dateEmbauche.slice(0, 4)) };
  }
  return null;
}

/** Alertes d'un employé : [{code, jours?, jour?, annees?, n?}] ; `jours` = jours restants. */
export function alertesEmploye({ employeId, dossier, today, absencesMois = 0 } = {}) {
  const out = [];
  const d = dossier ?? {};
  const limite = ajouterJours(today, FENETRE_ALERTE);
  if (estJour(d.finContrat)) {
    if (d.finContrat < today) out.push({ code: 'contrat_termine', jour: d.finContrat, employeId });
    else if (d.finContrat <= limite) out.push({ code: 'fin_contrat', jour: d.finContrat, jours: joursEntre(today, d.finContrat), employeId });
  }
  if (estJour(d.finEssai) && d.finEssai >= today && d.finEssai <= limite) {
    out.push({ code: 'fin_essai', jour: d.finEssai, jours: joursEntre(today, d.finEssai), employeId });
  }
  if (estJour(d.dateEmbauche)) {
    const p = anniversaireProchain(d.dateEmbauche, today);
    if (p && p.annees >= 1 && p.jour <= limite) out.push({ code: 'anniversaire', jour: p.jour, jours: joursEntre(today, p.jour), annees: p.annees, employeId });
  }
  if (absencesMois >= SEUIL_ABSENCES) out.push({ code: 'absences', n: absencesMois, employeId });
  return out;
}

/** Absences du mois par employé (jours distincts). */
export function absencesDuMois(absences, today) {
  const mois = today.slice(0, 7);
  const par = {};
  for (const a of absences ?? []) {
    if (!a || typeof a.date !== 'string' || a.date.slice(0, 7) !== mois) continue;
    (par[a.employeId] ??= new Set()).add(a.date);
  }
  return Object.fromEntries(Object.entries(par).map(([k, v]) => [k, v.size]));
}

/** Absences d'un salarié sur une année : plus récente d'abord, avec les totaux. */
export function historiqueAbsences(absences, employeId, annee) {
  const lignes = (absences ?? [])
    .filter((a) => a && a.employeId === employeId && String(a.date).slice(0, 4) === String(annee))
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const justifiees = lignes.filter((a) => a.justifiee === true).length;
  return { lignes, total: lignes.length, justifiees, nonJustifiees: lignes.length - justifiees };
}

/** { employeId: [alertes] } pour les employés ACTIFS qui en ont. */
export function alertesEquipe({ employes, dossiers, today, absences }) {
  const abs = absencesDuMois(absences, today);
  const out = {};
  for (const e of employes ?? []) {
    if (e.actif === false) continue;
    const a = alertesEmploye({ employeId: e.id, dossier: dossiers?.[e.id], today, absencesMois: abs[e.id] ?? 0 });
    if (a.length) out[e.id] = a;
  }
  return out;
}

const norm = (s) => String(s ?? '').trim().toLowerCase();

/** Filtres : statut ('actif' par défaut | 'archive' | 'tous'), contrat, alerte ('avec' | 'sans'), q (nom). Tri par nom. */
export function filtrerEmployes({ employes, dossiers, alertes, statut = 'actif', contrat = '', alerte = '', q = '' } = {}) {
  const requete = norm(q);
  return (employes ?? [])
    .filter((e) => {
      const actif = e.actif !== false;
      if (statut === 'actif' && !actif) return false;
      if (statut === 'archive' && actif) return false;
      if (contrat && (dossiers?.[e.id]?.contrat ?? '') !== contrat) return false;
      const a = (alertes?.[e.id]?.length ?? 0) > 0;
      if (alerte === 'avec' && !a) return false;
      if (alerte === 'sans' && a) return false;
      if (requete && !norm(e.nom).includes(requete)) return false;
      return true;
    })
    .sort((a, b) => String(a.nom ?? '').localeCompare(String(b.nom ?? ''), 'fr'));
}

const err = (champ, code) => ({ champ, code });

export function validerDossier(s = {}) {
  const erreurs = [];
  if (s.contrat && !CONTRATS.includes(s.contrat)) erreurs.push(err('contrat', 'rh_valeur'));
  for (const k of ['dateEmbauche', 'finContrat', 'finEssai']) if (s[k] && !estJour(s[k])) erreurs.push(err(k, 'date_invalide'));
  if (!erreurs.some((e) => e.champ === 'finContrat') && !erreurs.some((e) => e.champ === 'dateEmbauche')
      && s.finContrat && s.dateEmbauche && s.finContrat < s.dateEmbauche) erreurs.push(err('finContrat', 'rh_avant_embauche'));
  if (s.droitAnnuel !== null && s.droitAnnuel !== undefined && !(entier(s.droitAnnuel) && s.droitAnnuel >= 0 && s.droitAnnuel <= 365)) erreurs.push(err('droitAnnuel', 'rh_valeur'));
  if (String(s.notes ?? '').length > 2000) erreurs.push(err('notes', 'trop_long'));
  for (const k of ['poste', 'telephone', 'urgence']) if (String(s[k] ?? '').length > 120) erreurs.push(err(k, 'trop_long'));
  for (const k of ['matricule', 'numSs']) if (String(s[k] ?? '').length > 30) erreurs.push(err(k, 'trop_long'));
  for (const k of ['brutDzd', 'cnasDzd', 'irgDzd', 'netDeclareDzd']) {
    if (s[k] !== null && s[k] !== undefined && !(Number.isSafeInteger(s[k]) && s[k] >= 0 && s[k] <= 1_000_000_000)) erreurs.push(err(k, 'montant_invalide'));
  }
  return { ok: erreurs.length === 0, erreurs };
}

export function validerConge(s = {}) {
  const erreurs = [];
  if (!s.employeId) erreurs.push(err('employeId', 'requis'));
  if (!TYPES_CONGE.includes(s.type)) erreurs.push(err('type', 'rh_valeur'));
  if (!estJour(s.du)) erreurs.push(err('du', 'date_invalide'));
  if (!estJour(s.au)) erreurs.push(err('au', 'date_invalide'));
  if (!erreurs.length) {
    if (s.au < s.du) erreurs.push(err('au', 'rh_avant_debut'));
    else if (joursEntre(s.du, s.au) + 1 > MAX_JOURS_CONGE) erreurs.push(err('au', 'trop_long'));
    else if (joursOuvres(s.du, s.au) === 0) erreurs.push(err('au', 'rh_aucun_jour_ouvre'));
  }
  if (String(s.note ?? '').length > 120) erreurs.push(err('note', 'trop_long'));
  return { ok: erreurs.length === 0, erreurs };
}
