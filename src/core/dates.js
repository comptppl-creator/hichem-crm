// Jours, mois, heures à Alger (UTC+1 fixe, sans Intl) — docs/ARCHITECTURE.md §2.2, §7.3.
import { ErreurMetier } from './erreurs.js';
import { arrondi } from './money.js';

const DECALAGE = 3_600_000;
const JOUR_MS = 86_400_000;
const RE_JOUR = /^(\d{4})-(\d{2})-(\d{2})$/;
const RE_MOIS = /^(\d{4})-(0[1-9]|1[0-2])$/;
const RE_HEURE = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** UTC (ms) de minuit pour (a, m, j) sans l'écueil des années 0-99 de Date.UTC. */
function utc(a, m, j, h = 0, mi = 0) {
  const d = new Date(0);
  d.setUTCFullYear(a, m - 1, j);
  d.setUTCHours(h, mi, 0, 0);
  return d.getTime();
}

function parseJour(jour) {
  if (typeof jour !== 'string') return null;
  const m = RE_JOUR.exec(jour);
  if (!m) return null;
  const [a, mo, j] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = utc(a, mo, j);
  const d = new Date(t);
  if (d.getUTCFullYear() !== a || d.getUTCMonth() !== mo - 1 || d.getUTCDate() !== j) return null;
  return { a, mo, j, t };
}

function exigerJour(jour) {
  const p = parseJour(jour);
  if (!p) throw new ErreurMetier('date_invalide', { jour });
  return p;
}

function exigerMois(mois) {
  if (typeof mois !== 'string') throw new ErreurMetier('mois_invalide', { mois });
  const m = RE_MOIS.exec(mois);
  if (!m) throw new ErreurMetier('mois_invalide', { mois });
  return { a: Number(m[1]), m: Number(m[2]) };
}

function exigerInstant(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || Number.isNaN(new Date(ms + DECALAGE).getTime())) {
    throw new ErreurMetier('date_invalide', { ms });
  }
}

function deUtc(t) {
  return new Date(t).toISOString().slice(0, 10);
}

export function jourDe(ms) {
  exigerInstant(ms);
  return new Date(ms + DECALAGE).toISOString().slice(0, 10);
}

export function heureDe(ms) {
  exigerInstant(ms);
  return new Date(ms + DECALAGE).toISOString().slice(11, 16);
}

export function msDe(jour, heure = '00:00') {
  const p = exigerJour(jour);
  const h = typeof heure === 'string' ? RE_HEURE.exec(heure) : null;
  if (!h) throw new ErreurMetier('heure_invalide', { heure });
  return utc(p.a, p.mo, p.j, Number(h[1]), Number(h[2])) - DECALAGE;
}

export function estJour(s) {
  return parseJour(s) !== null;
}

export function estMois(s) {
  return typeof s === 'string' && RE_MOIS.test(s);
}

export function estHeure(s) {
  return typeof s === 'string' && RE_HEURE.test(s);
}

export function ajouterJours(jour, n) {
  const p = exigerJour(jour);
  if (!Number.isInteger(n)) throw new ErreurMetier('entier_attendu', { n });
  return deUtc(p.t + n * JOUR_MS);
}

export function joursEntre(a, b) {
  return Math.round((exigerJour(b).t - exigerJour(a).t) / JOUR_MS) + 0;
}

export function moisDe(jour) {
  exigerJour(jour);
  return jour.slice(0, 7);
}

export function joursDansMois(mois) {
  const { a, m } = exigerMois(mois);
  return new Date(utc(a, m + 1, 0)).getUTCDate();
}

export function bornesMois(mois) {
  exigerMois(mois);
  return { du: `${mois}-01`, au: `${mois}-${String(joursDansMois(mois)).padStart(2, '0')}` };
}

export function decalerMois(mois, n) {
  const { a, m } = exigerMois(mois);
  if (!Number.isInteger(n)) throw new ErreurMetier('entier_attendu', { n });
  const total = a * 12 + (m - 1) + n;
  const an = Math.floor(total / 12);
  const mm = total - an * 12 + 1;
  return `${String(an).padStart(4, '0')}-${String(mm).padStart(2, '0')}`;
}

/** Semaine du dimanche au samedi. */
export function bornesSemaine(jour) {
  const p = exigerJour(jour);
  const dow = new Date(p.t).getUTCDay(); // 0 = dimanche
  const du = deUtc(p.t - dow * JOUR_MS);
  return { du, au: deUtc(p.t - dow * JOUR_MS + 6 * JOUR_MS) };
}

/** du ≤ jour ≤ au ; une borne null/undefined n'est pas limitée. */
export function dansPeriode(jour, du, au) {
  if (typeof jour !== 'string' || jour === '') return false;
  if (du !== null && du !== undefined && jour < du) return false;
  if (au !== null && au !== undefined && jour > au) return false;
  return true;
}

export function minutesEntre(ms1, ms2) {
  return arrondi((ms2 - ms1) / 60000);
}
