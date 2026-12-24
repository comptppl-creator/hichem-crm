// =============================================================================
// src/ui/recherche-client.js — champ « Client » UNIQUE : on tape et on choisit dans le même champ (combobox).
//
// champClient({ nom?, libelle?, clients, valeur?, requis?, aide? }) → Champ (même forme que composants.champ :
// el, input, nom, requis, lire(), ecrire(v), erreur(texte), focus()).
//   • input visible role=combobox (aria-expanded, aria-controls, aria-activedescendant) ; liste role=listbox
//     filtrée par core/recherche.filtrerParNom, 7 options à la fois + ligne « Voir 7 de plus » ;
//   • clavier : ↓/↑ (ouvre / déplace), Entrée (choisit), Échap (ferme) ; toucher une option la choisit ;
//     toucher hors du champ ferme la liste ;
//   • le client choisi s'affiche dans le champ, avec un bouton « Changer » qui l'efface ;
//   • `input` (API des appelants) = champ caché name=<nom> qui contient l'id ; un choix y déclenche « change ».
// Aucune donnée n'est écrite.
// =============================================================================
import * as C from './composants.js';
import { t } from '../i18n/index.js';
import { optionsCombobox, deplacerActif } from '../core/recherche.js';
import { TAILLE_COMBO } from '../core/pagination.js';

let compteur = 0;

export function champClient({ nom = 'clientId', libelle = t('clients.champ_client'), clients = [], valeur = '', requis = true, aide, charger } = {}) {
  const tous = (clients ?? []).filter(Boolean);
  const base = C.champ({ nom, libelle, type: 'text', requis, aide, inputmode: 'search', autocomplete: 'off',
    placeholder: t('clients.recherche_aide') });
  const saisie = base.input;
  saisie.removeAttribute('name');
  saisie.required = false;
  const idListe = `combo-${nom}-${++compteur}`;
  saisie.classList.add('combo-saisie');
  saisie.setAttribute('role', 'combobox');
  saisie.setAttribute('aria-autocomplete', 'list');
  saisie.setAttribute('aria-expanded', 'false');
  saisie.setAttribute('aria-controls', idListe);
  if (requis) saisie.setAttribute('aria-required', 'true');

  const cache = C.el('input', { type: 'hidden', name: nom });
  const liste = C.el('ul', { id: idListe, class: 'combo-liste', hidden: true, attrs: { role: 'listbox' }, aria: { label: libelle } });
  const etat = C.el('p', { class: 'texte-discret combo-etat', attrs: { role: 'status' }, aria: { live: 'polite' } });
  etat.hidden = true;
  const changer = C.bouton({ libelle: t('clients.combo_changer'), variante: 'secondaire', icone: 'croix',
    onClick: () => { effacer(true); saisie.focus(); ouvrir(); } });
  changer.classList.add('combo-changer');
  changer.setAttribute('aria-label', t('clients.combo_changer_aide'));
  changer.hidden = true;
  const ligne = C.el('div', { class: 'combo-ligne' });
  saisie.replaceWith(ligne);
  ligne.append(saisie, changer);
  const racine = C.el('div', { class: 'combo' });
  ligne.replaceWith(racine);
  racine.append(ligne, cache, liste, etat);

  let affiches = TAILLE_COMBO;
  let actif = -1;
  let elementsOptions = [];   // [{ li, client? , plus? }]

  const choisi = () => tous.find((c) => c.id === cache.value) ?? null;
  const nomDe = (c) => c?.nom ?? c?.id ?? '';
  // Tant que le texte affiché est le nom du client choisi, la liste montre tout le monde.
  const requete = () => { const c = choisi(); return c && saisie.value === nomDe(c) ? '' : saisie.value; };

  function poserActif(i) {
    actif = i;
    elementsOptions.forEach((o, k) => o.li.classList.toggle('combo-actif', k === i));
    const o = elementsOptions[i];
    if (o) { saisie.setAttribute('aria-activedescendant', o.li.id); o.li.scrollIntoView?.({ block: 'nearest' }); } else saisie.removeAttribute('aria-activedescendant');
  }

  function rendre() {
    if (enCharge) return;
    const r = optionsCombobox(tous, requete(), affiches);
    const idChoisi = cache.value;
    elementsOptions = r.visibles.map((c, k) => {
      const li = C.el('li', { id: `${idListe}-o${k}`, class: 'combo-option', text: nomDe(c),
        attrs: { role: 'option', 'aria-selected': c.id === idChoisi ? 'true' : 'false' }, data: { id: c.id } });
      return { li, client: c };
    });
    if (r.suivant > 0) {
      const li = C.el('li', { id: `${idListe}-plus`, class: 'combo-option combo-plus', text: t('commun.voir_plus', { n: r.suivant }),
        attrs: { role: 'option', 'aria-selected': 'false' } });
      elementsOptions.push({ li, plus: true });
    }
    liste.replaceChildren(...elementsOptions.map((o) => o.li));
    const q = requete().trim();
    etat.hidden = !q;
    etat.textContent = q ? (r.total ? t('clients.trouves', { n: r.total }) : t('clients.aucun_trouve')) : '';
    liste.hidden = elementsOptions.length === 0;
    saisie.setAttribute('aria-expanded', liste.hidden ? 'false' : 'true');
    poserActif(actif < elementsOptions.length ? actif : -1);
  }

  // Quota : avec `charger`, la liste des clients n'est lue que lorsqu'on touche le champ (une fois).
  let aCharger = charger ?? null;
  let enCharge = false;                       // pas de « aucun client trouvé » pendant la lecture
  async function remplir() {
    const lire = aCharger;
    aCharger = null;
    enCharge = true;
    etat.hidden = false;
    etat.textContent = t('commun.chargement');
    try {
      for (const c of (await lire()) ?? []) if (c && !tous.some((x) => x.id === c.id)) tous.push(c);
      enCharge = false;
      if (racine.contains(document.activeElement)) rendre(); else etat.hidden = true;
    } catch (e) {
      aCharger = lire;                       // on réessaiera au prochain toucher
      enCharge = false;
      etat.textContent = C.messageErreur(e);
    }
  }
  function ouvrir() { if (aCharger) remplir(); else if (!charger || tous.length) rendre(); }
  function fermer() {
    liste.hidden = true;
    etat.hidden = true;
    saisie.setAttribute('aria-expanded', 'false');
    poserActif(-1);
    affiches = TAILLE_COMBO;
  }
  const ouvert = () => !liste.hidden;

  function signaler() {
    cache.dispatchEvent(new Event('input', { bubbles: true }));
    cache.dispatchEvent(new Event('change', { bubbles: true }));
  }
  function poser(client, { evenement = true } = {}) {
    const avant = cache.value;
    cache.value = client?.id ?? '';
    saisie.value = client ? nomDe(client) : '';
    changer.hidden = !client;
    racine.classList.toggle('combo-rempli', !!client);
    if (client) base.erreur(null);
    if (evenement && avant !== cache.value) signaler();
  }
  function effacer(evenement) { poser(null, { evenement }); }

  function activer(o) {
    if (!o) return;
    if (o.plus) { affiches += TAILLE_COMBO; const i = elementsOptions.length - 1; rendre(); poserActif(Math.min(i, elementsOptions.length - 1)); return; }
    poser(o.client);
    fermer();
  }

  saisie.addEventListener('focus', () => { if (!ouvert()) ouvrir(); });
  saisie.addEventListener('click', () => { if (!ouvert()) ouvrir(); });
  saisie.addEventListener('input', () => {
    // Taper autre chose que le nom choisi annule le choix (on cherche un autre client).
    const c = choisi();
    if (c && saisie.value !== nomDe(c)) { cache.value = ''; changer.hidden = true; racine.classList.remove('combo-rempli'); signaler(); }
    affiches = TAILLE_COMBO;
    actif = -1;
    rendre();
  });
  saisie.addEventListener('keydown', (ev) => {
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      if (!ouvert()) rendre();
      poserActif(deplacerActif(actif, elementsOptions.length, ev.key === 'ArrowUp' ? -1 : 1));
    } else if (ev.key === 'Enter') {
      if (!ouvert()) return;
      ev.preventDefault();               // ne pas envoyer le formulaire pendant le choix
      const visiblesClients = elementsOptions.filter((o) => o.client);
      activer(elementsOptions[actif] ?? (visiblesClients.length === 1 ? visiblesClients[0] : null));
    } else if (ev.key === 'Escape') {
      if (!ouvert()) return;
      ev.preventDefault();
      ev.stopPropagation();              // ne ferme pas la fenêtre (dialog) qui contient le champ
      fermer();
    } else if (ev.key === 'Tab') {
      fermer();
    }
  });
  // Garder le focus dans le champ quand on touche une option (sinon la liste se fermerait avant le clic).
  liste.addEventListener('mousedown', (ev) => ev.preventDefault());
  liste.addEventListener('click', (ev) => {
    const li = ev.target.closest?.('.combo-option');
    activer(elementsOptions.find((o) => o.li === li));
  });
  racine.addEventListener('focusout', (ev) => { if (!racine.contains(ev.relatedTarget)) setTimeout(() => { if (!racine.contains(document.activeElement)) fermer(); }, 0); });
  const dehors = (ev) => {
    if (!racine.isConnected) { if (racine.dataset.vu) document.removeEventListener('pointerdown', dehors, true); return; }
    racine.dataset.vu = '1';
    if (ouvert() && !racine.contains(ev.target)) fermer();
  };
  document.addEventListener('pointerdown', dehors, true);

  const initial = tous.find((c) => c.id === valeur);
  if (initial) poser(initial, { evenement: false });

  return {
    ...base,
    el: base.el,
    input: cache,
    nom,
    requis,
    lire() { return cache.value ? cache.value : null; },
    ecrire(v) { fermer(); poser(tous.find((c) => c.id === v) ?? null, { evenement: false }); },
    erreur(texte) { base.erreur(texte ? (texte === t('erreur.requis') ? t('clients.combo_requis') : texte) : null); },
    focus() { saisie.focus(); },
    saisie,
    /** D60 — « Nouveau client » en ligne : ajoute le client qui vient d'être créé à la liste ET le choisit (déclenche « change »). */
    ajouter(client) { if (!client?.id) return; if (!tous.some((c) => c.id === client.id)) tous.push(client); fermer(); poser(client); },
  };
}
