// =============================================================================
// src/core/relances.js — Relances tracées + retour après 48 h (docs/ARCHITECTURE.md §36, décision D43).
// Logique pure : aucun DOM, aucun réseau, aucune horloge (l'instant « now » est un argument). Les arguments ne sont jamais
// modifiés. Aucun montant en dollars : tout est en dinars (entiers).
//
// Une relance = une trace `relances/{id}` écrite quand l'employé ouvre WhatsApp (relance de paiement ou « Envoyer les
// résultats »). Champs : uid, nom (auteur), clientId, clientNom, type (paiement|resultats), montantDzd (reste dû au moment
// de la relance, 0 pour les résultats), jour (jour d'Alger), issue ('' | repondu | promis | sans_reponse), promesse
// ('' | AAAA-MM-JJ), note (≤ 140), creeLe (horodatage serveur), issueLe (null | horodatage serveur du marquage).
//
//   construireRelance({type, client, uid, nom, today}) → document sans `creeLe` (ajouté par le serveur)
//   validerIssue({issue, promesse, note}, today)       → {ok, valeurs, erreurs}
//   etatRelance(relance, client, now)                  → {etat, retourLe, joursDepuis}
//        etat : 'resolue' | 'paiement_partiel' | 'a_reprendre' | 'en_attente' | 'expiree' | 'sans_objet'
//   retoursDuJour({relances, clients, now, uid, estAdmin}) → relances de paiement à reprendre (calcul à l'ouverture)
//   trierRelances, badgeRetour, joursFenetre, peutMarquerIssue, descriptionRelance
// =============================================================================
import { ErreurMetier } from './erreurs.js';
import { entier } from './money.js';
import { estJour, jourDe, msDe, ajouterJours, joursEntre } from './dates.js';

export const TYPES_RELANCE = Object.freeze(['paiement', 'resultats']);
export const ISSUES = Object.freeze(['repondu', 'promis', 'sans_reponse']);
export const DELAI_RETOUR_MS = 48 * 3_600_000;
/** Une relance n'est suivie que pendant ce nombre de jours (borne aussi la lecture : `jour in [22 valeurs]`). */
export const FENETRE_JOURS = 21;
/** Une promesse de paiement va d'aujourd'hui à +14 jours. */
export const PROMESSE_MAX_JOURS = 14;
export const NOTE_MAX = 140;
export const MONTANT_MAX = 100_000_000;

const liste = (v) => (Array.isArray(v) ? v : []);
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const texteNet = (v) => (typeof v === 'string' ? v.trim() : '');

/** Instant en ms : entier, ou objet Timestamp Firestore (`toMillis`) ; sinon null. */
export function instantDe(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (v && typeof v === 'object' && typeof v.toMillis === 'function') {
    const m = v.toMillis();
    return typeof m === 'number' && Number.isFinite(m) ? m : null;
  }
  return null;
}

/** Document à écrire (sans `creeLe`, posé par le serveur). Lève ErreurMetier si le type, le client ou l'auteur manquent. */
export function construireRelance({ type, client, uid, nom, today } = {}) {
  if (!TYPES_RELANCE.includes(type)) throw new ErreurMetier('valeur_inconnue', { champ: 'type' });
  if (!client || typeof client.id !== 'string' || client.id === '' || client.id.length > 128) throw new ErreurMetier('client_introuvable');
  if (typeof uid !== 'string' || uid === '') throw new ErreurMetier('profil_absent');
  if (!estJour(today)) throw new ErreurMetier('date_invalide', { jour: today });
  const montant = type === 'paiement' ? Math.min(Math.max(0, entier(client.soldeDzd)), MONTANT_MAX) : 0;
  return {
    uid, nom: texteNet(nom).slice(0, 60), clientId: client.id, clientNom: texteNet(client.nom).slice(0, 120), type,
    montantDzd: montant, jour: today,
    issue: '', promesse: '', note: '', issueLe: null,
  };
}

/** Issue marquée après coup. « promis » exige une date de aujourd'hui à +14 jours ; sinon la date est vidée. */
export function validerIssue({ issue, promesse, note } = {}, today) {
  const erreurs = [];
  if (!ISSUES.includes(issue)) erreurs.push({ champ: 'issue', code: 'valeur_inconnue' });
  let p = '';
  if (issue === 'promis') {
    if (!estJour(promesse) || !estJour(today)) erreurs.push({ champ: 'promesse', code: 'date_invalide' });
    else if (promesse < today || promesse > ajouterJours(today, PROMESSE_MAX_JOURS)) erreurs.push({ champ: 'promesse', code: 'date_invalide' });
    else p = promesse;
  }
  if (erreurs.length) return { ok: false, valeurs: null, erreurs };
  return { ok: true, valeurs: { issue, promesse: p, note: texteNet(note).slice(0, NOTE_MAX) }, erreurs: [] };
}

/**
 * État d'une relance de paiement à l'instant `now` (ms), d'après le solde ACTUEL du client (aucune écriture) :
 *  - resolue          : le solde est ≤ 0 (un encaissement ou règlement couvre le reste dû) ;
 *  - expiree          : plus de 21 jours depuis la relance ;
 *  - paiement_partiel : le solde a baissé sous le reste dû relancé (un encaissement a eu lieu depuis) : pas de retour ;
 *  - a_reprendre      : 48 h écoulées (ou la date promise est arrivée) sans encaissement ;
 *  - en_attente       : trop tôt ;
 *  - sans_objet       : relance « résultats », client inconnu, relance illisible.
 * Limite assumée : « sans encaissement » se déduit du solde (une nouvelle dette ajoutée entre-temps peut masquer un petit
 * paiement) ; le plan gratuit n'a pas de tâche de fond, et relire les encaissements de chaque client coûterait des lectures.
 */
export function etatRelance(relance, client, now) {
  const vide = { etat: 'sans_objet', retourLe: null, joursDepuis: null };
  const cree = instantDe(relance?.creeLe);
  if (!relance || relance.type !== 'paiement' || !client || cree === null || !Number.isFinite(now)) return vide;
  const joursDepuis = Math.max(0, joursEntre(jourDe(cree), jourDe(now)));
  const solde = entier(client.soldeDzd);
  const promis = relance.issue === 'promis' && estJour(relance.promesse);
  const retourLe = promis ? msDe(relance.promesse) : cree + DELAI_RETOUR_MS;
  const sortie = (etat) => ({ etat, retourLe, joursDepuis });
  if (solde <= 0) return sortie('resolue');
  if (joursDepuis > FENETRE_JOURS) return sortie('expiree');
  if (solde < entier(relance.montantDzd)) return sortie('paiement_partiel');
  return sortie(now >= retourLe ? 'a_reprendre' : 'en_attente');
}

/** Plus récente d'abord ; à égalité, id décroissant. Copie triée. */
export function trierRelances(relances) {
  return liste(relances).filter((r) => r && typeof r === 'object')
    .sort((a, b) => (instantDe(b.creeLe) ?? 0) - (instantDe(a.creeLe) ?? 0) || cmp(String(b.id ?? ''), String(a.id ?? '')));
}

/**
 * Clients qui « reviennent » : pour chaque client, la DERNIÈRE relance de paiement visible (l'employé ne voit que les
 * siennes ; l'admin, toute l'équipe) ; gardée seulement si elle est « à reprendre ». Tri : retour le plus ancien d'abord,
 * puis dette la plus lourde, puis id. → [{relance, client, etat, retourLe, jours, soldeDzd}]
 */
export function retoursDuJour({ relances, clients, now, uid = null, estAdmin = false } = {}) {
  if (!Number.isFinite(now)) return [];
  const parClient = new Map();
  for (const c of liste(clients)) if (c && typeof c.id === 'string' && !c.archive) parClient.set(c.id, c);
  const dernieres = new Map();
  for (const r of trierRelances(relances)) {
    if (r.type !== 'paiement' || typeof r.clientId !== 'string') continue;
    if (!estAdmin && (!uid || r.uid !== uid)) continue;
    if (!dernieres.has(r.clientId)) dernieres.set(r.clientId, r); // tri : la première rencontrée est la plus récente
  }
  const sortie = [];
  for (const [clientId, relance] of dernieres) {
    const client = parClient.get(clientId);
    const e = etatRelance(relance, client, now);
    if (e.etat !== 'a_reprendre') continue;
    sortie.push({ relance, client, etat: e.etat, retourLe: e.retourLe, jours: e.joursDepuis, soldeDzd: entier(client.soldeDzd) });
  }
  sortie.sort((a, b) => a.retourLe - b.retourLe || b.soldeDzd - a.soldeDzd || cmp(String(a.relance.id), String(b.relance.id)));
  return sortie;
}

/** Clé de texte du badge « relancé il y a N jours, … » + variables (la date est celle de la promesse, JJ/MM à mettre en forme à l'écran). */
export function badgeRetour(item) {
  const r = item?.relance ?? {};
  const n = entier(item?.jours);
  if (r.issue === 'promis' && estJour(r.promesse)) return { cle: 'promis', vars: { n, date: r.promesse } };
  if (r.issue === 'repondu') return { cle: 'repondu', vars: { n } };
  return { cle: 'sans_reponse', vars: { n } };
}

/** Jours à lire (aujourd'hui et les 21 jours d'avant) : 22 valeurs, sous la limite de 30 de `in`. */
export function joursFenetre(today) {
  if (!estJour(today)) return [];
  return Array.from({ length: FENETRE_JOURS + 1 }, (_, i) => ajouterJours(today, -i));
}

/** L'auteur ou l'admin, une seule fois (issue encore vide). */
export function peutMarquerIssue(relance, { uid = null, estAdmin = false } = {}) {
  if (!relance || typeof relance !== 'object' || relance.issue !== '') return false;
  return estAdmin === true || (typeof uid === 'string' && uid !== '' && relance.uid === uid);
}

/** Données d'affichage d'une ligne de la fiche client. `jour` = jour d'Alger de l'horodatage serveur (repli : champ `jour`). */
export function descriptionRelance(relance, client, now) {
  const cree = instantDe(relance?.creeLe);
  const e = etatRelance(relance, client, now);
  return {
    id: relance?.id ?? null, type: relance?.type ?? null, auteur: relance?.nom ?? '', montantDzd: entier(relance?.montantDzd),
    jour: cree !== null ? jourDe(cree) : (estJour(relance?.jour) ? relance.jour : null),
    issue: ISSUES.includes(relance?.issue) ? relance.issue : '', promesse: estJour(relance?.promesse) ? relance.promesse : '',
    note: texteNet(relance?.note).slice(0, NOTE_MAX), etat: e.etat, retourLe: e.retourLe,
  };
}
