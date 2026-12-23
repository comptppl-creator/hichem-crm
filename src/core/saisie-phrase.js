// =============================================================================
// src/core/saisie-phrase.js — « Saisie rapide par phrase » (lot 30, D32). Logique PURE : aucun réseau, aucune IA,
// aucune lecture. Entrée : une phrase tapée ou dictée (« 3amo 5000 14 5 jours »), les clients et les offres déjà chargés.
// Sortie : ce qui a été compris (client, prix DA, budget USD TOTAL, durée, plateforme, offre) et, pour tout ce qui est
// douteux, la liste des candidats — on NE DEVINE JAMAIS.
//
// Règles chiffres : unité explicite d'abord ($, usd, dollar, دولار → USD ; da, dzd, dinar, دج → DA ; j, jour(s), يوم, ايام,
// day(s) → jours ; semaine = 7 j). Sans unité : nombre ≥ 1000 → DA ; petit nombre → USD. Deux valeurs différentes pour un même
// champ → ambigu (rien n'est écrit). Valeur absurde (0, durée > 366 j…) → « non classée ».
// Noms : clé phonétique commune latin / darija (3=ع→a, 7=ح→h, 9=ق→k, 5=خ→kh) / arabe, puis distance d'édition.
// =============================================================================
import { normaliser } from './text.js';
import { distanceEdition } from './saisie-rapide.js';

// ---------- Normalisation ------------------------------------------------------
const CHIFFRES_ARABES = { '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
  '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4', '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9' };

/** Texte comparable : chiffres arabes → ASCII, voyelles/hamza arabes unifiées, accents et casse retirés. */
export function normaliserPhrase(s) {
  if (typeof s !== 'string') return '';
  const t = s.replace(/[٠-٩۰-۹]/g, (c) => CHIFFRES_ARABES[c])
    .replace(/[\u064b-\u065f\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
    .replace(/،/g, ',').replace(/[’‘]/g, "'");
  return normaliser(t);
}

const LETTRES_ARABES = { 'ا': 'a', 'ب': 'b', 'ت': 't', 'ث': 'th', 'ج': 'j', 'ح': 'h', 'خ': 'kh', 'د': 'd', 'ذ': 'd', 'ر': 'r', 'ز': 'z',
  'س': 's', 'ش': 'ch', 'ص': 's', 'ض': 'd', 'ط': 't', 'ظ': 'z', 'ع': 'a', 'غ': 'gh', 'ف': 'f', 'ق': 'k', 'ك': 'k', 'ل': 'l', 'م': 'm',
  'ن': 'n', 'ه': 'h', 'و': 'u', 'ي': 'i', 'ء': '', 'ؤ': 'u', 'ئ': 'i', 'پ': 'b', 'چ': 'ch', 'ڤ': 'f', 'گ': 'g' };

/** Clé phonétique d'UN mot (latin, darija chiffré ou arabe) : « 3amo » = « Ammo » = « عمو ». */
export function cleMot(mot) {
  let m = normaliserPhrase(mot).replace(/[\u0600-\u06ff]/g, (c) => LETTRES_ARABES[c] ?? '');
  m = m.replace(/[^a-z0-9]/g, '');
  if (m.length > 3) m = m.replace(/e$/, '');
  m = m.replace(/3/g, 'a').replace(/7/g, 'h').replace(/9/g, 'k').replace(/5/g, 'kh').replace(/8/g, 'gh').replace(/2/g, '')
    .replace(/[0-9]/g, '')
    .replace(/sh|ch/g, 'ch').replace(/ph/g, 'f').replace(/ou/g, 'u').replace(/c(?=[eiy])/g, 's').replace(/[cq]/g, 'k')
    .replace(/w/g, 'u').replace(/[ey]/g, 'i').replace(/o/g, 'u').replace(/z/g, 's')
    .replace(/(.)\1+/g, '$1');
  return m;
}
/** Clé d'un nom entier (mots collés) — utile pour les tests et la comparaison globale. */
export function cleNom(nom) { return motsDe(nom).map(cleMot).join(''); }

const motsDe = (s) => normaliserPhrase(s).split(/[^a-z0-9\u0600-\u06ff]+/).filter(Boolean);

// Mots qui ne désignent jamais le client (phrase) ni ne caractérisent un nom (client).
const MOTS_VIDES = new Set(['pour', 'de', 'du', 'des', 'le', 'la', 'les', 'un', 'une', 'et', 'avec', 'au', 'aux', 'chez', 'svp', 'stp', 'sponsor',
  'sponsors', 'sponsoring', 'offre', 'pack', 'forfait', 'client', 'nouveau', 'pub', 'ads', 'campagne', 'budget', 'prix', 'total', 'duree',
  'durant', 'pendant', 'ca', 'el', 'al', 'ya', 'dyal', 'ديال', 'ل', 'في', 'من', 'و', 'على', 'عند', 'مع', 'عمل']);
const MOTS_VIDES_NOM = new Set(['boutique', 'magasin', 'store', 'shop', 'chez', 'le', 'la', 'les', 'el', 'al', 'de', 'du', 'et', 'ets', 'sarl', 'eurl']);
const MOTS_UNITES = new Set(['semaine', 'semaines', 'sem', 'jour', 'jours', 'jr', 'jrs', 'j', 'day', 'days', 'da', 'dzd', 'usd', 'dollar', 'dollars', 'dinar', 'dinars',
  'ايام', 'يوم', 'دج', 'دولار', 'دولارات', 'دينار', 'اسبوع', 'اسابيع']);
const GENERIQUES_OFFRE = new Set(['pack', 'offre', 'forfait', 'sponsor', 'sponsoring', 'jour', 'jours', 'pour', 'de', 'du', 'le', 'la', 'et']);

// ---------- Plateformes ---------------------------------------------------------
const PLATEFORME_DE = { meta: 'meta', facebook: 'meta', fb: 'meta', face: 'meta', insta: 'meta', instagram: 'meta', ig: 'meta',
  tiktok: 'tiktok', tik: 'tiktok', tok: 'tiktok', tt: 'tiktok', تيكتوك: 'tiktok', فيسبوك: 'meta', انستغرام: 'meta', انستا: 'meta' };

// ---------- Chiffres ------------------------------------------------------------
const UNITES = '(\\$|usd|dollars?|dolars?|دولار|دولارات|da|dzd|dinars?|دج|دينار|jours?|jrs?|days?|j|يوم|ايام|semaines?|sem|اسبوع|اسابيع)';
const RE_NOMBRE = new RegExp(`(?<![\\p{L}\\d])(\\d+(?:[.,]\\d+)?)(k)?(?:\\s*${UNITES}(?![\\p{L}\\d]))?(?![\\p{L}\\d])`, 'gu');
const RE_SEMAINE_SEULE = /(?<![\p{L}\d])(semaines?|اسبوع|اسابيع)(?![\p{L}\d])/u;

function genreUnite(u) {
  if (!u) return null;
  if (u === '$' || /^(usd|dollars?|dolars?|دولار|دولارات)$/.test(u)) return 'usd';
  if (/^(da|dzd|dinars?|دج|دينار)$/.test(u)) return 'da';
  if (/^(semaines?|sem|اسبوع|اسابيع)$/.test(u)) return 'semaine';
  return 'jours';
}

/** « 5 000 » / « 5.000 » / « 1 250 000 » → « 5000 » (groupes de 3 chiffres seulement). */
function joindreMilliers(s) {
  let prec;
  let cur = s;
  do { prec = cur; cur = cur.replace(/(?<![\d.,])(\d{1,3})(?:[ .,\u00a0](\d{3}))+(?![\d])/g, (m) => m.replace(/[ .,\u00a0]/g, '')); } while (cur !== prec);
  return cur;
}

const ajouter = (liste, v) => { if (!liste.includes(v)) liste.push(v); };

/** Extrait les nombres classés ; renvoie aussi le texte restant (sans les nombres/unités) pour les noms. */
function extraireChiffres(texte) {
  const prix = []; const budget = []; const duree = []; const nonClasses = [];
  const reste = texte.replace(RE_NOMBRE, (m, nombre, k, unite) => {
    let genre = genreUnite(unite);
    // « 14 semaine » : 14 n'est pas un nombre de semaines (> 8) → c'est un montant, « semaine » reste à part.
    const semaineGarde = genre === 'semaine' && Number(nombre.replace(',', '.')) > 8;
    if (semaineGarde) genre = null;
    const brut = nombre.replace(',', '.');
    let v = Number(brut);
    if (!Number.isFinite(v)) return ' ';
    if (k) v *= 1000;
    const entier = Number.isInteger(v);
    const libelle = m.trim();
    if (genre === 'jours' || genre === 'semaine') {
      const jours = genre === 'semaine' ? v * 7 : v;
      if (Number.isInteger(jours) && jours >= 1 && jours <= 366) ajouter(duree, jours); else nonClasses.push(genre === 'semaine' ? libelle : `${nombre} j`);
    } else if (genre === 'da') {
      if (entier && v >= 1) ajouter(prix, v); else nonClasses.push(libelle);
    } else if (genre === 'usd') {
      const c = Math.round(v * 100);
      if (v > 0 && Math.abs(v * 100 - c) < 1e-6) ajouter(budget, c); else nonClasses.push(libelle);
    } else if (v >= 1000) { // sans unité, grand nombre → DA
      if (entier) ajouter(prix, v); else nonClasses.push(libelle);
    } else if (v > 0) { // sans unité, petit nombre → USD (budget total)
      const c = Math.round(v * 100);
      if (Math.abs(v * 100 - c) < 1e-6) ajouter(budget, c); else nonClasses.push(libelle);
    } else nonClasses.push(libelle);
    return semaineGarde ? ` ${unite} ` : ' ';
  });
  return { prix, budget, duree, nonClasses, reste };
}

// ---------- Clients -------------------------------------------------------------
const tolerance = (n) => (n <= 3 ? 0 : n <= 5 ? 1 : 2);
const dist = (a, b) => distanceEdition(a, b);

function nomsDuClient(c) {
  const noms = [c?.nom, ...(Array.isArray(c?.aliasCampagnes) ? c.aliasCampagnes : []), ...(Array.isArray(c?.alias) ? c.alias : [])]
    .filter((x) => typeof x === 'string' && x.trim());
  return noms.map((n) => {
    const mots = motsDe(n).filter((w) => !MOTS_VIDES_NOM.has(w)).map(cleMot).filter(Boolean);
    return { mots, joint: mots.join('') };
  }).filter((n) => n.joint);
}

/** Score d'un client pour les mots de la phrase (plus petit = meilleur) ; null si aucune ressemblance. */
function scoreClient(motsPhrase, noms) {
  let meilleur = null;
  const poser = (s) => { if (meilleur === null || s < meilleur) meilleur = s; };
  const n = motsPhrase.length;
  for (const nom of noms) {
    // A — la phrase (ou une suite de ses mots) = le nom entier.
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j <= n; j++) {
        const f = motsPhrase.slice(i, j).join('');
        const d = dist(f, nom.joint);
        if (f.length >= 2 && d <= tolerance(Math.max(f.length, nom.joint.length))) poser(d + (n - (j - i)) * 0.25);
      }
    }
    // B — un mot de la phrase = un mot du nom (le reste de la phrase, non retrouvé, coûte 1).
    for (const p of motsPhrase) {
      if (p.length < 3) continue;
      for (const q of nom.mots) {
        if (q.length < 3) continue;
        const d = dist(p, q);
        if (d <= tolerance(Math.min(p.length, q.length))) poser(d + 0.5 + (n > 1 && nom.mots.length > 0 ? (n - 1) * 1 : 0));
        else if ((p.length >= 4 && q.startsWith(p)) || (q.length >= 4 && p.startsWith(q))) poser(1.5 + (n - 1));
      }
    }
  }
  return meilleur;
}

function chercherClient(motsPhrase, clients) {
  const notes = [];
  for (const c of clients) {
    const s = scoreClient(motsPhrase, nomsDuClient(c));
    if (s !== null) notes.push({ client: c, score: s });
  }
  notes.sort((a, b) => a.score - b.score || String(a.client.nom).localeCompare(String(b.client.nom)));
  if (!notes.length) return { statut: 'aucun', client: null, candidats: [] };
  const proches = notes.filter((x) => x.score <= notes[0].score + 1);
  if (proches.length === 1) return { statut: 'trouve', client: notes[0].client, candidats: [notes[0].client] };
  return { statut: 'ambigu', client: null, candidats: proches.slice(0, 5).map((x) => x.client) };
}

// ---------- Offres --------------------------------------------------------------
function motsDistinctifs(nom) {
  return motsDe(nom).filter((w) => !/^\d+$/.test(w) && !GENERIQUES_OFFRE.has(w) && w.length >= 2);
}

function offresParNom(texte, motsTexte, offres) {
  const trouvees = [];
  for (const o of offres) {
    const nom = normaliserPhrase(o.nom);
    if (!nom) continue;
    const dist_ = motsDistinctifs(o.nom);
    const complet = ` ${texte} `.includes(` ${nom} `);
    const mots = dist_.length > 0 && dist_.every((w) => motsTexte.includes(w));
    if (complet || mots) trouvees.push({ offre: o, force: (complet ? 100 : 0) + dist_.length * 10 + nom.length / 100, mots: dist_ });
  }
  trouvees.sort((a, b) => b.force - a.force);
  return trouvees;
}

// ---------- Analyse -------------------------------------------------------------
const unique = (liste) => (liste.length === 1 ? liste[0] : null);

/**
 * Analyse une phrase. `ctx` = { clients, offres } (listes déjà chargées ; les clients archivés ne devraient pas y figurer).
 * `choix` = décisions de l'employé sur les candidats : { clientId, offreId, prixDzd, budgetUsdCents, dureeJours, plateforme }.
 * Renvoie : { vide, client:{statut:'trouve'|'ambigu'|'aucun', client, candidats, texte}, prixDzd, budgetUsdCents, dureeJours,
 *   plateforme, offre:{statut:'trouve'|'ambigu'|'aucune', offre, candidats}, ambigus:[{champ, valeurs}], nonClasses:[texte] }.
 */
export function analyserPhrase(phrase, ctx = {}, choix = {}) {
  const clients = (Array.isArray(ctx?.clients) ? ctx.clients : []).filter((c) => c && typeof c.id === 'string');
  const offres = (Array.isArray(ctx?.offres) ? ctx.offres : []).filter((o) => o && typeof o.id === 'string');
  const base = {
    vide: true, client: { statut: 'aucun', client: null, candidats: [], texte: '' }, prixDzd: null, budgetUsdCents: null, dureeJours: null,
    plateforme: null, offre: { statut: 'aucune', offre: null, candidats: [] }, ambigus: [], nonClasses: [],
  };
  const texte = joindreMilliers(normaliserPhrase(typeof phrase === 'string' ? phrase.slice(0, 500) : ''));
  if (!texte.trim()) return base;

  const ch = extraireChiffres(texte);
  const ambigus = [];
  const resoudre = (champ, liste, force) => {
    if (force !== undefined && force !== null) return force;
    if (liste.length > 1) { ambigus.push({ champ, valeurs: liste.slice(0, 6) }); return null; }
    return unique(liste);
  };
  // Durée « semaine » sans nombre : 7 jours, seulement si aucune autre durée n'est donnée.
  const duree = ch.duree.slice();
  if (!duree.length && RE_SEMAINE_SEULE.test(ch.reste)) duree.push(7);
  let prixDzd = resoudre('prix', ch.prix, choix.prixDzd);
  let budgetUsdCents = resoudre('budget', ch.budget, choix.budgetUsdCents);
  const dureeJours = resoudre('duree', duree, choix.dureeJours);

  // Plateforme : mots-clés ; meta ET tiktok = ambigu.
  const motsReste = motsDe(ch.reste);
  const plats = [];
  for (const w of motsReste) { const p = PLATEFORME_DE[w]; if (p) ajouter(plats, p); }
  const plateforme = resoudre('plateforme', plats, choix.plateforme);

  // Offre par nom d'abord (ses mots ne sont plus pris pour un nom de client).
  const motsOffreUtilises = new Set();
  const offre = { statut: 'aucune', offre: null, candidats: [] };
  if (choix.offreId && offres.some((o) => o.id === choix.offreId)) {
    offre.statut = 'trouve'; offre.offre = offres.find((o) => o.id === choix.offreId); offre.candidats = [offre.offre];
  } else {
    const parNom = offresParNom(normaliserPhrase(typeof phrase === 'string' ? phrase : ''), motsReste, offres);
    if (parNom.length) {
      const top = parNom.filter((x) => Math.abs(x.force - parNom[0].force) < 1e-9);
      for (const m of parNom[0].mots) motsOffreUtilises.add(m);
      if (top.length === 1) { offre.statut = 'trouve'; offre.offre = top[0].offre; offre.candidats = [top[0].offre]; } else {
        offre.statut = 'ambigu'; offre.candidats = top.slice(0, 5).map((x) => x.offre);
      }
    }
  }

  // Client : ce qui reste après chiffres, plateformes, mots vides et mots de l'offre.
  const utiles = motsReste.filter((w) => !MOTS_VIDES.has(w) && !PLATEFORME_DE[w] && !MOTS_UNITES.has(w) && !motsOffreUtilises.has(w));
  const motsPhrase = utiles.map(cleMot).filter(Boolean);
  const texteClient = utiles.join(' ');
  let client;
  if (choix.clientId && clients.some((c) => c.id === choix.clientId)) {
    const c = clients.find((x) => x.id === choix.clientId);
    client = { statut: 'trouve', client: c, candidats: [c], texte: texteClient };
  } else if (!motsPhrase.length) client = { statut: 'aucun', client: null, candidats: [], texte: '' };
  else client = { ...chercherClient(motsPhrase, clients), texte: texteClient };

  // Offre par le prix (sans nom d'offre) : prix identique et aucune contradiction sur budget / durée.
  if (offre.statut === 'aucune' && prixDzd !== null) {
    const memes = offres.filter((o) => o.prixDzd === prixDzd
      && (budgetUsdCents === null || o.budgetUsdCents === budgetUsdCents) && (dureeJours === null || o.dureeJours === dureeJours));
    if (memes.length === 1) { offre.statut = 'trouve'; offre.offre = memes[0]; offre.candidats = memes; } else if (memes.length > 1) {
      offre.statut = 'ambigu'; offre.candidats = memes.slice(0, 5);
    }
  }

  const rien = client.statut === 'aucun' && prixDzd === null && budgetUsdCents === null && dureeJours === null && plateforme === null
    && offre.statut === 'aucune' && !ambigus.length && !ch.nonClasses.length;
  prixDzd = prixDzd ?? null; budgetUsdCents = budgetUsdCents ?? null;
  return { vide: rien, client, prixDzd, budgetUsdCents, dureeJours, plateforme, offre, ambigus, nonClasses: ch.nonClasses };
}

const enDollars = (cents) => String(cents / 100).replace('.', ',');

/**
 * Valeurs à écrire dans « Nouveau sponsoring » (chaînes prêtes à l'emploi) : uniquement ce qui est CERTAIN.
 * Le prix, le budget et la durée de la phrase priment ; sinon ceux de l'offre reconnue. Client ambigu / inconnu : absent.
 */
export function valeursFormulaire(analyse, ctx = {}) {
  const a = analyse ?? {};
  const v = {};
  if (a.client?.statut === 'trouve' && a.client.client) v.client = a.client.client.id;
  const o = a.offre?.statut === 'trouve' ? a.offre.offre : null;
  if (o) v.offre = o.id;
  const prix = Number.isSafeInteger(a.prixDzd) ? a.prixDzd : (o && Number.isSafeInteger(o.prixDzd) ? o.prixDzd : null);
  const budget = Number.isSafeInteger(a.budgetUsdCents) ? a.budgetUsdCents : (o && Number.isSafeInteger(o.budgetUsdCents) ? o.budgetUsdCents : null);
  const duree = Number.isSafeInteger(a.dureeJours) ? a.dureeJours : (o && Number.isSafeInteger(o.dureeJours) ? o.dureeJours : null);
  if (prix !== null) v.prix = String(prix);
  if (budget !== null) v.budget = enDollars(budget);
  if (duree !== null) v.duree = String(duree);
  if (a.plateforme) v.plateforme = a.plateforme;
  void ctx;
  return v;
}
