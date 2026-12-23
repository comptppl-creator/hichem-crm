// =============================================================================
// src/core/mot-de-passe-oublie.js — Logique PURE du « mot de passe oublié » (lot 11bis, D37).
//
//   emailValide(s)                → bool (contrôle local seulement : jamais de lecture de compte)
//   classerResultat(erreur)       → 'envoye' | 'trop_de_demandes' | 'reseau' | 'invalide' | 'echec'
//       Message TOUJOURS neutre : `auth/user-not-found` (et tout succès) donnent 'envoye', pour ne
//       jamais révéler si un compte existe.
//   creerLimiteur(delaiMs, maintenant) → { peut(cle), marquer(cle), restantMs(cle) }
//       Anti-clics répétés : une même adresse n'est redemandée qu'après `delaiMs` (30 s par défaut).
// =============================================================================

export const DELAI_ANTI_CLICS_MS = 30_000;

export function emailValide(s) {
  const v = String(s ?? '').trim();
  return v.length > 0 && v.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
}

export function classerResultat(erreur) {
  if (!erreur) return 'envoye';
  const c = String(erreur.code ?? '');
  if (c === 'auth/user-not-found') return 'envoye'; // neutre : on ne révèle jamais l'existence d'un compte
  if (c === 'auth/too-many-requests') return 'trop_de_demandes';
  if (c === 'auth/network-request-failed' || /unavailable|offline/i.test(c)) return 'reseau';
  if (c === 'auth/invalid-email' || c === 'auth/missing-email') return 'invalide';
  return 'echec';
}

export function creerLimiteur(delaiMs = DELAI_ANTI_CLICS_MS, maintenant = () => Date.now()) {
  const dernier = new Map();
  const norm = (c) => String(c ?? '').trim().toLowerCase();
  const restantMs = (cle) => {
    const t0 = dernier.get(norm(cle));
    return t0 === undefined ? 0 : Math.max(0, t0 + delaiMs - maintenant());
  };
  return {
    restantMs,
    peut: (cle) => restantMs(cle) === 0,
    marquer: (cle) => { dernier.set(norm(cle), maintenant()); },
  };
}
