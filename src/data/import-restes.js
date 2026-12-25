// Restes d'un import delta : lignes posées par un import PRÉCÉDENT, absentes du fichier qu'on vient d'importer (paiement
// effacé dans l'ancien CRM, commande « à faire » validée sous un autre identifiant…) et toujours présentes ici.
// L'import n'efface rien de lui-même : l'écran les liste, et l'admin les supprime avec les suppressions ordinaires du CRM
// (soldes recalculés, journal). Une ligne modifiée dans le CRM est seulement signalée, jamais supprimée.
import { db } from './firebase.js';
import * as S from './sdk.js';
import { repos } from './repo.js';
import { versDoc, traduireErreur } from './outils.js';
import * as metier from './metier.js';
import { lireTraces } from '../import/relance.js';

/** Ordre de suppression : les paiements avant la commande à laquelle ils sont rattachés. */
const SUPPRIMER = {
  encaissements: metier.supprimerEncaissement,
  ventes: metier.supprimerVente,
  operations: metier.supprimerOperation,
  depenses: metier.supprimerDepense,
  achatsUsd: metier.supprimerAchatUsd,
};

/** @returns {Promise<Array<{col: string, doc: object, intact: boolean}>>} */
export async function listerRestes(plan) {
  if (plan.partiel) return []; // un fichier partiel ne dit pas ce qui a été effacé
  const { horodatages, dejaImportes } = lireTraces(await repos.imports.list());
  const restes = [];
  try {
    for (const col of Object.keys(SUPPRIMER)) {
      const duFichier = new Set((plan.collections[col] ?? []).map((d) => d.id));
      const absents = [...(dejaImportes[col] ?? [])].filter((id) => !duFichier.has(id));
      for (let i = 0; i < absents.length; i += 30) {
        const snap = await S.getDocs(S.query(S.collection(db, col), S.where(S.documentId(), 'in', absents.slice(i, i + 30))));
        snap.forEach((x) => { const doc = versDoc(x); restes.push({ col, doc, intact: horodatages.has(doc.updatedAt) }); });
      }
    }
  } catch (e) { throw traduireErreur(e); }
  return restes;
}

/** Supprime les restes intacts, un par un. Une suppression refusée (mois clôturé…) n'arrête pas les autres. */
export async function supprimerRestes(restes) {
  let supprimes = 0;
  const refuses = [];
  for (const r of restes.filter((x) => x.intact)) {
    try { await SUPPRIMER[r.col](r.doc.id); supprimes += 1; } catch (e) { console.error(e); refuses.push(r); }
  }
  return { supprimes, refuses };
}
