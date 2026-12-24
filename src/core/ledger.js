// Caisses : lignes de mouvement, soldes, livre, flux, comptage (docs/ARCHITECTURE.md §6.2, §7.8).
// Logique pure. Les lignes de caisse sont arrondies une à une (chaque ligne est un mouvement réel).

import { ErreurMetier } from './erreurs.js';
import { entier, usdCentsVersDzd } from './money.js';
import { estJour, dansPeriode } from './dates.js';
import { CAISSES, CAISSES_DZD, STATUTS_REALISES } from './constants.js';

const liste = (v) => (Array.isArray(v) ? v : []);
const cmpTexte = (a, b) => {
  const x = a === null || a === undefined ? '' : String(a);
  const y = b === null || b === undefined ? '' : String(b);
  return x < y ? -1 : x > y ? 1 : 0;
};

/** Le document entre-t-il dans les caisses ? (pas importé, date valide, pas avant le verrou) */
function retenu(doc, jour, depuis) {
  // `ancien.aConsommer` : sponsoring importé pas encore fait (ou en problème) — ses dollars ne sont PAS dans l'ouverture.
  if (!doc || (doc.source === 'import' && doc.ancien?.aConsommer !== true)) return false;
  if (!estJour(jour)) return false;
  if (depuis && jour < depuis) return false;
  return true;
}

// LOT4 — une écriture inverse (`inverseDe`) porte des montants négatifs ; tout autre montant ≤ 0 reste ignoré.
const compte = (montant, doc) => montant > 0 || (montant < 0 && !!doc.inverseDe);
const valeur = (montant, doc) => (doc.inverseDe ? montant : Math.max(0, montant));

function valeurOperation(op) {
  try {
    return usdCentsVersDzd(entier(op.budgetUsdCents), op.tauxAchat);
  } catch {
    return 0; // taux illisible : calcul sans erreur (§2.5), la valeur DZD est inconnue
  }
}

/**
 * Lignes de caisse (table du §6.2). Exclut `source === 'import'`, les dates invalides
 * et les dates < depuis (OPE : `jourExecution`). Une ligne dont le montant n'est pas
 * un entier > 0 (ou une caisse hors liste) est ignorée : les règles l'interdisent à l'écriture.
 * Tri : date, ts, ref.id (tri stable : les deux lignes d'un achat ou d'un transfert restent dans l'ordre).
 */
export function lignesCaisse(
  { encaissements = [], depenses = [], achatsUsd = [], operations = [], mouvementsCaisse = [], remboursements = [] } = {},
  { depuis = null } = {},
) {
  const verrou = estJour(depuis) ? depuis : null;
  const L = [];
  const push = (l) => L.push(l);

  for (const e of liste(encaissements)) {
    if (!retenu(e, e?.date, verrou) || !CAISSES.includes(e.caisse)) continue;
    const montant = e.caisse === 'usdt' ? entier(e.montantUsdCents) : entier(e.montantDzd);
    if (!compte(montant, e)) continue;   // LOT4
    push({
      date: e.date, ts: entier(e.createdAt), caisse: e.caisse, entree: montant, sortie: 0,
      valeurDzd: valeur(entier(e.montantDzd), e), type: 'ENC',
      ref: { col: 'encaissements', id: e.id }, libelle: e.clientNom ?? '',
    });
  }

  for (const d of liste(depenses)) {
    if (!retenu(d, d?.date, verrou) || !CAISSES.includes(d.caisse)) continue;
    const montant = d.caisse === 'usdt' ? entier(d.montantUsdCents) : entier(d.montantDzd);
    if (!compte(montant, d)) continue;   // LOT4
    push({
      date: d.date, ts: entier(d.createdAt), caisse: d.caisse, entree: 0, sortie: montant,
      valeurDzd: valeur(entier(d.montantDzd), d), type: 'DEP',
      ref: { col: 'depenses', id: d.id }, libelle: d.libelle ?? '',
    });
  }

  for (const a of liste(achatsUsd)) {
    if (!retenu(a, a?.date, verrou) || !CAISSES_DZD.includes(a.caisseDzd)) continue;
    const total = entier(a.totalDzd);
    const cents = entier(a.usdCents);
    if (!compte(total, a) || !compte(cents, a)) continue;   // LOT4
    const base = { date: a.date, ts: entier(a.createdAt), type: 'ACH', valeurDzd: total,
      ref: { col: 'achatsUsd', id: a.id }, libelle: a.fournisseur ?? '' };
    push({ ...base, caisse: a.caisseDzd, entree: 0, sortie: total, ref: { ...base.ref } });
    push({ ...base, caisse: 'usdt', entree: cents, sortie: 0, ref: { ...base.ref } });
  }

  for (const o of liste(operations)) {
    if (!o || !o.stockUsd || !STATUTS_REALISES.includes(o.statut)) continue;
    if (!retenu(o, o.jourExecution, verrou)) continue;
    const budget = entier(o.budgetUsdCents);
    if (budget <= 0) continue;
    push({
      date: o.jourExecution, ts: entier(o.dateExecution), caisse: 'usdt', entree: 0, sortie: budget,
      valeurDzd: valeurOperation(o), type: 'OPE',
      ref: { col: 'operations', id: o.id }, libelle: o.libelle ?? '',
    });
  }

  for (const m of liste(mouvementsCaisse)) {
    if (!retenu(m, m?.date, verrou)) continue;
    const montant = entier(m.montant);
    const base = { date: m.date, ts: entier(m.createdAt), ref: { col: 'mouvementsCaisse', id: m.id },
      libelle: m.motif ?? '' };
    if (m.type === 'ajustement') {
      if (!CAISSES.includes(m.caisse) || montant === 0) continue;
      push({
        ...base, caisse: m.caisse, entree: montant > 0 ? montant : 0, sortie: montant < 0 ? -montant : 0,
        valeurDzd: m.caisse === 'usdt' ? 0 : Math.abs(montant), type: 'AJU',
      });
    } else if (m.type === 'transfert') {
      if (!CAISSES_DZD.includes(m.de) || !CAISSES_DZD.includes(m.vers) || m.de === m.vers) continue;
      if (montant <= 0) continue;
      push({ ...base, caisse: m.de, entree: 0, sortie: montant, valeurDzd: montant, type: 'TRF',
        ref: { ...base.ref } });
      push({ ...base, caisse: m.vers, entree: montant, sortie: 0, valeurDzd: montant, type: 'TRF',
        ref: { ...base.ref } });
    }
  }

  // D51 : avance rendue à un client (sortie de la caisse qui paie) ou son écriture inverse (entrée). Jamais en USDT.
  for (const r of liste(remboursements)) {
    if (!retenu(r, r?.date, verrou) || !CAISSES_DZD.includes(r.caisse)) continue;
    const montant = entier(r.montantDzd);
    if (montant <= 0 || (r.type !== 'remboursement' && r.type !== 'annulation')) continue;
    const sortie = r.type === 'remboursement';
    push({
      date: r.date, ts: entier(r.createdAt), caisse: r.caisse, entree: sortie ? 0 : montant, sortie: sortie ? montant : 0,
      valeurDzd: montant, type: 'RMB', ref: { col: 'remboursements', id: r.id }, libelle: r.clientNom ?? '',
    });
  }

  L.sort((a, b) => cmpTexte(a.date, b.date) || a.ts - b.ts || cmpTexte(a.ref.id, b.ref.id));
  return L;
}

/** settings.caisses → Soldes. */
export function ouvertureDepuisReglages(caisses) {
  const c = caisses && typeof caisses === 'object' ? caisses : {};
  return { liquide: entier(c.liquideDzd), baridimob: entier(c.baridimobDzd), usdt: entier(c.usdtCents) };
}

/** ouverture + Σ (entrée − sortie) par caisse. */
export function soldes(ouverture, lignes) {
  const o = ouverture && typeof ouverture === 'object' ? ouverture : {};
  const s = { liquide: entier(o.liquide), baridimob: entier(o.baridimob), usdt: entier(o.usdt) };
  for (const l of liste(lignes)) {
    if (!l || !CAISSES.includes(l.caisse)) continue;
    s[l.caisse] += entier(l.entree) - entier(l.sortie);
  }
  return s;
}

/** Lignes d'une caisse avec le solde cumulé. */
export function livre(lignes, caisse, ouvertureCaisse) {
  let solde = entier(ouvertureCaisse);
  const r = [];
  for (const l of liste(lignes)) {
    if (!l || l.caisse !== caisse) continue;
    solde += entier(l.entree) - entier(l.sortie);
    r.push({ ...l, solde });
  }
  return r;
}

/**
 * Flux de la période : entrées (ENC), sorties (DEP, USDT comprises — D5), achats USD côté DZD,
 * net = entrées − sorties (sans achats USD ni OPE).
 */
export function flux(lignes, du, au) {
  let entreesDzd = 0;
  let sortiesDzd = 0;
  let achatsUsdDzd = 0;
  for (const l of liste(lignes)) {
    if (!l || !estJour(l.date) || !dansPeriode(l.date, du ?? null, au ?? null)) continue;
    const v = entier(l.valeurDzd);
    if (l.type === 'ENC') entreesDzd += v;
    else if (l.type === 'DEP') sortiesDzd += v;
    else if (l.type === 'ACH' && l.caisse !== 'usdt') achatsUsdDzd += v;
  }
  return { entreesDzd, sortiesDzd, achatsUsdDzd, netDzd: entreesDzd - sortiesDzd };
}

/**
 * Écart de comptage : compte − théorique. `compte` null/undefined → non compté (conforme).
 * Un compte qui n'est ni null ni un entier sûr est une saisie invalide : ErreurMetier.
 */
export function ecartComptage(theorique, compte) {
  if (compte === null || compte === undefined) return { ecart: null, conforme: true };
  if (!Number.isSafeInteger(compte)) throw new ErreurMetier('montant_invalide', { champ: 'compte' });
  const ecart = compte - entier(theorique);
  return { ecart, conforme: ecart === 0 };
}

/** Une alerte par caisse négative (« une entrée oubliée ou une sortie en trop »). */
export function alertesCaisses(soldesCaisses) {
  const s = soldesCaisses && typeof soldesCaisses === 'object' ? soldesCaisses : {};
  const r = [];
  for (const caisse of CAISSES) {
    if (entier(s[caisse]) < 0) r.push({ caisse, code: 'negatif' });
  }
  return r;
}

/** liquide + baridimob + usdCentsVersDzd(usdt, tauxAchat). Lève taux_invalide si le taux est invalide. */
export function valeurTotaleDzd(soldesCaisses, tauxAchat) {
  const s = soldesCaisses && typeof soldesCaisses === 'object' ? soldesCaisses : {};
  return entier(s.liquide) + entier(s.baridimob) + usdCentsVersDzd(entier(s.usdt), tauxAchat);
}
