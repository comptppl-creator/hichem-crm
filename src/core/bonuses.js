// Tâches et primes : mode Équipe (défaut) et mode classique (docs/ARCHITECTURE.md §7.15, décision D14).
import { STATUTS_REALISES, DEFAUTS_REGLAGES, MODES_PRIMES } from './constants.js';
import { entier, arrondi, round1 } from './money.js';
import { dansPeriode } from './dates.js';

function lireMap(m, cle) {
  if (m instanceof Map) return m.get(cle);
  if (m && typeof m === 'object') return Object.prototype.hasOwnProperty.call(m, cle) ? m[cle] : undefined;
  return undefined;
}

/**
 * Tâches comptées pour les primes : +1 par sponsoring réalisé (executePar) dans la période,
 * + Σ nombre des tâches manuelles. 'inconnu' est ignoré.
 */
export function tachesParEmploye(operations, tachesPerf, du, au) {
  const res = new Map();
  const ajouter = (id, n) => res.set(id, (res.get(id) ?? 0) + n);
  for (const o of operations ?? []) {
    if (!o || !STATUTS_REALISES.includes(o.statut)) continue;
    if (typeof o.executePar !== 'string' || o.executePar === '' || o.executePar === 'inconnu') continue;
    if (typeof o.jourExecution !== 'string' || !dansPeriode(o.jourExecution, du, au)) continue;
    ajouter(o.executePar, 1);
  }
  for (const t of tachesPerf ?? []) {
    if (!t || typeof t.employeId !== 'string' || t.employeId === '' || t.employeId === 'inconnu') continue;
    if (typeof t.date !== 'string' || !dansPeriode(t.date, du, au)) continue;
    const n = entier(t.nombre);
    if (n > 0) ajouter(t.employeId, n);
  }
  return res;
}

/** primeDzd du plus haut palier atteint (points ≥ min), sinon 0. */
export function primePalier(points, bareme) {
  const p = Number.isFinite(points) ? points : 0;
  const paliers = (Array.isArray(bareme) ? bareme : [])
    .filter((b) => b && Number.isFinite(b.min))
    .sort((a, b) => a.min - b.min);
  let prime = 0;
  for (const b of paliers) if (p >= b.min) prime = entier(b.primeDzd);
  return prime;
}

/**
 * Primes du mode Équipe.
 * Chef = employé actif ayant au moins un subordonné direct actif ; ses points = ses tâches + celles de tous
 * ses descendants actifs (cycles ignorés). Membre = a un chef actif et n'est pas chef. Seul = ni l'un ni l'autre.
 */
export function primesEquipe({ employes = [], taches = new Map(), bareme = DEFAUTS_REGLAGES.primes.bareme,
  pctMin = DEFAUTS_REGLAGES.primes.pctMin, pctMax = DEFAUTS_REGLAGES.primes.pctMax, objectifs } = {}) {
  const actifs = (employes ?? []).filter((e) => e && typeof e.id === 'string' && e.actif !== false);
  const parId = new Map(actifs.map((e) => [e.id, e]));
  const enfants = new Map();
  for (const e of actifs) {
    const c = e.chefId;
    if (typeof c !== 'string' || c === e.id || !parId.has(c)) continue;
    if (!enfants.has(c)) enfants.set(c, []);
    enfants.get(c).push(e.id);
  }
  const own = (id) => Math.max(0, entier(lireMap(taches, id)));
  const pMin = Number.isFinite(pctMin) ? pctMin : DEFAUTS_REGLAGES.primes.pctMin;
  const pMax = Number.isFinite(pctMax) ? pctMax : DEFAUTS_REGLAGES.primes.pctMax;

  const pointsEquipe = (id) => {
    const vus = new Set([id]);
    const pile = [...(enfants.get(id) ?? [])];
    let total = own(id);
    while (pile.length) {
      const x = pile.pop();
      if (vus.has(x)) continue;
      vus.add(x);
      total += own(x);
      pile.push(...(enfants.get(x) ?? []));
    }
    return total;
  };

  // Prime d'équipe du chef (palier de ses points), base du calcul des membres.
  const primeEquipeChef = new Map();
  for (const id of enfants.keys()) primeEquipeChef.set(id, primePalier(pointsEquipe(id), bareme));

  const res = new Map();
  for (const e of actifs) {
    const o = own(e.id);
    const chefId = typeof e.chefId === 'string' && e.chefId !== e.id ? e.chefId : null;
    if (enfants.has(e.id)) {
      const base = primeEquipeChef.get(e.id);
      res.set(e.id, { own: o, points: pointsEquipe(e.id), role: 'chef', chefId,
        pct: null, primeDzd: e.sansPrime === true ? 0 : base });
    } else if (chefId !== null && parId.has(chefId)) {
      const obj = entier(lireMap(objectifs, e.id) ?? e.objectifMensuel);
      const facteur = obj > 0 ? Math.min(1, o / obj) : 0;
      const pct = round1(pMin + (pMax - pMin) * facteur);
      const prime = e.sansPrime === true ? 0 : arrondi(primeEquipeChef.get(chefId) * pct / 100);
      res.set(e.id, { own: o, points: o, role: 'membre', chefId, pct, primeDzd: prime });
    } else {
      res.set(e.id, { own: o, points: o, role: 'seul', chefId, pct: null, primeDzd: 0 });
    }
  }
  return res;
}

/** Simulateur : coût total = prime du chef + prime membre × nombre de membres. */
export function simulation(pointsEquipe, nbMembres, pctMoyen, bareme) {
  const primeChef = primePalier(pointsEquipe, bareme);
  const pct = Number.isFinite(pctMoyen) ? Math.min(100, Math.max(0, pctMoyen)) : 0;
  const primeMembre = arrondi(primeChef * pct / 100);
  const n = Math.max(0, entier(nbMembres));
  return { primeChef, primeMembre, coutTotal: primeChef + primeMembre * n };
}

// ---------- Mode classique (ancien CRM, inv-rules §12.1 et §12.3) ----------

const CLASSIQUE = DEFAUTS_REGLAGES.primes.classique;

/** Prime de performance : gain = tâches × tarif ; prime = palier atteint par le gain (DZD). */
export function primeClassique(taches, { tarifTacheDzd = CLASSIQUE.tarifTacheDzd, bareme = CLASSIQUE.bareme } = {}) {
  const n = Math.max(0, entier(taches));
  const tarif = Math.max(0, entier(tarifTacheDzd));
  const gainDzd = n * tarif;
  return { gainDzd, primeDzd: primePalier(gainDzd, bareme) };
}

function hierarchie(employes) {
  const actifs = (employes ?? []).filter((e) => e && typeof e.id === 'string' && e.actif !== false);
  const parId = new Map(actifs.map((e) => [e.id, e]));
  const enfants = new Map();
  for (const e of actifs) {
    const c = e.chefId;
    if (typeof c !== 'string' || c === e.id || !parId.has(c)) continue;
    if (!enfants.has(c)) enfants.set(c, []);
    enfants.get(c).push(e.id);
  }
  /** Descendants actifs (sans l'employé lui-même), protégé contre les cycles. */
  const descendants = (id) => {
    const vus = new Set([id]);
    const res = [];
    const pile = [...(enfants.get(id) ?? [])];
    while (pile.length) {
      const x = pile.pop();
      if (vus.has(x)) continue;
      vus.add(x);
      res.push(x);
      pile.push(...(enfants.get(x) ?? []));
    }
    return res;
  };
  return { actifs, parId, enfants, descendants };
}

/**
 * Prime d'encadrement (désactivée par défaut) d'un responsable :
 * tt = tâches de tous ses descendants actifs ; tarif = tt × tarifTacheDzd ; palier = primePalier(tt, bareme en tâches) ;
 * objectif = objectifPrimeDzd si Σ objectifs des descendants > 0 et tt ≥ cette somme ; total = arrondi(somme).
 */
export function primeEncadrement(employeId, { employes = [], taches = new Map(), encadrement = CLASSIQUE.encadrement, objectifs } = {}) {
  const zero = { tachesEquipe: 0, objectifEquipe: 0, tarifDzd: 0, palierDzd: 0, objectifDzd: 0, totalDzd: 0 };
  const enc = encadrement ?? {};
  const { parId, enfants, descendants } = hierarchie(employes);
  if (enc.actif !== true || !parId.has(employeId) || !enfants.has(employeId)) return zero;
  const desc = descendants(employeId);
  const tt = desc.reduce((t, id) => t + Math.max(0, entier(lireMap(taches, id))), 0);
  const objectifEquipe = desc.reduce((t, id) => t + Math.max(0, entier(lireMap(objectifs, id) ?? parId.get(id).objectifMensuel)), 0);
  const tarifDzd = tt * Math.max(0, entier(enc.tarifTacheDzd));
  const palierDzd = primePalier(tt, enc.bareme);
  const objectifDzd = objectifEquipe > 0 && tt >= objectifEquipe ? Math.max(0, entier(enc.objectifPrimeDzd)) : 0;
  return { tachesEquipe: tt, objectifEquipe, tarifDzd, palierDzd, objectifDzd, totalDzd: arrondi(tarifDzd + palierDzd + objectifDzd) };
}

/**
 * Primes du mode classique, pour chaque employé actif : prime de performance sur ses propres tâches
 * + prime d'encadrement s'il a des subordonnés actifs et que l'encadrement est activé. 0 si `sansPrime`.
 */
export function primesClassique({ employes = [], taches = new Map(), classique = CLASSIQUE, objectifs } = {}) {
  const k = classique ?? CLASSIQUE;
  const { actifs, enfants } = hierarchie(employes);
  const res = new Map();
  for (const e of actifs) {
    const own = Math.max(0, entier(lireMap(taches, e.id)));
    const perf = primeClassique(own, { tarifTacheDzd: k.tarifTacheDzd ?? CLASSIQUE.tarifTacheDzd, bareme: k.bareme ?? CLASSIQUE.bareme });
    const enc = primeEncadrement(e.id, { employes, taches, encadrement: k.encadrement ?? CLASSIQUE.encadrement, objectifs });
    const sans = e.sansPrime === true;
    res.set(e.id, {
      own,
      gainDzd: perf.gainDzd,
      primePerfDzd: sans ? 0 : perf.primeDzd,
      encadrementDzd: sans ? 0 : enc.totalDzd,
      tachesEquipe: enc.tachesEquipe,
      role: enfants.has(e.id) ? 'chef' : 'seul',
      primeDzd: sans ? 0 : perf.primeDzd + enc.totalDzd,
    });
  }
  return res;
}

/**
 * Point d'entrée unique : calcule les primes selon `primes.mode` ('equipe' par défaut, valeur inconnue → 'equipe').
 * Chaque entrée porte `mode` et `primeDzd` (à passer à payroll.fichePaie comme primeEquipeDzd), plus le détail du mode.
 */
export function calculerPrimes({ employes = [], taches = new Map(), primes = DEFAUTS_REGLAGES.primes, objectifs } = {}) {
  const p = primes ?? DEFAUTS_REGLAGES.primes;
  const mode = MODES_PRIMES.includes(p.mode) ? p.mode : 'equipe';
  const brut = mode === 'classique'
    ? primesClassique({ employes, taches, classique: p.classique ?? CLASSIQUE, objectifs })
    : primesEquipe({ employes, taches, bareme: p.bareme ?? DEFAUTS_REGLAGES.primes.bareme,
      pctMin: p.pctMin, pctMax: p.pctMax, objectifs });
  const res = new Map();
  for (const [id, v] of brut) res.set(id, { mode, ...v });
  return res;
}
