// =============================================================================
// src/ui/recherche-client.js — champ « Client » avec recherche par nom.
//
// champClient({ nom?, libelle?, clients, valeur?, requis?, aide? }) → Champ (même forme que composants.champ :
// el, input, nom, requis, lire(), ecrire(v), erreur(texte), focus()).
// Une zone de recherche est ajoutée au-dessus de la liste : taper le nom (ou téléphone / Instagram) réduit la
// liste. Le client choisi reste toujours dans la liste, même si on change la recherche. Aucune donnée n'est écrite.
// =============================================================================
import * as C from './composants.js';
import { t } from '../i18n/index.js';
import { filtrerParNom } from '../core/recherche.js';

const MAX_LIGNES = 6;

export function champClient({ nom = 'clientId', libelle = t('clients.champ_client'), clients = [], valeur = '', requis = true, aide } = {}) {
  const tous = (clients ?? []).filter(Boolean);
  const base = C.champ({ nom, libelle, type: 'select', requis, valeur, aide,
    options: tous.map((c) => ({ valeur: c.id, libelle: c.nom ?? c.id })) });
  const select = base.input;

  const recherche = C.champ({ nom: `${nom}_recherche`, libelle: t('clients.recherche'), type: 'search', inputmode: 'search',
    placeholder: t('clients.recherche_aide'), autocomplete: 'off' });
  recherche.input.id = `${recherche.input.id}-r`;
  const etat = C.el('p', { class: 'texte-discret', attrs: { role: 'status' }, aria: { live: 'polite' } });
  etat.hidden = true;
  select.before(recherche.el, etat);

  const remplir = (liste, choisi) => {
    const garde = new Set(liste.map((c) => c.id));
    const options = [...liste];
    const deja = tous.find((c) => c.id === choisi);
    if (choisi && deja && !garde.has(choisi)) options.unshift(deja);
    select.replaceChildren(
      C.el('option', { value: '', text: t('commun.choisir') }),
      ...options.map((c) => C.el('option', { value: c.id, text: c.nom ?? c.id })));
    select.value = choisi && options.some((c) => c.id === choisi) ? choisi : '';
    return options.length;
  };

  const actualiser = () => {
    const q = recherche.input.value;
    const choisi = select.value;
    const liste = filtrerParNom(tous, q);
    const n = remplir(liste, choisi);
    const actif = q.trim() !== '';
    if (actif && liste.length > 0) select.size = Math.min(n + 1, MAX_LIGNES); else select.removeAttribute('size');
    etat.hidden = !actif;
    etat.textContent = actif ? (liste.length ? t('clients.trouves', { n: liste.length }) : t('clients.aucun_trouve')) : '';
  };
  recherche.input.addEventListener('input', actualiser);
  // Un choix fait dans la liste ouverte la referme (retour à l'affichage normal).
  select.addEventListener('change', () => { select.removeAttribute('size'); });

  const c = {
    ...base,
    el: base.el,
    lire: base.lire,
    ecrire(v) { recherche.input.value = ''; etat.hidden = true; select.removeAttribute('size'); remplir(tous, v ?? ''); },
    erreur: base.erreur,
    focus() { recherche.input.focus(); },
    requis,
  };
  return c;
}
