// =============================================================================
// src/core/par-page.js — « Suivi par page » (D45, §38). Module PUR : entiers, aucune horloge, aucun accès réseau.
//
// Pour un client à plusieurs pages (`client.pages`, D38) : voir PAR PAGE ce qu'elle dépense et paie. VUE INTERNE : les centimes
// de dollar ne servent qu'à cet écran ; aucun texte destiné au client (WhatsApp, résultats, tracking) ne lit ce module.
//
// Données (toutes OPTIONNELLES, rien n'est jamais réécrit sur l'historique) :
//   operations / sponsorsOuverts : `pageId` (texte ≤ 64, l'identifiant d'une page de `client.pages`) ; absent = « sans page ».
//   encaissements                : `pageId` facultatif ; absent = « non affecté ».
//
// Règles de calcul (une seule règle de rattachement au mois par type de sponsor, celles qui existent déjà) :
//   - Sponsor fermé (date fixe) : même règle que core/resultat.js — statut lancé / vérifié / terminé et `jourExecution` dans le
//     mois. DA = `prixDzd`, USD = `budgetUsdCents`, valeurs RÉELLES de l'opération, jamais recalculées.
//   - Sponsor ouvert : une ligne par jour (D20) rattachée au mois de son `jour` ; DA = `dzd`, USD = `usdCents` de la ligne
//     (réels, estimés ou confirmés). Les opérations récapitulatives `ope_so_…` sont IGNORÉES (les lignes comptent déjà).
//   - Dû d'un sponsor (tous mois) : règle de core/debts.js — opérations hors `probleme`, lignes des sponsors non annulés.
//     Ni les ventes studio ni le solde d'ouverture ne sont rattachés à une page.
//   - Reste dû d'une page = dû de ses sponsors − encaissements AFFECTÉS à la page − part répartie des encaissements non affectés.
//   - Encaissements non affectés (sans `pageId`, ou page absente de la fiche) : répartis EN LECTURE SEULE au prorata de ce qui
//     reste dû par page (après les encaissements affectés), plus grands restes ; jamais plus que le reste dû (l'excédent est
//     signalé « non réparti »). Rien n'est écrit.
// Une page de la fiche = entrée de `client.pages` ; `pageId` retrouvé sans tenir compte de la casse. Deux pages de plateformes
// différentes qui auraient le même identifiant sont indiscernables dans un sponsor : la première de la liste est retenue.
// =============================================================================
import { entier } from './money.js';
import { STATUTS_REALISES } from './constants.js';
import { clePage, normaliserPage, PLATEFORMES_PAGE } from './client-pages.js';

export const MAX_PAGE_ID = 64;
export const SANS_PAGE = 'sans_page';

const liste = (v) => (Array.isArray(v) ? v : []);
const estRecap = (op) => typeof op?.id === 'string' && /^ope_so_/.test(op.id);

/** Identifiant de page nettoyé : trim, espaces réduits ; tout ce qui n'est pas du texte devient ''. */
export function normaliserPageId(v) {
  return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '';
}

/** Champ à écrire à la CRÉATION : {} si vide (le champ n'existe pas), {pageId} sinon. */
export function champPageId(v) {
  const p = normaliserPageId(v);
  return p ? { pageId: p } : {};
}

const cle = (v) => normaliserPageId(v).toLowerCase();

/** Pages valides de la fiche du client (entrées bien formées, sans doublon plateforme + identifiant), dans l'ordre de la fiche. */
export function pagesDe(client) {
  const vues = new Set();
  const r = [];
  for (const brute of liste(client?.pages)) {
    const p = normaliserPage(brute);
    if (!p.pageId || !PLATEFORMES_PAGE.includes(p.plateforme)) continue;
    const k = clePage(p);
    if (vues.has(k)) continue;
    vues.add(k);
    r.push({ pageId: p.pageId, plateforme: p.plateforme, nom: p.nom || p.pageId, principale: p.principale === true });
  }
  return r;
}

/** La page de la fiche désignée par `pageId` (casse et espaces ignorés), sinon null. */
export function pageDe(client, pageId) {
  const k = cle(pageId);
  if (!k) return null;
  return pagesDe(client).find((p) => p.pageId.toLowerCase() === k) ?? null;
}

/** Le formulaire exige une page dès que le client en a deux ou plus. */
export const pageObligatoire = (client) => pagesDe(client).length >= 2;
/** Client à UNE seule page : elle est posée automatiquement. Sinon null. */
export function pageParDefaut(client) {
  const l = pagesDe(client);
  return l.length === 1 ? l[0].pageId : null;
}
/** « Nom (plateforme) » — texte brut ; l'appelant le traduit si besoin. */
export const libellePage = (p) => `${p?.nom ?? ''} (${p?.plateforme ?? ''})`;

/**
 * Valide la page choisie pour un sponsor (création). Garanti par l'APPLICATION (les règles Firestore ne savent pas lire la liste
 * des pages du client) : la page appartient à `client.pages` ; obligatoire si le client a ≥ 2 pages, sauf `facultatif`
 * (proposition de l'assistante, ancien historique : « sans page » toléré, rattachable ensuite).
 * → { ok, erreurs: [{ champ: 'pageId', code: 'requis' | 'trop_long' | 'valeur_inconnue' }] }
 */
export function validerPageSponsor(client, pageId, { facultatif = false } = {}) {
  const erreur = (code) => ({ ok: false, erreurs: [{ champ: 'pageId', code }] });
  if (pageId === undefined || pageId === null || pageId === '') {
    return pageObligatoire(client) && !facultatif ? erreur('requis') : { ok: true, erreurs: [] };
  }
  if (typeof pageId !== 'string') return erreur('valeur_inconnue');
  const p = normaliserPageId(pageId);
  if (p === '') return pageObligatoire(client) && !facultatif ? erreur('requis') : { ok: true, erreurs: [] };
  if (p.length > MAX_PAGE_ID) return erreur('trop_long');
  return pageDe(client, p) ? { ok: true, erreurs: [] } : erreur('valeur_inconnue');
}

/**
 * Répartit `montant` au prorata de `poids` (entiers ≥ 0 ; un poids négatif ou illisible compte 0), plus grands restes.
 * Jamais plus que le poids total : l'excédent est renvoyé dans `nonReparti`. Arithmétique BigInt pour le produit.
 * → { parts: number[], nonReparti }
 */
export function repartirProrata(montant, poids) {
  const w = liste(poids).map((x) => Math.max(0, entier(x)));
  const m = Math.max(0, entier(montant));
  const parts = w.map(() => 0);
  const total = w.reduce((a, b) => a + b, 0);
  if (m === 0 || total === 0) return { parts, nonReparti: m };
  const a = Math.min(m, total);
  const A = BigInt(a);
  const W = BigInt(total);
  const restes = [];
  let somme = 0;
  w.forEach((x, i) => {
    const produit = A * BigInt(x);
    parts[i] = Number(produit / W);
    restes.push({ i, r: produit % W });
    somme += parts[i];
  });
  restes.sort((p, q) => (p.r > q.r ? -1 : p.r < q.r ? 1 : p.i - q.i));
  for (let k = 0; k < a - somme; k += 1) parts[restes[k].i] += 1;
  return { parts, nonReparti: m - a };
}

const vide = (extra = {}) => ({
  nbSponsors: 0, depenseDzd: 0, depenseUsdCents: 0, duDzd: 0, payeAffecteDzd: 0, payeAffecteMoisDzd: 0,
  partRepartieDzd: 0, partRepartieMoisDzd: 0, payeMoisDzd: 0, resteDuDzd: 0, ...extra,
});

/**
 * Chiffres par page d'UN client pour un mois ('AAAA-MM').
 * Entrées : `client` (avec `pages`), `operations`, `sponsorsOuverts`, `lignes` (lignesSponsorOuvert), `encaissements`,
 * `mois`. Les documents d'un autre client sont ignorés. Les entrées ne sont jamais modifiées.
 * → { mois, aDesPages, cartes: [une par page de la fiche], sansPage, total, nonAffecte }
 *   carte : { pageId, plateforme, nom, principale, nbSponsors, depenseDzd, depenseUsdCents, duDzd, payeAffecteDzd,
 *             partRepartieDzd, payeMoisDzd, resteDuDzd, … }
 */
export function calculerParPage({ client = null, operations = [], sponsorsOuverts = [], lignes = [], encaissements = [], mois = '' } = {}) {
  const pages = pagesDe(client);
  const seau = new Map();                       // clé de page (minuscule) ou SANS_PAGE → compteurs
  for (const p of pages) seau.set(p.pageId.toLowerCase(), vide({ ...p }));
  const sans = vide({ pageId: null, plateforme: null, nom: null, principale: false, sansPage: true });
  const clientId = client?.id;
  const deCeClient = (x) => !!x && (clientId === undefined || x.clientId === clientId);
  const seauDe = (pageId) => seau.get(cle(pageId)) ?? sans;
  const dansMois = (jour) => typeof jour === 'string' && mois !== '' && jour.slice(0, 7) === mois;
  const sponsorsDuMois = new Map();             // seau → ensemble de sponsors ayant dépensé dans le mois

  const compter = (s, id) => {
    let e = sponsorsDuMois.get(s);
    if (!e) { e = new Set(); sponsorsDuMois.set(s, e); }
    e.add(id);
  };

  // -- Sponsors fermés (date fixe)
  for (const o of liste(operations)) {
    if (!deCeClient(o) || estRecap(o)) continue;
    const s = seauDe(o.pageId);
    if (o.statut !== 'probleme') s.duDzd += entier(o.prixDzd);
    if (STATUTS_REALISES.includes(o.statut) && dansMois(o.jourExecution)) {
      s.depenseDzd += entier(o.prixDzd);
      s.depenseUsdCents += entier(o.budgetUsdCents);
      compter(s, `op:${o.id}`);
    }
  }
  // -- Sponsors ouverts : la page vient du sponsor, les montants des lignes (jamais recalculés)
  const sponsors = new Map(liste(sponsorsOuverts).filter((x) => x && typeof x.id === 'string').map((x) => [x.id, x]));
  for (const l of liste(lignes)) {
    if (!deCeClient(l)) continue;
    const sp = sponsors.get(l.sponsorId);
    if (sp?.statut === 'annule') continue;
    const s = seauDe(sp?.pageId);
    s.duDzd += entier(l.dzd);
    if (dansMois(l.jour)) {
      s.depenseDzd += entier(l.dzd);
      s.depenseUsdCents += entier(l.usdCents);
      compter(s, `so:${l.sponsorId}`);
    }
  }
  for (const [s, ens] of sponsorsDuMois) s.nbSponsors = ens.size;

  // -- Encaissements : affectés à une page de la fiche, sinon « non affectés »
  let poolTotal = 0;
  let poolMois = 0;
  for (const e of liste(encaissements)) {
    if (!deCeClient(e)) continue;
    const m = entier(e.montantDzd);
    const s = seau.get(cle(e.pageId));
    if (s) {
      s.payeAffecteDzd += m;
      if (dansMois(e.date)) s.payeAffecteMoisDzd += m;
    } else {
      poolTotal += m;
      if (dansMois(e.date)) poolMois += m;
    }
  }

  // -- Répartition en lecture seule de la part non affectée (poids = reste dû après les encaissements affectés)
  const tous = [...seau.values(), sans];
  const poids = tous.map((s) => s.duDzd - s.payeAffecteDzd);
  const global = repartirProrata(poolTotal, poids);
  const duMois = repartirProrata(poolMois, poids);
  tous.forEach((s, i) => {
    s.partRepartieDzd = global.parts[i];
    s.partRepartieMoisDzd = duMois.parts[i];
    s.payeMoisDzd = s.payeAffecteMoisDzd + s.partRepartieMoisDzd;
    s.resteDuDzd = s.duDzd - s.payeAffecteDzd - s.partRepartieDzd;
  });

  const total = vide({ pageId: null, plateforme: null, nom: null, principale: false, total: true });
  for (const s of tous) for (const k of Object.keys(total)) if (typeof total[k] === 'number') total[k] += s[k];
  const repartiDzd = global.parts.reduce((a, b) => a + b, 0);
  return {
    mois, aDesPages: pages.length > 0, cartes: [...seau.values()], sansPage: sans, total,
    nonAffecte: { totalDzd: poolTotal, moisDzd: poolMois, repartiDzd, nonRepartiDzd: global.nonReparti },
  };
}
