// =============================================================================
// src/ui/equipe.js — EN ATTENTE (squelette posé par UI-A pour que le routeur fonctionne).
// Écran 5 « Équipe » : Fin de service (#/equipe/service), Indicateurs, Performance ; admin : Paie, Primes (sous-routes admin dans app.js SOUS_ROUTES_ADMIN).
//
// Contrat (voir src/ui/app.js) :
//   export async function afficher(conteneur: HTMLElement, ctx: Ctx) → (() => void) | void
//   (`rendre` est un alias accepté par le routeur.)
// Briques : src/ui/composants.js. Textes : ajoutez vos clés dans src/i18n/fr.js (bloc préfixé).
// =============================================================================
import { ecranBientot } from './composants.js';
import { t } from '../i18n/index.js';

export async function afficher(conteneur, ctx) {
  ecranBientot(conteneur, t('ecran.equipe'));
}

export const rendre = afficher;
