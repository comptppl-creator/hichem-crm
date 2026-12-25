// Supervision admin (lot 21, ARCHITECTURE « Supervision admin ») : lectures BORNÉES + petit document facultatif settings/controle
// {dernierLe, nbConstats, nbErreurs, seuilAssistantHeures}, lu et écrit par l'admin seul (règles). Aucune autre écriture.
import { db } from './firebase.js';
import * as S from './sdk.js';
import { sessionRequise } from './session.js';
import { ErreurMetier } from '../core/erreurs.js';
import { validerSeuil } from '../core/supervision.js';
import { traduireErreur, versDoc } from './outils.js';
import { listerAlertesStockees } from './alertes.js';

export const MAX_ALERTES_ASSISTANT = 300;
const ref = () => S.doc(db, 'settings', 'controle');

/** Document settings/controle ou null (jamais écrit). Admin seulement. */
export async function lireControle() {
  try {
    const snap = await S.getDoc(ref());
    return snap.exists() ? versDoc(snap) : null;
  } catch (e) { throw traduireErreur(e); }
}

/** Alertes écrites par le compte assistant (égalité seule, aucun index composé ; ≤ MAX_ALERTES_ASSISTANT). */
export async function listerAlertesAssistant() {
  try {
    const snap = await S.getDocs(S.query(S.collection(db, 'alertes'), S.where('source', '==', 'assistant'), S.limit(MAX_ALERTES_ASSISTANT)));
    return snap.docs.map(versDoc);
  } catch (e) { throw traduireErreur(e); }
}

/** Tout l'écran en une fois : alertes stockées (bornées), alertes de l'assistant (bornées) et document de contrôle. */
export async function chargerSupervision() {
  const [stockees, assistant, controle, anomalies] = await Promise.all([listerAlertesStockees(), listerAlertesAssistant(), lireControle(),
    import('./anomalies.js').then((m) => m.chargerAnomalies()).catch(() => null)]);   // null = illisible : le bloc le dit, l'écran reste utilisable
  return { stockees, assistant, controle, anomalies };
}

/** Journalise une exécution du contrôle (admin) : fusion, le seuil déjà réglé est conservé. Ne lève jamais. */
export async function noterControle({ now, nbConstats = null, nbErreurs = 0 } = {}) {
  try {
    if (!sessionRequise().estAdmin) return false;
    await S.setDoc(ref(), { dernierLe: now, nbConstats, nbErreurs }, { merge: true });
    return true;
  } catch { return false; }
}

/** Seuil « en retard » de l'assistant (heures entières 1..168) → valeur enregistrée. */
export async function enregistrerSeuilAssistant(heures) {
  if (!sessionRequise().estAdmin) throw new ErreurMetier('refuse');
  const h = validerSeuil(heures);
  if (h === null) throw new ErreurMetier('valeur_inconnue', { champ: 'seuil' });
  try { await S.setDoc(ref(), { seuilAssistantHeures: h }, { merge: true }); } catch (e) { throw traduireErreur(e); }
  return h;
}
