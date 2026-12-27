// =============================================================================
// src/ui/client-fiche.js — Fiche client (#/clients/{id}).
//
// De haut en bas : solde en gros (dette / avance / à jour) → boutons « Encaisser » et
// « Nouveau sponsoring » → relance WhatsApp, promesse de paiement, vente studio/shooting,
// modifier les coordonnées → historique, plus récent d'abord, pages numérotées (solde après chaque ligne)
// avec « Annuler » (confirmation) → offres du client → « Détails » replié (reçus / factures imprimables et
// relevé de compte, solde d'ouverture, archivage). Réclamations : onglet « Réclamations » (lot 16).
//
// Annulations : le responsable supprime (règles : seul l'admin supprime un encaissement, une vente
// ou une opération). Un compte équipe peut seulement déclarer un sponsoring « en problème »
// (il sort de la dette) ; il ne peut pas annuler un encaissement.
// Données (lot 15, pagination à curseur) : data/chargements.chargerEnteteFiche (client + sponsors ouverts) puis
// l'historique à pages numérotées (fusion des sponsorings, ventes et paiements lus par curseur, fluxClient) ;
// le solde cumulé se calcule en remontant depuis le solde actuel (core/debts.soldesDepuisFin). Reçus, factures,
// réclamations : lus seulement quand on ouvre « Détails ». Reçu, relevé et offres complètes : lecture complète
// du client (chargerFicheClient) seulement au clic. Écritures : data/metier uniquement.
// Lot 16 : en tête, 3 chiffres (total dépensé, sponsors créés, réclamations) calculés par le serveur (count()/sum(),
// chargements.statsClientServeur) ; puis 4 onglets courts : Résumé (historique, offres, coordonnées), Sponsors (cartes
// résultat, filtres période + statut), Paiements (période + total du serveur), Réclamations (période + statut). Chaque
// onglet ne lit ses 7 premières lignes qu'à sa première ouverture ; la suite seulement au clic (curseur).
// Lot 19 : bouton « Suivi client » (ui/suivi-client.js) : lien public de suivi, republié à l'ouverture de la fiche.
// =============================================================================
import * as C from './composants.js';
import { t, formatDate } from '../i18n/index.js';
import { entier, formatDzd, formatUsd, formatVariationDzd, lireDzd } from '../core/money.js';
import { estVivant, estRecapSponsorOuvert } from '../core/sponsors-ouverts.js';
import { MAX_DZD, MAX_USD_CENTS, TYPES_VENTE, STATUTS } from '../core/constants.js';
import { etatOperation } from '../core/etat-fin.js';
import { campagne } from '../core/operations.js';
import { estProlongation, estEnPause, peutProlonger, peutPauser } from '../core/prolongation.js';
import { peutArreter } from '../core/arret-sponsor.js';
import { demanderArret } from './arret-sponsor.js';
import { estJour, jourDe } from '../core/dates.js';
import { PERIODES_HISTORIQUE, debutPeriode } from '../core/historique.js';
import { carteResultat } from './carte-resultat.js';
import { carteSponsorOuvert } from './clients-ouverts.js';
import { indexComptesPub, textePubSponsor } from '../core/campagne-nom.js';
import { libellesComptePub, modifierNomCampagne } from './campagne-nom.js';
import { affecterAUnePage, champPagePaiement, filtrePage, predicatPage, nomPageAffiche, rattacherAUnePage, sectionParPage, textePageCarte } from './par-page.js';
import { pagesDe } from '../core/par-page.js';
import { blocSuiviClient } from './suivi-client.js';
import { ouvrirLienCampagne, texteResume } from './campagne-lien.js';
import { envoyerResultats, telephoneValide } from './envoyer-resultats.js';
import { blocPagesPlateformes } from './client-pages.js';
import { ligneCiblage, modifierCiblage } from './ciblage.js';
import { infoOperation, chargerVerification, presentation, kvLignes, demanderUi } from './verification-sponsor.js';
import { ciblageRenseigne } from '../core/ciblage.js';
import { chargerComptesCampagnes } from '../data/campagnes-pub.js';
import { lienDeOperation, resumeLien, parserAlias } from '../core/campagnes.js';
import {
  ancienneteJours, tranche, historiqueClient, controleEncaissement, soldeClient, doublonEncaissement, ligneHistorique, soldesDepuisFin,
} from '../core/debts.js';
import { creerFlux, creerPaginateur, pagesMemoire, comparerRecentsDabord } from '../core/pagination-curseur.js';
import { listeCurseur } from './pagination.js';
import { sectionRelancesClient } from './relances.js';
import { appliquerFusions, ficheUnifiee, rattacher } from '../core/fusion-clients.js';
import { validerClient, validerEncaissement, validerVente } from '../core/validation.js';
import { donneesRecu, releveClient } from '../core/documents.js';
import { estAnnule, avanceDisponibleDzd, avanceFusionDzd } from '../core/remboursements.js';
import { rendreAvance, annulerUnRemboursement } from './remboursement.js';
import {
  lienFiche, modaleSaisie, groupePaiement, saisieDzd, saisieUsd, saisieEntier, relancerClient, libelleTranche, lienSponsoring, lienSponsorOuvert, lienNouveauOuvert,
} from './clients-commun.js';
import { feter } from './fete.js';

/**
 * Lignes déjà en mémoire, à fusionner avec les pages lues : récapitulatifs des sponsors ouverts (petite liste)
 * et, tout en bas, le solde d'ouverture. Forme « document » (date, createdAt, id) pour le tri de la fusion.
 */
function lignesFixes(d) {
  const h = historiqueClient(d.client, [], [], [], d.lignesOuvertes ?? []);
  const fixes = h.filter((l) => l.type === 'sponsor_ouvert' || l.type === 'ouverture')
    .map((l) => (l.type === 'ouverture'
      ? { __col: 'fixe', id: '', date: '', createdAt: -1, ligne: l }
      : { __col: 'fixe', id: l.ref.id, date: l.date, createdAt: 0, ligne: l }));
  // D51 : avances rendues (déjà en mémoire, admin) : forme « document » pour le tri de la fusion
  // La fusion lit chaque flux par sa tête : sans ce tri, une avance rendue reste coincée SOUS le solde de départ et les soldes sont faux.
  return [...fixes, ...(d.remboursements ?? [])].sort(comparerRecentsDabord);
}

export async function afficher(conteneur, ctx) {
  const id = ctx.route?.id;
  let actif = true;
  let metier = null;
  let d = null;
  let ch = null;
  let tout = null;
  let ongletActif = 'resume';
  const depuis = () => ctx.reglages?.caisses?.depuis ?? null;
  const montant = (n) => C.isoler(formatDzd(n));
  const variation = (n) => C.isoler(formatVariationDzd(n));
  /** Comptes pub (D44) : lus UNE fois avec l'en-tête de la fiche, index construit une seule fois par chargement. */
  const indexPub = () => { if (!d._indexPub) d._indexPub = indexComptesPub(d.comptesPub); return d._indexPub; };

  // Numéro du chargement en cours : une réponse tardive d'un chargement précédent est ignorée.
  let tour = 0;
  /**
   * Après une saisie (`maj`) : on ne relit que la fiche (1 lecture) et les listes qui ont changé ; le reste vient de la mémoire.
   * Renvoie null s'il faut tout relire : fiche fusionnée, avertissement de lecture, ou solde du serveur différent de celui
   * attendu (quelqu'un d'autre a écrit entre-temps).
   */
  const rafraichir = async ({ listes = [], ecart = 0 }) => {
    const avant = d;
    if (!avant?.client || avant.sources?.length || avant.avertLecture) return null;
    const flux = { ...avant.flux };
    for (const col of listes) flux[col] = ch.fluxClientFusion(col, id, []);
    const [client] = await Promise.all([ch.chargerClientFiche(id), ...listes.map((col) => flux[col].tete().catch(() => null))]);
    if (!client || entier(client.soldeDzd) !== entier(avant.client.soldeDzd) + ecart || client.fusionneDans !== avant.client.fusionneDans) return null;
    for (const col of Object.keys(flux)) if (!listes.includes(col)) flux[col].rembobiner();
    return { ...avant, client, flux };
  };
  const paginer = async (n) => {
    n.paginateur = creerPaginateur({ flux: [n.flux.operations, n.flux.ventes, n.flux.encaissements, creerFlux(pagesMemoire(lignesFixes(n)))], comparer: comparerRecentsDabord });
    await n.paginateur.suivante();
    if (n.paginateur.erreur) throw n.paginateur.erreur;
  };
  const charger = async (maj = null) => {
    if (!actif) return;
    const ce = ++tour;
    // Après une saisie : le titre et le nom du client restent, la hauteur aussi (la page ne saute pas) ; les anciens
    // montants sont retirés, jamais montrés comme à jour.
    conteneur.style.minHeight = d ? `${conteneur.offsetHeight}px` : '';
    C.vider(conteneur).append(C.titreEcran(t('ecran.fiche_client'), { retour: '#/clients', sousTitre: d?.client?.nom }), C.chargement());
    try {
      const [chargements, m] = await Promise.all([import('../data/chargements.js'), import('../data/metier.js')]);
      metier = m;
      ch = chargements;
      const partiel = maj ? await rafraichir(maj) : null;
      if (partiel) {
        await paginer(partiel);
        if (!actif || ce !== tour) return;
        d = partiel;
        tout = null;
        monter();
        conteneur.style.minHeight = '';
        return;
      }
      // Toutes les lectures partent EN MÊME TEMPS (avant : l'une après l'autre, plusieurs secondes sur un réseau mobile).
      const fluxDe = (ids) => Object.fromEntries(['operations', 'ventes', 'encaissements'].map((col) => [col, ch.fluxClientFusion(col, id, ids)]));
      const amorcer = (f) => Promise.all(Object.values(f).map((x) => x.tete().catch(() => null)));
      const rendues = (x) => ch.chargerRemboursementsClient(x);
      let flux = fluxDe([]);
      const [n, sources, propres] = await Promise.all([
        ch.chargerEnteteFiche(id), ch.chargerSourcesFusion(id), rendues(id).catch(() => null), amorcer(flux),
      ]);
      if (n.client) {
        // D59 : clients fusionnés DANS celui-ci : leur solde s'ajoute au sien et leur historique se mêle au sien (rien n'est réécrit)
        n.sources = sources;
        n.sourcesIds = sources.map((x) => x.id);
        if (sources.length) { n.client = appliquerFusions([n.client, ...sources])[0]; flux = fluxDe(n.sourcesIds); }
        n.flux = flux;
        // D51/D61 : avances rendues (lues par l'équipe aussi) ; petite liste, gardée en mémoire. Un échec de lecture n'est PAS
        // avalé : solde, historique et relevé seraient faux → avertissement visible (avertLecture) au lieu d'un calcul silencieux.
        n.avertLecture = false;
        try {
          if (propres === null) throw new Error('lecture');
          // D59 : ceux des clients fusionnés aussi, rattachés à cette fiche (en mémoire seulement)
          const autres = await Promise.all(n.sourcesIds.map(rendues));
          n.remboursements = rattacher([propres, ...autres].flat(), new Map(n.sourcesIds.map((x) => [x, id])));
        } catch { n.remboursements = []; n.avertLecture = true; }
        await paginer(n);
      }
      if (!actif || ce !== tour) return;
      d = n;
      tout = null;
      monter();
      conteneur.style.minHeight = '';
    } catch (e) {
      if (!actif || ce !== tour) return;
      C.vider(conteneur).append(C.titreEcran(t('ecran.fiche_client'), { retour: '#/clients' }), C.erreurLisible(e, { reessayer: () => charger() }));
    }
  };

  /** Flux d'une collection du client ET de ses clients fusionnés (D59) ; un seul flux s'il n'y a aucune fusion. */
  const fx = (col, options = {}) => ch.fluxClientFusion(col, id, d?.sourcesIds ?? [], options);

  /** Tout l'historique du client (reçu, relevé, offres) : lu une seule fois, seulement sur une action explicite. */
  const chargerTout = async () => {
    if (!tout) tout = await ch.chargerFicheClient(id);
    return tout;
  };
  /** Reçu et relevé : tout l'historique de cette fiche ET de ses clients fusionnés (D59). */
  const chargerDocuments = async () => {
    const x = await chargerTout();
    const sources = d.sources ?? [];
    if (!sources.length) return { ...x, client: x.client ?? d.client, lignesOuvertes: x.lignesOuvertes ?? [], remboursements: d.remboursements ?? [] };
    const autres = await Promise.all(sources.map((s) => ch.chargerFicheClient(s.id)));
    return ficheUnifiee(d.client, sources, [x, ...autres], d.remboursements ?? []);
  };
  /** Documents déjà lus d'une collection (pages ouvertes + lot en attente). */
  const lus = (col) => (d.flux?.[col]?.lus ?? []);
  const toutLu = () => !!d.flux && Object.values(d.flux).every((f) => f.fini);

  const apres = async (message, maj = null) => { if (message) ctx.toast(message, 'succes'); await charger(maj); };
  const erreur = (e) => ctx.toast(C.messageErreur(e), 'erreur');

  // ---------------------------------------------------------------------------
  // Encaisser
  // ---------------------------------------------------------------------------
  async function encaisser() {
    const client = d.client;
    const solde = entier(client.soldeDzd);
    const g = groupePaiement({
      nom: 'enc', libelleMontant: t('fiche.enc_montant'), tauxUsdt: ctx.reglages?.tauxUsdt ?? 250,
      aideMontant: solde > 0 ? t('fiche.enc_aide_dette', { montant: montant(solde) }) : t('fiche.enc_aide_avance'),
    });
    const note = C.champ({ nom: 'note', libelle: t('fiche.note'), longueurMax: 300 });
    const pagePaiement = champPagePaiement(client);                // D45 : affectation facultative à une page (null sans page)
    const tout = solde > 0
      ? C.bouton({ libelle: t('fiche.enc_tout', { montant: montant(solde) }), variante: 'secondaire', plein: true, id: 'btn-enc-tout',
        onClick: () => { g.montant.ecrire(String(solde)); g.montant.erreur(null); } })
      : null;
    let resultat = null;
    let paye = 0;
    const ok = await modaleSaisie({
      titre: t('fiche.enc_titre', { client: client.nom }), ok: t('fiche.enc_ok_bouton'),
      champs: [...g.champs, ...(pagePaiement ? [pagePaiement] : []), note],
      contenu: [C.el('p', { class: 'modale-texte', text: solde > 0 ? t('fiche.enc_doit', { montant: montant(solde) }) : solde < 0 ? t('fiche.enc_avance_actuelle', { montant: montant(-solde) }) : t('fiche.enc_a_jour') }), tout],
      valider: (v) => {
        const res = validerEncaissement({ clientId: client.id, date: ctx.today(), ...g.lire(), note: v.note ?? '' }, { depuis: depuis() });
        return [...g.erreurs(res), ...res.erreurs.filter((e) => e.champ === 'note' || e.champ === 'date')];
      },
      onValider: async (v) => {
        const p = g.lire();
        // Les paiements les plus récents du client sont déjà lus (premier lot) : ils suffisent pour un doublon de quelques minutes.
        const dbl = doublonEncaissement({ clientId: client.id, montantDzd: p.montantDzd, caisse: p.caisse }, lus('encaissements'),
          { now: ctx.now(), doublonMinutes: ctx.reglages?.doublonMinutes });
        if (dbl && !(await ctx.confirmer(t('avert.doublon_encaissement', { minutes: dbl.minutes }), { titre: t('fiche.enc_titre_confirm'), ok: t('bouton.confirmer') }))) return false;
        const ctrl = controleEncaissement(client, p.montantDzd);
        if (ctrl.confirmations.includes('avance')) {
          if (!(await ctx.confirmer(t('fiche.enc_confirm_avance', { montant: montant(p.montantDzd) }), { titre: t('fiche.enc_titre_confirm'), ok: t('bouton.confirmer') }))) return false;
        } else if (ctrl.confirmations.includes('depasse_dette')) {
          if (!(await ctx.confirmer(t('fiche.enc_confirm_depasse', { dette: montant(solde), avance: montant(ctrl.avanceDzd) }), { titre: t('fiche.enc_titre_confirm'), ok: t('bouton.confirmer') }))) return false;
        }
        await metier.enregistrerEncaissement({
          clientId: client.id, caisse: p.caisse, montantDzd: p.montantDzd, montantUsdCents: p.caisse === 'usdt' ? p.montantUsdCents : 0, note: v.note ?? '',
          pageId: v.page ?? '',
        });
        paye = p.montantDzd;
        const reste = solde - p.montantDzd;
        resultat = reste > 0 ? t('fiche.enc_resultat_partiel', { reste: montant(reste) })
          : reste === 0 ? t('fiche.enc_resultat_total') : t('fiche.enc_resultat_avance', { avance: montant(-reste) });
        return true;
      },
    });
    if (ok === true) { feter(ctx, { type: 'tache', cle: `encaissement:${client.id}:${Date.now()}` }); await apres(resultat, { listes: ['encaissements'], ecart: -paye }); }
  }

  // ---------------------------------------------------------------------------
  // Vente studio / shooting
  // ---------------------------------------------------------------------------
  async function vendre() {
    const client = d.client;
    const type = C.champ({ nom: 'type', libelle: t('fiche.vente_type'), type: 'select', requis: true, valeur: client.studio ? 'studio' : 'shooting',
      options: TYPES_VENTE.map((x) => ({ valeur: x, libelle: t(`fiche.vente_type.${x}`) })) });
    const libelle = C.champ({ nom: 'libelle', libelle: t('fiche.vente_libelle'), requis: true, longueurMax: 80, placeholder: t('fiche.vente_libelle_exemple') });
    const prix = C.champ({ nom: 'prix', libelle: t('fiche.vente_prix'), requis: true, inputmode: 'decimal', placeholder: t('fiche.montant_exemple') });
    const mode = C.champ({ nom: 'mode', libelle: t('fiche.paiement_mode'), type: 'select', valeur: 'aucun',
      options: [{ valeur: 'aucun', libelle: t('fiche.paiement_aucun') }, { valeur: 'total', libelle: t('fiche.paiement_total') }, { valeur: 'partiel', libelle: t('fiche.paiement_partiel') }] });
    const g = groupePaiement({ nom: 'vente', libelleMontant: t('fiche.paiement_montant'), tauxUsdt: ctx.reglages?.tauxUsdt ?? 250 });
    g.montrer(false);
    const syncMode = () => {
      const m = mode.lire() ?? 'aucun';
      g.montrer(m !== 'aucun');
      if (m === 'total') { const p = saisieDzd(prix.lire()); g.montant.ecrire(Number.isSafeInteger(p) ? String(p) : ''); }
    };
    mode.input.addEventListener('change', syncMode);
    prix.input.addEventListener('input', () => { if (mode.lire() === 'total') syncMode(); });
    const saisieVente = (v) => {
      const m = v.mode ?? 'aucun';
      return { clientId: client.id, date: ctx.today(), type: v.type, libelle: v.libelle, prixDzd: saisieDzd(v.prix), paiement: m === 'aucun' ? undefined : g.lire() };
    };
    let maj = null;
    const ok = await modaleSaisie({
      titre: t('fiche.vente_titre', { client: client.nom }), champs: [type, libelle, prix, mode, ...g.champs],
      valider: (v) => {
        const res = validerVente(saisieVente(v), { depuis: depuis() });
        const carte = { prixDzd: 'prix' };
        return [...res.erreurs.filter((e) => !e.champ.startsWith('paiement.')).map((e) => ({ ...e, champ: carte[e.champ] ?? e.champ })), ...g.erreurs(res, 'paiement.')];
      },
      onValider: async (v) => {
        const s = saisieVente(v);
        const { paiement, ...vente } = s;
        maj = { listes: paiement ? ['ventes', 'encaissements'] : ['ventes'], ecart: vente.prixDzd - (paiement?.montantDzd ?? 0) };
        await metier.enregistrerVente({ clientId: vente.clientId, type: vente.type, libelle: vente.libelle, prixDzd: vente.prixDzd },
          { paiement: paiement ?? null });
        if (vente.type === 'studio' && !client.studio) { try { await metier.modifierClient(client.id, { studio: true }); } catch { /* le marquage studio est facultatif */ } }
      },
    });
    if (ok === true) { feter(ctx, { type: 'tache', cle: `vente:${client.id}:${Date.now()}` }); await apres(t('fiche.vente_ok'), maj); }
  }

  // ---------------------------------------------------------------------------
  // Coordonnées
  // ---------------------------------------------------------------------------
  async function modifier() {
    const c = d.client;
    const nom = C.champ({ nom: 'nom', libelle: t('clients.champ_nom'), requis: true, valeur: c.nom, longueurMax: 80 });
    const tel = C.champ({ nom: 'telephone', libelle: t('clients.champ_tel'), type: 'tel', inputmode: 'tel', valeur: c.telephone ?? '', aide: t('clients.champ_tel_aide'), longueurMax: 30 });
    const insta = C.champ({ nom: 'instagram', libelle: t('fiche.instagram'), valeur: c.instagram ?? '', aide: t('fiche.instagram_aide'), longueurMax: 60 });
    const type = C.champ({ nom: 'type', libelle: t('clients.champ_type'), type: 'select', valeur: c.studio ? 'studio' : 'normal',
      options: [{ valeur: 'normal', libelle: t('clients.type_normal') }, { valeur: 'studio', libelle: t('clients.type_studio') }] });
    const plafond = C.champ({ nom: 'creditMaxDzd', libelle: t('fiche.plafond'), inputmode: 'decimal', aide: t('fiche.plafond_aide'),
      valeur: c.creditMaxDzd ? String(c.creditMaxDzd) : '' });
    const notes = C.champ({ nom: 'notes', libelle: t('fiche.notes'), type: 'textarea', valeur: c.notes ?? '', longueurMax: 2000 });
    // Lot 23 : noms des campagnes du client sur la plateforme (alias, facultatif) — proposent la bonne campagne
    const alias = C.champ({ nom: 'alias', libelle: t('campagnes.alias'), type: 'textarea', lignes: 3, valeur: (c.aliasCampagnes ?? []).join('\n'),
      aide: t('campagnes.alias_aide') });
    const ok = await modaleSaisie({
      titre: t('fiche.modifier_titre'), champs: [nom, tel, insta, type, plafond, alias, notes],
      valider: (v) => validerClient({ nom: v.nom, telephone: v.telephone ?? '', instagram: v.instagram ?? '', notes: v.notes ?? '', creditMaxDzd: saisieDzd(v.creditMaxDzd),
        aliasCampagnes: parserAlias(v.alias ?? '') }).erreurs.map((e) => (e.champ === 'aliasCampagnes' ? { ...e, champ: 'alias' } : e)),
      onValider: async (v) => {
        await metier.modifierClient(c.id, {
          nom: v.nom, telephone: v.telephone ?? '', instagram: v.instagram ?? '', notes: v.notes ?? '',
          studio: v.type === 'studio', creditMaxDzd: saisieDzd(v.creditMaxDzd), aliasCampagnes: parserAlias(v.alias ?? ''),
        });
      },
    });
    if (ok === true) await apres(t('commun.enregistre'), {});
  }

  // ---------------------------------------------------------------------------
  // Promesse de paiement
  // ---------------------------------------------------------------------------
  async function promesse() {
    const c = d.client;
    const date = C.champ({ nom: 'date', libelle: t('fiche.promesse_date'), type: 'date', requis: true, valeur: c.promesse?.date ?? '' });
    const m = C.champ({ nom: 'montant', libelle: t('fiche.promesse_montant'), requis: true, inputmode: 'decimal',
      valeur: String(c.promesse?.montantDzd ?? (entier(c.soldeDzd) > 0 ? c.soldeDzd : '')) });
    const ok = await modaleSaisie({
      titre: t('fiche.promesse_titre'), champs: [date, m],
      contenu: [C.el('p', { class: 'modale-texte', text: t('fiche.promesse_aide') })],
      valider: (v) => {
        const e = [];
        if (v.date && (!estJour(v.date) || v.date < ctx.today())) e.push({ champ: 'date', code: 'date_invalide' });
        const x = saisieDzd(v.montant);
        if (x !== null && (!Number.isSafeInteger(x) || x < 1)) e.push({ champ: 'montant', code: Number.isNaN(x) ? 'montant_invalide' : 'positif_attendu' });
        else if (x > MAX_DZD) e.push({ champ: 'montant', code: 'trop_grand' });
        return e;
      },
      onValider: async (v) => { await metier.modifierClient(c.id, { promesse: { date: v.date, montantDzd: saisieDzd(v.montant) } }); },
    });
    if (ok === true) await apres(t('fiche.promesse_ok'), {});
  }

  async function effacerPromesse() {
    if (!(await ctx.confirmer(t('fiche.promesse_effacer_confirmer'), { titre: t('fiche.promesse_effacer'), ok: t('fiche.promesse_effacer') }))) return;
    try { await metier.modifierClient(d.client.id, { promesse: null }); await apres(t('commun.enregistre'), {}); } catch (e) { erreur(e); }
  }

  // ---------------------------------------------------------------------------
  // Annulations
  // ---------------------------------------------------------------------------
  async function annulerEncaissement(enc) {
    const oui = await ctx.confirmer(
      t('fiche.annuler_enc_confirmer', { montant: montant(enc.montantDzd), date: formatDate(enc.date), caisse: t(`caisse.${enc.caisse}`) }),
      { titre: t('fiche.annuler_enc'), ok: t('fiche.annuler_enc'), danger: true });
    if (!oui) return;
    try { await metier.supprimerEncaissement(enc.id); await apres(t('fiche.annuler_enc_ok'), { listes: ['encaissements'], ecart: entier(enc.montantDzd) }); } catch (e) { erreur(e); }
  }

  async function annulerVente(v) {
    const oui = await ctx.confirmer(t('fiche.annuler_vente_confirmer', { libelle: v.libelle, montant: montant(v.prixDzd) }),
      { titre: t('fiche.annuler_vente'), ok: t('fiche.annuler_vente'), danger: true });
    if (!oui) return;
    try { await metier.supprimerVente(v.id); await apres(t('fiche.annuler_ok')); } catch (e) { erreur(e); }
  }

  /** Admin : corriger (prix, budget, durée, note) ou supprimer un sponsoring. */
  async function gererOperation(op) {
    const choix = await C.ouvrirModale({
      titre: op.libelle,
      contenu: [C.el('p', { class: 'modale-texte', text: t('fiche.gerer_op_texte', { montant: montant(op.prixDzd), statut: t(`statut.${op.statut}`) }) })],
      boutons: [
        { libelle: t('fiche.corriger_op'), variante: 'principal', valeur: 'corriger' },
        // Récapitulatif d'un sponsor ouvert (ope_so_…) : « Corriger » seulement (D20), jamais supprimé ici.
        estRecapSponsorOuvert(op) || (ctx.reglages?.verrouCompta && op.jourExecution < ctx.reglages.verrouCompta) ? null : { libelle: t('fiche.annuler_op'), variante: 'danger', valeur: 'supprimer' },
        { libelle: t('bouton.annuler'), variante: 'discret', valeur: null },
      ].filter(Boolean),
    });
    if (choix === 'corriger') await corrigerOperation(op);
    else if (choix === 'supprimer') await annulerOperation(op);
  }

  async function corrigerOperation(op) {
    const cPrix = C.champ({ nom: 'prix', libelle: t('sponso.prix'), requis: true, inputmode: 'decimal', valeur: String(entier(op.prixDzd)) });
    const cBudget = C.champ({ nom: 'budget', libelle: t('sponso.budget'), requis: true, inputmode: 'decimal', valeur: String(entier(op.budgetUsdCents) / 100).replace('.', ',') });
    const cDuree = C.champ({ nom: 'duree', libelle: t('sponso.duree'), requis: true, inputmode: 'numeric', valeur: String(entier(op.dureeJours) || 7) });
    const cNote = C.champ({ nom: 'note', libelle: t('fiche.note'), longueurMax: 500, valeur: op.note ?? '' });
    const lire = (v) => ({ prixDzd: saisieDzd(v.prix), budgetUsdCents: saisieUsd(v.budget), dureeJours: saisieEntier(v.duree) });
    // Anti-fautes (lot 28, D33) : budget TOTAL ÷ durée et avertissements non bloquants ; si le catalogue est illisible, on s'en passe.
    let offresRef = [];
    try { offresRef = (await (await import('../data/repo.js')).repos.offres.list({ limit: 200 })) ?? []; } catch { offresRef = []; }
    const { blocAntiFautes } = await import('./anti-fautes.js');
    const af = blocAntiFautes({
      offres: offresRef, estAdmin: ctx.estAdmin, tolerancePct: ctx.reglages?.antiFautes?.tolerancePct,
      lire: () => ({ ...lire({ prix: cPrix.lire(), budget: cBudget.lire(), duree: cDuree.lire() }), taux: Number.isFinite(op.tauxAchat) ? op.tauxAchat : null }),
      appliquer: (o) => {
        cPrix.ecrire(String(o.prixDzd)); cBudget.ecrire(String(o.budgetUsdCents / 100).replace('.', ',')); cDuree.ecrire(String(o.dureeJours));
        for (const c of [cPrix, cBudget, cDuree]) c.erreur(null);
      },
    });
    for (const c of [cPrix, cBudget, cDuree]) c.input.addEventListener('input', () => af.maj());
    const ok = await modaleSaisie({
      titre: t('fiche.corriger_op'), champs: [cPrix, cBudget, cDuree, { el: af.el, nom: '_anti_fautes', lire: () => null, erreur() {}, focus() {} }, cNote],
      contenu: [C.el('p', { class: 'modale-texte', text: t('fiche.corriger_op_aide') })],
      valider: (v) => {
        const x = lire(v);
        const e = [];
        if (!Number.isSafeInteger(x.prixDzd) || x.prixDzd < 0 || x.prixDzd > MAX_DZD) e.push({ champ: 'prix', code: 'montant_invalide' });
        if (!Number.isSafeInteger(x.budgetUsdCents) || x.budgetUsdCents < 0 || x.budgetUsdCents > MAX_USD_CENTS) e.push({ champ: 'budget', code: 'montant_invalide' });
        if (!Number.isSafeInteger(x.dureeJours) || x.dureeJours < 1 || x.dureeJours > 365) e.push({ champ: 'duree', code: 'valeur_inconnue' });
        return e;
      },
      onValider: async (v) => { await metier.modifierOperation(op.id, { ...lire(v), note: v.note ?? '' }); },
    });
    if (ok === true) await apres(t('commun.enregistre'));
  }

  async function annulerOperation(op) {
    if (ctx.estAdmin) {
      const oui = await ctx.confirmer(t('fiche.annuler_op_confirmer', { libelle: op.libelle, montant: montant(op.prixDzd) }),
        { titre: t('fiche.annuler_op'), ok: t('fiche.annuler_op'), danger: true });
      if (!oui) return;
      try { await metier.supprimerOperation(op.id); await apres(t('fiche.annuler_ok')); } catch (e) { erreur(e); }
      return;
    }
    // Équipe : le sponsoring passe « en problème » (il sort de la dette), avec un motif.
    const motif = C.champ({ nom: 'motif', libelle: t('fiche.annuler_motif'), requis: true, longueurMax: 200, aide: t('fiche.annuler_motif_aide') });
    const ok = await modaleSaisie({
      titre: t('fiche.annuler_op'), champs: [motif], ok: t('fiche.annuler_op'), danger: true,
      contenu: [C.el('p', { class: 'modale-texte', text: t('fiche.annuler_op_equipe', { libelle: op.libelle, montant: montant(op.prixDzd) }) })],
      onValider: async (v) => { await metier.changerStatut(op.id, 'probleme', { motif: v.motif }); },
    });
    if (ok === true) await apres(t('fiche.annuler_ok'));
  }

  // ---------------------------------------------------------------------------
  // Documents imprimables : reçu / facture d'une ligne, relevé de compte
  // ---------------------------------------------------------------------------
  async function ouvrirDocumentRecu(type, docId) {
    if (d.avertLecture) { ctx.toast(t('rb.avert_lecture'), 'erreur'); return; }   // D61 : pas de document imprimé avec un solde faux
    let x;
    try { x = await chargerDocuments(); } catch (e) { erreur(e); return; }
    const r = donneesRecu(type, docId, { ...x, reglages: ctx.reglages });
    if (!r) { ctx.toast(t('doc.introuvable'), 'erreur'); return; }
    const m = await import('./documents.js');
    m.ouvrirRecu(ctx, r);
  }

  async function ouvrirDocumentReleve() {
    if (d.avertLecture) { ctx.toast(t('rb.avert_lecture'), 'erreur'); return; }
    const du = C.champ({ nom: 'du', libelle: t('doc.releve_du'), type: 'date', valeur: '', aide: t('doc.releve_du_aide') });
    const au = C.champ({ nom: 'au', libelle: t('doc.releve_au'), type: 'date', valeur: ctx.today() });
    const ok = await modaleSaisie({
      titre: t('doc.releve_titre_modale', { client: d.client.nom }), champs: [du, au], ok: t('doc.releve_ouvrir'),
      contenu: [C.el('p', { class: 'modale-texte', text: t('doc.releve_aide') })],
      valider: (v) => {
        const e = [];
        if (v.du && !estJour(v.du)) e.push({ champ: 'du', code: 'date_invalide' });
        if (v.au && !estJour(v.au)) e.push({ champ: 'au', code: 'date_invalide' });
        if (v.du && v.au && estJour(v.du) && estJour(v.au) && v.du > v.au) e.push({ champ: 'au', code: 'date_invalide' });
        return e;
      },
      onValider: async () => true,
    });
    if (ok !== true) return;
    let x;
    try { x = await chargerDocuments(); } catch (e) { erreur(e); return; }
    const releve = releveClient(x,
      { du: du.lire() ?? null, au: au.lire() ?? null });
    const m = await import('./documents.js');
    m.ouvrirReleve(ctx, { client: d.client, releve, reglages: ctx.reglages });
  }

  /**
   * « Reçus et relevé » : une ligne par paiement, sponsoring ou vente (récents d'abord), bouton « Reçu ».
   * pages numérotées ; rien n'est lu tant que « Détails » n'est pas ouvert (`demarrer`).
   */
  function blocDocuments() {
    const TYPE = { encaissements: 'encaissement', operations: 'operation', ventes: 'vente' };
    const liste = listeCurseur({
      id: 'docs', etiquette: t('doc.bloc_titre'), vide: C.el('p', { class: 'texte-discret', text: t('doc.bloc_vide') }),
      paginateur: creerPaginateur({ comparer: comparerRecentsDabord, flux: [
        fx('encaissements'), fx('operations', { filtre: (o) => o.statut !== 'probleme' }), fx('ventes')] }),
      rendreLigne: (x) => {
        const type = TYPE[x.__col];
        const titre = type === 'encaissement' ? t('fiche.h_recu', { caisse: t(`caisse.${x.caisse}`) })
          : x.libelle || (type === 'vente' ? t('doc.vente') : t('doc.sponsoring'));
        const m = entier(type === 'encaissement' ? x.montantDzd : x.prixDzd);
        return C.ligneCliquable({
          id: `doc-${x.id}`, titre, detail: [formatDate(x.date), montant(m)].filter(Boolean).join(' · '),
          action: { libelle: t('doc.bouton_recu'), onClick: () => ouvrirDocumentRecu(type, x.id) },
        });
      },
    });
    return {
      demarrer: () => liste.demarrer(),
      noeuds: [
        C.el('h3', { class: 'carte-titre', text: t('doc.bloc_titre') }),
        C.el('p', { class: 'texte-discret', text: t('doc.bloc_aide') }),
        C.bouton({ libelle: t('doc.releve_bouton'), variante: 'secondaire', plein: true, id: 'btn-releve', onClick: ouvrirDocumentReleve }),
        liste.el,
      ],
    };
  }

  // ---------------------------------------------------------------------------
  // Sections (lot 16) : Sponsors, Paiements, Réclamations — lues à la première ouverture, pages numérotées
  // ---------------------------------------------------------------------------
  /** Boutons de période (Ce mois, 30 j, 90 j, Tout) ; `surChoix(p)` à chaque changement. */
  function filtrePeriode(prefixe, etat, surChoix) {
    const zone = C.el('div', { class: 'filtres', attrs: { role: 'group', 'aria-label': t('histo.periode') } });
    const dessiner = () => C.vider(zone).append(...PERIODES_HISTORIQUE.map((p) => {
      const b = C.bouton({ libelle: t(`histo.periode.${p}`), variante: etat.periode === p ? 'principal' : 'secondaire', plein: true, id: `${prefixe}-periode-${p}`,
        onClick: () => { etat.periode = p; dessiner(); surChoix(); } });
      b.setAttribute('aria-pressed', String(etat.periode === p));
      return b;
    }));
    dessiner();
    return zone;
  }

  /** Combine des prédicats de liste (les null sont ignorés) ; null si aucun. */
  const ensemble = (...predicats) => { const l = predicats.filter(Boolean); return l.length ? (x) => l.every((p) => p(x)) : null; };

  function filtreSelect(id, libelle, valeurs, lib, etat, cle, surChoix) {
    const ch_ = C.champ({ nom: cle, libelle, type: 'select', valeur: etat[cle], options: valeurs.map((v) => ({ valeur: v, libelle: lib(v) })) });
    ch_.input.id = id;
    ch_.input.firstElementChild.textContent = t('histo.tous');
    ch_.input.addEventListener('change', () => { etat[cle] = ch_.input.value; surChoix(); });
    return ch_.el;
  }

  /**
   * Section générique : filtres + liste à curseur recréée quand un filtre change. `creerListe()` → listeCurseur ;
   * `avant()` (facultatif) → nœud ou promesse de nœud affiché au-dessus (ex. total du serveur).
   */
  function section({ filtres, creerListe, avant }) {
    const zoneAvant = C.el('div', { class: 'pile' });
    const zoneListe = C.el('div', { class: 'pile' });
    let demarre = false;
    let numero = 0;
    const recharger = async () => {
      const n = ++numero;
      const l = creerListe();
      C.vider(zoneListe).append(l.el);
      if (avant) {
        C.vider(zoneAvant);
        Promise.resolve().then(avant).then((x) => { if (n === numero && x) C.vider(zoneAvant).append(x); }).catch(() => { /* total facultatif */ });
      }
      await l.demarrer();
    };
    return {
      el: C.el('div', { class: 'pile' }, ...filtres(() => { if (demarre) recharger(); }), zoneAvant, zoneListe),
      demarrer: () => { if (demarre) return; demarre = true; recharger(); },
    };
  }

  /** Détail d'un sponsoring (tap sur sa carte) : dates, montants, qui ; actions selon le rôle. */
  async function detailOperation(op) {
    const kv = (libelle, valeur) => (valeur ? C.el('div', { class: 'kv' }, C.el('dt', { text: libelle }), C.el('dd', { text: valeur })) : null);
    const c = campagne(op, ctx.today());
    const actions = actionsOperation(op);
    // Lot 23 : campagne(s) liée(s) (noms lus dans campagnesPub seulement s'il y a un lien ; sinon identifiants)
    const lienOp = lienDeOperation(op);
    let texteLien = '';
    if (lienOp) {
      const { comptes } = await chargerComptesCampagnes();
      texteLien = `${texteResume(resumeLien(op, comptes))} (${t(`campagnes.statut.${lienOp.statutLien}`)})`;
    }
    // D57 : « Demander la vérification » (sponsor lancé) — l'employé demande, seule l'assistante répond.
    const infoVer = infoOperation(op, { dates: c, compteId: lienOp?.compteId ?? null });
    const ver = infoVer ? await chargerVerification(op.id) : null;
    const pres = infoVer ? presentation(ctx, ver) : null;
    const ciblageLigne = ligneCiblage(ciblageRenseigne(op.ciblageAttendu) ? op.ciblageAttendu : d.client.ciblageAttendu);
    const peutResultats = telephoneValide(d.client);
    const peutLier = (op.plateforme === 'meta' || op.plateforme === 'tiktok') && (ctx.estAdmin || op.statut !== 'termine');
    const k = await C.ouvrirModale({
      titre: titreOperation(op),
      contenu: C.el('dl', { class: 'kv-liste' },
        kv(t('fsec.d_statut'), estEnPause(op) ? t('carte_res.etat.pause') : t(`statut.${op.statut}`)),
        kv(t('fsec.d_plateforme'), op.plateforme ? t(`plateforme.${op.plateforme}`) : ''),
        kv(t('cnom.type'), t('cnom.type_ferme')),
        kv(t('cnom.compte'), textePubSponsor(op, indexPub(), libellesComptePub())),
        kv(t('cnom.label'), op.campagne ? op.campagne : t('cnom.aucune')),
        pagesDe(d.client).length ? kv(t('page.label'), nomPageAffiche(d.client, op.pageId)) : null,
        kv(t('fsec.d_commande'), formatDate(op.date)),
        kv(t('fsec.d_lance'), c ? formatDate(c.debut) : ''),
        kv(t('fsec.d_fin'), c ? formatDate(c.dernierJour) : ''),
        kv(t('fsec.prix'), montant(entier(op.prixDzd))),
        kv(t('fsec.budget'), C.isoler(formatUsd(entier(op.budgetUsdCents)))),
        kv(t('fsec.duree'), t('fsec.jours_n', { n: entier(op.dureeJours) })),
        op.suite?.jours ? kv(t('prolonger.jours_ajoutes'), `+ ${t('fsec.jours_n', { n: op.suite.jours })} · ${formatDzd(op.suite.dzd)}`) : null,
        op.arret ? kv(t('arret.label'), `${t('arret.bandeau', { date: formatDate(jourDe(op.arret.le)) })} · ${t('arret.detail', { consomme: C.isoler(formatUsd(entier(op.budgetUsdCents))), prix: montant(entier(op.arret.prixAvantDzd)), budget: C.isoler(formatUsd(entier(op.arret.budgetAvantUsdCents))) })}`) : null,
        kv(t('fsec.d_execute'), op.executePar ? C.libelleExecutant(op.executePar) : ''),
        kv(t('fsec.d_verifie'), op.verifiePar ? C.libelleExecutant(op.verifiePar) : ''),
        kv(t('fsec.d_erreur'), op.erreur?.motif ?? ''),
        kv(t('campagnes.lie'), texteLien),
        kv(t('ciblage.titre'), ciblageLigne),
        ...(pres ? kvLignes(pres.lignes) : []),
        pres?.message ? kv(t('ver.label'), pres.message) : null,
        kv(t('fiche.note'), op.note ?? ''),
        peutResultats || op.statut === 'probleme' ? null : kv(t('res.bouton'), t('res.sans_numero'))),
      boutons: [
        op.statut !== 'probleme' ? { libelle: t('res.bouton'), variante: 'secondaire', valeur: 'resultats', desactive: !peutResultats, id: 'btn-envoyer-resultats' } : null,
        op.statut !== 'probleme' ? { libelle: t('doc.bouton_recu'), variante: 'secondaire', valeur: 'recu' } : null,
        peutProlonger(op) && !estRecapSponsorOuvert(op) ? { libelle: t('prolonger.bouton'), variante: 'principal', valeur: 'prolonger', id: 'btn-prolonger' } : null,
        peutPauser(op) && !estRecapSponsorOuvert(op) ? { libelle: t(estEnPause(op) ? 'pause.reprendre' : 'pause.bouton'), variante: 'secondaire', valeur: 'pause', id: 'btn-pause' } : null,
        pres ? { libelle: pres.libelleBouton, variante: 'principal', valeur: 'verification', id: 'btn-verification', desactive: !pres.peutDemander } : null,
        { libelle: t('ciblage.modifier'), variante: 'secondaire', valeur: 'ciblage', id: 'btn-ciblage-sponsor' },
        { libelle: t('cnom.modifier'), variante: 'secondaire', valeur: 'nomCampagne', id: 'btn-nom-campagne' },
        pagesDe(d.client).length ? { libelle: t('page.rattacher'), variante: 'secondaire', valeur: 'page', id: 'btn-rattacher-page' } : null,
        peutLier ? { libelle: t(lienOp ? 'campagnes.bouton_modifier' : 'campagnes.bouton'), variante: 'secondaire', valeur: 'lien' } : null,
        ...actions.map((a, i) => ({ libelle: a.libelle, variante: a.variante ?? 'secondaire', valeur: String(i) })),
        { libelle: t('bouton.fermer'), variante: 'discret', valeur: null },
      ].filter(Boolean),
    });
    if (k === 'prolonger') ctx.aller(`#/nouveau-sponsoring?client=${encodeURIComponent(d.client.id)}&prolonger=${encodeURIComponent(op.id)}`);
    else if (k === 'pause') await basculerPause(op);
    else if (k === 'recu') await ouvrirDocumentRecu('operation', op.id);
    else if (k === 'resultats') await envoyerResultats(ctx, { client: d.client, sponsorId: op.id, fin: c ? c.dernierJour : null });
    else if (k === 'lien') await confirmerLienOperation(op, lienOp);
    else if (k === 'verification') { if (await demanderUi(ctx, { sponsor: infoVer, client: d.client, ver, cibler: (cb) => metier.ciblerOperation(op.id, cb) })) await apres(); }
    else if (k === 'ciblage') await ciblerSponsor(op);
    else if (k === 'nomCampagne') await nommerCampagne(op);
    else if (k === 'page') await rattacherPage(op);
    else if (k !== null && k !== undefined) await actions[Number(k)]?.onClick();
  }

  /** Lot 11 : pause / reprise (date de fin et prix inchangés). */
  async function basculerPause(op) {
    const pause = !estEnPause(op);
    try {
      await metier.pauserOperation(op.id, pause);
      await republierSuivi(op.clientId);
      await apres(t(pause ? 'pause.ok' : 'pause.reprise_ok'));
    } catch (e) { erreur(e); }
  }

  /** Le client voit la pause tout de suite ; un échec n'annule rien (la publication automatique la rattrape). */
  async function republierSuivi(clientId) {
    try {
      const m = await import('../data/tracking.js');
      const lien = await m.lireLien(clientId);
      if (lien?.actif) await m.publier(clientId, lien);
    } catch (e) { console.warn('suivi client : publication après pause impossible', e?.code ?? e?.message ?? e); }
  }

  const titreOperation = (op) => (estProlongation(op) ? t('prolonger.ligne', { libelle: op.libelle ?? '' }) : op.libelle || t('doc.sponsoring'));

  /** D56 : ciblage attendu du sponsoring (facultatif), modifiable à tout moment ; n'écrit que ce champ. */
  async function ciblerSponsor(op) {
    const ok = await modifierCiblage({ titre: t('ciblage.titre_modif'), init: op.ciblageAttendu ?? d.client.ciblageAttendu ?? null,
      enregistrer: (cb) => metier.ciblerOperation(op.id, cb) });
    if (ok === true) await apres(t('ciblage.enregistre'));
  }

  /** D44 : nom de la campagne, modifiable à tout moment (même terminé) par l'équipe et l'admin ; ne touche à rien d'autre. */
  async function nommerCampagne(op) {
    const ok = await modifierNomCampagne({ actuel: op.campagne ?? '', enregistrer: (v) => metier.nommerCampagneOperation(op.id, v) });
    if (ok === true) await apres(t('cnom.ok'));
  }

  /** D45 : données de l'onglet « Par page » (tout l'historique du client, lu UNE fois, comme le relevé). */
  async function chargerParPage() {
    const x = await chargerDocuments();      // D59 : clients fusionnés compris
    return { client: d.client, operations: x.operations, sponsorsOuverts: x.sponsorsOuverts, lignes: x.lignesSo,
      encaissements: x.encaissements, remboursements: x.remboursements };
  }

  /** D45 : « Rattacher à une page » — n'écrit que `pageId` (+ journal) ; ancien historique « sans page » rattaché UN par un. */
  async function rattacherPage(op) {
    const ok = await rattacherAUnePage({ client: d.client, actuel: op.pageId ?? '', enregistrer: (p) => metier.rattacherPageOperation(op.id, p) });
    if (ok === true) await apres(t('page.rattacher_ok'));
  }

  /** D45 : affecte un paiement à une page (ou retire l'affectation) — n'écrit que `pageId`, aucun montant ne bouge. */
  async function affecterPaiement(e) {
    const ok = await affecterAUnePage({ client: d.client, actuel: e.pageId ?? '', enregistrer: (p) => metier.affecterEncaissementPage(e.id, p) });
    if (ok === true) await apres(t('page.affecter_ok'));
  }

  /** Lot 23 : « Confirmer le lien de la campagne » depuis la fiche d'un sponsoring existant (équipe et admin). */
  async function confirmerLienOperation(op, lienOp) {
    const lien = await ouvrirLienCampagne({
      clientNom: d.client.nom, aliases: d.client.aliasCampagnes ?? [], lienActuel: lienOp,
      sponsor: [d.client.nom, op.libelle].filter(Boolean).join(' — '),
    });
    if (!lien) return;
    const { resume: _resume, ...champsLien } = lien;
    try { await metier.lierCampagneOperation(op.id, champsLien); await apres(t('campagnes.lie_ok')); } catch (e) { erreur(e); }
  }

  /** Actions d'un sponsoring (menu ⋮ et détail) : admin « Gérer », équipe « Annuler » tant que possible. */
  function actionsOperation(op) {
    const arreter = peutArreter(op) ? [{ libelle: t('arret.bouton'), variante: 'danger', onClick: () => arreterSponsor(op) }] : [];
    if (ctx.estAdmin) return [{ libelle: t('fiche.gerer'), onClick: () => gererOperation(op) }, ...arreter,
      ...(op.arret && !estProlongation(op) ? [{ libelle: t('arret.annuler'), onClick: () => annulerArretSponsor(op) }] : [])];
    // Lot 11 : ni une prolongation ni un sponsor prolongé ne s'annulent par l'équipe (jours et prix seraient désaccordés).
    if (estProlongation(op) || op.suite?.jours > 0) return arreter;
    if (op.statut !== 'probleme' && op.statut !== 'termine') return [...arreter, { libelle: t('fiche.annuler'), variante: 'danger', onClick: () => annulerOperation(op) }];
    return [];
  }

  async function arreterSponsor(op) {
    try {
      if ((await demanderArret(ctx, { op, metier })) !== true) return;
      await republierSuivi(op.clientId);
      await apres(t('arret.ok'));
    } catch (e) { erreur(e); }
  }

  async function annulerArretSponsor(op) {
    if (!(await ctx.confirmer(t('arret.annuler_confirmer', { libelle: titreOperation(op) }), { titre: t('arret.annuler'), ok: t('arret.annuler') }))) return;
    try { await metier.annulerArret(op.id); await republierSuivi(op.clientId); await apres(t('arret.annuler_ok')); } catch (e) { erreur(e); }
  }

  function carteOperation(op) {
    const today = ctx.today();
    const etat = etatOperation(op, today);
    let bandeau = null;
    if (op.arret) bandeau = { texte: t('arret.bandeau', { date: formatDate(jourDe(op.arret.le)) }), ton: 'alerte' };
    else if (op.statut === 'probleme') bandeau = { texte: op.erreur?.motif || t('statut.probleme'), ton: 'danger' };
    else if (etat.clef === 'retard') bandeau = { texte: t('fsec.bandeau_cloturer'), ton: 'danger' };
    else if (op.statut === 'en_attente') bandeau = { texte: t('fsec.bandeau_lancer'), ton: 'alerte' };
    else if (op.executePar) bandeau = { texte: t('fiche.h_par', { membre: C.libelleExecutant(op.executePar) }), ton: 'neutre' };
    return carteResultat({
      id: `fsp-${op.id}`, etat, titre: titreOperation(op),
      statut: t(`statut.${op.statut}`), sousTitre: [op.plateforme ? t(`plateforme.${op.plateforme}`) : null, formatDate(op.date)].filter(Boolean).join(' · '),
      comptePub: textePubSponsor(op, indexPub(), libellesComptePub()), campagne: op.campagne || null, page: textePageCarte(d.client, op.pageId),
      chiffres: [
        { valeur: montant(entier(op.prixDzd)), libelle: t('fsec.prix') },
        { valeur: C.isoler(formatUsd(entier(op.budgetUsdCents))), libelle: t('fsec.budget') },
        { valeur: t('fsec.jours_n', { n: entier(op.dureeJours) + entier(op.suite?.jours) }), libelle: t('fsec.duree') },
      ],
      bandeau, onClick: () => detailOperation(op), menu: actionsOperation(op),
    });
  }

  function sectionSponsors() {
    const etat = { periode: 'tout', statut: '', page: '' };
    return section({
      filtres: (surChoix) => [filtrePeriode('fsp', etat, surChoix),
        filtreSelect('fsp-statut', t('histo.statut'), STATUTS, (x) => t(`statut.${x}`), etat, 'statut', surChoix),
        filtrePage({ client: d.client, etat, id: 'fsp-page', surChoix })],           // D45 : filtre « Page » (absent si le client n'a aucune page)
      creerListe: () => listeCurseur({
        id: 'fsp', etiquette: t('fsec.sponsors'), vide: C.el('p', { class: 'texte-discret', text: t('fsec.sponsors_vide') }),
        paginateur: creerPaginateur({ flux: fx('operations', { du: debutPeriode(etat.periode, ctx.today()),
          filtre: ensemble(etat.statut ? (o) => o.statut === etat.statut : null, predicatPage(d.client, etat.page)) }) }),
        rendreLigne: carteOperation,
      }),
    });
  }

  function sectionPaiements() {
    const etat = { periode: 'tout', page: '' };
    const avecPages = pagesDe(d.client).length > 0;
    return section({
      filtres: (surChoix) => [filtrePeriode('fpa', etat, surChoix), filtrePage({ client: d.client, etat, id: 'fpa-page', surChoix, paiement: true })],
      avant: async () => {
        const r = await ch.totalEncaisseClientFusion(id, d.sourcesIds ?? [], debutPeriode(etat.periode, ctx.today()));
        // Filtre « Page » : le total du serveur ne connaît pas les pages ; on ne l'affiche donc que pour « toutes les pages ».
        if (etat.page) return null;
        return C.grosChiffre({ id: 'fpa-total', libelle: t('fsec.paiements_total', { n: r.n }), valeur: formatDzd(r.montantDzd), ton: 'bon' });
      },
      creerListe: () => listeCurseur({
        id: 'fpa', etiquette: t('fsec.paiements'), vide: C.el('p', { class: 'texte-discret', text: t('fsec.paiements_vide') }),
        paginateur: creerPaginateur({ flux: fx('encaissements', { du: debutPeriode(etat.periode, ctx.today()), filtre: predicatPage(d.client, etat.page) }) }),
        rendreLigne: (e) => C.ligneCliquable({
          id: `fpa-${e.id}`, titre: t('fiche.h_recu', { caisse: t(`caisse.${e.caisse}`) }), ton: 'bon',
          // D45 : la page (ou « Non affecté ») est dans le détail ; toucher la ligne ouvre « Affecter à une page » (aucun montant ne bouge)
          detail: [formatDate(e.date), e.note || null, avecPages ? nomPageAffiche(d.client, e.pageId, t('page.non_affecte')) : null].filter(Boolean).join(' · '),
          badge: C.badge(variation(-entier(e.montantDzd)), 'bon'),
          onClick: avecPages ? () => affecterPaiement(e) : undefined,
          action: { libelle: t('doc.bouton_recu'), onClick: () => ouvrirDocumentRecu('encaissement', e.id) },
        }),
      }),
    });
  }

  function sectionReclamations() {
    const etat = { periode: 'tout', statut: '' };
    return section({
      filtres: (surChoix) => [filtrePeriode('frc', etat, surChoix),
        filtreSelect('frc-statut', t('histo.statut'), ['ouverte', 'resolue'], (x) => t(`fiche.reclamation.${x}`), etat, 'statut', surChoix)],
      creerListe: () => listeCurseur({
        id: 'recl', etiquette: t('fiche.reclamations'), vide: C.el('p', { class: 'texte-discret', text: t('fiche.reclamations_aucune') }),
        paginateur: creerPaginateur({ flux: fx('reclamations', { du: debutPeriode(etat.periode, ctx.today()),
          filtre: etat.statut ? (r) => (r.statut ?? 'ouverte') === etat.statut : null }) }),
        rendreLigne: (r) => C.ligneCliquable({ id: `frc-${r.id}`, titre: r.motif,
          detail: [formatDate(r.date), t(`fiche.reclamation.${r.statut}`), r.resolution || null].filter(Boolean).join(' · '),
          ton: r.statut === 'ouverte' ? 'alerte' : undefined }),
      }),
    });
  }

  /** Les 3 chiffres du client (serveur) ; « — » si le calcul échoue (ex. index pas encore publié). */
  function blocStats(vivantsSo) {
    const tuile = (k, libelle) => C.grosChiffre({ id: `fiche-${k}`, libelle, valeur: '…' });
    const tuiles = { total: tuile('total', t('fsec.stat_total')), sponsors: tuile('nb-sponsors', t('fsec.stat_sponsors')), recl: tuile('nb-recl', t('fsec.stat_recl')) };
    const ecrire = (tuile_, valeur, detail) => {
      const v = tuile_.querySelector('.chiffre-valeur'); if (v) v.textContent = valeur;
      if (detail) tuile_.append(C.el('span', { class: 'chiffre-detail', text: detail }));
    };
    ch.statsClientServeur(id, d.sourcesIds ?? []).then((st) => {
      ecrire(tuiles.total, formatDzd(st.totalDzd));
      ecrire(tuiles.sponsors, String(st.nbSponsors), vivantsSo ? t('fsec.stat_ouverts', { n: vivantsSo }) : null);
      ecrire(tuiles.recl, String(st.nbReclamations));
      if (st.nbReclamations > 0) tuiles.recl.classList.add('ton-alerte');
    }).catch(() => { for (const x of Object.values(tuiles)) ecrire(x, '—'); });
    return C.el('div', { class: 'fiche-stats', id: 'fiche-stats' }, tuiles.total, tuiles.sponsors, tuiles.recl);
  }

  // ---------------------------------------------------------------------------
  // Détails : solde d'ouverture, archivage
  // ---------------------------------------------------------------------------
  async function defusionner() {
    if (!(await ctx.confirmer(t('fusion.defusionner_confirmer', { nom: d.client.nom }), { titre: t('fusion.defusionner'), ok: t('fusion.defusionner') }))) return;
    try { await metier.defusionnerClient(d.client.id); await apres(t('fusion.defusionne_ok')); } catch (e) { erreur(e); }
  }
  async function corrigerOuverture() {
    const c = d.client;
    const m = C.champ({ nom: 'montant', libelle: t('fiche.ouverture_montant'), requis: true, inputmode: 'text', aide: t('fiche.ouverture_aide'),
      valeur: String(entier(c.soldeOuvertureDzd)) });
    const ok = await modaleSaisie({
      titre: t('fiche.ouverture_titre'), champs: [m],
      valider: (v) => {
        const x = lireDzd(String(v.montant ?? ''), { negatif: true });
        if (v.montant !== null && x === null) return [{ champ: 'montant', code: 'montant_invalide' }];
        if (x !== null && Math.abs(x) > MAX_DZD) return [{ champ: 'montant', code: 'trop_grand' }];
        return [];
      },
      onValider: async (v) => { await metier.corrigerSoldeOuverture(c.id, lireDzd(String(v.montant), { negatif: true })); },
    });
    if (ok === true) await apres(t('commun.enregistre'));
  }

  async function basculerArchive() {
    const c = d.client;
    const archiver = !c.archive;
    const dette = entier(c.soldeDzd);
    const vivants = (d.sponsorsOuverts ?? []).filter((x) => estVivant(x)).length;
    const texte = [archiver
      ? (dette > 0 ? t('fiche.archiver_confirmer_dette', { montant: montant(dette) }) : t('fiche.archiver_confirmer'))
      : t('fiche.reactiver_confirmer'),
    archiver && vivants > 0 ? t('so.archiver_vivants', { n: vivants }) : null].filter(Boolean).join(' ');
    if (!(await ctx.confirmer(texte, { titre: archiver ? t('fiche.archiver') : t('fiche.reactiver'), ok: archiver ? t('fiche.archiver') : t('fiche.reactiver'), danger: archiver }))) return;
    try { await metier.modifierClient(c.id, { archive: archiver }); await apres(archiver ? t('fiche.archiver_ok') : t('clients.reactive_ok')); } catch (e) { erreur(e); }
  }

  // ---------------------------------------------------------------------------
  // Affichage
  // ---------------------------------------------------------------------------
  function monter() {
    const { client } = d;
    const sponsorsOuverts = d.sponsorsOuverts ?? [];
    if (!client) {
      C.vider(conteneur).append(C.titreEcran(t('ecran.fiche_client'), { retour: '#/clients' }),
        C.etatVide({ titre: t('fiche.introuvable'), icone: 'info', action: { libelle: t('fiche.retour_liste'), lien: '#/clients' } }));
      return;
    }
    const today = ctx.today();
    const solde = entier(client.soldeDzd);
    const jours = ancienneteJours(client, today);

    // -- Solde en gros --------------------------------------------------------
    const detailsSolde = [];
    if (solde > 0 && jours !== null) detailsSolde.push(t('fiche.dette_depuis', { jours, tranche: libelleTranche(tranche(jours)) }));
    if (client.promesse?.date) {
      detailsSolde.push(t(client.promesse.date < today ? 'fiche.promesse_depassee' : 'fiche.promesse_detail',
        { montant: montant(entier(client.promesse.montantDzd)), date: formatDate(client.promesse.date) }));
    }
    if (client.creditMaxDzd > 0 && solde > client.creditMaxDzd) detailsSolde.push(t('fiche.plafond_depasse', { plafond: montant(client.creditMaxDzd) }));
    const chiffre = C.grosChiffre({
      id: 'fiche-solde', large: true,
      libelle: solde > 0 ? t('fiche.solde_doit') : solde < 0 ? t('fiche.solde_avance') : t('fiche.solde_zero'),
      valeur: formatDzd(Math.abs(solde)),
      detail: detailsSolde.join(' · ') || undefined,
      ton: solde > 0 ? (jours !== null && jours > 30 ? 'danger' : 'alerte') : solde < 0 ? 'bon' : 'neutre',
    });
    // Écart entre le solde enregistré et le recalcul : vérifiable seulement quand tout l'historique est lu
    // (petits clients : dès l'ouverture). Réglages › Contrôle recalcule tous les soldes.
    const zoneEcart = C.el('div', {});
    const majEcart = () => {
      C.vider(zoneEcart);
      if (d.avertLecture) { zoneEcart.append(C.el('p', { class: 'texte-erreur', id: 'fiche-avert-lecture', attrs: { role: 'alert' }, text: t('rb.avert_lecture') })); return; }
      if (!toutLu() || (d.sourcesIds ?? []).length) return;          // D59 : solde cumulé de plusieurs fiches : pas de comparaison avec un seul historique
      const calcul = soldeClient(client, lus('operations'), lus('ventes'), lus('encaissements'), d.lignesOuvertes ?? [], d.remboursements ?? []);
      if (calcul !== solde) zoneEcart.append(C.el('p', { class: 'texte-discret', id: 'fiche-ecart', text: t('fiche.ecart_solde', { stocke: montant(solde), calcule: montant(calcul) }) }));
    };

    // -- Suivi client (lot 19) : lien public en lecture seule, republié à l'ouverture (15 min au plus) -------
    const suivi = blocSuiviClient(ctx, { client, base: { client, sponsorsOuverts, lignesSo: d.lignesSo ?? [] } });

    // -- Boutons --------------------------------------------------------------
    const actions = [
      C.bouton({ libelle: t('fiche.encaisser'), icone: 'argent', taille: 'geant', plein: true, id: 'btn-encaisser', onClick: encaisser }),
      C.lienBouton({ libelle: t('bouton.nouveau_sponsoring'), lien: lienSponsoring(client.id), icone: 'plus', taille: 'geant', variante: 'secondaire', plein: true, id: 'btn-sponsoring' }),
      C.boutonsContact(client, { id: 'fiche-contacts' }),
      C.el('div', { class: 'actions-grille' },
        solde > 0 ? C.bouton({ libelle: t('bouton.relancer'), variante: 'secondaire', plein: true, id: 'btn-relancer',
          onClick: async () => { if (await relancerClient(ctx, client, metier)) await charger({}); } }) : null,
        C.bouton({ libelle: t('fiche.promesse_bouton'), variante: 'secondaire', plein: true, id: 'btn-promesse', onClick: promesse }),
        C.bouton({ libelle: t('fiche.vente_bouton'), variante: 'secondaire', plein: true, id: 'btn-vente', onClick: vendre }),
        C.bouton({ libelle: t('fiche.modifier'), variante: 'secondaire', plein: true, id: 'btn-modifier', onClick: modifier }),
        // D51/D61 : « Rendre l'avance » — admin et équipe, seulement si le client est en avance (solde < 0)
        // D59 : fiche fusionnée → l'avance vient aussi des clients absorbés (somme des avances de chacun)
        (d.sources?.length ? avanceFusionDzd([{ id: client.id, soldeDzd: client.soldePropreDzd ?? client.soldeDzd }, ...d.sources]) : avanceDisponibleDzd(client)) > 0
          ? C.bouton({ libelle: t('rb.bouton'), variante: 'secondaire', plein: true, id: 'btn-rendre-avance', onClick: () => rendreAvance(ctx, { client, apres, sources: d.sources ?? [] }) }) : null,
        suivi.bouton),
      suivi.zone,
    ];

    // -- Sponsors ouverts (D20) -----------------------------------------------
    const vivantsSo = sponsorsOuverts.filter((x) => estVivant(x)).sort((a, b) => (a.debut < b.debut ? 1 : -1));
    const estimeesParSo = new Map();
    for (const l of d.lignesSo ?? []) if (l.statut === 'estime') estimeesParSo.set(l.sponsorId, (estimeesParSo.get(l.sponsorId) ?? 0) + 1);
    const boutonOuvert = client.archive ? null
      : C.lienBouton({ libelle: t('so.nouveau'), lien: lienNouveauOuvert(client.id), icone: 'plus', variante: 'secondaire', plein: true, id: 'btn-nouveau-ouvert' });
    const carteOuverts = !vivantsSo.length ? boutonOuvert : C.carte({
      id: 'fiche-ouverts', titre: t('so.titre_fiche'),
      enfants: [
        C.liste(vivantsSo.map((x) => carteSponsorOuvert(x, { today, aConfirmer: estimeesParSo.get(x.id) ?? 0, titre: t(`sponso.plateforme.${x.plateforme}`), id: `so-${x.id}`, indexPub: indexPub(), page: textePageCarte(client, x.pageId) })),
          { etiquette: t('so.titre_fiche') }),
        boutonOuvert,
      ].filter(Boolean),
    });

    // -- Coordonnées ----------------------------------------------------------
    const kv = (libelle, valeur) => C.el('div', { class: 'kv' }, C.el('dt', { text: libelle }), C.el('dd', { text: valeur }));
    const coordonnees = C.carte({
      id: 'fiche-coordonnees', titre: t('fiche.coordonnees'),
      enfants: [C.el('dl', { class: 'kv-liste' },
        kv(t('clients.champ_tel'), client.telephone ? C.isoler(client.telephone) : '—'),
        kv(t('fiche.instagram'), client.instagram ? `@${client.instagram}` : '—'),
        kv(t('clients.champ_type'), client.studio ? t('clients.type_studio') : t('clients.type_normal')),
        client.creditMaxDzd > 0 ? kv(t('fiche.plafond'), montant(client.creditMaxDzd)) : null,
        client.aliasCampagnes?.length ? kv(t('campagnes.alias_fiche'), client.aliasCampagnes.join(' · ')) : null,
        ciblageRenseigne(client.ciblageAttendu) ? kv(t('ciblage.titre'), ligneCiblage(client.ciblageAttendu)) : null,   // D56 : une ligne
        client.notes ? kv(t('fiche.notes'), client.notes) : null)],
    });

    // -- Pages et plateformes (D38) : section pliable, tout facultatif ; équipe et admin -------------------------
    const pagesPlateformes = blocPagesPlateformes({ client, metier, ctx, apres, erreur });

    // -- Historique (pages numérotées, plus récent d'abord) --------------------
    const soParId = new Map(sponsorsOuverts.map((x) => [x.id, x]));
    let soldes = [];
    const ligneDe = (x) => (x.__col === 'fixe' ? x.ligne : ligneHistorique(x, x.__col));
    // Mois clôturé : ses écritures ne s'annulent plus (la contre-passation passe par Argent › Clôture du mois).
    const clos = (e, jour = e.date) => !!e.inverseDe || (!!ctx.reglages?.verrouCompta && !!jour && jour < ctx.reglages.verrouCompta);
    const debit = (n) => (n < 0 ? variation(n) : `+${montant(n)}`);
    const rendreLigne = (x, i) => {
      const l = soldes[i] ?? ligneDe(x);
      const detailSolde = t('fiche.h_solde', { solde: montant(l.soldeDzd) });
      const date = l.date ? formatDate(l.date) : '';
      if (l.type === 'ouverture') {
        return C.ligneCliquable({ id: 'h-ouverture', titre: t('fiche.h_ouverture'), detail: detailSolde,
          badge: C.badge(variation(l.debitDzd ? l.debitDzd : -l.creditDzd), l.debitDzd ? 'alerte' : 'bon') });
      }
      if (l.type === 'operation') {
        const op = x;
        const peutAnnuler = !op.inverseDe && (ctx.estAdmin || (!clos(op, op.jourExecution) && !estProlongation(op) && !(op.suite?.jours > 0)
          && op.statut !== 'probleme' && op.statut !== 'termine')); // même règle que actionsOperation
        return C.ligneCliquable({
          id: `h-${op.id}`, titre: l.libelle, ton: op.statut === 'probleme' ? 'danger' : undefined,
          detail: [date, t(`statut.${l.statut}`), op.executePar ? t('fiche.h_par', { membre: C.libelleExecutant(op.executePar) }) : null, detailSolde].filter(Boolean).join(' · '),
          badge: C.badge(debit(l.debitDzd), l.debitDzd ? 'alerte' : 'neutre'),
          action: !peutAnnuler ? undefined : ctx.estAdmin
            ? { libelle: t('fiche.gerer'), onClick: () => gererOperation(op) }
            : { libelle: t('fiche.annuler'), onClick: () => annulerOperation(op) },
        });
      }
      if (l.type === 'sponsor_ouvert') {
        const so = soParId.get(l.ref.id);
        return C.ligneCliquable({
          id: `h-${l.ref.id}`, ton: 'info', lien: lienSponsorOuvert(l.ref.id),
          titre: t('so.h_titre', { plateforme: so ? t(`sponso.plateforme.${so.plateforme}`) : '', du: formatDate(l.du) }),
          detail: [t('so.h_detail', { n: l.n, estimes: l.nbEstimes, au: formatDate(l.au) }), detailSolde].filter(Boolean).join(' · '),
          badge: C.badge(`+${montant(l.debitDzd)}`, 'alerte'),
        });
      }
      if (l.type === 'vente') {
        const v = x;
        return C.ligneCliquable({
          id: `h-${v.id}`, titre: `${t(`fiche.vente_type.${v.type}`)} — ${l.libelle}`,
          detail: [date, detailSolde].filter(Boolean).join(' · '), badge: C.badge(debit(l.debitDzd), 'alerte'),
          action: ctx.estAdmin && !clos(v) ? { libelle: t('fiche.annuler'), onClick: () => annulerVente(v) } : undefined,
        });
      }
      if (l.type === 'remboursement' || l.type === 'remboursement_annule') {
        const r = x;
        const annule = estAnnule(r, d.remboursements);
        return C.ligneCliquable({
          id: `h-${r.id}`, titre: t(l.type === 'remboursement' ? 'rb.h_titre' : 'rb.h_annule_titre', { caisse: t(`caisse.${r.caisse}`) }),
          ton: l.type === 'remboursement' ? 'alerte' : 'neutre',
          detail: [date, l.libelle || null, annule ? t('rb.h_annule_badge') : null, detailSolde].filter(Boolean).join(' · '),
          badge: C.badge(variation(l.debitDzd ? l.debitDzd : -l.creditDzd), l.debitDzd ? 'alerte' : 'bon'),
          action: ctx.estAdmin && l.type === 'remboursement' && !annule && !clos(r)
            ? { libelle: t('rb.annuler'), onClick: () => annulerUnRemboursement(ctx, { remboursement: r, apres: apres }) } : undefined,
        });
      }
      const e = x;
      return C.ligneCliquable({
        id: `h-${e.id}`, titre: t('fiche.h_recu', { caisse: t(`caisse.${e.caisse}`) }), ton: 'bon',
        detail: [date, l.libelle || null, detailSolde].filter(Boolean).join(' · '), badge: C.badge(variation(-l.creditDzd), 'bon'),
        action: ctx.estAdmin && !clos(e) ? { libelle: t('fiche.annuler'), onClick: () => annulerEncaissement(e) } : undefined,
      });
    };

    // -- Offres du client (sur TOUS ses sponsorings : immédiat si tout est déjà lu, sinon au clic) --------
    const zoneOffres = C.el('div', { class: 'pile' });
    const dessinerOffres = (operations) => {
      const parOffre = new Map();
      for (const o of operations) {
        if (o.statut === 'probleme') continue;
        const cle = o.offreId ?? `perso:${o.libelle}`;
        const x = parOffre.get(cle) ?? { libelle: o.libelle, n: 0, total: 0, dernier: '' };
        x.n += 1; x.total += entier(o.prixDzd); if (o.date > x.dernier) x.dernier = o.date;
        parOffre.set(cle, x);
      }
      C.vider(zoneOffres).append(C.liste([...parOffre.values()].sort((a, b) => (a.dernier < b.dernier ? 1 : -1)).map((x) => C.ligneCliquable({
        titre: x.libelle, detail: t('fiche.offre_detail', { n: x.n, total: montant(x.total), date: formatDate(x.dernier) }) })),
      { etiquette: t('fiche.offres'), vide: C.etatVide({ titre: t('fiche.offres_vide'), icone: 'vide' }) }));
    };
    const majOffres = () => {
      if (d.flux.operations.fini) { dessinerOffres(lus('operations')); return; }
      if (zoneOffres.childElementCount) return;
      zoneOffres.append(C.bouton({ libelle: t('fiche.offres_voir'), variante: 'secondaire', plein: true, id: 'btn-offres-voir',
        onClick: async () => { try { dessinerOffres((await chargerTout()).operations); } catch (e) { erreur(e); } } }));
    };

    const listeHisto = listeCurseur({
      id: 'histo-fiche', paginateur: d.paginateur, etiquette: t('fiche.historique'),
      vide: C.etatVide({ titre: t('fiche.historique_vide'), icone: 'vide' }),
      avantDessin: (items) => { soldes = soldesDepuisFin(items.map(ligneDe), solde); },
      rendreLigne,
      apresDessin: () => { majEcart(); majOffres(); },
    });
    const historique = C.carte({
      id: 'fiche-historique', titre: t('fiche.historique'), sousTitre: t('fiche.historique_aide'), enfants: [listeHisto.el],
    });
    const offres = C.carte({ id: 'fiche-offres', titre: t('fiche.offres'), enfants: [zoneOffres] });
    const ecart = zoneEcart;

    // -- Détails (repliés ; reçus et réclamations lus seulement à l'ouverture) --
    const docs = blocDocuments();
    const details = C.blocDetails(t('commun.details'), [
      ...docs.noeuds,
      C.el('dl', { class: 'kv-liste' }, kv(t('fiche.ouverture'), montant(entier(client.soldeOuvertureDzd)))),
      ctx.estAdmin
        ? C.bouton({ libelle: t('fiche.ouverture_bouton'), variante: 'secondaire', plein: true, id: 'btn-ouverture', onClick: corrigerOuverture })
        : C.el('p', { class: 'texte-discret', text: t('fiche.ouverture_admin') }),
      client.promesse ? C.bouton({ libelle: t('fiche.promesse_effacer'), variante: 'secondaire', plein: true, id: 'btn-promesse-effacer', onClick: effacerPromesse }) : null,
      client.fusionneDans ? null : C.bouton({ libelle: client.archive ? t('fiche.reactiver') : t('fiche.archiver'), variante: client.archive ? 'secondaire' : 'danger', plein: true, id: 'btn-archiver', onClick: basculerArchive }),
    ].filter(Boolean));

    // -- D59 : fusion de doublons (rien n'est réécrit) : bandeau sur un client fusionné, ligne sur la cible --------------
    const banniereFusion = client.fusionneDans
      ? C.carte({ id: 'fiche-fusion', titre: t('fusion.fiche_titre'), enfants: [
        C.el('p', { class: 'texte-discret', text: t('fusion.fiche_texte') }),
        C.lienBouton({ libelle: t('fusion.fiche_ouvrir'), lien: lienFiche(client.fusionneDans), variante: 'secondaire', plein: true, id: 'btn-fusion-ouvrir' }),
        ctx.estAdmin ? C.bouton({ libelle: t('fusion.defusionner'), variante: 'secondaire', plein: true, id: 'btn-defusionner', onClick: defusionner }) : null,
      ].filter(Boolean) })
      : ((d.sources ?? []).length
        ? C.el('p', { class: 'texte-discret', id: 'fiche-fusionnes', text: t('fusion.fiche_regroupe', { noms: (d.sources ?? []).map((x) => x.nom).join(', ') }) })
        : null);
    details.addEventListener('toggle', () => { if (details.open) docs.demarrer(); });

    // -- Onglets (lot 16) : Résumé | Sponsors | Paiements | Réclamations — une section n'est lue qu'à sa 1re ouverture --
    const sections = {
      resume: { el: C.el('div', { class: 'pile' }, historique, offres, coordonnees, pagesPlateformes), demarrer: () => {} },
      sponsors: sectionSponsors(), paiements: sectionPaiements(),
      // D45 : onglet « Par page » (seulement si la fiche du client a au moins une page) — lu à la 1re ouverture
      ...(pagesDe(client).length ? { parpage: sectionParPage({ ctx, charger: chargerParPage }) } : {}),
      reclamations: sectionReclamations(),
      // D43 : relances tracées (lues à la 1re ouverture de l'onglet, une seule lecture bornée à 100)
      relances: sectionRelancesClient(ctx, { clientId: id, client, sourcesIds: d.sourcesIds ?? [] }),
    };
    const panneaux = {};
    const boutonsOnglets = {};
    const choisir = (k) => {
      ongletActif = k;
      for (const [cle, b] of Object.entries(boutonsOnglets)) {
        const oui = cle === k;
        b.className = b.className.replace(/btn-(principal|secondaire)/, oui ? 'btn-principal' : 'btn-secondaire');
        b.setAttribute('aria-selected', String(oui));
        b.tabIndex = oui ? 0 : -1;
        panneaux[cle].hidden = !oui;
      }
      sections[k].demarrer();
    };
    const ordre = Object.keys(sections);
    const onglets = C.el('div', { class: 'fiche-onglets', attrs: { role: 'tablist', 'aria-label': t('fsec.onglets') } },
      ordre.map((k) => {
        const b = C.bouton({ libelle: t(`fsec.onglet.${k}`), variante: 'secondaire', plein: true, id: `onglet-${k}`, onClick: () => choisir(k) });
        b.setAttribute('role', 'tab');
        b.setAttribute('aria-controls', `section-${k}`);
        b.addEventListener('keydown', (ev) => {
          const pas = { ArrowRight: 1, ArrowLeft: -1 }[ev.key];
          if (!pas) return;
          const sensRtl = document.documentElement.dir === 'rtl' ? -1 : 1;
          const suivant = ordre[(ordre.indexOf(k) + pas * sensRtl + ordre.length) % ordre.length];
          choisir(suivant); boutonsOnglets[suivant].focus(); ev.preventDefault();
        });
        boutonsOnglets[k] = b;
        return b;
      }));
    for (const k of ordre) {
      panneaux[k] = C.el('section', { class: 'fiche-section pile', id: `section-${k}`, attrs: { role: 'tabpanel', 'aria-labelledby': `onglet-${k}` } }, sections[k].el);
    }

    C.vider(conteneur).append(...[
      C.titreEcran(t('ecran.fiche_client'), {
        retour: '#/clients',
        sousTitre: [client.nom, client.archive ? t('clients.archive_badge') : null, client.studio ? t('clients.studio') : null, client.telephone ? C.isoler(client.telephone) : null].filter(Boolean).join(' · '),
      }),
      banniereFusion,
      // PC : résumé et actions à gauche, onglets à droite ; sur téléphone ces enveloppes sont transparentes (display: contents).
      C.el('div', { class: 'fiche-resume' }, ...[chiffre, blocStats(vivantsSo.length), ecart, ...(client.fusionneDans ? [] : [...actions, carteOuverts])].filter(Boolean)),
      C.el('div', { class: 'fiche-detail' }, ...[onglets, ...ordre.map((k) => panneaux[k]), details].filter(Boolean)),
    ].filter(Boolean));
    choisir(sections[ongletActif] ? ongletActif : 'resume');
    suivi.demarrerAuto();
  }

  await charger();
  return () => { actif = false; };
}

export const rendre = afficher;
