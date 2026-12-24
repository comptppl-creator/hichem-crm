// =============================================================================
// src/core/objectifs-semaine.js — « Objectifs de la semaine » (docs/ARCHITECTURE.md §47, décision D54).
// Logique pure : aucun DOM, aucun réseau, aucune horloge (les dates sont des arguments), arguments jamais modifiés.
//
// Semaine à l'heure d'Alger : du DIMANCHE au SAMEDI (définition et identifiant « AAAA-Sww » : core/semaine-dimanche.js).
// Objectifs = 4 nombres entiers (0 = pas d'objectif), type choisi dans une liste FIXE :
//   sponsors     sponsors créés (opérations + sponsors ouverts, hors annulés / « probleme » (annulés par l'équipe) / importés)
//   encaisseDzd  paiements encaissés en DA (somme de `montantDzd` des encaissements notés dans la semaine)
//   relances     relances de paiement tracées (collection `relances`, type « paiement »)
//   clients      clients contactés (clients distincts ayant une relance tracée, tous types)
// Deux sortes de documents `objectifsSemaine/…` : GLOBAL (id = semaine, uid null, lisible par l'admin seul : il contient un
// montant d'argent de la société) et PAR EMPLOYÉ (id = semaine_uid, lisible par cet employé). Aucun lien avec les primes.
//
//   semaineObjectifs(jour)          → {id, annee, numero, du, au}  (du = dimanche, au = samedi)
//   semaineDeMs(ms)                 → idem, à partir d'un instant (jour d'Alger)
//   estIdSemaine(id) / bornesDeId(id)
//   idDocument(semaine, uid)        → 'AAAA-Sww' ou 'AAAA-Sww_uid'
//   validerObjectifs(brut)          → {ok, valeurs:{sponsors,encaisseDzd,relances,clients}, erreurs}
//   progression({objectifs, uid, …données, du, au}) → lignes {type, objectif, fait, reste, pct, atteint} (types > 0 seulement)
// =============================================================================
import { ajouterJours, msDe } from './dates.js';
import { ErreurMetier } from './erreurs.js';
import { semaineDimanche, semaineDeMsDimanche, estIdSemaineDimanche, bornesIdDimanche, idIsoHerite } from './semaine-dimanche.js';

export const TYPES_OBJECTIF = Object.freeze(['sponsors', 'encaisseDzd', 'relances', 'clients']);
export const PLAFONDS = Object.freeze({ sponsors: 200, encaisseDzd: 100_000_000, relances: 500, clients: 500 });
/** Au plus 5 chiffres d'objectif sur l'accueil : un type = une ligne, donc 4 lignes au maximum par personne. */
export const MAX_LIGNES_ACCUEIL = 5;

const liste = (v) => (Array.isArray(v) ? v : []);
const entier = (v) => (Number.isSafeInteger(v) ? v : 0);

/** Semaine DIMANCHE → SAMEDI du jour donné : {id, annee, numero, du (dimanche), au (samedi)}. */
export const semaineObjectifs = semaineDimanche;
export const semaineDeMs = semaineDeMsDimanche;
export const estIdSemaine = estIdSemaineDimanche;
/** {du, au} (dimanche, samedi) d'une semaine « AAAA-Sww » ; lève `valeur_inconnue` si l'identifiant n'existe pas. */
export const bornesDeId = bornesIdDimanche;
export { idIsoHerite };

export const semainePrecedente = (id) => semaineDimanche(ajouterJours(bornesDeId(id).du, -7));
export const semaineSuivante = (id) => semaineDimanche(ajouterJours(bornesDeId(id).du, 7));

export function idDocument(semaine, uid = null) {
  if (!estIdSemaine(semaine)) throw new ErreurMetier('valeur_inconnue', { champ: 'semaine' });
  if (uid === null || uid === undefined || uid === '') return semaine;
  if (typeof uid !== 'string' || uid.length > 128) throw new ErreurMetier('valeur_inconnue', { champ: 'uid' });
  return `${semaine}_${uid}`;
}

/**
 * `brut` = { sponsors, encaisseDzd, relances, clients } en nombres ou en textes de chiffres ('' / absent = 0 = pas d'objectif).
 * Entiers ≥ 0, plafonnés (PLAFONDS). Aucun autre type n'est accepté.
 */
export function validerObjectifs(brut) {
  const erreurs = [];
  const valeurs = {};
  const b = brut && typeof brut === 'object' ? brut : {};
  for (const k of Object.keys(b)) if (!TYPES_OBJECTIF.includes(k)) erreurs.push({ champ: k, code: 'valeur_inconnue' });
  for (const type of TYPES_OBJECTIF) {
    let v = b[type];
    if (typeof v === 'string') {
      const s = v.replace(/[\s\u00a0\u202f]/g, '');
      if (s === '') v = 0;
      else if (/^\d{1,12}$/.test(s)) v = Number(s);
      else { erreurs.push({ champ: type, code: 'entier_attendu' }); continue; }
    }
    if (v === undefined || v === null) v = 0;
    if (!Number.isInteger(v)) { erreurs.push({ champ: type, code: 'entier_attendu' }); continue; }
    if (v < 0) { erreurs.push({ champ: type, code: 'positif_attendu' }); continue; }
    if (v > PLAFONDS[type]) { erreurs.push({ champ: type, code: 'trop_grand' }); continue; }
    valeurs[type] = v;
  }
  return { ok: erreurs.length === 0, valeurs, erreurs };
}

/** Document à écrire (le serveur pose `majLe`). `uid` null = objectifs globaux. */
export function construireObjectifs({ semaine, uid = null, valeurs, auteur }) {
  const v = validerObjectifs(valeurs);
  if (!v.ok) throw new ErreurMetier(v.erreurs[0].code, { champ: v.erreurs[0].champ });
  idDocument(semaine, uid);
  if (typeof auteur !== 'string' || auteur === '') throw new ErreurMetier('profil_absent');
  return { semaine, uid: uid || null, ...v.valeurs, majPar: auteur };
}

/** Objectifs (valeurs entières) d'un document lu ; absent ou illisible → tout à 0. */
export function objectifsDe(doc) {
  const r = {};
  for (const type of TYPES_OBJECTIF) {
    const v = doc?.[type];
    r[type] = Number.isInteger(v) && v >= 0 && v <= PLAFONDS[type] ? v : 0;
  }
  return r;
}

const instant = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : (v && typeof v.toMillis === 'function' ? v.toMillis() : null));

/**
 * Chiffres « fait » d'une personne (`uid` renseigné) ou de toute l'équipe (`uid` null) entre `du` et `au` (jours d'Alger,
 * bornes comprises). Sources : celles que l'accueil lit déjà ou lit d'un coup borné (voir data/objectifs.js).
 */
export function realise({ uid = null, du, au, operations = [], sponsorsOuverts = [], encaissements = [], relances = [] } = {}) {
  const debut = msDe(du);
  const fin = msDe(ajouterJours(au, 1));
  const siens = (x, champ) => (uid === null || x?.[champ] === uid);
  const dansSemaine = (x) => { const m = instant(x?.createdAt); return m !== null && m >= debut && m < fin; };
  const creeCompte = (x) => x && x.source !== 'import' && x.statut !== 'annule' && x.statut !== 'probleme' && dansSemaine(x) && siens(x, 'createdBy');
  const sponsors = liste(operations).filter(creeCompte).length + liste(sponsorsOuverts).filter(creeCompte).length;
  const encaisseDzd = liste(encaissements)
    .filter((e) => e && e.source !== 'import' && typeof e.date === 'string' && e.date >= du && e.date <= au && siens(e, 'createdBy'))
    .reduce((s, e) => s + Math.max(0, entier(e.montantDzd)), 0);
  const dansRel = liste(relances).filter((r) => r && typeof r.jour === 'string' && r.jour >= du && r.jour <= au && siens(r, 'uid'));
  return {
    sponsors, encaisseDzd,
    relances: dansRel.filter((r) => r.type === 'paiement').length,
    clients: new Set(dansRel.map((r) => r.clientId).filter(Boolean)).size,
  };
}

/** Lignes de progression des seuls types dont l'objectif est > 0, dans l'ordre fixe TYPES_OBJECTIF. */
export function progression({ objectifs, ...donnees } = {}) {
  const o = objectifsDe(objectifs);
  const fait = realise(donnees);
  return TYPES_OBJECTIF.filter((type) => o[type] > 0).map((type) => {
    const objectif = o[type];
    const f = fait[type];
    return { type, objectif, fait: f, reste: Math.max(0, objectif - f), pct: Math.min(100, Math.floor((f * 100) / objectif)), atteint: f >= objectif };
  });
}
