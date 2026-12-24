// =============================================================================
// src/core/semaine-dimanche.js — semaine DIMANCHE → SAMEDI (décision de Hichem, changement à minuit heure d'Alger).
// Logique pure : aucun DOM, aucun réseau, aucune horloge.
//
// DÉFINITION DE L'IDENTIFIANT « AAAA-Sww » (même forme qu'avant : les règles Firestore n'ont pas à changer) :
//   - une semaine va du dimanche (`du`) au samedi (`au`) ;
//   - AAAA = l'année du SAMEDI de fin ; ww = numéro de ce samedi dans l'année : 1 pour le 1er samedi de l'année
//     (du 1er au 7 janvier), 2 pour le suivant, etc. (ww = ⌊(jour de l'année du samedi − 1) / 7⌋ + 1, de 01 à 53).
//   Conséquences : une semaine à cheval sur deux années porte l'année (et le n° 01) de la nouvelle ;
//   27/12/2026 (dim) → 02/01/2027 (sam) = « 2027-S01 » ; 03/01/2027 (dim) → 09/01/2027 = « 2027-S02 » (nouveau cycle) ;
//   20/12/2026 → 26/12/2026 = « 2026-S52 » ; le n° 53 n'existe que si le samedi tombe le 30 ou 31 décembre.
//   Les identifiants se chevauchent avec l'ancienne définition ISO (lundi → dimanche, année ISO du jeudi) : voir
//   `idIsoHerite` — l'application lit l'ancien document quand il n'y a pas de nouveau (jamais d'écriture ni de suppression).
//
//   semaineDimanche(jour) → {id, annee, numero, du, au}   semaineDeMsDimanche(ms)   estIdSemaineDimanche(id)
//   bornesIdDimanche(id) → {du, au}   idIsoHerite(jour) → ancien id ISO (lundi→dimanche) du jour
// =============================================================================
import { ajouterJours, jourDe, msDe } from './dates.js';
import { ErreurMetier } from './erreurs.js';

const RE_ID = /^(\d{4})-S(0[1-9]|[1-4]\d|5[0-3])$/;
const JOUR_MS = 86_400_000;
const joursEntre = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / JOUR_MS);
/** 0 = dimanche … 6 = samedi. */
const jourSem = (jour) => new Date(`${jour}T00:00:00Z`).getUTCDay();

export function semaineDimanche(jour) {
  if (typeof jour !== 'string') throw new ErreurMetier('date_invalide', { jour });
  msDe(jour); // valide le format (lève date_invalide)
  const du = ajouterJours(jour, -jourSem(jour));
  const au = ajouterJours(du, 6);
  const annee = Number(au.slice(0, 4));
  const numero = Math.floor(joursEntre(`${annee}-01-01`, au) / 7) + 1;
  return { id: `${annee}-S${String(numero).padStart(2, '0')}`, annee, numero, du, au };
}

export const semaineDeMsDimanche = (ms) => semaineDimanche(jourDe(ms));

function bornesBrutes(id) {
  const m = RE_ID.exec(id);
  const annee = Number(m[1]);
  const numero = Number(m[2]);
  const premier = `${annee}-01-01`;
  const premierSamedi = ajouterJours(premier, (6 - jourSem(premier) + 7) % 7);
  const au = ajouterJours(premierSamedi, (numero - 1) * 7);
  return { du: ajouterJours(au, -6), au };
}

export function estIdSemaineDimanche(id) {
  if (typeof id !== 'string' || !RE_ID.test(id)) return false;
  try { return semaineDimanche(bornesBrutes(id).au).id === id; } catch { return false; }
}

/** {du, au} (dimanche, samedi) ; lève `valeur_inconnue` si l'identifiant n'existe pas (ex. « 2027-S53 »). */
export function bornesIdDimanche(id) {
  if (!estIdSemaineDimanche(id)) throw new ErreurMetier('valeur_inconnue', { champ: 'semaine' });
  return bornesBrutes(id);
}

/**
 * ANCIEN identifiant (semaine ISO lundi → dimanche, année ISO) du jour donné : sert uniquement à RETROUVER les objectifs
 * saisis avant le passage à dimanche → samedi. Ne sert jamais à écrire.
 */
export function idIsoHerite(jour) {
  if (typeof jour !== 'string') throw new ErreurMetier('date_invalide', { jour });
  msDe(jour);
  const n = jourSem(jour) === 0 ? 7 : jourSem(jour);
  const lundi = ajouterJours(jour, 1 - n);
  const jeudi = ajouterJours(lundi, 3);
  const annee = Number(jeudi.slice(0, 4));
  const numero = Math.floor(joursEntre(`${annee}-01-01`, jeudi) / 7) + 1;
  return `${annee}-S${String(numero).padStart(2, '0')}`;
}
