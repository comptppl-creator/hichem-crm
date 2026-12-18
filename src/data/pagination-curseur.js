// =============================================================================
// src/data/pagination-curseur.js — Lectures Firestore page par page (curseur) et totaux agrégés.
//
// lecteurFirestore(collection, {where, orderBy, repli}) → lirePage(n) pour core/pagination-curseur.creerFlux :
//   requête where… + orderBy… + startAfter(dernier document lu) + limit(n). Rien n'est lu avant l'appel.
//   repli = {where, trier} : si l'index composé n'est pas publié (failed-precondition), lecture simple
//   (where seul, index automatique) une seule fois, triée ici, puis pages servies depuis la mémoire.
// totaux(collection, where, {sommes}) → {n, [champ]: somme} via count()/sum() côté serveur (aucun document lu).
// fluxFirestore(...) = creerFlux(lecteurFirestore(...)).
// statsLectures : compteur de documents lus (diagnostic et tests e2e ; aussi exposé sur globalThis.__hichemLectures).
// =============================================================================
import * as S from './sdk.js';
import { db } from './firebase.js';
import { traduireErreur, versDoc, estIndexManquant } from './outils.js';
import { creerFlux, lecteurAvecRepli } from '../core/pagination-curseur.js';

export const statsLectures = { docs: 0, requetes: 0, agregats: 0, parCollection: {} };
globalThis.__hichemLectures = statsLectures;

function compter(nom, n) {
  statsLectures.docs += n;
  statsLectures.requetes += 1;
  statsLectures.parCollection[nom] = (statsLectures.parCollection[nom] ?? 0) + n;
}

const filtres = (where) => (where ?? []).map(([champ, op, val]) => S.where(champ === '__id__' ? S.documentId() : champ, op, val));

/** lirePage(n) sur une requête triée, avec curseur et repli. */
export function lecteurFirestore(nom, { where = [], orderBy = [], repli = null } = {}) {
  let dernier = null;
  const serveur = async (n) => {
    const c = [...filtres(where), ...orderBy.map(([champ, sens]) => S.orderBy(champ, sens ?? 'asc'))];
    if (dernier) c.push(S.startAfter(dernier));
    c.push(S.limit(n));
    const snap = await S.getDocs(S.query(S.collection(db, nom), ...c));
    compter(nom, snap.docs.length);
    if (snap.docs.length) dernier = snap.docs[snap.docs.length - 1];
    return { docs: snap.docs.map(versDoc), fin: snap.docs.length < n };
  };
  const toutLire = repli ? async () => {
    const snap = await S.getDocs(S.query(S.collection(db, nom), ...filtres(repli.where ?? where)));
    compter(nom, snap.docs.length);
    return snap.docs.map(versDoc);
  } : null;
  const lire = lecteurAvecRepli(serveur, toutLire, { trier: repli?.trier ?? ((l) => l), estIndexManquant });
  const avecErreurs = async (n) => {
    try { return await lire(n); } catch (e) { throw traduireErreur(e); }
  };
  Object.defineProperty(avecErreurs, 'repli', { get: () => lire.repli });
  return avecErreurs;
}

/** Flux paresseux sur une collection (voir core/pagination-curseur.creerFlux). */
export function fluxFirestore(nom, requete = {}, options = {}) {
  return creerFlux(lecteurFirestore(nom, requete), options);
}

/**
 * Totaux côté serveur : {n, ...sommes} (count() et sum(champ)). Aucun document n'est téléchargé.
 * Lève ErreurMetier ; `estIndexManquant(e)` permet à l'appelant de se replier sur un calcul borné.
 */
export async function totaux(nom, where = [], { sommes = [] } = {}) {
  const spec = { n: S.count() };
  for (const champ of sommes) spec[`s_${champ}`] = S.sum(champ);
  try {
    const snap = await S.getAggregateFromServer(S.query(S.collection(db, nom), ...filtres(where)), spec);
    statsLectures.agregats += 1;
    const d = snap.data();
    const r = { n: Number(d.n) || 0 };
    for (const champ of sommes) r[champ] = Math.round(Number(d[`s_${champ}`]) || 0);
    return r;
  } catch (e) { throw traduireErreur(e); }
}
