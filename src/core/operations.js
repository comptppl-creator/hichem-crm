// Sponsoring : création, transitions, campagnes, doublons, indicateurs (docs/ARCHITECTURE.md §7.12).
import { estProlongation } from './prolongation.js';
import { EXECUTANTS, DEFAUTS_REGLAGES } from './constants.js';
import { ErreurMetier } from './erreurs.js';
import { entier, arrondi, round1, usdCentsVersDzd, margeParDollar } from './money.js';
import { jourDe, ajouterJours, joursEntre, minutesEntre, dansPeriode, estJour } from './dates.js';
import { normaliser } from './text.js';
import { champCampagne } from './campagne-nom.js';
import { champPageId } from './par-page.js';
import { tachesParEmploye } from './bonuses.js';
import { estRecapSponsorOuvert } from './sponsors-ouverts.js';
import { compteDansDette } from './debts.js';

/** Tolérance pour une date d'exécution dans le futur (horloges décalées). */
const AVANCE_MAX_MS = 5 * 60_000;
const MOTIF_MAX = 200;

export const TRANSITIONS = Object.freeze({
  en_attente: Object.freeze(['lance', 'probleme']),
  lance: Object.freeze(['verifie', 'probleme']),
  verifie: Object.freeze(['termine', 'probleme']),
  probleme: Object.freeze(['en_attente', 'lance']),
  termine: Object.freeze([]),
});

const estMs = (v) => Number.isSafeInteger(v);
const estTexteNonVide = (v) => typeof v === 'string' && v.trim() !== '';
const estExecutant = (v) => typeof v === 'string' && EXECUTANTS.includes(v);
const nn = (v) => (v === undefined ? null : v);

export function peutPasser(de, vers) {
  return typeof de === 'string' && Object.prototype.hasOwnProperty.call(TRANSITIONS, de)
    && TRANSITIONS[de].includes(vers);
}

function verifierExecutant(executePar) {
  if (executePar === undefined || executePar === null || executePar === '') {
    throw new ErreurMetier('executant_requis', { champ: 'executePar' });
  }
  if (!estExecutant(executePar)) {
    throw new ErreurMetier('valeur_inconnue', { champ: 'executePar', valeur: executePar });
  }
}

function verifierDateExecution(dateExecution, now) {
  if (!estMs(dateExecution)) throw new ErreurMetier('date_execution_requise', { champ: 'dateExecution' });
  if (estMs(now) && dateExecution > now + AVANCE_MAX_MS) {
    throw new ErreurMetier('date_future', { champ: 'dateExecution' });
  }
}

/**
 * Construit le document complet d'une nouvelle opération.
 * `executePar` n'a JAMAIS de valeur par défaut : absent → `executant_requis`.
 */
export function nouvelleOperation(saisie, { uid, now, today } = {}) {
  const s = saisie ?? {};
  verifierExecutant(s.executePar);
  if (!estTexteNonVide(uid)) throw new ErreurMetier('requis', { champ: 'uid' });
  if (!estMs(now)) throw new ErreurMetier('requis', { champ: 'now' });
  if (!estJour(today)) throw new ErreurMetier('date_invalide', { champ: 'today' });

  const lance = s.lanceMaintenant === true;
  let dateExecution = null;
  if (lance) {
    verifierDateExecution(s.dateExecution, now);
    dateExecution = s.dateExecution;
  }
  return {
    clientId: nn(s.clientId),
    clientNom: nn(s.clientNom),
    offreId: nn(s.offreId),
    libelle: nn(s.libelle),
    plateforme: nn(s.plateforme),
    comptePubId: nn(s.comptePubId),
    prixDzd: nn(s.prixDzd),
    budgetUsdCents: nn(s.budgetUsdCents),
    tauxAchat: nn(s.tauxAchat),
    dureeJours: nn(s.dureeJours),
    date: today,
    commandeLe: estMs(s.commandeLe) ? s.commandeLe : now,
    statut: lance ? 'lance' : 'en_attente',
    executePar: s.executePar,
    enregistrePar: uid,
    dateExecution,
    jourExecution: dateExecution === null ? null : jourDe(dateExecution),
    verifiePar: null,
    verifieParUid: null,
    verifieLe: null,
    erreur: null,
    nbErreurs: 0,
    termineLe: null,
    stockUsd: true,
    note: typeof s.note === 'string' ? s.note : '',
    source: 'app',
    createdAt: now,
    createdBy: uid,
    updatedAt: now,
    updatedBy: uid,
    ...champCampagne(s.campagne),      // D44 : nom de la campagne, facultatif (absent si vide)
    ...champPageId(s.pageId),          // D45 : page du client (client.pages), facultative (absente si vide)
  };
}

const RAZ_VERIFICATION = { verifiePar: null, verifieParUid: null, verifieLe: null };

/** Patch à appliquer à `op` pour passer au statut `vers`. Lève ErreurMetier. */
export function transitionOperation(op, vers, params = {}) {
  const o = op ?? {};
  const { uid, now, membreConnecte = null, verifiePar, motif, dateExecution } = params ?? {};
  if (!peutPasser(o.statut, vers)) {
    throw new ErreurMetier('transition_interdite', { de: o.statut ?? null, vers: vers ?? null });
  }
  const patch = { statut: vers, updatedAt: now, updatedBy: uid };

  if (vers === 'lance') {
    verifierDateExecution(dateExecution, now);
    patch.dateExecution = dateExecution;
    patch.jourExecution = jourDe(dateExecution);
    if (o.statut === 'probleme') Object.assign(patch, RAZ_VERIFICATION);
  } else if (vers === 'verifie') {
    if (verifiePar === undefined || verifiePar === null || verifiePar === '') {
      throw new ErreurMetier('verificateur_requis', { champ: 'verifiePar' });
    }
    if (!estExecutant(verifiePar)) {
      throw new ErreurMetier('valeur_inconnue', { champ: 'verifiePar', valeur: verifiePar });
    }
    if (verifiePar === o.executePar) {
      throw new ErreurMetier('verificateur_identique', { champ: 'verifiePar' });
    }
    if (membreConnecte !== null && membreConnecte !== undefined && membreConnecte !== verifiePar) {
      throw new ErreurMetier('refuse', { champ: 'verifiePar', membreConnecte });
    }
    patch.verifiePar = verifiePar;
    patch.verifieParUid = uid;
    patch.verifieLe = now;
  } else if (vers === 'probleme') {
    const m = typeof motif === 'string' ? motif.trim() : '';
    if (m === '' || m.length > MOTIF_MAX) throw new ErreurMetier('motif_requis', { champ: 'motif' });
    patch.erreur = { motif: m, le: now, parUid: uid };
    patch.nbErreurs = entier(o.nbErreurs) + 1;
  } else if (vers === 'termine') {
    if (!estTexteNonVide(o.verifiePar)) throw new ErreurMetier('verificateur_requis', { champ: 'verifiePar' });
    patch.termineLe = now;
  } else if (vers === 'en_attente') {
    // seule origine possible : probleme (relance après correction)
    patch.dateExecution = null;
    patch.jourExecution = null;
    Object.assign(patch, RAZ_VERIFICATION);
  }
  return patch;
}

/** Variation du solde client causée par la transition. */
export function effetDette(op, patch) {
  const de = op?.statut;
  const vers = patch?.statut;
  if (vers === undefined || vers === de) return 0;
  const du = (statut) => (compteDansDette({ ...op, statut }) ? entier(op?.prixDzd) : 0);
  return du(vers) - du(de);
}

/** Campagne de diffusion : dernierJour = début + durée − 1 (décision D3). */
export function campagne(op, today) {
  // Lot 11 : une ligne de prolongation n'est pas une campagne à part ; ses jours sont cumulés sur le sponsoring d'origine.
  if (!op || estProlongation(op) || !estJour(op.jourExecution) || !estJour(today)) return null;
  const duree = Math.max(1, entier(op.dureeJours)) + Math.max(0, entier(op.suite?.jours));
  const debut = op.jourExecution;
  // Arrêté par le client : la campagne finit le jour de l'arrêt.
  const prevu = ajouterJours(debut, duree - 1);
  const arrete = op.arret?.le ? jourDe(op.arret.le) : null;
  const dernierJour = arrete && arrete < prevu ? arrete : prevu;
  let etat = 'en_cours';
  if (today < debut) etat = 'a_venir';
  else if (today > dernierJour || arrete) etat = 'finie';
  return { debut, dernierJour, etat, joursRestants: Math.max(0, joursEntre(today, dernierJour)) };
}

function memeOffre(a, b) {
  const oa = a.offreId ?? null;
  const ob = b.offreId ?? null;
  if (ob !== null) return oa === ob;
  return oa === null && normaliser(a.libelle) === normaliser(b.libelle);
}

/** Avertissements à confirmer avant l'enregistrement (jamais bloquants). */
export function avertissementsOperation(saisie, { operations = [], client = null, reglages = null, now } = {}) {
  const s = saisie ?? {};
  const r = reglages ?? {};
  const doublonMinutes = Number.isFinite(r.doublonMinutes) ? r.doublonMinutes : DEFAUTS_REGLAGES.doublonMinutes;
  const margeMin = Number.isFinite(r.margeMinDzdParUsd) ? r.margeMinDzdParUsd : DEFAUTS_REGLAGES.margeMinDzdParUsd;
  const prix = entier(s.prixDzd);
  const budget = entier(s.budgetUsdCents);
  const res = [];

  if (estMs(now)) {
    const limite = now - doublonMinutes * 60_000;
    const doublons = (operations ?? []).filter((o) => o && o.clientId === s.clientId
      && s.clientId !== undefined && s.clientId !== null
      && entier(o.prixDzd) === prix && Number.isSafeInteger(o.prixDzd)
      && memeOffre(o, s) && estMs(o.createdAt) && o.createdAt >= limite);
    if (doublons.length > 0) {
      const recent = doublons.reduce((a, b) => (b.createdAt > a.createdAt ? b : a));
      res.push({ code: 'doublon', vars: {
        operationId: recent.id ?? null, minutes: Math.max(0, minutesEntre(recent.createdAt, now)), n: doublons.length,
      } });
    }
  }

  const marge = margeParDollar(s.prixDzd, s.budgetUsdCents, s.tauxAchat);
  if (marge !== null && marge < margeMin) {
    res.push({ code: 'marge_faible', vars: { margeParDollar: marge, min: margeMin } });
  }

  if (budget > 0 && typeof s.tauxAchat === 'number' && Number.isFinite(s.tauxAchat) && s.tauxAchat > 0) {
    const cout = usdCentsVersDzd(budget, s.tauxAchat);
    if (prix < cout) res.push({ code: 'vente_a_perte', vars: { prixDzd: prix, coutDzd: cout } });
  }

  if (client && entier(client.creditMaxDzd) > 0) {
    const paiement = Math.max(0, entier(s.paiement?.montantDzd));
    const apres = entier(client.soldeDzd) + prix - paiement;
    if (apres > client.creditMaxDzd) {
      res.push({ code: 'plafond_depasse', vars: { soldeApresDzd: apres, creditMaxDzd: client.creditMaxDzd } });
    }
  }
  return res;
}

/** Minutes entre la commande et le lancement ; null sans dateExecution. */
export function delaiLancementMinutes(op) {
  if (!op || !estMs(op.dateExecution)) return null;
  const depart = estMs(op.commandeLe) ? op.commandeLe : (estMs(op.createdAt) ? op.createdAt : null);
  if (depart === null) return null;
  return Math.max(0, minutesEntre(depart, op.dateExecution));
}

function estVerifiee(o) {
  return estExecutant(o.verifiePar) && o.verifiePar !== o.executePar && estMs(o.verifieLe);
}

/** Traçabilité complète : qui a fait, qui a enregistré, quand, qui a vérifié, et pourquoi en cas d'erreur. */
export function estTracable(op) {
  if (!op) return false;
  return estExecutant(op.executePar)
    && estTexteNonVide(op.enregistrePar)
    && estMs(op.dateExecution)
    && estVerifiee(op)
    && (entier(op.nbErreurs) === 0 || estTexteNonVide(op.erreur?.motif));
}

const pct = (n, total) => (total > 0 ? round1(n * 100 / total) : null);

function mediane(valeurs) {
  if (valeurs.length === 0) return null;
  const v = [...valeurs].sort((a, b) => a - b);
  const mil = Math.floor(v.length / 2);
  return v.length % 2 === 1 ? v[mil] : arrondi((v[mil - 1] + v[mil]) / 2);
}

function perimetre(operations, du, au, executePar) {
  return (operations ?? []).filter((o) => o && typeof o.jourExecution === 'string'
    && dansPeriode(o.jourExecution, du, au)
    && (executePar !== null && executePar !== undefined ? o.executePar === executePar : estExecutant(o.executePar)));
}

/** Indicateurs de qualité d'une période (et d'un membre si `executePar` est donné). */
export function indicateurs({ operations = [], reclamations = [], services = [] } = {}, { du = null, au = null, executePar = null } = {}) {
  const E = perimetre(operations, du, au, executePar);
  const n = E.length;
  const enErreur = E.filter((o) => entier(o.nbErreurs) > 0).length;

  // Le récapitulatif d'un sponsor ouvert (D20) n'a pas de « délai de lancement » : exclu.
  const delais = E.filter((o) => o.source === 'app' && !estRecapSponsorOuvert(o))
    .map(delaiLancementMinutes).filter((d) => d !== null);
  const delai = {
    n: delais.length,
    moyenneMin: delais.length ? arrondi(delais.reduce((a, b) => a + b, 0) / delais.length) : null,
    medianeMin: mediane(delais),
  };

  const verifiees = E.filter(estVerifiee).length;
  const tracables = E.filter(estTracable).length;

  const filtre = executePar !== null && executePar !== undefined;
  const svc = (services ?? []).filter((s) => s && typeof s.jour === 'string' && dansPeriode(s.jour, du, au)
    && (!filtre || s.membre === executePar));
  let dernier = null;
  for (const s of svc) {
    if (dernier === null || s.jour > dernier.jour
      || (s.jour === dernier.jour && entier(s.updatedAt) > entier(dernier.updatedAt))) dernier = s;
  }

  const recl = (reclamations ?? []).filter((r) => r && typeof r.date === 'string' && dansPeriode(r.date, du, au)
    && (!filtre || r.executePar === executePar));

  return {
    executes: n,
    enErreur,
    tauxErreurPct: pct(enErreur, n),
    delai,
    verifiees,
    verifieesPct: pct(verifiees, n),
    enAttenteFinService: {
      rapports: svc.length,
      total: svc.reduce((t, s) => t + entier(s.nbEnAttenteFin), 0),
      dernier: dernier === null ? null : entier(dernier.nbEnAttenteFin),
    },
    tracables,
    tracablesPct: pct(tracables, n),
    reclamations: { total: recl.length, ouvertes: recl.filter((r) => r.statut === 'ouverte').length },
  };
}

/** Une ligne par exécutant : exécutés, erreurs, vérifications faites, tâches, réclamations. */
export function performanceMembres({ operations = [], reclamations = [], tachesPerf = [] } = {}, { du = null, au = null } = {}) {
  const taches = tachesParEmploye(operations ?? [], tachesPerf ?? [], du, au);
  return EXECUTANTS.map((membre) => {
    const E = perimetre(operations, du, au, membre);
    const erreurs = E.filter((o) => entier(o.nbErreurs) > 0).length;
    const verificationsFaites = (operations ?? []).filter((o) => o && o.verifiePar === membre
      && estMs(o.verifieLe) && dansPeriode(jourDe(o.verifieLe), du, au)).length;
    const nbRecl = (reclamations ?? []).filter((r) => r && r.executePar === membre
      && typeof r.date === 'string' && dansPeriode(r.date, du, au)).length;
    return {
      membre,
      executes: E.length,
      erreurs,
      tauxErreurPct: pct(erreurs, E.length),
      verificationsFaites,
      taches: taches.get(membre) ?? 0,
      reclamations: nbRecl,
    };
  });
}

/** Réglage par défaut de « à renouveler » : fin dans ≤ 2 jours, ou finie depuis ≤ 7 jours. */
export const FENETRE_RENOUVELLEMENT = Object.freeze({ joursAvant: 2, joursApres: 7 });

const cleRenouvellement = (o) => `${o.clientId}|${o.offreId ?? `perso:${normaliser(o.libelle)}`}`;
const departOperation = (o) => `${typeof o.jourExecution === 'string' ? o.jourExecution : (o.date ?? '')}|${String(entier(o.commandeLe ?? o.createdAt)).padStart(15, '0')}|${o.id ?? ''}`;

/**
 * Campagnes à renouveler : sponsorings lancés, vérifiés ou terminés dont le dernier jour (core `campagne`) tombe dans
 * ≤ `joursAvant` jours ou date d'au plus `joursApres` jours. Une seule ligne par client et offre (la plus récente) ;
 * elle disparaît dès qu'une commande plus récente existe pour la même offre (déjà renouvelée). Tri : dernier jour,
 * puis id. Chaque entrée : { operation, clientId, clientNom, libelle, dernierJour, etat: 'bientot'|'finie', joursRestants, joursDepuisFin }.
 */
export function campagnesARenouveler(operations, today, { joursAvant, joursApres } = {}) {
  if (!estJour(today)) return [];
  const avant = Number.isSafeInteger(joursAvant) && joursAvant >= 0 ? joursAvant : FENETRE_RENOUVELLEMENT.joursAvant;
  const apres = Number.isSafeInteger(joursApres) && joursApres >= 0 ? joursApres : FENETRE_RENOUVELLEMENT.joursApres;
  const derniere = new Map();
  for (const o of Array.isArray(operations) ? operations : []) {
    if (!o || estProlongation(o) || typeof o.clientId !== 'string' || o.clientId === '' || o.statut === 'probleme') continue;
    const k = cleRenouvellement(o);
    const x = derniere.get(k);
    if (!x || departOperation(o) > departOperation(x)) derniere.set(k, o);
  }
  const r = [];
  for (const o of derniere.values()) {
    if (o.arret) continue;   // arrêté par le client : pas de relance
    if (o.statut !== 'lance' && o.statut !== 'verifie' && o.statut !== 'termine') continue;
    const c = campagne(o, today);
    if (!c || c.etat === 'a_venir') continue;
    const joursDepuisFin = Math.max(0, joursEntre(c.dernierJour, today));
    if (c.etat === 'en_cours' ? c.joursRestants > avant : joursDepuisFin > apres) continue;
    r.push({
      operation: o, clientId: o.clientId, clientNom: o.clientNom ?? '', libelle: o.libelle ?? '',
      dernierJour: c.dernierJour, etat: c.etat === 'finie' ? 'finie' : 'bientot',
      joursRestants: c.joursRestants, joursDepuisFin: c.etat === 'finie' ? joursDepuisFin : 0,
    });
  }
  return r.sort((a, b) => (a.dernierJour < b.dernierJour ? -1 : a.dernierJour > b.dernierJour ? 1 : 0)
    || String(a.operation.id).localeCompare(String(b.operation.id)));
}
