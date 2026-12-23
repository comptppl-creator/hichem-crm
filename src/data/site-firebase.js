// =============================================================================
// src/data/site-firebase.js — Connexion en LECTURE au projet Firebase du site de réservation du studio (ARCHITECTURE §39).
//
// 2e application Firebase NOMMÉE « site », initialisée à la demande avec la configuration saisie par l'admin (Réglages › Studio ›
// Site de réservation) — jamais codée en dur. Connexion Google de l'équipe (popup), écoute en direct de `orders` (300 plus récentes).
// AUCUNE écriture vers le site : seuls `onSnapshot` / lecture. Le SDK passe par `sdk.js` (point d'injection unique).
//
// Interface d'un « fournisseur » (aussi celle du faux site des tests, `globalThis.__HICHEM_SITE__.creer(config)`) :
//   ecouter(cb)   cb({etat, email, erreur, commandes}) à chaque changement, tout de suite une 1re fois ; renvoie « arrêter ».
//                 etat : 'non_relie' | 'chargement' | 'actif' | 'refuse' | 'erreur' ; commandes : [{id, donnees}] | null.
//   connecter()   ouvre la connexion Google ; résout {ok:true} ou {ok:false, code} (code : 'domaine' | 'popup' | 'annule' | 'autre').
//   deconnecter() ferme la session du site (le CRM reste connecté).
//   arreter()     coupe écoute et session locale de l'application « site ».
// =============================================================================
import * as S from './sdk.js';

const NOM_APP = 'site';
export const LIMITE_COMMANDES = 300;

/** Code d'erreur Firebase Auth → code court affiché à l'utilisateur. */
export function codeConnexion(e) {
  const c = String(e?.code ?? '');
  if (c === 'auth/unauthorized-domain') return 'domaine';
  if (c === 'auth/popup-blocked') return 'popup';
  if (c === 'auth/popup-closed-by-user' || c === 'auth/cancelled-popup-request') return 'annule';
  return 'autre';
}

export function creerFournisseurFirebase(config) {
  let app = null; let auth = null; let dbSite = null;
  let arretAuth = null; let arretOrders = null;
  const abonnes = new Set();
  let etat = { etat: 'chargement', email: '', erreur: '', commandes: null };

  const emettre = (patch) => {
    etat = { ...etat, ...patch };
    for (const cb of [...abonnes]) { try { cb(etat); } catch { /* abonné fautif ignoré */ } }
  };
  const couperOrders = () => { if (arretOrders) { try { arretOrders(); } catch { /* déjà coupé */ } arretOrders = null; } };

  function initialiser() {
    if (app) return;
    try { app = S.getApp(NOM_APP); } catch { app = null; }
    if (!app) app = S.initializeApp({ ...config }, NOM_APP);
    auth = S.getAuth(app);
    dbSite = S.initializeFirestore(app, {});
    arretAuth = S.onAuthStateChanged(auth, (u) => {
      couperOrders();
      if (!u) { emettre({ etat: 'non_relie', email: '', commandes: null }); return; }
      emettre({ etat: 'chargement', email: u.email ?? '', erreur: '', commandes: null });
      const q = S.query(S.collection(dbSite, 'orders'), S.orderBy('createdAt', 'desc'), S.limit(LIMITE_COMMANDES));
      arretOrders = S.onSnapshot(q,
        (snap) => emettre({ etat: 'actif', erreur: '', commandes: snap.docs.map((d) => ({ id: d.id, donnees: d.data() })) }),
        (e) => emettre({ etat: String(e?.code ?? '').endsWith('permission-denied') ? 'refuse' : 'erreur', erreur: String(e?.code ?? e?.message ?? ''), commandes: null }));
    }, (e) => emettre({ etat: 'erreur', erreur: String(e?.code ?? e?.message ?? '') }));
  }

  return {
    ecouter(cb) {
      abonnes.add(cb);
      try { initialiser(); } catch (e) { emettre({ etat: 'erreur', erreur: String(e?.code ?? e?.message ?? 'init') }); }
      try { cb(etat); } catch { /* ignoré */ }
      return () => abonnes.delete(cb);
    },
    async connecter() {
      try {
        initialiser();
        const p = new S.GoogleAuthProvider();
        p.setCustomParameters({ prompt: 'select_account' });
        await S.signInWithPopup(auth, p);
        return { ok: true };
      } catch (e) { return { ok: false, code: codeConnexion(e) }; }
    },
    async deconnecter() { if (auth) await S.signOut(auth); },
    async arreter() {
      couperOrders();
      if (arretAuth) { try { arretAuth(); } catch { /* déjà coupé */ } arretAuth = null; }
      abonnes.clear();
      if (app) { try { await S.deleteApp(app); } catch { /* déjà supprimée */ } app = null; auth = null; dbSite = null; }
    },
  };
}
