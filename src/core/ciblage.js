// =============================================================================
// src/core/ciblage.js — « Ciblage attendu » d'un client / d'un sponsor (lot « ciblage », D56). Logique pure.
//
// Champ FACULTATIF `ciblageAttendu` sur clients/{id} (et sur un sponsor, copié de la suggestion et modifiable) :
//   { ageMin, ageMax (entiers 13-65 ou null), genre 'tous'|'femmes'|'hommes', placements ⊂ [facebook, instagram, whatsapp, tiktok],
//     note ≤ 200 (facultative) }.
// Les règles Firestore ne font qu'un contrôle LÉGER (forme + bornes) : l'application (ce module) garantit le reste
// (ageMin ≤ ageMax, placements sans doublon). Aucun montant. Rien n'est supprimé : « effacer » = poser null / ne pas copier.
// =============================================================================
export const AGE_MIN = 13;
export const AGE_MAX = 65;
export const GENRES = ['tous', 'femmes', 'hommes'];
export const PLACEMENTS = ['facebook', 'instagram', 'whatsapp', 'tiktok'];
export const MAX_NOTE_CIBLAGE = 200;
export const CLES_CIBLAGE = ['ageMin', 'ageMax', 'genre', 'placements', 'note'];
/** Les 4 champs recopiés dans une demande de vérification (la note reste sur la fiche). */
export const CLES_CIBLAGE_DEMANDE = ['ageMin', 'ageMax', 'genre', 'placements'];

const estObjet = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const ageOk = (v) => v === null || (Number.isInteger(v) && v >= AGE_MIN && v <= AGE_MAX);
const coupe = (s, n) => [...String(s ?? '').replace(/\s+/g, ' ').trim()].slice(0, n).join('');

/** Forme propre : âges entiers ou null, genre connu, placements dans l'ordre canonique sans doublon, note nettoyée. */
export function normaliserCiblage(c, { avecNote = true } = {}) {
  if (!estObjet(c)) return null;
  const age = (v) => (v === '' || v === undefined || v === null ? null : (typeof v === 'string' && /^\d+$/.test(v.trim()) ? Number(v.trim()) : v));
  const placements = Array.isArray(c.placements) ? PLACEMENTS.filter((p) => c.placements.includes(p)) : [];
  const sortie = { ageMin: age(c.ageMin), ageMax: age(c.ageMax), genre: GENRES.includes(c.genre) ? c.genre : (c.genre ?? 'tous'), placements };
  if (avecNote) sortie.note = coupe(c.note, MAX_NOTE_CIBLAGE);
  return sortie;
}

/** Validation d'un ciblage (même contrat que les règles + garde-fous de l'application) → {ok, erreurs:[{champ, code}]}. */
export function validerCiblage(c, { avecNote = true } = {}) {
  const e = [];
  const err = (champ, code) => e.push({ champ, code });
  if (!estObjet(c)) return { ok: false, erreurs: [{ champ: '', code: 'document_invalide' }] };
  const permis = avecNote ? CLES_CIBLAGE : CLES_CIBLAGE_DEMANDE;
  for (const k of Object.keys(c)) if (!permis.includes(k)) err(k, 'champ_inconnu');
  for (const k of CLES_CIBLAGE_DEMANDE) if (c[k] === undefined) err(k, 'obligatoire');
  if (c.ageMin !== undefined && !ageOk(c.ageMin)) err('ageMin', 'age_invalide');
  if (c.ageMax !== undefined && !ageOk(c.ageMax)) err('ageMax', 'age_invalide');
  if (ageOk(c.ageMin) && ageOk(c.ageMax) && c.ageMin !== null && c.ageMax !== null && c.ageMin > c.ageMax) err('ageMax', 'age_inverse');
  if (c.genre !== undefined && !GENRES.includes(c.genre)) err('genre', 'valeur_inconnue');
  if (c.placements !== undefined) {
    const p = c.placements;
    if (!Array.isArray(p) || p.length > PLACEMENTS.length || !p.every((x) => PLACEMENTS.includes(x)) || new Set(p).size !== p.length) err('placements', 'valeur_inconnue');
  }
  if (avecNote && c.note !== undefined && (typeof c.note !== 'string' || [...c.note].length > MAX_NOTE_CIBLAGE)) err('note', 'trop_long');
  return { ok: e.length === 0, erreurs: e };
}

/** Un ciblage « renseigné » = au moins un critère utile (âge, genre précis, placement) — sinon on le traite comme absent. */
export function ciblageRenseigne(c) {
  return estObjet(c) && validerCiblage(c).ok
    && (c.ageMin !== null || c.ageMax !== null || c.genre !== 'tous' || (Array.isArray(c.placements) && c.placements.length > 0));
}

/** Suggestion à la création d'un sponsor : le ciblage du sponsor précédent, sinon celui du client, sinon rien (jamais deviné). */
export function suggestionCiblage({ precedent = null, client = null } = {}) {
  for (const src of [precedent?.ciblageAttendu, client?.ciblageAttendu]) {
    if (ciblageRenseigne(src)) return normaliserCiblage(src);
  }
  return null;
}

/** Copie pour une demande de vérification (4 champs exacts, sans note). */
export const ciblagePourDemande = (c) => {
  const n = normaliserCiblage(c, { avecNote: false });
  return n && validerCiblage(n, { avecNote: false }).ok ? n : null;
};

/** Éléments d'affichage d'une ligne : {age:'18–45'|'18+'|'–45'|null, genre, placements:[…], note}. L'UI traduit. */
export function elementsCiblage(c) {
  if (!estObjet(c)) return null;
  let age = null;
  if (c.ageMin !== null && c.ageMin !== undefined && c.ageMax !== null && c.ageMax !== undefined) age = `${c.ageMin}–${c.ageMax}`;
  else if (c.ageMin !== null && c.ageMin !== undefined) age = `${c.ageMin}+`;
  else if (c.ageMax !== null && c.ageMax !== undefined) age = `–${c.ageMax}`;
  return { age, genre: GENRES.includes(c.genre) ? c.genre : 'tous', placements: Array.isArray(c.placements) ? c.placements : [], note: typeof c.note === 'string' ? c.note : '' };
}

// -----------------------------------------------------------------------------
// Alerte calculée « ciblage attendu manquant » (jamais stockée, id déterministe auto_ciblage_{clientId})
// -----------------------------------------------------------------------------
const OPS_ACTIVES = ['lance', 'verifie'];

/** Clients (non archivés) qui ont un sponsor actif (sponsoring lancé ou sponsor ouvert actif) et AUCUN ciblage attendu renseigné. */
export function clientsSansCiblage({ clients, operations, sponsorsOuverts } = {}) {
  const liste = (v) => (Array.isArray(v) ? v : []);
  const actifs = new Set();
  for (const o of liste(operations)) if (OPS_ACTIVES.includes(o.statut) && o.clientId) actifs.add(o.clientId);
  for (const s of liste(sponsorsOuverts)) if (s.statut === 'actif' && s.clientId) actifs.add(s.clientId);
  return liste(clients).filter((c) => c && c.archive !== true && actifs.has(c.id) && !ciblageRenseigne(c.ciblageAttendu));
}
