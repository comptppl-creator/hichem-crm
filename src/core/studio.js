// =============================================================================
// src/core/studio.js — Section Studio : rendez-vous studio et shooting produits (logique pure).
// Comportement repris de l'ancien CRM (assets/js/studio.js) : créneaux qui ne se chevauchent jamais le même
// jour (option « un seul rendez-vous par jour »), versements (acompte / payé en totalité), fiches produit
// avec date de remise du fichier final, alertes (rendez-vous du jour / demain, solde à encaisser, remises).
// Montants : dinars entiers. Heures : 'HH:MM' (heure d'Alger) ; `debut` / `fin` : minutes depuis minuit.
// Rien ici ne touche au DOM, à Firebase ou à l'horloge : `today` est toujours passé en paramètre.
// =============================================================================
import { entier } from './money.js';
import { estJour, ajouterJours, joursEntre, bornesSemaine, bornesMois, moisDe, dansPeriode } from './dates.js';
import { normaliser } from './text.js';
import { MAX_DZD } from './constants.js';

export const STATUTS_RDV = ['confirme', 'termine', 'annule'];
export const STATUTS_SHOOTING = ['a_faire', 'shooting_fait', 'retouche', 'livre'];
export const STATUTS_SHOOTING_OUVERTS = ['a_faire', 'shooting_fait', 'retouche'];
/** Hors des étapes du travail : un shooting annulé (l'argent versé reste en avance du client, comme un rendez-vous). */
export const STATUT_SHOOTING_ANNULE = 'annule';
export const FILTRES_SHOOTING = ['en_cours', 'a_encaisser', 'livres', 'annules', 'tous'];

/**
 * D2 : de l'argent a-t-il été rendu au client depuis un versement de cette fiche ? Alors elle ne se réactive pas (le « versé »
 * affiché serait faux) : on crée une nouvelle réservation. Un remboursement annulé ne compte pas.
 */
export function rembourseDepuisVersement(r, remboursements) {
  const dates = liste(r?.versements).map((v) => String(v.date ?? '')).filter(Boolean).sort();
  if (!dates.length) return false;
  const l = liste(remboursements);
  const annules = new Set(l.filter((x) => x?.type === 'annulation').map((x) => x.annuleId));
  return l.some((x) => x?.type === 'remboursement' && !annules.has(x.id) && String(x.date ?? '') >= dates[0]);
}

/** Changement de statut permis : annuler tant que rien n'est livré ni vendu ; un annulé ne fait que reprendre « à faire ». */
export function transitionShootingPermise(s, vers) {
  if (s?.statut === STATUT_SHOOTING_ANNULE) return vers === 'a_faire';
  if (vers === STATUT_SHOOTING_ANNULE) return STATUTS_SHOOTING_OUVERTS.includes(s?.statut) && !s?.venteId;
  return STATUTS_SHOOTING.includes(vers);
}
export const FILTRES_STATUT_RDV = ['tous', 'confirme', 'a_encaisser', 'termine', 'annule'];
export const PERIODES_STUDIO = ['jour', 'semaine', 'mois'];
export const DUREE_MIN = 15;
export const DUREE_MAX = 720;
export const STUDIO_DEFAUTS = Object.freeze({ ouverture: '09:00', fermeture: '19:00', dureeDefautMin: 120, unParJour: false });
/** Une remise « proche » : dans 0 à 2 jours (ancien CRM). */
export const JOURS_REMISE_PROCHE = 2;

const RE_HEURE = /^([01][0-9]|2[0-3]):([0-5][0-9])$/;
const liste = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);
const vide = (v) => v === null || v === undefined || (typeof v === 'string' && v.trim() === '');

// ---------------------------------------------------------------------------
// Heures
// ---------------------------------------------------------------------------
/** 'HH:MM' → minutes depuis minuit (NaN si illisible). */
export function minutesDe(hhmm) {
  const m = typeof hhmm === 'string' ? RE_HEURE.exec(hhmm) : null;
  return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
}

/** minutes → 'HH:MM'. */
export function heureDeMinutes(min) {
  const n = Math.max(0, Math.floor(Number(min) || 0));
  return `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
}

/** Réglages du studio fusionnés avec les défauts (valeur incohérente → défaut). */
export function reglagesStudio(doc) {
  const d = doc && typeof doc === 'object' ? doc : {};
  const r = { ...STUDIO_DEFAUTS };
  const o = minutesDe(d.ouverture);
  const f = minutesDe(d.fermeture);
  if (Number.isFinite(o) && Number.isFinite(f) && f > o) { r.ouverture = d.ouverture; r.fermeture = d.fermeture; }
  if (Number.isInteger(d.dureeDefautMin) && d.dureeDefautMin >= DUREE_MIN && d.dureeDefautMin <= DUREE_MAX) r.dureeDefautMin = d.dureeDefautMin;
  r.unParJour = d.unParJour === true;
  return r;
}

function debutDe(r) {
  if (Number.isInteger(r?.debut)) return r.debut;
  return minutesDe(r?.heure);
}
function finDe(r, reglages) {
  if (Number.isInteger(r?.fin)) return r.fin;
  const d = debutDe(r);
  const duree = Number.isInteger(r?.dureeMin) && r.dureeMin > 0 ? r.dureeMin : reglagesStudio(reglages).dureeDefautMin;
  return d + duree;
}

// ---------------------------------------------------------------------------
// Chevauchements (cœur de la règle)
// ---------------------------------------------------------------------------
/**
 * Rendez-vous qui empêche `{id?, date, heure, dureeMin}` (ou null). Les rendez-vous annulés ne bloquent jamais ;
 * un rendez-vous terminé occupe toujours son créneau. Deux créneaux bout à bout (10:00-12:00 puis 12:00) sont permis.
 * `reglages.unParJour` : tout autre rendez-vous du même jour bloque.
 */
export function conflitRdv(saisie, rdvs, reglages = null) {
  const s = minutesDe(saisie?.heure);
  const duree = Number.isInteger(saisie?.dureeMin) && saisie.dureeMin > 0 ? saisie.dureeMin : reglagesStudio(reglages).dureeDefautMin;
  const e = s + duree;
  const un = reglagesStudio(reglages).unParJour;
  if (!estJour(saisie?.date) || !Number.isFinite(s)) return null;
  return liste(rdvs).find((b) => {
    if ((saisie.id && b.id === saisie.id) || b.statut === 'annule' || b.date !== saisie.date) return false;
    if (un) return true;
    const bd = debutDe(b);
    const bf = finDe(b, reglages);
    return Number.isFinite(bd) && s < bf && bd < e;
  }) ?? null;
}

/** Index du jour `{rdvId: {debut, fin}}` → liste de rendez-vous comparables par `conflitRdv`. */
export function creneauxVersListe(creneaux, date) {
  const c = creneaux && typeof creneaux === 'object' ? creneaux : {};
  return Object.entries(c)
    .filter(([, v]) => v && Number.isInteger(v.debut) && Number.isInteger(v.fin))
    .map(([id, v]) => ({ id, date, debut: v.debut, fin: v.fin, statut: 'confirme' }));
}

/** Nouvel index du jour : ajoute / remplace `id` (entree = {debut, fin}) ou le retire (entree = null). */
export function indexApres(creneaux, id, entree) {
  const r = { ...(creneaux && typeof creneaux === 'object' ? creneaux : {}) };
  if (entree) r[id] = { debut: entree.debut, fin: entree.fin }; else delete r[id];
  return r;
}

/** Heures de début libres (pas de 30 min, dans les heures d'ouverture), 8 au plus. */
export function creneauxLibres(date, dureeMin, rdvs, reglages = null, { ignorer = null, pas = 30, max = 8 } = {}) {
  const r = reglagesStudio(reglages);
  const o = minutesDe(r.ouverture);
  const f = minutesDe(r.fermeture);
  const d = Number.isInteger(dureeMin) && dureeMin > 0 ? dureeMin : r.dureeDefautMin;
  const sortie = [];
  for (let m = o; m + d <= f && sortie.length < max; m += pas) {
    const heure = heureDeMinutes(m);
    if (!conflitRdv({ id: ignorer, date, heure, dureeMin: d }, rdvs, r)) sortie.push(heure);
  }
  return sortie;
}

// ---------------------------------------------------------------------------
// Versements
// ---------------------------------------------------------------------------
export function payeDe(r) {
  return liste(r?.versements).reduce((s, v) => s + entier(v.montantDzd), 0);
}

/** {etat: 'total' | 'acompte' | 'rien', payeDzd, resteDzd} — libellés « Payé en totalité » / « Acompte versé » / « Rien versé ». */
export function etatPaiement(r) {
  const prix = Math.max(0, entier(r?.prixDzd));
  const paye = payeDe(r);
  const reste = Math.max(0, prix - paye);
  if (prix > 0 && paye >= prix) return { etat: 'total', payeDzd: paye, resteDzd: 0 };
  if (paye > 0) return { etat: 'acompte', payeDzd: paye, resteDzd: reste };
  return { etat: 'rien', payeDzd: 0, resteDzd: reste };
}

/** Code d'erreur d'un versement (null si accepté) : entier > 0 et, si le prix est fixé, pas plus que le reste. */
export function erreurVersement(r, montantDzd) {
  if (typeof montantDzd !== 'number' || !Number.isInteger(montantDzd)) return 'montant_invalide';
  if (montantDzd <= 0) return 'positif_attendu';
  if (montantDzd > MAX_DZD) return 'trop_grand';
  if (entier(r?.prixDzd) > 0 && montantDzd > etatPaiement(r).resteDzd) return 'trop_grand';
  return null;
}

// ---------------------------------------------------------------------------
// Validation des saisies
// ---------------------------------------------------------------------------
function verif() {
  const erreurs = [];
  return { erreurs, err: (champ, code) => erreurs.push({ champ, code }), res: () => ({ ok: erreurs.length === 0, erreurs }) };
}
function texte(c, champ, v, max, requis = false) {
  if (vide(v)) { if (requis) c.err(champ, 'requis'); return; }
  if (typeof v !== 'string') c.err(champ, 'valeur_inconnue');
  else if (v.length > max) c.err(champ, 'trop_long');
}
function prix(c, champ, v) {
  if (vide(v)) return;                                   // facultatif : 0 par défaut
  if (typeof v !== 'number' || !Number.isInteger(v)) return c.err(champ, 'montant_invalide');
  if (v < 0) return c.err(champ, 'positif_attendu');
  if (v > MAX_DZD) c.err(champ, 'trop_grand');
}
function premierVersement(c, s) {
  const v = s.premierVersementDzd;
  if (vide(v) || v === 0) return;
  const code = erreurVersement({ prixDzd: s.prixDzd ?? 0, versements: [] }, v);
  if (code) c.err('premierVersementDzd', code);
}

/** Saisie d'un rendez-vous : client, date, heure, durée (15 min – 12 h, fin le même jour), prix ≥ 0, textes. */
export function validerRdv(s) {
  s = s && typeof s === 'object' ? s : {};
  const c = verif();
  if (vide(s.clientId)) c.err('clientId', 'requis');
  if (vide(s.date)) c.err('date', 'requis'); else if (!estJour(s.date)) c.err('date', 'date_invalide');
  const debut = minutesDe(s.heure);
  if (vide(s.heure)) c.err('heure', 'requis'); else if (!Number.isFinite(debut)) c.err('heure', 'heure_invalide');
  if (!Number.isInteger(s.dureeMin)) c.err('dureeMin', vide(s.dureeMin) ? 'requis' : 'entier_attendu');
  else if (s.dureeMin < DUREE_MIN) c.err('dureeMin', 'positif_attendu');
  else if (s.dureeMin > DUREE_MAX) c.err('dureeMin', 'trop_grand');
  else if (Number.isFinite(debut) && debut + s.dureeMin > 24 * 60) c.err('dureeMin', 'heure_invalide');
  prix(c, 'prixDzd', s.prixDzd);
  texte(c, 'type', s.type, 60);
  texte(c, 'telephone', s.telephone, 30);
  texte(c, 'note', s.note, 300);
  premierVersement(c, s);
  return c.res();
}

/** Saisie d'une fiche shooting : produit, client, remise requise (pas avant le shooting), prix ≥ 0. */
export function validerShooting(s) {
  s = s && typeof s === 'object' ? s : {};
  const c = verif();
  texte(c, 'produit', s.produit, 80, true);
  if (vide(s.clientId)) c.err('clientId', 'requis');
  if (!vide(s.dateShooting) && !estJour(s.dateShooting)) c.err('dateShooting', 'date_invalide');
  if (vide(s.dateRemise)) c.err('dateRemise', 'requis');
  else if (!estJour(s.dateRemise)) c.err('dateRemise', 'date_invalide');
  else if (estJour(s.dateShooting) && s.dateShooting > s.dateRemise) c.err('dateRemise', 'date_invalide');
  prix(c, 'prixDzd', s.prixDzd);
  texte(c, 'telephone', s.telephone, 30);
  texte(c, 'note', s.note, 300);
  premierVersement(c, s);
  return c.res();
}

// ---------------------------------------------------------------------------
// Statuts et vente
// ---------------------------------------------------------------------------
const TRANSITIONS_RDV = { confirme: ['termine', 'annule'], annule: ['confirme'], termine: [] };
export function transitionRdvPermise(de, vers) {
  return (TRANSITIONS_RDV[de] ?? []).includes(vers);
}

/**
 * Décision D20 : la vente (dette + chiffre d'affaires) naît quand la prestation est rendue — rendez-vous
 * « terminé » ou shooting « livré » — si le prix est fixé et qu'aucune vente n'existe encore.
 */
export function venteNecessaire(r, vers) {
  return (vers === 'termine' || vers === 'livre') && entier(r?.prixDzd) > 0 && !r?.venteId;
}

function jj(jour) { return estJour(jour) ? `${jour.slice(8, 10)}/${jour.slice(5, 7)}/${jour.slice(0, 4)}` : ''; }

/** Libellé de la vente créée (≤ 80 caractères). */
export function libelleVente(genre, r) {
  const base = genre === 'rdv'
    ? [`Rendez-vous studio ${jj(r?.date)} ${r?.heure ?? ''}`.trim(), r?.type || null]
    : ['Shooting produit', r?.produit || null];
  return base.filter(Boolean).join(' · ').slice(0, 80);
}

// ---------------------------------------------------------------------------
// Remises (shooting)
// ---------------------------------------------------------------------------
/** {etat: 'annule' | 'livre' | 'retard' | 'aujourdhui' | 'bientot' | 'plus_tard', jours} ; jours = écart absolu. */
export function etatRemise(s, today) {
  if (s?.statut === 'annule') return { etat: 'annule', jours: null };
  if (s?.statut === 'livre') return { etat: 'livre', jours: null };
  if (!estJour(s?.dateRemise) || !estJour(today)) return { etat: 'plus_tard', jours: null };
  const d = joursEntre(today, s.dateRemise);
  if (d < 0) return { etat: 'retard', jours: -d };
  if (d === 0) return { etat: 'aujourdhui', jours: 0 };
  if (d <= JOURS_REMISE_PROCHE) return { etat: 'bientot', jours: d };
  return { etat: 'plus_tard', jours: d };
}

// ---------------------------------------------------------------------------
// Listes : périodes, filtres, tris, résumés (sur TOUTE la liste filtrée)
// ---------------------------------------------------------------------------
export function periodeStudio(type, jour) {
  if (type === 'jour') return { du: jour, au: jour };
  if (type === 'mois') return bornesMois(moisDe(jour));
  return bornesSemaine(jour);
}

function correspondTexte(r, q, champs) {
  if (vide(q)) return true;
  const n = normaliser(q);
  return champs.some((k) => normaliser(String(r[k] ?? '')).includes(n));
}

export function trierRdv(l) {
  const cle = (r) => `${r.date ?? ''} ${r.heure ?? ''}`;
  return [...liste(l)].sort((a, b) => (cle(a) < cle(b) ? -1 : cle(a) > cle(b) ? 1 : String(a.id).localeCompare(String(b.id))));
}

/** Filtre : période (du/au sur `date`), statut (tous | confirme | termine | annule | a_encaisser), client, texte. */
export function filtrerRdv(l, { du = null, au = null, statut = 'tous', clientId = null, q = '' } = {}) {
  return liste(l).filter((r) => {
    if ((du || au) && !dansPeriode(r.date, du, au)) return false;
    if (statut === 'a_encaisser') { if (r.statut === 'annule' || etatPaiement(r).resteDzd <= 0) return false; }
    else if (statut && statut !== 'tous' && r.statut !== statut) return false;
    if (clientId && r.clientId !== clientId) return false;
    return correspondTexte(r, q, ['clientNom', 'type', 'telephone', 'note']);
  });
}

export function resumeRdv(l, today) {
  const actifs = liste(l).filter((r) => r.statut !== 'annule');
  const avecSolde = actifs.filter((r) => etatPaiement(r).resteDzd > 0);
  return {
    nb: liste(l).length,
    aujourdhui: actifs.filter((r) => r.date === today && r.statut === 'confirme').length,
    aVenir: actifs.filter((r) => typeof r.date === 'string' && r.date >= today && r.statut === 'confirme').length,
    avecSolde: avecSolde.length,
    resteDzd: avecSolde.reduce((s, r) => s + etatPaiement(r).resteDzd, 0),
  };
}

/** En cours d'abord (remise la plus proche en premier), puis les livrés. */
export function trierShootings(l) {
  return [...liste(l)].sort((a, b) => {
    const rang = (x) => (x.statut === 'annule' ? 2 : x.statut === 'livre' ? 1 : 0);
    const la = rang(a);
    const lb = rang(b);
    if (la !== lb) return la - lb;
    const da = String(a.dateRemise ?? '');
    const db = String(b.dateRemise ?? '');
    if (la) return da < db ? 1 : da > db ? -1 : 0;                       // livrés : les plus récents d'abord
    return da < db ? -1 : da > db ? 1 : String(a.id).localeCompare(String(b.id));
  });
}

/** Filtre : en_cours | a_encaisser | livres | tous, + période sur `dateRemise`, client, texte. */
export function filtrerShootings(l, { filtre = 'en_cours', du = null, au = null, clientId = null, q = '' } = {}) {
  return liste(l).filter((s) => {
    if (filtre === 'en_cours' && (s.statut === 'livre' || s.statut === 'annule')) return false;
    if (filtre === 'annules' && s.statut !== 'annule') return false;
    if (filtre === 'livres' && s.statut !== 'livre') return false;
    if (filtre === 'a_encaisser' && (s.statut === 'annule' || etatPaiement(s).resteDzd <= 0)) return false;
    if ((du || au) && !dansPeriode(s.dateRemise, du, au)) return false;
    if (clientId && s.clientId !== clientId) return false;
    return correspondTexte(s, q, ['produit', 'clientNom', 'telephone', 'note']);
  });
}

export function resumeShootings(l, today) {
  const tous = liste(l);
  const actifs = tous.filter((s) => s.statut !== 'annule');
  const ouverts = actifs.filter((s) => s.statut !== 'livre');
  return {
    nb: tous.length,
    enCours: ouverts.length,
    enRetard: ouverts.filter((s) => etatRemise(s, today).etat === 'retard').length,
    bientot: ouverts.filter((s) => ['aujourdhui', 'bientot'].includes(etatRemise(s, today).etat)).length,
    resteDzd: actifs.reduce((x, s) => x + etatPaiement(s).resteDzd, 0),
  };
}

// ---------------------------------------------------------------------------
// Alertes (accueil : une seule ligne « À faire »)
// ---------------------------------------------------------------------------
export function alertesStudio({ today, rdvs, shootings } = {}) {
  const vides = { rdvAujourdhui: [], rdvDemain: [], soldeProche: [], remisesRetard: [], remisesBientot: [] };
  if (!estJour(today)) return vides;
  const demain = ajouterJours(today, 1);
  const limite = ajouterJours(today, JOURS_REMISE_PROCHE);
  const conf = trierRdv(liste(rdvs).filter((r) => r.statut === 'confirme' && estJour(r.date)));
  const ouverts = trierShootings(liste(shootings).filter((s) => STATUTS_SHOOTING_OUVERTS.includes(s.statut) && estJour(s.dateRemise)));
  return {
    rdvAujourdhui: conf.filter((r) => r.date === today),
    rdvDemain: conf.filter((r) => r.date === demain),
    soldeProche: conf.filter((r) => r.date >= today && r.date <= limite && etatPaiement(r).resteDzd > 0),
    remisesRetard: ouverts.filter((s) => etatRemise(s, today).etat === 'retard'),
    remisesBientot: ouverts.filter((s) => ['aujourdhui', 'bientot'].includes(etatRemise(s, today).etat)),
  };
}

/** UNE ligne « À faire » récapitulative (type 'studio', priorité 6) ou null s'il n'y a rien. */
export function tacheStudio(a) {
  if (!a) return null;
  const vars = {
    aujourdhui: a.rdvAujourdhui?.length ?? 0, demain: a.rdvDemain?.length ?? 0, solde: a.soldeProche?.length ?? 0,
    retard: a.remisesRetard?.length ?? 0, bientot: a.remisesBientot?.length ?? 0,
  };
  const n = vars.aujourdhui + vars.demain + vars.solde + vars.retard + vars.bientot;
  if (n === 0) return null;
  return { type: 'studio', priorite: 6, ref: null, cle: 'afaire.studio', vars: { ...vars, n } };
}
