// Initialisation Firebase (§8.2). Exporte app, auth, db.
//
// Émulateurs actifs si :
//  - navigateur : hostname localhost/127.0.0.1 ET l'URL contient `?emu` ;
//  - Node       : variable d'environnement FIRESTORE_EMULATOR_HOST (posée par
//                 `firebase emulators:exec`), ou globalThis.__HICHEM_EMU__ = true ;
//  - globalThis.__HICHEM_EMU__ = true/false force le choix dans tous les cas.
// En Node sous émulateur, le projectId est celui de GCLOUD_PROJECT (ex. demo-crm)
// afin que les règles chargées par l'émulateur s'appliquent.
// globalThis.__HICHEM_CONFIG__ remplace la config web si besoin.
import * as S from './sdk.js';
import { firebaseConfig } from '../../config/firebase-config.js';

const env = (typeof process !== 'undefined' && process.env) ? process.env : {};

function emulateurDemande() {
  if (typeof globalThis.__HICHEM_EMU__ === 'boolean') return globalThis.__HICHEM_EMU__;
  if (typeof location !== 'undefined' && location?.hostname !== undefined) {
    return ['localhost', '127.0.0.1'].includes(location.hostname) && /[?&]emu(?:[=&]|$)/.test(location.search ?? '');
  }
  return !!env.FIRESTORE_EMULATOR_HOST;
}

export const emulateur = emulateurDemande();

function hotePort(valeur, defaut) {
  const [h, p] = String(valeur || defaut).split(':');
  return { hote: h || '127.0.0.1', port: Number(p) || Number(defaut.split(':')[1]) };
}
const fs = hotePort(env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8080');
const au = hotePort(env.FIREBASE_AUTH_EMULATOR_HOST, '127.0.0.1:9099');

/** Config effective (aussi utilisée par utilisateurs.js pour l'application secondaire). */
export const configEffective = globalThis.__HICHEM_CONFIG__
  ?? { ...firebaseConfig, ...(emulateur && env.GCLOUD_PROJECT ? { projectId: env.GCLOUD_PROJECT } : {}) };

export const app = S.initializeApp(configEffective);
export const auth = S.getAuth(app);

const navigateur = typeof window !== 'undefined' && typeof indexedDB !== 'undefined';
export const db = navigateur
  ? S.initializeFirestore(app, {
      localCache: S.persistentLocalCache({ tabManager: S.persistentMultipleTabManager() }),
    })
  : S.initializeFirestore(app, {});

/** Branche une instance Auth sur l'émulateur si celui-ci est actif. */
export function brancherAuthEmulateur(authInstance) {
  if (emulateur) S.connectAuthEmulator(authInstance, `http://${au.hote}:${au.port}`, { disableWarnings: true });
}

if (emulateur) {
  S.connectFirestoreEmulator(db, fs.hote, fs.port);
  brancherAuthEmulateur(auth);
}
