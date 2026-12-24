// Import de l'ancien CRM — étape 4 : ancien schéma → nouveau schéma + rapport
// (docs/ARCHITECTURE.md §10.4 et §10.5). Pur, déterministe (mêmes entrées → mêmes ids et mêmes documents).
// Une erreur sur un document n'arrête jamais l'import : le document est écarté (`illisible`) et signalé.
import { EXECUTANTS, TAUX_LIMITES, MAX_DZD, MAX_USD_CENTS, DEFAUTS_REGLAGES } from '../core/constants.js';
import { arrondi, round2, dzdVersUsdCents } from '../core/money.js';
import { jourDe, msDe, ajouterJours, estJour } from '../core/dates.js';
import { normaliser, telKey, instagramPropre } from '../core/text.js';
import { idSur } from '../core/ids.js';
import { nombre, msValide, jourValide, moisValide, caisseDepuisMoyen, estObjet } from './nettoyer.js';
import { anciennesDettes, tauxRedotpay, idsPaieLiee } from './ancien-calcul.js';
import {
  DEPART_COMPTABLE_DEFAUT, PREFIXE_RDV, PREFIXE_SHOOTING, reglagesStudioDepuis, ficheRdv, ficheShooting,
  marquerChevauchements, indexJours, comparaisonStudio,
} from './studio.js';

export const ID_CLIENT_INCONNU = 'cli_inconnu';
export const ID_CLIENT_COMPTOIR = 'cli_studio_comptoir';
/**
 * createdAt d'un document sans date ni createdAt d'origine. Constante (et non `now`) pour que relancer
 * l'import réécrive exactement le même createdAt : les règles refusent un createdAt modifié.
 */
export const CREE_LE_INCONNU = Date.UTC(2020, 0, 1, 11, 0);

// ---------------------------------------------------------------------------
// Fonctions de correspondance (exportées pour les tests)
// ---------------------------------------------------------------------------

const VARIANTES = [
  ['douaa', /\b(douaa|doua|douaâ)\b/],
  ['ryma', /\b(ryma|rima)\b/],
  ['wissem', /\b(wissem|wissam)\b/],
  ['ali', /\b(ali|harhouz|harhouze)\b/],
  ['dirigeant', /\b(admin|administrateur|hichem|dirigeant)\b/],
];

/** Nom (ou identifiant de connexion) → exécutant, ou null. Recherche par mot entier sur `normaliser(s)`. */
export function executantDepuisNom(s) {
  const n = normaliser(s).replace(/[^a-z0-9]+/g, ' ');
  if (!n) return null;
  for (const [slug, re] of VARIANTES) if (re.test(n)) return slug;
  return null;
}

/** Ancien id d'employé → id du nouvel employé (ou null). */
export function employeAncien(ancienId, correspondance = new Map()) {
  if (ancienId === undefined || ancienId === null || ancienId === '') return null;
  const id = String(ancienId);
  if (correspondance.has(id)) return correspondance.get(id);
  if (EXECUTANTS.includes(id)) return id;
  return null;
}

/** Exécutant d'une ancienne vente / to-do, ou 'inconnu'. */
export function executantAncien(t, correspondance = new Map()) {
  if (!estObjet(t)) return 'inconnu';
  const e = employeAncien(t.employeeId, correspondance);
  if (e && EXECUTANTS.includes(e)) return e;
  for (const champ of ['launchedByName', 'employeeName', 'handledByName']) {
    const s = executantDepuisNom(t[champ]);
    if (s) return s;
  }
  if ((t.launchedById === null || t.launchedById === undefined) && String(t.launchedByName ?? '').trim().toLowerCase() === 'admin') return 'dirigeant';
  return 'inconnu';
}

/** Catégorie du nouveau CRM à partir d'une catégorie libre de l'ancien CRM. */
export function categorieAncienne(category) {
  const c = String(category ?? '');
  if (/loyer/i.test(c)) return 'loyer';
  if (/internet|t[ée]l[ée]phone/i.test(c)) return 'internet_telephone';
  if (/transport|taxi|carburant/i.test(c)) return 'transport';
  if (/mat[ée]riel/i.test(c)) return 'materiel';
  if (/pub/i.test(c)) return 'pub_interne';
  return 'autre';
}

/** 16 caractères hexadécimaux déterministes (FNV-1a 64 bits) d'un texte. */
export function hex16(texte) {
  let h = 0xcbf29ce484222325n;
  const p = 0x100000001b3n;
  const octets = new TextEncoder().encode(String(texte));
  for (const o of octets) { h ^= BigInt(o); h = (h * p) & 0xffffffffffffffffn; }
  return h.toString(16).padStart(16, '0');
}

// ---------------------------------------------------------------------------
// Utilitaires internes
// ---------------------------------------------------------------------------

function txt(v, max) {
  if (v === null || v === undefined) return '';
  return String(v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, max);
}
function tauxValide(t) { return typeof t === 'number' && Number.isFinite(t) && t >= TAUX_LIMITES.min && t <= TAUX_LIMITES.max; }
function tauxAccepte(t) { return typeof t === 'number' && Number.isFinite(t) && t > 0 && t <= TAUX_LIMITES.max; }
function borne(n, min, max) { return Math.min(max, Math.max(min, n)); }

// ---------------------------------------------------------------------------
// Conversion
// ---------------------------------------------------------------------------

/**
 * @param {object} base  AncienneBase (sortie de nettoyer)
 * @param {{now: number, uid: string, reglagesAnciens?: object, depuis?: string, detteStudio?: boolean}} opts
 *   depuis : départ comptable (jour) — les rendez-vous / shootings antérieurs sont de l'HISTORIQUE (§41, D48) ;
 *   detteStudio : crée aussi la dette des terminés non soldés antérieurs au départ (par défaut : non).
 * @returns {{collections: object, reglages: object, rapport: object, studio: object}}
 */
export function convertir(base, { now, uid, reglagesAnciens = null, depuis: depuisOpt = null, detteStudio = false } = {}) {
  const today = jourDe(now);
  const gc = estObjet(reglagesAnciens) ? { ...base.globalConfig, ...reglagesAnciens } : base.globalConfig;
  const R = tauxRedotpay({ globalConfig: gc });
  const legacy = nombre(base.ext?.legacyBuyRate);
  const tauxBuy = nombre(gc?.rates?.buy);
  const tauxDefautVente = legacy > 0 ? legacy : (tauxBuy > 0 ? tauxBuy : 255);

  const avertissements = [];
  const ignores = [];
  const avert = (code, collection, id, details = {}) => avertissements.push({ code, collection, id: String(id ?? ''), details });
  const ignorer = (collection, id, raison) => ignores.push({ collection, id: String(id ?? ''), raison });

  const C = {
    clients: new Map(), offres: new Map(), operations: new Map(), encaissements: new Map(), ventes: new Map(),
    depenses: new Map(), achatsUsd: new Map(), chargesFixes: new Map(), comptesPub: new Map(), pixels: new Map(),
    employes: new Map(), contratsPaie: new Map(), avancesSalaire: new Map(), absences: new Map(), tachesPerf: new Map(),
    rdvStudio: new Map(), rdvStudioJours: new Map(), shootingsStudio: new Map(), studioReglages: new Map(),
  };
  const ajouter = (col, doc, ancienneCol, ancienId) => {
    if (!idSur(doc.id)) { ignorer(ancienneCol, ancienId ?? doc.id, 'id_dangereux'); return false; }
    if (C[col].has(doc.id)) { ignorer(ancienneCol, ancienId ?? doc.id, 'doublon_id'); return false; }
    C[col].set(doc.id, doc);
    return true;
  };
  const meta = (o, jour) => {
    let createdAt = msValide(o?.createdAt);
    if (createdAt === null && estJour(jour)) createdAt = msDe(jour, '12:00');
    if (createdAt === null) createdAt = CREE_LE_INCONNU;
    return { source: 'import', createdAt, createdBy: uid, updatedAt: now, updatedBy: uid };
  };
  const proteger = (col, d, fn) => {
    try { fn(d); } catch { ignorer(col, d?.id, 'illisible'); }
  };
  const montantUsdt = (dzd, o) => {
    const r = nombre(o?.usdtRate) > 0 ? nombre(o.usdtRate) : R;
    return dzdVersUsdCents(dzd, r);
  };
  const jourDoc = (o, col) => {
    const j = jourValide(o?.date);
    if (j) return j;
    const ms = msValide(o?.createdAt) ?? msValide(o?.completedAt) ?? msValide(o?.paidAt);
    const corrige = ms !== null ? jourDe(ms) : today;
    // date illisible : déjà signalée par nettoyer (valeur remplacée par null) ; date absente : signalée ici
    if (o?.date !== null) avert('date_invalide_corrigee', col, o?.id, { valeur: o?.date ?? null, retenu: corrige });
    return corrige;
  };

  // ----------------------------------------------------------------- employés (d'abord : exécutants)
  const correspondance = new Map();
  for (const e of base.employees ?? []) {
    proteger('employees', e, () => {
      const slug = executantDepuisNom(e.name) ?? executantDepuisNom(e.login);
      let id = e.id;
      if (slug && ![...correspondance.values()].includes(slug)) id = slug;
      else if (slug) avert('executant_inconnu', 'employees', e.id, { raison: 'executant_deja_pris', executant: slug });
      correspondance.set(String(e.id), id);
    });
  }
  for (const e of base.employees ?? []) {
    proteger('employees', e, () => {
      const id = correspondance.get(String(e.id));
      if (!id) return;
      let chefId = employeAncien(e.managerId, correspondance);
      if (chefId === id) chefId = null;
      const objectif = arrondi(Math.max(0, nombre(base.ext?.goals?.[e.id])));
      const doc = {
        id, nom: txt(e.name || e.login, 60) || id, actif: e.active !== false, chefId,
        objectifMensuel: objectif, sansPrime: id === 'dirigeant', ...meta(e, null),
      };
      if (ajouter('employes', doc, 'employees', e.id)) {
        const salaire = arrondi(nombre(e.salary));
        C.contratsPaie.set(id, { id, salaireBaseDzd: salaire > 0 && salaire <= MAX_DZD ? salaire : 0, ...meta(e, null) });
      }
    });
  }
  if (!C.employes.has('dirigeant')) {
    C.employes.set('dirigeant', { id: 'dirigeant', nom: 'Dirigeant', actif: true, chefId: null, objectifMensuel: 0,
      sansPrime: true, ...meta(null, null) });
  }

  // ----------------------------------------------------------------- clients
  const parNom = new Map();
  const parTel = new Map();
  const clientMeta = estObjet(base.ext?.clientMeta) ? base.ext.clientMeta : {};
  const unpaidExact = new Map();
  for (const c of base.clients ?? []) {
    proteger('clients', c, () => {
      const nom = txt(c.name, 80) || txt(c.username, 80) || 'Sans nom';
      const ig0 = estObjet(c.social) && Array.isArray(c.social.instagram) ? c.social.instagram[0] : '';
      const telephone = txt(c.phone || c.whatsapp || '', 30);
      const cm = estObjet(clientMeta[c.id]) ? clientMeta[c.id] : {};
      const unpaid = nombre(c.unpaid);
      const soldeDzd = Math.abs(unpaid) <= MAX_DZD ? arrondi(unpaid) + 0 : 0;
      if (Math.abs(unpaid) > MAX_DZD) avert('montant_invalide', 'clients', c.id, { champ: 'unpaid' });
      const debut = jourValide(c.debtStartDate);
      const credit = arrondi(nombre(cm.creditLimit));
      const promiseDate = jourValide(cm.promiseDate);
      const relance = typeof cm.lastReminder === 'string' ? jourValide(cm.lastReminder.slice(0, 10)) : jourValide(cm.lastReminder);
      const doc = {
        id: c.id, nom, nomRecherche: normaliser(nom).slice(0, 80), telephone, telKey: telKey(telephone),
        instagram: txt(instagramPropre(c.instagram || ig0 || ''), 60),
        notes: txt([c.notes, c.debtNote].filter((x) => typeof x === 'string' && x.trim()).join('\n'), 2000),
        studio: !!c.studio, archive: false,
        soldeOuvertureDzd: 0, soldeDzd,
        // ancienneté comme l'ancien CRM : debtStartDate, sinon jour de updatedAt, sinon jour de l'import
        detteDepuis: soldeDzd > 0 ? (debut ?? (msValide(c.updatedAt) ? jourDe(msValide(c.updatedAt)) : today)) : null,
        creditMaxDzd: credit > 0 && credit <= MAX_DZD ? credit : null,
        promesse: promiseDate ? { date: promiseDate, montantDzd: borne(arrondi(nombre(cm.promiseAmount)), 0, MAX_DZD) } : null,
        derniereRelance: relance,
        ...meta(c, null),
      };
      if (ajouter('clients', doc, 'clients', c.id)) {
        unpaidExact.set(doc.id, unpaid);
        const n = normaliser(nom);
        if (n && !parNom.has(n)) parNom.set(n, doc.id);
        if (doc.telKey && !parTel.has(doc.telKey)) parTel.set(doc.telKey, doc.id);
      }
    });
  }
  const clientsSignales = new Set();
  const creerClientTechnique = (id, nom, studio) => {
    if (C.clients.has(id)) return id;
    const doc = {
      id, nom, nomRecherche: normaliser(nom).slice(0, 80), telephone: '', telKey: '', instagram: '', notes: '',
      studio, archive: false, soldeOuvertureDzd: 0, soldeDzd: 0, detteDepuis: null, creditMaxDzd: null,
      promesse: null, derniereRelance: null, ...meta(null, null),
    };
    C.clients.set(id, doc);
    unpaidExact.set(id, 0);
    parNom.set(normaliser(nom), id);
    return id;
  };
  /** Client d'un document : id connu, sinon même nom, sinon client créé, sinon « Client inconnu ». */
  const resoudreClient = (clientId, clientName, col, docId) => {
    if (clientId !== undefined && clientId !== null && C.clients.has(String(clientId))) return String(clientId);
    const n = normaliser(clientName);
    const cle = `${clientId ?? ''}|${n}`;
    if (n && parNom.has(n)) {
      const id = parNom.get(n);
      if (!clientsSignales.has(cle)) {
        clientsSignales.add(cle);
        avert('client_cree', col, docId, { mode: 'rattache_par_nom', ancienClientId: clientId ?? null, clientId: id });
      }
      return id;
    }
    let id;
    if (n) {
      id = 'cli_imp_' + hex16(n);
      creerClientTechnique(id, txt(clientName, 80) || 'Client', false);
    } else {
      id = creerClientTechnique(ID_CLIENT_INCONNU, 'Client inconnu', false);
    }
    if (!clientsSignales.has(cle)) {
      clientsSignales.add(cle);
      avert('client_cree', col, docId, { mode: n ? 'cree' : 'client_inconnu', ancienClientId: clientId ?? null, clientId: id });
    }
    return id;
  };
  const nomClient = (id, defaut) => txt(defaut, 80) || C.clients.get(id)?.nom || '';

  // ----------------------------------------------------------------- offres
  for (const o of base.offers ?? []) {
    proteger('offers', o, () => {
      const prix = arrondi(nombre(o.priceDzd ?? o.price));
      const budget = arrondi(nombre(o.costPerUnit) * 100);
      const duree = parseInt(String(o.duration ?? ''), 10);
      ajouter('offres', {
        id: o.id, nom: txt(o.name, 80) || 'Offre',
        prixDzd: borne(prix, 0, MAX_DZD), budgetUsdCents: borne(budget, 0, MAX_USD_CENTS),
        dureeJours: Number.isFinite(duree) && duree > 0 ? borne(duree, 1, 365) : 7, actif: true, ...meta(o, null),
      }, 'offers', o.id);
    });
  }

  // ----------------------------------------------------------------- comptes pub et pixels
  const pubSuivi = estObjet(base.ext?.pubSuivi) ? base.ext.pubSuivi : {};
  const suiviComptes = estObjet(pubSuivi.accounts) ? pubSuivi.accounts : {};
  const centsOuNull = (v) => {
    if (v === null || v === undefined || v === '') return null;
    const n = nombre(v);
    return n >= 0 && n * 100 <= MAX_USD_CENTS ? arrondi(n * 100) : null;
  };
  for (const a of base.adAccounts ?? []) {
    proteger('adAccounts', a, () => {
      const s = estObjet(suiviComptes[a.id]) ? suiviComptes[a.id] : {};
      const seuil = centsOuNull(s.threshold);
      const du = centsOuNull(s.due);
      const ok = ajouter('comptesPub', {
        id: a.id, nom: txt(a.name, 80) || 'Compte pub', plateforme: a.platform === 'tiktok' ? 'tiktok' : 'meta',
        idExterne: txt(a.metaAdAccountId || '', 40), seuilUsdCents: seuil && seuil > 0 ? seuil : null,
        soldeDuUsdCents: du, soldeMisAJourLe: du !== null ? (msValide(s.at ?? s.updatedAt) ?? null) : null,
        actif: !['inactive', 'disabled', 'archived'].includes(String(a.status ?? '').toLowerCase()), ...meta(a, null),
      }, 'adAccounts', a.id);
      if (ok && nombre(a.balance) !== 0) avert('solde_interne_ignore', 'adAccounts', a.id, { balanceUsd: nombre(a.balance) });
    });
  }
  for (const [cle, s] of Object.entries(suiviComptes)) {
    if (C.comptesPub.has(cle) || !estObjet(s)) continue;
    const id = `pub_${cle}`;
    if (!idSur(id)) { ignorer('pubSuivi.accounts', cle.slice(0, 60), 'id_dangereux'); continue; }
    const seuil = centsOuNull(s.threshold);
    const du = centsOuNull(s.due);
    ajouter('comptesPub', {
      id, nom: txt(s.name, 80) || txt(cle, 80), plateforme: String(s.platform ?? s.plat ?? '').toLowerCase().includes('tik') ? 'tiktok' : 'meta',
      idExterne: txt(/^act_/.test(cle) ? cle : (s.metaAdAccountId ?? s.accountId ?? ''), 40),
      seuilUsdCents: seuil && seuil > 0 ? seuil : null, soldeDuUsdCents: du,
      soldeMisAJourLe: du !== null ? (msValide(s.at ?? s.updatedAt) ?? null) : null, actif: true, ...meta(null, null),
    }, 'pubSuivi.accounts', cle);
  }
  const suiviPixels = estObjet(pubSuivi.pixels) ? pubSuivi.pixels : {};
  for (const [cle, p] of Object.entries(suiviPixels)) {
    if (!estObjet(p)) continue;
    const idPixel = String(p.id ?? '').trim();
    if (!/^[A-Za-z0-9]{8,32}$/.test(idPixel)) { ignorer('pubSuivi.pixels', cle.slice(0, 60), 'id_dangereux'); continue; }
    const plat = String(p.plat ?? p.platform ?? '').toLowerCase().includes('tik') ? 'tiktok' : 'meta';
    const id = `pix_${plat}_${idPixel}`;
    if (C.pixels.has(id)) continue;
    ajouter('pixels', { id, nom: txt(p.name, 80) || idPixel, idPixel, plateforme: plat, ...meta(null, null) }, 'pubSuivi.pixels', cle);
  }

  // ----------------------------------------------------------------- opérations (ventes validées et to-do)
  const tauxOperation = (t, col) => {
    const b = nombre(t.buyRate);
    let taux = b > 0 ? b : tauxDefautVente;
    if (!tauxAccepte(taux)) {
      avert('taux_impossible', col, t.id, { taux, retenu: tauxAccepte(tauxBuy) ? tauxBuy : 255 });
      taux = tauxAccepte(tauxBuy) ? tauxBuy : 255;
    } else if (!tauxValide(taux)) avert('taux_impossible', col, t.id, { taux });
    return round2(taux);
  };
  const encaissementVente = (t, op, ancienneCol) => {
    if (!t.paid || t.paidAccount === 'avance' || op.prixDzd <= 0) return;
    const caisse = caisseDepuisMoyen(t.paidAccount || 'liquide');
    const cents = caisse === 'usdt' ? montantUsdt(op.prixDzd, t) : 0;
    ajouter('encaissements', {
      id: `enc_${t.id}`, clientId: op.clientId, clientNom: op.clientNom, date: op.date,
      caisse: cents > 0 || caisse !== 'usdt' ? caisse : 'liquide', montantDzd: op.prixDzd,
      montantUsdCents: caisse === 'usdt' && cents > 0 ? cents : 0, operationId: op.id, note: '',
      ancien: { id: t.id, paidAccount: t.paidAccount ?? null },
      ...meta(t.paidAt ? { createdAt: t.paidAt } : t, op.date),
    }, ancienneCol, t.id);
  };
  const construireOperation = (t, col, enAttente) => {
    const date = jourDoc(t, col);
    const clientId = resoudreClient(t.clientId, t.clientName, col, t.id);
    const prixBrut = nombre(t.priceDzd);
    const budgetBrut = nombre(t.amount);
    let prixDzd = arrondi(prixBrut);
    let budgetUsdCents = arrondi(budgetBrut * 100);
    if (prixDzd < 0 || prixDzd > MAX_DZD) { avert('montant_invalide', col, t.id, { champ: 'priceDzd', valeur: prixBrut }); prixDzd = 0; }
    if (budgetUsdCents < 0 || budgetUsdCents > MAX_USD_CENTS) { avert('montant_invalide', col, t.id, { champ: 'amount', valeur: budgetBrut }); budgetUsdCents = 0; }
    const duree = nombre(t.customDurationDays) > 0 ? Math.trunc(nombre(t.customDurationDays)) : parseInt(String(t.duration ?? ''), 10);
    const dureeJours = Number.isFinite(duree) && duree > 0 ? borne(duree, 1, 365) : 7;
    const executePar = executantAncien(t, correspondance);
    if (executePar === 'inconnu') avert('executant_inconnu', col, t.id, {});
    const creeLe = msValide(t.createdAt);
    let statut;
    let dateExecution = null;
    let jourExecution = null;
    let erreur = null;
    let nbErreurs = 0;
    let termineLe = null;
    if (enAttente) {
      statut = 'en_attente';
    } else {
      dateExecution = msValide(t.completedAt) ?? creeLe ?? msDe(date, '12:00');
      jourExecution = date;
      if (t.status === 'problem') {
        statut = 'probleme';
        erreur = { motif: 'Importé : problème', le: creeLe ?? dateExecution, parUid: uid };
        nbErreurs = 1;
      } else {
        const dernierJour = ajouterJours(date, dureeJours - 1);
        if (dernierJour < today) { statut = 'termine'; termineLe = now; } else statut = 'lance';
      }
    }
    const offreId = t.offerId !== undefined && t.offerId !== null && C.offres.has(String(t.offerId)) ? String(t.offerId) : null;
    const comptePubId = t.adAccountId && C.comptesPub.has(String(t.adAccountId)) ? String(t.adAccountId) : null;
    const op = {
      id: t.id, clientId, clientNom: nomClient(clientId, t.clientName), offreId,
      libelle: txt(t.offerName, 80) || 'Offre', plateforme: 'meta', comptePubId,
      prixDzd, budgetUsdCents, tauxAchat: tauxOperation(t, col), dureeJours, date,
      commandeLe: creeLe ?? dateExecution ?? msDe(date, '12:00'),
      statut, executePar, enregistrePar: uid, dateExecution, jourExecution,
      verifiePar: null, verifieParUid: null, verifieLe: null, erreur, nbErreurs, termineLe,
      stockUsd: t.status !== 'completed', note: txt(t.notes ?? t.note ?? '', 500),
      ancien: {
        id: t.id, collection: col, status: t.status ?? null, paid: !!t.paid,
        paidAccount: t.paidAccount ?? null, employeeName: t.employeeName ?? null,
        // pas encore consommé par l'ancien CRM : la sortie USDT comptera quand il sera lancé ici
        ...(statut === 'en_attente' || statut === 'probleme' ? { aConsommer: true } : {}),
      },
      ...meta(t, date),
    };
    return { op, prixBrut };
  };
  const arrondisClients = new Map();
  const noterArrondi = (clientId, exact, arrondiVal) => arrondisClients.set(clientId, (arrondisClients.get(clientId) ?? 0) + (exact - arrondiVal));

  for (const t of base.transactions ?? []) {
    proteger('transactions', t, () => {
      if (/^tx-emp-/.test(t.id)) {
        const employeId = employeAncien(t.employeeId, correspondance) ?? (idSur(String(t.employeeId ?? '')) ? String(t.employeeId) : null);
        if (!employeId) { avert('executant_inconnu', 'transactions', t.id, { tache: true }); return; }
        const date = jourDoc(t, 'transactions');
        ajouter('tachesPerf', { id: `tp_${t.id}`, employeId, date, nombre: 1, note: '', ...meta(t, date) }, 'transactions', t.id);
        return;
      }
      const { op, prixBrut } = construireOperation(t, 'transactions', false);
      if (!ajouter('operations', op, 'transactions', t.id)) return;
      if (op.statut !== 'probleme' && (!t.paid || t.paidAccount === 'avance')) noterArrondi(op.clientId, prixBrut, op.prixDzd);
      encaissementVente(t, op, 'transactions');
    });
  }
  // L'ancien CRM n'ajoutait à la dette une commande « à faire » qu'à sa validation ; ici le lancement n'ajoute
  // rien (la dette naît avec le sponsoring) : le prix d'une commande impayée est donc ajouté à l'import.
  const attenteParClient = new Map();
  const commandesEnAttente = { nb: 0, dzd: 0 };
  const attenteDepuis = new Map();
  const attenteOps = new Set();
  for (const t of base.todoTransactions ?? []) {
    proteger('todoTransactions', t, () => {
      const enAttente = t.status !== 'completed';
      const { op, prixBrut } = construireOperation(t, 'todoTransactions', enAttente);
      if (!ajouter('operations', op, 'todoTransactions', t.id)) return;
      if (!t.paid || t.paidAccount === 'avance') {
        noterArrondi(op.clientId, prixBrut, op.prixDzd);
        if (enAttente && op.prixDzd > 0) {
          attenteParClient.set(op.clientId, (attenteParClient.get(op.clientId) ?? 0) + op.prixDzd);
          if (!attenteDepuis.has(op.clientId) || op.date < attenteDepuis.get(op.clientId)) attenteDepuis.set(op.clientId, op.date);
          attenteOps.add(op.id);
          commandesEnAttente.nb += 1;
          commandesEnAttente.dzd += op.prixDzd;
        }
      }
      encaissementVente(t, op, 'todoTransactions');
    });
  }

  // ----------------------------------------------------------------- paiements clients
  for (const p of base.payments ?? []) {
    proteger('payments', p, () => {
      const brut = nombre(p.amount);
      const montantDzd = arrondi(brut);
      if (!(montantDzd > 0) || montantDzd > MAX_DZD) { ignorer('payments', p.id, 'montant_invalide'); return; }
      const date = jourDoc(p, 'payments');
      const clientId = resoudreClient(p.clientId, p.clientName, 'payments', p.id);
      const caisse = p.caisse ?? caisseDepuisMoyen(p.account || p.method);
      const cents = caisse === 'usdt' ? montantUsdt(montantDzd, p) : 0;
      const ok = ajouter('encaissements', {
        id: p.id, clientId, clientNom: nomClient(clientId, p.clientName), date,
        caisse: caisse === 'usdt' && cents <= 0 ? 'liquide' : caisse, montantDzd,
        montantUsdCents: caisse === 'usdt' && cents > 0 ? cents : 0, operationId: null,
        note: txt([p.note, p.method].filter((x) => x !== undefined && x !== null && String(x).trim() !== '').join(' · '), 300),
        ancien: { id: p.id, method: p.method ?? null, account: p.account ?? null },
        ...meta(p, date),
      }, 'payments', p.id);
      if (ok) noterArrondi(clientId, -brut, -montantDzd);
    });
  }

  // ----------------------------------------------------------------- studio : rendez-vous, shootings, versements (§41, D48)
  // Argent : AUCUN document nouveau pour les rendez-vous eux-mêmes. Un versement = l'encaissement `enc_{id}_{i}` (+ la vente
  // `ven_{id}_{i}` de même montant tant que la prestation n'est pas à venir : historique, rendue ou annulée avant le départ).
  // Après le départ comptable, une prestation NON rendue suit D20 : acompte = avance (encaissement seul), la vente naîtra à
  // « Terminé » / « Livré ». Un terminé non soldé = dette (vente du reste), sans doubler un versement ; avant le départ,
  // seulement avec l'option `detteStudio`.
  const departStudio = typeof depuisOpt === 'string' && estJour(depuisOpt) ? depuisOpt : DEPART_COMPTABLE_DEFAUT;
  const reglStudio = reglagesStudioDepuis(base.ext?.studioSettings);
  if (reglStudio) {
    for (const a of reglStudio.avertissements) avert(a.code, 'studioSettings', 'general', a.details);
    const { avertissements: _a, ...champs } = reglStudio;
    C.studioReglages.set('general', { id: 'general', ...champs, updatedAt: now, updatedBy: uid });
  }
  const clientStudio = (r) => {
    if (r.clientId && C.clients.has(String(r.clientId))) return String(r.clientId);
    const k = telKey(r.phone);
    if (k && parTel.has(k)) return parTel.get(k);
    const n = normaliser(r.clientName);
    if (n && parNom.has(n)) return parNom.get(n);
    return creerClientTechnique(ID_CLIENT_COMPTOIR, 'Clients studio (comptoir)', true);
  };
  const argentIds = { ventes: [], encaissements: [] };
  const resteVentes = new Set();
  const resteParClient = new Map();
  const terminesNonSoldes = { nb: 0, resteDzd: 0 };
  const historique = { rdv: 0, shootings: 0 };
  let detteCreeeDzd = 0;
  let lignesLues = 0;
  for (const [col, type] of [['studioBookings', 'studio'], ['productShoots', 'shooting']]) {
    const estRdv = type === 'studio';
    for (const r of base[col] ?? []) {
      proteger(col, r, () => {
        const clientId = clientStudio(r);
        const clientNom = nomClient(clientId, r.clientName);
        const f = estRdv ? ficheRdv(r, { reglages: reglStudio }) : ficheShooting(r);
        if (!f.ok) ignorer(col, r.id, f.raison);
        else for (const a of f.avertissements) avert(a.code, col, r.id, a.details);
        const fiche = f.ok ? f.fiche : null;
        const rendu = !!fiche && (estRdv ? fiche.statut === 'termine' : fiche.statut === 'livre');
        const jourRef = fiche ? (estRdv ? fiche.date : fiche.dateRemise) : null;
        const apres = jourRef !== null && jourRef >= departStudio;
        const suitD20 = !!fiche && !rendu && apres;     // acompte = avance, vente à « Terminé » / « Livré »
        const libelle = estRdv
          ? (r.kind ? txt(`Studio — ${r.kind}`, 80) : 'Studio')
          : (r.product ? txt(`Shooting — ${r.product}`, 80) : 'Shooting');
        const versements = [];
        let premiereVente = null;
        let verse = 0;
        (Array.isArray(r.payments) ? r.payments : []).forEach((p, i) => {
          lignesLues += 1;
          const prix = arrondi(nombre(p.amount));
          if (!(prix > 0) || prix > MAX_DZD) { ignorer(col, `${r.id}#${i}`, 'montant_invalide'); return; }
          const date = jourValide(p.date) ?? jourValide(r.date) ?? jourValide(r.shootDate)
            ?? (p.ts ? jourDe(p.ts) : null) ?? today;
          const m = meta(p.ts ? { createdAt: p.ts } : r, date);
          if (!suitD20) {
            if (!ajouter('ventes', { id: `ven_${r.id}_${i}`, clientId, clientNom, date, type, libelle, prixDzd: prix, note: '', ...m }, col, r.id)) return;
            argentIds.ventes.push(`ven_${r.id}_${i}`);
            if (premiereVente === null) premiereVente = `ven_${r.id}_${i}`;
          }
          const caisse = caisseDepuisMoyen(p.account || 'liquide');
          const cents = caisse === 'usdt' ? montantUsdt(prix, p) : 0;
          const caisseFinale = caisse === 'usdt' && cents <= 0 ? 'liquide' : caisse;
          const ok = ajouter('encaissements', {
            id: `enc_${r.id}_${i}`, clientId, clientNom, date, caisse: caisseFinale,
            montantDzd: prix, montantUsdCents: caisse === 'usdt' && cents > 0 ? cents : 0, operationId: null,
            note: estRdv ? 'Versement studio' : 'Versement shooting', ancien: { id: r.id, versement: i }, ...m,
          }, col, r.id);
          if (ok) { argentIds.encaissements.push(`enc_${r.id}_${i}`); verse += prix; versements.push({ encaissementId: `enc_${r.id}_${i}`, montantDzd: prix, date, caisse: caisseFinale }); }
        });
        if (!fiche) return;
        // Dette d'un terminé / livré non soldé (D20) : vente du reste, jamais un doublon d'un versement.
        let venteReste = null;
        const reste = Math.max(0, fiche.prixDzd - verse);
        if (rendu && reste > 0) {
          terminesNonSoldes.nb += 1;
          terminesNonSoldes.resteDzd += reste;
          if (apres || detteStudio) {
            const date = estRdv ? fiche.date : (fiche.livreLe ?? fiche.dateRemise);
            const id = `ven_${r.id}_reste`;
            if (ajouter('ventes', { id, clientId, clientNom, date, type, libelle: txt(`${libelle} (reste)`, 80), prixDzd: reste, note: '', ...meta(r, date) }, col, r.id)) {
              argentIds.ventes.push(id);
              resteVentes.add(id);
              resteParClient.set(clientId, (resteParClient.get(clientId) ?? 0) + reste);
              detteCreeeDzd += reste;
              venteReste = id;
            }
          }
        }
        if (!apres) historique[estRdv ? 'rdv' : 'shootings'] += 1;
        const venteId = premiereVente ?? venteReste;
        if (estRdv) {
          const { date, heure, dureeMin, debut, fin, statut, type: genre, prixDzd, note, telephone } = fiche;
          ajouter('rdvStudio', {
            id: PREFIXE_RDV + r.id, clientId, clientNom, telephone, date, heure, dureeMin, debut, fin, type: genre, prixDzd,
            versements, statut, venteId, note, importe: true, ...meta(r, date),
          }, col, r.id);
        } else {
          const { produit, dateShooting, dateRemise, statut, livreLe, prixDzd, note, telephone } = fiche;
          ajouter('shootingsStudio', {
            id: PREFIXE_SHOOTING + r.id, clientId, clientNom, telephone, produit, dateShooting, dateRemise, prixDzd,
            versements, statut, livreLe, venteId, note, ...meta(r, dateRemise),
          }, col, r.id);
        }
      });
    }
  }
  const rdvImportes = [...C.rdvStudio.values()];
  const chevauchements = marquerChevauchements(rdvImportes, reglStudio?.unParJour ?? false);
  for (const c of chevauchements) avert('studio_chevauchement', 'studioBookings', c.ids[0].slice(PREFIXE_RDV.length), { jour: c.jour, avec: c.ids[1].slice(PREFIXE_RDV.length) });
  for (const d of indexJours(rdvImportes, { uid, now })) C.rdvStudioJours.set(d.id, d);

  // ----------------------------------------------------------------- charges fixes
  for (const r of base.recurringExpenses ?? []) {
    proteger('recurringExpenses', r, () => {
      const montantDzd = arrondi(nombre(r.amount));
      if (!(montantDzd > 0) || montantDzd > MAX_DZD) { ignorer('recurringExpenses', r.id, 'montant_invalide'); return; }
      const caisse = r.caisse ?? caisseDepuisMoyen(r.account);
      ajouter('chargesFixes', {
        id: r.id, libelle: txt(r.label || r.note || r.category, 80) || 'Charge fixe', categorie: categorieAncienne(r.category || r.label),
        caisse: caisse === 'usdt' ? 'liquide' : caisse, montantDzd, jour: 1, actif: true, ...meta(r, null),
      }, 'recurringExpenses', r.id);
    });
  }

  // ----------------------------------------------------------------- frais (DZD)
  const paieParId = new Map((base.employeePayments ?? []).map((p) => [String(p.id), p]));
  for (const e of base.expenses ?? []) {
    proteger('expenses', e, () => {
      const lie = /^exp_pay_/.test(e.id) ? e.id.slice(8) : (e.payrollPaymentId ? String(e.payrollPaymentId) : null);
      if (lie && paieParId.get(lie)?.paid) { ignorer('expenses', e.id, 'frais_paie_lie'); return; }
      const montantDzd = arrondi(nombre(e.amount));
      if (!(montantDzd > 0) || montantDzd > MAX_DZD) { ignorer('expenses', e.id, 'montant_invalide'); return; }
      const date = jourDoc(e, 'expenses');
      let caisse = e.caisse ?? caisseDepuisMoyen(e.account);
      let cents = 0;
      if (caisse === 'usdt') {
        if (nombre(e.usdtRate) > 0) cents = dzdVersUsdCents(montantDzd, nombre(e.usdtRate));
        if (!(cents > 0)) { caisse = 'liquide'; cents = 0; avert('frais_usdt_converti', 'expenses', e.id, { montantDzd }); }
      }
      ajouter('depenses', {
        id: e.id, date, categorie: categorieAncienne(e.category), libelle: txt(e.label || e.category, 80) || 'Frais',
        caisse, montantDzd, montantUsdCents: cents, employeId: null, periode: null,
        chargeFixeId: e.recurringId && C.chargesFixes.has(String(e.recurringId)) ? String(e.recurringId) : null,
        avanceId: null, note: txt(e.note, 300), ...meta(e, date),
      }, 'expenses', e.id);
    });
  }

  // ----------------------------------------------------------------- dépenses en USDT
  for (const e of base.usdtExpenses ?? []) {
    proteger('usdtExpenses', e, () => {
      const cents = arrondi(nombre(e.amount) * 100);
      if (!(cents > 0) || cents > MAX_USD_CENTS) { ignorer('usdtExpenses', e.id, 'montant_invalide'); return; }
      const cout = nombre(e.costDzd) > 0 ? nombre(e.costDzd)
        : nombre(e.amount) * (nombre(e.buyRate) > 0 ? nombre(e.buyRate) : (legacy > 0 ? legacy : 255));
      const montantDzd = arrondi(cout);
      if (!(montantDzd > 0) || montantDzd > MAX_DZD) { ignorer('usdtExpenses', e.id, 'montant_invalide'); return; }
      const mois = typeof e.month === 'string' && /^\d{4}-\d{2}$/.test(e.month) ? moisValide(e.month) : null;
      const date = mois ? `${mois}-01` : jourDoc(e, 'usdtExpenses');
      ajouter('depenses', {
        id: e.id, date, categorie: /pub/i.test(String(e.note ?? '')) ? 'pub_interne' : 'autre',
        libelle: txt(e.note || e.category, 80) || 'Dépense USDT', caisse: 'usdt', montantDzd, montantUsdCents: cents,
        employeId: null, periode: null, chargeFixeId: null, avanceId: null, note: '', ...meta(e, date),
      }, 'usdtExpenses', e.id);
    });
  }

  // ----------------------------------------------------------------- achats USD
  for (const u of base.usdPurchases ?? []) {
    proteger('usdPurchases', u, () => {
      const amount = nombre(u.amount);
      const usdCents = arrondi(amount * 100);
      const rate = nombre(u.rate);
      const total = nombre(u.totalDzd);
      if (!(usdCents > 0) || usdCents > MAX_USD_CENTS) { ignorer('usdPurchases', u.id, 'montant_invalide'); return; }
      let taux = round2(rate);
      let totalDzd;
      if (rate > 0) {
        if (Math.abs(amount * rate - total) <= 1) totalDzd = arrondi(total);
        else { totalDzd = arrondi(amount * rate); avert('achat_total_corrige', 'usdPurchases', u.id, { totalDzd: total, recalcule: totalDzd }); }
      } else totalDzd = arrondi(total);
      if (!tauxValide(taux)) {
        if (!tauxAccepte(taux)) {
          const derive = total > 0 ? round2(total / amount) : 0;
          const retenu = tauxAccepte(derive) ? derive : (tauxAccepte(tauxBuy) ? round2(tauxBuy) : 255);
          avert('taux_impossible', 'usdPurchases', u.id, { taux: rate, retenu });
          taux = retenu;
          if (!(totalDzd > 0)) totalDzd = arrondi(amount * taux);
        } else avert('taux_impossible', 'usdPurchases', u.id, { taux: rate });
      }
      if (!(totalDzd > 0) || totalDzd > MAX_DZD) { ignorer('usdPurchases', u.id, 'montant_invalide'); return; }
      const date = jourDoc(u, 'usdPurchases');
      ajouter('achatsUsd', {
        id: u.id, date, usdCents, taux, totalDzd, caisseDzd: u.dzdAccount === 'baridimob' ? 'baridimob' : 'liquide',
        fournisseur: txt(u.source, 60), ...meta(u, date),
      }, 'usdPurchases', u.id);
    });
  }

  // ----------------------------------------------------------------- paie
  const avancesParId = new Map();
  for (const a of base.advances ?? []) {
    proteger('advances', a, () => {
      const employeId = employeAncien(a.employeeId, correspondance) ?? (idSur(String(a.employeeId ?? '')) ? String(a.employeeId) : null);
      const montantDzd = arrondi(nombre(a.amount));
      if (!employeId) { avert('executant_inconnu', 'advances', a.id, {}); return; }
      if (!(montantDzd > 0) || montantDzd > MAX_DZD) { ignorer('advances', a.id, 'montant_invalide'); return; }
      const debut = moisValide(a.startMonth) ?? (jourValide(a.date)?.slice(0, 7)) ?? today.slice(0, 7);
      const mois = borne(Math.trunc(nombre(a.months)) || 1, 1, 24);
      if (ajouter('avancesSalaire', { id: a.id, employeId, montantDzd, mois, debut, actif: true, ...meta(a.ts ? { createdAt: a.ts } : a, null) }, 'advances', a.id)) {
        avancesParId.set(a.id, debut);
      }
    });
  }
  for (const p of base.employeePayments ?? []) {
    proteger('employeePayments', p, () => {
      if (!p.paid) { ignorer('employeePayments', p.id, 'paie_planifiee'); return; }
      const montantDzd = arrondi(nombre(p.amount));
      if (!(montantDzd > 0) || montantDzd > MAX_DZD) { ignorer('employeePayments', p.id, 'montant_invalide'); return; }
      const date = jourDoc(p, 'employeePayments');
      const employeId = employeAncien(p.employeeId, correspondance) ?? (idSur(String(p.employeeId ?? '')) ? String(p.employeeId) : null);
      const type = String(p.type ?? 'salaire').toLowerCase();
      let categorie = ['salaire', 'acompte', 'prime'].includes(type) ? type : (p.type === undefined || p.type === null || p.type === '' ? 'salaire' : 'autre');
      let avanceId = null;
      const m = /avance\s+(adv-[A-Za-z0-9_-]+)/i.exec(String(p.note ?? ''));
      if (m && idSur(m[1])) { categorie = 'avance_salaire'; avanceId = m[1]; }
      let periode = moisValide(p.period) ?? date.slice(0, 7);
      if (avanceId && avancesParId.has(avanceId)) periode = avancesParId.get(avanceId);
      if (!employeId && ['salaire', 'acompte', 'prime', 'avance_salaire'].includes(categorie)) {
        avert('executant_inconnu', 'employeePayments', p.id, { categorie });
        categorie = 'autre';
        avanceId = null;
      }
      const caisse = p.caisse ?? caisseDepuisMoyen(p.method);
      const cents = caisse === 'usdt' ? montantUsdt(montantDzd, p) : 0;
      ajouter('depenses', {
        id: p.id, date, categorie, libelle: txt(p.description, 80) || (categorie === 'autre' ? 'Frais salarié' : 'Paie'),
        caisse: caisse === 'usdt' && cents <= 0 ? 'liquide' : caisse, montantDzd, montantUsdCents: caisse === 'usdt' && cents > 0 ? cents : 0,
        employeId, periode: employeId ? periode : null, chargeFixeId: null,
        avanceId: avanceId && C.avancesSalaire.has(avanceId) ? avanceId : null,
        note: txt(p.note, 300), ...meta(p.paidAt ? { createdAt: p.paidAt } : p, date),
      }, 'employeePayments', p.id);
      if (avanceId && !C.avancesSalaire.has(avanceId) && categorie === 'avance_salaire') {
        // avance introuvable : on garde la catégorie (rattachée à l'employé) sans lien
        avert('executant_inconnu', 'employeePayments', p.id, { avanceIntrouvable: avanceId });
      }
    });
  }
  const absenceMeta = estObjet(base.ext?.absenceMeta) ? base.ext.absenceMeta : {};
  for (const a of base.absences ?? []) {
    proteger('absences', a, () => {
      const employeId = employeAncien(a.employeeId, correspondance) ?? (idSur(String(a.employeeId ?? '')) ? String(a.employeeId) : null);
      const date = jourValide(a.date) ?? (msValide(a.time) ? jourDe(msValide(a.time)) : null);
      if (!employeId || !date) { ignorer('absences', a.id, 'illisible'); return; }
      ajouter('absences', {
        id: `${employeId}_${date}`, employeId, date, justifiee: estObjet(absenceMeta[a.id]) && absenceMeta[a.id].justified === true,
        motif: txt(a.motif ?? a.reason ?? '', 200), ...meta(a, date),
      }, 'absences', a.id);
    });
  }

  // ----------------------------------------------------------------- alignement des soldes (§10.5)
  const delta = new Map();
  const ajouterDelta = (id, v) => delta.set(id, (delta.get(id) ?? 0) + v);
  for (const o of C.operations.values()) if (o.statut !== 'probleme' && !attenteOps.has(o.id)) ajouterDelta(o.clientId, o.prixDzd);
  for (const v of C.ventes.values()) if (!resteVentes.has(v.id)) ajouterDelta(v.clientId, v.prixDzd);   // la dette studio créée reste une vraie dette
  for (const e of C.encaissements.values()) ajouterDelta(e.clientId, -e.montantDzd);
  for (const c of C.clients.values()) {
    c.soldeOuvertureDzd = c.soldeDzd - (delta.get(c.id) ?? 0) + 0;
    const ecartArrondi = (unpaidExact.get(c.id) ?? 0) - c.soldeDzd;
    const cumul = arrondisClients.get(c.id) ?? 0;
    if (Math.abs(ecartArrondi) > 0.5 || Math.abs(cumul) > 0.5) {
      avert('montant_arrondi', 'clients', c.id, { ecartUnpaid: round2(ecartArrondi), ecartLignes: round2(cumul) });
    }
    // dettes que l'ancien solde ne contenait pas : reste studio (D20) et commandes « à faire » impayées
    const ajout = (resteParClient.get(c.id) ?? 0) + (attenteParClient.get(c.id) ?? 0);
    if (ajout) {
      c.soldeDzd += ajout;
      if (c.soldeDzd > 0 && !c.detteDepuis) c.detteDepuis = attenteDepuis.get(c.id) ?? today;
    }
  }

  // ----------------------------------------------------------------- écarts de l'ancien CRM (information)
  const dettesAnciennes = anciennesDettes(base);
  const ecartsAnciens = [];
  for (const c of base.clients ?? []) {
    if (!C.clients.has(c.id)) continue;
    const unpaid = nombre(c.unpaid);
    const recalcule = round2(dettesAnciennes.get(String(c.id)) ?? 0);
    if (Math.abs(unpaid - recalcule) > 1) ecartsAnciens.push({ clientId: c.id, nom: C.clients.get(c.id).nom, unpaid: round2(unpaid), recalcule });
  }
  ecartsAnciens.sort((a, b) => Math.abs(b.unpaid - b.recalcule) - Math.abs(a.unpaid - a.recalcule));

  // ----------------------------------------------------------------- doublons de clients (proposés, jamais fusionnés)
  const doublonsClients = [];
  const vus = new Set();
  const grouper = (cle, raison) => {
    const groupes = new Map();
    for (const c of C.clients.values()) {
      if (c.id === ID_CLIENT_INCONNU || c.id === ID_CLIENT_COMPTOIR) continue;
      const k = cle(c);
      if (!k) continue;
      if (!groupes.has(k)) groupes.set(k, []);
      groupes.get(k).push(c.id);
    }
    for (const ids of groupes.values()) {
      for (let i = 1; i < ids.length && doublonsClients.length < 1000; i++) {
        const paire = [ids[0], ids[i]];
        const k = paire.join('|');
        if (vus.has(k)) continue;
        vus.add(k);
        doublonsClients.push({ ids: paire, raison });
      }
    }
  };
  grouper((c) => c.telKey, 'meme_telephone');
  grouper((c) => c.nomRecherche, 'meme_nom');

  // ----------------------------------------------------------------- réglages
  const reglages = {};
  const tb = nombre(gc?.rates?.buy);
  const ts = nombre(gc?.rates?.sell);
  const tu = nombre(gc?.redotpay?.rate);
  if (tauxValide(tb)) reglages.tauxAchat = round2(tb);
  if (tauxValide(ts)) reglages.tauxVente = round2(ts);
  if (tauxValide(tu)) reglages.tauxUsdt = round2(tu);
  const pr = estObjet(base.ext?.primeRules) ? base.ext.primeRules : {};
  const team = estObjet(base.ext?.team) ? base.ext.team : {};
  const bareme = baremeValide(pr.mode !== 'classic' ? pr.scale : null) ?? baremeValide(team.scale);
  if (bareme) {
    const pctMin = borne(arrondi(pr.minPct === undefined || pr.minPct === '' ? DEFAUTS_REGLAGES.primes.pctMin : nombre(pr.minPct)), 0, 100);
    const pctMax = borne(arrondi(pr.maxPct === undefined || pr.maxPct === '' ? DEFAUTS_REGLAGES.primes.pctMax : nombre(pr.maxPct)), pctMin, 100);
    reglages.primes = { bareme, pctMin, pctMax };
  }

  // ----------------------------------------------------------------- sortie
  const collections = {};
  for (const [nom, m] of Object.entries(C)) collections[nom] = [...m.values()];
  const totaux = { detteTotaleDzd: 0, avancesTotalesDzd: 0, nbClientsEnDette: 0 };
  for (const c of collections.clients) {
    if (c.soldeDzd > 0) { totaux.detteTotaleDzd += c.soldeDzd; totaux.nbClientsEnDette += 1; } else totaux.avancesTotalesDzd += -c.soldeDzd;
  }
  const aImporter = {};
  for (const [nom, l] of Object.entries(collections)) aImporter[nom] = l.length;

  const studio = {
    depuis: departStudio, argentIds, lignesLues, reglagesLus: !!reglStudio,
    resteParClient: Object.fromEntries(resteParClient),
  };
  const rapportStudio = {
    depuis: departStudio, detteStudio: detteStudio === true, chevauchements, terminesNonSoldes, detteCreeeDzd, historique,
    comparaison: comparaisonStudio(base, { collections, rapport: { ignores }, studio }),
  };
  return {
    collections,
    reglages,
    studio,
    attenteParClient: Object.fromEntries(attenteParClient),
    rapport: { aImporter, ignores, avertissements, doublonsClients, ecartsAnciens, totaux, studio: rapportStudio, commandesEnAttente },
  };
}

/** Barème de primes en points de l'ancien CRM → barème du nouveau, ou null s'il n'est pas valide. */
export function baremeValide(scale) {
  if (!Array.isArray(scale) || scale.length < 1 || scale.length > 4) return null;
  const l = scale.filter(estObjet).map((r) => ({ min: nombre(r.min), primeDzd: nombre(r.bonus ?? r.primeDzd) }));
  if (l.length !== scale.length) return null;
  l.sort((a, b) => a.min - b.min);
  for (let i = 0; i < l.length; i++) {
    const r = l[i];
    if (!Number.isInteger(r.min) || r.min <= 0 || r.min > 5000) return null; // > 5000 : barème en DA (mode classique)
    if (!(r.primeDzd >= 0) || r.primeDzd > MAX_DZD) return null;
    if (i > 0 && r.min <= l[i - 1].min) return null;
    r.primeDzd = arrondi(r.primeDzd);
  }
  return l;
}

// Exporté pour les tests : ids des paiements de paie liés (réutilise la règle de l'ancien calcul).
export { idsPaieLiee };
