// Montants : arrondis, conversions DZD <-> USD, saisie et affichage (docs/ARCHITECTURE.md §2.1, §7.2).
import { ErreurMetier } from './erreurs.js';

const NBSP = '\u00A0';

/** `v` si entier sûr, sinon 0. */
export function entier(v) {
  return Number.isSafeInteger(v) ? v : 0;
}

/** Arrondi au plus proche, demi s'éloignant de zéro. Jamais -0. */
export function arrondi(x) {
  return Math.sign(x) * Math.round(Math.abs(x)) + 0;
}

export function round1(x) {
  return arrondi(x * 10) / 10;
}

export function round2(x) {
  return arrondi(x * 100) / 100;
}

export function somme(valeurs) {
  let t = 0;
  for (const v of valeurs ?? []) t += entier(v);
  return t;
}

function verifierTaux(taux) {
  if (typeof taux !== 'number' || !Number.isFinite(taux) || taux <= 0) {
    throw new ErreurMetier('taux_invalide', { taux });
  }
}

/** Taux en centièmes entiers s'il a 2 décimales au plus (cas normal), sinon null. */
function tauxCentiemes(taux) {
  const tc = Math.round(taux * 100);
  return Number.isSafeInteger(tc) && tc > 0 && Math.abs(tc - taux * 100) < 1e-6 ? tc : null;
}

/** num / den arrondi demi s'éloignant de zéro, en arithmétique entière exacte (den > 0). */
function divArrondie(num, den) {
  const abs = Math.abs(num);
  const q = Math.floor(abs / den);
  const r = abs - q * den;
  const res = 2 * r >= den ? q + 1 : q;
  return (num < 0 ? -res : res) + 0;
}

// Les flottants faussent les demis (1250 c × 101,32 = 1266,5 donnait 1266) :
// on calcule en entiers dès que les opérandes le permettent.
export function usdCentsVersDzd(cents, taux) {
  verifierTaux(taux);
  const tc = tauxCentiemes(taux);
  if (tc !== null && Number.isSafeInteger(cents) && Number.isSafeInteger(cents * tc)) {
    return divArrondie(cents * tc, 10_000);
  }
  return arrondi(cents * taux / 100);
}

export function dzdVersUsdCents(dzd, taux) {
  verifierTaux(taux);
  const tc = tauxCentiemes(taux);
  if (tc !== null && Number.isSafeInteger(dzd) && Number.isSafeInteger(dzd * 10_000)) {
    return divArrondie(dzd * 10_000, tc);
  }
  return arrondi(dzd * 100 / taux);
}

function nettoyer(texte) {
  // Un clavier arabe saisit ٠-٩ ou ۰-۹ : ce sont les mêmes chiffres.
  return texte.replace(/[\s\u00A0\u202F\u2009]+/g, '').replace(/[٠-٩۰-۹]/g, (c) => String(c.charCodeAt(0) & 0xF));
}

/** Saisie d'un montant en dinars -> entier, ou null si illisible. */
export function lireDzd(texte, { negatif = false } = {}) {
  if (typeof texte !== 'string') return null;
  const t = nettoyer(texte).replace(/DZD|DA|د\.ج/gi, '');
  if (t === '') return null;
  let n;
  if (/^-?\d+([.,]\d{1,2})?$/.test(t)) {
    n = arrondi(Number(t.replace(',', '.')));
  } else if (/^-?\d{1,3}([.,]\d{3})+$/.test(t)) {
    n = Number(t.replace(/[.,]/g, ''));
  } else {
    return null;
  }
  if (!Number.isSafeInteger(n)) return null;
  if (n < 0 && !negatif) return null;
  return n + 0;
}

/** Saisie en dollars -> centimes exacts (calcul sur la chaîne), ou null. */
export function lireUsdCents(texte) {
  if (typeof texte !== 'string') return null;
  const t = nettoyer(texte).replace(/USDT|USD|\$/gi, '');
  const m = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(t);
  if (!m) return null;
  const n = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0') || 0);
  return Number.isSafeInteger(n) ? n : null;
}

export function lireTaux(texte) {
  if (typeof texte !== 'string') return null;
  const t = nettoyer(texte);
  if (!/^\d+([.,]\d{1,2})?$/.test(t)) return null;
  const n = Number(t.replace(',', '.'));
  return n > 0 && Number.isFinite(n) ? n : null;
}

function grouper(entierPositif) {
  return String(entierPositif).replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);
}

export function formatDzd(dzd) {
  const n = Number.isFinite(dzd) ? arrondi(dzd) : 0;
  const signe = n < 0 ? '-' : '';
  return `${signe}${grouper(Math.abs(n))}${NBSP}DA`;
}

/** Mouvement d'un solde : un seul signe, « +… » ou « −… » (jamais « −-… » sur une écriture négative). */
export function formatVariationDzd(dzd) {
  return dzd < 0 ? `−${formatDzd(-dzd)}` : `+${formatDzd(dzd)}`;
}

export function formatUsd(cents) {
  const n = Number.isFinite(cents) ? arrondi(cents) : 0;
  const signe = n < 0 ? '-' : '';
  const abs = Math.abs(n);
  const entiers = Math.floor(abs / 100);
  const reste = String(abs % 100).padStart(2, '0');
  return `${signe}${grouper(entiers)},${reste}${NBSP}$`;
}

export function formatTaux(taux) {
  if (typeof taux !== 'number' || !Number.isFinite(taux)) return '';
  return String(round2(taux)).replace('.', ',');
}

/** Marge en DZD par dollar ; null si une donnée est absente ou ≤ 0. */
export function margeParDollar(prixDzd, budgetUsdCents, tauxAchat) {
  for (const v of [prixDzd, budgetUsdCents, tauxAchat]) {
    if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) return null;
  }
  return round2(prixDzd * 100 / budgetUsdCents - tauxAchat);
}
