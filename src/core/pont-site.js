// =============================================================================
// src/core/pont-site.js — Pont du site de réservation du studio (logique pure, ARCHITECTURE §39).
//
// Le site public de réservation est un AUTRE projet Firebase, qui reste inchangé. Le CRM le lit en LECTURE SEULE
// (collection `orders`) et en tire : des lignes « SITE » dans le planning du studio, des conflits de créneaux, des alertes,
// et l'enregistrement de l'acompte (encaissement) puis de la vente dans le CRM.
// Rien ici ne touche au DOM, à Firebase ni à l'horloge : `now` / `today` sont toujours passés en paramètre.
//
// Format d'une commande du site (champs génériques ; seuls ceux-ci sont lus) :
//   status 'pending' | 'confirmed' | 'done' | 'cancelled' ; ref ; note ; createdAt ; holdExpiresAt ;
//   customer {name, phone} ; deposit {amount, at} ; refund ; cancelledBy ; cancelledAt ;
//   pricing {total (null = sur devis), lines [{service, label, price (null = sur devis), booking {date, start, durationMinutes}}]}.
// Dates : horodatage Firestore (toMillis / seconds), nombre de millisecondes, ou rien.
// =============================================================================
import { entier } from './money.js';
import { estJour, jourDe, msDe } from './dates.js';
import { telKey } from './text.js';
import { minutesDe, conflitRdv, reglagesStudio } from './studio.js';

export const STATUTS_SITE = ['pending', 'confirmed', 'done', 'cancelled'];
export const SERVICES_SITE = ['studio', 'product', 'video', 'editing', 'ad'];
export const CAISSES_ACOMPTE = ['liquide', 'baridimob'];
/** Identifiant de commande utilisable dans `site_{id}` (≤ 100 caractères au total, sûr pour un chemin). */
export const RE_ID_COMMANDE = /^[A-Za-z0-9_-]{1,90}$/;
export const PREFIXE_ID = 'site_';
export const JOURS_ANNULEE = 7;
/** Seules les commandes récentes sont relues dans le CRM (lectures bornées, plan gratuit). */
export const FENETRE_JOURS = 120;
/** Durée d'une ligne sans durée connue (comme l'ancien CRM). */
export const DUREE_DEFAUT_MIN = 60;

export const CHAMPS_CONFIG_SITE = ['apiKey', 'authDomain', 'projectId', 'appId'];
export const CONFIG_SITE_VIDE = Object.freeze({
  apiKey: '', authDomain: '', projectId: '', appId: '', caisseAcompte: 'baridimob', adresseEquipe: '',
});

const obj = (v) => (v !== null && typeof v === 'object' && !Array.isArray(v) ? v : {});
const chaine = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** Horodatage Firestore / millisecondes → millisecondes (0 si absent). */
export function msDeHorodatage(v) {
  if (v === null || v === undefined) return 0;
  if (typeof v === 'number') return Number.isFinite(v) && v > 0 ? Math.round(v) : 0;
  if (typeof v.toMillis === 'function') { const n = Number(v.toMillis()); return Number.isFinite(n) && n > 0 ? n : 0; }
  if (Number.isFinite(v.seconds)) return Math.round(v.seconds * 1000 + (Number.isFinite(v.nanoseconds) ? v.nanoseconds / 1e6 : 0));
  return 0;
}

/** Montant du site (nombre) → dinars entiers ≥ 0, ou null si absent / illisible (sur devis). */
function montantOuNull(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
}

// ---------------------------------------------------------------------------
// Réglages « Site de réservation » (settings/general.siteStudio)
// ---------------------------------------------------------------------------
export function reglagesSite(reglages) {
  const s = obj(obj(reglages).siteStudio);
  const r = {
    apiKey: chaine(s.apiKey, 120), authDomain: chaine(s.authDomain, 120), projectId: chaine(s.projectId, 80), appId: chaine(s.appId, 150),
    caisseAcompte: CAISSES_ACOMPTE.includes(s.caisseAcompte) ? s.caisseAcompte : 'baridimob',
    adresseEquipe: chaine(s.adresseEquipe, 300),
  };
  r.complete = CHAMPS_CONFIG_SITE.every((k) => r[k] !== '');
  return r;
}

/** Configuration web Firebase à donner au SDK (jamais d'autre champ). */
export function configFirebaseSite(r) {
  return Object.fromEntries(CHAMPS_CONFIG_SITE.map((k) => [k, r[k]]));
}

// ---------------------------------------------------------------------------
// Lecture d'une commande
// ---------------------------------------------------------------------------
function ligneDepuis(l, i) {
  const x = obj(l);
  const service = SERVICES_SITE.includes(x.service) ? x.service : 'autre';
  const b = obj(x.booking);
  let rdv = null;
  if (service === 'studio' && estJour(b.date) && Number.isFinite(minutesDe(b.start))) {
    const debut = minutesDe(b.start);
    const duree = Number.isFinite(Number(b.durationMinutes)) && Number(b.durationMinutes) > 0 ? Math.round(Number(b.durationMinutes)) : DUREE_DEFAUT_MIN;
    rdv = { date: b.date, heure: b.start, debut, dureeMin: duree, fin: Math.min(1440, debut + duree) };
  }
  return { index: i, service, libelle: chaine(x.label, 80), prixDzd: montantOuNull(x.price), rdv };
}

/** Commande lue (id + données du site) → commande propre, ou null si l'identifiant est inutilisable. */
export function commandeDepuis(id, donnees) {
  if (typeof id !== 'string' || !RE_ID_COMMANDE.test(id)) return null;
  const o = obj(donnees);
  const p = obj(o.pricing);
  const dep = obj(o.deposit);
  const acompte = montantOuNull(dep.amount);
  const client = obj(o.customer);
  return {
    id,
    ref: chaine(o.ref, 40),
    statut: STATUTS_SITE.includes(o.status) ? o.status : 'autre',
    client: { nom: chaine(client.name, 80), telephone: chaine(client.phone, 30), cle: telKey(client.phone) },
    lignes: (Array.isArray(p.lines) ? p.lines : []).map(ligneDepuis),
    totalDzd: montantOuNull(p.total),
    acompteDzd: acompte && acompte > 0 ? acompte : 0,
    acompteLe: msDeHorodatage(dep.at),
    expireLe: msDeHorodatage(o.holdExpiresAt),
    annuleePar: chaine(o.cancelledBy, 20) || null,
    annuleeLe: msDeHorodatage(o.cancelledAt),
    remboursee: !!o.refund,
    note: chaine(o.note, 300),
    creeLe: msDeHorodatage(o.createdAt),
  };
}

export const code = (id) => String(id ?? '').slice(0, 6).toUpperCase();
export const idEncaissementAcompte = (id) => `${PREFIXE_ID}${id}`;
export const idVente = (id) => `${PREFIXE_ID}${id}`;
export const prefixeReste = (id) => `${PREFIXE_ID}${id}_r`;

/** Délai d'acompte dépassé : en attente et `holdExpiresAt` passé. */
export const delaiDepasse = (c, now) => c.statut === 'pending' && c.expireLe > 0 && c.expireLe < now;

/** Résumé court (≤ 3 morceaux) : « studio 2026-12-30 10:00, Vidéo ». */
export function resume(c) {
  return c.lignes.map((l) => (l.rdv ? `${l.rdv.date} ${l.rdv.heure}` : (l.libelle || l.service))).slice(0, 3).join(', ');
}

// ---------------------------------------------------------------------------
// Planning : lignes « SITE » et conflits
// ---------------------------------------------------------------------------
/**
 * Lignes de location du studio du site, au format des rendez-vous du CRM (lecture seule). Seules les commandes en attente,
 * confirmées ou terminées comptent : une commande annulée libère le créneau.
 * `liaisons` : Map orderId → {clientId, restesDzd}. Le « payé » = acompte du site + restes encaissés dans le CRM.
 */
export function lignesPlanning(commandes, liaisons = new Map(), now = 0) {
  const sortie = [];
  for (const c of commandes ?? []) {
    if (!['pending', 'confirmed', 'done'].includes(c.statut)) continue;
    const l = liaisons.get(c.id) ?? null;
    // Le payé remplit les créneaux dans l'ordre ; le dernier garde l'excédent.
    let aRepartir = c.acompteDzd + entier(l?.restesDzd);
    const dernier = c.lignes.filter((x) => x.rdv).at(-1);
    for (const ligne of c.lignes) {
      if (!ligne.rdv) continue;
      const paye = ligne === dernier ? aRepartir : Math.min(aRepartir, ligne.prixDzd ?? 0);
      aRepartir -= paye;
      sortie.push({
        id: `${PREFIXE_ID}${c.id}_${ligne.index}`, site: true, orderId: c.id, code: code(c.id), ref: c.ref,
        clientId: l?.clientId ?? null, clientNom: c.client.nom || '', telephone: c.client.telephone,
        date: ligne.rdv.date, heure: ligne.rdv.heure, dureeMin: ligne.rdv.dureeMin, debut: ligne.rdv.debut, fin: ligne.rdv.fin,
        type: ligne.libelle || '', prixDzd: ligne.prixDzd ?? 0,
        versements: paye > 0 ? [{ montantDzd: paye }] : [],
        statut: c.statut === 'confirmed' ? 'confirme' : c.statut === 'done' ? 'termine' : 'attente',
        expire: delaiDepasse(c, now), note: c.note,
      });
    }
  }
  return sortie;
}

/**
 * Créneaux des commandes annulées : montrés dans le planning (statut « annulé ») mais ne bloquent aucun créneau et ne
 * comptent aucun reste à payer.
 */
export function lignesAnnulees(commandes) {
  const sortie = [];
  for (const c of commandes ?? []) {
    if (c.statut !== 'cancelled') continue;
    for (const ligne of c.lignes) {
      if (!ligne.rdv) continue;
      sortie.push({
        id: `${PREFIXE_ID}${c.id}_${ligne.index}`, site: true, orderId: c.id, code: code(c.id), ref: c.ref,
        clientId: null, clientNom: c.client.nom || '', telephone: c.client.telephone,
        date: ligne.rdv.date, heure: ligne.rdv.heure, dureeMin: ligne.rdv.dureeMin, debut: ligne.rdv.debut, fin: ligne.rdv.fin,
        type: ligne.libelle || '', prixDzd: ligne.prixDzd ?? 0, versements: [], statut: 'annule',
        acompteDzd: c.acompteDzd, remboursee: c.remboursee, note: c.note,
      });
    }
  }
  return sortie;
}

/**
 * Ligne du site qui empêche `{id?, date, heure, dureeMin}` (ou null) : même règle que `conflitRdv` (bout à bout permis, option
 * « un seul rendez-vous par jour » comprise). Une ligne en attente d'acompte bloque aussi le créneau (comme sur le site).
 */
export function conflitSite(saisie, lignes, reglages = null) {
  return conflitRdv({ ...saisie, id: null }, (lignes ?? []).filter((l) => l.statut !== 'annule'), reglagesStudio(reglages)) ?? null;
}

// ---------------------------------------------------------------------------
// Argent : reste, étapes d'enregistrement dans le CRM
// ---------------------------------------------------------------------------
/** Reste à payer = total − acompte du site − restes encaissés ici ; null si le prix est sur devis. */
export function resteSite(c, liaison) {
  if (c.totalDzd === null) return null;
  return Math.max(0, c.totalDzd - c.acompteDzd - entier(liaison?.restesDzd));
}

/**
 * La prestation est rendue : commande « terminée », ou « confirmée » dont TOUTES les lignes sont des locations de studio dont
 * le créneau est passé. (Décision D20 : la vente — donc la dette et le CA — naît quand la prestation est rendue.)
 */
export function prestationRendue(c, now) {
  if (c.statut === 'done') return true;
  if (c.statut !== 'confirmed' || !c.lignes.length || c.lignes.some((l) => !l.rdv)) return false;
  return c.lignes.every((l) => msDe(l.rdv.date, '00:00') + l.rdv.fin * 60000 <= now);
}

/** Jour (Alger) de la vente : le jour du dernier créneau, jamais dans le futur ; sinon aujourd'hui. */
export function jourVente(c, today) {
  const jours = c.lignes.filter((l) => l.rdv).map((l) => l.rdv.date).sort();
  const j = jours[jours.length - 1];
  return j && j <= today ? j : today;
}

/** Jour (Alger) de l'acompte. */
export function jourAcompte(c, now) {
  return jourDe(c.acompteLe > 0 ? c.acompteLe : now);
}

/** Jour d'enregistrement : jamais avant le verrou de caisse (`depuis`). */
export const jourOuvert = (jour, depuis) => (depuis && jour < depuis ? depuis : jour);

/**
 * Où en est la commande vis-à-vis du CRM ?
 *  - 'sans_effet'    : en attente, annulée ou sans acompte → rien à écrire ;
 *    (prix sur devis : l'acompte entre en caisse comme les autres ; aucune vente automatique, faute de prix)
 *  - 'ancienne'      : acompte reçu avant le « nouveau départ » (`depuis`) → déjà dans le solde importé, rien à écrire ;
 *  - 'client_a_relier' : acompte confirmé mais client du CRM pas encore choisi ;
 *  - 'acompte' | 'vente' : prochaine écriture à faire (idempotente) ;
 *  - 'a_jour'        : tout est enregistré.
 * `liaison` = {clientId, acompteDzd, venteDzd, venteAnnulee?} lus dans le CRM (null = rien d'enregistré) ; une vente annulée à
 * la main (`venteAnnulee`) n'est plus à faire.
 * `ecarts` : écarts à contrôler à la main (le CRM ne corrige jamais seul un montant déjà enregistré).
 */
export function etatLiaison(c, liaison, { depuis = null, now = 0 } = {}) {
  const ecarts = [];
  const l = liaison ?? { clientId: null, acompteDzd: null, venteDzd: null };
  if (c.statut === 'cancelled') {
    if (l.acompteDzd !== null) ecarts.push('annulee_apres_acompte');
    return { etat: 'sans_effet', etape: null, ecarts };
  }
  if (!['confirmed', 'done'].includes(c.statut) || c.acompteDzd <= 0 || (c.totalDzd !== null && c.totalDzd <= 0)) return { etat: 'sans_effet', etape: null, ecarts };
  if (depuis && jourAcompte(c, now) < depuis && l.acompteDzd === null) return { etat: 'ancienne', etape: null, ecarts };
  if (l.acompteDzd !== null && l.acompteDzd !== c.acompteDzd) ecarts.push('acompte');
  if (l.venteDzd !== null && c.totalDzd !== null && l.venteDzd !== c.totalDzd) ecarts.push('prix');
  if (!l.clientId) return { etat: 'client_a_relier', etape: null, ecarts };
  if (l.acompteDzd === null) return { etat: 'acompte', etape: 'acompte', ecarts };
  if (c.totalDzd !== null && l.venteDzd === null && !l.venteAnnulee && prestationRendue(c, now)) return { etat: 'vente', etape: 'vente', ecarts };
  return { etat: 'a_jour', etape: null, ecarts };
}

/** Commande à relire dans le CRM : créée, payée ou prévue dans les FENETRE_JOURS derniers jours (ou à venir). */
export function commandeRecente(c, now) {
  const limite = now - FENETRE_JOURS * 86400000;
  return c.creeLe === 0 || c.creeLe >= limite || c.acompteLe >= limite
    || c.lignes.some((l) => l.rdv && msDe(l.rdv.date, '00:00') >= limite);
}

/** Clients du CRM dont le téléphone correspond (mêmes 9 derniers chiffres). */
export function clientsParTelephone(clients, telephone) {
  const k = telKey(telephone);
  if (!k) return [];
  return (clients ?? []).filter((c) => c && c.archive !== true && (c.telKey === k || telKey(c.telephone) === k));
}

/** Libellé de la vente (≤ 80 caractères). */
export function libelleVenteSite(c) {
  return `Site ${c.ref || code(c.id)}${resume(c) ? ` · ${resume(c)}` : ''}`.slice(0, 80);
}

/** Note de l'acompte / d'un reste (≤ 300 caractères). */
export const noteAcompte = (c) => `Acompte du site ${c.ref || code(c.id)}`.slice(0, 300);
export const noteReste = (c) => `Reste du site ${c.ref || code(c.id)}`.slice(0, 300);

// ---------------------------------------------------------------------------
// « Remboursé » sur l'alerte d'argent d'une annulation : l'alerte est fermée pour tout le monde (siteRembourses/{commande})
// ---------------------------------------------------------------------------
/** Id de l'écriture « Rendre l'avance » d'une commande annulée : une seule par commande. */
export const idRemboursementSite = (idCommande) => `rmb_site_${idCommande}`;

/** Alerte d'argent d'une commande annulée (acompte à rembourser / à enregistrer) : celle qui porte le bouton « Remboursé ». */
export function alerteArgentAnnulation(type, commande, liaison = null) {
  if (!commande || commande.statut !== 'cancelled') return false;
  if (type === 'site_rembourser' || type === 'site_rembourse_crm') return true;
  return type === 'site_ecart' && (liaison?.acompteDzd ?? null) !== null;
}

/**
 * Remboursement du client déjà saisi pour cette annulation (« Rendre l'avance » fait à la main) : même montant que l'acompte,
 * daté du jour de l'annulation ou après, jamais annulé, et pas déjà rattaché à une autre commande (`pris` = ids).
 */
export function remboursementDejaSaisi(remboursements, commande, { pris = new Set() } = {}) {
  const l = Array.isArray(remboursements) ? remboursements : [];
  const annules = new Set(l.filter((r) => r?.type === 'annulation').map((r) => r.annuleId));
  const t = commande.annuleeLe || commande.acompteLe || commande.creeLe;
  const depuis = t > 0 ? jourDe(t) : '';
  return l.filter((r) => r?.type === 'remboursement' && r.montantDzd === commande.acompteDzd && String(r.date) >= depuis
    && !annules.has(r.id) && !pris.has(r.id))
    .sort((a, b) => String(a.date).localeCompare(String(b.date)))[0] ?? null;
}

// ---------------------------------------------------------------------------
// Alertes (calculées à l'ouverture, jamais stockées : clés stables `auto_{type}_{id}`)
// ---------------------------------------------------------------------------
/**
 * Alertes du site : acompte en attente, délai dépassé (créneau encore bloqué), annulée par le client (7 jours, ou acompte à
 * rembourser), client à relier, écart de montant, site non relié (admin). Tableau de
 * `{type, refId, niveau, categorie, lien, vars, date, ts}` ; `core/alertes.js` en fait des alertes automatiques.
 * `etat` : 'inactif' | 'non_relie' | 'chargement' | 'actif' | 'refuse' | 'erreur'.
 */
export function alertesSite({ commandes, liaisons = new Map(), etat = 'inactif', now, today, estAdmin = false, depuis = null, rdvCrm = [], reglages = null } = {}) {
  const r = [];
  if (!estJour(today)) return r;
  if (['non_relie', 'refuse', 'erreur'].includes(etat)) {
    if (estAdmin || etat !== 'non_relie') r.push({ type: 'site_non_relie', refId: 'site', niveau: 'info', categorie: 'suivi', lien: { type: 'autre', id: null, nom: '' }, vars: { etat }, date: today, ts: 0 });
    return r;
  }
  if (etat !== 'actif') return r;
  const lienDe = (c) => ({ type: 'autre', id: c.id, nom: c.client.nom });
  const jourDeC = (c) => jourDe(c.creeLe > 0 ? c.creeLe : now);
  const semaine = now - JOURS_ANNULEE * 86400000;
  for (const c of commandes ?? []) {
    const vars = { client: c.client.nom, reference: c.ref || code(c.id), resume: resume(c) };
    if (c.statut === 'pending') {
      if (delaiDepasse(c, now)) r.push({ type: 'site_delai', refId: c.id, niveau: 'urgent', categorie: 'paiement', lien: lienDe(c), vars, date: jourDeC(c), ts: c.expireLe });
      else r.push({ type: 'site_attente', refId: c.id, niveau: 'attention', categorie: 'paiement', lien: lienDe(c), vars, date: jourDeC(c), ts: c.creeLe });
      continue;
    }
    if (c.statut === 'cancelled' && c.annuleePar === 'client') {
      const aRembourser = c.acompteDzd > 0 && !c.remboursee;
      // Remboursé sur le site mais l'acompte est enregistré ici : la caisse du CRM reste gonflée tant que le remboursement
      // n'y est pas saisi. Alerte sans limite de 7 jours, à marquer « résolue » une fois fait.
      const aSaisir = c.remboursee && (liaisons.get(c.id)?.acompteDzd ?? null) !== null;
      if (aSaisir) r.push({ type: 'site_rembourse_crm', refId: c.id, niveau: 'urgent', categorie: 'paiement', lien: lienDe(c), vars: { ...vars, acompteDzd: liaisons.get(c.id).acompteDzd }, date: jourDeC(c), ts: c.annuleeLe });
      else if (aRembourser) r.push({ type: 'site_rembourser', refId: c.id, niveau: 'urgent', categorie: 'paiement', lien: lienDe(c), vars: { ...vars, acompteDzd: c.acompteDzd }, date: jourDeC(c), ts: c.annuleeLe });
      else if (c.annuleeLe > semaine) r.push({ type: 'site_annulee', refId: c.id, niveau: 'urgent', categorie: 'suivi', lien: lienDe(c), vars, date: jourDeC(c), ts: c.annuleeLe });
      continue;
    }
    // Créneau confirmé sur le site alors qu'un rendez-vous du CRM l'occupe déjà (le site ne voit pas le planning du CRM).
    if (c.statut === 'confirmed') {
      for (const l of c.lignes) {
        if (!l.rdv || l.rdv.date < today) continue;
        const b = conflitRdv({ date: l.rdv.date, heure: l.rdv.heure, dureeMin: l.rdv.dureeMin }, rdvCrm, reglagesStudio(reglages));
        if (!b) continue;
        r.push({ type: 'site_conflit', refId: c.id, niveau: 'urgent', categorie: 'suivi', lien: lienDe(c), vars: { ...vars, autre: b.clientNom ?? '', creneau: `${l.rdv.date} ${l.rdv.heure}` }, date: l.rdv.date, ts: c.acompteLe });
        break;
      }
    }
    const e = etatLiaison(c, liaisons.get(c.id) ?? null, { depuis, now });
    if (e.etat === 'client_a_relier') r.push({ type: 'site_relier', refId: c.id, niveau: 'attention', categorie: 'suivi', lien: lienDe(c), vars, date: jourDeC(c), ts: c.acompteLe });
    if (e.ecarts.length) r.push({ type: 'site_ecart', refId: c.id, niveau: 'attention', categorie: 'paiement', lien: lienDe(c), vars: { ...vars, ecarts: e.ecarts.join(', ') }, date: jourDeC(c), ts: c.acompteLe });
  }
  return r;
}

// ---------------------------------------------------------------------------
// Autres services (shooting, vidéo, montage, pub) : commandes ouvertes qui ne sont pas (seulement) une location de studio
// ---------------------------------------------------------------------------
export function autresServices(commandes) {
  return (commandes ?? [])
    .filter((c) => (c.statut === 'pending' || c.statut === 'confirmed') && c.lignes.some((l) => l.service !== 'studio'))
    .map((c) => ({ commande: c, lignes: c.lignes.filter((l) => l.service !== 'studio') }));
}
