// =============================================================================
// src/data/verifications.js — « Demande de vérification d'un sponsor lancé » (D57) côté CRM.
//
// demandesVerification/{ver_{sponsorId}[_{n}]} : création SEULE par l'employé/admin ; la réponse (en_cours, verifie, ecart) est
// écrite par le compte assistant, jamais par ce module. Aucune requête externe : une demande = un document.
// L'équipe ne lit que SES demandes (règles) → toutes les lectures filtrent sur demandePar pour elle.
//
// lireDemandesSponsor(sponsorId)      → demandes lues (ordre quelconque ; le noyau pur choisit la dernière)
// demanderVerification({sponsor, client, ciblage}) → { id, ...doc } ; refus clair si déjà demandée
// chargerVerificationsRecentes()      → ≤ 200 demandes pour les alertes « À corriger » (jamais bloquant : [] en cas d'erreur)
// =============================================================================
import * as S from './sdk.js';
import { db } from './firebase.js';
import { repos } from './repo.js';
import { sessionRequise, sessionCourante } from './session.js';
import { versDoc, versFirestore, traduireErreur } from './outils.js';
import { ErreurMetier } from '../core/erreurs.js';
import { creerDemandeVerification, validerDemandeVerification, etatDemande } from '../core/verification.js';

export const COL_VERIF = 'demandesVerification';
export const MAX_DEMANDES = 200;

const filtreAuteur = () => (sessionCourante()?.estAdmin || sessionCourante()?.role === 'assistant' ? [] : [S.where('demandePar', '==', sessionCourante()?.uid ?? '')]);

export async function lireDemandesSponsor(sponsorId) {
  try {
    const snap = await S.getDocs(S.query(S.collection(db, COL_VERIF), S.where('sponsorId', '==', sponsorId), ...filtreAuteur(), S.limit(50)));
    return snap.docs.map(versDoc);
  } catch (e) { throw traduireErreur(e); }
}

export async function demanderVerification({ sponsor, client, ciblage, now = Date.now() }) {
  const s = sessionRequise();
  if (!['admin', 'equipe'].includes(s.role)) throw new ErreurMetier('refuse');
  const existantes = await lireDemandesSponsor(sponsor.id);
  if (!etatDemande(existantes, sponsor.id).peutDemander) throw new ErreurMetier('doublon', { sponsorId: sponsor.id });
  const { id, doc } = creerDemandeVerification({ sponsor, client, ciblage, uid: s.uid, now, existantes });
  const v = validerDemandeVerification(doc, id, { now });
  if (!v.ok) throw new ErreurMetier('valeur_inconnue', { champ: v.erreurs[0].champ, erreurs: v.erreurs });
  try {
    await S.setDoc(S.doc(db, COL_VERIF, id), versFirestore(doc));
  } catch (e) {
    // Une demande d'un collègue (que l'équipe ne lit pas) occupe déjà l'identifiant : « déjà demandée », pas une panne.
    if (String(e?.code ?? '').endsWith('permission-denied')) throw new ErreurMetier('doublon', { sponsorId: sponsor.id, cause: 'permission-denied' });
    throw traduireErreur(e);
  }
  return { id, ...doc };
}

/** Demandes récentes (alertes « À corriger ») : admin = les 200 plus récentes ; équipe = les siennes. Jamais bloquant. */
export async function chargerVerificationsRecentes() {
  try {
    const s = sessionCourante();
    const contraintes = s?.estAdmin ? [S.orderBy('demandeLe', 'desc')] : [S.where('demandePar', '==', s?.uid ?? '')];
    const snap = await S.getDocs(S.query(S.collection(db, COL_VERIF), ...contraintes, S.limit(MAX_DEMANDES)));
    return snap.docs.map(versDoc);
  } catch {
    return [];
  }
}

/** Sponsors ouverts actifs (alerte « ciblage attendu manquant »). Jamais bloquant. */
export async function chargerSponsorsOuvertsActifs() {
  try { return await repos.sponsorsOuverts.list({ where: [['statut', '==', 'actif']] }); } catch { return []; }
}
