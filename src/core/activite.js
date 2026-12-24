// =============================================================================
// src/core/activite.js — Compteurs d'activité LÉGERS par employé (ARCHITECTURE §52). Logique pure.
//
// Un document `activiteJour/{uid}_{AAAA-MM-JJ}` : {uid, jour, premiereLe, derniereLe, actifMin, saisies}. Aucun nom, aucune
// page visitée, aucune frappe : seulement la première et la dernière activité, le temps actif et le nombre de saisies.
// Temps actif = somme des intervalles de 5 minutes au plus entre deux gestes. Écriture au premier geste puis au plus toutes
// les 5 minutes. Les plafonds par écriture (6 min, 200 saisies) sont ceux des règles Firestore.
// =============================================================================
export const PAUSE_MS = 5 * 60_000;
export const ECRITURE_MS = 5 * 60_000;
export const MAX_ACTIF_PAR_ECRITURE = 6;
export const MAX_SAISIES_PAR_ECRITURE = 200;

export const idActivite = (uid, jour) => `${uid}_${jour}`;
export const etatInitial = () => ({ dernier: null, resteMs: 0, saisies: 0, ecritLe: null });

export function interaction(etat, now) {
  const ecart = etat.dernier === null ? null : now - etat.dernier;
  const ajout = ecart !== null && ecart > 0 && ecart <= PAUSE_MS ? ecart : 0;
  return { ...etat, dernier: now, resteMs: etat.resteMs + ajout };
}

export const saisie = (etat) => ({ ...etat, saisies: etat.saisies + 1 });
export const aEcrire = (etat, now) => etat.ecritLe === null || now - etat.ecritLe >= ECRITURE_MS;

/** Ce qu'on ajoute au document maintenant, et ce qui reste pour la prochaine écriture. */
export function prelever(etat, now) {
  const actifMin = Math.min(MAX_ACTIF_PAR_ECRITURE, Math.floor(etat.resteMs / 60_000));
  const saisies = Math.min(MAX_SAISIES_PAR_ECRITURE, etat.saisies);
  return {
    delta: { actifMin, saisies },
    etat: { ...etat, resteMs: etat.resteMs - actifMin * 60_000, saisies: etat.saisies - saisies, ecritLe: now },
  };
}

/** Une ligne par employé actif (rôle « equipe »), même sans activité ce jour-là. */
export function resumeActivite(docs, utilisateurs) {
  const parUid = new Map((docs ?? []).map((d) => [d.uid, d]));
  return (utilisateurs ?? []).filter((u) => u.role === 'equipe' && u.actif !== false)
    .map((u) => {
      const d = parUid.get(u.id);
      return { uid: u.id, nom: u.nom || u.id, premiereLe: d?.premiereLe ?? null, derniereLe: d?.derniereLe ?? null,
        actifMin: d?.actifMin ?? 0, saisies: d?.saisies ?? 0 };
    })
    .sort((a, b) => a.nom.localeCompare(b.nom));
}
