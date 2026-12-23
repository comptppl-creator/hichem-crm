// Création de comptes et rôles (§8.6).
import { db, configEffective, brancherAuthEmulateur } from './firebase.js';
import * as S from './sdk.js';
import { repos } from './repo.js';
import { sessionRequise } from './session.js';
import { ErreurMetier } from '../core/erreurs.js';
import { validerUtilisateur } from '../core/validation.js';
import { traduireErreur, versFirestore } from './outils.js';

function exiger(res) {
  if (!res.ok) throw new ErreurMetier(res.erreurs[0].code, { champ: res.erreurs[0].champ, erreurs: res.erreurs });
}

/** Crée le compte Auth (application secondaire : la session admin reste intacte) puis users/{uid}. */
export async function creerUtilisateur({ email, motDePasse, nom, role, membre = null, langue = 'fr', rattacher = false }) {
  const s = sessionRequise();
  if (!s.estAdmin) throw new ErreurMetier('refuse');
  exiger(validerUtilisateur({ email, motDePasse, nom, role, membre, langue }, { creation: true }));
  const secondaire = S.initializeApp(configEffective, 'creation-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8));
  try {
    const authSec = S.getAuth(secondaire);
    brancherAuthEmulateur(authSec);
    let uid;
    try {
      // Rattachement : le compte Auth existe déjà (créé à la main ou création interrompue) mais n'a pas de fiche.
      const cred = rattacher
        ? await S.signInWithEmailAndPassword(authSec, email, motDePasse)
        : await S.createUserWithEmailAndPassword(authSec, email, motDePasse);
      uid = cred.user.uid;
    } catch (e) {
      if (e?.code === 'auth/email-already-in-use') throw new ErreurMetier('doublon', { champ: 'email' });
      if (rattacher && /auth\/(invalid-credential|wrong-password|user-not-found|invalid-login-credentials)/.test(String(e?.code))) {
        throw new ErreurMetier('connexion_refusee', { champ: 'motDePasse' });
      }
      throw traduireErreur(e);
    }
    if (rattacher && await S.getDoc(S.doc(db, 'users', uid)).then((x) => x.exists()).catch(() => false)) {
      throw new ErreurMetier('doublon', { champ: 'email' });
    }
    const now = Date.now();
    try {
      await S.setDoc(S.doc(db, 'users', uid), versFirestore({
        nom, email, role, membre: membre ?? null, actif: true, langue,
        createdAt: now, createdBy: s.uid, updatedAt: now, updatedBy: s.uid,
      }));
    } catch (e) {
      // Le compte Auth existe : l'admin doit pouvoir réessayer en « rattachant » (pas de compte orphelin sans issue).
      const m = traduireErreur(e);
      throw new ErreurMetier('profil_non_cree', { cause: m.code, uid, email });
    }
    try { await S.signOut(authSec); } catch { /* ignoré */ }
    return uid;
  } finally {
    try { await S.deleteApp(secondaire); } catch { /* ignoré */ }
  }
}

const CHAMPS_MODIFIABLES = ['nom', 'role', 'membre', 'actif', 'langue'];

export async function modifierUtilisateur(uid, patch) {
  const propre = {};
  for (const k of CHAMPS_MODIFIABLES) if (k in (patch ?? {})) propre[k] = patch[k];
  const courant = await repos.users.get(uid);
  if (!courant) throw new ErreurMetier('inconnue', { col: 'users', id: uid });
  const fusion = { ...courant, ...propre };
  exiger(validerUtilisateur({ ...fusion }, { creation: false }));
  await repos.users.update(uid, propre);
}

export async function listerUtilisateurs() {
  return repos.users.list();
}
