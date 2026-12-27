// Comptes À NOUS (clients.compteNous) : on les sponsorise comme des clients mais rien n'est facturé (prix 0) ; leur coût est
// de la pub pour nous. Logique pure : historique et « retour sur investissement » (estimation).
import { usdCentsVersDzd, entier, round2 } from './money.js';
import { jourDe, ajouterJours, moisDe } from './dates.js';
import { STATUTS_REALISES } from './constants.js';

export const estCompteNous = (c) => c?.compteNous === true;

const cout = (o) => {
  try { return entier(o.budgetUsdCents) > 0 ? usdCentsVersDzd(entier(o.budgetUsdCents), o.tauxAchat) : 0; } catch { return 0; }
};
const dans = (j, du, au) => typeof j === 'string' && j >= du && j <= au;
const realisee = (o, du, au) => o && STATUTS_REALISES.includes(o.statut) && dans(o.jourExecution, du, au);

/** Pub faite sur nos comptes dans la période : dollars et DA (au taux d'achat figé sur chaque sponsoring). */
export function coutPubNous(operations, idsNous, du, au) {
  let usdCents = 0; let dzd = 0;
  for (const o of operations ?? []) if (realisee(o, du, au) && idsNous.has(o.clientId)) { usdCents += entier(o.budgetUsdCents); dzd += cout(o); }
  return { usdCents, dzd };
}

/** [ce mois jusqu'à `today`, mêmes jours du mois dernier] : pub, ventes clients, nouveaux clients, DA de ventes pour 1 DA de pub. */
export function retourPub({ operations = [], ventes = [], clients = [] } = {}, today) {
  const idsNous = new Set(clients.filter(estCompteNous).map((c) => c.id));
  const finAvant = ajouterJours(`${moisDe(today)}-01`, -1);
  const jour = today.slice(8, 10);
  const auAvant = `${moisDe(finAvant)}-${jour}` < finAvant ? `${moisDe(finAvant)}-${jour}` : finAvant;
  return [[`${moisDe(today)}-01`, today], [`${moisDe(finAvant)}-01`, auAvant]].map(([du, au]) => {
    const pub = coutPubNous(operations, idsNous, du, au);
    let ventesDzd = 0;
    for (const o of operations) if (realisee(o, du, au) && !idsNous.has(o.clientId)) ventesDzd += entier(o.prixDzd);
    for (const v of ventes) if (v && dans(v.date, du, au) && !idsNous.has(v.clientId)) ventesDzd += entier(v.prixDzd);
    const nouveaux = clients.filter((c) => !estCompteNous(c) && Number.isSafeInteger(c.createdAt) && dans(jourDe(c.createdAt), du, au)).length;
    return { du, au, pubUsdCents: pub.usdCents, pubDzd: pub.dzd, ventesDzd, nouveaux, ratio: pub.dzd > 0 ? round2(ventesDzd / pub.dzd) : 0 };
  });
}
