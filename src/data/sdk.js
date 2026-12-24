// =============================================================================
// src/data/sdk.js — SEUL fichier qui importe le SDK Firebase (ARCHITECTURE §8.1).
//
// Point de substitution unique du SDK. Trois modes, choisis automatiquement :
//
//  1. Navigateur (cas normal) : import dynamique depuis
//     https://www.gstatic.com/firebasejs/10.14.1/{firebase-app,firebase-auth,firebase-firestore}.js
//
//  2. Node (tests) : le paquet npm `firebase` (devDependency, v10) est utilisé,
//     via les spécificateurs `firebase/app`, `firebase/auth`, `firebase/firestore`.
//     Détection : ni `window` ni `document`. Aucune configuration requise ;
//     tests/e2e peuvent donc importer src/data/*.js tels quels contre les
//     émulateurs (voir firebase.js pour l'activation des émulateurs).
//
//  3. Injection explicite : avant le PREMIER import de ce fichier, poser
//       globalThis.__HICHEM_SDK__ = { app, auth, firestore }
//     où chaque clé est le module correspondant (import * as …). Ce mode a la
//     priorité sur les deux autres (utile pour un faux SDK ou une autre version).
//
// Les exports sont des liaisons ES ordinaires (top-level await) : le reste de
// src/data fait `import * as S from './sdk.js'` ou `import { doc } from …`.
// =============================================================================

const VERSION = '10.14.1';
const BASE = `https://www.gstatic.com/firebasejs/${VERSION}/`;

const injecte = globalThis.__HICHEM_SDK__;
const enNode = typeof window === 'undefined' && typeof document === 'undefined';

let A, Au, F;
if (injecte) {
  A = injecte.app; Au = injecte.auth; F = injecte.firestore;
} else if (enNode) {
  [A, Au, F] = await Promise.all([
    import('firebase/app'), import('firebase/auth'), import('firebase/firestore'),
  ]);
} else {
  [A, Au, F] = await Promise.all([
    import(BASE + 'firebase-app.js'), import(BASE + 'firebase-auth.js'), import(BASE + 'firebase-firestore.js'),
  ]);
}

// app
export const initializeApp = A.initializeApp;
export const getApp = A.getApp;
export const deleteApp = A.deleteApp;
// auth
export const getAuth = Au.getAuth;
export const signInWithEmailAndPassword = Au.signInWithEmailAndPassword;
export const signOut = Au.signOut;
export const onAuthStateChanged = Au.onAuthStateChanged;
export const createUserWithEmailAndPassword = Au.createUserWithEmailAndPassword;
export const sendPasswordResetEmail = Au.sendPasswordResetEmail;
export const connectAuthEmulator = Au.connectAuthEmulator;
// Connexion Google de l'équipe au projet du SITE de réservation (§39) : 2e application, jamais celle du CRM
export const GoogleAuthProvider = Au.GoogleAuthProvider;
export const signInWithPopup = Au.signInWithPopup;
// firestore
export const initializeFirestore = F.initializeFirestore;
export const persistentLocalCache = F.persistentLocalCache;
export const persistentMultipleTabManager = F.persistentMultipleTabManager;
export const connectFirestoreEmulator = F.connectFirestoreEmulator;
export const doc = F.doc;
export const collection = F.collection;
export const getDoc = F.getDoc;
export const getDocs = F.getDocs;
export const getDocsFromServer = F.getDocsFromServer; // lot 3 : sauvegarde
export const getDocFromServer = F.getDocFromServer; // lot 3 : sauvegarde
export const setDoc = F.setDoc;
export const updateDoc = F.updateDoc;
export const deleteDoc = F.deleteDoc;
export const query = F.query;
export const where = F.where;
export const orderBy = F.orderBy;
export const limit = F.limit;
export const startAfter = F.startAfter;
export const getAggregateFromServer = F.getAggregateFromServer;
export const count = F.count;
export const sum = F.sum;
export const documentId = F.documentId;
export const onSnapshot = F.onSnapshot;
export const runTransaction = F.runTransaction;
export const writeBatch = F.writeBatch;
// Horodatage SERVEUR (lot 24 : propositions de l'assistant, décisions et projection paie : `== request.time` dans les règles)
export const serverTimestamp = F.serverTimestamp;
