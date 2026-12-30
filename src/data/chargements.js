// Lectures prêtes à l'emploi pour chaque écran (§8.8).
import { repos } from './repo.js';
import { sessionCourante } from './session.js';
import { completerServices } from './caisse-aveugle.js';
import * as S from './sdk.js';
import { db } from './firebase.js';
import { CATEGORIES_PAIE } from '../core/constants.js';
import { bornesMois, moisDe, ajouterJours, decalerMois } from '../core/dates.js';
import { depuisFirestore, traduireErreur, lireAvecRepli } from './outils.js';
import { lignesEnDette } from '../core/sponsors-ouverts.js';
import { estErreurMetier } from '../core/erreurs.js';
import { lecteurFirestore, fluxFirestore, totaux } from './pagination-curseur.js';
import { comparerRecentsDabord, creerFlux, fusionnerFlux, LOT_PAGE } from '../core/pagination-curseur.js';
import { appliquerFusions, construireAliases, fluxAncienneteAvecFusions, fluxSoldeAvecFusions } from '../core/fusion-clients.js';
import { requetesStatsClient, statsClient } from '../core/etat-fin.js';
import { dernierSponsor } from '../core/saisie-rapide.js';

function sansDoublons(...listes) {
  const m = new Map();
  for (const l of listes) for (const d of l) m.set(d.id, d);
  return [...m.values()];
}

// ---------------------------------------------------------------------------
// Sponsors ouverts (D20)
// ---------------------------------------------------------------------------
/**
 * Lecture tolérante des deux collections des sponsors ouverts : un refus des règles (règles pas encore republiées)
 * donne une liste vide. C'est sûr : la règle finale « tout le reste est interdit » refuse aussi les écritures, donc
 * aucune ligne n'a pu être créée tant que la lecture est refusée. Toute autre erreur (réseau…) est remontée.
 */
export async function lireOuVide(promesse) {
  try { return await promesse; } catch (e) {
    if (estErreurMetier(e) && e.code === 'refuse') return [];
    throw e;
  }
}

/** Sponsors et lignes (d'un client, ou de tous) + lignes qui comptent dans la dette (lignesEnDette). */
export async function chargerLignesOuvertes(clientId = null) {
  const filtre = clientId ? { where: [['clientId', '==', clientId]] } : {};
  const [sponsorsOuverts, lignes] = await Promise.all([
    lireOuVide(repos.sponsorsOuverts.list(filtre)), lireOuVide(repos.lignesSponsorOuvert.list(filtre)),
  ]);
  return { sponsorsOuverts, lignesSo: lignes, lignesOuvertes: lignesEnDette(lignes, sponsorsOuverts) };
}

/** Sponsors vivants (actif, arrêté) et leurs lignes encore estimées : accueil, « Clients › Ouverts ». */
export async function chargerSponsorsOuverts() {
  const [sponsors, estimees, clients, comptesPub] = await Promise.all([
    lireOuVide(repos.sponsorsOuverts.list({ where: [['statut', 'in', ['actif', 'arrete']]] })),
    lireOuVide(repos.lignesSponsorOuvert.list({ where: [['statut', '==', 'estime']] })),
    repos.clients.list(),
    chargerComptesPub(),
  ]);
  const vivants = new Set(sponsors.map((s) => s.id));
  return { sponsorsOuverts: sponsors, lignesSo: estimees.filter((l) => vivants.has(l.sponsorId)), clients, comptesPub };
}

/** Comptes pub (petite collection) : lus UNE fois par écran pour la colonne « Compte pub » (D44). Jamais bloquant : [] si illisible (la colonne affiche alors « Inconnu »). */
export const chargerComptesPub = () => repos.comptesPub.list().catch(() => []);

/** Un sponsor ouvert, toutes ses lignes et son client. */
export async function chargerSponsorOuvert(id) {
  const sponsor = await repos.sponsorsOuverts.get(id);
  if (!sponsor) return { sponsor: null, lignes: [], client: null };
  const [lignes, client, comptesPub] = await Promise.all([
    repos.lignesSponsorOuvert.list({ where: [['sponsorId', '==', id]] }), repos.clients.get(sponsor.clientId), chargerComptesPub(),
  ]);
  lignes.sort((a, b) => String(b.jour).localeCompare(String(a.jour)));
  return { sponsor, lignes, client, comptesPub };
}

export async function chargerAccueil(today, membre = null) {
  const debutMois = moisDe(today) + '-01';
  const [soldes, opsActives, opsDuJour, encaissements, comptesPub, reclamations, servicesDuJour, servicesEcarts, sponsorsOuverts, lignesEstimees] =
    await Promise.all([
      // Quota (plan Spark) : l'accueil ne calcule que sur les soldes non nuls, pas besoin de lire toute la base clients.
      repos.clients.list({ where: [['soldeDzd', '!=', 0]] }),
      repos.operations.list({ where: [['statut', 'in', ['en_attente', 'lance', 'verifie', 'probleme']]] }),
      repos.operations.list({ where: [['jourExecution', '==', today]] }),
      repos.encaissements.list({ where: [['date', '>=', debutMois]] }),
      repos.comptesPub.list(),
      repos.reclamations.list({ where: [['statut', '==', 'ouverte']] }),
      repos.services.list({ where: [['jour', '==', today]] }),
      repos.services.list({ where: [['ecartTraite', '==', false]] }),
      // Sponsors ouverts (D20) : vivants + jours encore estimés. Lecture refusée (règles pas encore publiées) → vide.
      lireOuVide(repos.sponsorsOuverts.list({ where: [['statut', 'in', ['actif', 'arrete']]] })),
      lireOuVide(repos.lignesSponsorOuvert.list({ where: [['statut', '==', 'estime']] })),
    ]);
  const vivants = new Set(sponsorsOuverts.map((x) => x.id));
  // Clients à solde nul dont l'accueil affiche quand même le nom : réclamations ouvertes et sponsors ouverts.
  const clients = await completerClients(soldes, [...reclamations, ...sponsorsOuverts].map((x) => x.clientId));
  clients.sort((a, b) => (a.id < b.id ? -1 : 1));   // ordre des id, comme la lecture complète d'avant
  return {
    sponsorsOuverts, lignesSo: lignesEstimees.filter((l) => vivants.has(l.sponsorId)),
    clients: appliquerFusions(clients),        // D59 : la dette d'un client fusionné (archivé) compte chez sa cible
    operations: sansDoublons(opsActives, opsDuJour),
    encaissements, comptesPub, reclamations, servicesDuJour,
    // dirigeant : écarts calculés ici pour les 14 derniers jours (comptage à l'aveugle)
    services: await completerServices(sansDoublons(servicesDuJour, servicesEcarts), { depuisJour: ajouterJours(today, -13) }),
    aRapport: membre ? servicesDuJour.some((x) => x.membre === membre) : false,
  };
}

/** D59 — clients tels qu'enregistrés (caches de solde et alias de fusion bruts) : écran « Doublons » et contrôles. */
export async function chargerClientsBruts() {
  const clients = await repos.clients.list();
  return { clients: clients.sort((a, b) => String(a.nomRecherche ?? '').localeCompare(String(b.nomRecherche ?? ''))) };
}

export async function chargerClients() {
  const clients = appliquerFusions(await repos.clients.list());      // D59 : soldes affichés = cible + clients fusionnés en elle
  return { clients: clients.sort((a, b) => String(a.nomRecherche ?? '').localeCompare(String(b.nomRecherche ?? ''))) };
}

/**
 * Liste des clients lue page par page (lot 15) — écran Clients sans recherche, filtres « Tous » et « Studio ».
 * tri 'nom' : nomRecherche ↑ (Studio : index existant studio + nomRecherche) ; 'solde' : soldeDzd ↓ ;
 * 'anciennete' : d'abord ceux qui doivent, dette la plus ancienne en premier (detteDepuis ↑), puis les autres par nom.
 * Les archivés (rares) et, hors tri par nom, le filtre Studio sont écartés après lecture (filtre local).
 */
export function fluxClients({ studio = false, tri = 'nom', archives = false, absorbes = null } = {}) {
  const garder = (c) => (archives || !c.archive) && (!studio || c.studio === true);
  const doit = (c) => Number.isSafeInteger(c.soldeDzd) && c.soldeDzd > 0 && !!c.detteDepuis;
  if (tri === 'solde') {
    return fluxSoldeAvecFusions(fluxFirestore('clients', { orderBy: [['soldeDzd', 'desc']] }, { filtre: garder, lot: studio ? null : LOT_PAGE }),
      absorbes, (id) => repos.clients.get(id).catch(() => null), garder);
  }
  if (tri === 'anciennete') {
    return fluxAncienneteAvecFusions(
      fluxFirestore('clients', { where: [['detteDepuis', '>', '']], orderBy: [['detteDepuis', 'asc']] }, { filtre: (c) => garder(c) && doit(c) }),
      fluxFirestore('clients', { orderBy: [['nomRecherche', 'asc']] }, { filtre: (c) => garder(c) && !doit(c) }),
      absorbes, (id) => repos.clients.get(id).catch(() => null), garder);
  }
  if (studio) {
    const where = [['studio', '==', true]];
    return fluxFirestore('clients', { where, orderBy: [['nomRecherche', 'asc']],
      repli: { where, trier: (l) => [...l].sort((a, b) => String(a.nomRecherche ?? '').localeCompare(String(b.nomRecherche ?? ''))) } },
    { filtre: archives ? null : (c) => !c.archive, lot: LOT_PAGE });
  }
  // Les archivés sont rares : lot normal de 8 (un lot de plus seulement si des archivés tombent dans la page).
  return fluxFirestore('clients', { orderBy: [['nomRecherche', 'asc']] }, { filtre: archives ? null : (c) => !c.archive, lot: LOT_PAGE });
}

/** Nombre de clients (Tous ou Studio, avec ou sans archivés) compté par le serveur, sans lire les fiches. */
export async function compterClients({ studio = false, archives = false } = {}) {
  const base = studio ? [['studio', '==', true]] : [];
  const [tous, archives_] = await Promise.all([
    totaux('clients', base), archives ? { n: 0 } : totaux('clients', [...base, ['archive', '==', true]]),
  ]);
  return Math.max(0, tous.n - archives_.n);
}

/**
 * Ajoute aux clients déjà lus ceux demandés (`ids`) et les cibles de fusion absentes : D59, une cible à solde 0 qui a
 * absorbé un client en dette n'est pas dans la requête « solde ≠ 0 » (au plus quelques fiches lues une à une).
 */
async function completerClients(lus, ids = []) {
  const presents = new Set(lus.map((c) => c.id));
  let demandes = ids;
  for (let tour = 0; tour < 4; tour += 1) {
    const manquantes = [...new Set([...demandes, ...construireAliases(lus).values()])].filter((id) => id && !presents.has(id));
    if (manquantes.length === 0) break;
    manquantes.forEach((id) => presents.add(id));
    lus.push(...(await Promise.all(manquantes.map((id) => repos.clients.get(id).catch(() => null)))).filter(Boolean));
    demandes = [];
  }
  return lus;
}

/**
 * Clients qui doivent ou ont une avance (soldeDzd ≠ 0) : « Qui me doit ? » et filtre Dettes (lot 15). Les clients à jour
 * (souvent la majorité) ne sont pas lus. Index automatique (un seul champ).
 */
export async function chargerClientsNonSoldes() {
  const clients = appliquerFusions(await completerClients(await repos.clients.list({ where: [['soldeDzd', '!=', 0]] })));
  return { clients: clients.sort((a, b) => String(a.nomRecherche ?? '').localeCompare(String(b.nomRecherche ?? ''))) };
}

/**
 * Sponsorings utiles au filtre « À renouveler » : ceux commencés depuis 60 jours (campagnes en cours ou récemment
 * finies) + tous ceux qui ne sont pas terminés (dont les commandes déjà passées pour renouveler).
 */
export async function chargerARenouveler(today) {
  const [recentes, ouvertes] = await Promise.all([
    repos.operations.list({ where: [['jourExecution', '>=', ajouterJours(today, -60)]] }),
    repos.operations.list({ where: [['statut', 'in', ['en_attente', 'lance', 'verifie', 'probleme']]] }),
  ]);
  return { operations: sansDoublons(recentes, ouvertes) };
}

export async function chargerFicheClient(clientId) {
  const filtre = { where: [['clientId', '==', clientId]], orderBy: [['date', 'desc']] };
  const simple = { where: [['clientId', '==', clientId]] };
  // Repli si l'index composé (clientId, date) n'est pas publié : lecture sans tri serveur puis tri ici (date décroissante).
  const parDate = (l) => [...l].sort((a, b) => String(b.date ?? '').localeCompare(String(a.date ?? '')));
  const lister = (repo) => lireAvecRepli(() => repo.list(filtre), () => repo.list(simple), parDate);
  const [client, operations, ventes, encaissements, reclamations, ouverts] = await Promise.all([
    repos.clients.get(clientId),
    lister(repos.operations), lister(repos.ventes), lister(repos.encaissements), lister(repos.reclamations),
    chargerLignesOuvertes(clientId),
  ]);
  return { client, operations, ventes, encaissements, reclamations, ...ouverts };
}

/**
 * D59 — Pour la liste Clients lue page par page : Map idCible → clients fusionnés en elle. Seuls les clients fusionnés sont lus
 * (`fusionneDans > ''`, index automatique d'un champ). Jamais bloquant : Map vide si la lecture échoue.
 */
export async function chargerAbsorbes() {
  try {
    const lus = await repos.clients.list({ where: [['fusionneDans', '>', '']] });
    const parId = new Map(lus.map((c) => [c.id, c]));
    const r = new Map();
    for (const [src, cible] of construireAliases(lus)) r.set(cible, [...(r.get(cible) ?? []), parId.get(src)]);
    return r;
  } catch { return new Map(); }
}

/**
 * D59 — Identifiants des clients fusionnés DANS `clientId` (directement ou en chaîne), lus par `fusionneDans ==` (index automatique d'un champ).
 * Jamais bloquant : [] si la lecture échoue.
 */
export async function chargerSourcesFusion(clientId) {
  const trouves = [];
  let courants = [clientId];
  try {
    for (let niveau = 0; niveau < 4 && courants.length; niveau += 1) {
      const lots = await Promise.all(courants.map((id) => repos.clients.list({ where: [['fusionneDans', '==', id]] })));
      const nouveaux = lots.flat().filter((c) => c.id !== clientId && !trouves.some((x) => x.id === c.id));
      trouves.push(...nouveaux);
      courants = nouveaux.map((c) => c.id);
    }
  } catch { return []; }
  return trouves;
}

/** D59 — Flux d'un client ET de ses clients fusionnés, mêlés par date (un seul flux si aucune fusion). */
export function fluxClientFusion(col, clientId, sourcesIds = [], options = {}) {
  return fusionnerFlux([clientId, ...sourcesIds].map((id) => fluxClient(col, id, options)), comparerRecentsDabord);
}

/** D59 — Total encaissé du client et de ses clients fusionnés (somme exacte). */
export async function totalEncaisseClientFusion(clientId, sourcesIds = [], du = null) {
  const r = await Promise.all([clientId, ...sourcesIds].map((id) => totalEncaisseClient(id, du)));
  return r.reduce((t, x) => ({ ...t, n: (t.n ?? 0) + (x.n ?? 0), montantDzd: (t.montantDzd ?? 0) + (x.montantDzd ?? 0) }), { n: 0, montantDzd: 0 });
}

/**
 * Dernier sponsor d'un client (lot 25, pré-remplissage) : UNE lecture bornée (limit 1, date ↓ puis createdAt ↓).
 * Aucun nouvel index obligatoire : si (clientId, date, createdAt) manque → (clientId, date) limit 1 (index existant) ;
 * si celui-ci manque aussi → lecture simple `clientId ==` puis choix en mémoire. Aucune écriture. Renvoie null s'il n'y en a pas.
 */
export async function chargerDernierSponsor(clientId) {
  if (!clientId) return null;
  const where = [['clientId', '==', clientId]];
  const choisir = (l) => { const d = dernierSponsor(l); return d ? [d] : []; };
  const parDate = () => lireAvecRepli(
    () => repos.operations.list({ where, orderBy: [['date', 'desc']], limit: 1 }),
    () => repos.operations.list({ where }), choisir);
  const r = await lireAvecRepli(
    () => repos.operations.list({ where, orderBy: [['date', 'desc'], ['createdAt', 'desc']], limit: 1 }),
    parDate, (l) => l);
  return r[0] ?? null;
}

/**
 * Fiche client paginée (lot 15) : seulement le client et ses sponsors ouverts (petite liste) ; les opérations,
 * ventes, encaissements et réclamations se lisent par pages avec fluxClient (7 à la fois, curseur).
 * `chargerFicheClient` (tout lire) reste pour les actions explicites : reçu, relevé, formulaires.
 */
/** La fiche seule (1 lecture) : mise à jour après une saisie sans tout relire. */
export const chargerClientFiche = (clientId) => repos.clients.get(clientId);

export async function chargerEnteteFiche(clientId) {
  const [client, ouverts, comptesPub] = await Promise.all([repos.clients.get(clientId), chargerLignesOuvertes(clientId), chargerComptesPub()]);
  return { client, comptesPub, ...ouverts };
}

/**
 * D51/D61 : avances rendues à un client (équipe, admin et assistante lisent). Lecture `clientId ==` seule, sans index composé.
 * Chaque document porte `__col: 'remboursements'` (forme des lignes de l'historique). Un échec de lecture N'EST PAS avalé (D61) :
 * l'écran affiche un avertissement plutôt qu'un solde ou un relevé faux.
 */
export async function chargerRemboursementsClient(clientId) {
  const l = await repos.remboursements.list({ where: [['clientId', '==', clientId]] });
  return l.map((x) => ({ ...x, __col: 'remboursements' }));
}

/**
 * Flux d'une collection d'un client, du plus récent au plus ancien (date ↓, createdAt ↓).
 * Index composé (clientId, date ↓, createdAt ↓) ; s'il n'est pas publié : lecture simple `clientId ==` puis tri ici.
 * Réclamations : (clientId, date ↓), index existant. Chaque document porte `__col` (nom de sa collection).
 * `options.filtre` : filtre local (ex. sponsorings en problème écartés).
 * `options.du` ('AAAA-MM-JJ', lot 16) : seulement à partir de ce jour (`date >=`, même index : inégalité sur le 1er tri).
 */
export function fluxClient(col, clientId, { du = null, ...options } = {}) {
  const where = [['clientId', '==', clientId]];
  const periode = du ? [...where, ['date', '>=', du]] : where;
  const orderBy = col === 'reclamations' ? [['date', 'desc']] : [['date', 'desc'], ['createdAt', 'desc']];
  const trier = (l) => [...l].filter((x) => !du || String(x.date ?? '') >= du).sort(comparerRecentsDabord);
  const lire = lecteurFirestore(col, { where: periode, orderBy, repli: { where, trier } });
  return creerFlux(async (n) => {
    const r = await lire(n);
    return { ...r, docs: r.docs.map((x) => ({ ...x, __col: col })) };
  }, options);
}

/**
 * Les 3 chiffres d'un client (lot 16) : total dépensé, sponsors créés, réclamations — count()/sum() côté serveur
 * (core/etat-fin.requetesStatsClient), aucun document lu. Index (clientId, statut) pour la somme.
 * Lève l'erreur traduite (l'écran affiche « — ») ; un refus de lecture des réclamations compte 0.
 */
export async function statsClientServeur(clientId, sourcesIds = []) {
  // D59 : les 3 chiffres d'une fiche fusionnée additionnent ceux des clients absorbés
  if (sourcesIds.length) {
    const r = await Promise.all([clientId, ...sourcesIds].map((id) => statsClientServeur(id)));
    return r.reduce((t, x) => ({ totalDzd: t.totalDzd + x.totalDzd, nbSponsors: t.nbSponsors + x.nbSponsors, nbReclamations: t.nbReclamations + x.nbReclamations }));
  }
  const q = requetesStatsClient(clientId);
  const lire = (r) => totaux(r.collection, r.where, { sommes: r.sommes });
  const [operations, realises, prolongations, inverses, reclamations] = await Promise.all([
    lire(q.operations), lire(q.realises),
    // Prolongations : reconnues à leur identifiant « pro_… » (égalité + plage d'identifiants : aucun index composé).
    S.getAggregateFromServer(S.query(S.collection(db, 'operations'), S.where('clientId', '==', clientId),
      S.where(S.documentId(), '>=', 'pro_'), S.where(S.documentId(), '<', 'pro`')), { n: S.count() }).then((r) => ({ n: r.data().n })),
    S.getDocs(S.query(S.collection(db, 'ventes'), S.where('clientId', '==', clientId), S.where('inverseCol', '==', 'operations')))
      .then((r) => r.docs.map((d) => d.data()), (e) => { if (e?.code === 'permission-denied') return []; throw traduireErreur(e); }),
    lire(q.reclamations).catch((e) => { if (estErreurMetier(e) && e.code === 'refuse') return { n: 0 }; throw e; }),
  ]);
  return statsClient({ operations, realises, reclamations, prolongations, inverses });
}

/** Total encaissé d'un client sur une période (`sum(montantDzd)`, index (clientId, date)). */
export async function totalEncaisseClient(clientId, du = null) {
  const where = [['clientId', '==', clientId], ...(du ? [['date', '>=', du]] : [])];
  return totaux('encaissements', where, { sommes: ['montantDzd'] });
}

export async function chargerCaisses(reglages) {
  const depuis = reglages?.caisses?.depuis ?? null;
  const parDate = depuis ? { where: [['date', '>=', depuis]] } : {};
  const parJour = depuis ? { where: [['jourExecution', '>=', depuis]] } : { where: [['jourExecution', '!=', null]] };
  const [encaissements, depenses, achatsUsd, mouvementsCaisse, operations, remboursements] = await Promise.all([
    repos.encaissements.list(parDate), repos.depenses.list(parDate), repos.achatsUsd.list(parDate),
    repos.mouvementsCaisse.list(parDate), repos.operations.list(parJour),
    // D51/D61 : avances rendues (lues par l'équipe aussi) ; un échec de lecture n'est PAS avalé (calcul de caisse faux sinon)
    repos.remboursements.list(parDate),
  ]);
  return { encaissements, depenses, achatsUsd, mouvementsCaisse, operations, remboursements };
}

export async function chargerPeriode(du, au) {
  const entre = (champ) => ({ where: [[champ, '>=', du], [champ, '<=', au]] });
  const [operations, ventes, depenses, encaissements] = await Promise.all([
    repos.operations.list(entre('jourExecution')), repos.ventes.list(entre('date')),
    repos.depenses.list(entre('date')), repos.encaissements.list(entre('date')),
  ]);
  return { operations, ventes, depenses, encaissements };
}

/**
 * Lot 35 : de quoi calculer les créances clients à la FIN d'une période (`core/resultat.creancesFinPeriode`) : les clients
 * (solde en cache) et, si la période est passée, les mouvements POSTÉRIEURS à `au` (opérations, ventes, encaissements, remboursements :
 * champ `date`, requête d'un seul champ, sans index composé). Mois en cours : aucun mouvement à lire.
 */
export async function chargerCreancesFin(au, today) {
  const { clients } = await chargerClients();
  if (au >= today) return { clients, operations: [], ventes: [], encaissements: [], remboursements: [] };
  const apres = { where: [['date', '>', au]] };
  const [operations, ventes, encaissements, remboursements, { lignesSo, lignesOuvertes }] = await Promise.all([
    repos.operations.list(apres), repos.ventes.list(apres), repos.encaissements.list(apres), repos.remboursements.list(apres),
    chargerLignesOuvertes(),
  ]);
  return { clients, operations, ventes, encaissements, remboursements, lignesSo, lignesOuvertes };
}

export async function chargerPub() {
  const [comptesPub, pixels, pubPaiements] = await Promise.all([
    repos.comptesPub.list(), repos.pixels.list(),
    repos.pubPaiements.list({ orderBy: [['date', 'desc']], limit: 50 }),
  ]);
  return { comptesPub, pixels, pubPaiements };
}

export async function chargerEquipe(mois) {
  const { du, au } = bornesMois(mois);
  const entre = (champ) => ({ where: [[champ, '>=', du], [champ, '<=', au]] });
  const [operations, services, reclamations, tachesPerf, employes] = await Promise.all([
    repos.operations.list(entre('jourExecution')), repos.services.list(entre('jour')),
    repos.reclamations.list(entre('date')), repos.tachesPerf.list(entre('date')), repos.employes.list(),
  ]);
  const res = { operations, services: await completerServices(services), reclamations, tachesPerf, employes };
  if (sessionCourante()?.estAdmin) {
    const [contratsPaie, avancesSalaire, absences, depensesMois] = await Promise.all([
      repos.contratsPaie.list(), repos.avancesSalaire.list(), repos.absences.list(entre('date')),
      repos.depenses.list({ where: [['periode', '==', mois]] }),
    ]);
    res.contratsPaie = contratsPaie;
    res.avancesSalaire = avancesSalaire;
    res.absences = absences;
    res.depenses = depensesMois.filter((d) => CATEGORIES_PAIE.includes(d.categorie));
    try {
      const snap = await S.getDoc(S.doc(db, 'paieMois', mois));
      res.paieMois = snap.exists() ? { id: snap.id, ...depuisFirestore(snap.data()) } : null;
    } catch (e) { throw traduireErreur(e); }
    // Paie figée du mois précédent : porte le reste d'avance à reporter (avanceResteDzd). Absente/illisible → null (rien reporté).
    try {
      const prec = await S.getDoc(S.doc(db, 'paieMois', decalerMois(mois, -1)));
      res.paieMoisPrec = prec.exists() ? { id: prec.id, ...depuisFirestore(prec.data()) } : null;
    } catch { res.paieMoisPrec = null; }
    // Primes évaluées du mois (§7.20) : lues pour la paie (option « utiliser pour la paie »).
    // Une erreur de lecture (règles pas encore republiées) ne bloque pas la paie : null.
    res.evaluationPrimes = await repos.evaluationsPrimes.get(mois).catch(() => null);
    // Situation CNAS de chaque salarié (dossiers RH, une seule lecture) : décide des retenues légales (CNAS 9 %, IRG).
    // Illisible → null : l'écran Paie refuse alors de calculer (jamais un net sans CNAS « par défaut »).
    res.dossiersRh = await import('./rh.js').then((M) => M.chargerDossiers()).catch((e) => { console.warn('dossiersRh', e); return null; });
  }
  return res;
}

/**
 * Évaluation des primes du mois (admin) : données de l'équipe (dont absences), données financières du mois
 * pour le bénéfice réel (opérations, ventes, TOUTES les dépenses), évaluation du mois et historique.
 */
export async function chargerEvaluation(mois) {
  const { du, au } = bornesMois(mois);
  const entre = (champ) => ({ where: [[champ, '>=', du], [champ, '<=', au]] });
  const [equipe, ventes, depenses, evaluations] = await Promise.all([
    chargerEquipe(mois), repos.ventes.list(entre('date')), repos.depenses.list(entre('date')),
    repos.evaluationsPrimes.list(),
  ]);
  return {
    ...equipe, ventes, depensesMois: depenses, evaluations,
    evaluation: evaluations.find((e) => e.id === mois) ?? null,
  };
}
