// Petits utilitaires internes de la couche data (conversion Firestore, erreurs).
import { ErreurMetier, estErreurMetier } from '../core/erreurs.js';

/** Convertit une erreur Firestore/Auth en ErreurMetier (§8.4). */
export function traduireErreur(e) {
  if (estErreurMetier(e)) return e;
  const code = String(e?.code ?? '');
  const msg = String(e?.message ?? '');
  if (code.endsWith('permission-denied') || /Missing or insufficient permissions/i.test(msg)) {
    return new ErreurMetier('refuse', { cause: code || msg });
  }
  if (code.endsWith('unavailable') || code === 'auth/network-request-failed' || /client is offline/i.test(msg)) {
    return new ErreurMetier('hors_ligne', { cause: code || msg });
  }
  // Quota gratuit du jour atteint (Spark) : message dédié, jamais « erreur inattendue ».
  if (code.endsWith('resource-exhausted') || /quota|resource.?exhausted/i.test(msg)) {
    return new ErreurMetier('quota', { cause: code || msg });
  }
  return new ErreurMetier('inconnue', { cause: code || msg });
}

/** Vrai si la requête a échoué faute d'index composé publié (Firestore : `failed-precondition`). */
export function estIndexManquant(e) {
  const cause = String(e?.details?.cause ?? e?.code ?? e?.message ?? '');
  return /failed-precondition|requires an index/i.test(cause);
}

/**
 * Lecture « triée » avec repli : si l'index composé n'est pas (encore) publié, on relit sans tri serveur
 * (champ unique, indexé automatiquement) et on trie côté client. Rien n'est écrit, aucune donnée n'est perdue.
 * `trier` reçoit la liste et la renvoie triée.
 */
export async function lireAvecRepli(principale, repli, trier) {
  try { return await principale(); } catch (e) {
    if (!estIndexManquant(e)) throw e;
    return trier(await repli());
  }
}

/** Un Timestamp Firestore (donnée saisie à la main) devient des millisecondes. */
export function depuisFirestore(v) {
  if (v === null || v === undefined) return v ?? null;
  if (typeof v === 'object') {
    if (typeof v.toMillis === 'function') return v.toMillis();
    if (Array.isArray(v)) return v.map(depuisFirestore);
    const sortie = {};
    for (const [k, x] of Object.entries(v)) sortie[k] = depuisFirestore(x);
    return sortie;
  }
  return v;
}

/** `undefined` n'existe pas dans Firestore : il devient `null` (§2.6). */
export function versFirestore(v) {
  if (v === undefined) return null;
  if (v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map(versFirestore);
  const sortie = {};
  for (const [k, x] of Object.entries(v)) {
    if (typeof x === 'function') continue;
    sortie[k] = versFirestore(x);
  }
  return sortie;
}

/** Document lu → { id, ...champs }. */
export function versDoc(snap) {
  return { id: snap.id, ...depuisFirestore(snap.data()) };
}

/** Fusion profonde : objets fusionnés, tableaux et valeurs remplacés. */
export function fusionProfonde(base, patch) {
  const sortie = { ...(base ?? {}) };
  for (const [k, v] of Object.entries(patch ?? {})) {
    const b = sortie[k];
    if (v && typeof v === 'object' && !Array.isArray(v) && b && typeof b === 'object' && !Array.isArray(b)) {
      sortie[k] = fusionProfonde(b, v);
    } else {
      sortie[k] = v;
    }
  }
  return sortie;
}
