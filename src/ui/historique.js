// =============================================================================
// src/ui/historique.js — Historique des sponsors (sous-écran #/clients?vue=historique), lecture seule.
//
// Tous les sponsorings du plus récent au plus ancien, pages numérotées. Lot 15 : lecture À CURSEUR — 9 sponsorings lus
// à l'ouverture, les suivants seulement quand on ouvre la page qui les demande (data/historique.fluxHistorique) ; période, statut, plateforme,
// exécutant filtrés DANS la requête ; nom du client et « doit / à jour » cherchés dans la liste des clients en mémoire
// puis passés à la requête (`clientId in`, ≤ 30 clients). Totaux (nombre, CA, problèmes, encaissé) calculés par le
// serveur (count/sum, aucun document lu). Repli « borné » (lecture limitée à 500 puis filtres ici, comme avant) si
// plus de 30 clients correspondent ou si un index n'est pas encore publié. Tap sur une ligne = fiche client.
// D47 — recherche sans plafond de 500 : (1) un CLIENT choisi (champ « Client ») = requête serveur par client + filtres mémoire
// (campagne, page, dette) sur TOUS ses sponsors (un client en a peu) ; le filtre « Page » n'existe que pour un client choisi ;
// (2) sans client, la recherche texte lit par LOTS de 500 « à la demande » (bouton « Chercher plus loin ») au lieu d'un message « tronqué ».
// Le « payé » n'existe pas par sponsoring (la dette est un solde par client) : la ligne montre ce que le client doit encore.
// Les sponsors OUVERTS vivants (actif, arrêté) sont mêlés à la liste par date de début, en lecture seule, marqués « Ouvert » ;
// ils n'entrent pas dans les totaux (leur montant n'est facturé qu'à la clôture, par une opération récapitulative).
// =============================================================================
import * as C from './composants.js';
import { t, formatDate } from '../i18n/index.js';
import { entier, formatDzd, formatUsd } from '../core/money.js';
import { etatOperation } from '../core/etat-fin.js';
import { carteResultat } from './carte-resultat.js';
import { STATUTS, PLATEFORMES, EXECUTANTS } from '../core/constants.js';
import { PERIODES_HISTORIQUE, LIMITE_LECTURE, debutPeriode, filtrerHistorique, totauxHistorique, clientsFiltres, lignesOuvertes, trierHistorique } from '../core/historique.js';
import { champClient } from './recherche-client.js';
import { filtrePage, textePageCarte } from './par-page.js';
import { creerPaginateur, pagesMemoire, creerFlux, comparerRecentsDabord } from '../core/pagination-curseur.js';
import { listeCurseur } from './pagination.js';
import { estIndexManquant } from '../data/outils.js';
import { carteSponsorOuvert } from './clients-ouverts.js';
import { lienFiche } from './clients-commun.js';
import { indexComptesPub, textePubSponsor } from '../core/campagne-nom.js';
import { libellesComptePub } from './campagne-nom.js';

/** Une fonction de rendu par type de ligne (`item.type`, « sponsoring » par défaut). */
const LIGNES = {
  // Lot 22 : carte résultat (état de fin, 3 chiffres, bandeau dette) ; toute la carte mène à la fiche client.
  sponsoring: (o, { clientsParId, today, indexPub }) => {
    const c = clientsParId.get(o.clientId);
    // Client fusionné : la dette est portée par la fiche principale, c'est elle qu'on affiche.
    const solde = entier((clientsParId.get(c?.fusionneDansResolu ?? c?.fusionneDans) ?? c)?.soldeDzd);
    let bandeau = null;
    if (o.statut === 'probleme') bandeau = { texte: o.erreur?.motif || t('statut.probleme'), ton: 'danger' };
    else if (c) bandeau = solde > 0 ? { texte: t('fsec.dette', { montant: C.isoler(formatDzd(solde)) }), ton: 'alerte' } : { texte: t('histo.client_a_jour'), ton: 'bon' };
    return carteResultat({
      id: `histo-${o.id}`, lien: o.clientId ? lienFiche(o.clientId) : undefined, etat: etatOperation(o, today),
      titre: c?.nom ?? o.clientNom ?? '—', statut: t(`statut.${o.statut}`),
      // D44 : « Compte pub » (nom du compte, Organique, Inconnu) à la place du type, + nom de la campagne
      comptePub: textePubSponsor(o, indexPub, libellesComptePub()), campagne: o.campagne || null,
      page: c ? textePageCarte(c, o.pageId) : null,       // D47 : « Page : nom » si le client a des pages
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
  // Sponsor ouvert : même carte que dans « Ouverts » ; tout se modifie dans sa fiche (la carte y mène).
  ouvert: (o, { clientsParId, today, indexPub, aConfirmer }) => {
    const c = clientsParId.get(o.clientId);
    return carteSponsorOuvert(o.so, {
      id: `histo-${o.id}`, today, indexPub, aConfirmer: aConfirmer.get(o.id) ?? 0, titre: c?.nom ?? o.clientNom ?? '—',
      statut: t('histo.ouvert', { statut: t(`so.statut.${o.so.statut}`) }),
      page: c ? textePageCarte(c, o.pageId) : null,
      sousTitre: [
        o.plateforme ? t(`plateforme.${o.plateforme}`) : null, t('so.depuis', { date: formatDate(o.date) }),
        o.executePar ? t('histo.par', { membre: C.libelleExecutant(o.executePar) }) : null,
      ].filter(Boolean).join(' · '),
    });
  },
};

export async function afficher(conteneur, ctx) {
  let actif = true;
  const etat = { periode: 'mois', recherche: '', statut: '', plateforme: '', executant: '', dette: '', clientId: '', page: '', clients: null, borne: null, lots: null, cacheClient: null, encPeriode: null, M: null };
  const entete = () => C.titreEcran(t('histo.titre'), { retour: '#/clients' });

  const zoneTotaux = C.el('div', { class: 'pile', id: 'histo-totaux' });
  const zoneListe = C.el('div', { class: 'pile' });
  let contexteLignes = { clientsParId: new Map(), today: ctx.today(), indexPub: indexComptesPub([]), aConfirmer: new Map() };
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
      if (!etat.clients) { etat.clients = (await ch.chargerClients()).clients; montrerChampClient(); dessinerFiltrePage(); }
      // Comptes pub : UNE lecture pour tout l'écran (jamais une lecture par ligne)
      if (!etat.indexPub) etat.indexPub = indexComptesPub(await ch.chargerComptesPub());
      if (!etat.ouverts) etat.ouverts = await M.chargerOuverts();
      if (!actif) return;
      contexteLignes = { clientsParId: new Map(etat.clients.map((c) => [c.id, c])), today: ctx.today(), indexPub: etat.indexPub, aConfirmer: etat.ouverts.aConfirmer };
      await rafraichir();
    } catch (e) {
      if (!actif) return;
      C.vider(zoneListe).append(C.erreurLisible(e, { reessayer: charger }));
    }
  }

  const ouvertsFiltres = () => lignesOuvertes(etat.ouverts?.sponsors, etat.clients, { ...etat, du: debutPeriode(etat.periode, ctx.today()) });

  /** `tot.encaisseDzd` null = non affiché (filtre « Page » : l'encaissé n'est pas réparti par page ici). */
  function dessinerTotaux(tot, tronque) {
    C.vider(zoneTotaux).append(...[
      C.grilleChiffres([
        C.grosChiffre({ id: 'histo-nombre', libelle: t('histo.total_nombre'), valeur: String(tot.nombre) }),
        C.grosChiffre({ id: 'histo-ca', libelle: t('histo.total_ca'), valeur: C.isoler(formatDzd(tot.caDzd)) }),
        tot.encaisseDzd === null ? null : C.grosChiffre({ id: 'histo-encaisse', libelle: t('histo.total_encaisse'), valeur: C.isoler(formatDzd(tot.encaisseDzd)), ton: 'bon' }),
      ].filter(Boolean)),
      ouvertsFiltres().length ? C.el('p', { class: 'texte-discret', id: 'histo-ouverts-note', text: t('histo.ouverts_non_comptes', { n: ouvertsFiltres().length }) }) : null,
      tot.problemes > 0 ? C.el('p', { class: 'texte-discret', text: t('histo.total_problemes', { n: tot.problemes }) }) : null,
      tronque ? C.el('p', { class: 'texte-discret', id: 'histo-tronque', text: t('histo.tronque', { n: LIMITE_LECTURE }) }) : null,
    ].filter(Boolean));
  }

  function dessinerListe(paginateur, total, pied = null) {
    const vide = C.etatVide({ titre: t('histo.vide'), texte: t('histo.vide_texte'), icone: 'vide' });
    const l = listeCurseur({ paginateur, id: 'histo', vide, etiquette: t('histo.liste'), total,
      rendreLigne: (o) => (LIGNES[o.type ?? 'sponsoring'] ?? LIGNES.sponsoring)(o, contexteLignes) });
    C.vider(zoneListe).append(l.el, ...(pied ? [pied] : []));
  }

  /** Liste en mémoire (ensemble déjà lu et filtré) : pages numérotées locales. */
  async function listeMemoire(filtre, pied = null) {
    const tout = trierHistorique([...filtre, ...ouvertsFiltres()]);
    const p = creerPaginateur({ flux: creerFlux(pagesMemoire(tout)) });
    await p.suivante();
    dessinerListe(p, tout.length, pied);
  }

  /** Les filtres envoyés à la requête : période, statut, plateforme, exécutant (+ client choisi). */
  const filtresRequete = (du, clientIds = null) => ({ du, statut: etat.statut, plateforme: etat.plateforme, executant: etat.executant, clientIds });

  /**
   * D47 — UN client choisi et un filtre que la requête ne sait pas exprimer (campagne, page, dette) : on lit TOUS les sponsors de ce
   * client (période, statut, plateforme, exécutant en requête) puis on filtre ici. Lecture gardée tant que ces critères ne changent pas.
   */
  async function rafraichirClient(du, n) {
    const f = filtresRequete(du, [etat.clientId]);
    const cle = JSON.stringify(f);
    if (!etat.cacheClient || etat.cacheClient.cle !== cle) {
      const [docs, tot] = await Promise.all([etat.M.chargerHistoriqueClient(f), etat.M.totauxHistoriqueServeur(f)]);
      etat.cacheClient = { cle, docs, encaisseDzd: tot.encaisseDzd };
    }
    if (n !== numero || !actif) return;
    const filtre = filtrerHistorique(etat.cacheClient.docs, etat.clients, { ...etat, du: null });
    const tot = totauxHistorique(filtre, []);
    dessinerTotaux({ ...tot, encaisseDzd: etat.page ? null : etat.cacheClient.encaisseDzd }, false);
    await listeMemoire(filtre);
  }

  /**
   * D47 — recherche texte SANS client : lecture par LOTS de 500 (curseur) « à la demande ». Les lots déjà lus restent en mémoire ;
   * « Chercher plus loin » lit les 500 sponsors suivants (plus anciens) et refait le filtre.
   */
  async function rafraichirLots(du, n) {
    const f = filtresRequete(du);
    const cle = JSON.stringify(f);
    if (!etat.lots || etat.lots.cle !== cle) {
      const lots = { cle, docs: [], fin: false, lire: etat.M.lecteurHistorique(f), pret: null };
      // La promesse est gardée : deux rafraîchissements rapprochés attendent la MÊME lecture (jamais un lot vide affiché).
      lots.pret = (async () => {
        const [r, enc] = await Promise.all([lots.lire(etat.M.TAILLE_LOT), etat.encPeriode?.du === du ? etat.encPeriode : etat.M.chargerEncaissementsPeriode(du).then((l) => ({ du, l }))]);
        etat.encPeriode = enc;
        lots.docs = r.docs; lots.fin = r.fin || r.docs.length === 0;
      })();
      lots.pret.catch(() => { if (etat.lots === lots) etat.lots = null; });     // une lecture en échec n'est pas gardée
      etat.lots = lots;
    }
    const lots = etat.lots;
    await lots.pret;
    if (n !== numero || !actif || lots !== etat.lots) return;
    await dessinerLots();
  }

  async function dessinerLots() {
    const { docs, fin } = etat.lots;
    const filtre = filtrerHistorique(docs, etat.clients, { ...etat, du: null });
    dessinerTotaux(totauxHistorique(filtre, etat.encPeriode?.l ?? []), false);
    let pied = null;
    if (!fin) {
      const plusLoin = C.bouton({ libelle: t('histo.chercher_plus_loin'), variante: 'secondaire', plein: true, taille: 'geant', id: 'histo-plus-loin', onClick: async () => {
        plusLoin.disabled = true;
        try {
          const r = await etat.lots.lire(etat.M.TAILLE_LOT);
          etat.lots.docs = etat.lots.docs.concat(r.docs); etat.lots.fin = r.fin || r.docs.length === 0;
          if (actif) await dessinerLots();
        } catch (e) { plusLoin.disabled = false; ctx.toast(C.messageErreur(e), 'erreur'); }
      } });
      const plusAncien = docs.length ? docs[docs.length - 1].date : null;
      pied = C.el('div', { class: 'pile', id: 'histo-lots' },
        C.el('p', { class: 'texte-discret', id: 'histo-lus', text: t('histo.lus', { n: docs.length, date: plusAncien ? formatDate(plusAncien) : '—' }) }), plusLoin);
    }
    await listeMemoire(filtre, pied);
  }

  /** Mode borné (comme avant le lot 15) : au plus 500 sponsorings de la période lus, filtrés et totalisés ici. */
  async function rafraichirBorne(du, n) {
    if (!etat.borne || etat.borne.du !== du) etat.borne = { du, d: await etat.M.chargerHistorique(du) };
    if (n !== numero || !actif) return;
    const d = etat.borne.d;
    const filtre = filtrerHistorique(d.operations, etat.clients, etat);
    dessinerTotaux(totauxHistorique(filtre, d.encaissements), d.tronque);
    await listeMemoire(filtre);
  }

  async function rafraichir() {
    if (!etat.M || !etat.clients) return;
    const n = ++numero;
    const du = debutPeriode(etat.periode, ctx.today());
    const ids = clientsFiltres(etat.clients, etat);   // [clientId] si un client est choisi
    C.vider(zoneListe).append(C.chargement());
    try {
      // D44/D47 : une recherche porte aussi sur le NOM DE LA CAMPAGNE, qu'une requête serveur ne sait pas filtrer. Avec un client
      // choisi : tous ses sponsors sont lus puis filtrés ici ; sans client : lecture par lots de 500 « à la demande ».
      const enMemoire = !!etat.recherche.trim() || !!etat.page || (!!etat.clientId && !!etat.dette);
      if (etat.clientId && enMemoire) { await rafraichirClient(du, n); return; }
      if (etat.recherche.trim()) { await rafraichirLots(du, n); return; }
      if (ids && ids.length === 0) {
        dessinerTotaux({ nombre: 0, caDzd: 0, problemes: 0, encaisseDzd: 0 }, false);
        await listeMemoire([]);
        return;
      }
      if (ids && ids.length > etat.M.MAX_CLIENTS_REQUETE) { await rafraichirLots(du, n); return; }
      const f = filtresRequete(du, ids);
      const ouverts = ouvertsFiltres();
      const p = creerPaginateur({ flux: [etat.M.fluxHistorique(f), creerFlux(pagesMemoire(ouverts))], comparer: comparerRecentsDabord });
      const [tot] = await Promise.all([etat.M.totauxHistoriqueServeur(f), p.suivante()]);
      if (p.erreur) throw p.erreur;
      if (n !== numero || !actif) return;
      dessinerTotaux(tot, false);
      dessinerListe(p, tot.nombre + ouverts.length);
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

  // -- D47 : champ « Client » (facultatif) + filtre « Page » (seulement pour un client choisi, et qui a des pages) ----------------------
  const zonePage = C.el('div', { class: 'pile', id: 'histo-zone-page' });
  const fClient = champClient({ nom: 'clientId', libelle: t('page.client'), clients: [], requis: false, aide: t('page.client_aide') });
  let champClientEl = fClient;
  champClientEl.el.hidden = true;                  // affiché quand la liste des clients est lue (pas de champ vide qui serait remplacé pendant la frappe)
  const dessinerFiltrePage = () => {
    C.vider(zonePage);
    const c = etat.clientId ? etat.clients?.find((x) => x.id === etat.clientId) : null;
    if (!c) { zonePage.append(C.el('p', { class: 'texte-discret', id: 'histo-page-d-abord', text: t('page.client_d_abord') })); return; }
    const f = filtrePage({ client: c, etat, id: 'histo-page', surChoix: rafraichir });
    if (f) zonePage.append(f);
  };
  const choisirClient = (id) => {
    etat.clientId = id ?? '';
    etat.page = '';
    dessinerFiltrePage();
    rafraichir();
  };
  const montrerChampClient = () => {
    const neuf = champClient({ nom: 'clientId', libelle: t('page.client'), clients: etat.clients ?? [], requis: false, aide: t('page.client_aide'), valeur: etat.clientId });
    neuf.input.addEventListener('change', () => choisirClient(neuf.lire()));
    champClientEl.el.replaceWith(neuf.el);
    champClientEl = neuf;
  };
  const fStatut = select('statut', t('histo.statut'), STATUTS, (s) => t(`statut.${s}`), 'histo-statut');
  const fPlateforme = select('plateforme', t('histo.plateforme'), PLATEFORMES, (p) => t(`plateforme.${p}`), 'histo-plateforme');
  const fExecutant = select('executant', t('histo.executant'), EXECUTANTS, (m) => C.libelleExecutant(m), 'histo-executant');
  const fDette = select('dette', t('histo.dette'), ['avec', 'sans'], (v) => t(`histo.dette.${v}`), 'histo-dette');

  C.vider(conteneur).append(entete(), champClientEl.el, recherche.el, zonePage, periodes, fStatut.el,
    C.blocDetails(t('histo.plus_filtres'), C.el('div', { class: 'pile' }, fPlateforme.el, fExecutant.el, fDette.el)),
    zoneTotaux, zoneListe);
  await charger();
  return () => { actif = false; clearTimeout(attente); };
}

export const rendre = afficher;
