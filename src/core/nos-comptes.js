// « Nos comptes à sponsoriser » : de la pub pour NOUS. Ni client, ni vente, ni dette, ni chiffre d'affaires :
// une dépense « Pub pour nous » payée en dollars (caisse usdt). Logique pure.
import { usdCentsVersDzd, entier } from './money.js';
import { estJour } from './dates.js';

const PREFIXE = 'compte:';
export const estDepenseCompte = (d) => String(d?.note ?? '').startsWith(PREFIXE);

export function depenseCompte({ compte, usdCents, date, taux }) {
  return {
    date, categorie: 'pub_interne', libelle: `Pub pour nous — ${compte.nom}`.slice(0, 80), caisse: 'usdt',
    montantDzd: usdCentsVersDzd(usdCents, taux), montantUsdCents: usdCents, note: `${PREFIXE}${compte.id}`,
  };
}

export function erreursLancement({ usdCents, date }, { today, depuis = null, verrouCompta = null }) {
  const e = [];
  if (!Number.isSafeInteger(usdCents) || usdCents <= 0) e.push({ champ: 'montant', code: Number.isNaN(usdCents) ? 'montant_invalide' : 'positif_attendu' });
  if (!estJour(date)) e.push({ champ: 'date', code: 'date_invalide' });
  else if (date > today) e.push({ champ: 'date', code: 'date_future' });
  else if (verrouCompta && date < verrouCompta) e.push({ champ: 'date', code: 'date_verrouillee' });
  else if (depuis && date < depuis) e.push({ champ: 'date', code: 'date_verrouillee' });
  return e;
}

/** Lancements d'un compte, du plus récent au plus ancien ; un lancement annulé reste affiché et ne compte plus. */
export function lancementsDe(compteId, depenses) {
  const annules = new Set((depenses ?? []).filter((d) => d?.inverseDe).map((d) => d.inverseDe));
  const lignes = (depenses ?? []).filter((d) => d && !d.inverseDe && d.note === `${PREFIXE}${compteId}`)
    .map((d) => ({ ...d, annule: annules.has(d.id) }))
    .sort((a, b) => String(b.date).localeCompare(String(a.date)) || entier(b.createdAt) - entier(a.createdAt));
  return { lignes, totalUsdCents: lignes.reduce((s, d) => s + (d.annule ? 0 : entier(d.montantUsdCents)), 0) };
}
