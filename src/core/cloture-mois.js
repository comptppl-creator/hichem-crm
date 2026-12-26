// Lot 4 — clôture mensuelle et écritures inverses (docs/integration-lot4.md). Logique pure : ni DOM, ni réseau, ni horloge.
//
//   premierJourApres('AAAA-MM')            → 1er jour du mois suivant (= verrou posé par la clôture de ce mois)
//   moisACloturer(reglages, today)         → mois à clôturer, ou null
//   depuisEcriture(reglages)               → premier jour où une écriture d'argent reste permise (caisses.depuis, verrou)
//   totauxMois({mois, …, ouverture})       → {totaux (lisibles par le comptable), prive (dirigeant)}
//   contrepassation(col, doc, {date, motif}) → {collection, id, doc, deltaSolde}
import { ErreurMetier } from './erreurs.js';
import { entier } from './money.js';
import { estJour } from './dates.js';
import { CATEGORIES_PAIE, STATUTS_REALISES } from './constants.js';
import { resultatPeriode } from './resultat.js';
import { dettesApres } from './sponsors-ouverts.js';
import { soldesClients } from './debts.js';
import { replierSoldes } from './fusion-clients.js';
import { lignesCaisse, soldes } from './ledger.js';

const liste = (v) => (Array.isArray(v) ? v : []);
const somme = (l, champ) => l.reduce((s, x) => s + entier(x[champ]), 0);

export function premierJourApres(mois) {
  const d = new Date(Date.UTC(Number(mois.slice(0, 4)), Number(mois.slice(5, 7)), 1));
  return d.toISOString().slice(0, 10);
}

export function moisACloturer(reglages, today) {
  if (!estJour(today)) return null;
  const courant = today.slice(0, 7);
  const verrou = reglages?.verrouCompta;
  let mois;
  if (estJour(verrou)) mois = verrou.slice(0, 7);
  else {
    const d = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 2, 1));
    mois = d.toISOString().slice(0, 7);
  }
  return mois < courant ? mois : null;
}

export function depuisEcriture(reglages) {
  const jours = [reglages?.caisses?.depuis, reglages?.verrouCompta].filter(estJour).sort();
  return jours.length ? jours[jours.length - 1] : null;
}

export function totauxMois({
  mois, clients = [], operations = [], ventes = [], encaissements = [], depenses = [], achatsUsd = [],
  remboursements = [], mouvementsCaisse = [], lignesOuvertes = [], lignesSo, ouverture, depuis = null,
}) {
  const fin = new Date(Date.parse(`${premierJourApres(mois)}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  const du = `${mois}-01`;
  const dansMois = (j) => estJour(j) && j >= du && j <= fin;
  const apres = (x) => !!x && estJour(x.date) && x.date > fin;

  const enc = liste(encaissements).filter((e) => dansMois(e.date));
  const dep = liste(depenses).filter((d) => dansMois(d.date));
  const paie = dep.filter((d) => CATEGORIES_PAIE.includes(d.categorie));
  const horsPaie = dep.filter((d) => !CATEGORIES_PAIE.includes(d.categorie));
  const ach = liste(achatsUsd).filter((a) => dansMois(a.date));
  const rmb = liste(remboursements).filter((r) => dansMois(r.date));
  const res = resultatPeriode({ operations, ventes, depenses }, du, fin);

  // Créances à la fin du mois : solde actuel moins tout ce qui est daté après.
  const zeros = liste(clients).map((c) => ({ id: c.id, soldeOuvertureDzd: 0 }));
  const dettes = dettesApres(operations, lignesSo, lignesOuvertes, fin);
  const delta = soldesClients(zeros, dettes.operations, liste(ventes).filter(apres),
    liste(encaissements).filter(apres), dettes.lignes, liste(remboursements).filter(apres));
  // D59 : la dette ou l'avance d'un client fusionné compte chez sa cible, avant de ne garder que les soldes positifs.
  const aLaFin = new Map(liste(clients).map((c) => [c.id, entier(c.soldeDzd) - (delta.get(c.id) ?? 0)]));
  const creancesDzd = [...replierSoldes(aLaFin, clients).values()].reduce((s, v) => s + Math.max(0, v), 0);

  const rembourseDzd = somme(rmb.filter((r) => r.type === 'remboursement'), 'montantDzd');
  const annuleRembourseDzd = somme(rmb.filter((r) => r.type === 'annulation'), 'montantDzd');
  const lignes = lignesCaisse({ encaissements, depenses, achatsUsd, operations, mouvementsCaisse, remboursements }, { depuis });
  const s = soldes(ouverture, lignes.filter((l) => l.date <= fin));

  // Nouveau départ daté du 1er jour du mois suivant : les montants comptés saisis SONT les caisses de fin de mois.
  // Les écritures du mois sont antérieures au départ (ignorées ci-dessus) : l'argent n'est compté qu'une fois.
  const comptage = depuis === premierJourApres(mois);

  return {
    totaux: {
      caDzd: res.caDzd,
      coutPubDzd: res.coutDzd,
      margeBruteDzd: res.margeBruteDzd,
      encaisseDzd: somme(enc, 'montantDzd'),
      depensesHorsPaieDzd: somme(horsPaie, 'montantDzd'),
      achatsUsdDzd: somme(ach, 'totalDzd'),
      achatsUsdCents: somme(ach, 'usdCents'),
      rembourseDzd,
      annuleRembourseDzd,
      rembourseNetDzd: rembourseDzd - annuleRembourseDzd,
      creancesDzd,
      nbSponsoring: res.nbSponsoring,
      nbVentes: res.nbVentes,
      nbEncaissements: enc.length,
      nbDepenses: horsPaie.length,
      nbRemboursements: rmb.length,
    },
    prive: {
      paieDzd: somme(paie, 'montantDzd'),
      depensesDzd: res.depensesDzd,
      resultatDzd: res.resultatDzd,
      liquideDzd: s.liquide,
      baridimobDzd: s.baridimob,
      usdtCents: s.usdt,
      ...(comptage ? { comptage: true } : {}),
    },
  };
}

const CHAMPS = {
  encaissements: { copie: ['clientId', 'clientNom', 'caisse', 'operationId'], oppose: ['montantDzd', 'montantUsdCents'] },
  ventes: { copie: ['clientId', 'clientNom', 'type', 'libelle'], oppose: ['prixDzd'] },
  depenses: { copie: ['categorie', 'libelle', 'caisse', 'employeId', 'periode', 'chargeFixeId', 'avanceId'], oppose: ['montantDzd', 'montantUsdCents'] },
  achatsUsd: { copie: ['taux', 'caisseDzd', 'fournisseur'], oppose: ['usdCents', 'totalDzd'] },
};

/** Écriture inverse d'une écriture d'un mois clos. `col` = collection de l'original ('operations' → vente négative). */
export function contrepassation(col, original, { date, motif } = {}) {
  const note = String(motif ?? '').trim().slice(0, 300);
  if (!note) throw new ErreurMetier('motif_requis', { champ: 'motif' });
  if (!estJour(date)) throw new ErreurMetier('date_invalide', { champ: 'date' });
  if (!original || original.inverseDe) throw new ErreurMetier('valeur_inconnue', { champ: 'inverseDe' });

  if (col === 'operations') {
    if (!STATUTS_REALISES.includes(original.statut)) throw new ErreurMetier('valeur_inconnue', { champ: 'statut' });
    return {
      collection: 'ventes',
      id: `inv_op_${original.id}`,
      doc: {
        clientId: original.clientId, clientNom: original.clientNom ?? '', date, type: 'autre',
        libelle: String(original.libelle ?? '').slice(0, 80), prixDzd: -entier(original.prixDzd), note,
        inverseDe: original.id, inverseCol: 'operations',
      },
      deltaSolde: -entier(original.prixDzd),
    };
  }
  const champs = CHAMPS[col];
  if (!champs) throw new ErreurMetier('valeur_inconnue', { champ: 'collection' });
  const doc = { date, note, inverseDe: original.id };
  for (const k of champs.copie) doc[k] = original[k] ?? (k === 'clientNom' || k === 'fournisseur' || k === 'libelle' ? '' : null);
  for (const k of champs.oppose) doc[k] = 0 - entier(original[k]);
  // D45 : l'inverse reste sur la page de l'original, sinon la page resterait « payée ».
  if (col === 'encaissements' && original.pageId !== undefined) doc.pageId = original.pageId;
  if (col === 'achatsUsd') {
    for (const k of ['plateforme', 'reference']) if (original[k] !== undefined) doc[k] = original[k];
  }
  const deltaSolde = col === 'encaissements' ? -doc.montantDzd : col === 'ventes' ? doc.prixDzd : 0;
  return { collection: col, id: `inv_${original.id}`, doc, deltaSolde };
}
