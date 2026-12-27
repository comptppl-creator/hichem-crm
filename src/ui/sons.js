// =============================================================================
// src/ui/sons.js — « Tester les sons » (#/sons) : écouter les sons de la gamification et voir la fête.
// Aucune donnée lue ni écrite : uniquement le navigateur.
// =============================================================================
import * as C from './composants.js';
import { t } from '../i18n/index.js';
import { preparerSon, jouerSon, sonActif, definirSonActif, couperSons } from './fete-sons.js';

const SONS = ['tache', 'jour', 'semaine', 'badge'];

export async function afficher(conteneur) {
  const etat = C.el('p', { class: 'texte-discret', id: 'sons-etat', attrs: { role: 'status' } });
  const bascule = C.bouton({ libelle: '', variante: 'secondaire', plein: true, id: 'sons-bascule', onClick: () => {
    definirSonActif(!sonActif());
    if (!sonActif()) couperSons();
    dessiner();
  } });
  const dessiner = () => {
    bascule.querySelector('.btn-libelle').textContent = t(sonActif() ? 'fete.son_couper' : 'fete.son_activer');
    etat.textContent = t(sonActif() ? 'fete.sons.actif' : 'fete.sons.coupe');
  };
  const boutons = SONS.map((id) => C.bouton({ libelle: t(`fete.sons.${id}`), taille: 'geant', plein: true, id: `son-${id}`, onClick: () => {
    couperSons();
    preparerSon();
    jouerSon(id);
    dessiner();
  } }));
  dessiner();
  C.vider(conteneur).append(
    C.titreEcran(t('fete.sons.titre'), { retour: '#/aujourdhui' }),
    C.carte({ enfants: [C.el('p', { text: t('fete.sons.aide') }), C.el('div', { class: 'pile' }, ...boutons)] }),
    C.carte({ enfants: [etat, bascule] }));
  return () => couperSons();
}
