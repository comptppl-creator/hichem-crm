// =============================================================================
// src/data/relances.js — « Relances tracées » (ARCHITECTURE §36, D43) côté CRM.
//
// relances/{id} (id automatique) : l'équipe et l'admin créent LEURS traces ; l'auteur ou l'admin marque l'issue UNE fois ;
// jamais de suppression (règles). Lectures sans index composé (égalités / `in` seulement, tri et filtre en mémoire).
//
// tracerRelance({type, client, today})        → {id}   ; peut lever : l'appelant l'attrape (écriture best-effort)
// chargerRelancesClient(clientId)             → relances du client, la plus récente d'abord (≤ 100)
// chargerRelancesRecentes({uid, estAdmin, today}) → relances des 22 derniers jours (employé : les siennes ; admin : toutes, ≤ 300)
// marquerIssue(id, {issue, promesse, note}, today) → valeurs écrites
// =============================================================================
import * as S from './sdk.js';
import { db } from './firebase.js';
import { sessionRequise } from './session.js';
import { traduireErreur } from './outils.js';
import { ErreurMetier } from '../core/erreurs.js';
import { construireRelance, validerIssue, trierRelances, joursFenetre } from '../core/relances.js';

export const COL_RELANCES = 'relances';
export const MAX_RELANCES_CLIENT = 100;
export const MAX_RELANCES_RECENTES = 300;

export async function tracerRelance({ type, client, today }) {
  const s = sessionRequise();
  const d = construireRelance({ type, client, uid: s.uid, nom: s.nom, today });
  const ref = S.doc(S.collection(db, COL_RELANCES));
  try {
    await S.setDoc(ref, { ...d, creeLe: S.serverTimestamp() });
  } catch (e) { throw traduireErreur(e); }
  return { id: ref.id };
}

/** Relances d'un client ET (D59) de ses clients fusionnés (`sourcesIds`) : une lecture bornée par client, jamais réécrites. */
export async function chargerRelancesClient(clientId, sourcesIds = []) {
  try {
    const lots = await Promise.all([clientId, ...sourcesIds].map((id) => S.getDocs(S.query(S.collection(db, COL_RELANCES), S.where('clientId', '==', id), S.limit(MAX_RELANCES_CLIENT)))));
    return trierRelances(lots.flatMap((snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() }))).slice(0, MAX_RELANCES_CLIENT * (1 + sourcesIds.length)));
  } catch (e) { throw traduireErreur(e); }
}

export async function chargerRelancesRecentes({ uid, estAdmin, today }) {
  const jours = joursFenetre(today);
  if (jours.length === 0 || (!estAdmin && !uid)) return [];
  const filtres = [S.where('jour', 'in', jours), ...(estAdmin ? [] : [S.where('uid', '==', uid)])];
  try {
    const snap = await S.getDocs(S.query(S.collection(db, COL_RELANCES), ...filtres, S.limit(MAX_RELANCES_RECENTES)));
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (e) { throw traduireErreur(e); }
}

export async function marquerIssue(id, valeurs, today) {
  sessionRequise();
  const v = validerIssue(valeurs, today);
  if (!v.ok) throw new ErreurMetier('valeur_inconnue', { erreurs: v.erreurs });
  try {
    await S.updateDoc(S.doc(db, COL_RELANCES, id), { ...v.valeurs, issueLe: S.serverTimestamp() });
  } catch (e) { throw traduireErreur(e); }
  return v.valeurs;
}
