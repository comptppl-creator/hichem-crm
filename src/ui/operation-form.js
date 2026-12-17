// =============================================================================
// src/ui/operation-form.js — EN ATTENTE (squelette posé par UI-A pour que le routeur fonctionne).
// Formulaire « Nouveau sponsoring » (route #/nouveau-sponsoring?client={id}, ctx.route.params.client). Utiliser C.selecteurExecutant() : AUCUNE valeur par défaut pour executePar.
//
// Contrat (voir src/ui/app.js) :
//   export async function afficher(conteneur: HTMLElement, ctx: Ctx) → (() => void) | void
//   (`rendre` est un alias accepté par le routeur.)
// Briques : src/ui/composants.js. Textes : ajoutez vos clés dans src/i18n/fr.js (bloc préfixé).
// =============================================================================
import { ecranBientot } from './composants.js';
import { t } from '../i18n/index.js';

export async function afficher(conteneur, ctx) {
  ecranBientot(conteneur, t('ecran.nouveau_sponsoring'));
}

export const rendre = afficher;
