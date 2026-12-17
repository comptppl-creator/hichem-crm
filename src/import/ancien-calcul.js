// Import de l'ancien CRM — étape 3 : recalcul des caisses et des dettes selon les règles de l'ancien CRM
// (docs/ARCHITECTURE.md §10.3 ; reproduit FinanceCore.movements() de l'ancien finance-core.js).
// Pur. Travaille sur la base nettoyée (champs bruts `account`, `method`, `paidAccount` conservés).
import { jourDe } from '../core/dates.js';
import { arrondi } from '../core/money.js';
import { nombre, estObjet } from './nettoyer.js';

const ACC = ['liquide', 'baridimob', 'usdt'];

function estTache(t) { return /^tx-emp-/.test(String(t?.id ?? '')); }
function consommeUsdt(t) { return !estTache(t) && t.status !== 'problem' && t.status !== 'completed'; }

/** payAccount() de l'ancien CRM (paiements clients). */
export function compteAncienPaiement(p) {
  if (p.account === 'liquide' || p.account === 'baridimob' || p.account === 'usdt') return p.account;
  const m = String(p.method ?? '').toLowerCase().trim();
  if (m === 'baridimob' || m === 'ccp' || m === 'virement') return 'baridimob';
  if (m === 'usdt') return 'usdt';
  return 'liquide';
}

/** cashAccount() de l'ancien CRM (ventes, frais, studio) : ccp → liquide (incohérence D2 d'origine). */
export function compteAncienCaisse(a) {
  return a === 'baridimob' ? 'baridimob' : (a === 'usdt' ? 'usdt' : 'liquide');
}

/** Taux RedotPay de l'ancien CRM (défaut 250). */
export function tauxRedotpay(base) {
  const r = nombre(base?.globalConfig?.redotpay?.rate);
  return r > 0 ? r : 250;
}

/** inLedger() de l'ancien CRM (« nouveau départ comptable »). */
export function fabriquerInLedger(ledgerStart) {
  const c = ledgerStart && ledgerStart.date ? ledgerStart : null;
  if (!c) return () => true;
  const at = nombre(c.at);
  let atDay = c.atDay || null;
  if (!atDay) {
    try { atDay = at > 0 ? jourDe(at) : c.date; } catch { atDay = c.date; }
  }
  return (o) => {
    if (!o) return false;
    if (at > 0 && (nombre(o.createdAt) >= at || nombre(o.completedAt) >= at || nombre(o.paidAt) >= at)) return true;
    const d = String(o.date ?? '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d < c.date) return false;
    return c.date < atDay ? d <= atDay : false;
  };
}

/**
 * Liste des mouvements de l'ancien CRM : {acc, date, ts, ref, inn, out, src}.
 * Montants en DA pour liquide/baridimob, en dollars pour usdt.
 */
export function anciensMouvements(base) {
  const L = [];
  const R = tauxRedotpay(base);
  const cfg = base?.ext?.ledgerStart ?? null;
  const inLedger = fabriquerInLedger(cfg);
  const push = (acc, o, ref, inn, out) => L.push({ acc, date: o.date || '', ts: nombre(o.createdAt), ref, inn: inn || 0, out: out || 0, src: o.id || '' });
  const versCompte = (acc, dzd, o) => {
    const r = nombre(o?.usdtRate) > 0 ? nombre(o.usdtRate) : R;
    return acc === 'usdt' ? dzd / r : dzd;
  };
  const pushD = (acc, o, ref, dzdIn, dzdOut) => push(acc, o, ref, versCompte(acc, dzdIn, o), versCompte(acc, dzdOut, o));

  if (cfg && cfg.date) {
    for (const a of ACC) {
      const v = nombre((cfg.opening || {})[a]);
      L.push({ acc: a, date: cfg.date, ts: nombre(cfg.at) - 1, ref: 'OUV', inn: v > 0 ? v : 0, out: v < 0 ? -v : 0, src: 'opening' });
    }
  }
  for (const p of base.payments ?? []) {
    if (!inLedger(p)) continue;
    pushD(compteAncienPaiement(p), p, 'PAY', nombre(p.amount), 0);
  }
  for (const t of base.transactions ?? []) {
    if (estTache(t) || !inLedger(t)) continue;
    if (t.paid && t.paidAccount !== 'avance') pushD(compteAncienCaisse(t.paidAccount || 'liquide'), t, 'VTE', nombre(t.priceDzd), 0);
    if (consommeUsdt(t)) push('usdt', t, 'VTE', 0, nombre(t.amount));
  }
  for (const t of base.todoTransactions ?? []) {
    if (!t.paid || t.paidAccount === 'avance' || !inLedger(t)) continue;
    pushD(compteAncienCaisse(t.paidAccount || 'liquide'), t, 'VTE', nombre(t.priceDzd), 0);
  }
  for (const e of base.expenses ?? []) {
    if (!inLedger(e)) continue;
    pushD(compteAncienCaisse(e.account || 'liquide'), e, 'FRA', 0, nombre(e.amount));
  }
  for (const u of base.usdPurchases ?? []) {
    if (!inLedger(u)) continue;
    push(u.dzdAccount === 'baridimob' ? 'baridimob' : 'liquide', u, 'ACH', 0, nombre(u.totalDzd));
    push('usdt', u, 'ACH', nombre(u.amount), 0);
  }
  for (const e of base.usdtExpenses ?? []) {
    if (!inLedger(e)) continue;
    push('usdt', e, 'DEP', 0, nombre(e.amount));
  }
  const lies = idsPaieLiee(base);
  for (const p of base.employeePayments ?? []) {
    if (!p.paid || lies.has(p.id) || !(nombre(p.amount) > 0) || !inLedger(p)) continue;
    const m = String(p.method ?? '').toLowerCase();
    const a = m === 'usdt' ? 'usdt' : ((m === 'baridimob' || m === 'virement' || m === 'ccp') ? 'baridimob' : 'liquide');
    pushD(a, p, 'SAL', 0, nombre(p.amount));
  }
  for (const k of ['studioBookings', 'productShoots']) {
    for (const r of base[k] ?? []) {
      for (const p of (Array.isArray(r.payments) ? r.payments : [])) {
        const o = { date: p.date, createdAt: p.ts || p.createdAt || 0, id: r.id, usdtRate: p.usdtRate };
        if (!inLedger(o)) continue;
        pushD(compteAncienCaisse(p.account || 'liquide'), o, 'STU', nombre(p.amount), 0);
      }
    }
  }
  return L;
}

/** Ids des paiements de paie qui ont un frais lié (jamais comptés deux fois). */
export function idsPaieLiee(base) {
  const s = new Set();
  for (const e of base.expenses ?? []) {
    if (e.payrollPaymentId) s.add(String(e.payrollPaymentId));
    if (/^exp_pay_/.test(String(e.id ?? ''))) s.add(String(e.id).slice(8));
  }
  return s;
}

/** Solde théorique de l'ancien CRM (sans les ajustements manuels). */
export function anciennesCaissesTheoriques(base) {
  const b = { liquide: 0, baridimob: 0, usdt: 0 };
  for (const m of anciensMouvements(base)) b[m.acc] += m.inn - m.out;
  return b;
}

/**
 * Solde AFFICHÉ par l'ancien CRM = théorique + manualBalances.
 * @returns {{liquide: number, baridimob: number, usdt: number}} DZD, DZD, USD (non arrondis)
 */
export function anciennesCaisses(base) {
  const t = anciennesCaissesTheoriques(base ?? {});
  const m = estObjet(base?.manualBalances) ? base.manualBalances : {};
  return {
    liquide: t.liquide + nombre(m.liquide),
    baridimob: t.baridimob + nombre(m.baridimob),
    usdt: t.usdt + nombre(m.usdt),
  };
}

/** Ouverture des caisses du nouveau CRM (§10.3). */
export function ouvertureDepuisAnciennes(caisses, now) {
  return {
    depuis: jourDe(now),
    liquideDzd: arrondi(caisses.liquide) + 0,
    baridimobDzd: arrondi(caisses.baridimob) + 0,
    usdtCents: arrondi(caisses.usdt * 100) + 0,
  };
}

/**
 * Dette recalculée avec la formule de l'ancien CRM (§3.1 de l'ancien CRM), SANS nouveau départ :
 * ventes non « problème » non payées (ou payées par avance) − paiements + jours de sponsor ouvert
 * non regroupés + reste des réservations du site studio.
 * @returns {Map<string, number>}
 */
export function anciennesDettes(base) {
  const d = new Map();
  const add = (cid, v) => { if (cid) d.set(String(cid), (d.get(String(cid)) ?? 0) + v); };
  const ids = new Set((base.transactions ?? []).map((t) => String(t.id)));
  for (const t of base.transactions ?? []) {
    if (estTache(t) || !t.clientId || t.status === 'problem') continue;
    if (!t.paid || t.paidAccount === 'avance') add(t.clientId, nombre(t.priceDzd));
  }
  for (const p of base.payments ?? []) if (p.clientId) add(p.clientId, -nombre(p.amount));
  for (const x of base.openSponsorDays ?? []) {
    if (!x.clientId || ids.has('tx-os-' + x.sponsorId)) continue;
    add(x.clientId, nombre(x.dzd));
  }
  for (const l of base.studioSiteLinks ?? []) {
    if (!l.clientId || !(nombre(l.charge) > 0)) continue;
    add(l.clientId, nombre(l.charge));
  }
  return d;
}
