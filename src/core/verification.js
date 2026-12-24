// =============================================================================
// src/core/verification.js — « Demande de vérification d'un sponsor lancé » (D57). Logique pure, sans réseau.
//
// L'employé DEMANDE ; seul le compte assistant RÉPOND (règles Firestore) : personne ne se déclare « vérifié » lui-même.
// Collection demandesVerification/{id} : id `ver_{sponsorId}` = demande ACTIVE (une seule par sponsor) ; après un verdict, la
// suivante est `ver_{sponsorId}_{n}` (n ≥ 2, consécutif). États : en_attente → en_cours → verifie | ecart (en_attente peut aller
// direct au verdict ; en_cours peut revenir en_attente si l'assistante abandonne). Un verdict est définitif.
// Miroir exact du bloc `demandesVerification` de firestore.rules. Aucun appel Meta/TikTok ici. Aucun montant montré au client
// (`budgetCrmUsdCents` est INTERNE : jamais dans un message client).
// =============================================================================
import { estJour, jourDe, ajouterJours } from './dates.js';
import { totauxSponsor, estProlongation } from './prolongation.js';
import { ciblagePourDemande, validerCiblage, suggestionCiblage, PLACEMENTS } from './ciblage.js';

export const ETATS = ['en_attente', 'en_cours', 'verifie', 'ecart'];       // D57 ; contrôle 100 % : core/controle-sponsor.js
export const ETATS_ACTIFS = ['en_attente', 'en_cours', 'correction_demandee', 'a_reverifier'];
export const ETATS_JUGES = ['verifie', 'ecart', 'valide_apres_correction'];
export const TRANSITIONS = {
  en_attente: ['en_cours', 'verifie', 'ecart'],
  en_cours: ['en_attente', 'verifie', 'ecart'],
  verifie: [],
  ecart: [],
};                            // la suite d'un écart (contrôle 100 %) est dans core/controle-sponsor.js
export const TYPES_SPONSOR = ['operation', 'sponsorOuvert'];
export const PLATEFORMES_VER = ['meta', 'tiktok'];
export const VERDICTS = ['ok', 'a_corriger'];
export const CHAMPS_DEMANDE_OBLIG = ['sponsorId', 'type', 'clientId', 'clientNom', 'plateforme', 'dateDebut', 'dateFin', 'ciblageAttendu', 'etat', 'demandePar', 'demandeLe', 'source'];
export const CHAMPS_DEMANDE = [...CHAMPS_DEMANDE_OBLIG, 'compteId', 'pageId', 'budgetCrmUsdCents', 'controleur', 'executant'];
export const CONTROLEUR_DEFAUT = 'assistant';
export const CHAMPS_REPONSE = ['verifieLe', 'verifiePar', 'criteres', 'verdict', 'note', 'priseEnChargeLe'];
export const CHAMPS_VERDICT = ['etat', 'verifieLe', 'verifiePar', 'criteres', 'verdict', 'note'];
export const MAX_NOTE = 500;
export const MAX_NOM = 80;
export const MAX_ECARTS = 10;
const RE_SPONSOR = /^[A-Za-z0-9_.:-]{1,100}$/;
const MS_MIN = 1500000000000;
const TOLERANCE_FUTUR_MS = 5 * 60_000;

export const transitionPermise = (de, vers) => Array.isArray(TRANSITIONS[de]) && TRANSITIONS[de].includes(vers);
export const estActive = (d) => ETATS_ACTIFS.includes(d?.etat);
export const estJugee = (d) => ETATS_JUGES.includes(d?.etat);

// -- Identifiants ----------------------------------------------------------------------------------------------------
/** `ver_{sponsorId}` (n = 1, demande ACTIVE initiale) ou `ver_{sponsorId}_{n}` (n ≥ 2). */
export function idVerification(sponsorId, n = 1) {
  if (typeof sponsorId !== 'string' || !RE_SPONSOR.test(sponsorId)) throw new Error('sponsorId invalide');
  if (!Number.isInteger(n) || n < 1 || n > 999) throw new Error('numéro invalide');
  return n === 1 ? `ver_${sponsorId}` : `ver_${sponsorId}_${n}`;
}
/** Numéro d'une demande d'après son id (1 pour `ver_{sponsorId}`) ; null si l'id n'est pas de ce sponsor. */
export function numeroDe(id, sponsorId) {
  if (typeof id !== 'string' || typeof sponsorId !== 'string') return null;
  if (id === `ver_${sponsorId}`) return 1;
  const pre = `ver_${sponsorId}_`;
  if (!id.startsWith(pre)) return null;
  const reste = id.slice(pre.length);
  return /^([2-9]|[1-9][0-9]{1,2})$/.test(reste) ? Number(reste) : null;
}

/** Id suivant (`ver_{sponsorId}_{n+1}`) d'un id refusé par les règles (une demande d'un collègue, non lisible, l'occupe). null au-delà de 999. */
export function idVerificationSuivant(id, sponsorId) {
  const n = numeroDe(id, sponsorId);
  return n === null || n >= 999 ? null : idVerification(sponsorId, n + 1);
}

/** La demande la plus récente d'un sponsor (numéro d'id le plus haut, puis `demandeLe`). Les autres sponsors sont ignorés. */
export function derniereDemande(demandes, sponsorId) {
  let meilleure = null;
  let nMeilleur = 0;
  for (const d of Array.isArray(demandes) ? demandes : []) {
    if (!d || (sponsorId !== undefined && d.sponsorId !== sponsorId)) continue;
    const n = numeroDe(d.id, d.sponsorId) ?? 0;
    if (!meilleure || n > nMeilleur || (n === nMeilleur && (d.demandeLe ?? 0) > (meilleure.demandeLe ?? 0))) { meilleure = d; nMeilleur = n; }
  }
  return meilleure;
}

/**
 * Anti-doublon : où en est ce sponsor ? `demandes` = celles lues pour lui (l'équipe ne lit que les siennes : si une demande d'un
 * collègue existe déjà, l'écriture est refusée par les règles → la couche data traduit en « déjà demandée »).
 * → { peutDemander, motif: null|'deja_demandee', etat: null|état, id: id à créer | null, n, derniere }
 */
export function etatDemande(demandes, sponsorId) {
  const derniere = derniereDemande(demandes, sponsorId);
  if (!derniere) return { peutDemander: true, motif: null, etat: null, id: idVerification(sponsorId, 1), n: 1, derniere: null };
  const n = numeroDe(derniere.id, sponsorId) ?? 1;
  // Lot 7 : une anomalie d'une entrée CONTRÔLÉE reste ouverte (correction puis revérification) : une nouvelle demande ne
  // l'efface pas. Sans `controleur` (demandes D57 d'avant), l'écart reste un verdict définitif.
  if (estActive(derniere) || (derniere.etat === 'ecart' && derniere.controleur)) return { peutDemander: false, motif: 'deja_demandee', etat: derniere.etat, id: null, n, derniere };
  return { peutDemander: true, motif: null, etat: derniere.etat, id: idVerification(sponsorId, n + 1), n: n + 1, derniere };
}

// -- Création --------------------------------------------------------------------------------------------------------
const coupe = (s, n) => [...String(s ?? '').replace(/\s+/g, ' ').trim()].slice(0, n).join('');

/**
 * Nouvelle demande : { id, doc }. `sponsor` = { id, type, plateforme, compteId?, pageId?, budgetCrmUsdCents?, dateDebut, dateFin|null }.
 * Le ciblage copié est celui validé par l'employé (4 champs, sans note). Lève si rien à demander (déjà active) ou ciblage absent.
 */
export function creerDemandeVerification({ sponsor, client, ciblage, uid, now, existantes = [], controleur = null, executant = null }) {
  const etat = etatDemande(existantes, sponsor?.id);
  if (!etat.peutDemander) throw new Error('deja_demandee');
  const c = ciblagePourDemande(ciblage);
  if (!c) throw new Error('ciblage_invalide');
  const doc = {
    sponsorId: sponsor.id, type: sponsor.type, clientId: client.id, clientNom: coupe(client.nom, MAX_NOM), plateforme: sponsor.plateforme,
    dateDebut: sponsor.dateDebut, dateFin: sponsor.dateFin ?? null, ciblageAttendu: c,
    etat: 'en_attente', demandePar: uid, demandeLe: now, source: 'crm',
  };
  if (sponsor.compteId) doc.compteId = coupe(sponsor.compteId, 64);
  if (sponsor.pageId) doc.pageId = coupe(sponsor.pageId, 80);
  if (Number.isSafeInteger(sponsor.budgetCrmUsdCents) && sponsor.budgetCrmUsdCents >= 0) doc.budgetCrmUsdCents = sponsor.budgetCrmUsdCents;
  if (controleur !== null) doc.controleur = controleur;
  if (executant !== null) doc.executant = executant;
  return { id: etat.id, doc };
}

// -- Création AUTOMATIQUE au lancement d'un sponsor (lot « entrée de contrôle », D58) ------------------------------------
const PLATEFORMES_AUTO = ['meta', 'tiktok'];
/** Infos « sponsor » d'un sponsoring à date fixe LANCÉ (null si hors Meta/TikTok ou non lancé). Dates : début = jour d'exécution. */
export function sponsorDeOperation(op) {
  if (!op || estProlongation(op) || !['lance', 'verifie', 'termine'].includes(op.statut) || !PLATEFORMES_AUTO.includes(op.plateforme) || !estJour(op.jourExecution)) return null;
  const total = totauxSponsor(op);
  const duree = total.dureeJours || 1;
  return { id: op.id, type: 'operation', plateforme: op.plateforme, compteId: op.compteId ?? op.comptePubId ?? null, pageId: op.pageId || null,
    budgetCrmUsdCents: Number.isSafeInteger(op.budgetUsdCents) ? total.budgetUsdCents : null, dateDebut: op.jourExecution, dateFin: ajouterJours(op.jourExecution, duree - 1),
    ciblageAttendu: op.ciblageAttendu ?? null };
}
/** Infos « sponsor » d'un sponsor ouvert ACTIF (budget = celui du dernier palier = budget par jour). */
export function sponsorDeSponsorOuvert(sp) {
  if (!sp || sp.statut !== 'actif' || !PLATEFORMES_AUTO.includes(sp.plateforme) || !estJour(sp.debut)) return null;
  const dernier = Array.isArray(sp.paliers) && sp.paliers.length ? sp.paliers[sp.paliers.length - 1] : null;
  return { id: sp.id, type: 'sponsorOuvert', plateforme: sp.plateforme, compteId: sp.comptePubId ?? null, pageId: sp.pageId || null,
    budgetCrmUsdCents: Number.isSafeInteger(dernier?.budgetUsdCents) ? dernier.budgetUsdCents : null, dateDebut: sp.debut, dateFin: sp.fin ?? null,
    ciblageAttendu: sp.ciblageAttendu ?? null };
}
/** Ciblage « vide » (rien de renseigné) : la demande automatique n'invente jamais de ciblage. */
export const CIBLAGE_VIDE = Object.freeze({ ageMin: null, ageMax: null, genre: 'tous', placements: [] });

/**
 * Demande automatique : { id, doc } ou null si rien à faire (sponsor non éligible, ou demande déjà ACTIVE = anti-doublon).
 * `controleur` = 'assistant' ; `executant` = uid de l'auteur du lancement. Ne lève jamais (null en cas de doute).
 */
export function preparerVerificationAuto({ sponsor, client, uid, now, existantes = [] }) {
  try {
    if (!sponsor || !client || typeof uid !== 'string' || !uid) return null;
    if (!etatDemande(existantes, sponsor.id).peutDemander) return null;
    const ciblage = suggestionCiblage({ precedent: sponsor, client }) ?? { ...CIBLAGE_VIDE, placements: [] };
    return creerDemandeVerification({ sponsor, client, ciblage, uid, now, existantes, controleur: CONTROLEUR_DEFAUT, executant: uid });
  } catch {
    return null;
  }
}

/** Règle « contrôleur ≠ exécutant » : un contrôleur humain (uid) ne peut pas être l'exécutant. 'assistant' est toujours permis. */
export const controleurExecutantOk = (controleur, executant) => controleur === undefined || controleur === CONTROLEUR_DEFAUT || (typeof controleur === 'string' && controleur !== executant);

const err = (champ, code) => ({ champ, code });
const instantOk = (v, now) => Number.isInteger(v) && v > MS_MIN && (now == null || v <= now + TOLERANCE_FUTUR_MS);

/** Validation d'une DEMANDE à la création (même contrat que la règle). → { ok, erreurs:[{champ, code}] } */
export function validerDemandeVerification(d, id, { now = null } = {}) {
  if (!d || typeof d !== 'object' || Array.isArray(d)) return { ok: false, erreurs: [err('', 'document_invalide')] };
  const e = [];
  for (const k of Object.keys(d)) if (!CHAMPS_DEMANDE.includes(k)) e.push(err(k, CHAMPS_REPONSE.includes(k) ? 'champ_reponse_interdit' : 'champ_inconnu'));
  for (const k of CHAMPS_DEMANDE_OBLIG) if (d[k] === undefined) e.push(err(k, 'obligatoire'));
  if (typeof d.sponsorId !== 'string' || !RE_SPONSOR.test(d.sponsorId)) e.push(err('sponsorId', 'invalide'));
  else if (numeroDe(id, d.sponsorId) === null) e.push(err('id', 'id_incoherent'));
  if (!TYPES_SPONSOR.includes(d.type)) e.push(err('type', 'valeur_inconnue'));
  if (typeof d.clientId !== 'string' || !d.clientId || d.clientId.length > 128) e.push(err('clientId', 'invalide'));
  if (typeof d.clientNom !== 'string' || [...d.clientNom].length > MAX_NOM) e.push(err('clientNom', 'invalide'));
  if (!PLATEFORMES_VER.includes(d.plateforme)) e.push(err('plateforme', 'valeur_inconnue'));
  if (d.compteId !== undefined && (typeof d.compteId !== 'string' || d.compteId.length > 64)) e.push(err('compteId', 'invalide'));
  if (d.pageId !== undefined && (typeof d.pageId !== 'string' || d.pageId.length > 80)) e.push(err('pageId', 'invalide'));
  if (d.budgetCrmUsdCents !== undefined && !(Number.isSafeInteger(d.budgetCrmUsdCents) && d.budgetCrmUsdCents >= 0)) e.push(err('budgetCrmUsdCents', 'montant_invalide'));
  if (!estJour(d.dateDebut)) e.push(err('dateDebut', 'date_invalide'));
  if (d.dateFin !== null && !estJour(d.dateFin)) e.push(err('dateFin', 'date_invalide'));
  if (estJour(d.dateDebut) && estJour(d.dateFin) && d.dateFin < d.dateDebut) e.push(err('dateFin', 'avant_debut'));
  if (!d.ciblageAttendu || !validerCiblage(d.ciblageAttendu, { avecNote: false }).ok) e.push(err('ciblageAttendu', 'invalide'));
  if (d.controleur !== undefined && (typeof d.controleur !== 'string' || !d.controleur || d.controleur.length > 128)) e.push(err('controleur', 'invalide'));
  if (d.executant !== undefined && (typeof d.executant !== 'string' || !d.executant || d.executant.length > 128)) e.push(err('executant', 'invalide'));
  else if (!controleurExecutantOk(d.controleur, d.executant)) e.push(err('controleur', 'controleur_egal_executant'));
  if (d.etat !== 'en_attente') e.push(err('etat', 'etat_initial_interdit'));
  if (typeof d.demandePar !== 'string' || !d.demandePar || d.demandePar.length > 128) e.push(err('demandePar', 'invalide'));
  if (!instantOk(d.demandeLe, now)) e.push(err('demandeLe', 'instant_invalide'));
  if (d.source !== 'crm') e.push(err('source', 'valeur_inconnue'));
  return { ok: e.length === 0, erreurs: e };
}

// -- Réponse de l'assistante -----------------------------------------------------------------------------------------
/** Les 3 critères sont-ils tous « ok » ? */
export const criteresTousOk = (c) => !!c && c.budget?.ok === true && c.dates?.ok === true && c.ciblage?.ok === true;
/** Verdict déduit des critères : 'ok' seulement si les trois critères sont ok. */
export const verdictDe = (criteres) => (criteresTousOk(criteres) ? 'ok' : 'a_corriger');
export const etatDeVerdict = (verdict) => (verdict === 'ok' ? 'verifie' : 'ecart');

/** Validation du document APRÈS une réponse (prise en charge, abandon ou verdict) par rapport à l'ancien. */
export function validerReponse(ancien, nouveau, { now = null, uidAssistant = null } = {}) {
  const e = [];
  if (!nouveau || !ancien) return { ok: false, erreurs: [err('', 'document_invalide')] };
  if (!transitionPermise(ancien.etat, nouveau.etat)) e.push(err('etat', 'transition_interdite'));
  const change = (k) => JSON.stringify(ancien[k]) !== JSON.stringify(nouveau[k]);
  const toutes = new Set([...Object.keys(ancien), ...Object.keys(nouveau)]);
  const juge = ETATS_JUGES.includes(nouveau.etat);
  const permis = juge ? CHAMPS_VERDICT : (nouveau.etat === 'en_cours' ? ['etat', 'priseEnChargeLe'] : ['etat']);
  for (const k of toutes) if (change(k) && !permis.includes(k)) e.push(err(k, 'champ_fige'));
  if (nouveau.etat === 'en_cours' && !instantOk(nouveau.priseEnChargeLe, now)) e.push(err('priseEnChargeLe', 'instant_invalide'));
  if (juge) {
    if (!instantOk(nouveau.verifieLe, now)) e.push(err('verifieLe', 'instant_invalide'));
    if (typeof nouveau.verifiePar !== 'string' || !nouveau.verifiePar || (uidAssistant && nouveau.verifiePar !== uidAssistant)) e.push(err('verifiePar', 'invalide'));
    if (!VERDICTS.includes(nouveau.verdict)) e.push(err('verdict', 'valeur_inconnue'));
    else if (nouveau.verdict !== etatDeVerdictInverse(nouveau.etat)) e.push(err('verdict', 'verdict_incoherent'));
    const c = nouveau.criteres;
    const forme = c && typeof c === 'object' && ['budget', 'dates', 'ciblage'].every((k) => c[k] && typeof c[k].ok === 'boolean')
      && Object.keys(c).every((k) => ['budget', 'dates', 'ciblage'].includes(k));
    if (!forme) e.push(err('criteres', 'invalide'));
    else {
      if (nouveau.etat === 'verifie' && !criteresTousOk(c)) e.push(err('criteres', 'verifie_avec_ecart'));
      if (nouveau.etat === 'ecart' && criteresTousOk(c)) e.push(err('criteres', 'ecart_sans_ecart'));
      const ec = c.ciblage.ecarts;
      if (ec !== undefined && (!Array.isArray(ec) || ec.length > MAX_ECARTS)) e.push(err('criteres', 'ecarts_invalides'));
    }
    if (nouveau.note !== undefined && (typeof nouveau.note !== 'string' || [...nouveau.note].length > MAX_NOTE)) e.push(err('note', 'trop_long'));
  }
  return { ok: e.length === 0, erreurs: e };
}
const etatDeVerdictInverse = (etat) => (etat === 'verifie' ? 'ok' : 'a_corriger');

/**
 * Comparaison CRM ↔ plateforme (aide à l'assistante : même logique que celle qu'elle applique).
 * `demande` = document de demande ; `reel` = { budgetUsdCents?, dateDebut, dateFin|null, ageMin, ageMax, genre, placements }.
 * → { criteres, verdict, etat }   (aucune écriture ; le champ `crm`/`plateforme` du budget est en cents USD, interne)
 */
export function evaluerVerification(demande, reel) {
  const crmBudget = Number.isSafeInteger(demande?.budgetCrmUsdCents) ? demande.budgetCrmUsdCents : null;
  const pfBudget = Number.isSafeInteger(reel?.budgetUsdCents) ? reel.budgetUsdCents : null;
  const budget = { ok: crmBudget !== null && pfBudget !== null && crmBudget === pfBudget, crm: crmBudget, plateforme: pfBudget,
    ecart: crmBudget !== null && pfBudget !== null ? pfBudget - crmBudget : null };
  const dates = { ok: demande?.dateDebut === reel?.dateDebut && (demande?.dateFin ?? null) === (reel?.dateFin ?? null),
    crm: { debut: demande?.dateDebut ?? null, fin: demande?.dateFin ?? null }, plateforme: { debut: reel?.dateDebut ?? null, fin: reel?.dateFin ?? null } };
  const att = demande?.ciblageAttendu ?? {};
  const rel = { ageMin: reel?.ageMin ?? null, ageMax: reel?.ageMax ?? null, genre: reel?.genre ?? 'tous', placements: PLACEMENTS.filter((p) => (reel?.placements ?? []).includes(p)) };
  const ecarts = [];
  // Un critère NON RENSEIGNÉ côté CRM (âge sans limite, aucun placement coché) n'est pas un écart : on ne compare que ce qui est attendu.
  if (((att.ageMin ?? null) !== null && att.ageMin !== rel.ageMin) || ((att.ageMax ?? null) !== null && att.ageMax !== rel.ageMax)) ecarts.push(`âge ${att.ageMin ?? '—'}–${att.ageMax ?? '—'} attendu, ${rel.ageMin ?? '—'}–${rel.ageMax ?? '—'} réel`);
  if ((att.genre ?? 'tous') !== rel.genre) ecarts.push(`genre ${att.genre ?? 'tous'} attendu, ${rel.genre} réel`);
  const attP = PLACEMENTS.filter((p) => (att.placements ?? []).includes(p));
  if (attP.length > 0 && attP.join(',') !== rel.placements.join(',')) ecarts.push(`placements ${attP.join('/')} attendus, ${rel.placements.join('/') || '—'} réels`);
  const ciblage = { ok: ecarts.length === 0, attendu: { ageMin: att.ageMin ?? null, ageMax: att.ageMax ?? null, genre: att.genre ?? 'tous', placements: attP }, reel: rel, ecarts: ecarts.slice(0, MAX_ECARTS) };
  const criteres = { budget, dates, ciblage };
  const verdict = verdictDe(criteres);
  return { criteres, verdict, etat: etatDeVerdict(verdict) };
}

// -- Affichage et alertes ---------------------------------------------------------------------------------------------
const BADGES = {
  en_attente: { cle: 'attente', ton: 'alerte' },
  en_cours: { cle: 'cours', ton: 'info' },
  verifie: { cle: 'verifie', ton: 'bon' },
  ecart: { cle: 'a_corriger', ton: 'danger' },
  correction_demandee: { cle: 'correction', ton: 'danger' },
  a_reverifier: { cle: 'reverifier', ton: 'alerte' },
  valide_apres_correction: { cle: 'valide', ton: 'bon' },
};
/** Badge d'une demande (ou absence) : { cle, ton } ; cle = suffixe de la clé i18n `ver.badge.{cle}`. */
export const badgeDemande = (d) => (d && BADGES[d.etat]) || { cle: 'aucune', ton: 'neutre' };

/** Détail par critère d'un écart, prêt à afficher : [{ critere:'budget'|'dates'|'ciblage', ok, ... }] (l'UI traduit). */
export function detailEcarts(d) {
  const c = d?.criteres;
  if (!c) return [];
  return ['statut', 'budget', 'dates', 'ciblage', 'plateforme'].filter((k) => k === 'budget' || k === 'dates' || k === 'ciblage' || c[k])
    .map((critere) => ({ critere, ok: c[critere]?.ok === true, ...c[critere] }));
}

/**
 * Alertes AUTOMATIQUES « À corriger » : pour chaque sponsor dont la DERNIÈRE demande est en écart. Id déterministe
 * `auto_verification_{sponsorId}` (jamais stocké). Visibles de l'employé qui a demandé (l'équipe ne lit que ses demandes) et de l'admin.
 * `demandes` = demandes lues (≤ 200) ; `uid` = compte courant ; admin voit toutes celles lues.
 */
export function alertesVerification(demandes, { uid = null, estAdmin = false, today } = {}) {
  const parSponsor = new Map();
  for (const d of Array.isArray(demandes) ? demandes : []) {
    if (!d?.sponsorId) continue;
    const l = parSponsor.get(d.sponsorId) ?? [];
    l.push(d);
    parSponsor.set(d.sponsorId, l);
  }
  const sortie = [];
  for (const [sponsorId, liste] of parSponsor) {
    const der = derniereDemande(liste, sponsorId);
    if (!der || !['ecart', 'correction_demandee'].includes(der.etat)) continue;
    if (!estAdmin && der.demandePar !== uid) continue;
    const ecarts = detailEcarts(der).filter((x) => !x.ok).map((x) => x.critere);
    sortie.push({ sponsorId, demande: der, criteresEnEcart: ecarts, date: Number.isSafeInteger(der.verifieLe) ? jourDe(der.verifieLe) : today, ts: der.verifieLe ?? 0 });
  }
  return sortie;
}
