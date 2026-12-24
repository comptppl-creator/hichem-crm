// Import de l'ancien CRM — étape 2 : nettoyage (docs/ARCHITECTURE.md §10.2).
// Pur : aucune dépendance hors de src/core. Ne lève jamais d'erreur sur une donnée imparfaite :
// chaque document écarté est listé dans `ignores` avec sa raison, chaque correction dans `avertissements`.
import { idSur } from '../core/ids.js';
import { jourDe, estJour, estMois } from '../core/dates.js';
import { normaliser } from '../core/text.js';

// ---------------------------------------------------------------------------
// Listes
// ---------------------------------------------------------------------------

/** Collections (tableaux) de l'ancien CRM reprises par l'import. */
export const COLLECTIONS_ANCIENNES = [
  'clients', 'offers', 'transactions', 'todoTransactions', 'payments', 'usdPurchases', 'expenses',
  'usdtExpenses', 'recurringExpenses', 'employees', 'adAccounts', 'employeePayments', 'absences',
];

/** Tableaux rangés dans globalConfig.ext, traités comme des collections. */
export const COLLECTIONS_EXT = ['advances', 'studioBookings', 'productShoots'];

/** Collections lues seulement pour le calcul de l'ancienne dette (§3.1 de l'ancien CRM). */
export const COLLECTIONS_CALCUL = ['openSponsorDays', 'studioSiteLinks'];

/** Données non reprises : seulement comptées (rapport.nonRepris). */
export const NON_REPRIS_RACINE = [
  'openSponsors', 'openSponsorDays', 'studioSiteLinks', 'clientRequests', 'activityLog', 'metaEvents',
  'products', 'employeePerformance', 'customSection', 'appliedRecurringMonths',
];
export const NON_REPRIS_EXT = [
  'quotes', 'creditNotes', 'prospects', 'hrFiles', 'hrLeaves', 'cashClosings', 'reconciliations',
  'closures', 'budgets', 'adRecharges', 'payrollLocks', 'renewals',
];

/** Clés techniques de l'appState (formats A/C/D), jamais reprises. */
export const CLES_TECHNIQUES = [
  'session', 'sync', 'ui', 'adminUid', 'currentTab', 'balances', 'syncQueue', 'syncTimer',
  'syncThrottleMs', 'lastUpdated',
];

// Champs sensibles : jamais repris, jamais journalisés (§10.2).
const RE_SENSIBLE = /^(password|passwordhash|passwordsalt|paymentproof|clienttoken|pin|pincode|token|accesstoken|refreshtoken|secret|apikey|api_key)$/i;
const RE_DATA_URL = /^data:[^,;]{0,100};base64,/i;
// Champs techniques retirés de chaque document.
const TECHNIQUES_DOC = new Set(['uid', '_syncAt', '_deleted', 'deletedAt']);

const MONTANTS = {
  clients: ['unpaid', 'totalSpent'],
  offers: ['priceDzd', 'price', 'costPerUnit'],
  transactions: ['priceDzd', 'amount', 'buyRate', 'totalDzd', 'profit', 'customDurationDays', 'usdtRate'],
  todoTransactions: ['priceDzd', 'amount', 'buyRate', 'customDurationDays', 'usdtRate'],
  payments: ['amount', 'usdtRate'],
  usdPurchases: ['amount', 'rate', 'totalDzd'],
  expenses: ['amount', 'usdtRate'],
  usdtExpenses: ['amount', 'buyRate', 'spendRate', 'costDzd', 'valueDzd', 'diffDzd'],
  recurringExpenses: ['amount'],
  employees: ['salary'],
  adAccounts: ['balance'],
  employeePayments: ['amount', 'usdtRate'],
  advances: ['amount', 'months'],
  studioBookings: ['price'],
  productShoots: ['price'],
  openSponsorDays: ['dzd', 'usd', 'rate', 'debtApplied'],
  studioSiteLinks: ['charge', 'total', 'deposit', 'debtApplied'],
};
/** Au-delà, un montant est une erreur de saisie (100 milliards) : compté 0, avec avertissement. */
export const MONTANT_ABSURDE = 1e11;
const INSTANTS = ['createdAt', 'updatedAt', 'completedAt', 'paidAt', 'time', 'ts'];

// ---------------------------------------------------------------------------
// Petites fonctions (exportées pour les autres étapes et les tests)
// ---------------------------------------------------------------------------

export function estObjet(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/** Montant de l'ancien CRM : `Number(x)`, 0 s'il n'est pas fini (règle `num` de l'ancien code). */
export function nombre(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  if (typeof v === 'string' || typeof v === 'boolean' || v === null || v === undefined) {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
}

/** Instant (ms) plausible, sinon null. Accepte un nombre, une chaîne numérique ou une date ISO. */
export function msValide(v) {
  let n = null;
  if (typeof v === 'number') n = v;
  else if (typeof v === 'string' && v.trim() !== '') {
    const s = v.trim();
    n = /^\d+(\.\d+)?$/.test(s) ? Number(s) : Date.parse(s);
  } else if (estObjet(v) && typeof v.seconds === 'number') {
    n = v.seconds * 1000; // Timestamp Firestore sérialisé {seconds, nanoseconds}
  }
  if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0) return null;
  if (n < 1e11) n *= 1000; // secondes
  n = Math.trunc(n);
  // bornes larges : 2000-01-01 … 2100-01-01
  if (n < 946684800000 || n > 4102444800000) return null;
  return n;
}

/** Jour 'AAAA-MM-JJ' valide (heure d'Alger pour un instant), sinon null. */
export function jourValide(v) {
  if (typeof v === 'string') {
    const s = v.trim();
    let m = /^(\d{4}-\d{2}-\d{2})/.exec(s);
    if (m && estJour(m[1])) return m[1];
    m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
    if (m) {
      const j = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
      return estJour(j) ? j : null;
    }
    if (/^\d{10,13}$/.test(s)) {
      const ms = msValide(s);
      return ms === null ? null : jourDe(ms);
    }
    return null;
  }
  if (typeof v === 'number') {
    const ms = msValide(v);
    return ms === null ? null : jourDe(ms);
  }
  return null;
}

/** Mois 'AAAA-MM' valide, sinon null. */
export function moisValide(v) {
  if (typeof v !== 'string') return null;
  const s = v.trim().slice(0, 7);
  return estMois(s) ? s : null;
}

/**
 * Caisse du nouveau CRM à partir d'un moyen ou d'un compte de l'ancien CRM (décision D2).
 * baridimob, ccp, virement → baridimob ; usdt, redotpay → usdt ; tout le reste → liquide.
 */
export function caisseDepuisMoyen(texte) {
  const n = normaliser(typeof texte === 'string' ? texte : (texte === null || texte === undefined ? '' : String(texte)));
  if (n === 'baridimob' || n === 'ccp' || n === 'virement') return 'baridimob';
  if (n === 'usdt' || n === 'redotpay') return 'usdt';
  return 'liquide';
}

/** Retire récursivement les champs sensibles et les images base64. */
export function sansSensibles(v, profondeur = 0) {
  if (profondeur > 6) return null;
  if (Array.isArray(v)) return v.map((x) => sansSensibles(x, profondeur + 1));
  if (!estObjet(v)) {
    if (typeof v === 'string' && v.length > 200 && RE_DATA_URL.test(v)) return null;
    return v;
  }
  const sortie = {};
  for (const [k, x] of Object.entries(v)) {
    if (RE_SENSIBLE.test(k)) continue;
    if (typeof x === 'string' && x.length > 200 && RE_DATA_URL.test(x)) continue;
    sortie[k] = sansSensibles(x, profondeur + 1);
  }
  return sortie;
}

function idTexte(v) {
  if (typeof v === 'string') return v;
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return v;
}

/** Un tableau à partir d'une valeur quelconque (objet {id: doc} accepté). */
function versTableau(v, nom, avertissements) {
  if (Array.isArray(v)) return v;
  if (v === undefined || v === null) return [];
  if (estObjet(v)) {
    const vals = Object.entries(v);
    if (vals.every(([, x]) => estObjet(x))) {
      return vals.map(([cle, x]) => (x.id === undefined || x.id === null || x.id === '' ? { ...x, id: cle } : x));
    }
  }
  avertissements.push({ code: 'collection_illisible', collection: nom, id: '', details: { type: typeof v } });
  return [];
}

function compter(v) {
  if (Array.isArray(v)) return v.length;
  if (estObjet(v)) return Object.keys(v).length;
  if (v === undefined || v === null || v === '' || v === false) return 0;
  return 1;
}

function datation(d) {
  return msValide(d.updatedAt) ?? msValide(d.createdAt) ?? 0;
}

// ---------------------------------------------------------------------------
// Nettoyage d'une collection
// ---------------------------------------------------------------------------

function normaliserDoc(col, d, avertissements) {
  const sortie = {};
  for (const [k, v] of Object.entries(d)) if (!TECHNIQUES_DOC.has(k)) sortie[k] = v;
  sortie.id = idTexte(d.id);
  for (const k of MONTANTS[col] ?? []) if (k in sortie) {
    if (typeof sortie[k] === 'string' && sortie[k].trim() !== '' && !Number.isFinite(Number(sortie[k]))) {
      avertissements.push({ code: 'montant_invalide', collection: col, id: String(sortie.id ?? ''), details: { champ: k, texte: sortie[k].slice(0, 40) } });
    }
    sortie[k] = nombre(sortie[k]);
    if (Math.abs(sortie[k]) > MONTANT_ABSURDE) {
      avertissements.push({ code: 'montant_invalide', collection: col, id: String(sortie.id ?? ''), details: { champ: k } });
      sortie[k] = 0;
    }
  }
  for (const k of INSTANTS) if (k in sortie) {
    const ms = msValide(sortie[k]);
    if (ms === null) delete sortie[k]; else sortie[k] = ms;
  }
  if ('date' in sortie) {
    const j = jourValide(sortie.date);
    if (j === null) {
      if (sortie.date !== null && sortie.date !== undefined && sortie.date !== '') {
        avertissements.push({ code: 'date_invalide_corrigee', collection: col, id: sortie.id,
          details: { valeur: String(sortie.date).slice(0, 40) } });
      }
      sortie.date = null;
    } else sortie.date = j;
  }
  // Normalisations de noms de champs (§10.2)
  if (col === 'offers' && (sortie.priceDzd === undefined || sortie.priceDzd === null) && 'price' in sortie) sortie.priceDzd = nombre(sortie.price);
  if (col === 'employees' && !sortie.login && sortie.username) sortie.login = sortie.username;
  if (col === 'clients' && !sortie.notes && typeof sortie.note === 'string') sortie.notes = sortie.note;
  if (col === 'payments') sortie.caisse = caisseDepuisMoyen(['liquide', 'baridimob', 'usdt'].includes(sortie.account) ? sortie.account : sortie.method);
  if (col === 'transactions' || col === 'todoTransactions') {
    if (sortie.paid && (sortie.paidAccount === undefined || sortie.paidAccount === null || sortie.paidAccount === '')) sortie.paidAccountNormalise = 'liquide';
    else sortie.paidAccountNormalise = sortie.paidAccount ?? null;
  }
  if (col === 'transactions' && (sortie.status === undefined || sortie.status === null || sortie.status === '')) sortie.statusNormalise = 'active';
  else if (col === 'transactions') sortie.statusNormalise = String(sortie.status);
  if (col === 'expenses' || col === 'recurringExpenses') sortie.caisse = caisseDepuisMoyen(sortie.account);
  if (col === 'employeePayments') sortie.caisse = caisseDepuisMoyen(sortie.method);
  if ((col === 'studioBookings' || col === 'productShoots')) {
    const pays = Array.isArray(sortie.payments) ? sortie.payments : [];
    sortie.payments = pays.filter(estObjet).map((p) => ({
      ...p, amount: nombre(p.amount), date: jourValide(p.date), usdtRate: nombre(p.usdtRate),
      ts: msValide(p.ts) ?? msValide(p.createdAt) ?? 0,
    }));
  }
  return sortie;
}

/**
 * Nettoie un tableau de documents : exclusions, normalisation, dédoublonnage par id.
 * @returns {Array<object>} documents gardés (ordre d'origine du premier exemplaire)
 */
function nettoyerCollection(col, liste, { enAttente, ignores, avertissements }) {
  const parId = new Map();
  const soldePerdu = (brut, id) => {
    if (col === 'clients' && nombre(brut.unpaid) !== 0) avertissements.push({ code: 'client_ecarte_avec_solde', collection: col, id, details: { unpaid: nombre(brut.unpaid) } });
  };
  for (const brut of liste) {
    if (!estObjet(brut)) { ignores.push({ collection: col, id: '', raison: 'sans_id' }); continue; }
    const id = idTexte(brut.id);
    if (id === undefined || id === null || id === '') { ignores.push({ collection: col, id: '', raison: 'sans_id' }); soldePerdu(brut, ''); continue; }
    if (typeof id !== 'string') { ignores.push({ collection: col, id: '', raison: 'id_dangereux' }); soldePerdu(brut, ''); continue; }
    const idAffiche = id.slice(0, 120);
    if (brut._deleted === true) { ignores.push({ collection: col, id: idAffiche, raison: 'supprime' }); continue; }
    if (id.startsWith('demo_')) { ignores.push({ collection: col, id: idAffiche, raison: 'demo' }); continue; }
    if (!idSur(id)) { ignores.push({ collection: col, id: idAffiche.replace(/[^\x20-\x7E]/g, '?'), raison: 'id_dangereux' }); soldePerdu(brut, idAffiche.replace(/[^\x20-\x7E]/g, '?')); continue; }
    if (enAttente.has(`${col}|${id}`)) { ignores.push({ collection: col, id, raison: 'suppression_en_attente' }); continue; }
    let doc;
    try { doc = normaliserDoc(col, sansSensibles(brut), avertissements); } catch {
      ignores.push({ collection: col, id, raison: 'illisible' });
      continue;
    }
    const deja = parId.get(id);
    if (!deja) { parId.set(id, doc); continue; }
    // doublon : on garde le plus récent (updatedAt || createdAt || 0) ; à égalité, le dernier lu
    if (datation(doc) >= datation(deja)) parId.set(id, doc);
    ignores.push({ collection: col, id, raison: 'doublon_id' });
  }
  return [...parId.values()];
}

// ---------------------------------------------------------------------------
// Point d'entrée
// ---------------------------------------------------------------------------

/**
 * @param {object} donnees  objet racine d'un format A-F (après detecterFormat)
 * @param {string} format   'A'…'F'
 * @returns {{base: object, ignores: Array, avertissements: Array, lu: object}}
 */
export function nettoyer(donnees, format) {
  const d = estObjet(donnees) ? donnees : {};
  const ignores = [];
  const avertissements = [];
  const lu = {};

  // globalConfig (F : _ext tient lieu de globalConfig.ext)
  const gcBrut = estObjet(d.globalConfig) ? d.globalConfig : {};
  const extBrut = estObjet(gcBrut.ext) ? gcBrut.ext : (estObjet(d._ext) ? d._ext : {});

  // suppressions en attente (format A/C/D)
  const enAttente = new Set();
  const pend = estObjet(d.sync) && Array.isArray(d.sync.pendingDeletions) ? d.sync.pendingDeletions : [];
  for (const p of pend) if (estObjet(p) && p.col && p.id !== undefined) enAttente.add(`${p.col}|${idTexte(p.id)}`);

  const ctx = { enAttente, ignores, avertissements };
  const base = {};
  for (const col of COLLECTIONS_ANCIENNES) {
    let source = d[col];
    if (col === 'absences' && !(Array.isArray(source) && source.length) && Array.isArray(extBrut.absences)) source = extBrut.absences;
    const liste = versTableau(source, col, avertissements);
    lu[col] = liste.length;
    base[col] = nettoyerCollection(col, liste, ctx);
  }
  for (const col of COLLECTIONS_EXT) {
    const liste = versTableau(extBrut[col], col, avertissements);
    lu[col] = liste.length;
    base[col] = nettoyerCollection(col, liste, ctx);
  }
  for (const col of COLLECTIONS_CALCUL) {
    const liste = versTableau(d[col], col, avertissements);
    if (liste.length) lu[col] = liste.length;
    base[col] = nettoyerCollection(col, liste, ctx);
  }

  // To-do déjà validées : même clientId|createdAt qu'une transaction (règle de backup.js)
  const validees = new Set();
  for (const t of base.transactions) if (t.createdAt) validees.add(`${t.clientId}|${t.createdAt}`);
  base.todoTransactions = base.todoTransactions.filter((t) => {
    if (t.createdAt && validees.has(`${t.clientId}|${t.createdAt}`)) {
      ignores.push({ collection: 'todoTransactions', id: t.id, raison: 'todo_validee' });
      return false;
    }
    return true;
  });

  // Réglages et objets (seulement ce qui sert ; les coordonnées CCP/BaridiMob/RedotPay ne sont pas reprises)
  const rates = estObjet(gcBrut.rates) ? gcBrut.rates : {};
  const redot = estObjet(gcBrut.redotpay) ? gcBrut.redotpay : {};
  base.globalConfig = {
    rates: { buy: nombre(rates.buy), sell: nombre(rates.sell) },
    redotpay: { rate: nombre(redot.rate) },
    redotpayPresent: estObjet(gcBrut.redotpay),
  };
  const objet = (v) => (estObjet(v) ? sansSensibles(v) : {});
  const ls = estObjet(extBrut.ledgerStart) && extBrut.ledgerStart.date ? extBrut.ledgerStart : null;
  base.ext = {
    absenceMeta: objet(extBrut.absenceMeta),
    goals: objet(extBrut.goals),
    clientMeta: objet(extBrut.clientMeta),
    pubSuivi: objet(extBrut.pubSuivi),
    studioSettings: objet(extBrut.studioSettings),
    ledgerStart: ls ? {
      date: jourValide(ls.date) ?? String(ls.date), at: nombre(ls.at), atDay: jourValide(ls.atDay),
      opening: objet(ls.opening), clientOpening: objet(ls.clientOpening),
    } : null,
    legacyBuyRate: nombre(extBrut.legacyBuyRate),
    primeRules: objet(extBrut.primeRules),
    team: objet(extBrut.team),
  };
  const mb = estObjet(d.manualBalances) ? d.manualBalances : {};
  base.manualBalances = { liquide: nombre(mb.liquide), baridimob: nombre(mb.baridimob), usdt: nombre(mb.usdt) };

  // Non repris : seulement comptés
  const nonRepris = {};
  for (const k of NON_REPRIS_RACINE) { const n = compter(d[k]); if (n) nonRepris[k] = n; }
  for (const k of NON_REPRIS_EXT) { const n = compter(extBrut[k]); if (n) nonRepris[k] = n; }
  base.nonRepris = nonRepris;
  base.format = format;

  return { base, ignores, avertissements, lu };
}
