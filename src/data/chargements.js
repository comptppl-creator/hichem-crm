// Lectures prêtes à l'emploi pour chaque écran (§8.8).
import { repos } from './repo.js';
import { sessionCourante } from './session.js';
import * as S from './sdk.js';
import { db } from './firebase.js';
import { CATEGORIES_PAIE } from '../core/constants.js';
import { bornesMois, moisDe, ajouterJours } from '../core/dates.js';
import { depuisFirestore, traduireErreur, lireAvecRepli } from './outils.js';
import { lignesEnDette } from '../core/sponsors-ouverts.js';
import { estErreurMetier } from '../core/erreurs.js';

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
  const [sponsors, estimees, clients] = await Promise.all([
    lireOuVide(repos.sponsorsOuverts.list({ where: [['statut', 'in', ['actif', 'arrete']]] })),
    lireOuVide(repos.lignesSponsorOuvert.list({ where: [['statut', '==', 'estime']] })),
    repos.clients.list(),
  ]);
  const vivants = new Set(sponsors.map((s) => s.id));
  return { sponsorsOuverts: sponsors, lignesSo: estimees.filter((l) => vivants.has(l.sponsorId)), clients };
}

/** Un sponsor ouvert, toutes ses lignes et son client. */
export async function chargerSponsorOuvert(id) {
  const sponsor = await repos.sponsorsOuverts.get(id);
  if (!sponsor) return { sponsor: null, lignes: [], client: null };
  const [lignes, client] = await Promise.all([
    repos.lignesSponsorOuvert.list({ where: [['sponsorId', '==', id]] }), repos.clients.get(sponsor.clientId),
  ]);
  lignes.sort((a, b) => String(b.jour).localeCompare(String(a.jour)));
  return { sponsor, lignes, client };
}

export async function chargerAccueil(today, membre = null) {
  const debutMois = moisDe(today) + '-01';
  const [clients, opsActives, opsDuJour, encaissements, comptesPub, reclamations, servicesDuJour, servicesEcarts, sponsorsOuverts, lignesEstimees] =
    await Promise.all([
      repos.clients.list(),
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
  return {
    sponsorsOuverts, lignesSo: lignesEstimees.filter((l) => vivants.has(l.sponsorId)),
    clients,
    operations: sansDoublons(opsActives, opsDuJour),
    encaissements, comptesPub, reclamations, servicesDuJour,
    services: sansDoublons(servicesDuJour, servicesEcarts),
    aRapport: membre ? servicesDuJour.some((x) => x.membre === membre) : false,
  };
}

export async function chargerClients() {
  const clients = await repos.clients.list();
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

export async function chargerCaisses(reglages) {
  const depuis = reglages?.caisses?.depuis ?? null;
  const parDate = depuis ? { where: [['date', '>=', depuis]] } : {};
  const parJour = depuis ? { where: [['jourExecution', '>=', depuis]] } : { where: [['jourExecution', '!=', null]] };
  const [encaissements, depenses, achatsUsd, mouvementsCaisse, operations] = await Promise.all([
    repos.encaissements.list(parDate), repos.depenses.list(parDate), repos.achatsUsd.list(parDate),
    repos.mouvementsCaisse.list(parDate), repos.operations.list(parJour),
  ]);
  return { encaissements, depenses, achatsUsd, mouvementsCaisse, operations };
}

export async function chargerPeriode(du, au) {
  const entre = (champ) => ({ where: [[champ, '>=', du], [champ, '<=', au]] });
  const [operations, ventes, depenses, encaissements] = await Promise.all([
    repos.operations.list(entre('jourExecution')), repos.ventes.list(entre('date')),
    repos.depenses.list(entre('date')), repos.encaissements.list(entre('date')),
  ]);
  return { operations, ventes, depenses, encaissements };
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
  const res = { operations, services, reclamations, tachesPerf, employes };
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
    // Primes évaluées du mois (§7.20) : lues pour la paie (option « utiliser pour la paie »).
    // Une erreur de lecture (règles pas encore republiées) ne bloque pas la paie : null.
    res.evaluationPrimes = await repos.evaluationsPrimes.get(mois).catch(() => null);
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
