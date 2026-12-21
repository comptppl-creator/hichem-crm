// =============================================================================
// src/ui/campagne-lien.js — « Confirmer le lien de la campagne » (lot 23, ARCHITECTURE §20, D26).
//
// Plusieurs clients partagent parfois le même compte pub : le lien se fait au niveau CAMPAGNE (un client peut avoir
// plusieurs campagnes, parfois dans plusieurs comptes). Cette fenêtre ne FAIT QUE choisir : elle renvoie le lien
// ({plateforme, compteId, campagnesLiees (ids), statutLien: 'confirme'}) ou null (Passer / fermer). L'écriture est faite
// par l'appelant (data/metier.lierCampagneOperation). Le navigateur ne contacte jamais Meta ni TikTok : seule la liste
// `campagnesPub` (écrite par l'assistant) est lue. Tout texte venant de cette liste est posé en textContent.
//
// Boutons : Confirmer (enregistre le choix) · Modifier (rend la liste modifiable quand une campagne est PROPOSÉE) · Passer.
// Une campagne proposée (même nom que le client ou un de ses alias) est pré-sélectionnée avec le badge « À confirmer » :
// elle n'est jamais liée sans clic sur Confirmer. Liste vide : message clair, Passer fonctionne, rien ne bloque.
// =============================================================================
import * as C from './composants.js';
import { t } from '../i18n/index.js';
import { chargerComptesCampagnes } from '../data/campagnes-pub.js';
import { MAX_LIEES, filtrerCampagnes, proposerCampagne, resumeLien } from '../core/campagnes.js';

/** Libellé d'un compte : « Nom (Meta) ». */
export const libelleCompte = (c) => `${c.compteNom} (${t(`sponso.plateforme.${c.plateforme}`)})`;

/**
 * @param {object} p
 * @param {string} [p.clientNom]       nom du client (proposition par nom)
 * @param {string[]} [p.aliases]       alias de campagnes du client
 * @param {object|null} [p.lienActuel] lien déjà posé sur le sponsor (core/campagnes.lienDeOperation) : pré-coché
 * @param {string} [p.sponsor]         libellé du sponsor (rappel dans la fenêtre)
 * @param {object} [p.chargement]      { comptes, erreur } déjà lu (tests) ; sinon lu à l'ouverture
 * @returns {Promise<null | {plateforme, compteId, campagnesLiees, statutLien, resume}>} `resume` = texte d'affichage (noms), non enregistré
 */
export async function ouvrirLienCampagne({ clientNom = '', aliases = [], lienActuel = null, sponsor = '', chargement = null } = {}) {
  const { comptes, erreur } = chargement ?? await chargerComptesCampagnes();
  const intro = C.el('p', { class: 'modale-texte', text: t('campagnes.intro') });
  const rappel = sponsor ? C.el('p', { class: 'texte-discret', text: sponsor }) : null;

  // -- Aucune liste : message clair, Passer fonctionne ---------------------------------------------------------------
  if (comptes.length === 0) {
    await C.ouvrirModale({
      titre: t('campagnes.titre'),
      contenu: [rappel, C.el('div', { class: 'carte ton-info', id: 'campagnes-vide' },
        C.el('p', { class: 'etat-titre', text: erreur ? t('campagnes.indisponible') : t('campagnes.vide_titre') }),
        C.el('p', { class: 'texte-discret', text: erreur ? t('campagnes.indisponible_texte') : t('campagnes.vide_texte') }))],
      boutons: [{ libelle: t('campagnes.passer'), variante: 'principal', valeur: null }],
    });
    return null;
  }

  // -- Proposition (jamais appliquée seule) ---------------------------------------------------------------------------
  const proposition = lienActuel ? null : proposerCampagne({ nomClient: clientNom, aliases, comptes });
  const parCle = new Map(comptes.map((c) => [c.cle, c]));
  const compteInitial = (lienActuel && comptes.find((c) => c.plateforme === lienActuel.plateforme && c.compteId === lienActuel.compteId)?.cle)
    ?? proposition?.cle ?? comptes[0].cle;
  const etat = {
    cle: compteInitial,
    choisies: new Set(lienActuel && parCle.get(compteInitial)?.compteId === lienActuel.compteId ? lienActuel.campagnesLiees
      : (proposition ? [proposition.campagneId] : [])),
    q: '',
    modifiable: !proposition, // proposition affichée telle quelle jusqu'à « Modifier »
  };
  let resultat = null;

  const selectCompte = C.champ({ nom: 'compte', libelle: t('campagnes.compte'), type: 'select', requis: true, valeur: etat.cle,
    aide: t('campagnes.compte_aide'), options: comptes.map((c) => ({ valeur: c.cle, libelle: libelleCompte(c) })) });
  const recherche = C.champ({ nom: 'recherche', libelle: t('campagnes.recherche'), type: 'search', placeholder: t('campagnes.recherche_exemple'), longueurMax: 60 });
  const erreurZone = C.el('p', { class: 'champ-erreur', id: 'campagnes-erreur', hidden: true, attrs: { role: 'alert' } });
  const compteur = C.el('p', { class: 'texte-discret', id: 'campagnes-compteur', attrs: { role: 'status' } });
  const liste = C.el('div', { class: 'lien-camp-liste', id: 'campagnes-liste' });
  const banniere = C.el('div', { class: 'carte ton-alerte lien-camp-propose', id: 'campagnes-proposee', hidden: true });

  const dire = (texte) => { erreurZone.textContent = texte ?? ''; erreurZone.hidden = !texte; };

  function majCompteur() {
    compteur.textContent = t('campagnes.choisies', { n: etat.choisies.size, max: MAX_LIEES });
  }

  function dessinerBanniere() {
    C.vider(banniere);
    const compte = parCle.get(etat.cle);
    const camp = proposition && proposition.cle === etat.cle ? compte?.campagnes.find((c) => c.id === proposition.campagneId) : null;
    banniere.hidden = !camp || etat.modifiable;
    if (!camp || etat.modifiable) return;
    banniere.append(
      C.el('p', { class: 'etat-titre', text: camp.nom }),
      C.el('p', { class: 'texte-discret', text: t(proposition.via === 'alias' ? 'campagnes.propose_alias' : 'campagnes.propose_nom', { client: clientNom }) }));
  }

  function dessinerListe() {
    C.vider(liste);
    const compte = parCle.get(etat.cle);
    const visibles = new Set(filtrerCampagnes(compte?.campagnes ?? [], etat.q).map((c) => c.id));
    if (!(compte?.campagnes.length)) {
      liste.append(C.el('p', { class: 'texte-discret', id: 'campagnes-compte-vide', text: t('campagnes.compte_vide') }));
      return;
    }
    for (const camp of compte.campagnes) {
      const id = `camp-${etat.cle}-${camp.id}`;
      const input = C.el('input', { type: 'checkbox', id, class: 'ver-case', data: { campagne: camp.id }, checked: etat.choisies.has(camp.id), disabled: !etat.modifiable });
      input.addEventListener('change', () => {
        if (input.checked) {
          if (etat.choisies.size >= MAX_LIEES) { input.checked = false; dire(t('campagnes.trop', { max: MAX_LIEES })); return; }
          etat.choisies.add(camp.id);
        } else etat.choisies.delete(camp.id);
        dire(null); majCompteur();
      });
      const estPropose = proposition && proposition.cle === etat.cle && proposition.campagneId === camp.id;
      liste.append(C.el('label', { class: 'ver-select lien-camp-ligne', attrs: { for: id }, hidden: !visibles.has(camp.id) }, input,
        C.el('span', { class: 'lien-camp-textes' },
          C.el('span', { class: 'lien-camp-nom', text: camp.nom }),
          C.el('span', { class: 'texte-discret', text: `${camp.statut} · ${camp.id}` })),
        estPropose && !lienActuel ? C.badge(t('campagnes.a_confirmer'), 'alerte') : null));
    }
  }

  function toutDessiner() { dessinerBanniere(); dessinerListe(); majCompteur(); }

  selectCompte.input.addEventListener('change', () => {
    const cle = selectCompte.lire();
    if (!cle || !parCle.has(cle)) { selectCompte.ecrire(etat.cle); return; }
    etat.cle = cle;
    etat.choisies = new Set(lienActuel && parCle.get(cle).compteId === lienActuel.compteId && parCle.get(cle).plateforme === lienActuel.plateforme ? lienActuel.campagnesLiees
      : (proposition && proposition.cle === cle ? [proposition.campagneId] : []));
    dire(null); toutDessiner();
  });
  recherche.input.addEventListener('input', () => { etat.q = recherche.input.value; dessinerListe(); });

  function appliquerModifiable() {
    selectCompte.input.disabled = !etat.modifiable;
    recherche.input.disabled = !etat.modifiable;
  }
  appliquerModifiable();
  toutDessiner();

  const contenu = [rappel, intro, selectCompte.el, banniere, recherche.el, erreurZone, compteur, liste];
  await C.ouvrirModale({
    titre: t('campagnes.titre'), contenu,
    boutons: [
      {
        libelle: t('campagnes.confirmer'), variante: 'principal', valeur: 'ok',
        avant: async () => {
          const ids = [...etat.choisies];
          if (ids.length === 0) { dire(t('campagnes.aucune_choisie')); return false; }
          const compte = parCle.get(etat.cle);
          resultat = { plateforme: compte.plateforme, compteId: compte.compteId, campagnesLiees: ids, statutLien: 'confirme' };
          resultat.resume = texteResume(resumeLien({ lienPlateforme: compte.plateforme, compteId: compte.compteId, campagnesLiees: ids, statutLien: 'confirme' }, comptes));
          return true;
        },
      },
      proposition ? {
        libelle: t('campagnes.modifier'), variante: 'secondaire', valeur: 'modifier',
        avant: async () => { etat.modifiable = true; appliquerModifiable(); toutDessiner(); selectCompte.focus(); return false; },
      } : null,
      { libelle: t('campagnes.passer'), variante: 'discret', valeur: null },
    ].filter(Boolean),
  });
  return resultat;
}

/** Texte d'une ligne de résumé : « Compte A · Promo Ramadan, Soldes » (noms si connus, sinon identifiants). */
export function texteResume(resume) {
  if (!resume) return '';
  const compte = resume.compteNom || resume.compteId;
  const camps = resume.campagnes.map((c) => c.nom || c.id).join(', ');
  return `${compte} · ${camps}`;
}
