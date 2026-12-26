// =============================================================================
// src/ui/client-inline.js — « Nouveau client » EN LIGNE dans un formulaire (RDV et shooting du studio, D60).
//
// blocNouveauClient({ ctx, champ, clients, studio }) → élément à ajouter sous le champ « Client » :
//   un bouton « Nouveau client » (≥ 48 px) qui ouvre, SANS quitter le formulaire, deux champs (nom + téléphone) ; « Créer et choisir »
//   appelle la création de client existante (data/metier.creerClient : mêmes validations et mêmes règles que Clients › Ajouter),
//   ajoute le client à la liste, le choisit dans le champ, et pré-remplit le téléphone du formulaire s'il est vide.
// Aucune écriture tant qu'on n'a pas appuyé sur « Créer et choisir ». textContent partout (C.champ / C.el).
// =============================================================================
import * as C from './composants.js';
import { t } from '../i18n/index.js';
import { validerClient } from '../core/validation.js';
import { normaliser, telKey } from '../core/text.js';
import { nomsProches } from '../core/saisie-rapide.js';

export function blocNouveauClient({ ctx, champ, clients = null, studio = true, telephone = null }) {
  const nom = C.champ({ nom: 'nouveauClientNom', libelle: t('studio.nouveau_client_nom'), autocomplete: 'off', longueurMax: 80 });
  const tel = C.champ({ nom: 'nouveauClientTel', libelle: t('studio.nouveau_client_tel'), type: 'tel', inputmode: 'tel', longueurMax: 30 });
  nom.input.removeAttribute('name');
  tel.input.removeAttribute('name');                       // ces champs ne font pas partie du formulaire parent (pas de lecture accidentelle)
  const zone = C.el('div', { class: 'pile', id: 'nouveau-client-zone', hidden: true });
  const ouvrirBtn = C.bouton({ libelle: t('studio.nouveau_client'), variante: 'secondaire', icone: 'plus', taille: 'geant', plein: true, id: 'btn-nouveau-client',
    onClick: () => { zone.hidden = false; ouvrirBtn.hidden = true; nom.focus(); } });
  let enCours = false;
  let dejaPrevenu = null;   // saisie pour laquelle le doublon a été signalé : un second appui crée quand même
  let telAuto = null;
  const fermer = () => { zone.hidden = true; ouvrirBtn.hidden = false; nom.ecrire(''); tel.ecrire(''); nom.erreur(null); tel.erreur(null); };
  const creer = async () => {
    if (enCours) return;
    nom.erreur(null); tel.erreur(null);
    const saisie = { nom: (nom.lire() ?? '').trim(), telephone: tel.lire() ?? '' };
    const erreurs = validerClient(saisie).erreurs;
    if (erreurs.length) {
      for (const e of erreurs) (e.champ === 'telephone' ? tel : nom).erreur(e.message ?? t(`erreur.${e.code}`));
      return;
    }
    // Doublon (même règle que Clients › Ajouter) : sinon l'argent d'un client se répartit sur deux fiches.
    const cle = telKey(saisie.telephone);
    const meme = (clients ?? []).find((c) => c && !c.archive && cle && telKey(c.telephone) === cle) ?? nomsProches(saisie.nom, clients, { limite: 1 })[0]?.client;
    if (meme && dejaPrevenu !== `${saisie.nom}|${saisie.telephone}`) {
      dejaPrevenu = `${saisie.nom}|${saisie.telephone}`;
      nom.erreur(t('studio.nouveau_client_doublon', { nom: meme.nom }));
      return;
    }
    enCours = true;
    creerBtn.disabled = true;
    try {
      const M = await import('../data/metier.js');
      const id = await M.creerClient({ nom: saisie.nom, telephone: saisie.telephone, studio });
      const cree = { id, nom: saisie.nom, nomRecherche: normaliser(saisie.nom), telephone: saisie.telephone, studio, archive: false, soldeDzd: 0, soldeOuvertureDzd: 0 };
      if (Array.isArray(clients) && !clients.some((c) => c.id === id)) clients.push(cree);
      champ.ajouter?.(cree);
      // Un téléphone pré-rempli par un « Nouveau client » précédent ne doit pas rester sur le client suivant.
      if (telephone && (!telephone.lire() || telephone.lire() === telAuto)) { telephone.ecrire(saisie.telephone); telAuto = saisie.telephone || null; }
      ctx.toast(t('studio.nouveau_client_ok', { nom: saisie.nom }), 'succes');
      fermer();
    } catch (e) {
      nom.erreur(C.messageErreur(e));
    } finally {
      enCours = false;
      creerBtn.disabled = false;
    }
  };
  const creerBtn = C.bouton({ libelle: t('studio.nouveau_client_creer'), variante: 'principal', taille: 'geant', plein: true, id: 'btn-nouveau-client-creer', onClick: creer });
  const annulerBtn = C.bouton({ libelle: t('studio.nouveau_client_annuler'), variante: 'discret', taille: 'geant', plein: true, id: 'btn-nouveau-client-annuler', onClick: fermer });
  // Entrée dans un champ : crée (sans envoyer le formulaire parent)
  for (const c of [nom, tel]) c.input.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); ev.stopPropagation(); creer(); } });
  zone.append(nom.el, tel.el, creerBtn, annulerBtn);
  return C.el('div', { class: 'pile', id: 'nouveau-client' }, ouvrirBtn, zone);
}
