// =============================================================================
// src/data/anomalies.js — Détecteur d'anomalies : écoute les erreurs de l'application et les range dans `anomalies/{jour_empreinte}`.
//
// demarrerSurveillance({ window })  → arrêter()   écoute `error` et `unhandledrejection` (jamais bloquant, jamais d'exception)
// chargerAnomalies()                → documents récents (admin / assistante)
//
// Contraintes : plan gratuit (≤ LIMITE_SESSION écritures par session d'appareil, 1 document par erreur et par jour, création seule),
// aucune donnée personnelle (voir core/anomalies.js), aucun service extérieur. Une erreur survenue avant la connexion attend
// la session (au plus LIMITE_SESSION en attente). Rôles qui écrivent : admin et équipe (les règles refusent les autres).
// =============================================================================
import * as S from './sdk.js';
import { db } from './firebase.js';
import { sessionCourante } from './session.js';
import { traduireErreur, versDoc } from './outils.js';
import { jourDe } from '../core/dates.js';
import { construireAnomalie, appareilDe, creerFile, LIMITE_SESSION } from '../core/anomalies.js';

export const COL_ANOMALIES = 'anomalies';
export const MAX_LECTURE = 200;

/** Écrit une anomalie (création seule : si elle existe déjà ce jour-là, les règles refusent, et c'est très bien). */
async function ecrire(a, session) {
  await S.setDoc(S.doc(db, COL_ANOMALIES, a.id), {
    uid: session.uid, role: session.role, jour: a.jour, cle: a.cle, type: a.type, message: a.message, fichier: a.fichier,
    ligne: a.ligne, pile: a.pile, page: a.page, appareil: a.appareil, version: a.version, creeLe: S.serverTimestamp(),
  });
}

export function demarrerSurveillance({ window: fen = globalThis.window, now = () => Date.now(), version = '' } = {}) {
  if (!fen?.addEventListener) return () => {};
  const file = creerFile(LIMITE_SESSION);
  const attente = [];
  let envoi = Promise.resolve();

  const peutEcrire = (s) => s && (s.role === 'admin' || s.role === 'equipe');
  const vider = () => {
    const s = sessionCourante();
    if (!peutEcrire(s)) return;
    while (attente.length) {
      const a = attente.shift();
      envoi = envoi.then(() => ecrire(a, s)).catch(() => { /* déjà enregistrée ce jour-là, ou règles : on ignore, jamais bloquant */ });
    }
  };
  const noter = (brut) => {
    try {
      const a = construireAnomalie({ ...brut, hash: fen.location?.hash ?? '' },
        { jour: jourDe(now()), version, appareil: appareilDe(fen.navigator?.userAgent) });
      if (a && file.accepter(a)) { attente.push(a); vider(); }
    } catch { /* le détecteur ne doit jamais provoquer d'erreur lui-même */ }
  };

  const surErreur = (e) => {
    if (e?.target && e.target !== fen) return;              // chargement d'image ou de script raté : pas une erreur de code
    noter({ type: 'js', message: e?.error?.message ?? e?.message, source: e?.filename, ligne: e?.lineno, colonne: e?.colno, pile: e?.error?.stack });
  };
  const surRejet = (e) => {
    const r = e?.reason;
    noter({ type: 'promesse', message: r?.message ?? (typeof r === 'string' ? r : ''), pile: r?.stack, source: '', ligne: 0 });
  };
  fen.addEventListener('error', surErreur);
  fen.addEventListener('unhandledrejection', surRejet);
  const relais = setInterval(vider, 5000);                  // une erreur d'avant la connexion part dès que la session existe
  relais.unref?.();
  return () => {
    fen.removeEventListener('error', surErreur);
    fen.removeEventListener('unhandledrejection', surRejet);
    clearInterval(relais);
  };
}

/** Anomalies récentes (bornées). Admin et assistante seulement (règles). */
export async function chargerAnomalies() {
  try {
    const snap = await S.getDocs(S.query(S.collection(db, COL_ANOMALIES), S.orderBy('creeLe', 'desc'), S.limit(MAX_LECTURE)));
    return snap.docs.map(versDoc);
  } catch (e) { throw traduireErreur(e); }
}
