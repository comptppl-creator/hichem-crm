// Alertes et suivi (docs/ARCHITECTURE.md « Alertes et suivi ») : lectures et écritures de la collection `alertes`.
// Lectures LIMITÉES : les alertes actives (au plus 300) + 100 alertes closes. Égalités seulement (aucun index composé).
// Hors admin, chaque requête filtre visibilite == 'equipe' (exigé par les règles : l'équipe ne voit jamais 'admin').
import { db } from './firebase.js';
import * as S from './sdk.js';
import { repos } from './repo.js';
import { sessionRequise, sessionCourante } from './session.js';
import { chargerARenouveler } from './chargements.js';
import { observationsRecentes } from './observations-pub.js';
import { chargerVerificationsRecentes, chargerSponsorsOuvertsActifs } from './verifications.js';
import { nouvelId } from '../core/ids.js';
import { jourDe, ajouterJours } from '../core/dates.js';
import { ErreurMetier } from '../core/erreurs.js';
import {
  nouvelleNote, alerteAssistant, changementStatut, validerAlerte, alertesAutomatiques, dedoublonner,
  nbUrgentesOuvertes, LIMITES_ALERTE, STATUTS_ACTIFS, STATUTS_CLOS, ANCIENS_STATUTS, estResolvableEnLot,
} from '../core/alertes.js';
import { traduireErreur, versDoc, versFirestore } from './outils.js';

const COL = 'alertes';
export const MAX_OUVERTES = 300;
export const MAX_RECENTES = 100;
export const JOURS_SERVICES = 7;

const ref = (id) => S.doc(db, COL, id);
async function lister(...contraintes) {
  try {
    const snap = await S.getDocs(S.query(S.collection(db, COL), ...contraintes));
    return snap.docs.map(versDoc);
  } catch (e) { throw traduireErreur(e); }
}

const ANCIENS_ACTIFS = Object.keys(ANCIENS_STATUTS).filter((k) => STATUTS_ACTIFS.includes(ANCIENS_STATUTS[k]));
const ANCIENS_CLOS = Object.keys(ANCIENS_STATUTS).filter((k) => STATUTS_CLOS.includes(ANCIENS_STATUTS[k]));
const filtreVisibilite = () => (sessionCourante()?.estAdmin ? [] : [S.where('visibilite', '==', 'equipe')]);
const actives = () => lister(S.where('statut', 'in', [...STATUTS_ACTIFS, ...ANCIENS_ACTIFS]), ...filtreVisibilite(), S.limit(MAX_OUVERTES));

/**
 * Rappels actifs pour « Mon tableau du jour » (lot 27) : UNE lecture bornée (MAX_OUVERTES), mêmes filtres que l'écran
 * Alertes (l'équipe ne lit jamais une alerte 'admin'), catégorie « rappel » gardée localement ; aucun index composé
 * nécessaire. Jamais bloquant : en cas d'erreur (règles non publiées, hors ligne), [].
 */
export async function chargerRappelsActifs() {
  try { return (await actives()).filter((a) => a.categorie === 'rappel'); } catch { return []; }
}

/** Alertes stockées utiles : toutes les actives (borne MAX_OUVERTES) + des closes (borne MAX_RECENTES), sans doublon. */
export async function listerAlertesStockees() {
  const [a, closes] = await Promise.all([
    actives(),
    lister(S.where('statut', 'in', [...STATUTS_CLOS, ...ANCIENS_CLOS]), ...filtreVisibilite(), S.limit(MAX_RECENTES)),
  ]);
  return dedoublonner([...closes, ...a]);
}

/** Tout ce qu'il faut à l'écran « Alertes et suivi » : alertes stockées + données des alertes automatiques. */
export async function chargerAlertes(today) {
  const [stockees, clients, { operations }, comptesPub, reclamations, services, observations, verifications, sponsorsOuverts] = await Promise.all([
    listerAlertesStockees(),
    repos.clients.list(),
    chargerARenouveler(today),
    repos.comptesPub.list(),
    repos.reclamations.list({ where: [['statut', '==', 'ouverte']] }),
    repos.services.list({ where: [['jour', '>=', ajouterJours(today, -JOURS_SERVICES)]] }),
    observationsRecentes(), // lot 18 : jamais bloquant (vide en cas de refus ou d'erreur)
    chargerVerificationsRecentes(), // D57 : demandes de vérification (alerte « À corriger »), jamais bloquant
    chargerSponsorsOuvertsActifs(), // D56 : alerte « ciblage attendu manquant », jamais bloquant
  ]);
  return { stockees, clients, operations, comptesPub, reclamations, services, observations, verifications, sponsorsOuverts };
}

/**
 * Accueil : les lectures des alertes, LANCÉES TÔT (en même temps que chargerAccueil) au lieu de l'une après l'autre.
 * `rappels` : comme chargerRappelsActifs (jamais bloquant) ; `lectures` : à passer à nbAlertesUrgentes({ lues }).
 * Une seule lecture des alertes actives sert aux deux.
 */
export function lireAlertesUrgentes({ today, now }) {
  const ouvertes = actives();
  const lectures = Promise.all([
    ouvertes,
    repos.services.list({ where: [['jour', '>=', ajouterJours(today, -JOURS_SERVICES)]] }),
    observationsRecentes(now),
    chargerVerificationsRecentes(),
  ]);
  lectures.catch(() => {});   // l'échec est traité par nbAlertesUrgentes (0), jamais signalé en avance
  return { rappels: ouvertes.then((l) => l.filter((a) => a.categorie === 'rappel')).catch(() => []), lectures };
}

/**
 * Nombre d'alertes URGENTES ouvertes pour l'accueil, à partir des données déjà lues par l'accueil (`d`) :
 * alertes stockées ouvertes + alertes automatiques. Ne casse jamais l'accueil : en cas d'erreur, 0.
 */
export async function nbAlertesUrgentes({ today, now, d, reglages, lues = null }) {
  try {
    const [ouvertes, services, observations, verifications] = await (lues ?? lireAlertesUrgentes({ today, now }).lectures);
    const s = sessionCourante();
    const autos = alertesAutomatiques({ today, now, clients: d?.clients, operations: d?.operations, comptesPub: d?.comptesPub,
      reclamations: d?.reclamations, services, reglages, observations, verifications, moi: { uid: s?.uid ?? null, estAdmin: !!s?.estAdmin } });
    return nbUrgentesOuvertes([...dedoublonner(ouvertes), ...autos]);
  } catch {
    return 0;
  }
}

function contexte() {
  const s = sessionRequise();
  const now = Date.now();
  return { s, uid: s.uid, now, today: jourDe(now), nom: s.nom || s.email || '' };
}

/** Note de suivi de l'équipe → id créé. */
export async function creerNote(saisie) {
  const { s, uid, now, today, nom } = contexte();
  if (!['admin', 'equipe'].includes(s.role)) throw new ErreurMetier('refuse');
  // Hors admin, une note est toujours visible par l'équipe.
  const doc = nouvelleNote({ ...saisie, visibilite: s.estAdmin ? (saisie?.visibilite ?? 'equipe') : 'equipe' }, { uid, now, today, nom });
  const id = nouvelId('alr');
  try { await S.setDoc(ref(id), versFirestore(doc)); } catch (e) { throw traduireErreur(e); }
  return id;
}

/** Modifie le contenu d'une note (titre, texte, niveau, catégorie, lien). */
export async function modifierNote(id, saisie) {
  const { s, uid, now } = contexte();
  const r = validerAlerte(saisie);
  if (!r.ok) throw new ErreurMetier(r.erreurs[0].code, { champ: r.erreurs[0].champ, erreurs: r.erreurs });
  const patch = { titre: saisie.titre.trim(), texte: (saisie.texte ?? '').trim(), niveau: saisie.niveau, categorie: saisie.categorie,
    lien: saisie.lien ?? null, updatedAt: now, updatedBy: uid };
  if (s.estAdmin && saisie.visibilite) patch.visibilite = saisie.visibilite;
  try { await S.updateDoc(ref(id), versFirestore(patch)); } catch (e) { throw traduireErreur(e); }
}

/** Change l'état (nouvelle, en_cours, confirmee, ignoree, resolue) au nom du compte connecté, maintenant. */
export async function changerStatutAlerte(alerte, vers, resolution = '') {
  const { uid, now, nom } = contexte();
  const patch = changementStatut(alerte, vers, { uid, now, nom, resolution: String(resolution ?? '').slice(0, LIMITES_ALERTE.resolution) });
  try { await S.updateDoc(ref(alerte.id), versFirestore({ ...patch, updatedAt: now, updatedBy: uid })); } catch (e) { throw traduireErreur(e); }
}
export const reglerAlerte = (alerte, resolution = '') => changerStatutAlerte(alerte, 'resolue', resolution);

export const TAILLE_LOT = 200;   // écritures par envoi groupé (Firestore : 500 au plus)
/**
 * Résout EN UNE FOIS des alertes stockées et actives (admin seulement) : même changement d'état que « Résoudre » sur chaque
 * ligne (qui, quand, note), envoyé par paquets de TAILLE_LOT. Rien n'est supprimé : chaque alerte reste dans « Closes » et
 * peut être rouverte. Les alertes automatiques ou déjà closes sont laissées. → nombre d'alertes résolues.
 * En cas d'échec d'un paquet, les paquets déjà envoyés restent résolus et l'erreur est levée avec `faites`.
 */
export async function resoudreParLot(alertes, resolution = '', { surProgres } = {}) {
  const { s, uid, now, nom } = contexte();
  if (!s.estAdmin) throw new ErreurMetier('refuse');
  const note = String(resolution ?? '').slice(0, LIMITES_ALERTE.resolution);
  const cibles = (Array.isArray(alertes) ? alertes : []).filter(estResolvableEnLot);
  let faites = 0;
  for (let i = 0; i < cibles.length; i += TAILLE_LOT) {
    const paquet = cibles.slice(i, i + TAILLE_LOT);
    const lot = S.writeBatch(db);
    for (const a of paquet) {
      lot.update(ref(a.id), versFirestore({ ...changementStatut(a, 'resolue', { uid, now, nom, resolution: note }), updatedAt: now, updatedBy: uid }));
    }
    try { await lot.commit(); } catch (e) { const err = traduireErreur(e); err.faites = faites; throw err; }
    faites += paquet.length;
    if (typeof surProgres === 'function') surProgres(faites, cibles.length);
  }
  return faites;
}
export const rouvrirAlerte = (alerte) => changerStatutAlerte(alerte, 'nouvelle');

/** Suppression (admin seulement, contrôlé aussi par les règles). */
export async function supprimerAlerte(id) {
  const { s } = contexte();
  if (!s.estAdmin) throw new ErreurMetier('refuse');
  try { await S.deleteDoc(ref(id)); } catch (e) { throw traduireErreur(e); }
}

/**
 * Écriture d'une alerte par le compte assistant via le SDK (même contrat que l'API REST décrite pour l'agent) :
 * lit le document de la clé, puis crée ou met à jour (même clé = même alerte). → { id, creation }.
 */
export async function ecrireAlerteAssistant(saisie) {
  const { s, uid, now, today } = contexte();
  if (s.role !== 'assistant') throw new ErreurMetier('refuse');
  let existante = null;
  try {
    const snap = await S.getDoc(ref(`cle_${saisie?.cle}`));
    existante = snap.exists() ? versDoc(snap) : null;
  } catch (e) {
    // id invalide : laissé à alerteAssistant (erreur métier lisible)
    if (!String(e?.message ?? '').includes('Invalid document reference')) throw traduireErreur(e);
  }
  const r = alerteAssistant(saisie, existante, { uid, now, today });
  try {
    if (r.creation) await S.setDoc(ref(r.id), versFirestore(r.doc));
    else await S.updateDoc(ref(r.id), versFirestore(r.patch));
  } catch (e) { throw traduireErreur(e); }
  return { id: r.id, creation: r.creation };
}
