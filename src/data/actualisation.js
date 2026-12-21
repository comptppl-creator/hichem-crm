// =============================================================================
// src/data/actualisation.js — Demande d'actualisation client (lot 20) côté CRM.
//
// demandesActualisation/{clientId}_{AAAA-MM-JJ} (jour d'Alger) : création SEULE (règles) ; l'état est ensuite changé par
// l'assistant externe, jamais par ce module. Aucune requête externe (ni Meta ni TikTok) : une demande = un document.
//
// lireDemandeDuJour(clientId, now?) → demande | null   (un seul `get`, id déterministe)
// demander(client, now?)            → demande créée    (équipe/admin ; refus clair si déjà demandée aujourd'hui)
// =============================================================================
import * as S from './sdk.js';
import { db, auth } from './firebase.js';
import { versDoc } from './outils.js';
import { ErreurMetier } from '../core/erreurs.js';
import { creerDemande, validerDemande, idDemande } from '../core/actualisation.js';
import { jourDe } from '../core/dates.js';

export const COL_DEMANDES = 'demandesActualisation';

export async function lireDemandeDuJour(clientId, now = Date.now()) {
  const s = await S.getDoc(S.doc(db, COL_DEMANDES, idDemande(clientId, jourDe(now))));
  return s.exists() ? versDoc(s) : null;
}

export async function demander(client, now = Date.now()) {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('non connecté');
  const { id, doc } = creerDemande({ clientId: client.id, clientNom: client.nom, uid, now });
  const v = validerDemande(doc, id, { now });
  if (!v.ok) throw new Error(`demande invalide : ${v.erreurs.map((e) => e.champ).join(', ')}`);
  if (await lireDemandeDuJour(client.id, now)) throw new ErreurMetier('doublon', { clientId: client.id });
  try {
    await S.setDoc(S.doc(db, COL_DEMANDES, id), doc);
  } catch (e) {
    // Deux personnes en même temps : la 2e écriture serait une modification, refusée par les règles (création seule).
    if (e?.code === 'permission-denied' && (await lireDemandeDuJour(client.id, now).catch(() => null))) {
      throw new ErreurMetier('doublon', { clientId: client.id });
    }
    throw e;
  }
  return { id, ...doc };
}
