// Tâches et primes, mode Équipe (docs/ARCHITECTURE.md §7.15, décision D14).
import { STATUTS_REALISES, DEFAUTS_REGLAGES } from './constants.js';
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
