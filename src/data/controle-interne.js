// Contrôle interne (lot 17, ARCHITECTURE « Contrôle interne ») : lectures BORNÉES de la période (30 jours) + publication des constats
// comme alertes (source 'controle', visibilité 'admin'). N'écrit QUE dans `alertes` ; ne touche jamais un montant, un paiement,
// une dette ni un sponsor. Admin seulement ; toute erreur est avalée par l'appelant (le contrôle ne bloque jamais rien).
import { db } from './firebase.js';
import * as S from './sdk.js';
import { repos } from './repo.js';
import { sessionRequise } from './session.js';
import { ajouterJours, msDe } from '../core/dates.js';
import { controlerPeriode, planifierPublication, SEUILS_CONTROLE } from '../core/controle-interne.js';
import { traduireErreur, versDoc, versFirestore } from './outils.js';
import { noterControle } from './supervision.js';

export const MAX_OPERATIONS = 300;     // opérations de la période
export const MAX_HISTORIQUE = 30;      // opérations passées lues par client
export const MAX_CLIENTS_HISTORIQUE = 40;
export const MAX_ENCAISSEMENTS = 300;
export const MAX_REMBOURSEMENTS = 200;
export const MAX_ALERTES_CONTROLE = 500;
export const MAX_ECRITURES = 60;       // écritures d'alertes par ouverture

async function alertesControle() {
  try {
    const snap = await S.getDocs(S.query(S.collection(db, 'alertes'), S.where('source', '==', 'controle'), S.limit(MAX_ALERTES_CONTROLE)));
    return snap.docs.map(versDoc);
  } catch (e) { throw traduireErreur(e); }
}

/** Lit la période, calcule les constats (purs) et les publie. → { constats, creations, majs, inchanges }. Admin seulement. */
export async function executerControle({ today, now, clients, seuils } = {}) {
  const s = sessionRequise();
  if (!s.estAdmin) return { constats: [], creations: 0, majs: 0, inchanges: 0 };
  const du = ajouterJours(today, -(seuils?.fenetreJours ?? SEUILS_CONTROLE.fenetreJours));
  const [operations, encaissements, offres, existantes, remboursements, utilisateurs] = await Promise.all([
    repos.operations.list({ where: [['date', '>=', du]], limit: MAX_OPERATIONS }),
    repos.encaissements.list({ where: [['date', '>=', du]], limit: MAX_ENCAISSEMENTS }),
    repos.offres.list({ limit: 200 }),
    alertesControle(),
    // D61 : remboursements saisis par l'équipe (une alerte admin chacun) ; un refus de lecture fait échouer le contrôle (compté en erreur, jamais silencieux)
    repos.remboursements.list({ where: [['createdAt', '>=', msDe(du, '00:00')]], limit: MAX_REMBOURSEMENTS }),
    repos.users.list(),
  ]);
  const auteurs = new Map(utilisateurs.map((u) => [u.id, { nom: u.nom ?? '', role: u.role ?? '' }]));
  const ids = [...new Set(operations.map((o) => o.clientId).filter(Boolean))].slice(0, MAX_CLIENTS_HISTORIQUE);
  const historiques = await Promise.all(ids.map((id) => repos.operations.list({
    where: [['clientId', '==', id]], orderBy: [['date', 'desc']], limit: MAX_HISTORIQUE })));
  const historiqueParClient = new Map(ids.map((id, i) => [id, historiques[i]]));
  const constats = controlerPeriode({ today, operations, historiqueParClient, clients, offres, encaissements, seuils, remboursements, auteurs });
  let plan = planifierPublication(constats, existantes, { uid: s.uid, now, today });
  // Plus de MAX_ALERTES_CONTROLE alertes lues : une alerte « absente » de la lecture peut exister (et être résolue).
  // On relit alors chaque création prévue avant de l'écrire, pour ne jamais remettre une alerte résolue en « nouvelle ».
  let verifiees = null;
  if (existantes.length >= MAX_ALERTES_CONTROLE && plan.creations.length) {
    const aVoir = plan.creations.slice(0, MAX_ECRITURES).map((c) => c.id);
    const lues = await Promise.all(aVoir.map(async (id) => {
      try { const snap = await S.getDoc(S.doc(db, 'alertes', id)); return snap.exists() ? versDoc(snap) : null; } catch (e) { throw traduireErreur(e); }
    }));
    verifiees = new Set(aVoir);
    plan = planifierPublication(constats, [...existantes, ...lues.filter(Boolean)], { uid: s.uid, now, today });
  }
  // Écritures EN PARALLÈLE (avant : une par une, chacune attendant le serveur), au plus MAX_ECRITURES par ouverture.
  const creations = (verifiees ? plan.creations.filter((c) => verifiees.has(c.id)) : plan.creations).slice(0, MAX_ECRITURES);
  const majs = plan.majs.slice(0, Math.max(0, MAX_ECRITURES - creations.length));
  try {
    await Promise.all([
      ...creations.map(({ id, doc }) => S.setDoc(S.doc(db, 'alertes', id), versFirestore(doc))),
      ...majs.map(({ id, patch }) => S.updateDoc(S.doc(db, 'alertes', id), versFirestore(patch))),
    ]);
  } catch (e) { throw traduireErreur(e); }
  // Supervision (lot 21) : trace de l'exécution (date, nombre de constats, 0 erreur) ; n'échoue jamais.
  await noterControle({ now, nbConstats: constats.length, nbErreurs: 0 });
  return { constats, creations: plan.creations.length, majs: plan.majs.length, inchanges: plan.inchanges };
}
