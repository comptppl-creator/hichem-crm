// Lot 4 — clôture mensuelle, écritures inverses et lecture « comptable ». Règles : firestore.rules (blocs LOT4).
import { db } from './firebase.js';
import * as S from './sdk.js';
import { repos } from './repo.js';
import { lireReglages, noterEcritureReglages } from './reglages.js';
import { chargerLignesOuvertes } from './chargements.js';
import { contexte, transaction, lireDoc, lireClient, appliquerSolde, journaliser, metaCreation, metaMaj } from './metier.js';
import { traduireErreur, versFirestore } from './outils.js';
import { ErreurMetier } from '../core/erreurs.js';
import { ouvertureDepuisReglages } from '../core/ledger.js';
import { STATUTS_REALISES } from '../core/constants.js';
import { premierJourApres, moisACloturer, totauxMois, contrepassation } from '../core/cloture-mois.js';

const ref = (col, id) => S.doc(db, col, id);
const bornes = (mois) => [`${mois}-01`, `${mois}-31`];
const dansMois = (champ, mois) => { const [du, au] = bornes(mois); return [[champ, '>=', du], [champ, '<=', au]]; };

/** Totaux d'un mois tels qu'ils seraient figés maintenant (admin). */
export async function preparerCloture(mois) {
  const reglages = await lireReglages();
  const [clients, operations, ventes, encaissements, depenses, achatsUsd, remboursements, mouvementsCaisse, { lignesOuvertes, lignesSo }] = await Promise.all([
    repos.clients.list(), repos.operations.list(), repos.ventes.list(), repos.encaissements.list(), repos.depenses.list(),
    repos.achatsUsd.list(), repos.remboursements.list(), repos.mouvementsCaisse.list(), chargerLignesOuvertes(),
  ]);
  return totauxMois({
    mois, clients, operations, ventes, encaissements, depenses, achatsUsd, remboursements, mouvementsCaisse, lignesOuvertes, lignesSo,
    ouverture: ouvertureDepuisReglages(reglages?.caisses), depuis: reglages?.caisses?.depuis ?? null,
  });
}

/** Fige les totaux du mois et verrouille ses écritures (un seul lot). Irréversible. */
export async function cloturerMois(mois) {
  const ctx = contexte();
  const reglages = await lireReglages();
  if (mois !== moisACloturer(reglages, ctx.today)) throw new ErreurMetier('refuse', { raison: 'mois' });
  const { totaux, prive } = await preparerCloture(mois);
  const meta = metaCreation(ctx.uid, ctx.now);
  const ouvertDepuis = premierJourApres(mois);
  try {
    const lot = S.writeBatch(db);
    lot.set(ref('cloturesMois', mois), versFirestore({ ...totaux, mois, ouvertDepuis, ...meta }));
    lot.set(ref('cloturesMoisPrive', mois), versFirestore({ ...prive, mois, ...meta }));
    lot.update(ref('settings', 'general'), { verrouCompta: ouvertDepuis, ...metaMaj(ctx.uid, ctx.now) });
    journaliser(lot, 'cloture.mois', 'cloturesMois', mois, { mois });
    await lot.commit();
    noterEcritureReglages(ctx.now);
  } catch (e) { throw traduireErreur(e); }
}

/** Mois clos, du plus récent au plus ancien. `avecPrive` : admin seulement. */
export async function listerClotures({ avecPrive = false } = {}) {
  const [publics, prives] = await Promise.all([repos.cloturesMois.list(), avecPrive ? repos.cloturesMoisPrive.list() : []]);
  return publics.sort((a, b) => b.mois.localeCompare(a.mois))
    .map((c) => ({ ...c, prive: prives.find((p) => p.mois === c.mois) ?? null }));
}

/** Écritures d'argent d'un mois (lecture seule). Le comptable ne reçoit jamais la paie (requête filtrée, imposée par les règles). */
export async function ecrituresDuMois(mois, { horsPaie = false, avecSponsorings = false } = {}) {
  const where = dansMois('date', mois);
  const depensesWhere = horsPaie
    ? [['categorie', 'in', ['loyer', 'internet_telephone', 'transport', 'materiel', 'pub_interne', 'autre']], ...where]
    : where;
  const [encaissements, ventes, depenses, achatsUsd, remboursements, mouvementsCaisse, operations] = await Promise.all([
    repos.encaissements.list({ where }), repos.ventes.list({ where }), repos.depenses.list({ where: depensesWhere }),
    repos.achatsUsd.list({ where }), repos.remboursements.list({ where }), repos.mouvementsCaisse.list({ where }),
    avecSponsorings ? repos.operations.list({ where: dansMois('jourExecution', mois) }) : [],
  ]);
  return { encaissements, ventes, depenses, achatsUsd, remboursements, mouvementsCaisse,
    operations: operations.filter((o) => STATUTS_REALISES.includes(o.statut)) };
}

/** Ids des écritures déjà contre-passées : `col/id` (les inverses sont datées après le mois clos). */
export async function dejaContrepassees(mois) {
  const where = [['date', '>=', premierJourApres(mois)]];
  const cols = ['encaissements', 'ventes', 'depenses', 'achatsUsd'];
  const listes = await Promise.all(cols.map((c) => repos[c].list({ where })));
  const vus = new Set();
  listes.forEach((l, i) => l.filter((x) => x.inverseDe).forEach((x) => vus.add(`${x.inverseCol ?? cols[i]}/${x.inverseDe}`)));
  return vus;
}

/** Écriture inverse d'une écriture d'un mois clos (admin) : datée d'aujourd'hui, solde client et journal dans la transaction. */
export async function contrepasser(col, idOriginal, motif) {
  const ctx = contexte();
  return transaction(async (tx) => {
    const original = await lireDoc(tx, col, idOriginal);
    const r = contrepassation(col, original, { date: ctx.today, motif });
    if ((await tx.get(ref(r.collection, r.id))).exists()) throw new ErreurMetier('doublon', { champ: 'motif' });
    const client = r.deltaSolde ? await lireClient(tx, original.clientId) : null;
    // Avance sur salaire contre-passée : comme à la suppression, l'avance est DÉSACTIVÉE (jamais supprimée), sinon la
    // retenue continuerait sur la paie d'un argent revenu en caisse.
    let avanceDesactivee = null;
    if (col === 'depenses' && original.categorie === 'avance_salaire' && original.avanceId) {
      const snap = await tx.get(ref('avancesSalaire', original.avanceId));
      if (snap.exists() && snap.data().actif === true) avanceDesactivee = original.avanceId;
    }
    tx.set(ref(r.collection, r.id), versFirestore({ ...r.doc, ...metaCreation(ctx.uid, ctx.now) }));
    if (client) appliquerSolde(tx, client, r.deltaSolde, ctx);
    if (avanceDesactivee) {
      tx.update(ref('avancesSalaire', avanceDesactivee), { actif: false, ...metaMaj(ctx.uid, ctx.now) });
      journaliser(tx, 'paie.avance_annulee', 'avancesSalaire', avanceDesactivee, { depenseId: idOriginal, montantDzd: original.montantDzd, employeId: original.employeId ?? null });
    }
    journaliser(tx, 'ecriture.contrepasser', r.collection, r.id, { original: `${col}/${idOriginal}` });
    return r.id;
  });
}
