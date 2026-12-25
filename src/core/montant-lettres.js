// Montant en lettres (factures et reçus) — docs/ARCHITECTURE.md §44.
// Fonctions PURES : aucun DOM, aucune horloge, aucune bibliothèque. Dinars algériens entiers ; centimes facultatifs.
//   montantEnLettres(1250, 'fr')  → « mille deux cent cinquante dinars algériens »
//   montantEnLettres(1250, 'ar')  → « ألف ومائتان وخمسون دينارا جزائريا »
// Un montant invalide (non fini, négatif, ≥ 10¹²) renvoie '' : le document n'affiche alors aucune ligne « en lettres ».

const MAX = 1e12;

// ---------------------------------------------------------------------------
// Français (orthographe traditionnelle : traits d'union dans 17-99, « et » pour 21, 31, 41, 51, 61, 71)
// ---------------------------------------------------------------------------
const UNITES = ['zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix', 'onze', 'douze', 'treize',
  'quatorze', 'quinze', 'seize', 'dix-sept', 'dix-huit', 'dix-neuf'];
const DIZAINES = ['', '', 'vingt', 'trente', 'quarante', 'cinquante', 'soixante'];

/** 0..99 ; `s` : « quatre-vingts » prend son s seulement s'il termine le nombre ou précède « million(s) ». */
function frDeuxChiffres(n, s) {
  if (n < 20) return UNITES[n];
  const d = Math.floor(n / 10);
  const u = n % 10;
  if (d <= 6) return u === 0 ? DIZAINES[d] : u === 1 ? `${DIZAINES[d]} et un` : `${DIZAINES[d]}-${UNITES[u]}`;
  if (d === 7) return u === 1 ? 'soixante et onze' : `soixante-${UNITES[10 + u]}`;
  if (d === 8) return u === 0 ? (s ? 'quatre-vingts' : 'quatre-vingt') : `quatre-vingt-${UNITES[u]}`;
  return `quatre-vingt-${UNITES[10 + u]}`;
}

/** 1..999 ; `s` : accord (cents, vingts) quand rien ne suit le groupe ou qu'un nom (million…) le suit. */
function frTroisChiffres(n, s) {
  const c = Math.floor(n / 100);
  const r = n % 100;
  const parts = [];
  if (c >= 1) parts.push(c === 1 ? 'cent' : `${UNITES[c]} ${r === 0 && s ? 'cents' : 'cent'}`);
  if (r > 0) parts.push(frDeuxChiffres(r, s));
  return parts.join(' ');
}

const FR_ECHELLES = [['', ''], ['mille', 'mille'], ['million', 'millions'], ['milliard', 'milliards']];

/** Nombre entier 0..10¹² − 1 en lettres françaises. */
export function nombreEnLettresFr(n) {
  if (!Number.isInteger(n) || n < 0 || n >= MAX) return '';
  if (n === 0) return 'zéro';
  const groupes = [];
  for (let m = n; m > 0; m = Math.floor(m / 1000)) groupes.push(m % 1000);
  const mots = [];
  for (let i = groupes.length - 1; i >= 0; i--) {
    const g = groupes[i];
    if (g === 0) continue;
    if (i === 0) { mots.push(frTroisChiffres(g, true)); continue; }
    if (i === 1) { mots.push(g === 1 ? 'mille' : `${frTroisChiffres(g, false)} mille`); continue; }
    mots.push(`${frTroisChiffres(g, true)} ${g > 1 ? FR_ECHELLES[i][1] : FR_ECHELLES[i][0]}`);
  }
  return mots.join(' ');
}

// ---------------------------------------------------------------------------
// Arabe (formes de l'écriture des montants ; sans voyelles brèves)
// ---------------------------------------------------------------------------
const AR_UNITES = ['', 'واحد', 'اثنان', 'ثلاثة', 'أربعة', 'خمسة', 'ستة', 'سبعة', 'ثمانية', 'تسعة', 'عشرة', 'أحد عشر', 'اثنا عشر',
  'ثلاثة عشر', 'أربعة عشر', 'خمسة عشر', 'ستة عشر', 'سبعة عشر', 'ثمانية عشر', 'تسعة عشر'];
const AR_DIZAINES = ['', '', 'عشرون', 'ثلاثون', 'أربعون', 'خمسون', 'ستون', 'سبعون', 'ثمانون', 'تسعون'];
const AR_CENTAINES = ['', 'مائة', 'مائتان', 'ثلاثمائة', 'أربعمائة', 'خمسمائة', 'ستمائة', 'سبعمائة', 'ثمانمائة', 'تسعمائة'];
// (singulier, duel, pluriel 3-10, singulier accusatif 11+)
const AR_ECHELLES = [null, ['ألف', 'ألفان', 'آلاف', 'ألفا'], ['مليون', 'مليونان', 'ملايين', 'مليونا'], ['مليار', 'ملياران', 'مليارات', 'مليارا']];

/** 1..999 en arabe, éléments joints par « و ». */
function arTroisChiffres(n) {
  const c = Math.floor(n / 100);
  const r = n % 100;
  const parts = [];
  if (c) parts.push(AR_CENTAINES[c]);
  if (r > 0) {
    if (r < 20) parts.push(AR_UNITES[r]);
    else {
      const u = r % 10;
      if (u) parts.push(AR_UNITES[u]);
      parts.push(AR_DIZAINES[Math.floor(r / 10)]);
    }
  }
  return parts.join(' و');
}

/** Nombre entier 0..10¹² − 1 en lettres arabes. */
/** État construit : devant le nom compté, un duel final perd son « ن » (ألفان → ألفا, مائتان → مائتا). */
const etatConstruit = (mots) => mots.replace(/(مائت|مئت|ألف|مليون|مليار)ان$/, '$1ا');

export function nombreEnLettresAr(n) {
  if (!Number.isInteger(n) || n < 0 || n >= MAX) return '';
  if (n === 0) return 'صفر';
  const groupes = [];
  for (let m = n; m > 0; m = Math.floor(m / 1000)) groupes.push(m % 1000);
  const mots = [];
  for (let i = groupes.length - 1; i >= 0; i--) {
    const g = groupes[i];
    if (g === 0) continue;
    if (i === 0) { mots.push(arTroisChiffres(g)); continue; }
    const [sing, duel, plur, acc] = AR_ECHELLES[i];
    const fin = g % 100;
    if (g === 1) mots.push(sing);
    else if (g === 2) mots.push(duel);
    else if (fin >= 3 && fin <= 10) mots.push(`${arTroisChiffres(g)} ${plur}`);
    else if (fin >= 11) mots.push(`${arTroisChiffres(g)} ${acc}`);
    else mots.push(`${etatConstruit(arTroisChiffres(g))} ${sing}`);
  }
  return mots.join(' و');
}

// ---------------------------------------------------------------------------
// Montant : dinars (+ centimes)
// ---------------------------------------------------------------------------
/** Sépare un montant en dinars entiers et centimes (0-99). null si invalide. */
function decouper(montant) {
  if (typeof montant !== 'number' || !Number.isFinite(montant) || montant < 0) return null;
  const centimesTotal = Math.round(montant * 100);
  if (!Number.isSafeInteger(centimesTotal) || centimesTotal >= MAX * 100) return null;
  return { dinars: Math.floor(centimesTotal / 100), centimes: centimesTotal % 100 };
}

function frUnite(n, un, pluriel, { avecDe = true } = {}) {
  // « un million de dinars » : « de » quand le nombre se termine par million(s) / milliard(s) (rien après).
  const mots = nombreEnLettresFr(n);
  const termineParEchelle = n >= 1_000_000 && n % 1_000_000 === 0;
  return `${mots}${termineParEchelle && avecDe ? ' de' : ''} ${n > 1 ? pluriel : un}`;
}

/**
 * Accord arabe du nom compté. formes = [« un seul », duel, pluriel (3-10), accusatif singulier (11-99), génitif singulier].
 * Exactement 1 ou 2 → formes propres ; sinon : fin en 3-10 → pluriel ; fin en 11-99 → accusatif singulier ;
 * reste (centaines, milliers, millions ronds, ou fin en 1-2 après des centaines) → génitif singulier.
 */
function arUnite(n, formes) {
  if (n === 1) return formes[0];
  if (n === 2) return formes[1];
  const fin = n % 100;
  const mots = nombreEnLettresAr(n);
  if (fin >= 3 && fin <= 10) return `${mots} ${formes[2]}`;
  if (fin >= 11) return `${mots} ${formes[3]}`;
  return `${etatConstruit(mots)} ${formes[4]}`;
}

const AR_DINAR = ['دينار جزائري واحد', 'ديناران جزائريان', 'دنانير جزائرية', 'دينارا جزائريا', 'دينار جزائري'];
const AR_CENTIME = ['سنتيم واحد', 'سنتيمان', 'سنتيمات', 'سنتيما', 'سنتيم'];

/**
 * Montant en lettres. `langue` : 'fr' (défaut) ou 'ar'. `centimes` : true → ajoute « et N centimes » si le montant en a ;
 * sinon (défaut, le CRM ne manie que des dinars entiers) les centimes sont ignorés. Renvoie '' si le montant est invalide.
 */
export function montantEnLettres(montant, langue = 'fr', { centimes = false } = {}) {
  const d = decouper(montant);
  if (!d) return '';
  const avecCentimes = centimes && d.centimes > 0;
  if (langue === 'ar') {
    const base = d.dinars === 0 ? (avecCentimes ? '' : 'صفر دينار جزائري') : arUnite(d.dinars, AR_DINAR);
    if (!avecCentimes) return base;
    return [base, arUnite(d.centimes, AR_CENTIME)].filter(Boolean).join(' و');
  }
  const base = d.dinars === 0 ? (avecCentimes ? '' : 'zéro dinar algérien') : frUnite(d.dinars, 'dinar algérien', 'dinars algériens');
  if (!avecCentimes) return base;
  const c = `${nombreEnLettresFr(d.centimes)} ${d.centimes > 1 ? 'centimes' : 'centime'}`;
  return base ? `${base} et ${c}` : c;
}
