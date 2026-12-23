// =============================================================================
// src/core/saisie-rapide.js — « Saisie d'un sponsor en 3 clics » (lot 25, D29). Logique pure, aucune lecture.
//   • dernierSponsor / reprendreDernier / reprisesAEcrire : pré-remplissage d'après le dernier sponsor du client ;
//   • distanceEdition / nomsProches : avertissement de doublon de client (ne bloque jamais).
// =============================================================================
import { normaliser } from './text.js';

const estMs = (x) => Number.isFinite(x);

/** Le plus récent (date puis createdAt décroissants) d'une liste d'opérations ; null si aucune. */
export function dernierSponsor(operations) {
  let meilleur = null;
  const cle = (o) => `${typeof o.date === 'string' ? o.date : ''}|${String(estMs(o.createdAt) ? o.createdAt : 0).padStart(15, '0')}`;
  for (const o of Array.isArray(operations) ? operations : []) {
    if (!o || typeof o !== 'object' || typeof o.date !== 'string') continue;
    if (!meilleur || cle(o) > cle(meilleur)) meilleur = o;
  }
  return meilleur;
}

/**
 * Valeurs du formulaire « Nouveau sponsoring » reprises d'une opération précédente (chaînes prêtes à écrire).
 * Clés : offre ('perso' si offre disparue/personnalisée, avec `libelle`), plateforme, comptePub, prix, budget ($ avec virgule), duree.
 * Une valeur invalide ou inconnue est simplement omise. Renvoie null s'il n'y a rien à reprendre.
 */
export function reprendreDernier(op, { offres = [], comptes = [], plateformes = [] } = {}) {
  if (!op || typeof op !== 'object') return null;
  const r = {};
  if (op.offreId && (offres ?? []).some((o) => o.id === op.offreId)) r.offre = op.offreId;
  else if (typeof op.libelle === 'string' && op.libelle.trim()) { r.offre = 'perso'; r.libelle = op.libelle; }
  if ((plateformes ?? []).includes(op.plateforme)) r.plateforme = op.plateforme;
  if (op.comptePubId && (comptes ?? []).some((c) => c.id === op.comptePubId)) r.comptePub = op.comptePubId;
  if (Number.isSafeInteger(op.prixDzd) && op.prixDzd >= 0) r.prix = String(op.prixDzd);
  if (Number.isSafeInteger(op.budgetUsdCents) && op.budgetUsdCents > 0) r.budget = String(op.budgetUsdCents / 100).replace('.', ',');
  if (Number.isSafeInteger(op.dureeJours) && op.dureeJours > 0) r.duree = String(op.dureeJours);
  return Object.keys(r).length ? r : null;
}

/** Ce qu'on a le droit d'écrire : la reprise sans les champs que l'employé a déjà touchés (le libellé suit l'offre). */
export function reprisesAEcrire(reprise, touches) {
  const t = touches instanceof Set ? touches : new Set(touches ?? []);
  const sortie = {};
  for (const [k, v] of Object.entries(reprise ?? {})) {
    const champ = k === 'libelle' ? 'offre' : k;
    if (!t.has(champ)) sortie[k] = v;
  }
  return sortie;
}

/** Distance de Levenshtein (insertion, suppression, remplacement = 1). */
export function distanceEdition(a, b) {
  const x = String(a ?? ''); const y = String(b ?? '');
  if (x === y) return 0;
  if (!x.length) return y.length;
  if (!y.length) return x.length;
  let prec = Array.from({ length: y.length + 1 }, (_, j) => j);
  for (let i = 1; i <= x.length; i++) {
    const cour = [i];
    for (let j = 1; j <= y.length; j++) {
      cour[j] = Math.min(prec[j] + 1, cour[j - 1] + 1, prec[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
    }
    prec = cour;
  }
  return prec[y.length];
}

/**
 * Clients dont le nom ressemble à `nom` : mêmes lettres après normalisation (minuscules, accents, espaces) OU
 * distance d'édition ≤ 2 (≤ 1 pour un nom court de 3-4 lettres, exact seulement sous 3) OU l'un est le début de l'autre
 * (le plus court a ≥ 4 lettres). Des mots communs (« Boutique ») ne suffisent pas. Archivés inclus. Les plus proches d'abord.
 * Renvoie [{ client, distance }]. Avertissement seulement : rien n'est bloqué.
 */
export function nomsProches(nom, clients, { limite = 5 } = {}) {
  const cible = normaliser(nom);
  const cibleSerree = cible.replace(/ /g, '');
  if (cibleSerree.length < 3) return [];
  const res = [];
  for (const c of Array.isArray(clients) ? clients : []) {
    if (!c) continue;
    const autre = normaliser(c.nom);
    const serre = autre.replace(/ /g, '');
    if (serre.length < 3) continue;
    const distance = Math.min(distanceEdition(cible, autre), distanceEdition(cibleSerree, serre));
    const court = Math.min(cibleSerree.length, serre.length);
    const seuil = court >= 5 ? 2 : (court >= 3 ? 1 : 0);
    const prefixe = court >= 4 && (serre.startsWith(cibleSerree) || cibleSerree.startsWith(serre));
    if (distance <= seuil || prefixe) res.push({ client: c, distance });
  }
  res.sort((p, q) => p.distance - q.distance || String(p.client.nom).localeCompare(String(q.client.nom), 'fr'));
  return res.slice(0, Math.max(1, limite));
}
