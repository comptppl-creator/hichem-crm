// Connexion, profil, rôle (§8.3).
import { auth, db } from './firebase.js';
import * as S from './sdk.js';
import { ErreurMetier } from '../core/erreurs.js';
import { traduireErreur, depuisFirestore } from './outils.js';

let courante = null;

function construire(uid, emailAuth, p) {
  return {
    uid,
    email: p.email ?? emailAuth ?? '',
    nom: p.nom ?? '',
    role: p.role,
    membre: p.membre ?? null,
    langue: p.langue ?? 'fr',
    estAdmin: p.role === 'admin',
  };
}

async function chargerSession(user) {
  let snap;
  try {
    snap = await S.getDoc(S.doc(db, 'users', user.uid));
  } catch (e) {
    throw traduireErreur(e);
  }
  if (!snap.exists()) throw new ErreurMetier('profil_absent');
  const p = depuisFirestore(snap.data());
  if (p.actif !== true) throw new ErreurMetier('compte_inactif');
  return construire(user.uid, user.email, p);
}

function erreurAuth(e) {
  const c = String(e?.code ?? '');
  if (/^auth\/(invalid-credential|wrong-password|user-not-found|invalid-email|user-disabled|too-many-requests|missing-password|invalid-login-credentials)$/.test(c)) {
    return new ErreurMetier('connexion_refusee', { cause: c });
  }
  return traduireErreur(e);
}

export async function connexion(email, motDePasse) {
  let cred;
  try {
    cred = await S.signInWithEmailAndPassword(auth, email, motDePasse);
  } catch (e) {
    throw erreurAuth(e);
  }
  try {
    courante = await chargerSession(cred.user);
    return courante;
  } catch (e) {
    courante = null;
    try { await S.signOut(auth); } catch { /* ignoré */ }
    throw e;
  }
}

export async function deconnexion() {
  courante = null;
  await S.signOut(auth);
}

/** Écoute l'état de connexion ET le profil : un profil désactivé/supprimé déconnecte. */
export function surSession(cb) {
  let unsubProfil = null;
  let generation = 0;
  const arretProfil = () => { if (unsubProfil) { unsubProfil(); unsubProfil = null; } };

  const unsubAuth = S.onAuthStateChanged(auth, async (user) => {
    const ma = ++generation;
    arretProfil();
    if (!user) { courante = null; cb(null); return; }
    try {
      const s = await chargerSession(user);
      if (ma !== generation) return;
      courante = s;
      cb(s);
      let derniere = JSON.stringify(s);
      unsubProfil = S.onSnapshot(S.doc(db, 'users', user.uid), (snap) => {
        const p = snap.exists() ? depuisFirestore(snap.data()) : null;
        if (!p || p.actif !== true) {
          courante = null;
          S.signOut(auth).catch(() => {});
          return;
        }
        const n = construire(user.uid, user.email, p);
        const cle = JSON.stringify(n);
        if (cle !== derniere) { derniere = cle; courante = n; cb(n); }
      }, () => {});
    } catch {
      if (ma !== generation) return;
      courante = null;
      try { await S.signOut(auth); } catch { /* ignoré */ }
      cb(null);
    }
  });
  return () => { generation++; arretProfil(); unsubAuth(); };
}

export async function changerLangue(langue) {
  const s = courante;
  if (!s) throw new ErreurMetier('refuse');
  if (!['fr', 'ar'].includes(langue)) throw new ErreurMetier('valeur_inconnue', { champ: 'langue' });
  try {
    await S.updateDoc(S.doc(db, 'users', s.uid), { langue, updatedAt: Date.now(), updatedBy: s.uid });
  } catch (e) {
    throw traduireErreur(e);
  }
  courante = { ...s, langue };
}

export function sessionCourante() {
  return courante;
}

/** Session obligatoire pour une écriture (lève `refuse` sinon). */
export function sessionRequise() {
  if (!courante) throw new ErreurMetier('refuse', { raison: 'non_connecte' });
  return courante;
}
