// =============================================================================
// src/ui/argent.js — EN ATTENTE (squelette posé par UI-A pour que le routeur fonctionne).
// Écran 3 « Argent » : onglets Reçus | Dépenses | Dollars | Caisses (sous-route ctx.route.sous).
//
// Contrat (voir src/ui/app.js) :
//   export async function afficher(conteneur: HTMLElement, ctx: Ctx) → (() => void) | void
//   (`rendre` est un alias accepté par le routeur.)
// Briques : src/ui/composants.js. Textes : ajoutez vos clés dans src/i18n/fr.js (bloc préfixé).
// =============================================================================
import { ecranBientot } from './composants.js';
import { t } from '../i18n/index.js';

export async function afficher(conteneur, ctx) {
  ecranBientot(conteneur, t('ecran.argent'));
}

export const rendre = afficher;
