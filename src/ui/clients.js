// =============================================================================
// src/ui/clients.js — Écran 2 « Clients ».
//
// Route #/clients (ctx.route.params.filtre = 'dettes' | 'studio' | 'tous' | 'renouveler' | 'ouverts', params.vue = 'offres' | 'confirmer').
//   - filtre « Ouverts » / vue « confirmer » : sponsors ouverts vivants et jours à confirmer (clients-ouverts.js, D20) ;
//   - gros bouton « + Client » : ajout rapide (nom, téléphone, studio) → ouvre la fiche ;
//   - recherche (nom, téléphone, Instagram), filtres Tous | Dettes | Studio | À renouveler, tri, archivés ;
//   - filtre « À renouveler » (core/operations.campagnesARenouveler) : campagnes qui finissent dans ≤ 2 jours ou
//     finies depuis ≤ 7 jours, bouton « Renouveler » → « Nouveau sponsoring » pré-rempli ;
//   - filtre Dettes : « À relancer » (core/debts.clientsARelancer) avec tranche, message WhatsApp
//     et « noté relancé » ; le reste de la dette dessous ;
//   - archivage : un client archivé disparaît de la liste (case « Archivés » pour le retrouver ;
//     bouton « Réactiver ») ;
//   - « Offres » (catalogue) : sous-écran #/clients?vue=offres (clients-offres.js).
// Données (lot 15) : filtres Tous / Studio sans recherche → lecture PAGE PAR PAGE (data/chargements.fluxClients,
// 8 fiches lues à l'ouverture, 7 de plus au clic ; nombre compté par le serveur). Filtre Dettes → seulement les
// clients qui doivent (chargerClientsNonSoldes). Recherche, « À renouveler », « Ouverts » → liste complète des
// clients lue une fois au premier besoin (la recherche par nom se fait en mémoire). Affichage toujours en pages numérotées.
// Lot 16 : chaque ligne affichée montre « Dépensé · sponsors · réclamations » (count()/sum() du serveur, statsClientServeur).
// Écritures : data/metier (creerClient, modifierClient, noterRelance).
// =============================================================================
import * as C from './composants.js';
import { t } from '../i18n/index.js';
import { entier, formatDzd } from '../core/money.js';
import { normaliser, numeroCherche } from '../core/text.js';
import { clientsARelancer, resteAEncaisser } from '../core/debts.js';
import { campagnesARenouveler } from '../core/operations.js';
import { validerClient } from '../core/validation.js';
import { nomsProches } from '../core/saisie-rapide.js';
import { creerPaginateur, creerFlux, pagesMemoire } from '../core/pagination-curseur.js';
import { listeCurseur } from './pagination.js';
import { appliquerFusions } from '../core/fusion-clients.js';
import {
  modaleSaisie, badgeSolde, libelleTranche, tonTranche, relancerClient, lienFiche, lienRenouveler,
} from './clients-commun.js';
import { feter } from './fete.js';

const FILTRES = ['tous', 'dettes', 'studio', 'renouveler', 'ouverts'];
const TRIS = ['nom', 'solde', 'anciennete'];

export async function afficher(conteneur, ctx) {
  if (ctx.route?.params?.vue === 'offres') {
    const m = await import('./clients-offres.js');
    return m.afficher(conteneur, ctx);
  }
  if (ctx.route?.params?.vue === 'nos-comptes') return (await import('./clients-nos-comptes.js')).afficher(conteneur, ctx);
  if (ctx.route?.params?.vue === 'confirmer') {
    const m = await import('./clients-ouverts.js');
    return m.afficherConfirmer(conteneur, ctx);
  }
  if (ctx.route?.params?.vue === 'historique') {
    const m = await import('./historique.js');
    return m.afficher(conteneur, ctx);
  }
  if (ctx.route?.params?.vue === 'rentables') {
    const m = await import('./clients-rentables.js');
    return m.afficher(conteneur, ctx);
  }
  if (ctx.route?.params?.vue === 'doublons') return (await import('./clients-doublons.js')).afficher(conteneur, ctx);
  if (ctx.route?.params?.vue === 'studio') return (await import('./clients-studio.js')).afficher(conteneur, ctx);
  let actif = true;
  const etat = {
    stats: new Map(),
    clients: null, dettes: null, ch: null, metier: null, liste: null, numero: 0,
    filtre: FILTRES.includes(ctx.route?.params?.filtre) ? ctx.route.params.filtre : 'tous',
    tri: null, recherche: '', archives: false, operations: null, ouverts: null, vueOuverts: null, filtreOuverts: { clientId: '', page: '' },
  };

  const charger = async () => {
    if (!actif) return;
    C.vider(conteneur).append(entete(), C.chargement());
    try {
      const [ch, metier] = await Promise.all([import('../data/chargements.js'), import('../data/metier.js')]);
      etat.metier = metier;
      etat.ch = ch;
      if (!actif) return;
      monter();
    } catch (e) {
      if (!actif) return;
      C.vider(conteneur).append(entete(), C.erreurLisible(e, { reessayer: charger }));
    }
  };

  /** Liste complète des clients (recherche, À renouveler, Ouverts) : lue une seule fois, au premier besoin. */
  async function chargerTousClients() {
    if (!etat.clients) etat.clients = (await etat.ch.chargerClients()).clients;
    return etat.clients;
  }
  /** Clients qui doivent (filtre Dettes, « À relancer ») : lus une fois au premier besoin. */
  async function chargerDettes() {
    if (etat.clients) return etat.clients;
    if (!etat.dettes) etat.dettes = (await etat.ch.chargerClientsNonSoldes()).clients;
    return etat.dettes;
  }

  /** Les sponsorings du filtre « À renouveler » ne sont lus qu'au premier besoin. */
  async function chargerRenouvellements() {
    if (etat.operations) return;
    try {
      const { chargerARenouveler } = await import('../data/chargements.js');
      etat.operations = (await chargerARenouveler(ctx.today())).operations;
    } catch (e) {
      ctx.toast(C.messageErreur(e), 'erreur');
      etat.operations = [];
    }
  }

  /** Les sponsors ouverts du filtre « Ouverts » ne sont lus qu'au premier besoin (D20). */
  async function chargerOuverts() {
    if (etat.ouverts) return;
    try {
      const [{ chargerSponsorsOuverts }, vue] = await Promise.all([import('../data/chargements.js'), import('./clients-ouverts.js')]);
      etat.vueOuverts = vue;
      etat.ouverts = await chargerSponsorsOuverts();
    } catch (e) {
      ctx.toast(C.messageErreur(e), 'erreur');
      etat.ouverts = { sponsorsOuverts: [], lignesSo: [], clients: etat.clients ?? [] };
    }
  }

  function entete() {
    return C.titreEcran(t('ecran.clients'), {
      actions: [
        C.lienBouton({ libelle: t('clients.studio_bouton'), lien: '#/clients?vue=studio', variante: 'secondaire', id: 'btn-studio' }),
        C.lienBouton({ libelle: t('histo.bouton'), lien: '#/clients?vue=historique', variante: 'discret', id: 'btn-historique' }),
        ...(ctx.estAdmin ? [C.lienBouton({ libelle: t('rent.bouton'), lien: '#/clients?vue=rentables', variante: 'discret', id: 'btn-rentables' }),
          C.lienBouton({ libelle: t('fusion.bouton'), lien: '#/clients?vue=doublons', variante: 'discret', id: 'btn-doublons' })] : []),
        C.lienBouton({ libelle: t('clients.offres'), lien: '#/clients?vue=offres', variante: 'discret', id: 'btn-offres' }),
        C.lienBouton({ libelle: t('nc.bouton'), lien: '#/clients?vue=nos-comptes', variante: 'discret', id: 'btn-nos-comptes' }),
      ],
    });
  }

  // -- Ajout rapide -----------------------------------------------------------
  async function ajouterClient() {
    const nom = C.champ({ nom: 'nom', libelle: t('clients.champ_nom'), requis: true, autocomplete: 'off', longueurMax: 80 });
    const tel = C.champ({ nom: 'telephone', libelle: t('clients.champ_tel'), type: 'tel', inputmode: 'tel', aide: t('clients.champ_tel_aide'), longueurMax: 30 });
    const type = C.champ({ nom: 'type', libelle: t('clients.champ_type'), type: 'select', valeur: 'normal',
      options: [{ valeur: 'normal', libelle: t('clients.type_normal') }, { valeur: 'studio', libelle: t('clients.type_studio') }] });
    // Doublon de client (lot 25, D29) : noms proches listés avec « C'est lui » ; ne bloque jamais la création.
    const zoneDoublon = C.el('div', { class: 'doublon-client', id: 'doublon-client', hidden: true, attrs: { role: 'status' } });
    nom.el.append(zoneDoublon);
    let versionDoublon = 0;
    const majDoublon = async () => {
      const v = ++versionDoublon;
      const saisi = nom.lire() ?? '';
      let proches = [];
      if (saisi.replace(/\s/g, '').length >= 3) {
        try { proches = nomsProches(saisi, await chargerTousClients()); } catch { proches = []; }   // sans la liste : pas d'avertissement
      }
      if (v !== versionDoublon) return;
      zoneDoublon.hidden = proches.length === 0;
      zoneDoublon.replaceChildren(...(proches.length ? [
        C.el('p', { class: 'doublon-titre', text: t(proches[0].distance === 0 ? 'clients.doublon_identique' : 'clients.doublon_proche') }),
        ...proches.map(({ client: c }) => C.el('div', { class: 'doublon-ligne' },
          C.el('span', { class: 'doublon-nom', text: c.archive ? t('clients.doublon_archive', { nom: c.nom }) : c.nom }),
          C.bouton({ libelle: t('clients.doublon_cest_lui'), variante: 'secondaire', taille: 'geant', id: `btn-cest-lui-${c.id}`,
            onClick: () => {
              zoneDoublon.closest('dialog')?.dispatchEvent(new Event('cancel'));
              ctx.aller(lienFiche(c.id));
            } }))),
        C.el('p', { class: 'texte-discret', text: t('clients.doublon_quand_meme') }),
      ] : []));
    };
    nom.input.addEventListener('input', majDoublon);
    let id = null;
    const ok = await modaleSaisie({
      titre: t('clients.ajouter_titre'), champs: [nom, tel, type], ok: t('clients.ajouter_ok'),
      valider: (v) => validerClient({ nom: v.nom, telephone: v.telephone ?? '' }).erreurs,
      onValider: async (v) => {
        id = await etat.metier.creerClient({ nom: v.nom, telephone: v.telephone ?? '', studio: v.type === 'studio' });
      },
    });
    if (ok === true && id) {
      ctx.toast(t('clients.ajoute_ok', { nom: nom.lire() }), 'succes');
      feter(ctx, { type: 'tache', cle: `client:${id}` });
      ctx.aller(lienFiche(id));
    }
  }

  async function reactiver(c) {
    if (c.fusionneDans) { ctx.toast(t('fusion.reactiver_impossible'), 'alerte'); return; }       // D59 : un client fusionné se défusionne, il ne se « réactive » pas
    try {
      await etat.metier.modifierClient(c.id, { archive: false });
      c.archive = false;
      ctx.toast(t('clients.reactive_ok'), 'succes');
      redessiner();
    } catch (e) { ctx.toast(C.messageErreur(e), 'erreur'); }
  }

  async function relancer(c) {
    if (await relancerClient(ctx, c, etat.metier)) {
      c.derniereRelance = ctx.today();
      redessiner();
    }
  }

  /** Après une petite modification d'un client déjà affiché : on redessine sans relire (sauf listes en mémoire). */
  function redessiner() {
    if (etat.recherche || etat.filtre === 'dettes' || !etat.liste) rendreListe();
    else etat.liste.redessiner();
  }

  // -- Filtrage / tri ---------------------------------------------------------
  function correspond(c) {
    if (etat.recherche) {
      const q = normaliser(etat.recherche);
      const num = numeroCherche(etat.recherche);
      const dansTexte = normaliser(`${c.nom ?? ''} ${c.instagram ?? ''}`).includes(q);
      const dansTel = num.length >= 3 && String(c.telKey ?? '').includes(num);
      if (!dansTexte && !dansTel) return false;
    }
    return true;
  }
  function visibles(source) {
    let l = source.filter((c) => (etat.archives ? true : !c.archive));
    if (etat.filtre === 'dettes') l = l.filter((c) => !c.archive && entier(c.soldeDzd) > 0);
    if (etat.filtre === 'studio') l = l.filter((c) => c.studio === true);
    l = l.filter(correspond);
    const tri = etat.tri ?? (etat.filtre === 'dettes' ? 'solde' : 'nom');
    const nom = (a, b) => String(a.nomRecherche ?? a.nom ?? '').localeCompare(String(b.nomRecherche ?? b.nom ?? ''));
    if (tri === 'solde') l.sort((a, b) => entier(b.soldeDzd) - entier(a.soldeDzd) || nom(a, b));
    else if (tri === 'anciennete') {
      l.sort((a, b) => {
        const da = entier(a.soldeDzd) > 0 ? a.detteDepuis : null;
        const db = entier(b.soldeDzd) > 0 ? b.detteDepuis : null;
        if (da && db) return da < db ? -1 : da > db ? 1 : nom(a, b);
        if (da) return -1;
        if (db) return 1;
        return nom(a, b);
      });
    } else l.sort(nom);
    return l;
  }

  // -- Affichage --------------------------------------------------------------
  const zoneControles = C.el('div', { class: 'pile' });
  const zoneListe = C.el('div', { class: 'pile', id: 'zone-clients' });
  let champRecherche;

  function monter() {
    champRecherche = C.champ({ nom: 'recherche', libelle: t('clients.recherche'), type: 'search', inputmode: 'search',
      placeholder: t('clients.recherche_aide'), valeur: etat.recherche, autocomplete: 'off' });
    champRecherche.input.id = 'recherche-client';
    let attente = null;
    champRecherche.input.addEventListener('input', () => {
      etat.recherche = champRecherche.input.value;
      clearTimeout(attente);
      attente = setTimeout(rendreListe, 200);
    });
    C.vider(conteneur).append(
      entete(),
      C.bouton({ libelle: t('clients.ajouter'), icone: 'plus', taille: 'geant', plein: true, id: 'btn-client-nouveau', onClick: ajouterClient }),
      champRecherche.el, zoneControles, zoneListe);
    rendreControles();
    selectionner(etat.filtre);
  }

  /** Change de filtre ; « À renouveler » charge d'abord ses sponsorings. */
  async function selectionner(f) {
    etat.filtre = f;
    rendreControles();
    if (f === 'renouveler' && !etat.operations) {
      C.vider(zoneListe).append(C.chargement());
      try { await chargerTousClients(); } catch (e) { ctx.toast(C.messageErreur(e), 'erreur'); etat.clients = etat.clients ?? []; }
      await chargerRenouvellements();
      if (!actif || etat.filtre !== 'renouveler') return;
    }
    if (f === 'ouverts' && !etat.ouverts) {
      C.vider(zoneListe).append(C.chargement());
      try { await chargerTousClients(); } catch (e) { ctx.toast(C.messageErreur(e), 'erreur'); etat.clients = etat.clients ?? []; }
      await chargerOuverts();
      if (!actif || etat.filtre !== 'ouverts') return;
    }
    rendreListe();
  }

  function rendreControles() {
    const filtres = C.el('div', { class: 'filtres', attrs: { role: 'group', 'aria-label': t('clients.filtres') } },
      FILTRES.map((f) => {
        const b = C.bouton({ libelle: t(`clients.filtre.${f}`), variante: etat.filtre === f ? 'principal' : 'secondaire', plein: true, id: `filtre-${f}`,
          onClick: () => { etat.tri = null; return selectionner(f); } });
        b.setAttribute('aria-pressed', String(etat.filtre === f));
        return b;
      }));
    const tri = C.champ({ nom: 'tri', libelle: t('clients.tri'), type: 'select', valeur: etat.tri ?? (etat.filtre === 'dettes' ? 'solde' : 'nom'),
      options: TRIS.map((x) => ({ valeur: x, libelle: t(`clients.tri.${x}`) })) });
    tri.input.id = 'tri-clients';
    tri.input.addEventListener('change', () => { etat.tri = tri.input.value || null; rendreListe(); });
    const arch = C.champ({ nom: 'archives', libelle: t('clients.archives'), type: 'select', valeur: etat.archives ? 'oui' : 'non',
      options: [{ valeur: 'non', libelle: t('clients.archives_non') }, { valeur: 'oui', libelle: t('clients.archives_oui') }] });
    arch.input.id = 'archives-clients';
    arch.input.addEventListener('change', () => { etat.archives = arch.input.value === 'oui'; rendreListe(); });
    C.vider(zoneControles).append(filtres, ...(etat.filtre === 'renouveler' || etat.filtre === 'ouverts' ? [] : [C.el('div', { class: 'filtres-deux' }, tri.el, arch.el)]));
  }

  function ligne(brut) {
    // D59 : les lignes lues page par page sont brutes ; une fiche principale affiche le solde cumulé, comme sur sa fiche
    const absorbes = brut.fusionnes ? null : etat.absorbes?.get(brut.id);
    const c = absorbes ? appliquerFusions([brut, ...absorbes])[0] : brut;
    const s = entier(c.soldeDzd);
    const detail = [
      c.fusionneDans ? t('fusion.archive_badge') : (c.archive ? t('clients.archive_badge') : null),
      c.studio ? t('clients.studio') : null,
      c.telephone ? C.isoler(c.telephone) : null,
      c.promesse && c.promesse.date ? t('clients.promesse_court', { montant: C.isoler(formatDzd(entier(c.promesse.montantDzd))), date: C.varsLisibles({ date: c.promesse.date }).date }) : null,
    ].filter(Boolean).join(' · ');
    const l = C.ligneCliquable({
      id: `client-${c.id}`, titre: c.nom, detail: detail || undefined, ton: s > 0 ? 'danger' : s < 0 ? 'bon' : undefined,
      lien: lienFiche(c.id), badge: badgeSolde(c),
      action: c.archive ? { libelle: t('clients.reactiver'), onClick: () => reactiver(c) } : undefined,
    });
    ajouterStats(l, c.id, c.fusionnes ?? []);
    ajouterContacts(l, c);
    return l;
  }

  function ajouterContacts(ligneEl, client) {
    const zone = client.archive ? null : C.boutonsContact(client);
    if (zone) ligneEl.append(zone);
    return ligneEl;
  }

  /**
   * Lot 16 : « Dépensé · sponsors · réclamations » sous le nom, calculé par le serveur (count()/sum()) seulement pour
   * les lignes affichées, une fois par client et par visite de l'écran (aucune opération téléchargée).
   */
  function ajouterStats(ligneEl, clientId, sourcesIds) {
    if (!etat.ch?.statsClientServeur) return;
    const zone = C.el('span', { class: 'ligne-stats', data: { stats: clientId } });
    ligneEl.querySelector('.ligne-textes')?.append(zone);
    let p = etat.stats.get(clientId);
    if (!p) { p = etat.ch.statsClientServeur(clientId, sourcesIds).catch(() => null); etat.stats.set(clientId, p); }
    p.then((st) => {
      if (!st) { zone.remove(); return; }
      zone.textContent = t('clients.stats_ligne', { montant: C.isoler(formatDzd(st.totalDzd)), n: st.nbSponsors, r: st.nbReclamations });
    });
  }

  function sectionARelancer(source) {
    const ecart = ctx.reglages?.relanceEcartJours;
    const dettes = source.filter((c) => !c.archive && correspond(c));
    const liste = clientsARelancer(dettes, ctx.today(), ecart);
    if (liste.length === 0) return null;
    const lignes = liste.map((r) => {
      const c = r.client;
      const avert = [];
      if (r.promesseDepassee) avert.push(t('clients.promesse_non_tenue'));
      if (r.plafondDepasse) avert.push(t('clients.plafond_depasse'));
      const detail = [
        t('clients.relancer_detail', { montant: C.isoler(formatDzd(r.soldeDzd)), jours: r.jours ?? 0 }),
        ...avert,
      ].join(' · ');
      return ajouterContacts(C.ligneCliquable({
        id: `relancer-${c.id}`, titre: c.nom, detail, ton: tonTranche(r.tranche) === 'danger' ? 'danger' : 'alerte',
        lien: lienFiche(c.id), badge: C.badge(libelleTranche(r.tranche), tonTranche(r.tranche)),
        action: { libelle: t('bouton.relancer'), onClick: () => relancer(c) },
      }), c);
    });
    return C.carte({
      id: 'a-relancer', titre: t('clients.a_relancer_titre', { n: liste.length }), sousTitre: t('clients.a_relancer_aide'), ton: 'alerte',
      enfants: [C.liste(lignes, { etiquette: t('clients.a_relancer_titre', { n: liste.length }) })],
    });
  }

  function sectionRenouveler() {
    const q = etat.recherche ? normaliser(etat.recherche) : '';
    const clientsParId = new Map(etat.clients.map((c) => [c.id, c]));
    const liste = campagnesARenouveler(etat.operations ?? [], ctx.today())
      .filter((r) => !clientsParId.get(r.clientId)?.archive)
      .filter((r) => !q || normaliser(clientsParId.get(r.clientId)?.nom ?? r.clientNom).includes(q));
    const lignes = liste.map((r) => C.ligneCliquable({
      id: `renouveler-${r.operation.id}`,
      titre: clientsParId.get(r.clientId)?.nom ?? r.clientNom,
      detail: [r.libelle, r.etat === 'finie' ? t('clients.renouveler_finie', { jours: r.joursDepuisFin }) : t('clients.renouveler_bientot', { jours: r.joursRestants })].filter(Boolean).join(' · '),
      ton: r.etat === 'finie' ? 'alerte' : 'info', lien: lienFiche(r.clientId),
      badge: C.badge(r.etat === 'finie' ? t('clients.renouveler_badge_finie') : t('clients.renouveler_badge_bientot'), r.etat === 'finie' ? 'alerte' : 'info'),
      action: { libelle: t('bouton.renouveler'), variante: 'principal', onClick: () => ctx.aller(lienRenouveler(r.clientId, r.operation.id)) },
    }));
    return C.carte({
      id: 'a-renouveler', titre: t('clients.renouveler_titre', { n: liste.length }), sousTitre: t('clients.renouveler_aide'),
      enfants: [C.liste(lignes, { etiquette: t('clients.renouveler_titre', { n: liste.length }),
        vide: C.etatVide({ titre: t('clients.renouveler_vide'), texte: t('clients.renouveler_vide_texte'), icone: 'check' }) })],
    });
  }

  function rendreListe() {
    if (etat.filtre === 'renouveler') { C.vider(zoneListe).append(sectionRenouveler()); return; }
    if (etat.filtre === 'ouverts') {
      C.vider(zoneListe).append(etat.vueOuverts
        ? etat.vueOuverts.sectionOuverts(ctx, { ...etat.ouverts, clients: etat.clients }, { recherche: etat.recherche, filtre: etat.filtreOuverts, surChoix: rendreListe })
        : C.chargement());
      return;
    }
    rendreClients();
  }

  /** Liste principale : en mémoire (recherche, Dettes) ou page par page (Tous, Studio). pages numérotées. */
  async function rendreClients() {
    const n = ++etat.numero;
    const filtre = etat.filtre;
    C.vider(zoneListe).append(C.chargement());
    try {
      const enMemoire = !!etat.recherche || filtre === 'dettes';
      let paginateur; let total; let resume; let relance = null;
      if (enMemoire) {
        const source = etat.recherche ? await chargerTousClients() : await chargerDettes();
        const l = visibles(source);
        paginateur = creerPaginateur({ flux: creerFlux(pagesMemoire(l)) });
        total = l.length;
        resume = filtre === 'dettes'
          ? t('clients.resume_dettes', { n: l.length, montant: C.isoler(formatDzd(resteAEncaisser(l))) })
          : t('clients.resume', { n: l.length });
        if (filtre === 'dettes') relance = sectionARelancer(source);
      } else {
        const tri = etat.tri ?? 'nom';
        etat.absorbes = await etat.ch.chargerAbsorbes();
        paginateur = creerPaginateur({ flux: etat.ch.fluxClients({ studio: filtre === 'studio', tri, archives: etat.archives, absorbes: etat.absorbes }) });
        total = await etat.ch.compterClients({ studio: filtre === 'studio', archives: etat.archives });
        resume = t('clients.resume', { n: total });
      }
      await paginateur.suivante();
      if (paginateur.erreur && paginateur.items.length === 0) throw paginateur.erreur;
      if (n !== etat.numero || !actif) return;
      const vide = total === 0 && !etat.recherche && filtre === 'tous' && !etat.archives
        ? C.etatVide({ titre: t('clients.vide_titre'), texte: t('clients.vide_texte'), icone: 'clients' })
        : C.etatVide({ titre: filtre === 'dettes' && !etat.recherche ? t('clients.vide_dettes') : t('clients.vide_filtre'), icone: filtre === 'dettes' && !etat.recherche ? 'check' : 'vide' });
      etat.liste = listeCurseur({ id: 'clients', paginateur, rendreLigne: ligne, total, vide, etiquette: t('ecran.clients') });
      C.vider(zoneListe).append(...[relance, C.el('p', { class: 'texte-discret', id: 'resume-clients', text: resume }), etat.liste.el].filter(Boolean));
    } catch (e) {
      if (n !== etat.numero || !actif) return;
      C.vider(zoneListe).append(C.erreurLisible(e, { reessayer: rendreClients }));
    }
  }

  await charger();
  return () => { actif = false; };
}

export const rendre = afficher;
