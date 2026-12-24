// Ce que claude doit répondre (les valeurs RÉELLES lues sur la plateforme) et le calcul du verdict.
// Claude ne juge rien : la comparaison est faite ici, avec la même logique que le CRM (core/verification.js).
import { estJour } from '../../../src/core/dates.js';
import { evaluerVerification, verdictDe, etatDeVerdict } from '../../../src/core/verification.js';
import { GENRES, PLACEMENTS, AGE_MIN, AGE_MAX } from '../../../src/core/ciblage.js';

export const RAISONS = ['campagne_introuvable', 'plusieurs_candidates', 'compte_inaccessible', 'outil_indisponible', 'donnee_manquante'];
const AUTRES = ['audience_network', 'messenger', 'threads', 'pangle', 'autre'];
const RE_ID = /^[A-Za-z0-9_.:-]{1,64}$/;

const nul = (type) => ({ type: [type, 'null'] });
const liste = (items, maxItems) => ({ type: 'array', items, maxItems });
const PROPRIETES = {
  trouve: { type: 'boolean' },
  raison: { enum: [...RAISONS, null] },
  budgetUsdCents: nul('integer'),
  devise: nul('string'),
  dateDebut: nul('string'),
  dateFin: nul('string'),
  ageMin: nul('integer'),
  ageMax: nul('integer'),
  genre: { enum: GENRES },
  placements: liste({ enum: PLACEMENTS }, PLACEMENTS.length),
  autresPlacements: liste({ enum: AUTRES }, AUTRES.length),
  campagnes: liste({ type: 'string' }, 10),
};
export const SCHEMA = { type: 'object', properties: PROPRIETES, required: Object.keys(PROPRIETES), additionalProperties: false };

const entierOuNul = (v, min, max) => v === null || (Number.isSafeInteger(v) && v >= min && v <= max);
const listeDe = (v, permis) => Array.isArray(v) && v.every((x) => permis.includes(x)) && new Set(v).size === v.length;
const CONTROLES = {
  trouve: (v) => typeof v === 'boolean',
  raison: (v) => v === null || RAISONS.includes(v),
  budgetUsdCents: (v) => entierOuNul(v, 0, 100_000_000_00),
  devise: (v) => v === null || (typeof v === 'string' && /^[A-Z]{3}$/.test(v)),
  dateDebut: (v) => v === null || estJour(v),
  dateFin: (v) => v === null || estJour(v),
  ageMin: (v) => entierOuNul(v, AGE_MIN, AGE_MAX),
  ageMax: (v) => entierOuNul(v, AGE_MIN, AGE_MAX),
  genre: (v) => GENRES.includes(v),
  placements: (v) => listeDe(v, PLACEMENTS),
  autresPlacements: (v) => listeDe(v, AUTRES),
  campagnes: (v) => Array.isArray(v) && v.length <= 10 && v.every((x) => typeof x === 'string' && RE_ID.test(x)),
};

export function validerExtraction(x) {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return { ok: false, erreurs: ['document'] };
  const erreurs = Object.keys(x).filter((k) => !Object.hasOwn(CONTROLES, k));
  for (const [k, controle] of Object.entries(CONTROLES)) if (!Object.hasOwn(x, k) || !controle(x[k])) erreurs.push(k);
  return { ok: erreurs.length === 0, erreurs };
}

/**
 * { ok:true, reponse:{etat, verdict, criteres} } ou { ok:false, code } : on n'écrit JAMAIS un verdict sur une donnée absente.
 * `liees` = identifiants des campagnes confirmées dans le CRM (vide si aucune).
 */
export function construireVerdict(demande, x, { liees = [] } = {}) {
  const non = (code) => ({ ok: false, code });
  if (!x.trouve) return non(x.raison ?? 'donnee_manquante');
  if (x.devise !== 'USD') return non('devise_non_usd');
  if (x.budgetUsdCents === null || x.dateDebut === null || !x.campagnes.length) return non('donnee_manquante');
  if (!x.placements.length && !x.autresPlacements.length) return non('donnee_manquante');
  if (liees.length && [...liees].sort().join() !== [...x.campagnes].sort().join()) return non('campagnes_differentes');
  if (!Number.isSafeInteger(demande.budgetCrmUsdCents)) return non('budget_crm_absent');

  // Ce que le CRM ne précise pas (âge « sans limite », aucun placement coché) n'est pas une erreur de saisie.
  const att = demande.ciblageAttendu ?? {};
  const libre = !(att.placements ?? []).length;
  const { criteres } = evaluerVerification(demande, {
    ...x,
    ageMin: att.ageMin == null ? null : x.ageMin,
    ageMax: att.ageMax == null ? null : x.ageMax,
    placements: libre ? [] : x.placements,
  });
  const c = criteres.ciblage;
  c.reel = { ageMin: x.ageMin, ageMax: x.ageMax, genre: x.genre, placements: PLACEMENTS.filter((p) => x.placements.includes(p)) };
  if (!libre && x.autresPlacements.length) {
    c.ecarts.push(`placements en plus : ${x.autresPlacements.join('/')}`);
    c.ok = false;
  }
  const verdict = verdictDe(criteres);
  return { ok: true, reponse: { etat: etatDeVerdict(verdict), verdict, criteres } };
}
