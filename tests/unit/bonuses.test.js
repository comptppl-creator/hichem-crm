import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  tachesParEmploye, primePalier, primesEquipe, simulation, primeClassique, primeEncadrement, primesClassique, calculerPrimes,
} from '../../src/core/bonuses.js';
import { DEFAUTS_REGLAGES } from '../../src/core/constants.js';

const BAREME = DEFAUTS_REGLAGES.primes.bareme;
const emp = (id, extra = {}) => ({ id, nom: id, actif: true, chefId: null, objectifMensuel: 0, sansPrime: false, ...extra });

describe('tachesParEmploye', () => {
  const ops = [
    { statut: 'lance', executePar: 'douaa', jourExecution: '2026-12-01' },
    { statut: 'verifie', executePar: 'douaa', jourExecution: '2026-12-31' },
    { statut: 'termine', executePar: 'ryma', jourExecution: '2026-12-15' },
    { statut: 'probleme', executePar: 'ryma', jourExecution: '2026-12-15' },
    { statut: 'en_attente', executePar: 'ryma', jourExecution: null },
    { statut: 'lance', executePar: 'douaa', jourExecution: '2026-11-30' },
    { statut: 'lance', executePar: 'douaa', jourExecution: '2027-01-01' },
    { statut: 'termine', executePar: 'inconnu', jourExecution: '2026-12-10' },
  ];
  const tp = [
    { employeId: 'wissem', date: '2026-12-05', nombre: 3 },
    { employeId: 'douaa', date: '2026-12-06', nombre: 2 },
    { employeId: 'douaa', date: '2027-01-06', nombre: 50 },
    { employeId: 'ryma', date: '2026-12-07', nombre: -4 },
    { employeId: 'ryma', date: '2026-12-07', nombre: 1.5 },
  ];
  test('sponsorings réalisés + tâches manuelles, bornes incluses', () => {
    const m = tachesParEmploye(ops, tp, '2026-12-01', '2026-12-31');
    assert.deepEqual(Object.fromEntries(m), { douaa: 4, ryma: 1, wissem: 3 });
  });
  test('inconnu ignoré, problème et en attente non comptés', () => {
    const m = tachesParEmploye(ops, [], '2026-12-01', '2026-12-31');
    assert.equal(m.has('inconnu'), false);
    assert.equal(m.get('ryma'), 1);
  });
  test('période vide', () => {
    assert.equal(tachesParEmploye([], [], '2026-12-01', '2026-12-31').size, 0);
    assert.equal(tachesParEmploye(null, undefined, '2026-12-01', '2026-12-31').size, 0);
  });
});

describe('primePalier (barème en points)', () => {
  const cas = [[0, 0], [129, 0], [130, 5000], [199, 5000], [200, 8000], [299, 8000], [300, 12000], [399, 12000], [400, 15000], [10000, 15000]];
  for (const [pts, prime] of cas) test(`${pts} points → ${prime}`, () => assert.equal(primePalier(pts, BAREME), prime));
  test('barème non trié', () => {
    assert.equal(primePalier(250, [...BAREME].reverse()), 8000);
  });
  test('barème vide, invalide ou points invalides → 0', () => {
    assert.equal(primePalier(500, []), 0);
    assert.equal(primePalier(500, null), 0);
    assert.equal(primePalier(NaN, BAREME), 0);
    assert.equal(primePalier(-5, BAREME), 0);
  });
  test('ne modifie pas le barème', () => {
    const b = [...BAREME].reverse();
    const copie = structuredClone(b);
    primePalier(250, b);
    assert.deepEqual(b, copie);
  });
});

describe('primesEquipe', () => {
  test('exemple du contrat : Ryma chef (100) avec Douaa (80/100) et Wissem (70, sans objectif)', () => {
    const employes = [emp('ryma'), emp('douaa', { chefId: 'ryma', objectifMensuel: 100 }), emp('wissem', { chefId: 'ryma' })];
    const taches = new Map([['ryma', 100], ['douaa', 80], ['wissem', 70]]);
    const r = primesEquipe({ employes, taches, bareme: BAREME, pctMin: 50, pctMax: 80 });
    assert.deepEqual(r.get('ryma'), { own: 100, points: 250, role: 'chef', chefId: null, pct: null, primeDzd: 8000 });
    assert.deepEqual(r.get('douaa'), { own: 80, points: 80, role: 'membre', chefId: 'ryma', pct: 74, primeDzd: 5920 });
    assert.deepEqual(r.get('wissem'), { own: 70, points: 70, role: 'membre', chefId: 'ryma', pct: 50, primeDzd: 4000 });
  });
  test('membre ≥ objectif plafonné à pctMax ; 20/40 → 65 %', () => {
    const employes = [emp('ryma'), emp('douaa', { chefId: 'ryma', objectifMensuel: 40 }), emp('wissem', { chefId: 'ryma', objectifMensuel: 40 })];
    const r = primesEquipe({ employes, taches: new Map([['ryma', 190], ['douaa', 20], ['wissem', 60]]), bareme: BAREME, pctMin: 50, pctMax: 80 });
    assert.equal(r.get('ryma').points, 270);
    assert.equal(r.get('ryma').primeDzd, 8000);
    assert.equal(r.get('douaa').pct, 65);
    assert.equal(r.get('douaa').primeDzd, 5200);
    assert.equal(r.get('wissem').pct, 80);
    assert.equal(r.get('wissem').primeDzd, 6400);
  });
  test('pct arrondi à 0,1 : 1/3 de l\'objectif → 60', () => {
    const employes = [emp('ryma'), emp('douaa', { chefId: 'ryma', objectifMensuel: 3 })];
    const r = primesEquipe({ employes, taches: new Map([['ryma', 200], ['douaa', 1]]), bareme: BAREME, pctMin: 50, pctMax: 80 });
    assert.equal(r.get('douaa').pct, 60);
    const r2 = primesEquipe({ employes: [emp('ryma'), emp('douaa', { chefId: 'ryma', objectifMensuel: 7 })], taches: new Map([['ryma', 200], ['douaa', 1]]), bareme: BAREME, pctMin: 50, pctMax: 80 });
    assert.equal(r2.get('douaa').pct, 54.3); // 50 + 30/7 = 54,2857
    assert.equal(r2.get('douaa').primeDzd, 4344); // 8000 × 0,543 = 4344
  });
  test('équipe sous le premier palier (129) : tout le monde à 0', () => {
    const employes = [emp('ryma'), emp('douaa', { chefId: 'ryma', objectifMensuel: 10 })];
    const r = primesEquipe({ employes, taches: new Map([['ryma', 100], ['douaa', 29]]), bareme: BAREME });
    assert.equal(r.get('ryma').points, 129);
    assert.equal(r.get('ryma').primeDzd, 0);
    assert.equal(r.get('douaa').primeDzd, 0);
  });
  test('palier exact 130', () => {
    const r = primesEquipe({ employes: [emp('ryma'), emp('douaa', { chefId: 'ryma' })], taches: new Map([['ryma', 100], ['douaa', 30]]), bareme: BAREME });
    assert.equal(r.get('ryma').primeDzd, 5000);
    assert.equal(r.get('douaa').primeDzd, 2500);
  });
  test('hiérarchie à 2 niveaux : le chef du haut compte tous les descendants', () => {
    const employes = [emp('dirigeant', { sansPrime: true }), emp('ryma', { chefId: 'dirigeant' }), emp('douaa', { chefId: 'ryma', objectifMensuel: 50 }), emp('wissem', { chefId: 'ryma' })];
    const taches = new Map([['dirigeant', 10], ['ryma', 100], ['douaa', 50], ['wissem', 50]]);
    const r = primesEquipe({ employes, taches, bareme: BAREME, pctMin: 50, pctMax: 80 });
    assert.equal(r.get('dirigeant').points, 210);
    assert.equal(r.get('dirigeant').role, 'chef');
    assert.equal(r.get('dirigeant').primeDzd, 0); // sansPrime
    assert.equal(r.get('ryma').role, 'chef');
    assert.equal(r.get('ryma').points, 200);
    assert.equal(r.get('ryma').chefId, 'dirigeant');
    assert.equal(r.get('ryma').primeDzd, 8000);
    assert.equal(r.get('douaa').primeDzd, 6400);
  });
  test('membres d\'un chef sansPrime : calculés sur la prime d\'équipe du chef', () => {
    const employes = [emp('dirigeant', { sansPrime: true }), emp('douaa', { chefId: 'dirigeant' })];
    const r = primesEquipe({ employes, taches: new Map([['dirigeant', 0], ['douaa', 200]]), bareme: BAREME, pctMin: 50, pctMax: 80 });
    assert.equal(r.get('dirigeant').primeDzd, 0);
    assert.equal(r.get('douaa').primeDzd, 4000);
  });
  test('membre sansPrime : 0', () => {
    const employes = [emp('ryma'), emp('douaa', { chefId: 'ryma', sansPrime: true })];
    assert.equal(primesEquipe({ employes, taches: new Map([['ryma', 300]]), bareme: BAREME }).get('douaa').primeDzd, 0);
  });
  test('seul (ni chef ni membre) : prime 0', () => {
    const r = primesEquipe({ employes: [emp('wissem')], taches: new Map([['wissem', 500]]), bareme: BAREME });
    assert.deepEqual(r.get('wissem'), { own: 500, points: 500, role: 'seul', chefId: null, pct: null, primeDzd: 0 });
  });
  test('chef inactif : ses subordonnés deviennent « seul » ; subordonné inactif ignoré', () => {
    const employes = [emp('ryma', { actif: false }), emp('douaa', { chefId: 'ryma' })];
    const r = primesEquipe({ employes, taches: new Map([['ryma', 300], ['douaa', 100]]), bareme: BAREME });
    assert.equal(r.has('ryma'), false);
    assert.equal(r.get('douaa').role, 'seul');
    assert.equal(r.get('douaa').primeDzd, 0);
    const r2 = primesEquipe({ employes: [emp('ryma'), emp('douaa', { chefId: 'ryma', actif: false })], taches: new Map([['ryma', 100], ['douaa', 100]]), bareme: BAREME });
    assert.equal(r2.get('ryma').role, 'seul'); // plus de subordonné actif
  });
  test('chefId inconnu : seul', () => {
    const r = primesEquipe({ employes: [emp('douaa', { chefId: 'fantome' })], taches: new Map(), bareme: BAREME });
    assert.equal(r.get('douaa').role, 'seul');
  });
  test('cycle hiérarchique A ↔ B : pas de boucle infinie, chaque tâche comptée une fois', () => {
    const employes = [emp('a', { chefId: 'b' }), emp('b', { chefId: 'a' })];
    const r = primesEquipe({ employes, taches: new Map([['a', 100], ['b', 100]]), bareme: BAREME });
    assert.equal(r.get('a').points, 200);
    assert.equal(r.get('b').points, 200);
    assert.equal(r.get('a').role, 'chef');
  });
  test('cycle à 3 et auto-référence', () => {
    const employes = [emp('a', { chefId: 'c' }), emp('b', { chefId: 'a' }), emp('c', { chefId: 'b' }), emp('d', { chefId: 'd' })];
    const r = primesEquipe({ employes, taches: new Map([['a', 50], ['b', 50], ['c', 50], ['d', 999]]), bareme: BAREME });
    assert.equal(r.get('a').points, 150);
    assert.equal(r.get('d').role, 'seul');
  });
  test('tâches d\'un id inconnu : comptées pour personne ; taches en objet simple', () => {
    const r = primesEquipe({ employes: [emp('ryma'), emp('douaa', { chefId: 'ryma' })], taches: { ryma: 100, douaa: 20, inconnu: 500 }, bareme: BAREME });
    assert.equal(r.get('ryma').points, 120);
    assert.equal(r.has('inconnu'), false);
  });
  test('objectifs passés en paramètre l\'emportent', () => {
    const employes = [emp('ryma'), emp('douaa', { chefId: 'ryma', objectifMensuel: 0 })];
    const r = primesEquipe({ employes, taches: new Map([['ryma', 200], ['douaa', 50]]), bareme: BAREME, pctMin: 50, pctMax: 80, objectifs: new Map([['douaa', 100]]) });
    assert.equal(r.get('douaa').pct, 65);
  });
  test('défauts : barème et pourcentages des réglages', () => {
    const r = primesEquipe({ employes: [emp('ryma'), emp('douaa', { chefId: 'ryma' })], taches: new Map([['ryma', 400]]) });
    assert.equal(r.get('ryma').primeDzd, 15000);
    assert.equal(r.get('douaa').primeDzd, 7500);
  });
  test('aucun employé', () => {
    assert.equal(primesEquipe({ employes: [], taches: new Map() }).size, 0);
  });
});

describe('simulation', () => {
  test('250 points, 2 membres à 65 %', () => {
    assert.deepEqual(simulation(250, 2, 65, BAREME), { primeChef: 8000, primeMembre: 5200, coutTotal: 18400 });
  });
  test('sous le palier : 0', () => {
    assert.deepEqual(simulation(129, 3, 80, BAREME), { primeChef: 0, primeMembre: 0, coutTotal: 0 });
  });
  test('0 membre', () => {
    assert.deepEqual(simulation(400, 0, 80, BAREME), { primeChef: 15000, primeMembre: 12000, coutTotal: 15000 });
  });
  test('valeurs invalides', () => {
    assert.deepEqual(simulation(300, -2, NaN, BAREME), { primeChef: 12000, primeMembre: 0, coutTotal: 12000 });
  });
});

// ---------- Mode classique ----------
const CLASSIQUE = DEFAUTS_REGLAGES.primes.classique;
const ENC = { actif: true, tarifTacheDzd: 100, bareme: [{ min: 50, primeDzd: 2000 }, { min: 100, primeDzd: 4000 }], objectifPrimeDzd: 3000 };

describe('primeClassique (1 700 DA/tâche, paliers 150k/250k/350k)', () => {
  const cas = [[0, 0, 0], [88, 149600, 0], [89, 151300, 5000], [147, 249900, 5000], [148, 251600, 8000],
    [205, 348500, 8000], [206, 350200, 12000], [1000, 1700000, 12000]];
  for (const [n, gain, prime] of cas) {
    test(`${n} tâches → gain ${gain}, prime ${prime}`, () => assert.deepEqual(primeClassique(n, CLASSIQUE), { gainDzd: gain, primeDzd: prime }));
  }
  test('défauts des réglages', () => assert.deepEqual(primeClassique(89), { gainDzd: 151300, primeDzd: 5000 }));
  test('bornes exactes du barème en DZD', () => {
    assert.equal(primeClassique(150, { tarifTacheDzd: 1000, bareme: CLASSIQUE.bareme }).primeDzd, 5000); // 150 000 pile
    assert.equal(primeClassique(149, { tarifTacheDzd: 1000, bareme: CLASSIQUE.bareme }).primeDzd, 0);
  });
  test('tâches ou tarif invalides / négatifs → 0', () => {
    assert.deepEqual(primeClassique(-5, CLASSIQUE), { gainDzd: 0, primeDzd: 0 });
    assert.deepEqual(primeClassique(1.5, CLASSIQUE), { gainDzd: 0, primeDzd: 0 });
    assert.deepEqual(primeClassique(200, { tarifTacheDzd: -1700, bareme: CLASSIQUE.bareme }), { gainDzd: 0, primeDzd: 0 });
    assert.deepEqual(primeClassique(200, { tarifTacheDzd: 1700, bareme: [] }), { gainDzd: 340000, primeDzd: 0 });
  });
});

describe('primeEncadrement', () => {
  const employes = [emp('ryma'), emp('douaa', { chefId: 'ryma', objectifMensuel: 40 }), emp('wissem', { chefId: 'douaa', objectifMensuel: 30 })];
  const taches = new Map([['ryma', 500], ['douaa', 40], ['wissem', 30]]);
  test('désactivée par défaut → 0', () => {
    assert.equal(primeEncadrement('ryma', { employes, taches }).totalDzd, 0);
    assert.equal(CLASSIQUE.encadrement.actif, false);
  });
  test('tarif + palier + objectif sur les tâches des descendants (pas les siennes)', () => {
    assert.deepEqual(primeEncadrement('ryma', { employes, taches, encadrement: ENC }),
      { tachesEquipe: 70, objectifEquipe: 70, tarifDzd: 7000, palierDzd: 2000, objectifDzd: 3000, totalDzd: 12000 });
  });
  test('objectif non atteint (69 < 70) : pas de prime d\'objectif', () => {
    const r = primeEncadrement('ryma', { employes, taches: new Map([['douaa', 40], ['wissem', 29]]), encadrement: ENC });
    assert.equal(r.objectifDzd, 0);
    assert.equal(r.palierDzd, 2000);
    assert.equal(r.totalDzd, 6900 + 2000);
  });
  test('sans objectifs (Σ = 0) : pas de prime d\'objectif', () => {
    const e2 = [emp('ryma'), emp('douaa', { chefId: 'ryma' })];
    assert.equal(primeEncadrement('ryma', { employes: e2, taches: new Map([['douaa', 500]]), encadrement: ENC }).objectifDzd, 0);
  });
  test('non responsable, inconnu ou inactif → 0', () => {
    assert.equal(primeEncadrement('wissem', { employes, taches, encadrement: ENC }).totalDzd, 0);
    assert.equal(primeEncadrement('fantome', { employes, taches, encadrement: ENC }).totalDzd, 0);
    assert.equal(primeEncadrement('ryma', { employes: [emp('ryma', { actif: false }), emp('douaa', { chefId: 'ryma' })], taches, encadrement: ENC }).totalDzd, 0);
  });
  test('cycle : chaque descendant compté une fois', () => {
    const e2 = [emp('a', { chefId: 'b' }), emp('b', { chefId: 'a' })];
    assert.equal(primeEncadrement('a', { employes: e2, taches: new Map([['a', 10], ['b', 60]]), encadrement: ENC }).tachesEquipe, 60);
  });
});

describe('primesClassique', () => {
  const employes = [emp('dirigeant', { sansPrime: true }), emp('ryma'), emp('douaa', { chefId: 'ryma', objectifMensuel: 40 }),
    emp('wissem', { chefId: 'ryma', objectifMensuel: 30 }), emp('ancien', { actif: false })];
  const taches = new Map([['dirigeant', 300], ['ryma', 148], ['douaa', 89], ['wissem', 88], ['ancien', 400]]);
  test('sans encadrement : prime de performance individuelle', () => {
    const r = primesClassique({ employes, taches, classique: CLASSIQUE });
    assert.deepEqual(r.get('ryma'), { own: 148, gainDzd: 251600, primePerfDzd: 8000, encadrementDzd: 0, tachesEquipe: 0, role: 'chef', primeDzd: 8000 });
    assert.equal(r.get('douaa').primeDzd, 5000);
    assert.equal(r.get('wissem').primeDzd, 0);
    assert.equal(r.get('dirigeant').primeDzd, 0); // sansPrime
    assert.equal(r.get('dirigeant').gainDzd, 510000);
    assert.equal(r.has('ancien'), false);
  });
  test('avec encadrement : ajouté au responsable', () => {
    const r = primesClassique({ employes, taches, classique: { ...CLASSIQUE, encadrement: ENC } });
    // tt = 89 + 88 = 177 → tarif 17 700, palier 4 000, objectif (177 ≥ 70) 3 000
    assert.equal(r.get('ryma').encadrementDzd, 24700);
    assert.equal(r.get('ryma').primeDzd, 32700);
    assert.equal(r.get('douaa').encadrementDzd, 0);
  });
  test('défauts et aucun employé', () => {
    assert.equal(primesClassique({ employes: [emp('x')], taches: new Map([['x', 206]]) }).get('x').primeDzd, 12000);
    assert.equal(primesClassique({}).size, 0);
  });
});

describe('calculerPrimes (choix du mode)', () => {
  const employes = [emp('ryma'), emp('douaa', { chefId: 'ryma', objectifMensuel: 100 }), emp('wissem', { chefId: 'ryma' })];
  const taches = new Map([['ryma', 100], ['douaa', 80], ['wissem', 70]]);
  test('mode Équipe par défaut', () => {
    assert.equal(DEFAUTS_REGLAGES.primes.mode, 'equipe');
    const r = calculerPrimes({ employes, taches });
    assert.deepEqual(r.get('ryma'), { mode: 'equipe', own: 100, points: 250, role: 'chef', chefId: null, pct: null, primeDzd: 8000 });
    assert.equal(r.get('douaa').primeDzd, 5920);
  });
  test('mode classique', () => {
    const r = calculerPrimes({ employes, taches, primes: { ...DEFAUTS_REGLAGES.primes, mode: 'classique' } });
    assert.equal(r.get('ryma').mode, 'classique');
    assert.equal(r.get('ryma').primeDzd, 5000);  // 100 × 1 700 = 170 000 ≥ 150 000
    assert.equal(r.get('wissem').primeDzd, 0);   // 70 × 1 700 = 119 000
  });
  test('mode classique : valeurs du barème', () => {
    const r = calculerPrimes({ employes: [emp('a'), emp('b')], taches: new Map([['a', 89], ['b', 206]]), primes: { ...DEFAUTS_REGLAGES.primes, mode: 'classique' } });
    assert.equal(r.get('a').primeDzd, 5000);
    assert.equal(r.get('b').primeDzd, 12000);
  });
  test('mode inconnu ou réglages absents → Équipe', () => {
    assert.equal(calculerPrimes({ employes, taches, primes: { ...DEFAUTS_REGLAGES.primes, mode: 'autre' } }).get('ryma').mode, 'equipe');
    assert.equal(calculerPrimes({ employes, taches, primes: null }).get('ryma').primeDzd, 8000);
  });
  test('classique sans sous-objet classique : défauts', () => {
    const r = calculerPrimes({ employes: [emp('a')], taches: new Map([['a', 148]]), primes: { mode: 'classique' } });
    assert.equal(r.get('a').primeDzd, 8000);
  });
});
