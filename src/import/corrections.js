// Import — corrections par client (docs/ARCHITECTURE.md §42, décision D49).
// Fichier de corrections FACULTATIF, LOCAL (jamais committé, jamais envoyé ailleurs). Module PUR : aucune écriture,
// aucun journal. Les corrections ne modifient jamais le fichier d'origine ni Firestore : elles agissent sur le PLAN
// d'import (ce qui sera écrit). Format : { "corrections": [ { "client", "action", "soldeDzd", "note" } ] }.
import { MAX_DZD } from '../core/constants.js';
import { normaliser, telKey } from '../core/text.js';
import { estObjet } from './nettoyer.js';

export const ACTIONS_CORRECTION = ['dette_zero', 'exclure', 'solde_final', 'garder'];
export const MAX_ENTREES = 500;
export const TAILLE_MAX_CORRECTIONS = 1024 * 1024;

/** Clé d'appariement : minuscules, sans accents, ponctuation et espaces répétés ignorés (lettres arabes conservées). */
export function cleNom(s) {
  return normaliser(s).replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ').trim();
}

/**
 * Lit et valide le texte du fichier de corrections. Ne lève jamais.
 * Une entrée invalide n'est pas fatale : elle est gardée avec `erreur` et sera « non appliquée (invalide) ».
 * @returns {{ok: true, corrections: Array<{client: string, action: string, soldeDzd: number|null, note: string, erreur: string|null}>}
 *          | {ok: false, code: string, message: string}}
 */
export function lireCorrections(texte) {
  let t = texte;
  if (t instanceof Uint8Array || t instanceof ArrayBuffer) {
    try { t = new TextDecoder('utf-8').decode(t); } catch { return { ok: false, code: 'illisible', message: 'Le fichier de corrections n\'est pas un texte lisible.' }; }
  }
  if (typeof t !== 'string' || t.trim() === '') return { ok: false, code: 'vide', message: 'Le fichier de corrections est vide.' };
  if (t.length > TAILLE_MAX_CORRECTIONS) return { ok: false, code: 'trop_gros', message: 'Le fichier de corrections est trop gros (1 Mo maximum).' };
  if (t.charCodeAt(0) === 0xfeff) t = t.slice(1);
  let obj;
  try { obj = JSON.parse(t); } catch { return { ok: false, code: 'json', message: 'Le fichier de corrections n\'est pas un JSON valide.' }; }
  const liste = Array.isArray(obj) ? obj : (estObjet(obj) ? obj.corrections : null);
  if (!Array.isArray(liste)) return { ok: false, code: 'liste', message: 'Le fichier de corrections doit contenir une liste « corrections ».' };
  if (liste.length > MAX_ENTREES) return { ok: false, code: 'trop_entrees', message: `Trop de corrections (${liste.length}, maximum ${MAX_ENTREES}).` };
  const corrections = liste.map((e) => {
    const o = estObjet(e) ? e : {};
    const client = typeof o.client === 'string' ? o.client.trim().slice(0, 120) : '';
    const action = typeof o.action === 'string' ? o.action.trim().toLowerCase() : '';
    const note = typeof o.note === 'string' ? o.note.trim().slice(0, 300) : '';
    let erreur = null;
    let soldeDzd = null;
    if (!estObjet(e)) erreur = 'invalide';
    else if (!client) erreur = 'client_manquant';
    else if (!ACTIONS_CORRECTION.includes(action)) erreur = 'action_inconnue';
    else if (action === 'solde_final') {
      if (Number.isSafeInteger(o.soldeDzd) && o.soldeDzd >= 0 && o.soldeDzd <= MAX_DZD) soldeDzd = o.soldeDzd;
      else erreur = 'solde_invalide';
    }
    return { client, action, soldeDzd, note, erreur };
  });
  return { ok: true, corrections };
}

/**
 * Apparie chaque correction à UN client (nom normalisé exact). Aucun ou plusieurs clients → non appliquée.
 * Deux corrections sur le même client : seule la première est retenue (« deja_corrige »).
 * @param {Array} corrections  sortie de lireCorrections
 * @param {Array<{id: string, nom: string}>} clients
 * @returns {Array<{n: number, action: string, statut: 'a_appliquer'|'non_appliquee', raison: string|null, clientId: string|null, soldeImposeDzd: number|null}>}
 */
export function apparier(corrections, clients) {
  const parCle = new Map();
  for (const c of clients ?? []) {
    const k = cleNom(c.nom);
    if (!k) continue;
    if (!parCle.has(k)) parCle.set(k, []);
    parCle.get(k).push(String(c.id));
  }
  const pris = new Set();
  return (corrections ?? []).map((c, i) => {
    const base = { n: i + 1, action: c.action || 'inconnue', clientId: null, soldeImposeDzd: c.action === 'solde_final' ? c.soldeDzd : null };
    if (c.erreur) return { ...base, statut: 'non_appliquee', raison: 'invalide' };
    const ids = parCle.get(cleNom(c.client)) ?? [];
    if (ids.length === 0) return { ...base, statut: 'non_appliquee', raison: 'introuvable' };
    if (ids.length > 1) return { ...base, statut: 'non_appliquee', raison: 'ambigue' };
    if (pris.has(ids[0])) return { ...base, statut: 'non_appliquee', raison: 'deja_corrige' };
    pris.add(ids[0]);
    return { ...base, statut: 'a_appliquer', raison: null, clientId: ids[0] };
  });
}

/** Ids des clients à exclure (corrections « exclure » appariées). */
export function idsExclus(lignes) {
  return new Set((lignes ?? []).filter((l) => l.statut === 'a_appliquer' && l.action === 'exclure').map((l) => l.clientId));
}

const VIDE_EXCLUS = () => ({ clients: 0, sponsorings: 0, paiements: 0, ventes: 0, studio: 0, reclamations: 0, autres: 0 });

/**
 * Retire de la base nettoyée de l'ANCIEN CRM le client exclu et tout ce qui s'y rattache (sponsorings, to-do, paiements,
 * rendez-vous et shootings studio, jours de sponsor ouvert, liens du site). Le rattachement reproduit convertir.js :
 * identifiant connu, sinon (studio) téléphone, sinon nom normalisé. Ne modifie pas `base`.
 * @returns {{base: object, exclus: object, ignores: Array<{collection: string, id: string, raison: string}>}}
 */
export function filtrerBaseAncienne(base, ids) {
  const exclus = VIDE_EXCLUS();
  const ignores = [];
  if (!ids || ids.size === 0) return { base, exclus, ignores };
  const clients = base.clients ?? [];
  const connus = new Set(clients.map((c) => String(c.id)));
  const parNom = new Map();
  const parTel = new Map();
  for (const c of clients) {
    const nom = String((typeof c.name === 'string' && c.name.trim()) ? c.name : (c.username ?? '')).trim().slice(0, 80);
    const n = normaliser(nom);
    if (n && !parNom.has(n)) parNom.set(n, String(c.id));
    const k = telKey(String(c.phone || c.whatsapp || '').slice(0, 30));
    if (k && !parTel.has(k)) parTel.set(k, String(c.id));
  }
  const clientDe = (d, studio) => {
    if (d.clientId !== undefined && d.clientId !== null && connus.has(String(d.clientId))) return String(d.clientId);
    if (studio) {
      const k = telKey(d.phone);
      if (k && parTel.has(k)) return parTel.get(k);
    }
    const n = normaliser(d.clientName);
    return n && parNom.has(n) ? parNom.get(n) : null;
  };
  const garde = (col, cle, studio = false) => (base[col] ?? []).filter((d) => {
    if (!ids.has(clientDe(d, studio))) return true;
    exclus[cle] += 1;
    ignores.push({ collection: col, id: String(d.id ?? ''), raison: 'exclu_correction' });
    return false;
  });
  const filtre = { ...base };
  filtre.clients = clients.filter((c) => {
    if (!ids.has(String(c.id))) return true;
    exclus.clients += 1;
    ignores.push({ collection: 'clients', id: String(c.id), raison: 'exclu_correction' });
    return false;
  });
  filtre.transactions = garde('transactions', 'sponsorings');
  filtre.todoTransactions = garde('todoTransactions', 'sponsorings');
  filtre.payments = garde('payments', 'paiements');
  filtre.studioBookings = garde('studioBookings', 'studio', true);
  filtre.productShoots = garde('productShoots', 'studio', true);
  // lus seulement pour l'ancien calcul de dette : rattachement par identifiant
  for (const col of ['openSponsorDays', 'studioSiteLinks']) {
    filtre[col] = (base[col] ?? []).filter((d) => {
      if (!ids.has(String(d.clientId ?? ''))) return true;
      exclus.autres += 1;
      return false;
    });
  }
  return { base: filtre, exclus, ignores };
}

/** Nom d'un client de l'ancien CRM tel que convertir.js le lit (nom, sinon identifiant de connexion). */
export function nomClientAncien(c) {
  return String((typeof c.name === 'string' && c.name.trim()) ? c.name : (c.username ?? '')).trim().slice(0, 80);
}

/** Apparie puis filtre la base nettoyée de l'ancien CRM : {lignes, ids, base, exclus, ignores}. */
export function preparerBaseAncienne(base, corrections) {
  const lignes = apparier(corrections, (base.clients ?? []).map((c) => ({ id: String(c.id), nom: nomClientAncien(c) })));
  const ids = idsExclus(lignes);
  return { lignes, ids, ...filtrerBaseAncienne(base, ids) };
}

/** Même chose pour une sauvegarde du NOUVEAU CRM (format N) : documents par `clientId`. */
export function filtrerOriginauxN(originaux, ids) {
  const exclus = VIDE_EXCLUS();
  const ignores = [];
  if (!ids || ids.size === 0) return { originaux, exclus, ignores };
  const cles = { operations: 'sponsorings', encaissements: 'paiements', ventes: 'ventes', rdvStudio: 'studio', shootingsStudio: 'studio', reclamations: 'reclamations' };
  const sortie = { ...originaux };
  for (const [col, cle] of Object.entries(cles)) {
    sortie[col] = (originaux[col] ?? []).filter((d) => {
      if (!ids.has(String(d.clientId ?? ''))) return true;
      exclus[cle] += 1;
      ignores.push({ collection: col, id: String(d.id), raison: 'exclu_correction' });
      return false;
    });
  }
  sortie.clients = (originaux.clients ?? []).filter((c) => {
    if (!ids.has(String(c.id))) return true;
    exclus.clients += 1;
    ignores.push({ collection: 'clients', id: String(c.id), raison: 'exclu_correction' });
    return false;
  });
  return { originaux: sortie, exclus, ignores };
}

/**
 * Applique les corrections de SOLDE (dette_zero, solde_final, garder) et remplit les lignes du rapport.
 * Mécanisme : on ajuste `soldeOuvertureDzd` du client (solde reporté) pour que son solde final soit celui voulu, SANS créer
 * ni encaissement, ni vente, ni avance : aucune écriture d'argent, aucune caisse touchée. Le solde = ouverture + opérations +
 * ventes − encaissements (core/debts.js) : relancer l'import avec le même fichier donne exactement le même résultat.
 * Les lignes « exclure » reçoivent seulement leur ancien solde (le client n'est plus dans le plan).
 *
 * @param {Array} lignes  sortie d'apparier (modifiées sur place)
 * @param {{docs: Map<string, object>, soldeAvant: (id: string) => number, soldeActuel: (id: string) => number, aujourdhui: string}} ctx
 * @returns {Array} lignes complétées (ancienSoldeDzd, soldeImposeDzd, ecartDzd, effet, statut)
 */
export function appliquerSoldes(lignes, { docs, soldeAvant, soldeActuel, aujourdhui }) {
  for (const l of lignes) {
    if (l.statut !== 'a_appliquer') { l.ancienSoldeDzd = null; l.ecartDzd = null; l.effet = null; continue; }
    const ancien = soldeAvant(l.clientId);
    l.ancienSoldeDzd = ancien;
    if (l.action === 'exclure') {
      l.soldeImposeDzd = 0; l.ecartDzd = -ancien; l.effet = 'exclu'; l.statut = 'appliquee';
      continue;
    }
    const doc = docs.get(l.clientId);
    const actuel = soldeActuel(l.clientId);
    if (l.action === 'garder') {
      l.soldeImposeDzd = actuel; l.ecartDzd = 0; l.effet = 'confirme'; l.statut = 'confirmee';
      continue;
    }
    const cible = l.action === 'dette_zero' ? 0 : l.soldeImposeDzd;
    doc.soldeOuvertureDzd = (Number.isSafeInteger(doc.soldeOuvertureDzd) ? doc.soldeOuvertureDzd : 0) + (cible - actuel) + 0;
    doc.soldeDzd = cible + 0;
    doc.detteDepuis = cible > 0 ? (doc.detteDepuis ?? aujourdhui) : null;
    l.soldeImposeDzd = cible;
    l.ecartDzd = cible - ancien;
    l.effet = cible === ancien ? 'aucun' : (l.action === 'dette_zero' ? (ancien > 0 ? 'dette_effacee' : 'avance_effacee') : 'solde_impose');
    l.statut = 'appliquee';
  }
  return lignes;
}

/** Totaux dette / avances à partir d'une liste de soldes. */
export function totauxSoldes(soldes) {
  const t = { detteTotaleDzd: 0, avancesTotalesDzd: 0, nbClientsEnDette: 0 };
  for (const s of soldes) { if (s > 0) { t.detteTotaleDzd += s; t.nbClientsEnDette += 1; } else t.avancesTotalesDzd += -s; }
  return t;
}

/** Version PERSISTABLE (sans nom ni note de client) du rapport de corrections. */
export function rapportCorrections({ lignes, exclus, totauxAvant, totauxApres, caissesAvant, caissesApres, fichier }) {
  const diff = (a, b) => ({ liquideDzd: b.liquideDzd - a.liquideDzd + 0, baridimobDzd: b.baridimobDzd - a.baridimobDzd + 0, usdtCents: b.usdtCents - a.usdtCents + 0 });
  return {
    fichier: String(fichier ?? '').slice(0, 100),
    lignes: lignes.map((l) => ({
      n: l.n, action: l.action, statut: l.statut, raison: l.raison ?? null, effet: l.effet ?? null,
      ancienSoldeDzd: l.ancienSoldeDzd ?? null, soldeImposeDzd: l.soldeImposeDzd ?? null, ecartDzd: l.ecartDzd ?? null,
    })),
    exclus,
    totaux: { avant: totauxAvant, apres: totauxApres },
    caisses: { avant: caissesAvant, apres: caissesApres, ecart: diff(caissesAvant, caissesApres) },
  };
}

/** Détails LOCAUX (nom saisi + note) alignés sur les lignes : jamais dans le rapport persisté. */
export function detailsLocaux(corrections) {
  return corrections.map((c) => ({ nom: c.client, note: c.note }));
}
