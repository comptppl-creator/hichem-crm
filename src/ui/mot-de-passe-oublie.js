// =============================================================================
// src/ui/mot-de-passe-oublie.js — Aides d'interface du « mot de passe oublié » (lot 11bis, D37).
//   cleMessage(etat)                       → clé i18n du message (neutre) pour un état de data/mot-de-passe.demander
//   bloquer(btn, libelle, restantMs, t)    → désactive le bouton pendant `restantMs` (compte à rebours en secondes)
// Tout est écrit avec textContent ; aucun HTML construit.
// =============================================================================
const CLES = {
  envoye: 'connexion.oubli_neutre',
  invalide: 'connexion.oubli_invalide',
  trop_de_demandes: 'connexion.oubli_trop',
  reseau: 'connexion.oubli_reseau',
  patience: 'connexion.oubli_patience',
  echec: 'connexion.oubli_echec',
};
export const cleMessage = (etat) => CLES[etat] ?? CLES.echec;

/** Désactive `btn` pendant `restantMs` ; le libellé affiche les secondes restantes puis redevient `libelle`. */
export function bloquer(btn, libelle, restantMs, t) {
  const fin = Date.now() + Math.max(0, restantMs);
  const span = btn.querySelector('.btn-libelle');
  const maj = () => {
    const reste = Math.ceil((fin - Date.now()) / 1000);
    if (!btn.isConnected || reste <= 0) {
      clearInterval(timer);
      if (btn.isConnected) { btn.disabled = false; btn.removeAttribute('aria-disabled'); delete btn.dataset.attente; if (span) span.textContent = libelle; }
      return;
    }
    if (span) span.textContent = t('connexion.oubli_attente', { s: reste });
  };
  btn.disabled = true; btn.setAttribute('aria-disabled', 'true'); btn.dataset.attente = '1';
  const timer = setInterval(maj, 1000);
  maj();
}
