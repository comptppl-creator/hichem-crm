// =============================================================================
// src/ui/campagne-nom.js — « Nom de la campagne » (D44, §37) : fenêtre de modification + libellés « Compte pub ».
//
// modifierNomCampagne({ actuel, enregistrer }) → Promise<boolean|null>
//   Fenêtre à UN champ (texte ≤ 120, facultatif : vide = effacer). `enregistrer(valeur)` (data/…nommerCampagne…) n'écrit que
//   `campagne` : aucun montant, aucun statut. Renvoie true si enregistré, false/null sinon.
// libellesComptePub() → { organique, inconnu } (traduits) pour core/campagne-nom.textePubSponsor.
// =============================================================================
import * as C from './composants.js';
import { t } from '../i18n/index.js';
import { modaleSaisie } from './clients-commun.js';
import { MAX_CAMPAGNE, normaliserCampagne, validerCampagne } from '../core/campagne-nom.js';

export const libellesComptePub = () => ({ organique: t('cnom.organique'), inconnu: t('cnom.inconnu') });

export async function modifierNomCampagne({ actuel = '', enregistrer, titre = t('cnom.modifier_titre') } = {}) {
  const champ = C.champ({ nom: 'campagne', libelle: t('cnom.label'), valeur: typeof actuel === 'string' ? actuel : '', longueurMax: MAX_CAMPAGNE,
    placeholder: t('cnom.exemple'), aide: t('cnom.modifier_aide') });
  champ.input.id = 'champ-campagne-modif';
  return modaleSaisie({
    titre, champs: [champ], ok: t('cnom.enregistrer'),
    valider: (v) => validerCampagne(v.campagne).erreurs.map((e) => ({ ...e, message: e.code === 'trop_long' ? t('cnom.trop_long') : undefined })),
    onValider: async (v) => { await enregistrer(normaliserCampagne(v.campagne)); return true; },
  });
}
