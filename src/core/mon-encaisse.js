// « Mon encaissé » (Argent, compte équipe) : l'argent que CE compte a lui-même encaissé, par mode. Logique pure.
// L'auteur d'un encaissement est `createdBy` (uid du compte qui l'a enregistré ; imposé par firestore.rules).
// Montants en entiers (dinars ; dollars en centimes) ; un montant invalide est ignoré dans les totaux.
import { CAISSES } from './constants.js';
import { bornesMois, bornesSemaine, moisDe } from './dates.js';
import { estAnnule } from './remboursements.js';

export const PERIODES_ENCAISSE = ['jour', 'semaine', 'mois'];

/** Bornes {du, au} d'une période se terminant aujourd'hui (semaine : depuis dimanche ; mois : depuis le 1er). */
export function bornesPeriodeEncaisse(code, today) {
  if (code === 'semaine') return { du: bornesSemaine(today).du, au: today };
  if (code === 'mois') return { du: bornesMois(moisDe(today)).du, au: today };
  return { du: today, au: today };
}

/** Premier jour à lire pour couvrir les 3 périodes (début de semaine ou de mois, le plus ancien). */
export function debutChargementEncaisse(today) {
  const s = bornesSemaine(today).du;
  const m = bornesMois(moisDe(today)).du;
  return s < m ? s : m;
}

/** Encaissements enregistrés par ce compte (uid). Sans uid : aucun. */
export function encaissementsDe(encaissements, uid) {
  if (!uid || !Array.isArray(encaissements)) return [];
  return encaissements.filter((e) => e && e.createdBy === uid);
}

const entier = (v) => (Number.isSafeInteger(v) ? v : 0);

/**
 * Total, total par mode (caisse) et lignes (plus récentes d'abord) de `uid` entre du et au.
 * Les remboursements que CE compte a payés (hors annulés) sont DÉDUITS : totaux nets, lignes marquées `rendu: true`.
 * `n` reste le nombre d'encaissements ; `renduDzd` = total déduit.
 */
export function monEncaisse(encaissements, { uid, du, au, remboursements = [] } = {}) {
  const dansPeriode = (e) => typeof e.date === 'string' && e.date >= du && e.date <= au;
  const recus = encaissementsDe(encaissements, uid).filter(dansPeriode);
  const rendus = encaissementsDe(remboursements, uid).filter((r) => r.type === 'remboursement' && !estAnnule(r, remboursements))
    .filter(dansPeriode).map((r) => ({ ...r, rendu: true }));
  const lignes = [...recus, ...rendus]
    .sort((a, b) => (b.date === a.date ? entier(b.createdAt) - entier(a.createdAt) : (b.date > a.date ? 1 : -1)));
  const somme = (l, champ) => l.reduce((s, e) => s + entier(e[champ]), 0);
  const parMode = CAISSES.map((caisse) => {
    const r = recus.filter((e) => e.caisse === caisse);
    return { caisse, n: r.length, totalDzd: somme(r, 'montantDzd') - somme(rendus.filter((e) => e.caisse === caisse), 'montantDzd'),
      totalUsdCents: somme(r, 'montantUsdCents') };
  });
  const renduDzd = somme(rendus, 'montantDzd');
  return { lignes, n: recus.length, parMode, renduDzd, totalDzd: somme(recus, 'montantDzd') - renduDzd };
}
