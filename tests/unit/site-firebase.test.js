// Fournisseur Firebase du site (§39) avec un FAUX SDK injecté : lecture seule, aucune écriture, erreurs → codes courts.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const journal = [];
let rappelOrders = null;
let rappelAuth = null;
const faux = {
  app: { getApp: () => { throw new Error('absent'); }, initializeApp: (c, n) => { journal.push(['initializeApp', n, c.projectId]); return { n }; }, deleteApp: async () => { journal.push(['deleteApp']); }, getApps: () => [] },
  auth: {
    getAuth: () => ({}), onAuthStateChanged: (a, cb) => { rappelAuth = cb; return () => journal.push(['offAuth']); },
    GoogleAuthProvider: class { setCustomParameters(p) { journal.push(['params', p.prompt]); } },
    signInWithPopup: async () => { if (globalThis.__echec) { const e = new Error('x'); e.code = globalThis.__echec; throw e; } return {}; },
    signOut: async () => journal.push(['signOut']), connectAuthEmulator() {},
  },
  firestore: {
    initializeFirestore: () => ({}), collection: (d, n) => ({ n }), orderBy: (...a) => ['orderBy', ...a], limit: (n) => ['limit', n],
    query: (...a) => a, onSnapshot: (q, ok, ko) => { rappelOrders = { ok, ko, q }; return () => journal.push(['offOrders']); },
    getFirestore: () => ({}), connectFirestoreEmulator() {}, doc() {}, getDoc() {}, getDocs() {}, setDoc() {}, addDoc() {}, updateDoc() {}, deleteDoc() {},
    where() {}, runTransaction() {}, writeBatch() {}, serverTimestamp() {}, onSnapshotsInSync() {}, startAfter() {}, getCountFromServer() {}, getAggregateFromServer() {}, documentId() {},
  },
};
globalThis.__HICHEM_SDK__ = faux;
const { creerFournisseurFirebase, codeConnexion, LIMITE_COMMANDES } = await import('../../src/data/site-firebase.js');

test('codeConnexion : codes courts', () => {
  assert.equal(codeConnexion({ code: 'auth/unauthorized-domain' }), 'domaine');
  assert.equal(codeConnexion({ code: 'auth/popup-blocked' }), 'popup');
  assert.equal(codeConnexion({ code: 'auth/popup-closed-by-user' }), 'annule');
  assert.equal(codeConnexion({ code: 'autre' }), 'autre');
  assert.equal(codeConnexion(null), 'autre');
});

test('lecture seule : app nommée « site », 300 plus récentes, jamais d\'écriture', async () => {
  const f = creerFournisseurFirebase({ apiKey: 'cle-factice-00', projectId: 'projet-factice' });
  const vus = [];
  const arret = f.ecouter((s) => vus.push(s));
  assert.deepEqual(journal[0], ['initializeApp', 'site', 'projet-factice']);
  assert.equal(vus.at(-1).etat, 'chargement');
  rappelAuth(null);
  assert.equal(vus.at(-1).etat, 'non_relie');
  rappelAuth({ email: 'equipe@exemple.test' });
  assert.equal(vus.at(-1).email, 'equipe@exemple.test');
  assert.ok(rappelOrders.q.some((x) => Array.isArray(x) && x[0] === 'limit' && x[1] === LIMITE_COMMANDES));
  rappelOrders.ok({ docs: [{ id: 'a1', data: () => ({ status: 'pending' }) }] });
  assert.deepEqual(vus.at(-1).commandes, [{ id: 'a1', donnees: { status: 'pending' } }]);
  rappelOrders.ko({ code: 'permission-denied' });
  assert.equal(vus.at(-1).etat, 'refuse');
  rappelOrders.ko({ code: 'unavailable' });
  assert.equal(vus.at(-1).etat, 'erreur');
  assert.deepEqual(await f.connecter(), { ok: true });
  assert.ok(journal.some((j) => j[0] === 'params' && j[1] === 'select_account'));
  globalThis.__echec = 'auth/unauthorized-domain';
  assert.deepEqual(await f.connecter(), { ok: false, code: 'domaine' });
  globalThis.__echec = null;
  arret();
  await f.arreter();
  assert.ok(journal.some((j) => j[0] === 'deleteApp'));
});
