// =============================================================================
// src/core/actualisation.js — Demande d'actualisation client (lot 20). Logique pure, sans réseau.
//
// demandesActualisation/{clientId}_{AAAA-MM-JJ} : UNE demande par client et par jour (jour d'Alger). L'id déterministe
// + la création seule (règles) empêchent tout doublon. Seul l'assistant (ou l'admin) fait avancer l'état ; rien ne
// s'efface (le dernier résultat valide de la projection tracking reste visible). Aucune requête Meta/TikTok ici.
//
// États : en_attente → en_cours → terminee | echouee (en_attente peut aussi aller direct à terminee / echouee).
// Miroir exact du bloc `demandesActualisation` de firestore.rules.
// =============================================================================
import { jourDe, estJour } from './dates.js';

export const ETATS = ['en_attente', 'en_cours', 'terminee', 'echouee'];
export const CHAMPS_OBLIGATOIRES = ['clientId', 'clientNom', 'jour', 'statut', 'demandeLe', 'demandePar'];
export const CHAMPS_DEMANDE = [...CHAMPS_OBLIGATOIRES, 'majLe', 'majPar', 'message'];
export const CHAMPS_FIGES = ['clientId', 'clientNom', 'jour', 'demandeLe', 'demandePar'];
export const TRANSITIONS = {
  en_attente: ['en_cours', 'terminee', 'echouee'],
  en_cours: ['terminee', 'echouee'],
  terminee: [],
  echouee: [],
};
export const MAX_NOM = 80;
export const MAX_MESSAGE = 300;
const TON = { en_attente: 'alerte', en_cours: 'info', terminee: 'bon', echouee: 'danger' };
const MS_MIN = 1500000000000;
const TOLERANCE_FUTUR_MS = 5 * 60_000;

export const tonEtat = (etat) => TON[etat] ?? 'neutre';
export const transitionPermise = (de, vers) => Array.isArray(TRANSITIONS[de]) && TRANSITIONS[de].includes(vers);

export function idDemande(clientId, jour) {
  if (typeof clientId !== 'string' || !clientId || clientId.length > 128 || clientId.includes('/')) throw new Error('clientId invalide');
  if (!estJour(jour)) throw new Error('jour invalide');
  return `${clientId}_${jour}`;
}

const coupe = (s, n) => [...String(s ?? '').replace(/\s+/g, ' ').trim()].slice(0, n).join('');

/** Nouvelle demande du jour (jour d'Alger de `now`) : {id, doc} ; doc = exactement les champs obligatoires. */
export function creerDemande({ clientId, clientNom, uid, now }) {
  const jour = jourDe(now);
  return {
    id: idDemande(clientId, jour),
    doc: { clientId, clientNom: coupe(clientNom, MAX_NOM), jour, statut: 'en_attente', demandeLe: now, demandePar: uid },
  };
}

const err = (champ, code) => ({ champ, code });
const instantOk = (v, now) => Number.isInteger(v) && v > MS_MIN && (now == null || v <= now + TOLERANCE_FUTUR_MS);

/** Validation complète d'un document (même contrat que la règle). → {ok, erreurs:[{champ, code}]} */
export function validerDemande(d, id, { now = null } = {}) {
  if (!d || typeof d !== 'object' || Array.isArray(d)) return { ok: false, erreurs: [err('', 'document_invalide')] };
  const erreurs = [];
  for (const k of Object.keys(d)) if (!CHAMPS_DEMANDE.includes(k)) erreurs.push(err(k, 'champ_inconnu'));
  for (const k of CHAMPS_OBLIGATOIRES) if (d[k] === undefined) erreurs.push(err(k, 'obligatoire'));
  if (typeof d.clientId !== 'string' || !d.clientId || d.clientId.length > 128) erreurs.push(err('clientId', 'invalide'));
  if (typeof d.clientNom !== 'string') erreurs.push(err('clientNom', 'invalide'));
  else if ([...d.clientNom].length > MAX_NOM) erreurs.push(err('clientNom', 'trop_long'));
  if (!estJour(d.jour)) erreurs.push(err('jour', 'jour_invalide'));
  else if (id !== `${d.clientId}_${d.jour}`) erreurs.push(err('id', 'id_incoherent'));
  if (!ETATS.includes(d.statut)) erreurs.push(err('statut', 'etat_inconnu'));
  if (!instantOk(d.demandeLe, now)) erreurs.push(err('demandeLe', 'instant_invalide'));
  if (typeof d.demandePar !== 'string' || !d.demandePar || d.demandePar.length > 128) erreurs.push(err('demandePar', 'invalide'));
  if (d.majLe !== undefined && !instantOk(d.majLe, now)) erreurs.push(err('majLe', 'instant_invalide'));
  if (d.majPar !== undefined && (typeof d.majPar !== 'string' || !d.majPar || d.majPar.length > 128)) erreurs.push(err('majPar', 'invalide'));
  if (d.message !== undefined && (typeof d.message !== 'string' || [...d.message].length > MAX_MESSAGE)) erreurs.push(err('message', 'trop_long'));
  return { ok: erreurs.length === 0, erreurs };
}

/** Mise à jour (assistant / admin) : état qui avance, identité figée, majLe + majPar posés. */
export function validerMiseAJour(ancien, nouveau, { now = null } = {}) {
  const erreurs = [];
  for (const k of CHAMPS_FIGES) if (nouveau?.[k] !== ancien?.[k]) erreurs.push(err(k, 'champ_fige'));
  if (!transitionPermise(ancien?.statut, nouveau?.statut)) erreurs.push(err('statut', 'transition_interdite'));
  if (!instantOk(nouveau?.majLe, now)) erreurs.push(err('majLe', 'instant_invalide'));
  if (typeof nouveau?.majPar !== 'string' || !nouveau.majPar) erreurs.push(err('majPar', 'invalide'));
  const v = validerDemande(nouveau, `${nouveau?.clientId}_${nouveau?.jour}`, { now });
  for (const e of v.erreurs) if (!erreurs.some((x) => x.champ === e.champ && x.code === e.code)) erreurs.push(e);
  return { ok: erreurs.length === 0, erreurs };
}

/** État du bouton « Demander une actualisation » : seule une demande d'AUJOURD'HUI (jour d'Alger) le bloque. */
export function etatBouton(demande, now) {
  if (demande && demande.jour === jourDe(now) && ETATS.includes(demande.statut)) {
    return { peutDemander: false, etat: demande.statut, motif: 'deja_demandee', ton: tonEtat(demande.statut) };
  }
  return { peutDemander: true, etat: null, motif: null, ton: 'neutre' };
}
