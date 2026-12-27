// =============================================================================
// src/data/tracking.js — Portail « Tracking client » (lot 19) côté CRM : liens et publication de la projection.
//
// trackingLiens/{clientId} {code, actif, creeLe, majLe, majPar} : correspondance client → code (équipe/admin seulement).
// trackingPublic/{code}   : projection publique (core/tracking.projeterPourClient, SEULE source), lue par tracking.html.
// Chaque écriture se fait en UN lot (projection + lien) : les règles vérifient que le lien et la projection concordent.
//
// lireLien(clientId)                    → lien | null       (`get` seulement : `list` de trackingLiens réservé à l'admin)
// lireProjection(code)                  → projection | null (aperçu « ce que voit le client », un seul `get`)
// creerLien(clientId, base?)            → {code, majLe, projection}  (équipe/admin ; refusé si un lien existe déjà)
// publier(clientId, lien, base?)        → {majLe, projection}        (« Mettre à jour maintenant », lien actif)
// republierSiAncien(clientId, base?)    → {lien, projection?}        (ouverture de la fiche : si la publication a > 15 min)
// revoquer(clientId, lien)              → void              (admin : projection vidée, lien désactivé)
// renouveler(clientId, lien, base?)     → {code, majLe, projection}  (admin : nouveau code, ancienne projection révoquée)
// Aucune suppression : la projection révoquée reste comme pierre tombale (règles : delete interdit).
// base = {client, sponsorsOuverts, lignesSo} déjà lus par la fiche (évite de les relire).
// Pas de serveur ni de tâche planifiée dans ce lot : la projection n'est rafraîchie que par ces appels.
// =============================================================================
import * as S from './sdk.js';
import { db, auth } from './firebase.js';
import { versDoc } from './outils.js';
import {
  projeterPourClient, sponsorsSuivis, projectionRevoquee, documentLien, genererCode, validerProjection, DELAI_REPUBLICATION_MS,
} from '../core/tracking.js';
import { jourDe } from '../core/dates.js';
import { trierObservations } from '../core/observations-pub.js';

export const COL_PUBLIC = 'trackingPublic';
export const COL_LIENS = 'trackingLiens';
const STATUTS_ACTIFS = ['en_attente', 'lance', 'verifie'];

const uid = () => {
  const u = auth.currentUser?.uid;
  if (!u) throw new Error('non connecté');
  return u;
};
const lister = async (q) => (await S.getDocs(q)).docs.map(versDoc);

export async function lireLien(clientId) {
  const s = await S.getDoc(S.doc(db, COL_LIENS, clientId));
  return s.exists() ? versDoc(s) : null;
}

export async function lireProjection(code) {
  const s = await S.getDoc(S.doc(db, COL_PUBLIC, code));
  return s.exists() ? s.data() : null;
}

/** 3 dernières observations d'un sponsor (index sponsorId ↑, collecteLe ↓ ; repli sans index ; refus → aucune). */
async function observationsDe(sponsorId) {
  const col = S.collection(db, 'observationsPub');
  try {
    return await lister(S.query(col, S.where('sponsorId', '==', sponsorId), S.orderBy('collecteLe', 'desc'), S.limit(3)));
  } catch {
    try {
      return trierObservations(await lister(S.query(col, S.where('sponsorId', '==', sponsorId), S.limit(100)))).slice(0, 3);
    } catch {
      return [];
    }
  }
}

async function sources(clientId, base = {}) {
  const [client, sponsorsOuverts, lignes, operations] = await Promise.all([
    base.client ?? S.getDoc(S.doc(db, 'clients', clientId)).then((s) => (s.exists() ? versDoc(s) : null)),
    base.sponsorsOuverts ?? lister(S.query(S.collection(db, 'sponsorsOuverts'), S.where('clientId', '==', clientId))),
    base.lignesSo ?? lister(S.query(S.collection(db, 'lignesSponsorOuvert'), S.where('clientId', '==', clientId))),
    lister(S.query(S.collection(db, 'operations'), S.where('clientId', '==', clientId), S.where('statut', 'in', STATUTS_ACTIFS), S.limit(100))),
  ]);
  if (!client) throw new Error('client introuvable');
  const now = Date.now();
  const { suivis } = sponsorsSuivis({ operations, sponsorsOuverts, today: jourDe(now) });
  const observations = (await Promise.all(suivis.map((x) => observationsDe(x.doc.id)))).flat();
  return { client, operations, sponsorsOuverts, lignes, observations, now };
}

function projection(src) {
  const p = projeterPourClient(src);
  const v = validerProjection(p, { now: src.now });
  if (!v.ok) throw new Error(`projection invalide : ${v.erreurs.map((e) => e.champ).join(', ')}`);
  return p;
}

export async function creerLien(clientId, base) {
  const src = await sources(clientId, base);
  const code = genererCode();
  const b = S.writeBatch(db);
  const p = projection(src);
  b.set(S.doc(db, COL_PUBLIC, code), p);
  b.set(S.doc(db, COL_LIENS, clientId), documentLien(code, { uid: uid(), now: src.now }));
  await b.commit();
  return { code, majLe: src.now, projection: p };
}

export async function publier(clientId, lien, base) {
  if (!lien?.actif) throw new Error('lien inactif');
  const src = await sources(clientId, base);
  const b = S.writeBatch(db);
  const p = projection(src);
  b.set(S.doc(db, COL_PUBLIC, lien.code), p);
  b.update(S.doc(db, COL_LIENS, clientId), { majLe: src.now, majPar: uid() });
  await b.commit();
  return { majLe: src.now, projection: p };
}

export async function republierSiAncien(clientId, base) {
  const lien = await lireLien(clientId);
  if (!lien?.actif || (Number.isFinite(lien.majLe) && Date.now() - lien.majLe < DELAI_REPUBLICATION_MS)) return { lien, projection: null };
  const { majLe, projection: p } = await publier(clientId, lien, base);
  return { lien: { ...lien, majLe }, projection: p };
}

export async function revoquer(clientId, lien) {
  const now = Date.now();
  // Juste après création ou renouvellement, l'écran n'a pas encore `creeLe` : on le relit.
  const creeLe = lien.creeLe ?? (await lireLien(clientId))?.creeLe ?? now;
  const b = S.writeBatch(db);
  b.set(S.doc(db, COL_PUBLIC, lien.code), projectionRevoquee(now));
  b.set(S.doc(db, COL_LIENS, clientId), { code: lien.code, actif: false, creeLe, majLe: now, majPar: uid() });
  await b.commit();
}

export async function renouveler(clientId, lien, base) {
  const src = await sources(clientId, base);
  const code = genererCode();
  const b = S.writeBatch(db);
  if (lien?.actif) b.set(S.doc(db, COL_PUBLIC, lien.code), projectionRevoquee(src.now));
  const p = projection(src);
  b.set(S.doc(db, COL_PUBLIC, code), p);
  b.set(S.doc(db, COL_LIENS, clientId), documentLien(code, { uid: uid(), now: src.now }));
  await b.commit();
  return { code, majLe: src.now, projection: p };
}
