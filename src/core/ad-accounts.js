// Comptes pub : seuil de facturation, alerte 80 %, paiement, solde Meta, pixels
// (docs/ARCHITECTURE.md §3.12-3.14, §7.11).

import { ErreurMetier } from './erreurs.js';
import { entier, arrondi } from './money.js';
import { DEFAUTS_REGLAGES } from './constants.js';

const liste = (v) => (Array.isArray(v) ? v : []);
const DEVISES_SANS_CENTIMES = ['CLP', 'COP', 'CRC', 'HUF', 'ISK', 'IDR', 'JPY', 'KRW', 'PYG', 'TWD', 'VND'];
const RE_PIXEL = /^[A-Za-z0-9]{8,32}$/;
const nombreFini = (v) => typeof v === 'number' && Number.isFinite(v);

function seuilAlerteValide(s) {
  return nombreFini(s) && s > 0 && s <= 1 ? s : DEFAUTS_REGLAGES.seuilAlertePub;
}

/** soldeDu / seuil ; null si seuil absent ou ≤ 0, ou dû absent. */
export function ratioSeuil(compte) {
  if (!compte) return null;
  const seuil = compte.seuilUsdCents;
  const du = compte.soldeDuUsdCents;
  if (!nombreFini(seuil) || seuil <= 0) return null;
  if (!nombreFini(du)) return null;
  return du / seuil;
}

export function etatCompte(compte, seuilAlerte = 0.8) {
  const r = ratioSeuil(compte);
  if (r === null) return 'seuil_absent';
  if (r >= 1) return 'a_payer';
  if (r >= seuilAlerteValide(seuilAlerte)) return 'proche';
  return 'ok';
}

/**
 * floor(max(0, ratio) × 100). Une marge de 1e-9 corrige l'erreur binaire
 * (0,29 × 100 = 28,999… doit afficher 29). La jauge affiche min(100, …).
 */
export function pourcentAffiche(ratio) {
  if (!nombreFini(ratio)) return 0;
  return Math.floor(Math.max(0, ratio) * 100 + 1e-9);
}

/** Comptes actifs avec ratio ≥ seuilAlerte, triés par ratio décroissant (puis nom, id). */
export function comptesEnAlerte(comptes, seuilAlerte = 0.8) {
  const seuil = seuilAlerteValide(seuilAlerte);
  const r = [];
  for (const c of liste(comptes)) {
    if (!c || c.actif !== true) continue;
    const ratio = ratioSeuil(c);
    if (ratio === null || ratio < seuil) continue;
    r.push({ compte: c, ratio, etat: etatCompte(c, seuil) });
  }
  r.sort((a, b) => b.ratio - a.ratio
    || String(a.compte.nom ?? '').localeCompare(String(b.compte.nom ?? ''), 'fr')
    || String(a.compte.id ?? '').localeCompare(String(b.compte.id ?? '')));
  return r;
}

/** Solde dû après un paiement : max(0, dû − payé). Lève sur un paiement non entier ou ≤ 0. */
export function apresPaiement(compte, usdCents) {
  if (!Number.isSafeInteger(usdCents)) throw new ErreurMetier('montant_invalide', { champ: 'usdCents' });
  if (usdCents <= 0) throw new ErreurMetier('positif_attendu', { champ: 'usdCents' });
  return Math.max(0, entier(compte?.soldeDuUsdCents) - usdCents);
}

/**
 * Solde Meta (unités mineures de la devise) → centimes. Devises sans centimes : × 100.
 * Illisible, négatif ou hors des entiers sûrs → null.
 */
export function centimesMeta(balance, devise) {
  let x;
  if (typeof balance === 'number') x = balance;
  else if (typeof balance === 'string') {
    const t = balance.trim();
    if (!/^-?\d+(\.\d+)?$/.test(t)) return null;
    x = Number(t);
  } else return null;
  if (!Number.isFinite(x) || x < 0) return null;
  const d = typeof devise === 'string' ? devise.trim().toUpperCase() : '';
  const r = arrondi(DEVISES_SANS_CENTIMES.includes(d) ? x * 100 : x);
  return Number.isSafeInteger(r) ? r : null;
}

/**
 * Lit une liste collée de pixels, une ligne `nom ; ID ; plateforme` (séparateur `;` ou tabulation).
 * TikTok si la 3e colonne contient « tik » ou si l'ID contient une lettre, sinon Meta.
 * Lignes vides ignorées ; doublons (plateforme + ID) éliminés ; `ligne` est numérotée à partir de 1.
 * Un nom vide prend l'ID comme nom.
 */
export function lirePixels(texte) {
  const pixels = [];
  const erreurs = [];
  const vus = new Set();
  const lignes = typeof texte === 'string' ? texte.split(/\r\n|\r|\n/) : [];
  lignes.forEach((brute, i) => {
    if (brute.trim() === '') return;
    const cols = brute.split(/[;\t]/).map((c) => c.trim());
    const idPixel = cols[1] ?? '';
    if (cols.length < 2 || !RE_PIXEL.test(idPixel)) {
      erreurs.push({ ligne: i + 1, texte: brute });
      return;
    }
    const tik = /tik/i.test(cols[2] ?? '') || /[A-Za-z]/.test(idPixel);
    const plateforme = tik ? 'tiktok' : 'meta';
    const cle = `${plateforme}_${idPixel}`;
    if (vus.has(cle)) return;
    vus.add(cle);
    pixels.push({ nom: (cols[0] || idPixel).slice(0, 80), idPixel, plateforme });
  });
  return { pixels, erreurs };
}
