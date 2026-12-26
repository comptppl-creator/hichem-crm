// Lecture/écriture de settings/general (§8.7).
// >>> LOT 5 : journal des modifications
import { transactionSuivie } from './journal-modifs.js';
// <<< LOT 5
import { db } from './firebase.js';
import * as S from './sdk.js';
import { DEFAUTS_REGLAGES, fusionnerReglages } from '../core/constants.js';
import { ErreurMetier } from '../core/erreurs.js';
import { validerReglages } from '../core/validation.js';
import { sessionRequise } from './session.js';
import { depuisFirestore, fusionProfonde, traduireErreur, versFirestore } from './outils.js';

const ref = () => S.doc(db, 'settings', 'general');

function exiger(res) {
  if (!res.ok) throw new ErreurMetier(res.erreurs[0].code, { champ: res.erreurs[0].champ, erreurs: res.erreurs });
}

// Dernière écriture faite par CET écran. Une relecture lancée juste après peut recevoir la réponse d'une lecture déjà en
// route (Firestore les mutualise), partie avant l'écriture : on insiste tant que la version lue est plus ancienne.
let ecrit = { version: 0, le: 0 };
const ATTENTE_FRAIS_MS = 5000;
export function noterEcritureReglages(updatedAt) { ecrit = { version: updatedAt, le: Date.now() }; }
const perime = (snap) => snap.exists() && Date.now() - ecrit.le < ATTENTE_FRAIS_MS
  && (depuisFirestore(snap.data()).updatedAt ?? 0) < ecrit.version;

/** Réglages fusionnés avec les défauts ; `null` si le document n'existe pas. */
export async function lireReglages() {
  try {
    let snap = await S.getDoc(ref());
    while (perime(snap)) {
      await new Promise((r) => setTimeout(r, 100));
      snap = await S.getDoc(ref());
    }
    return snap.exists() ? fusionnerReglages(depuisFirestore(snap.data())) : null;
  } catch (e) { throw traduireErreur(e); }
}

/** Fusionne `patch` dans les réglages (admin). Valide le résultat. */
export async function ecrireReglages(patch) {
  const s = sessionRequise();
  const now = Date.now();
  try {
    await transactionSuivie(async (tx) => {   // LOT 5 : + journal
      const snap = await tx.get(ref());
      const courant = snap.exists() ? depuisFirestore(snap.data()) : null;
      const fusion = fusionnerReglages(fusionProfonde(courant ?? {}, patch ?? {}));
      if (!fusion.caisses?.depuis) throw new ErreurMetier('date_invalide', { champ: 'caisses.depuis' });
      exiger(validerReglages(fusion));
      tx.set(ref(), versFirestore({ ...fusion, updatedAt: now, updatedBy: s.uid }));
    });
    noterEcritureReglages(now);
  } catch (e) { throw traduireErreur(e); }
}

/** Crée settings/general avec les défauts s'il est absent (admin). Renvoie true si créé. */
export async function initialiserReglages(today) {
  const s = sessionRequise();
  const now = Date.now();
  try {
    return await S.runTransaction(db, async (tx) => {
      const snap = await tx.get(ref());
      if (snap.exists()) return false;
      const doc = fusionnerReglages({ caisses: { ...DEFAUTS_REGLAGES.caisses, depuis: today } });
      tx.set(ref(), versFirestore({ ...doc, updatedAt: now, updatedBy: s.uid }));
      return true;
    });
  } catch (e) { throw traduireErreur(e); }
}
