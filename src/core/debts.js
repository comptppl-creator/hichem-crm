// Soldes clients, dettes, relances, historique client (docs/ARCHITECTURE.md §6.1, §7.7).
// Logique pure : aucune horloge, aucun DOM, aucun Firebase. Les arguments ne sont jamais modifiés.

import { ErreurMetier } from './erreurs.js';
import { entier, formatDzd } from './money.js';
import { estJour, joursEntre } from './dates.js';
import { remplir, noteAffichable } from './text.js';
import { DEFAUTS_REGLAGES } from './constants.js';
import { deltaSolde } from './remboursements.js';

const liste = (v) => (Array.isArray(v) ? v : []);

/**
 * Une opération compte dans la dette tant qu'elle n'est pas en `probleme` (§6.1). Exception : commande « à faire » impayée
 * reprise de l'ancien CRM (`ancien.aFacturer`), qui n'est facturée qu'à son lancement, comme dans l'ancien.
 */
export function compteDansDette(op) {
  return op.statut !== 'probleme' && !(op.statut === 'en_attente' && op.ancien?.aFacturer === true);
}

function cmpTexte(a, b) {
  const x = a === null || a === undefined ? '' : String(a);
  const y = b === null || b === undefined ? '' : String(b);
  return x < y ? -1 : x > y ? 1 : 0;
}

/**
 * solde = soldeOuvertureDzd + Σ prix des opérations (statut ≠ probleme) + Σ prix des ventes
 *       + Σ dzd des lignes de sponsors ouverts NON clôturés (D20) − Σ montantDzd des encaissements.
 * Filtre lui-même sur `clientId === client.id`. Un montant qui n'est pas un entier sûr compte pour 0.
 * `lignesOuvertes` (facultatif) est DÉJÀ filtré par core/sponsors-ouverts.lignesEnDette (debts ne connaît pas les sponsors).
 * D51 : `remboursements` (facultatif) = avances rendues au client : + montant (remboursement) ou − montant (annulation).
 */
export function soldeClient(client, operations, ventes, encaissements, lignesOuvertes = [], remboursements = []) {
  if (!client) return 0;
  const id = client.id;
  let s = entier(client.soldeOuvertureDzd);
  for (const o of liste(operations)) {
    if (o && o.clientId === id && compteDansDette(o)) s += entier(o.prixDzd);
  }
  for (const v of liste(ventes)) {
    if (v && v.clientId === id) s += entier(v.prixDzd);
  }
  for (const l of liste(lignesOuvertes)) {
    if (l && l.clientId === id) s += entier(l.dzd);
  }
  for (const e of liste(encaissements)) {
    if (e && e.clientId === id) s -= entier(e.montantDzd);
  }
  for (const r of liste(remboursements)) {
    if (r && r.clientId === id) s += deltaSolde(r);
  }
  return s;
}

/** Même calcul pour tous les clients, en un seul passage (O(n)). */
export function soldesClients(clients, operations, ventes, encaissements, lignesOuvertes = [], remboursements = []) {
  const m = new Map();
  for (const c of liste(clients)) {
    if (c && c.id !== undefined && c.id !== null) m.set(c.id, entier(c.soldeOuvertureDzd));
  }
  const ajouter = (id, d) => {
    if (m.has(id)) m.set(id, m.get(id) + d);
  };
  for (const o of liste(operations)) {
    if (o && compteDansDette(o)) ajouter(o.clientId, entier(o.prixDzd));
  }
  for (const v of liste(ventes)) {
    if (v) ajouter(v.clientId, entier(v.prixDzd));
  }
  for (const l of liste(lignesOuvertes)) {
    if (l) ajouter(l.clientId, entier(l.dzd));
  }
  for (const e of liste(encaissements)) {
    if (e) ajouter(e.clientId, -entier(e.montantDzd));
  }
  for (const r of liste(remboursements)) {
    if (r) ajouter(r.clientId, deltaSolde(r));
  }
  return m;
}

/**
 * Nouveau cache de solde après une variation `deltaDzd` (fonction de construction : lève).
 * Règle `detteDepuis` (§6.1) : ≤ 0 → > 0 : today ; ≤ 0 après : null ; sinon inchangée
 * (une dette sans date de début reçoit today, pour ne jamais rester sans ancienneté).
 */
export function nouveauSolde(client, deltaDzd, today) {
  if (!Number.isSafeInteger(deltaDzd)) throw new ErreurMetier('montant_invalide', { champ: 'deltaDzd' });
  if (!estJour(today)) throw new ErreurMetier('date_invalide', { champ: 'today' });
  const avant = entier(client?.soldeDzd);
  const apres = avant + deltaDzd;
  if (!Number.isSafeInteger(apres)) throw new ErreurMetier('trop_grand', { champ: 'soldeDzd' });
  let detteDepuis;
  if (apres <= 0) detteDepuis = null;
  else if (avant <= 0) detteDepuis = today;
  else detteDepuis = estJour(client?.detteDepuis) ? client.detteDepuis : today;
  return { soldeDzd: apres, detteDepuis };
}

/**
 * Clients dont le cache stocké diffère du recalcul. `ecart = stocke − recalcule`.
 * Un cache qui n'est pas un entier sûr est toujours signalé (il vaut 0 dans `stocke`).
 * Tri par |ecart| décroissant, puis clientId.
 */
export function ecartsSoldes(clients, soldes) {
  const r = [];
  const m = soldes instanceof Map ? soldes : new Map();
  for (const c of liste(clients)) {
    if (!c) continue;
    const recalcule = m.has(c.id) ? entier(m.get(c.id)) : entier(c.soldeOuvertureDzd);
    const stocke = entier(c.soldeDzd);
    if (stocke !== recalcule || !Number.isSafeInteger(c.soldeDzd)) {
      r.push({ clientId: c.id, stocke, recalcule, ecart: stocke - recalcule });
    }
  }
  r.sort((a, b) => Math.abs(b.ecart) - Math.abs(a.ecart) || cmpTexte(a.clientId, b.clientId));
  return r;
}

/** Σ max(0, soldeDzd) des clients non archivés. */
export function resteAEncaisser(clients) {
  let s = 0;
  for (const c of liste(clients)) {
    if (c && !c.archive) s += Math.max(0, entier(c.soldeDzd));
  }
  return s;
}

/** max(0, joursEntre(detteDepuis, today)) ; null s'il n'y a pas de dette (solde ≤ 0 ou date absente). */
export function ancienneteJours(client, today) {
  if (!client || entier(client.soldeDzd) <= 0) return null;
  if (!estJour(client.detteDepuis) || !estJour(today)) return null;
  return Math.max(0, joursEntre(client.detteDepuis, today));
}

/** 0–7 douce, 8–30 ferme, > 30 urgente. */
export function tranche(jours) {
  const j = Number.isFinite(jours) ? jours : 0;
  if (j <= 7) return 'douce';
  if (j <= 30) return 'ferme';
  return 'urgente';
}

function promesseValide(client) {
  return !!(client && client.promesse && estJour(client.promesse.date));
}

function ecartValide(ecartJours) {
  return Number.isFinite(ecartJours) ? ecartJours : DEFAUTS_REGLAGES.relanceEcartJours;
}

export function estARelancer(client, today, ecartJours) {
  if (!client || client.archive) return false;
  if (entier(client.soldeDzd) <= 0) return false;
  if (!estJour(today)) return false;
  if (promesseValide(client) && client.promesse.date >= today) return false; // promesse en cours
  if (estJour(client.derniereRelance)) {
    if (joursEntre(client.derniereRelance, today) < ecartValide(ecartJours)) return false;
  }
  return true;
}

export function clientsARelancer(clients, today, ecartJours) {
  const r = [];
  for (const c of liste(clients)) {
    if (!estARelancer(c, today, ecartJours)) continue;
    const soldeDzd = entier(c.soldeDzd);
    const jours = ancienneteJours(c, today);
    const plafond = entier(c.creditMaxDzd);
    r.push({
      client: c,
      soldeDzd,
      jours,
      tranche: tranche(jours ?? 0),
      promesseDepassee: promesseValide(c) && c.promesse.date < today,
      plafondDepasse: plafond > 0 && soldeDzd > plafond,
    });
  }
  r.sort((a, b) => b.soldeDzd - a.soldeDzd
    || String(a.client.nom ?? '').localeCompare(String(b.client.nom ?? ''), 'fr')
    || cmpTexte(a.client.id, b.client.id));
  return r;
}

/**
 * Contrôle avant un encaissement (fonction de contrôle d'une saisie : lève sur un montant
 * non entier ou ≤ 0). `avanceDzd` = part du paiement qui dépasse la dette.
 */
export function controleEncaissement(client, montantDzd) {
  if (!Number.isSafeInteger(montantDzd)) throw new ErreurMetier('montant_invalide', { champ: 'montantDzd' });
  if (montantDzd <= 0) throw new ErreurMetier('positif_attendu', { champ: 'montantDzd' });
  const solde = entier(client?.soldeDzd);
  const confirmations = [];
  if (solde <= 0) confirmations.push('avance');
  else if (montantDzd > solde) confirmations.push('depasse_dette');
  return { confirmations, avanceDzd: Math.max(0, montantDzd - Math.max(0, solde)) };
}

/**
 * Doublon d'encaissement (décision D4) : même client, même montant, même caisse, enregistré
 * il y a moins de `doublonMinutes`. Avertissement à confirmer, jamais un blocage.
 * Renvoie `{encaissementId, minutes, n}` (le plus récent) ou null.
 */
export function doublonEncaissement(saisie, encaissements, { now, doublonMinutes } = {}) {
  const s = saisie ?? {};
  if (!Number.isSafeInteger(now) || s.clientId === undefined || s.clientId === null) return null;
  const fen = Number.isFinite(doublonMinutes) ? doublonMinutes : DEFAUTS_REGLAGES.doublonMinutes;
  const limite = now - fen * 60_000;
  const montant = entier(s.montantDzd);
  const trouves = liste(encaissements).filter((e) => e && e.clientId === s.clientId
    && Number.isSafeInteger(e.montantDzd) && e.montantDzd === montant && e.caisse === s.caisse
    && Number.isSafeInteger(e.createdAt) && e.createdAt >= limite);
  if (trouves.length === 0) return null;
  const recent = trouves.reduce((a, b) => (b.createdAt > a.createdAt ? b : a));
  return {
    encaissementId: recent.id ?? null,
    minutes: Math.max(0, Math.round((now - recent.createdAt) / 60_000)),
    n: trouves.length,
  };
}

/**
 * Relevé du client : ouverture, opérations (débit, 0 si probleme), ventes (débit),
 * encaissements (crédit), et UNE ligne par sponsor ouvert non clôturé (débit = Σ dzd de ses lignes, date = dernier
 * jour facturé, type 'sponsor_ouvert', champs du/au/n/nbEstimes/usdCents pour l'affichage). Tri date, ts (createdAt), id ;
 * solde cumulé. `lignesOuvertes` : déjà filtré par lignesEnDette.
 */
/**
 * Une ligne d'historique pour un document d'une des trois collections (« operations », « ventes », « encaissements ») :
 * {date, ts, type, ref, libelle, debitDzd, creditDzd, statut?}. Même forme que les lignes de historiqueClient (sans solde).
 */
export function ligneHistorique(x, col) {
  if (!x || typeof x !== 'object') return null;
  const base = { date: typeof x.date === 'string' ? x.date : '', ts: entier(x.createdAt) };
  if (col === 'operations') {
    return { ...base, type: 'operation', ref: { col, id: x.id }, libelle: x.libelle ?? '',
      debitDzd: compteDansDette(x) ? entier(x.prixDzd) : 0, creditDzd: 0, statut: x.statut };
  }
  if (col === 'ventes') {
    return { ...base, type: 'vente', ref: { col, id: x.id }, libelle: x.libelle ?? '', debitDzd: entier(x.prixDzd), creditDzd: 0 };
  }
  if (col === 'remboursements') {
    const delta = deltaSolde(x);
    return { ...base, type: x.type === 'annulation' ? 'remboursement_annule' : 'remboursement', ref: { col, id: x.id },
      libelle: x.motif ?? '', debitDzd: delta > 0 ? delta : 0, creditDzd: delta < 0 ? -delta : 0, caisse: x.caisse ?? null };
  }
  if (col === 'encaissements') {
    return { ...base, type: 'encaissement', ref: { col, id: x.id }, libelle: noteAffichable(x.note), debitDzd: 0, creditDzd: entier(x.montantDzd) };
  }
  return null;
}

/**
 * Lignes du plus récent au plus ancien (pages déjà ouvertes) → même lignes avec `soldeDzd` = solde juste APRÈS la ligne,
 * calculé en remontant depuis le solde actuel du client (cache `soldeDzd`). Ainsi on n'a pas besoin de lire tout
 * l'historique pour afficher le solde cumulé des 7 premières lignes.
 */
export function soldesDepuisFin(lignesRecentes, soldeActuelDzd) {
  let solde = entier(soldeActuelDzd);
  return (Array.isArray(lignesRecentes) ? lignesRecentes : []).map((l) => {
    const r = { ...l, soldeDzd: solde };
    solde -= entier(l?.debitDzd) - entier(l?.creditDzd);
    return r;
  });
}

export function historiqueClient(client, operations, ventes, encaissements, lignesOuvertes = [], remboursements = []) {
  if (!client) return [];
  const id = client.id;
  const lignes = [];
  for (const [col, docs] of [['operations', operations], ['ventes', ventes], ['encaissements', encaissements]]) {
    for (const x of liste(docs)) {
      if (!x || x.clientId !== id) continue;
      lignes.push(ligneHistorique(x, col));
    }
  }
  for (const x of liste(remboursements)) {
    if (!x || x.clientId !== id || deltaSolde(x) === 0) continue;
    lignes.push(ligneHistorique(x, 'remboursements'));
  }
  const parSponsor = new Map();
  for (const l of liste(lignesOuvertes)) {
    if (!l || l.clientId !== id) continue;
    const x = parSponsor.get(l.sponsorId) ?? { dzd: 0, usdCents: 0, n: 0, nbEstimes: 0, du: null, au: null };
    x.dzd += entier(l.dzd);
    x.usdCents += entier(l.usdCents);
    x.n += 1;
    if (l.statut === 'estime') x.nbEstimes += 1;
    if (estJour(l.jour)) {
      if (x.du === null || l.jour < x.du) x.du = l.jour;
      if (x.au === null || l.jour > x.au) x.au = l.jour;
    }
    parSponsor.set(l.sponsorId, x);
  }
  for (const [sponsorId, x] of parSponsor) {
    lignes.push({
      date: x.au ?? '', ts: 0, type: 'sponsor_ouvert', ref: { col: 'sponsorsOuverts', id: sponsorId },
      libelle: '', debitDzd: x.dzd, creditDzd: 0, du: x.du, au: x.au, n: x.n, nbEstimes: x.nbEstimes, usdCents: x.usdCents,
    });
  }
  // Saisie « avec paiement » : la dette et son paiement ont la même date et le même instant → la dette d'abord,
  // sinon le reçu annonçait une avance alors que le client doit encore.
  lignes.sort((a, b) => cmpTexte(a.date, b.date) || a.ts - b.ts || (a.creditDzd > 0) - (b.creditDzd > 0) || cmpTexte(a.ref.id, b.ref.id));

  const ouv = entier(client.soldeOuvertureDzd);
  const r = [];
  let solde = 0;
  if (ouv !== 0) {
    solde = ouv;
    r.push({
      date: '', ts: 0, type: 'ouverture', ref: null, libelle: '',
      debitDzd: ouv > 0 ? ouv : 0, creditDzd: ouv < 0 ? -ouv : 0, soldeDzd: solde,
    });
  }
  for (const l of lignes) {
    solde += l.debitDzd - l.creditDzd;
    r.push({ ...l, soldeDzd: solde });
  }
  return r;
}

/** Message de relance : gabarit de la tranche, variables {client} {montant} {jours} {agence}. */
export function messageRelance(client, { today, nomEntreprise, gabarits } = {}) {
  const jours = ancienneteJours(client, today) ?? 0;
  const tr = tranche(jours);
  const g = gabarits && typeof gabarits === 'object' ? gabarits : {};
  const gabarit = g[tr] ?? g['relance.' + tr] ?? '';
  return remplir(gabarit, {
    client: client?.nom ?? '',
    montant: formatDzd(Math.max(0, entier(client?.soldeDzd))),
    jours: String(jours),
    agence: nomEntreprise ?? '',
  });
}
