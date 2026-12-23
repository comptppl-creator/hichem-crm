// Mot de passe oublié (lot 11bis, D37) : sendPasswordResetEmail (Firebase Auth, gratuit). Aucune règle Firestore.
// Interface injectable pour les tests : `definirEnvoyeur({ envoyer(email) → Promise })` (faux ou émulateur).
// `demander(email)` ne lève JAMAIS : elle renvoie un état neutre (voir core/mot-de-passe-oublie.js).
import { auth } from './firebase.js';
import * as S from './sdk.js';
import { ErreurMetier } from '../core/erreurs.js';
import { sessionRequise } from './session.js';
import { emailValide, classerResultat, creerLimiteur } from '../core/mot-de-passe-oublie.js';

const envoyeurReel = { envoyer: (email) => S.sendPasswordResetEmail(auth, email) };
let envoyeur = envoyeurReel;
let limiteur = creerLimiteur();

/** Tests : remplace l'envoi (null = envoi réel) et/ou le limiteur anti-clics. */
export function definirEnvoyeur(e, lim) {
  envoyeur = e ?? envoyeurReel;
  limiteur = lim ?? creerLimiteur();
}

export function restantAntiClicsMs(email) { return limiteur.restantMs(email); }

/** → 'envoye' | 'trop_de_demandes' | 'reseau' | 'invalide' | 'echec' | 'patience' (anti-clics, rien envoyé). */
export async function demander(email) {
  const e = String(email ?? '').trim();
  if (!emailValide(e)) return 'invalide';
  if (!limiteur.peut(e)) return 'patience';
  limiteur.marquer(e);
  try {
    await envoyeur.envoyer(e);
    return 'envoye';
  } catch (err) {
    return classerResultat(err);
  }
}

/** Admin : même fonction, un lien par compte. L'admin ne voit ni ne choisit jamais de mot de passe. */
export async function envoyerLienReinitialisation(email) {
  if (!sessionRequise().estAdmin) throw new ErreurMetier('refuse');
  return demander(email);
}
