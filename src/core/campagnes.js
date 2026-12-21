// =============================================================================
// src/core/campagnes.js — « Confirmer le lien de la campagne » (lot 23, ARCHITECTURE §20, D26).
// Logique pure (aucun accès réseau, aucun appel Meta/TikTok : le navigateur ne lit que `campagnesPub`, écrit par
// l'assistant).
//
//  - `campagnesPub/{plateforme}_{compteId}` = { compteNom, maj, campagnes: [{id, nom, statut}] } (≤ 200 campagnes).
//  - Sponsor (opération) : champs FACULTATIFS lienPlateforme ('meta'|'tiktok'), compteId, campagnesLiees (ids, ≤ 10,
//    jamais des noms), statutLien ('propose'|'confirme'). (`plateforme` existe déjà sur l'opération avec un autre
//    sens : « Meta / TikTok / autre » commandé ; le lien utilise donc `lienPlateforme`.)
//  - Client : aliasCampagnes (≤ 10 noms de ≤ 80 caractères), facultatif.
//  - Une campagne n'est JAMAIS liée sans confirmation : proposerCampagne ne fait que proposer.
// =============================================================================
import { ErreurMetier } from './erreurs.js';
import { normaliser } from './text.js';

export const PLATEFORMES_LIEN = ['meta', 'tiktok'];
export const STATUTS_LIEN = ['propose', 'confirme'];
export const MAX_CAMPAGNES_PUB = 200;
export const MAX_LIEES = 10;
export const MAX_ALIAS = 10;
export const MAX_NOM_ALIAS = 80;
export const MAX_NOM_COMPTE = 80;
export const MAX_NOM_CAMPAGNE = 120;
export const MAX_STATUT_CAMPAGNE = 30;
/** Identifiant plateforme (compte ou campagne) : lettres, chiffres, _ . : - */
export const RE_ID_EXTERNE = /^[A-Za-z0-9_.:-]{1,64}$/;

const estTexte = (v) => typeof v === 'string';
const estMs = (v) => Number.isInteger(v) && v > 1_500_000_000_000;

function resultat(erreurs) { return { ok: erreurs.length === 0, erreurs }; }

// ---------------------------------------------------------------------------
// Identifiant du document campagnesPub
// ---------------------------------------------------------------------------
export function idCampagnesPub(plateforme, compteId) {
  if (!PLATEFORMES_LIEN.includes(plateforme)) throw new ErreurMetier('valeur_inconnue', { champ: 'plateforme' });
  if (!estTexte(compteId) || !RE_ID_EXTERNE.test(compteId)) throw new ErreurMetier('valeur_inconnue', { champ: 'compteId' });
  return `${plateforme}_${compteId}`;
}

/** { plateforme, compteId } d'un id `meta_act_123`, ou null si l'id n'a pas la forme attendue. */
export function lireIdCampagnesPub(id) {
  if (!estTexte(id)) return null;
  const i = id.indexOf('_');
  if (i < 1) return null;
  const plateforme = id.slice(0, i);
  const compteId = id.slice(i + 1);
  if (!PLATEFORMES_LIEN.includes(plateforme) || !RE_ID_EXTERNE.test(compteId)) return null;
  return { plateforme, compteId };
}

// ---------------------------------------------------------------------------
// Document campagnesPub (miroir des règles + contrôle de chaque campagne, que les règles ne peuvent pas faire)
// ---------------------------------------------------------------------------
function campagneValide(c) {
  return c !== null && typeof c === 'object' && !Array.isArray(c)
    && Object.keys(c).length === 3
    && estTexte(c.id) && RE_ID_EXTERNE.test(c.id)
    && estTexte(c.nom) && c.nom.length >= 1 && c.nom.length <= MAX_NOM_CAMPAGNE
    && estTexte(c.statut) && c.statut.length >= 1 && c.statut.length <= MAX_STATUT_CAMPAGNE;
}

/** `maj` est lu en millisecondes (le Timestamp Firestore est converti par la couche données). */
export function validerCampagnesPub(d, { id } = {}) {
  const e = [];
  const o = d !== null && typeof d === 'object' ? d : {};
  const cles = Object.keys(o);
  if (cles.length !== 3 || !['compteNom', 'maj', 'campagnes'].every((k) => cles.includes(k))) e.push({ champ: 'doc', code: 'champs_inattendus' });
  if (!lireIdCampagnesPub(id)) e.push({ champ: 'id', code: 'valeur_inconnue' });
  if (!estTexte(o.compteNom) || o.compteNom.length < 1 || o.compteNom.length > MAX_NOM_COMPTE) e.push({ champ: 'compteNom', code: 'invalide' });
  if (!estMs(o.maj)) e.push({ champ: 'maj', code: 'invalide' });
  if (!Array.isArray(o.campagnes) || o.campagnes.length > MAX_CAMPAGNES_PUB) e.push({ champ: 'campagnes', code: 'invalide' });
  else if (!o.campagnes.every(campagneValide)) e.push({ champ: 'campagnes', code: 'campagne_invalide' });
  return resultat(e);
}

/**
 * Documents lus → comptes prêts pour l'écran : [{cle, plateforme, compteId, compteNom, maj, campagnes}] triés par nom.
 * Un document dont l'id est inconnu ou dont le nom est invalide est ignoré ; une campagne invalide est écartée
 * (jamais affichée), les autres restent.
 */
export function comptesDepuisDocs(docs) {
  if (!Array.isArray(docs)) return [];
  const sortie = [];
  for (const d of docs) {
    const lu = lireIdCampagnesPub(d?.id);
    if (!lu || !estTexte(d.compteNom) || d.compteNom.length < 1 || d.compteNom.length > MAX_NOM_COMPTE) continue;
    const campagnes = (Array.isArray(d.campagnes) ? d.campagnes : []).filter(campagneValide).slice(0, MAX_CAMPAGNES_PUB)
      .map((c) => ({ id: c.id, nom: c.nom, statut: c.statut }));
    sortie.push({ cle: d.id, ...lu, compteNom: d.compteNom, maj: estMs(d.maj) ? d.maj : null, campagnes });
  }
  return sortie.sort((a, b) => a.compteNom.localeCompare(b.compteNom, 'fr') || a.cle.localeCompare(b.cle));
}

/** Recherche (sans accent ni casse) dans le nom ou l'identifiant. */
export function filtrerCampagnes(campagnes, q) {
  const liste = Array.isArray(campagnes) ? campagnes : [];
  const n = normaliser(q);
  if (!n) return liste;
  return liste.filter((c) => normaliser(c.nom).includes(n) || normaliser(c.id).includes(n));
}

// ---------------------------------------------------------------------------
// Alias de campagnes du client
// ---------------------------------------------------------------------------
/** Une ligne = un nom ; espaces nettoyés, lignes vides et doublons (sans casse) retirés. */
export function parserAlias(texte) {
  if (!estTexte(texte)) return [];
  const vus = new Set();
  const sortie = [];
  for (const brut of texte.split(/\r?\n/)) {
    const nom = brut.replace(/\s+/g, ' ').trim();
    const cle = normaliser(nom);
    if (!nom || vus.has(cle)) continue;
    vus.add(cle);
    sortie.push(nom);
  }
  return sortie;
}

export function validerAlias(liste) {
  if (!Array.isArray(liste)) return resultat([{ champ: 'aliasCampagnes', code: 'invalide' }]);
  const e = [];
  if (liste.length > MAX_ALIAS) e.push({ champ: 'aliasCampagnes', code: 'trop_long' });
  else if (!liste.every((x) => estTexte(x) && x.trim().length >= 1 && x.length <= MAX_NOM_ALIAS)) e.push({ champ: 'aliasCampagnes', code: 'trop_long' });
  return resultat(e);
}

// ---------------------------------------------------------------------------
// Proposition (jamais appliquée seule)
// ---------------------------------------------------------------------------
const LONGUEUR_MIN = 3;

/**
 * Cherche dans les campagnes des comptes celle qui ressemble le plus aux alias puis au nom du client.
 * Score : alias identique 6 · nom identique 5 · alias contenu dans la campagne 4 · nom du client contenu 3
 * (3 caractères au moins). Égalité : l'ordre des comptes (déjà trié) puis celui des campagnes. → {cle, campagneId, via} | null
 */
export function proposerCampagne({ nomClient, aliases = [], comptes = [] } = {}) {
  const cibles = [];
  for (const a of Array.isArray(aliases) ? aliases : []) { const n = normaliser(a); if (n.length >= 1) cibles.push({ n, via: 'alias' }); }
  const nc = normaliser(nomClient);
  if (nc) cibles.push({ n: nc, via: 'nom' });
  let meilleur = null;
  for (const compte of Array.isArray(comptes) ? comptes : []) {
    for (const camp of compte.campagnes ?? []) {
      const nom = normaliser(camp.nom);
      for (const { n, via } of cibles) {
        let score = 0;
        if (nom === n) score = via === 'alias' ? 6 : 5;
        else if (n.length >= LONGUEUR_MIN && nom.includes(n)) score = via === 'alias' ? 4 : 3;
        if (score > 0 && (!meilleur || score > meilleur.score)) meilleur = { score, cle: compte.cle, campagneId: camp.id, via };
      }
    }
  }
  return meilleur ? { cle: meilleur.cle, campagneId: meilleur.campagneId, via: meilleur.via } : null;
}

// ---------------------------------------------------------------------------
// Lien d'un sponsor
// ---------------------------------------------------------------------------
export function validerLien(lien) {
  const o = lien !== null && typeof lien === 'object' ? lien : {};
  const e = [];
  if (!PLATEFORMES_LIEN.includes(o.plateforme)) e.push({ champ: 'plateforme', code: 'valeur_inconnue' });
  if (!estTexte(o.compteId) || !RE_ID_EXTERNE.test(o.compteId)) e.push({ champ: 'compteId', code: 'valeur_inconnue' });
  const l = o.campagnesLiees;
  if (!Array.isArray(l) || l.length < 1) e.push({ champ: 'campagnesLiees', code: 'requis' });
  else if (l.length > MAX_LIEES) e.push({ champ: 'campagnesLiees', code: 'trop_long' });
  else if (!l.every((x) => estTexte(x) && RE_ID_EXTERNE.test(x)) || new Set(l).size !== l.length) e.push({ champ: 'campagnesLiees', code: 'valeur_inconnue' });
  if (!STATUTS_LIEN.includes(o.statutLien)) e.push({ champ: 'statutLien', code: 'valeur_inconnue' });
  return resultat(e);
}

/** Champs à écrire sur l'opération. Lève ErreurMetier si le lien est invalide. */
export function construireLien(lien) {
  const r = validerLien(lien);
  if (!r.ok) throw new ErreurMetier('valeur_inconnue', { champ: r.erreurs[0].champ });
  return { lienPlateforme: lien.plateforme, compteId: lien.compteId, campagnesLiees: [...lien.campagnesLiees], statutLien: lien.statutLien };
}

/** Lien lisible d'une opération, ou null s'il n'y en a pas (ou s'il est incomplet / invalide). */
export function lienDeOperation(op) {
  if (!op || typeof op !== 'object') return null;
  const lien = { plateforme: op.lienPlateforme, compteId: op.compteId, campagnesLiees: op.campagnesLiees, statutLien: op.statutLien };
  return validerLien(lien).ok ? { ...lien, campagnesLiees: [...lien.campagnesLiees] } : null;
}

/** Lien + noms trouvés dans campagnesPub (sinon identifiant seul, nom vide) pour l'affichage. */
export function resumeLien(op, comptes) {
  const lien = lienDeOperation(op);
  if (!lien) return null;
  const compte = (Array.isArray(comptes) ? comptes : []).find((c) => c.plateforme === lien.plateforme && c.compteId === lien.compteId) ?? null;
  const parId = new Map((compte?.campagnes ?? []).map((c) => [c.id, c.nom]));
  return {
    plateforme: lien.plateforme, compteId: lien.compteId, statutLien: lien.statutLien, compteNom: compte?.compteNom ?? '',
    campagnes: lien.campagnesLiees.map((id) => ({ id, nom: parId.get(id) ?? '' })),
  };
}
