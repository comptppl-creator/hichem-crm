// =============================================================================
// src/core/campagne-nom.js — « Nom de la campagne » + colonne « Compte pub » des listes de sponsors (D44, §37).
// Module PUR (aucun accès réseau, aucune horloge).
//
// - `campagne` : champ FACULTATIF (texte ≤ 120) d'une opération (sponsor à date fixe) ou d'un sponsor ouvert. Jamais
//   obligatoire ; vide = champ absent à la création, chaîne vide à l'effacement (les règles interdisent de retirer le champ).
//   Aucun montant, aucun statut : c'est une étiquette de repérage pour l'équipe (et la recherche).
// - Compte pub d'un sponsor : `comptePubId` (id du compte dans le CRM) ou, à défaut, `compteId` (identifiant plateforme posé
//   par le lien de campagne, lot 23) rapproché de `comptesPub.idExterne`. Vide → « Organique » ; introuvable → « Inconnu ».
// =============================================================================
import { normaliser } from './text.js';

export const MAX_CAMPAGNE = 120;

/** Trim + espaces multiples réduits ; tout ce qui n'est pas du texte devient ''. */
export function normaliserCampagne(v) {
  return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '';
}

/** Valide un nom de campagne (facultatif). → { ok, erreurs: [{champ:'campagne', code}] } */
export function validerCampagne(v) {
  if (v === undefined || v === null) return { ok: true, erreurs: [] };
  if (typeof v !== 'string') return { ok: false, erreurs: [{ champ: 'campagne', code: 'valeur_inconnue' }] };
  if (normaliserCampagne(v).length > MAX_CAMPAGNE) return { ok: false, erreurs: [{ champ: 'campagne', code: 'trop_long' }] };
  return { ok: true, erreurs: [] };
}

/** Champ à écrire à la CRÉATION : {} si vide (le champ n'existe pas), {campagne} sinon. */
export function champCampagne(v) {
  const c = normaliserCampagne(v);
  return c ? { campagne: c } : {};
}

// ---------------------------------------------------------------------------
// Compte pub
// ---------------------------------------------------------------------------
const cleExterne = (v) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim().replace(/^act_/i, '') : '');
const idTexte = (v) => (typeof v === 'string' ? v.trim() : '');

/** Index des comptes pub, construit UNE fois par écran : { parId: Map id → nom, parExterne: Map id plateforme → nom }. */
export function indexComptesPub(comptes) {
  const parId = new Map();
  const parExterne = new Map();
  for (const c of Array.isArray(comptes) ? comptes : []) {
    if (!c || typeof c.id !== 'string') continue;
    const nom = typeof c.nom === 'string' ? c.nom.trim() : '';
    parId.set(c.id, nom);
    const ext = cleExterne(c.idExterne);
    if (ext && !parExterne.has(ext)) parExterne.set(ext, nom);
  }
  return { parId, parExterne };
}

/**
 * Compte pub d'un sponsor → { clef: 'nom' | 'organique' | 'inconnu', nom }.
 * 'organique' : aucun compte renseigné ; 'inconnu' : un compte est renseigné mais introuvable (ou sans nom).
 */
export function comptePubDe(sponsor, index) {
  const id = idTexte(sponsor?.comptePubId);
  const ext = cleExterne(sponsor?.compteId);
  if (!id && !ext) return { clef: 'organique', nom: '' };
  const nom = id ? index?.parId?.get(id) : index?.parExterne?.get(ext);
  return nom ? { clef: 'nom', nom } : { clef: 'inconnu', nom: '' };
}

/** Texte à afficher dans la colonne « Compte pub » ; `libelles` = { organique, inconnu } (déjà traduits par l'appelant). */
export function textePubSponsor(sponsor, index, libelles) {
  const r = comptePubDe(sponsor, index);
  return r.clef === 'nom' ? r.nom : libelles[r.clef];
}

/** Texte normalisé où chercher un sponsor : nom du client, nom enregistré sur le sponsor, nom de la campagne. */
export function texteRechercheSponsor(sponsor, client) {
  return normaliser(`${client?.nomRecherche ?? client?.nom ?? ''} ${sponsor?.clientNom ?? ''} ${typeof sponsor?.campagne === 'string' ? sponsor.campagne : ''}`);
}
