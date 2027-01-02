// Alertes et suivi (docs/ARCHITECTURE.md « Alertes et suivi ») : notes de l'équipe, alertes de l'assistant (agent externe)
// et alertes AUTOMATIQUES calculées à l'ouverture à partir des données (jamais stockées). Logique pure.
//
// Document `alertes/{id}` (stocké) :
//   titre str(120), texte str(2000), source 'equipe'|'assistant'|'controle', niveau 'urgent'|'attention'|'info',
//   categorie 'compte'|'pub'|'paiement'|'rappel'|'suivi', lien null|{type, id, nom}, cle str?|null,
//   statut 'nouvelle'|'en_cours'|'confirmee'|'ignoree'|'resolue' (anciens 'ouvert'/'regle' lus comme nouvelle/resolue),
//   visibilite 'equipe'|'admin' (l'équipe ne voit jamais une alerte 'admin'),
//   date jour, resoluPar uid?, resoluLe ms? (posés quand l'alerte est close), + facultatifs auteurNom, resoluParNom,
//   resolution ; métadonnées createdAt/createdBy/updatedAt/updatedBy.
// Règle de la clé : une alerte de l'assistant porte une `cle` stable ; son id = 'cle_' + cle. La même clé
// renvoyée plus tard MET À JOUR la même alerte (aucun doublon). Les notes de l'équipe n'ont pas de clé.
import { ErreurMetier } from './erreurs.js';
import { entier } from './money.js';
import { estJour, joursEntre, jourDe } from './dates.js';
import { normaliser } from './text.js';
import { ancienneteJours, tranche } from './debts.js';
import { comptesEnAlerte, pourcentAffiche } from './ad-accounts.js';
import { campagnesARenouveler } from './operations.js';
import { problemesConfirmes } from './observations-pub.js';
import { clientsSansCiblage } from './ciblage.js';
import { alertesVerification } from './verification.js';

export const NIVEAUX_ALERTE = ['urgent', 'attention', 'info'];          // ordre = urgence décroissante
export const CATEGORIES_ALERTE = ['compte', 'pub', 'paiement', 'rappel', 'suivi'];
export const SOURCES_ALERTE = ['equipe', 'assistant', 'controle'];      // stockées ; 'auto' = calculées ; 'controle' = contrôle interne (admin, lot 17)
export const STATUTS_ALERTE = ['nouvelle', 'en_cours', 'confirmee', 'ignoree', 'resolue'];
export const STATUTS_ACTIFS = ['nouvelle', 'en_cours', 'confirmee'];   // à traiter
export const STATUTS_CLOS = ['ignoree', 'resolue'];                   // qui et quand sont tracés
/** Anciens états (premier format) : lus proprement dans les nouveaux. */
export const ANCIENS_STATUTS = Object.freeze({ ouvert: 'nouvelle', regle: 'resolue' });
export const VISIBILITES_ALERTE = ['equipe', 'admin'];
export const TYPES_LIEN_ALERTE = ['client', 'compte', 'employe', 'autre'];
export const LIMITES_ALERTE = Object.freeze({ titre: 120, texte: 2000, cle: 100, lienId: 128, lienNom: 120, nom: 60, resolution: 500 });
/** Clé stable : lettres, chiffres et « _ . : - », 1 à 100 caractères (même motif dans firestore.rules). */
export const RE_CLE = /^[A-Za-z0-9_.:-]{1,100}$/;
export const PREFIXE_ID_CLE = 'cle_';
const RE_ID_LIEN = /^[A-Za-z0-9_-]{1,128}$/;

/** Champs autorisés d'un document `alertes` (même liste dans firestore.rules). */
export const CHAMPS_ALERTE = Object.freeze(['titre', 'texte', 'source', 'niveau', 'categorie', 'lien', 'cle', 'statut', 'visibilite', 'date',
  'resoluPar', 'resoluLe', 'auteurNom', 'resoluParNom', 'resolution', 'createdAt', 'createdBy', 'updatedAt', 'updatedBy']);

const liste = (v) => (Array.isArray(v) ? v.filter(Boolean) : []);
const vide = (v) => v === null || v === undefined || (typeof v === 'string' && v.trim() === '');
const propre = (v) => (typeof v === 'string' ? v.trim() : v);
const RANG = { urgent: 0, attention: 1, info: 2 };

/** État lu (ancien format compris) : 'ouvert' → 'nouvelle', 'regle' → 'resolue' ; inconnu → 'nouvelle'. */
export function statutNormalise(statut) {
  if (STATUTS_ALERTE.includes(statut)) return statut;
  return ANCIENS_STATUTS[statut] ?? 'nouvelle';
}
export const estActive = (a) => STATUTS_ACTIFS.includes(statutNormalise(a?.statut));

/** Identifiant de document déterministe d'une clé ; lève `valeur_inconnue` sur une clé invalide. */
export function idDepuisCle(cle) {
  if (typeof cle !== 'string' || !RE_CLE.test(cle)) throw new ErreurMetier(vide(cle) ? 'requis' : 'valeur_inconnue', { champ: 'cle' });
  return PREFIXE_ID_CLE + cle;
}

function lienPropre(l) {
  if (l === null || l === undefined) return null;
  return { type: l.type, id: vide(l.id) ? null : propre(l.id), nom: typeof l.nom === 'string' ? l.nom.trim() : '' };
}

/** Validation d'une saisie (titre, texte, niveau, catégorie, lien) → { ok, erreurs: [{champ, code}] }. */
export function validerAlerte(s) {
  const x = s ?? {};
  const erreurs = [];
  const err = (champ, code) => erreurs.push({ champ, code });
  const texte = (champ, v, max, requis) => {
    if (vide(v)) { if (requis) err(champ, 'requis'); return; }
    if (typeof v !== 'string') return err(champ, 'valeur_inconnue');
    if (v.trim().length > max) err(champ, 'trop_long');
  };
  texte('titre', x.titre, LIMITES_ALERTE.titre, true);
  texte('texte', x.texte, LIMITES_ALERTE.texte, false);
  if (vide(x.niveau)) err('niveau', 'requis'); else if (!NIVEAUX_ALERTE.includes(x.niveau)) err('niveau', 'valeur_inconnue');
  if (vide(x.categorie)) err('categorie', 'requis'); else if (!CATEGORIES_ALERTE.includes(x.categorie)) err('categorie', 'valeur_inconnue');
  if (!vide(x.visibilite) && !VISIBILITES_ALERTE.includes(x.visibilite)) err('visibilite', 'valeur_inconnue');
  const l = x.lien;
  if (l !== null && l !== undefined) {
    if (typeof l !== 'object' || !TYPES_LIEN_ALERTE.includes(l.type)) err('lien', 'valeur_inconnue');
    else {
      if (!vide(l.id) && (typeof l.id !== 'string' || !RE_ID_LIEN.test(l.id.trim()))) err('lien', 'valeur_inconnue');
      if (l.nom !== undefined && l.nom !== null && (typeof l.nom !== 'string' || l.nom.trim().length > LIMITES_ALERTE.lienNom)) err('lien', 'trop_long');
    }
  }
  return { ok: erreurs.length === 0, erreurs };
}

function exiger(s) {
  const r = validerAlerte(s);
  if (!r.ok) throw new ErreurMetier(r.erreurs[0].code, { champ: r.erreurs[0].champ, erreurs: r.erreurs });
}

const contenu = (s) => ({
  titre: propre(s.titre), texte: vide(s.texte) ? '' : propre(s.texte), niveau: s.niveau, categorie: s.categorie,
  lien: lienPropre(s.lien), visibilite: vide(s.visibilite) ? 'equipe' : s.visibilite,
});

/** Nouvelle note de suivi de l'équipe : document complet prêt à écrire (id aléatoire choisi par la couche data). */
export function nouvelleNote(saisie, { uid, now, today, nom = '' } = {}) {
  exiger(saisie);
  return {
    ...contenu(saisie), source: 'equipe', cle: null, statut: 'nouvelle', date: estJour(today) ? today : jourDe(now),
    resoluPar: null, resoluLe: null, auteurNom: String(nom ?? '').slice(0, LIMITES_ALERTE.nom),
    createdAt: now, createdBy: uid, updatedAt: now, updatedBy: uid,
  };
}

/**
 * Alerte de l'assistant (comportement de référence de l'agent externe, ARCHITECTURE « Alertes et suivi » et schéma fourni à l'agent).
 * `existante` = document déjà stocké sous l'id de la clé, ou null.
 * → création : { creation: true, id, doc } ; mise à jour : { creation: false, id, patch } (createdAt/By, source, cle intacts).
 * La source est TOUJOURS 'assistant' ; une alerte d'une autre source n'est jamais reprise (`refuse`).
 */
export function alerteAssistant(saisie, existante, { uid, now, today } = {}) {
  const s = saisie ?? {};
  const id = idDepuisCle(s.cle);
  exiger(s);
  const jour = estJour(s.date) ? s.date : (estJour(today) ? today : jourDe(now));
  if (existante) {
    if (existante.source !== 'assistant') throw new ErreurMetier('refuse', { champ: 'cle' });
    // Visibilité absente de la saisie : celle déjà stockée est gardée.
    const { visibilite, ...c } = contenu(s);
    const patch = { ...c, ...(vide(s.visibilite) ? {} : { visibilite }), date: jour, updatedAt: now, updatedBy: uid };
    return { creation: false, id, patch };
  }
  return {
    creation: true, id,
    doc: { ...contenu(s), source: 'assistant', cle: s.cle, statut: 'nouvelle', date: jour, resoluPar: null, resoluLe: null,
      createdAt: now, createdBy: uid, updatedAt: now, updatedBy: uid },
  };
}

/**
 * Patch de changement d'état. Vers un état clos (ignorée, résolue) : qui et quand sont tracés ; vers un état actif
 * (nouvelle, en cours, confirmée) : la clôture est effacée. Une alerte automatique ne change pas d'état
 * (elle disparaît quand la cause est traitée).
 */
export function changementStatut(alerte, vers, { uid, now, nom = '', resolution = '' } = {}) {
  if (alerte?.source === 'auto') throw new ErreurMetier('refuse', { raison: 'automatique' });
  if (!STATUTS_ALERTE.includes(vers)) throw new ErreurMetier('valeur_inconnue', { champ: 'statut' });
  if (STATUTS_ACTIFS.includes(vers)) return { statut: vers, resoluPar: null, resoluLe: null, resoluParNom: null };
  const r = String(resolution ?? '').trim();
  if (r.length > LIMITES_ALERTE.resolution) throw new ErreurMetier('trop_long', { champ: 'resolution' });
  return { statut: vers, resoluPar: uid, resoluLe: now, resoluParNom: String(nom ?? '').slice(0, LIMITES_ALERTE.nom), resolution: r };
}
/** « Régler » = résoudre. */
export const reglement = (alerte, opts) => changementStatut(alerte, 'resolue', opts);
/** « Rouvrir » : l'alerte redevient nouvelle. */
export const reouverture = (alerte) => changementStatut(alerte, 'nouvelle');

const moment = (a) => (Number.isSafeInteger(a?.updatedAt) ? a.updatedAt
  : Number.isSafeInteger(a?.ts) ? a.ts : Number.isSafeInteger(a?.createdAt) ? a.createdAt : 0);

/** Une seule entrée par clé (ou par id sans clé) : la plus récente. */
export function dedoublonner(alertes) {
  const m = new Map();
  for (const a of liste(alertes)) {
    const k = typeof a.cle === 'string' && a.cle !== '' ? `cle:${a.cle}` : `id:${a.id}`;
    const x = m.get(k);
    if (!x || moment(a) >= moment(x)) m.set(k, a);
  }
  return [...m.values()];
}

/** Actives d'abord ; puis urgent > attention > info ; puis la plus récente ; puis id. */
export function trierParUrgence(alertes) {
  return liste(alertes).slice().sort((a, b) => ((!estActive(a)) - (!estActive(b)))
    || ((RANG[a.niveau] ?? 3) - (RANG[b.niveau] ?? 3))
    || (moment(b) - moment(a))
    || String(a.id).localeCompare(String(b.id)));
}

/** Texte cherchable d'une alerte (titre, texte, lien, variables d'une alerte automatique). */
function cherchable(a) {
  const vars = a.vars ? Object.values(a.vars).filter((v) => typeof v === 'string' || typeof v === 'number').join(' ') : '';
  return normaliser(`${a.titre ?? ''} ${a.texte ?? ''} ${a.lien?.nom ?? ''} ${vars} ${a.auteurNom ?? ''}`);
}

function statutCorrespond(a, filtre) {
  const s = statutNormalise(a.statut);
  if (filtre === 'actives' || filtre === 'ouvert') return STATUTS_ACTIFS.includes(s);
  if (filtre === 'closes' || filtre === 'regle') return STATUTS_CLOS.includes(s);
  return s === filtre;
}

/**
 * Filtres : statut ('actives' | 'closes' | un état | 'tous'), niveau, categorie, source ('equipe'|'assistant'|'auto'),
 * visibilite, q (recherche).
 */
export function filtrerAlertes(alertes, { statut = 'tous', niveau = 'tous', categorie = 'tous', source = 'tous', visibilite = 'tous', q = '' } = {}) {
  const mots = normaliser(q).split(' ').filter(Boolean);
  const actif = (v) => v && v !== 'tous';
  return liste(alertes).filter((a) => (!actif(statut) || statutCorrespond(a, statut))
    && (!actif(visibilite) || (a.visibilite ?? 'equipe') === visibilite)
    && (!actif(niveau) || a.niveau === niveau)
    && (!actif(categorie) || a.categorie === categorie)
    && (!actif(source) || a.source === source)
    && (mots.length === 0 || mots.every((m) => cherchable(a).includes(m))));
}

/** Compteurs sur l'ensemble (filtré) : total, ouvertes, et ouvertes par niveau. */
export function compterAlertes(alertes) {
  const r = { total: 0, ouvertes: 0, urgentes: 0, attention: 0, info: 0 };
  for (const a of liste(alertes)) {
    r.total += 1;
    if (!estActive(a)) continue;
    r.ouvertes += 1;
    if (a.niveau === 'urgent') r.urgentes += 1;
    else if (a.niveau === 'attention') r.attention += 1;
    else if (a.niveau === 'info') r.info += 1;
  }
  return r;
}

export function nbUrgentesOuvertes(alertes) {
  return compterAlertes(alertes).urgentes;
}

// -----------------------------------------------------------------------------
// Alertes automatiques (réutilisent debts, ad-accounts, operations : aucun calcul dupliqué)
// -----------------------------------------------------------------------------
const auto = (type, refId, { niveau, categorie, lien = null, vars = {}, date, ts = 0 }) => ({
  id: `auto_${type}_${refId}`, source: 'auto', type, cleTexte: `alertes.auto.${type}`, vars,
  titre: null, texte: null, niveau, categorie, lien, cle: null, statut: 'nouvelle', visibilite: 'equipe', date, ts,
});

/**
 * Alertes calculées à l'ouverture : dettes en retard (> 7 j), promesses échues, comptes pub proches du seuil
 * (ou à payer), campagnes à renouveler, signalements et réclamations ouverts, passations non confirmées.
 * Les `services` passés doivent être récents (la couche data lit les 7 derniers jours).
 */
export function alertesAutomatiques({ today, now, clients, operations, comptesPub, reclamations, services, reglages, observations, site,
  sponsorsOuverts, verifications, moi } = {}) {
  if (!estJour(today)) return [];
  const r = [];
  const clientsParId = new Map(liste(clients).map((c) => [c.id, c]));

  // Paiement : promesse échue (prioritaire), sinon dette ancienne
  for (const c of liste(clients)) {
    if (c.archive === true || entier(c.soldeDzd) <= 0) continue;
    const lien = { type: 'client', id: c.id, nom: c.nom ?? '' };
    const vars = { client: c.nom ?? '', soldeDzd: entier(c.soldeDzd) };
    if (c.promesse && estJour(c.promesse.date) && c.promesse.date < today) {
      const retard = joursEntre(c.promesse.date, today);
      r.push(auto('promesse', c.id, { niveau: retard > 7 ? 'urgent' : 'attention', categorie: 'paiement', lien,
        vars: { ...vars, datePromesse: c.promesse.date, jours: retard }, date: c.promesse.date }));
      continue;
    }
    const jours = ancienneteJours(c, today);
    if (jours === null) continue;
    const tr = tranche(jours);
    if (tr === 'douce') continue;
    r.push(auto('dette', c.id, { niveau: tr === 'urgente' ? 'urgent' : 'attention', categorie: 'paiement', lien,
      vars: { ...vars, jours }, date: c.detteDepuis }));
  }

  // Pub : comptes au-delà du seuil d'alerte (80 % par défaut)
  for (const { compte, ratio, etat } of comptesEnAlerte(liste(comptesPub), reglages?.seuilAlertePub)) {
    r.push(auto('pub', compte.id, { niveau: etat === 'a_payer' ? 'urgent' : 'attention', categorie: 'pub',
      lien: { type: 'compte', id: compte.id, nom: compte.nom ?? '' },
      vars: { compte: compte.nom ?? '', pct: pourcentAffiche(ratio), soldeDuUsdCents: entier(compte.soldeDuUsdCents) }, date: today }));
  }

  // Rappel : campagnes à renouveler
  for (const x of campagnesARenouveler(liste(operations), today)) {
    r.push(auto('renouveler', x.operation.id, { niveau: 'info', categorie: 'rappel',
      lien: { type: 'client', id: x.clientId, nom: x.clientNom },
      vars: { client: x.clientNom, libelle: x.libelle, dernierJour: x.dernierJour }, date: x.dernierJour }));
  }

  // Suivi / compte : signalements et réclamations ouverts (urgent après 7 jours)
  for (const x of liste(reclamations)) {
    if (x.statut !== 'ouverte') continue;
    const compte = x.cible === 'compte';
    const jours = estJour(x.date) ? Math.max(0, joursEntre(x.date, today)) : 0;
    const nomClient = clientsParId.get(x.clientId)?.nom ?? x.clientNom ?? '';
    r.push(auto('reclamation', x.id, { niveau: jours > 7 ? 'urgent' : 'attention', categorie: compte ? 'compte' : 'suivi',
      lien: compte ? { type: 'compte', id: x.comptePubId ?? null, nom: x.comptePubNom ?? x.plateforme ?? '' }
        : { type: 'client', id: x.clientId ?? null, nom: nomClient },
      vars: { qui: compte ? (x.comptePubNom ?? x.plateforme ?? '') : nomClient, motif: x.motif ?? '', jours },
      date: estJour(x.date) ? x.date : today, ts: entier(x.createdAt) }));
  }

  // Suivi : passations faites mais non confirmées (la veille ou avant = urgent)
  for (const s of liste(services)) {
    const p = s.passation;
    if (!p || typeof p !== 'object' || !estJour(s.jour) || s.jour > today) continue;
    if (p.confirmeeLe != null || p.confirmeeParUid != null) continue;
    r.push(auto('passation', s.id ?? `${s.jour}_${s.membre}`, { niveau: s.jour < today ? 'urgent' : 'attention', categorie: 'suivi',
      lien: { type: 'employe', id: p.versMembre ?? null, nom: '' },
      vars: { membre: s.membre ?? null, vers: p.versMembre ?? null, jour: s.jour }, date: s.jour, ts: entier(p.faiteLe) }));
  }
  // Pub (lot 18) : annonce refusée / compte désactivé CONFIRMÉS par la dernière observation lisible du sponsor.
  // Id stable `auto_observation_{sponsorId}` : jamais de doublon ; une observation « actif » plus récente l'efface.
  for (const p of problemesConfirmes(observations)) {
    const o = p.observation;
    r.push({ ...auto('observation', p.sponsorId, { niveau: 'urgent', categorie: 'pub',
      lien: { type: 'autre', id: p.sponsorId, nom: o.campagneId ?? o.annonceId ?? '' },
      vars: { probleme: p.probleme, plateforme: o.plateforme ?? '', campagne: o.campagneId ?? o.annonceId ?? o.sponsorId },
      date: Number.isSafeInteger(o.collecteLe) ? jourDe(o.collecteLe) : today, ts: entier(o.collecteLe) }), sponsorType: p.sponsorType ?? null });
  }
  // Ciblage (D56) : « ciblage attendu manquant » pour les clients avec un sponsor actif. Discrète : info, jamais bloquante.
  // Id stable `auto_ciblage_{clientId}` ; disparaît dès que le ciblage est renseigné sur la fiche. Rien n'est stocké.
  for (const c of clientsSansCiblage({ clients, operations, sponsorsOuverts })) {
    r.push(auto('ciblage', c.id, { niveau: 'info', categorie: 'suivi', lien: { type: 'client', id: c.id, nom: c.nom ?? '' },
      vars: { client: c.nom ?? '' }, date: today }));
  }
  // Vérification (D57) : « À corriger » = dernière demande de vérification du sponsor en écart. Id stable
  // `auto_verification_{sponsorId}` ; disparaît dès qu'une nouvelle demande est faite (ou jugée ok). Visible de l'employé
  // qui l'a demandée (l'équipe ne lit que ses demandes) et de l'admin.
  for (const v of alertesVerification(verifications, { uid: moi?.uid ?? null, estAdmin: !!moi?.estAdmin, today })) {
    const d = v.demande;
    r.push({ ...auto('verification', v.sponsorId, { niveau: 'urgent', categorie: 'suivi', lien: { type: 'client', id: d.clientId ?? null, nom: d.clientNom ?? '' },
      vars: { client: d.clientNom ?? '', plateforme: d.plateforme ?? '', criteres: v.criteresEnEcart.join(',') }, date: v.date, ts: v.ts }), sponsorType: d.type ?? null });
  }
  // Site de réservation du studio (§39) : `site` = alertes déjà calculées par core/pont-site.js (alertesSite). Id stable
  // `auto_site_{type}_{commande}` : jamais de doublon, rien n'est stocké (aucune écriture : l'équipe n'a pas à en écrire).
  for (const x of liste(site)) {
    r.push(auto(x.type, x.refId, { niveau: x.niveau, categorie: x.categorie, lien: x.lien, vars: x.vars, date: x.date, ts: x.ts }));
  }
  void now;
  return r;
}

// -----------------------------------------------------------------------------
// Traitement par lot (02/01/2027) : regrouper les alertes À TRAITER par type pour les résoudre en une fois.
// Seules les alertes stockées et actives comptent (une alerte automatique disparaît d'elle-même quand le problème est traité).
// -----------------------------------------------------------------------------
/** Clé de type d'une alerte : contrôle → son intitulé sans le client (« Incohérence · Doublon possible ») ; sinon source + catégorie. */
export function cleTypeAlerte(a) {
  if (a?.source === 'controle') return `controle:${String(a.titre ?? '').split(' — ')[0].trim()}`;
  if (a?.source === 'auto') return `auto:${a.cleTexte ?? a.type ?? ''}`;
  return `${a?.source ?? ''}:${a?.categorie ?? ''}`;
}
export const estResolvableEnLot = (a) => !!a && a.source !== 'auto' && estActive(a) && typeof a.id === 'string' && a.id !== '';
/** → [{ cle, alertes }] du plus nombreux au moins nombreux (puis clé), alertes résolvables seulement. */
export function groupesATraiter(alertes) {
  const m = new Map();
  for (const a of liste(alertes)) {
    if (!estResolvableEnLot(a)) continue;
    const k = cleTypeAlerte(a);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(a);
  }
  return [...m.entries()].map(([cle, l]) => ({ cle, alertes: l }))
    .sort((x, y) => y.alertes.length - x.alertes.length || x.cle.localeCompare(y.cle));
}
