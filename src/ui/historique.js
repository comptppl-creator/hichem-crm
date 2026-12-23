// =============================================================================
// src/ui/historique.js — Historique des sponsors (sous-écran #/clients?vue=historique), lecture seule.
//
// Tous les sponsorings du plus récent au plus ancien, pages numérotées. Lot 15 : lecture À CURSEUR — 9 sponsorings lus
// à l'ouverture, les suivants seulement quand on ouvre la page qui les demande (data/historique.fluxHistorique) ; période, statut, plateforme,
// exécutant filtrés DANS la requête ; nom du client et « doit / à jour » cherchés dans la liste des clients en mémoire
// puis passés à la requête (`clientId in`, ≤ 30 clients). Totaux (nombre, CA, problèmes, encaissé) calculés par le
// serveur (count/sum, aucun document lu). Repli « borné » (lecture limitée à 500 puis filtres ici, comme avant) si
// plus de 30 clients correspondent ou si un index n'est pas encore publié. Tap sur une ligne = fiche client.
// Le « payé » n'existe pas par sponsoring (la dette est un solde par client) : la ligne montre ce que le client doit encore.
// Les types de lignes sont dans LIGNES : on pourra y ajouter d'autres types (ex. sponsors ouverts) sans toucher au reste.
// =============================================================================
import * as C from './composants.js';
import { t, formatDate } from '../i18n/index.js';
import { entier, formatDzd, formatUsd } from '../core/money.js';
import { etatOperation } from '../core/etat-fin.js';
import { carteResultat } from './carte-resultat.js';
import { STATUTS, PLATEFORMES, EXECUTANTS } from '../core/constants.js';
import { PERIODES_HISTORIQUE, LIMITE_LECTURE, debutPeriode, filtrerHistorique, totauxHistorique, clientsFiltres } from '../core/historique.js';
import { creerPaginateur, pagesMemoire, creerFlux } from '../core/pagination-curseur.js';
import { listeCurseur } from './pagination.js';
import { estIndexManquant } from '../data/outils.js';
import { lienFiche } from './clients-commun.js';
import { indexComptesPub, textePubSponsor } from '../core/campagne-nom.js';
import { libellesComptePub } from './campagne-nom.js';

/** Une fonction de rendu par type de ligne (`item.type`, « sponsoring » par défaut). */
const LIGNES = {
  // Lot 22 : carte résultat (état de fin, 3 chiffres, bandeau dette) ; toute la carte mène à la fiche client.
  sponsoring: (o, { clientsParId, today, indexPub }) => {
    const c = clientsParId.get(o.clientId);
    const solde = entier(c?.soldeDzd);
    let bandeau = null;
    if (o.statut === 'probleme') bandeau = { texte: o.erreur?.motif || t('statut.probleme'), ton: 'danger' };
    else if (c) bandeau = solde > 0 ? { texte: t('fsec.dette', { montant: C.isoler(formatDzd(solde)) }), ton: 'alerte' } : { texte: t('histo.client_a_jour'), ton: 'bon' };
    return carteResultat({
      id: `histo-${o.id}`, lien: o.clientId ? lienFiche(o.clientId) : undefined, etat: etatOperation(o, today),
      titre: c?.nom ?? o.clientNom ?? '—', statut: t(`statut.${o.statut}`),
      // D44 : « Compte pub » (nom du compte, Organique, Inconnu) à la place du type, + nom de la campagne
      comptePub: textePubSponsor(o, indexPub, libellesComptePub()), campagne: o.campagne || null,
      sousTitre: [
        o.plateforme ? t(`plateforme.${o.plateforme}`) : null, o.libelle ? t('histo.offre', { offre: o.libelle }) : null, formatDate(o.date),
        o.executePar ? t('histo.par', { membre: C.libelleExecutant(o.executePar) }) : null,
        o.verifiePar ? t('histo.verifie_par', { membre: C.libelleExecutant(o.verifiePar) }) : null,
      ].filter(Boolean).join(' · '),
      chiffres: [
        { valeur: C.isoler(formatDzd(entier(o.prixDzd))), libelle: t('fsec.prix') },
        { valeur: C.isoler(formatUsd(entier(o.budgetUsdCents))), libelle: t('fsec.budget') },
        { valeur: t('fsec.jours_n', { n: entier(o.dureeJours) }), libelle: t('fsec.duree') },
      ],
      bandeau,
    });
  },
};

export async function afficher(conteneur, ctx) {
  let actif = true;
  const etat = { periode: 'mois', recherche: '', statut: '', plateforme: '', executant: '', dette: '', clients: null, borne: null, M: null };
  const entete = () => C.titreEcran(t('histo.titre'), { retour: '#/clients' });

  const zoneTotaux = C.el('div', { class: 'pile', id: 'histo-totaux' });
  const zoneListe = C.el('div', { class: 'pile' });
  let contexteLignes = { clientsParId: new Map(), today: ctx.today(), indexPub: indexComptesPub([]) };
  let numero = 0;

  const select = (nom, libelle, valeurs, lib, id) => {
    const ch = C.champ({ nom, libelle, type: 'select', valeur: etat[nom],
      options: valeurs.map((v) => ({ valeur: v, libelle: lib(v) })) });
    ch.input.id = id;
    ch.input.firstElementChild.textContent = t('histo.tous');
    ch.input.addEventListener('change', () => { etat[nom] = ch.input.value; rafraichir(); });
    return ch;
  };

  async function charger() {
    if (!actif) return;
    C.vider(zoneListe).append(C.chargement());
    try {
      // Les clients (noms, dettes) restent en mémoire : la recherche par nom se fait ici, sans relire Firestore.
      const [M, ch] = await Promise.all([import('../data/historique.js'), import('../data/chargements.js')]);
      etat.M = M;
      if (!etat.clients) etat.clients = (await ch.chargerClients()).clients;
      // Comptes pub : UNE lecture pour tout l'écran (jamais une lecture par ligne)
      if (!etat.indexPub) etat.indexPub = indexComptesPub(await ch.chargerComptesPub());
      if (!actif) return;
      contexteLignes = { clientsParId: new Map(etat.clients.map((c) => [c.id, c])), today: ctx.today(), indexPub: etat.indexPub };
      await rafraichir();
    } catch (e) {
      if (!actif) return;
      C.vider(zoneListe).append(C.erreurLisible(e, { reessayer: charger }));
    }
  }

  function dessinerTotaux(tot, tronque) {
    C.vider(zoneTotaux).append(...[
      C.grilleChiffres([
        C.grosChiffre({ id: 'histo-nombre', libelle: t('histo.total_nombre'), valeur: String(tot.nombre) }),
        C.grosChiffre({ id: 'histo-ca', libelle: t('histo.total_ca'), valeur: C.isoler(formatDzd(tot.caDzd)) }),
        C.grosChiffre({ id: 'histo-encaisse', libelle: t('histo.total_encaisse'), valeur: C.isoler(formatDzd(tot.encaisseDzd)), ton: 'bon' }),
      ]),
      tot.problemes > 0 ? C.el('p', { class: 'texte-discret', text: t('histo.total_problemes', { n: tot.problemes }) }) : null,
      tronque ? C.el('p', { class: 'texte-discret', id: 'histo-tronque', text: t('histo.tronque', { n: LIMITE_LECTURE }) }) : null,
    ].filter(Boolean));
  }

  function dessinerListe(paginateur, total) {
    const vide = C.etatVide({ titre: t('histo.vide'), texte: t('histo.vide_texte'), icone: 'vide' });
    const l = listeCurseur({ paginateur, id: 'histo', vide, etiquette: t('histo.liste'), total,
      rendreLigne: (o) => (LIGNES[o.type ?? 'sponsoring'] ?? LIGNES.sponsoring)(o, contexteLignes) });
    C.vider(zoneListe).append(l.el);
  }

  /** Mode borné (comme avant le lot 15) : au plus 500 sponsorings de la période lus, filtrés et totalisés ici. */
  async function rafraichirBorne(du, n) {
    if (!etat.borne || etat.borne.du !== du) etat.borne = { du, d: await etat.M.chargerHistorique(du) };
    if (n !== numero || !actif) return;
    const d = etat.borne.d;
    const filtre = filtrerHistorique(d.operations, etat.clients, etat);
    dessinerTotaux(totauxHistorique(filtre, d.encaissements), d.tronque);
    const p = creerPaginateur({ flux: creerFlux(pagesMemoire(filtre)) });
    await p.suivante();
    dessinerListe(p, filtre.length);
  }

  async function rafraichir() {
    if (!etat.M || !etat.clients) return;
    const n = ++numero;
    const du = debutPeriode(etat.periode, ctx.today());
    const ids = clientsFiltres(etat.clients, etat);
    C.vider(zoneListe).append(C.chargement());
    try {
      // D44 : une recherche porte aussi sur le NOM DE LA CAMPAGNE, qu'une requête serveur ne sait pas filtrer : lecture bornée
      // (≤ 500 sponsors de la période, lus une fois puis filtrés ici).
      if (etat.recherche.trim()) { await rafraichirBorne(du, n); return; }
      if (ids && ids.length === 0) {
        dessinerTotaux({ nombre: 0, caDzd: 0, problemes: 0, encaisseDzd: 0 }, false);
        const p = creerPaginateur({ flux: creerFlux(pagesMemoire([])) });
        await p.suivante();
        dessinerListe(p, 0);
        return;
      }
      if (ids && ids.length > etat.M.MAX_CLIENTS_REQUETE) { await rafraichirBorne(du, n); return; }
      const f = { du, statut: etat.statut, plateforme: etat.plateforme, executant: etat.executant, clientIds: ids };
      const p = creerPaginateur({ flux: etat.M.fluxHistorique(f) });
      const [tot] = await Promise.all([etat.M.totauxHistoriqueServeur(f), p.suivante()]);
      if (p.erreur) throw p.erreur;
      if (n !== numero || !actif) return;
      dessinerTotaux(tot, false);
      dessinerListe(p, tot.nombre);
    } catch (e) {
      if (n !== numero || !actif) return;
      if (estIndexManquant(e)) {
        try { await rafraichirBorne(du, n); return; } catch (e2) { e = e2; }
      }
      C.vider(zoneListe).append(C.erreurLisible(e, { reessayer: rafraichir }));
    }
  }

  const recherche = C.champ({ nom: 'recherche', libelle: t('histo.recherche'), type: 'search', inputmode: 'search', autocomplete: 'off' });
  recherche.input.id = 'histo-recherche';
  let attente = null;
  recherche.input.addEventListener('input', () => {
    etat.recherche = recherche.input.value;
    clearTimeout(attente);
    attente = setTimeout(rafraichir, 250);
  });

  const periodes = C.el('div', { class: 'filtres', attrs: { role: 'group', 'aria-label': t('histo.periode') } });
  const dessinerPeriodes = () => C.vider(periodes).append(...PERIODES_HISTORIQUE.map((p) => {
    const b = C.bouton({ libelle: t(`histo.periode.${p}`), variante: etat.periode === p ? 'principal' : 'secondaire', plein: true, id: `histo-periode-${p}`,
      onClick: () => { etat.periode = p; dessinerPeriodes(); rafraichir(); } });
    b.setAttribute('aria-pressed', String(etat.periode === p));
    return b;
  }));
  dessinerPeriodes();

  const fStatut = select('statut', t('histo.statut'), STATUTS, (s) => t(`statut.${s}`), 'histo-statut');
  const fPlateforme = select('plateforme', t('histo.plateforme'), PLATEFORMES, (p) => t(`plateforme.${p}`), 'histo-plateforme');
  const fExecutant = select('executant', t('histo.executant'), EXECUTANTS, (m) => C.libelleExecutant(m), 'histo-executant');
  const fDette = select('dette', t('histo.dette'), ['avec', 'sans'], (v) => t(`histo.dette.${v}`), 'histo-dette');

  C.vider(conteneur).append(entete(), recherche.el, periodes, fStatut.el,
    C.blocDetails(t('histo.plus_filtres'), C.el('div', { class: 'pile' }, fPlateforme.el, fExecutant.el, fDette.el)),
    zoneTotaux, zoneListe);
  await charger();
  return () => { actif = false; clearTimeout(attente); };
}

export const rendre = afficher;
