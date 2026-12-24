// =============================================================================
// src/ui/comptable.js — Lot 4 : écran du compte « comptable », LECTURE SEULE (les règles l'imposent).
// Mois clos, totaux figés et écritures du mois. Ni paie, ni salaires, ni équipe.
// =============================================================================
import * as C from './composants.js';
import { t } from '../i18n/index.js';
import { blocTotaux, lignesEcritures, libMois } from './comptable-commun.js';

export async function afficherComptable(racine, { deconnexion }) {
  const D = await import('../data/cloture-mois.js');
  const page = C.el('main', { class: 'contenu pile', id: 'page-comptable' });
  C.vider(racine).append(page);
  const detail = C.el('div', { class: 'pile' });
  const entete = () => [
    C.titreEcran(t('cm.comptable_titre'), { sousTitre: t('cm.comptable_sous_titre') }),
    C.bouton({ libelle: t('bouton.deconnexion'), variante: 'secondaire', icone: 'deconnexion', id: 'btn-deconnexion', onClick: deconnexion }),
  ];

  const montrer = async (cloture) => {
    C.vider(detail).append(C.chargement());
    try {
      const ecritures = await D.ecrituresDuMois(cloture.mois, { horsPaie: true });
      C.vider(detail).append(
        C.carte({ id: 'cm-totaux', titre: t('cm.clos_titre', { mois: libMois(cloture.mois) }), enfants: [blocTotaux(cloture, null, cloture.mois)] }),
        C.carte({ id: 'cm-ecritures', titre: t('cm.ecritures'), sousTitre: t('cm.ecritures_aide'),
          enfants: [C.liste(lignesEcritures(ecritures), { etiquette: t('cm.ecritures'), vide: C.etatVide({ titre: t('cm.vide') }) })] }),
      );
    } catch (e) {
      C.vider(detail).append(C.erreurLisible(e, { reessayer: () => montrer(cloture) }));
    }
  };

  const charger = async () => {
    C.vider(page).append(...entete(), C.chargement());
    try {
      const clotures = await D.listerClotures();
      if (!clotures.length) {
        C.vider(page).append(...entete(), C.etatVide({ titre: t('cm.aucune'), texte: t('cm.aucune_texte') }));
        return;
      }
      const champMois = C.champ({ nom: 'mois', libelle: t('cm.mois_clos'), type: 'select', valeur: clotures[0].mois,
        options: clotures.map((c) => ({ valeur: c.mois, libelle: libMois(c.mois) })) });
      champMois.input.addEventListener('change', () => { const c = clotures.find((x) => x.mois === champMois.input.value); if (c) montrer(c); });
      C.vider(page).append(...entete(), champMois.el, detail);
      await montrer(clotures[0]);
    } catch (e) {
      C.vider(page).append(...entete(), C.erreurLisible(e, { reessayer: charger }));
    }
  };
  await charger();
}
