// Import de l'ancien CRM — studio (phase 2 du pont du site, ARCHITECTURE §41, décision D48).
// Pur (aucun accès Firestore, aucune horloge) : fiches de rendez-vous / shootings, réglages, index des jours,
// chevauchements, comparaison avec l'existant (aucun écrasement), compteurs par catégorie, totaux d'argent.
// Les documents d'argent (ventes, encaissements) restent produits par convertir.js, avec les ids de l'ancien CRM.
import { jourDe } from '../core/dates.js';
import { MAX_DZD } from '../core/constants.js';
import { arrondi } from '../core/money.js';
import { normaliser } from '../core/text.js';
import { minutesDe, STUDIO_DEFAUTS, DUREE_MIN, DUREE_MAX } from '../core/studio.js';
import { nombre, jourValide, msValide, estObjet } from './nettoyer.js';

/** Départ comptable par défaut (ARCHITECTURE §10.5 : nouveau départ des caisses). */
export const DEPART_COMPTABLE_DEFAUT = '2027-01-01';
export const PREFIXE_RDV = 'imp_rdv_';
export const PREFIXE_SHOOTING = 'imp_sht_';
/** Collections du studio ÉCRITES SANS ÉCRASEMENT (compare puis crée ; jamais de remplacement). */
export const COLLECTIONS_STUDIO = ['rdvStudio', 'rdvStudioJours', 'shootingsStudio', 'studioReglages'];
export const CATEGORIES_STUDIO = ['rdv', 'jours', 'shootings', 'reglages', 'versements', 'ventes'];
const META = new Set(['createdAt', 'createdBy', 'updatedAt', 'updatedBy']);

const SHOOTING_STATUTS = { todo: 'a_faire', shot: 'shooting_fait', edit: 'retouche', done: 'livre' };

function txt(v, max) {
  if (v === null || v === undefined) return '';
  return String(v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, max);
}
const pad = (n) => String(n).padStart(2, '0');

/** 'H:MM' / 'HH:MM[:SS]' → 'HH:MM', ou null. */
export function heureNormalisee(s) {
  const m = /^\s*(\d{1,2}):(\d{2})(?::\d{2})?\s*$/.exec(String(s ?? ''));
  if (!m) return null;
  const h = Number(m[1]);
  const mi = Number(m[2]);
  return h > 23 || mi > 59 ? null : `${pad(h)}:${pad(mi)}`;
}

/** Instant (nombre, chaîne numérique ou ISO) → jour 'AAAA-MM-JJ', ou null. */
function jourDeInstant(v) {
  const j = jourValide(v);
  if (j) return j;
  const ms = msValide(v);
  return ms === null ? null : jourDe(ms);
}

// ---------------------------------------------------------------------------
// Réglages du studio
// ---------------------------------------------------------------------------
/** `ext.studioSettings` → {ouverture, fermeture, dureeDefautMin, unParJour, avertissements} ou null (rien à reprendre). */
export function reglagesStudioDepuis(s) {
  if (!estObjet(s) || Object.keys(s).length === 0) return null;
  const avertissements = [];
  let ouverture = heureNormalisee(s.open) ?? STUDIO_DEFAUTS.ouverture;
  let fermeture = heureNormalisee(s.close) ?? STUDIO_DEFAUTS.fermeture;
  if (!(minutesDe(fermeture) > minutesDe(ouverture))) {
    ouverture = STUDIO_DEFAUTS.ouverture;
    fermeture = STUDIO_DEFAUTS.fermeture;
    avertissements.push({ code: 'studio_horaires_defaut', details: {} });
  }
  const d = Math.round(nombre(s.defaultMin));
  const dureeDefautMin = d >= DUREE_MIN && d <= DUREE_MAX ? d : STUDIO_DEFAUTS.dureeDefautMin;
  return { ouverture, fermeture, dureeDefautMin, unParJour: !!s.onePerDay, avertissements };
}

// ---------------------------------------------------------------------------
// Fiches
// ---------------------------------------------------------------------------
function prixValide(v, avertissements) {
  const brut = nombre(v);
  const p = arrondi(brut);
  if (p < 0 || p > MAX_DZD) { avertissements.push({ code: 'montant_invalide', details: { champ: 'price' } }); return 0; }
  return p;
}

/** Statut d'un ancien rendez-vous : 'confirme' | 'termine' | 'annule' (inconnu → confirme, signalé). */
function statutRdv(s, avertissements) {
  const n = normaliser(s);
  if (n === 'termine' || n === 'annule' || n === 'confirme') return n;
  if (n !== '') avertissements.push({ code: 'studio_statut_inconnu', details: { valeur: String(s).slice(0, 20) } });
  return 'confirme';
}

/**
 * Ancien rendez-vous → champs du nouveau (sans client, versements ni venteId, posés par convertir.js).
 * @returns {{ok: true, fiche: object, avertissements: Array}|{ok: false, raison: string}}
 */
export function ficheRdv(r, { reglages = null } = {}) {
  const avertissements = [];
  const date = jourValide(r?.date);
  if (!date) return { ok: false, raison: 'date_invalide' };
  const heure = heureNormalisee(r?.start);
  if (!heure) return { ok: false, raison: 'heure_invalide' };
  const debut = minutesDe(heure);
  const defaut = reglages?.dureeDefautMin ?? STUDIO_DEFAUTS.dureeDefautMin;
  let dureeMin = Math.round(nombre(r?.durationMin));
  if (!(dureeMin > 0)) dureeMin = defaut;
  const voulu = dureeMin;
  dureeMin = Math.min(DUREE_MAX, Math.max(DUREE_MIN, dureeMin));
  if (debut + dureeMin > 1440) dureeMin = 1440 - debut;
  if (dureeMin < DUREE_MIN) return { ok: false, raison: 'heure_invalide' };
  if (dureeMin !== voulu && nombre(r?.durationMin) > 0) avertissements.push({ code: 'studio_duree_corrigee', details: { voulu, retenu: dureeMin } });
  const statut = statutRdv(r?.status, avertissements);
  return {
    ok: true, avertissements,
    fiche: {
      date, heure, dureeMin, debut, fin: debut + dureeMin, statut,
      type: txt(r?.kind, 60), prixDzd: prixValide(r?.price, avertissements), note: txt(r?.note, 300),
      telephone: txt(r?.phone, 30),
    },
  };
}

/** Ancien shooting produit → champs du nouveau. */
export function ficheShooting(r) {
  const avertissements = [];
  const produit = txt(r?.product, 80);
  if (!produit) return { ok: false, raison: 'produit_manquant' };
  const dateRemise = jourValide(r?.deliveryDate);
  if (!dateRemise) return { ok: false, raison: 'date_remise_manquante' };
  let dateShooting = jourValide(r?.shootDate);
  if (dateShooting && dateShooting > dateRemise) {
    avertissements.push({ code: 'studio_dates_inversees', details: {} });
    dateShooting = null;
  }
  const brut = normaliser(r?.status);
  let statut = SHOOTING_STATUTS[brut];
  if (!statut) {
    statut = ['a_faire', 'shooting_fait', 'retouche', 'livre'].includes(brut) ? brut : 'a_faire';
    if (brut !== '' && !['a_faire', 'shooting_fait', 'retouche', 'livre'].includes(brut)) avertissements.push({ code: 'studio_statut_inconnu', details: { valeur: String(r.status).slice(0, 20) } });
  }
  const livreLe = statut === 'livre' ? (jourDeInstant(r?.deliveredAt) ?? jourDeInstant(r?.updatedAt) ?? dateRemise) : null;
  return {
    ok: true, avertissements,
    fiche: {
      produit, dateShooting, dateRemise, statut, livreLe, prixDzd: prixValide(r?.price, avertissements),
      note: txt(r?.note, 300), telephone: txt(r?.phone, 30),
    },
  };
}

// ---------------------------------------------------------------------------
// Chevauchements et index des jours
// ---------------------------------------------------------------------------
const actif = (d) => d.statut === 'confirme' || d.statut === 'termine';

/**
 * Marque `chevauche: true` sur les rendez-vous actifs d'un même jour qui se recouvrent (bout à bout permis) ou, si
 * `unParJour`, dès qu'il y en a plusieurs. Ne bloque rien. Renvoie les paires {jour, ids} (aucun nom).
 */
export function marquerChevauchements(rdvs, unParJour = false) {
  const parJour = new Map();
  for (const d of rdvs) if (actif(d)) { if (!parJour.has(d.date)) parJour.set(d.date, []); parJour.get(d.date).push(d); }
  const paires = [];
  for (const [jour, l] of [...parJour.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    l.sort((a, b) => a.debut - b.debut || (a.id < b.id ? -1 : 1));
    for (let i = 0; i < l.length; i++) {
      for (let j = i + 1; j < l.length; j++) {
        if (unParJour || (l[i].debut < l[j].fin && l[j].debut < l[i].fin)) {
          l[i].chevauche = true; l[j].chevauche = true;
          paires.push({ jour, ids: [l[i].id, l[j].id] });
        }
      }
    }
  }
  return paires;
}

/** Index anti-chevauchement des jours (rendez-vous actifs seulement, 48 entrées au plus par jour : règles). */
export function indexJours(rdvs, { uid, now }) {
  const parJour = new Map();
  for (const d of rdvs) {
    if (!actif(d)) continue;
    if (!parJour.has(d.date)) parJour.set(d.date, {});
    const c = parJour.get(d.date);
    if (Object.keys(c).length < 48) c[d.id] = { debut: d.debut, fin: d.fin };
  }
  return [...parJour.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([jour, creneaux]) => ({ id: jour, creneaux, source: 'import', updatedAt: now, updatedBy: uid }));
}

// ---------------------------------------------------------------------------
// Comparaison avec l'existant : AUCUN ÉCRASEMENT
// ---------------------------------------------------------------------------
function canon(v) {
  if (Array.isArray(v)) return v.map(canon);
  if (estObjet(v)) {
    const o = {};
    for (const k of Object.keys(v).sort()) if (v[k] !== undefined) o[k] = canon(v[k]);
    return o;
  }
  return v;
}
function sansMeta(d) {
  const o = {};
  for (const [k, v] of Object.entries(d ?? {})) if (!META.has(k) && k !== 'id') o[k] = v;
  return o;
}
/** Même contenu métier (métadonnées d'écriture et `id` mis de côté). */
export function memeContenu(a, b) {
  return JSON.stringify(canon(sansMeta(a))) === JSON.stringify(canon(sansMeta(b)));
}

const categorieVide = () => ({ lus: 0, crees: 0, ignores: 0, conflits: 0, refuses: 0, raisonsRefus: {}, conflitsIds: [] });

/** Ids des documents d'argent du studio : { ventes: [...], encaissements: [...] } (pour la comparaison). */
export function idsArgentStudio(plan) {
  return plan?.studio?.argentIds ?? { ventes: [], encaissements: [] };
}

/**
 * Compare le plan avec les documents DÉJÀ présents et dit quoi écrire. N'écrit rien.
 * @param {object} plan  sortie de preparerImport
 * @param {{[col: string]: Map<string, object>}} existants  documents existants par collection (Map id → doc), {} = rien
 * @returns {{aEcrire: object, ignorer: {ventes: Set<string>, encaissements: Set<string>}, categories: object}}
 */
export function evaluerStudio(plan, existants = {}) {
  const col = plan?.collections ?? {};
  const rap = plan?.rapport ?? {};
  const cats = Object.fromEntries(CATEGORIES_STUDIO.map((c) => [c, categorieVide()]));
  const aEcrire = { rdvStudio: [], rdvStudioJours: [], shootingsStudio: [], studioReglages: [] };
  const ignorer = { ventes: new Set(), encaissements: new Set() };
  const ex = (c, id) => existants?.[c]?.get?.(id) ?? null;

  // lus / refusés (depuis le rapport de conversion)
  const refus = (collection, versement) => (rap.ignores ?? []).filter((i) => i.collection === collection && String(i.id).includes('#') === versement);
  const poserRefus = (c, liste) => {
    c.refuses = liste.length;
    for (const i of liste) c.raisonsRefus[i.raison] = (c.raisonsRefus[i.raison] ?? 0) + 1;
  };
  cats.rdv.lus = rap.lu?.studioBookings ?? 0;
  cats.shootings.lus = rap.lu?.productShoots ?? 0;
  poserRefus(cats.rdv, refus('studioBookings', false));
  poserRefus(cats.shootings, refus('productShoots', false));
  cats.versements.lus = plan?.studio?.lignesLues ?? 0;
  poserRefus(cats.versements, [...refus('studioBookings', true), ...refus('productShoots', true)]);
  cats.reglages.lus = plan?.studio?.reglagesLus ? 1 : 0;

  // Documents simples : créés si absents, ignorés si identiques, en conflit sinon (jamais remplacés).
  const simple = (nom, categorie) => {
    for (const d of col[nom] ?? []) {
      const e = ex(nom, d.id);
      if (!e) {
        let doc = d;
        if (nom === 'rdvStudio' && actif(d)) {
          // chevauchement avec un rendez-vous DÉJÀ présent (index du jour existant, autre id)
          const idx = ex('rdvStudioJours', d.date)?.creneaux ?? {};
          const touche = Object.entries(idx).some(([id, c]) => id !== d.id && d.debut < c.fin && c.debut < d.fin);
          if (touche && !d.chevauche) doc = { ...d, chevauche: true };
        }
        aEcrire[nom].push(doc);
        cats[categorie].crees++;
      } else if (memeContenu(d, e)) cats[categorie].ignores++;
      else { cats[categorie].conflits++; cats[categorie].conflitsIds.push(d.id); }
    }
  };
  simple('rdvStudio', 'rdv');
  simple('shootingsStudio', 'shootings');
  simple('studioReglages', 'reglages');

  // Index des jours : on COMPLÈTE un index existant (entrées absentes), sans toucher aux entrées déjà là.
  cats.jours.lus = (col.rdvStudioJours ?? []).length;
  for (const d of col.rdvStudioJours ?? []) {
    const e = ex('rdvStudioJours', d.id);
    const deja = estObjet(e?.creneaux) ? e.creneaux : {};
    const fusion = { ...deja };
    let nouveaux = 0;
    let enConflit = 0;
    for (const [id, c] of Object.entries(d.creneaux)) {
      if (!(id in deja)) { fusion[id] = c; nouveaux++; }
      else if (deja[id]?.debut !== c.debut || deja[id]?.fin !== c.fin) enConflit++;
    }
    if (enConflit) cats.jours.conflitsIds.push(d.id);
    if (nouveaux) { aEcrire.rdvStudioJours.push({ ...d, creneaux: fusion }); cats.jours.crees++; }
    else if (enConflit) cats.jours.conflits++;
    else cats.jours.ignores++;
  }

  // Argent du studio (ids de l'ancien CRM) : ni remplacé, ni doublé.
  const argent = idsArgentStudio(plan);
  for (const [nom, categorie] of [['encaissements', 'versements'], ['ventes', 'ventes']]) {
    const parId = new Map((col[nom] ?? []).map((d) => [d.id, d]));
    cats[categorie].lus = (argent[nom] ?? []).length;
    for (const id of argent[nom] ?? []) {
      const d = parId.get(id);
      const e = ex(nom, id);
      if (!d) continue;
      if (!e) cats[categorie].crees++;
      else if (memeContenu(d, e)) { cats[categorie].ignores++; ignorer[nom].add(id); }
      else { cats[categorie].conflits++; cats[categorie].conflitsIds.push(id); ignorer[nom].add(id); }
    }
  }
  // Les versements refusés (montant invalide) comptent dans « lus » mais n'ont pas d'id : on les ajoute.
  cats.versements.lus += cats.versements.refuses;
  return { aEcrire, ignorer, categories: cats };
}

/** Toutes les lectures nécessaires à `evaluerStudio` : { collection: [ids] }. */
export function idsALire(plan) {
  const col = plan?.collections ?? {};
  const argent = idsArgentStudio(plan);
  return {
    rdvStudio: (col.rdvStudio ?? []).map((d) => d.id),
    shootingsStudio: (col.shootingsStudio ?? []).map((d) => d.id),
    studioReglages: (col.studioReglages ?? []).map((d) => d.id),
    rdvStudioJours: (col.rdvStudioJours ?? []).map((d) => d.id),
    ventes: argent.ventes ?? [],
    encaissements: argent.encaissements ?? [],
  };
}

// ---------------------------------------------------------------------------
// Totaux d'argent : ancien CRM / nouveau CRM
// ---------------------------------------------------------------------------
const caisseDe = (c) => (c === 'baridimob' ? 'baridimob' : c === 'usdt' ? 'usdt' : 'liquide');

/** Totaux lus dans la sauvegarde (après nettoyage) : rendez-vous non annulés, versements, restes. */
export function totauxAnciens(base) {
  const genre = (liste, estRdv) => {
    const t = { nb: 0, nbActifs: 0, prixDzd: 0, verseDzd: 0, resteDzd: 0, parCaisse: { liquide: 0, baridimob: 0, usdt: 0 }, nbNonSoldes: 0 };
    for (const r of liste ?? []) {
      t.nb++;
      const annule = estRdv && normaliser(r.status) === 'annule';
      const prix = Math.max(0, arrondi(nombre(r.price)));
      let verse = 0;
      for (const p of Array.isArray(r.payments) ? r.payments : []) {
        const m = arrondi(nombre(p.amount));
        if (m > 0 && m <= MAX_DZD) { verse += m; t.parCaisse[caisseDe(p.account)] += m; }
      }
      t.verseDzd += verse;
      if (annule) continue;
      t.nbActifs++;
      t.prixDzd += prix;
      if (prix > verse) { t.resteDzd += prix - verse; t.nbNonSoldes++; }
    }
    return t;
  };
  return { rdv: genre(base?.studioBookings, true), shootings: genre(base?.productShoots, false) };
}

/** Mêmes totaux, recalculés sur les documents du plan (rendez-vous / shootings importés + encaissements studio). */
export function totauxNouveaux(plan) {
  const col = plan?.collections ?? {};
  const argent = idsArgentStudio(plan);
  const encStudio = new Set(argent.encaissements ?? []);
  const venStudio = new Set(argent.ventes ?? []);
  const parCaisse = { liquide: 0, baridimob: 0, usdt: 0 };
  let verseTotal = 0;
  for (const e of col.encaissements ?? []) if (encStudio.has(e.id)) { parCaisse[caisseDe(e.caisse)] += e.montantDzd; verseTotal += e.montantDzd; }
  const genre = (liste, estRdv) => {
    const t = { nb: liste.length, nbActifs: 0, prixDzd: 0, resteDzd: 0, nbNonSoldes: 0 };
    for (const d of liste) {
      if (estRdv && d.statut === 'annule') continue;
      t.nbActifs++;
      t.prixDzd += d.prixDzd;
      const verse = (d.versements ?? []).reduce((s, v) => s + v.montantDzd, 0);
      if (d.prixDzd > verse) { t.resteDzd += d.prixDzd - verse; t.nbNonSoldes++; }
    }
    return t;
  };
  let ventesDzd = 0;
  for (const v of col.ventes ?? []) if (venStudio.has(v.id)) ventesDzd += v.prixDzd;
  return {
    rdv: genre(col.rdvStudio ?? [], true), shootings: genre(col.shootingsStudio ?? [], false),
    verseDzd: verseTotal, parCaisse, ventesDzd,
  };
}

/** Lignes de comparaison {cle, ancien, nouveau, ecart} (DA), avec la part expliquée par les fiches refusées. */
export function comparaisonStudio(base, plan) {
  const a = totauxAnciens(base);
  const n = totauxNouveaux(plan);
  const refuseRdv = (base?.studioBookings ?? []).filter((r) => (plan.rapport?.ignores ?? []).some((i) => i.collection === 'studioBookings' && i.id === String(r.id) && !String(i.id).includes('#')));
  const refuseSht = (base?.productShoots ?? []).filter((r) => (plan.rapport?.ignores ?? []).some((i) => i.collection === 'productShoots' && i.id === String(r.id)));
  const somme = (l, estRdv) => l.filter((r) => !(estRdv && normaliser(r.status) === 'annule')).reduce((s, r) => s + Math.max(0, arrondi(nombre(r.price))), 0);
  const lignes = [
    { cle: 'prix_rdv', ancien: a.rdv.prixDzd, nouveau: n.rdv.prixDzd, refuses: somme(refuseRdv, true) },
    { cle: 'prix_shooting', ancien: a.shootings.prixDzd, nouveau: n.shootings.prixDzd, refuses: somme(refuseSht, false) },
    { cle: 'verse_total', ancien: a.rdv.verseDzd + a.shootings.verseDzd, nouveau: n.verseDzd, refuses: 0 },
    { cle: 'verse_liquide', ancien: a.rdv.parCaisse.liquide + a.shootings.parCaisse.liquide, nouveau: n.parCaisse.liquide, refuses: 0 },
    { cle: 'verse_baridimob', ancien: a.rdv.parCaisse.baridimob + a.shootings.parCaisse.baridimob, nouveau: n.parCaisse.baridimob, refuses: 0 },
    { cle: 'verse_usdt', ancien: a.rdv.parCaisse.usdt + a.shootings.parCaisse.usdt, nouveau: n.parCaisse.usdt, refuses: 0 },
  ];
  return lignes.map((l) => ({ ...l, ecart: l.nouveau - l.ancien, explique: l.nouveau - l.ancien + l.refuses === 0 }));
}

// ---------------------------------------------------------------------------
// Rapport texte (français, sans nom de client)
// ---------------------------------------------------------------------------
export const LIBELLES_CATEGORIES = {
  rdv: 'Rendez-vous', jours: 'Index des jours (anti-chevauchement)', shootings: 'Shootings produits', reglages: 'Réglages du studio',
  versements: 'Versements (encaissements)', ventes: 'Ventes studio / shooting',
};
export const LIBELLES_RAISONS_STUDIO = {
  date_invalide: 'date illisible', heure_invalide: 'heure illisible', produit_manquant: 'produit manquant',
  date_remise_manquante: 'date de remise manquante', supprime: 'supprimé dans l\'ancien CRM', doublon_id: 'doublon',
  id_dangereux: 'identifiant dangereux', montant_invalide: 'montant invalide', illisible: 'illisible', sans_id: 'sans identifiant',
  demo: 'démonstration', suppression_en_attente: 'suppression en attente',
};
const NBSP = '\u00A0';
const fmt = (n) => (n < 0 ? '-' : '') + String(Math.abs(Math.trunc(n))).replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);

/** Lignes de texte du rapport studio (compteurs par catégorie, chevauchements, argent). Aucun nom de client. */
export function texteStudio(plan, categories) {
  const s = plan?.rapport?.studio;
  if (!s) return [];
  const out = [`STUDIO — départ comptable ${s.depuis} (avant : historique sans effet sur les caisses ; à partir de : règle D20)`];
  for (const c of CATEGORIES_STUDIO) {
    const k = categories?.[c];
    if (!k) continue;
    const raisons = Object.entries(k.raisonsRefus).map(([r, n]) => `${LIBELLES_RAISONS_STUDIO[r] ?? r} : ${n}`).join(', ');
    out.push(`  • ${LIBELLES_CATEGORIES[c]} : lus ${k.lus} · créés ${k.crees} · ignorés (déjà présents, identiques) ${k.ignores} · conflits ${k.conflits} · refusés ${k.refuses}${raisons ? ` (${raisons})` : ''}`);
  }
  out.push(`  • Chevauchements dans l'ancien CRM : ${s.chevauchements.length} (importés quand même, marqués importe + chevauche)`);
  out.push(`  • Terminés non soldés : ${s.terminesNonSoldes.nb} pour ${fmt(s.terminesNonSoldes.resteDzd)} DA — dette créée par l'import : ${fmt(s.detteCreeeDzd)} DA (${s.detteStudio ? 'option activée' : 'seulement ceux datés à partir du départ comptable'})`);
  out.push(`  • Avant le départ comptable (historique) : ${s.historique.rdv} rendez-vous, ${s.historique.shootings} shootings — aucun effet sur les caisses`);
  for (const l of s.comparaison ?? []) {
    out.push(`  • ${l.cle.replace(/_/g, ' ')} : ancien ${fmt(l.ancien)} DA · nouveau ${fmt(l.nouveau)} DA · ${l.ecart === 0 ? 'identique' : l.explique ? `écart ${fmt(l.ecart)} DA expliqué par les fiches refusées` : `ÉCART ${fmt(l.ecart)} DA`}`);
  }
  for (const c of CATEGORIES_STUDIO) {
    const k = categories?.[c];
    if (k?.conflitsIds?.length) out.push(`  • Conflits (${LIBELLES_CATEGORIES[c]}) — non écrasés : ${k.conflitsIds.slice(0, 50).join(', ')}`);
  }
  return out;
}
