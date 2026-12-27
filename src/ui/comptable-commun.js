// Lot 4 — éléments partagés par « Clôture du mois » (admin) et l'écran « comptable » (lecture seule).
import * as C from './composants.js';
import { t, formatDate, aCle } from '../i18n/index.js';
import { formatDzd, formatUsd } from '../core/money.js';

export const libMois = (m) => `${m.slice(5, 7)}/${m.slice(0, 4)}`;

const MONTANTS = ['caDzd', 'coutPubDzd', 'margeBruteDzd', 'encaisseDzd', 'depensesHorsPaieDzd', 'achatsUsdDzd', 'achatsUsdCents',
  'rembourseDzd', 'annuleRembourseDzd', 'rembourseNetDzd', 'creancesDzd'];
const PRIVES = ['paieDzd', 'depensesDzd', 'resultatDzd', 'liquideDzd', 'baridimobDzd', 'usdtCents'];
const argent = (cle, v) => C.isoler(cle.endsWith('Cents') ? formatUsd(v) : formatDzd(v));

/** Totaux d'un mois ; `prive` (dirigeant seulement) ajoute la paie, le résultat et les soldes de fin de mois. */
export function blocTotaux(totaux, prive, id) {
  const ligne = (cle, v, mention = null) => C.ligneCliquable({ id: `cm-${id}-${cle}`, titre: t(`cm.total.${cle}`), detail: [argent(cle, v), mention].filter(Boolean).join(' · ') });
  // Caisses reprises du comptage saisi au nouveau départ (et non calculées) : dit sur chaque ligne de caisse.
  const caisse = (k) => prive.comptage === true && ['liquideDzd', 'baridimobDzd', 'usdtCents'].includes(k);
  const lignes = [...MONTANTS.map((k) => ligne(k, totaux[k])),
    ...(prive ? PRIVES.map((k) => ligne(k, prive[k], caisse(k) ? t('cm.comptage') : null)) : [])];
  return C.liste(lignes, { etiquette: t('cm.totaux') });
}

const PRESENTATION = {
  operations: (o) => [o.jourExecution, o.prixDzd, [o.clientNom, o.libelle]],
  ventes: (v) => [v.date, v.prixDzd, [v.clientNom, v.libelle, v.inverseDe ? v.note : null]],
  encaissements: (e) => [e.date, e.montantDzd, [e.clientNom, t(`caisse.${e.caisse}`), e.inverseDe ? e.note : null]],
  depenses: (d) => [d.date, d.montantDzd, [d.libelle || (aCle(`categorie.${d.categorie}`) ? t(`categorie.${d.categorie}`) : d.categorie), d.inverseDe ? d.note : null]],
  achatsUsd: (a) => [a.date, a.totalDzd, [C.isoler(formatUsd(a.usdCents)), a.fournisseur, a.inverseDe ? a.note : null]],
  remboursements: (r) => [r.date, r.montantDzd, [r.clientNom, t(`cm.rmb.${r.type}`), r.motif]],
  mouvementsCaisse: (m) => [m.date, m.montant, [m.motif]],
};

/** Lignes d'écritures, par type puis par date. `action(col, ecriture, titre)` facultatif (admin). */
export function lignesEcritures(ecritures, { cols = Object.keys(PRESENTATION), action } = {}) {
  return cols.flatMap((col) => [...(ecritures[col] ?? [])]
    .sort((a, b) => String(a.date ?? a.jourExecution).localeCompare(String(b.date ?? b.jourExecution)))
    .map((x) => {
      const [date, montant, textes] = PRESENTATION[col](x);
      const titre = [t(`cm.type.${col}`), ...textes].filter(Boolean).join(' · ');
      const montantTexte = col === 'mouvementsCaisse' && x.caisse === 'usdt' ? formatUsd(montant) : formatDzd(montant);
      return C.ligneCliquable({ id: `ecr-${x.id}`, titre, detail: [formatDate(date), C.isoler(montantTexte)].join(' · '),
        action: action?.(col, x, titre) ?? undefined });
    }));
}
