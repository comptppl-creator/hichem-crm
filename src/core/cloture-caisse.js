// =============================================================================
// src/core/cloture-caisse.js — « Clôture de caisse » : 2 comptages du LIQUIDE par jour (docs/ARCHITECTURE.md §48, décision D55).
// Logique pure : aucun DOM, aucun réseau, aucune horloge (l'instant est un argument), arguments jamais modifiés.
//
// Deux comptages par jour d'Alger : « 16h » (à partir de 16:00) et « fin » (à partir de l'heure de fermeture, réglable,
// `settings/general.heureFermeture`, défaut 20:00). Un document `comptagesCaisse/{AAAA-MM-JJ}_{16h|fin}` par créneau :
//   date, creneau, uid, nom, montantDzd (compté, entier ≥ 0), theoriqueDzd (solde calculé de la caisse LIQUIDE à l'instant du
//   comptage), ecartDzd (= compté − théorique), note (≤ 140), creeLe (horodatage serveur), et le suivi d'UNE correction de
//   saisie dans les 10 minutes : corrige (bool), corrigeLe, montantInitialDzd. Aucune correction automatique de la caisse ;
//   aucun solde, aucun `caisses.depuis` n'est touché ici.
//
//   idComptage(jour, creneau) / estIdComptage(id)
//   heureFermeture(reglages)                         → 'HH:MM' valide (défaut 20:00)
//   etatCreneaux({now, heureFermeture, comptages})   → [{creneau, jour, ouvertDepuis(ms), ouvert, fait, comptage}]
//   rappel({now, …})                                 → '16h' | 'fin' | null (le créneau échu non encore compté ; « fin » d'abord)
//   theorique({lignes, ouvertureLiquide, jour, instant}) → solde LIQUIDE calculé jusqu'à l'instant
//   ecartDe(compteDzd, theoriqueDzd)                 → entier (compté − théorique)
//   validerSaisie({montant, note})                   → {ok, valeurs:{montantDzd, note}, erreurs}
//   construireComptage({…}) / corrigerComptage(comptage, {…, now}) / peutCorriger(comptage, {uid, now})
//   lignesEcarts(comptages, {today, jours}) / filtrerHistorique(comptages, filtres) / statsHistorique(comptages)
// =============================================================================
import { ErreurMetier } from './erreurs.js';
import { entier } from './money.js';
import { ajouterJours, estHeure, estJour, jourDe, msDe } from './dates.js';

export const CRENEAUX = Object.freeze(['16h', 'fin']);
export const HEURE_16H = '16:00';
export const HEURE_FERMETURE_DEFAUT = '20:00';
export const MONTANT_MAX = 1_000_000_000;
export const NOTE_MAX = 140;
/** Une erreur de saisie se corrige UNE fois, dans les 10 minutes qui suivent le comptage. */
export const FENETRE_CORRECTION_MS = 10 * 60_000;
/** Écarts rappelés à l'admin sur l'accueil : les 7 derniers jours (aujourd'hui compris). */
export const JOURS_ALERTE = 7;

const liste = (v) => (Array.isArray(v) ? v : []);
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const RE_ID = /^(\d{4}-\d{2}-\d{2})_(16h|fin)$/;

export function idComptage(jour, creneau) {
  if (!estJour(jour)) throw new ErreurMetier('date_invalide', { jour });
  if (!CRENEAUX.includes(creneau)) throw new ErreurMetier('valeur_inconnue', { champ: 'creneau' });
  return `${jour}_${creneau}`;
}

export function estIdComptage(id) {
  const m = typeof id === 'string' ? RE_ID.exec(id) : null;
  return !!m && estJour(m[1]);
}

/** Heure de fermeture des réglages (`HH:MM`), sinon 20:00. */
export function heureFermeture(reglages) {
  const h = reglages?.heureFermeture;
  return estHeure(h) ? h : HEURE_FERMETURE_DEFAUT;
}

const instantOuverture = (jour, creneau, fermeture) => msDe(jour, creneau === '16h' ? HEURE_16H : fermeture);

/**
 * État des deux créneaux du jour d'Alger de `now`. `comptages` = documents lus (n'importe quels jours) : seuls ceux du jour
 * comptent. « ouvert » = l'heure du créneau est passée. Si la fermeture est réglée avant 16:00, « fin » reste après « 16h ».
 */
export function etatCreneaux({ now, heureFermeture: fermeture = HEURE_FERMETURE_DEFAUT, comptages = [] } = {}) {
  const jour = jourDe(now);
  const f = estHeure(fermeture) ? fermeture : HEURE_FERMETURE_DEFAUT;
  const fin = f < HEURE_16H ? HEURE_16H : f;
  return CRENEAUX.map((creneau) => {
    const comptage = liste(comptages).find((c) => c && c.date === jour && c.creneau === creneau) ?? null;
    const ouvertDepuis = instantOuverture(jour, creneau, fin);
    return { creneau, jour, ouvertDepuis, ouvert: now >= ouvertDepuis, fait: !!comptage, comptage };
  });
}

/** Le créneau à rappeler : le plus tardif déjà échu et pas encore compté (« fin » avant « 16h »), sinon null. */
export function rappel(args) {
  const echus = etatCreneaux(args).filter((c) => c.ouvert && !c.fait);
  return echus.length ? echus[echus.length - 1].creneau : null;
}

/**
 * Solde calculé de la caisse LIQUIDE à `instant` : ouverture + Σ (entrée − sortie) des lignes du livre (core/ledger.lignesCaisse,
 * déjà privées des lignes importées et antérieures au verrou) dont la date est ≤ `jour` ET créées au plus tard à `instant`
 * (une ligne sans heure de création `ts` est comptée). Les autres caisses sont ignorées.
 */
export function theorique({ lignes = [], ouvertureLiquide = 0, jour, instant, caisse = 'liquide' } = {}) {
  if (!estJour(jour)) throw new ErreurMetier('date_invalide', { jour });
  if (!Number.isFinite(instant)) throw new ErreurMetier('date_invalide', { instant });
  let solde = entier(ouvertureLiquide);
  for (const l of liste(lignes)) {
    if (!l || l.caisse !== caisse || typeof l.date !== 'string' || l.date > jour) continue;
    const ts = entier(l.ts);
    if (ts > 0 && ts > instant) continue;
    solde += entier(l.entree) - entier(l.sortie);
  }
  return solde;
}

export function ecartDe(compteDzd, theoriqueDzd) {
  if (!Number.isSafeInteger(compteDzd) || !Number.isSafeInteger(theoriqueDzd)) throw new ErreurMetier('montant_invalide', { champ: 'compte' });
  return compteDzd - theoriqueDzd;
}

const nettoyerNote = (v) => (typeof v === 'string' ? v.replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim() : '');

/** `montant` : nombre ou texte de chiffres (espaces tolérés) — entier ≥ 0 ; `note` facultative ≤ 140 caractères. */
export function validerSaisie({ montant, note = '' } = {}) {
  const erreurs = [];
  let m = montant;
  if (typeof m === 'string') {
    const s = m.replace(/[\s\u00a0\u202f]/g, '');
    if (s === '') { erreurs.push({ champ: 'montant', code: 'requis' }); m = null; }
    else if (/^\d{1,12}$/.test(s)) m = Number(s);
    else { erreurs.push({ champ: 'montant', code: 'montant_invalide' }); m = null; }
  } else if (m === undefined || m === null) { erreurs.push({ champ: 'montant', code: 'requis' }); m = null; }
  if (m !== null) {
    if (!Number.isInteger(m)) erreurs.push({ champ: 'montant', code: 'montant_invalide' });
    else if (m < 0) erreurs.push({ champ: 'montant', code: 'positif_attendu' });
    else if (m > MONTANT_MAX) erreurs.push({ champ: 'montant', code: 'trop_grand' });
  }
  const n = nettoyerNote(note);
  if (n.length > NOTE_MAX) erreurs.push({ champ: 'note', code: 'trop_long' });
  return { ok: erreurs.length === 0, valeurs: { montantDzd: m, note: n }, erreurs };
}

/** Document à écrire (sans `creeLe`, posé par le serveur). Le créneau doit être échu (sauf `sansHeure`, tests). */
export function construireComptage({ jour, creneau, uid, nom, montant, note = '', theoriqueDzd }) {
  const id = idComptage(jour, creneau);
  if (typeof uid !== 'string' || uid === '') throw new ErreurMetier('profil_absent');
  const v = validerSaisie({ montant, note });
  if (!v.ok) throw new ErreurMetier(v.erreurs[0].code, { champ: v.erreurs[0].champ });
  const montantDzd = v.valeurs.montantDzd;
  return {
    id,
    doc: {
      date: jour, creneau, uid, nom: nettoyerNote(nom).slice(0, 60), montantDzd,
      // à l'aveugle : sans théorique fourni, ni théorique ni écart ne sont enregistrés
      theoriqueDzd: theoriqueDzd ?? null, ecartDzd: theoriqueDzd == null ? null : ecartDe(montantDzd, theoriqueDzd),
      note: v.valeurs.note, corrige: false, corrigeLe: null, montantInitialDzd: null,
    },
  };
}

const instantDe = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : (v && typeof v.toMillis === 'function' ? v.toMillis() : null));

/** Auteur, une seule fois, dans les 10 minutes qui suivent le comptage. */
export function peutCorriger(comptage, { uid, now } = {}) {
  const cree = instantDe(comptage?.creeLe);
  return !!comptage && comptage.uid === uid && comptage.corrige !== true && cree !== null && now >= cree && now <= cree + FENETRE_CORRECTION_MS;
}

/** Champs modifiés par la correction ; le théorique et l'heure du comptage ne changent jamais. */
export function corrigerComptage(comptage, { montant, note = '', uid, now } = {}) {
  if (!peutCorriger(comptage, { uid, now })) throw new ErreurMetier('refuse', { raison: 'correction_impossible' });
  const v = validerSaisie({ montant, note });
  if (!v.ok) throw new ErreurMetier(v.erreurs[0].code, { champ: v.erreurs[0].champ });
  return {
    montantDzd: v.valeurs.montantDzd, ecartDzd: comptage.theoriqueDzd == null ? null : ecartDe(v.valeurs.montantDzd, comptage.theoriqueDzd), note: v.valeurs.note,
    corrige: true, montantInitialDzd: comptage.montantDzd,
  };
}

/** Comptages avec écart ≠ 0 des `jours` derniers jours (aujourd'hui compris), les plus récents d'abord. */
export function lignesEcarts(comptages, { today, jours = JOURS_ALERTE } = {}) {
  if (!estJour(today)) return [];
  const debut = ajouterJours(today, -(jours - 1));
  return liste(comptages).filter((c) => c && Number.isSafeInteger(c.ecartDzd) && c.ecartDzd !== 0 && typeof c.date === 'string' && c.date >= debut && c.date <= today)
    .sort(ordreRecent);
}

const ordreRecent = (a, b) => cmp(b.date, a.date) || (a.creneau === b.creneau ? 0 : a.creneau === 'fin' ? -1 : 1) || cmp(String(a.id ?? ''), String(b.id ?? ''));

/** Filtres de l'historique admin : période (du/au), créneau, employé (uid), seulement les écarts. */
export function filtrerHistorique(comptages, { du = null, au = null, creneau = '', uid = '', seulementEcarts = false } = {}) {
  return liste(comptages).filter((c) => c && typeof c.date === 'string'
    && (!du || c.date >= du) && (!au || c.date <= au)
    && (!creneau || c.creneau === creneau) && (!uid || c.uid === uid)
    && (!seulementEcarts || (Number.isSafeInteger(c.ecartDzd) && c.ecartDzd !== 0))).sort(ordreRecent);
}

export function statsHistorique(comptages) {
  const l = liste(comptages).filter((c) => c && Number.isSafeInteger(c.ecartDzd));
  return { nb: l.length, nbEcarts: l.filter((c) => c.ecartDzd !== 0).length, cumulDzd: l.reduce((s, c) => s + c.ecartDzd, 0) };
}

/** Quota : les appels simultanés d'une même clé partagent une seule lecture. Rien n'est gardé une fois la lecture finie. */
export function partagerEnCours(lire) {
  const enCours = new Map();
  return (cle) => {
    if (!enCours.has(cle)) enCours.set(cle, Promise.resolve().then(() => lire(cle)).finally(() => enCours.delete(cle)));
    return enCours.get(cle);
  };
}
