// =============================================================================
// src/ui/historique.js — Historique des sponsors (sous-écran #/clients?vue=historique), lecture seule.
//
// Tous les sponsorings du plus récent au plus ancien, 7 à la fois (listePaginee). Période par défaut : le mois en cours
// (30 j / 90 j / tout pour élargir ; la lecture est bornée et limitée). Filtres : nom du client, statut, plateforme,
// exécutant, client qui doit / à jour. Totaux (nombre, CA, encaissé) sur l'ensemble filtré. Tap sur une ligne = fiche client.
// Le « payé » n'existe pas par sponsoring (la dette est un solde par client) : la ligne montre ce que le client doit encore.
// Les types de lignes sont dans LIGNES : on pourra y ajouter d'autres types (ex. sponsors ouverts) sans toucher au reste.
// =============================================================================
import * as C from './composants.js';
import { t, formatDate } from '../i18n/index.js';
import { entier, formatDzd } from '../core/money.js';
import { STATUTS, PLATEFORMES, EXECUTANTS } from '../core/constants.js';
import { PERIODES_HISTORIQUE, LIMITE_LECTURE, debutPeriode, filtrerHistorique, totauxHistorique } from '../core/historique.js';
import { listePaginee } from './pagination.js';
import { lienFiche } from './clients-commun.js';

const TON_STATUT = { en_attente: 'alerte', lance: 'info', verifie: 'info', probleme: 'danger', termine: 'bon' };

/** Une fonction de rendu par type de ligne (`item.type`, « sponsoring » par défaut). */
const LIGNES = {
  sponsoring: (o, { clientsParId }) => {
    const c = clientsParId.get(o.clientId);
    const solde = entier(c?.soldeDzd);
    const detail = [
      o.libelle ? t('histo.offre', { offre: o.libelle }) : null,
      o.plateforme ? t(`plateforme.${o.plateforme}`) : null,
      C.isoler(formatDzd(entier(o.prixDzd))), formatDate(o.date),
      o.executePar ? t('histo.par', { membre: C.libelleExecutant(o.executePar) }) : null,
      o.verifiePar ? t('histo.verifie_par', { membre: C.libelleExecutant(o.verifiePar) }) : null,
      c ? (solde > 0 ? t('histo.reste', { montant: C.isoler(formatDzd(solde)) }) : t('histo.client_a_jour')) : null,
    ].filter(Boolean).join(' · ');
    return C.ligneCliquable({
      id: `histo-${o.id}`, titre: c?.nom ?? o.clientNom ?? '—', detail,
      ton: o.statut === 'probleme' ? 'danger' : undefined, lien: o.clientId ? lienFiche(o.clientId) : undefined,
      badge: C.badge(t(`statut.${o.statut}`), TON_STATUT[o.statut] ?? 'neutre'),
    });
  },
};

export async function afficher(conteneur, ctx) {
  let actif = true;
  const etat = { periode: 'mois', recherche: '', statut: '', plateforme: '', executant: '', dette: '', donnees: null };
  const entete = () => C.titreEcran(t('histo.titre'), { retour: '#/clients' });

  const zoneTotaux = C.el('div', { class: 'pile', id: 'histo-totaux' });
  const zoneListe = C.el('div', { class: 'pile' });
  let pagination = null;
  let contexteLignes = { clientsParId: new Map() };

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
      const { chargerHistorique } = await import('../data/historique.js');
      etat.donnees = await chargerHistorique(debutPeriode(etat.periode, ctx.today()));
      if (!actif) return;
      rafraichir();
    } catch (e) {
      if (!actif) return;
      C.vider(zoneListe).append(C.erreurLisible(e, { reessayer: charger }));
    }
  }

  function rafraichir() {
    const d = etat.donnees;
    if (!d) return;
    const filtre = filtrerHistorique(d.operations, d.clients, etat);
    const tot = totauxHistorique(filtre, d.encaissements);
    const clientsParId = new Map(d.clients.map((c) => [c.id, c]));
    C.vider(zoneTotaux).append(...[
      C.grilleChiffres([
        C.grosChiffre({ id: 'histo-nombre', libelle: t('histo.total_nombre'), valeur: String(tot.nombre) }),
        C.grosChiffre({ id: 'histo-ca', libelle: t('histo.total_ca'), valeur: C.isoler(formatDzd(tot.caDzd)) }),
        C.grosChiffre({ id: 'histo-encaisse', libelle: t('histo.total_encaisse'), valeur: C.isoler(formatDzd(tot.encaisseDzd)), ton: 'bon' }),
      ]),
      tot.problemes > 0 ? C.el('p', { class: 'texte-discret', text: t('histo.total_problemes', { n: tot.problemes }) }) : null,
      d.tronque ? C.el('p', { class: 'texte-discret', id: 'histo-tronque', text: t('histo.tronque', { n: LIMITE_LECTURE }) }) : null,
    ].filter(Boolean));
    const items = filtre.map((o) => ({ ...o, type: o.type ?? 'sponsoring' }));
    const vide = C.etatVide({ titre: t('histo.vide'), texte: t('histo.vide_texte'), icone: 'vide' });
    contexteLignes = { clientsParId };
    if (!pagination) {
      pagination = listePaginee({ items: [], id: 'histo', vide, etiquette: t('histo.liste'),
        rendreLigne: (o) => (LIGNES[o.type] ?? LIGNES.sponsoring)(o, contexteLignes) });
    }
    pagination.definir(items);
    C.vider(zoneListe).append(pagination.el);
  }

  const recherche = C.champ({ nom: 'recherche', libelle: t('histo.recherche'), type: 'search', inputmode: 'search', autocomplete: 'off' });
  recherche.input.id = 'histo-recherche';
  recherche.input.addEventListener('input', () => { etat.recherche = recherche.input.value; rafraichir(); });

  const periodes = C.el('div', { class: 'filtres', attrs: { role: 'group', 'aria-label': t('histo.periode') } });
  const dessinerPeriodes = () => C.vider(periodes).append(...PERIODES_HISTORIQUE.map((p) => {
    const b = C.bouton({ libelle: t(`histo.periode.${p}`), variante: etat.periode === p ? 'principal' : 'secondaire', plein: true, id: `histo-periode-${p}`,
      onClick: () => { etat.periode = p; dessinerPeriodes(); charger(); } });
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
  return () => { actif = false; };
}

export const rendre = afficher;
