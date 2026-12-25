// « Demander à l'assistante » : lecture/écriture de `discussions` et construction de l'extrait envoyé (docs/discussion-assistante.md).
// Toutes les lectures sont faites avec les droits du compte et BORNÉES (quota gratuit) : jamais toute la base clients.
// La liste blanche finale est core/discussion.serialiserContexte : rien d'autre que ce qu'elle garde ne quitte l'écran.
import { db } from './firebase.js';
import * as S from './sdk.js';
import { repos } from './repo.js';
import { lireOuVide } from './chargements.js';
import { totaux } from './pagination-curseur.js';
import { traduireErreur, versDoc, lireAvecRepli } from './outils.js';
import { ErreurMetier } from '../core/erreurs.js';
import { appliquerFusions, familleFusion } from '../core/fusion-clients.js';
import { jourDe } from '../core/dates.js';
import { estEnPause, estProlongation, totauxSponsor } from '../core/prolongation.js';
import { COLLECTION, idDiscussion, prochainNumero, serialiserContexte } from '../core/discussion.js';
import { prefixesClients, trouverClients } from '../core/discussion-recherche.js';

const MAX_CLIENTS = 3;
const PAR_PREFIXE = 10;          // fiches lues au plus par mot de la question
const PAR_CLIENT = 10;           // derniers paiements / sponsorings d'un client
const PAIEMENTS_RECENTS = 60;    // derniers encaissements (tous comptes), filtrés sur l'auteur pour « mes paiements »
const DEBITEURS = 20;

// Deux filtres d'égalité / `in` sur des champs simples : aucun index composé.
const requeteJours = ({ uid, jours, tous }) => S.query(S.collection(db, COLLECTION),
  ...(tous ? [] : [S.where('uid', '==', uid)]), S.where('jour', 'in', jours));

const recentsDabord = (a, b) => (b.creeLe ?? 0) - (a.creeLe ?? 0);

/** Suit les échanges des jours donnés (les siens ; `tous` = tous les comptes, admin). cb(liste, depuisLeCache). Renvoie le désabonnement. */
export function ecouterJours(filtre, cb, onError) {
  return S.onSnapshot(requeteJours(filtre), { includeMetadataChanges: true },
    (snap) => cb(snap.docs.map(versDoc).sort(recentsDabord), snap.metadata.fromCache),
    (e) => onError?.(traduireErreur(e)));
}

async function lireMesQuestions(uid, jour) {
  try {
    // Depuis le serveur : hors ligne, on échoue tout de suite (une écriture resterait sinon en attente sans fin).
    return (await S.getDocsFromServer(requeteJours({ uid, jours: [jour] }))).docs.map(versDoc);
  } catch (e) { throw traduireErreur(e); }
}

// ---------------------------------------------------------------------------
// Extrait
// ---------------------------------------------------------------------------
/** Clients dont le nom commence par un mot (ou deux) de la question : requêtes de préfixe bornées sur nomRecherche. */
async function clientsDeLaQuestion(question) {
  const lus = new Map();
  const lire = async (p) => {
    const l = await repos.clients.list({ where: [['nomRecherche', '>=', p], ['nomRecherche', '<=', `${p}\uf8ff`]], limit: PAR_PREFIXE });
    for (const c of l) lus.set(c.id, c);
    return l.length;
  };
  await Promise.all(prefixesClients(question).map(async ({ prefixe, affiner }) => {
    if (await lire(prefixe) >= PAR_PREFIXE && affiner) await lire(affiner);   // trop de réponses : deux mots
  }));
  return trouverClients(question, [...lus.values()], MAX_CLIENTS);
}

const lireClient = (id) => repos.clients.get(id);

/** Derniers documents d'un client (index clientId + date ↓ existant ; sinon tri ici). */
function derniers(col, clientId) {
  const where = [['clientId', '==', clientId]];
  return lireAvecRepli(
    () => repos[col].list({ where, orderBy: [['date', 'desc']], limit: PAR_CLIENT }),
    () => repos[col].list({ where }),
    (l) => l.sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, PAR_CLIENT),
  );
}

/** Par date puis heure de saisie, les plus récents d'abord. */
const recentDAbord = (a, b) => String(b.date).localeCompare(String(a.date)) || (b.createdAt ?? 0) - (a.createdAt ?? 0);

/** Fiches dont la cible de fusion est l'un de ces ids (`in` : 30 au plus, champ simple). */
const lireSources = (ids) => repos.clients.list({ where: [['fusionneDans', 'in', ids.slice(0, 30)]], limit: 30 });

/** Une fiche : la cible finale d'une fusion (avec les soldes absorbés, en chaîne), ses paiements, ses sponsors. */
async function ficheClient(client) {
  const { cible: c, sources } = await familleFusion(client, lireClient, lireSources);
  const vue = appliquerFusions([c, ...sources])[0];
  const ids = [c.id, ...sources.map((x) => x.id)];
  const [paiements, operations, ouverts] = await Promise.all([
    Promise.all(ids.map((id) => derniers('encaissements', id))),
    Promise.all(ids.map((id) => derniers('operations', id))),
    Promise.all(ids.map((id) => lireOuVide(repos.sponsorsOuverts.list({ where: [['clientId', '==', id]], limit: 20 })))),
  ]);
  const sponsors = [
    // Sponsors ouverts EN COURS d'abord (les clôturés ont déjà leur sponsoring récapitulatif).
    ...ouverts.flat().filter((s) => s.statut === 'actif' || s.statut === 'arrete').map((s) => ({
      libelle: 'sponsor ouvert', plateforme: s.plateforme, statut: s.statut, date: s.debut, campagne: s.campagne,
    })),
    // Lot 11 : une prolongation est déjà cumulée sur son sponsoring d'origine ; la pause se dit (le sponsor reste actif).
    ...operations.flat().filter((o) => !estProlongation(o)).sort(recentDAbord)
      .map((o) => ({ ...o, ...totauxSponsor(o), statut: estEnPause(o) && o.statut !== 'termine' ? 'en pause' : o.statut })),
  ];
  return {
    id: c.id, nom: vue.nom, telephone: vue.telephone, soldeDzd: vue.soldeDzd, detteDepuis: vue.detteDepuis, promesse: vue.promesse, siteWeb: vue.siteWeb,
    pages: vue.pages, sponsors,
    paiements: paiements.flat().sort(recentDAbord).map(({ date, montantDzd, caisse }) => ({ date, montantDzd, caisse })),
  };
}

/** Un compteur ou un total indisponible est simplement absent de l'extrait (jamais inventé). */
const facultatif = (p) => p.catch(() => null);

async function compteurs() {
  const [ops, ouverts] = await Promise.all([
    // lancés (vérifiés ou non), pas terminés ; lus pour écarter les lignes de prolongation (même sponsor).
    facultatif(repos.operations.list({ where: [['statut', 'in', ['lance', 'verifie']]], limit: 1000 })),
    facultatif(totaux('sponsorsOuverts', [['statut', '==', 'actif']])),
  ]);
  return { sponsorsActifs: ops?.filter((o) => !estProlongation(o)).length, sponsorsOuvertsActifs: ouverts?.n };
}

/** ADMIN seulement : totaux des dettes (calculés par le serveur) et plus gros débiteurs. */
async function dettesSociete() {
  const [t, gros] = await Promise.all([
    facultatif(totaux('clients', [['soldeDzd', '>', 0]], { sommes: ['soldeDzd'] })),
    facultatif(repos.clients.list({ where: [['soldeDzd', '>', 0]], orderBy: [['soldeDzd', 'desc']], limit: DEBITEURS })),
  ]);
  return {
    nbClientsEnDette: t?.n, totalDettesDzd: t?.soldeDzd,
    plusGrosDebiteurs: (gros ?? []).map(({ nom, soldeDzd, detteDepuis }) => ({ nom, soldeDzd, detteDepuis })),
  };
}

/** `brut` de core/discussion.filtrerContexte, avec les lectures permises au compte. */
export async function construireBrut({ question, clientId = null, session, today }) {
  const admin = session.role === 'admin';
  const choisi = clientId ? await lireClient(clientId) : null;
  const trouve = choisi ? { clients: [choisi], possibles: [] } : await clientsDeLaQuestion(question);
  const [fiches, k, recents, societe] = await Promise.all([
    Promise.all(trouve.clients.map(ficheClient)),
    compteurs(),
    facultatif(repos.encaissements.list({ orderBy: [['date', 'desc']], limit: PAIEMENTS_RECENTS })),
    admin ? dettesSociete() : null,
  ]);
  const paiement = ({ date, montantDzd, caisse, clientNom }) => ({ date, montantDzd, caisse, clientNom });
  const liste = [...(recents ?? [])].sort(recentDAbord);
  return {
    aujourdhui: today,
    // Deux fiches fusionnées citées ensemble donnent la même cible : une seule fois.
    clients: [...new Map(fiches.map((f) => [f.id, f])).values()],
    clientsPossibles: trouve.possibles,
    compteurs: k,
    mesPaiements: liste.filter((e) => e.createdBy === session.uid).map(paiement),
    mesPaiementsPartiels: liste.length >= PAIEMENTS_RECENTS,
    ...(admin ? { societe: { ...societe, derniersPaiements: liste.map(paiement) } } : {}),
  };
}

// ---------------------------------------------------------------------------
// Envoi
// ---------------------------------------------------------------------------
/**
 * Enregistre une question. Lève ErreurMetier : 'limite' (20 par jour atteintes), 'refuse', 'hors_ligne'.
 * Le document contient EXACTEMENT les champs du contrat (les règles refusent tout autre champ).
 */
export async function envoyerQuestion({ question, clientId = null, session, now = Date.now, langue }) {
  const numeroDu = async (jour) => {
    const n = prochainNumero(await lireMesQuestions(session.uid, jour));
    if (n === null) throw new ErreurMetier('limite');
    return n;
  };
  let jour = jourDe(now());
  let numero = await numeroDu(jour);
  let contexte;
  try {
    contexte = serialiserContexte(await construireBrut({ question, clientId, session, today: jour }), session.role);
  } catch (e) { throw traduireErreur(e); }
  // `jour` et `creeLe` viennent du MÊME instant (les règles le vérifient), pris après les lectures.
  const creeLe = now();
  if (jourDe(creeLe) !== jour) { jour = jourDe(creeLe); numero = await numeroDu(jour); }
  try {
    await S.setDoc(S.doc(db, COLLECTION, idDiscussion(session.uid, jour, numero)), {
      uid: session.uid,
      auteurNom: String(session.nom || session.email || '').slice(0, 60),
      jour,
      question,
      contexte,
      langue,
      etat: 'en_attente',
      creeLe,
    });
  } catch (e) { throw traduireErreur(e); }
}
