// Comptage « à l'aveugle » : ni l'équipe ni les documents qu'elle lit ne portent de solde théorique (la paie, qui y entre,
// lui est cachée). Le dirigeant calcule théorique et écart à l'affichage, sans jamais les enregistrer.
import { chargerCaisses } from './chargements.js';
import { lireReglages } from './reglages.js';
import { sessionCourante } from './session.js';
import { lignesCaisse, ouvertureDepuisReglages } from '../core/ledger.js';
import { theorique, partagerEnCours } from '../core/cloture-caisse.js';
import { estJour } from '../core/dates.js';

const instantDe = (v) => (typeof v === 'number' ? v : (v && typeof v.toMillis === 'function' ? v.toMillis() : Date.now()));

// Quota : l'accueil du dirigeant demande le calcul plusieurs fois en même temps → une seule lecture des caisses.
let reglagesLus = null;
const lignesDepuis = partagerEnCours(async () => {
  const depuis = reglagesLus.caisses.depuis;
  return lignesCaisse(await chargerCaisses(reglagesLus), { depuis });
});

/** `(jour, instant, caisse)` → solde théorique, ou null (compte non admin, pas de date de départ, lecture impossible). */
async function calculateur() {
  if (!sessionCourante()?.estAdmin) return null;
  try {
    const reglages = await lireReglages();
    const depuis = reglages?.caisses?.depuis ?? null;
    if (!estJour(depuis)) return null;
    reglagesLus = reglages;
    const lignes = await lignesDepuis(depuis);
    const ouverture = ouvertureDepuisReglages(reglages.caisses);
    return (jour, instant, caisse) => (jour < depuis ? null
      : theorique({ lignes, ouvertureLiquide: ouverture[caisse], jour, instant, caisse }));
  } catch { return null; }
}

const aCalculer = (c) => c && c.theoriqueDzd == null && Number.isSafeInteger(c.montantDzd) && estJour(c.date);

export async function completerComptages(comptages) {
  if (!comptages.some(aCalculer)) return comptages;
  const calcul = await calculateur();
  if (!calcul) return comptages;
  return comptages.map((c) => {
    const th = aCalculer(c) ? calcul(c.date, instantDe(c.creeLe), 'liquide') : null;
    return th === null ? c : { ...c, theoriqueDzd: th, ecartDzd: c.montantDzd - th };
  });
}

const CAISSES_COMPTEES = ['liquide', 'baridimob'];
const rapportACalculer = (s) => s && estJour(s.jour)
  && CAISSES_COMPTEES.some((k) => Number.isSafeInteger(s.caisseComptee?.[`${k}Dzd`]) && s.caisseTheorique?.[`${k}Dzd`] == null);

export async function completerServices(services, { depuisJour = null } = {}) {
  const retenu = (s) => rapportACalculer(s) && (!depuisJour || s.jour >= depuisJour);
  if (!services.some(retenu)) return services;
  const calcul = await calculateur();
  if (!calcul) return services;
  return services.map((s) => {
    if (!retenu(s)) return s;
    const caisseTheorique = { ...s.caisseTheorique };
    const ecart = { ...s.ecart };
    for (const k of CAISSES_COMPTEES) {
      const comptee = s.caisseComptee?.[`${k}Dzd`];
      if (!Number.isSafeInteger(comptee)) continue;
      const th = calcul(s.jour, instantDe(s.compteLe ?? s.createdAt), k);
      if (th === null) continue;
      caisseTheorique[`${k}Dzd`] = th;
      ecart[`${k}Dzd`] = comptee - th;
    }
    return { ...s, caisseTheorique, ecart };
  });
}
