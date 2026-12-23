// =============================================================================
// src/core/rappel-vendredi.js — Rappel hebdomadaire du vendredi 20:00 (lot 36, ARCHITECTURE §30, D36).
// Pur : aucune écriture, aucun DOM, aucune horloge (l'instant est toujours passé en argument).
//
// RÈGLE : à partir du vendredi 20:00 (heure d'Alger, UTC+1) jusqu'au dimanche 23:59, l'admin doit transmettre les achats
// USDT de la semaine à l'assistante. Le rappel est dû tant que la semaine n'est pas acquittée.
//   - « semaine » = la date (AAAA-MM-JJ) du vendredi concerné : aucune notion de numéro de semaine, donc aucun piège
//     d'année (le samedi 2027-01-02 appartient à la semaine du vendredi 2026-12-31).
//   - « Reporter à demain » = reporteJusqua = lendemain 00:00 Alger. Le rappel revient seul à ce moment.
//     Le dimanche, le report n'est pas proposé (le lundi, la semaine est close) : on ne perd jamais un rappel en silence.
//   - Lundi → vendredi 19:59 : aucun rappel.
// Persistance (settings/general.rappelVendredi, champ facultatif, aucune règle Firestore à changer) :
//   { semaine: 'AAAA-MM-JJ' (dernier vendredi acquitté), faitLe: ms, reporteJusqua: ms (0 = aucun report) }.
// =============================================================================
import { jourDe, heureDe, msDe, ajouterJours } from './dates.js';

export const JOUR_RAPPEL = 5;            // vendredi
export const HEURE_RAPPEL = '20:00';
const MAX_LIEN = 300;

/** Jour de la semaine (0 = dimanche … 6 = samedi) d'une date AAAA-MM-JJ. */
function jourDeSemaine(jour) {
  const [a, m, j] = jour.split('-').map(Number);
  const d = new Date(0);
  d.setUTCFullYear(a, m - 1, j);
  return d.getUTCDay();
}

const entierMs = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/**
 * Rappel dû à l'instant `maintenantMs` ?
 * `etat` = settings.rappelVendredi (ou null). Retourne null, ou
 *   { semaine, statut: 'du' | 'dernier_jour', peutReporter: boolean }.
 */
export function rappelVendrediDu(maintenantMs, etat) {
  if (typeof maintenantMs !== 'number' || !Number.isFinite(maintenantMs)) return null;
  let jour;
  let heure;
  try { jour = jourDe(maintenantMs); heure = heureDe(maintenantMs); } catch { return null; }
  const dow = jourDeSemaine(jour);
  let vendredi;
  let statut = 'du';
  if (dow === 5) {
    if (heure < HEURE_RAPPEL) return null;
    vendredi = jour;
  } else if (dow === 6) {
    vendredi = ajouterJours(jour, -1);
  } else if (dow === 0) {
    vendredi = ajouterJours(jour, -2);
    statut = 'dernier_jour';
  } else {
    return null;
  }
  const e = etat !== null && typeof etat === 'object' && !Array.isArray(etat) ? etat : {};
  if (e.semaine === vendredi) return null;                     // acquittée
  if (maintenantMs < entierMs(e.reporteJusqua)) return null;   // reportée jusqu'à demain 00:00
  return { semaine: vendredi, statut, peutReporter: statut !== 'dernier_jour' };
}

/** Lendemain 00:00 Alger (ms) : valeur de `reporteJusqua`. */
export function reportJusquaDemain(maintenantMs) {
  return msDe(ajouterJours(jourDe(maintenantMs), 1), '00:00');
}

/**
 * Valeur à enregistrer quand l'admin clique « Fait, envoyé » (null hors fenêtre : rien à acquitter).
 */
export function acquitterSemaine(maintenantMs) {
  const r = rappelVendrediDu(maintenantMs, null);
  return r ? { semaine: r.semaine, faitLe: maintenantMs, reporteJusqua: 0 } : null;
}

/** Employé : fenêtre fermable, une fois par jour. `dernierJourVu` = dernier jour (Alger) où il l'a fermée. */
export function afficherPourEmploye(rappel, maintenantMs, dernierJourVu) {
  if (!rappel) return false;
  return dernierJourVu !== jourDe(maintenantMs);
}

/** Lien de discussion : https uniquement, sans espace, ≤ 300 caractères. Rien n'est jamais codé en dur. */
export function lienHttpsValide(v) {
  if (typeof v !== 'string') return false;
  const s = v.trim();
  if (s.length === 0 || s.length > MAX_LIEN || /\s/.test(s) || !/^https:\/\/[^/?#]+/.test(s)) return false;
  try { const u = new URL(s); return u.protocol === 'https:' && u.hostname.length > 0; } catch { return false; }
}
