import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  scoreLineaire, scoreInverse, palierDe, budgetPrimes, plafonner, beneficeReelMois, reglageEvaluation, posteDe,
  evaluerEmployes, evaluerMois, erreursValidation, resultatAFiger, primesPourPaie, historique, LONGUEUR_MIN_JUSTIFICATION,
  validerSaisiesEvaluation, normaliserSaisies,
} from '../../src/core/evaluation-primes.js';
import { DEFAUTS_REGLAGES, fusionnerReglages } from '../../src/core/constants.js';
import { validerReglages } from '../../src/core/validation.js';

const PE = DEFAUTS_REGLAGES.primesEvaluees;
const estEntier = (v) => Number.isSafeInteger(v);

describe('réglages par défaut (cadre du dirigeant)', () => {
  test('4 paliers exacts, 2 500 → 18 000, 15 %', () => {
    assert.deepEqual(PE.paliers.map((p) => p.primeDzd), [2500, 6000, 12000, 18000]);
    assert.equal(PE.pctBudget, 15);
    assert.equal(PE.primeMinDzd, 2500);
    assert.equal(PE.primeMaxDzd, 18000);
    assert.equal(PE.palierMax.gerante, 4);
    assert.equal(PE.palierMax.media_buyer, 3);
    assert.equal(PE.utiliserPourPaie, false, 'n\'agit pas sur la paie par défaut');
  });
  test('poids : somme 100 pour chaque poste', () => {
    for (const [poste, p] of Object.entries(PE.poids)) {
      assert.equal(Object.values(p).reduce((a, b) => a + b, 0), 100, poste);
    }
  });
  test('les défauts sont valides', () => {
    assert.deepEqual(validerReglages({ primesEvaluees: PE }), { ok: true, erreurs: [] });
    assert.deepEqual(validerReglages(DEFAUTS_REGLAGES), { ok: true, erreurs: [] });
  });
  test('réglages anciens sans primesEvaluees : défauts ajoutés, rien d\'autre ne change', () => {
    const ancien = { tauxAchat: 260, primes: { mode: 'classique' } };
    const r = fusionnerReglages(ancien);
    assert.equal(r.tauxAchat, 260);
    assert.equal(r.primes.mode, 'classique');
    assert.deepEqual(r.primesEvaluees, PE);
    assert.deepEqual(reglageEvaluation(ancien), PE);
    assert.deepEqual(reglageEvaluation(null), PE);
  });
});

describe('validation des réglages primesEvaluees', () => {
  const v = (patch) => validerReglages({ primesEvaluees: { ...PE, ...patch } });
  const champs = (r) => r.erreurs.map((e) => e.champ);
  test('plafond > 15 % refusé, 0..15 accepté', () => {
    assert.ok(champs(v({ pctBudget: 16 })).includes('primesEvaluees.pctBudget'));
    assert.ok(champs(v({ pctBudget: 7.5 })).includes('primesEvaluees.pctBudget'));
    assert.equal(v({ pctBudget: 10 }).ok, true);
  });
  test('paliers : exactement 4, croissants, dans [min, max]', () => {
    assert.ok(champs(v({ paliers: PE.paliers.slice(0, 3) })).includes('primesEvaluees.paliers'));
    assert.ok(champs(v({ paliers: [{ min: 50, primeDzd: 2500 }, { min: 50, primeDzd: 6000 }, { min: 80, primeDzd: 12000 }, { min: 90, primeDzd: 18000 }] }))
      .includes('primesEvaluees.paliers[1].min'));
    assert.ok(champs(v({ paliers: [{ min: 50, primeDzd: 2000 }, ...PE.paliers.slice(1)] })).includes('primesEvaluees.paliers[0].primeDzd'));
    assert.ok(champs(v({ paliers: [...PE.paliers.slice(0, 3), { min: 90, primeDzd: 19000 }] })).includes('primesEvaluees.paliers[3].primeDzd'));
    assert.ok(champs(v({ paliers: [...PE.paliers.slice(0, 3), { min: 101, primeDzd: 18000 }] })).includes('primesEvaluees.paliers[3].min'));
    assert.ok(champs(v({ paliers: [{ min: 50, primeDzd: 6000 }, { min: 65, primeDzd: 6000 }, ...PE.paliers.slice(2)] })).includes('primesEvaluees.paliers[1].primeDzd'));
  });
  test('minimum > maximum refusé ; montants flottants refusés', () => {
    assert.ok(champs(v({ primeMinDzd: 20000 })).includes('primesEvaluees.primeMaxDzd'));
    assert.ok(champs(v({ primeMinDzd: 2500.5 })).includes('primesEvaluees.primeMinDzd'));
  });
  test('poids : somme ≠ 100 refusée ; critère inconnu refusé', () => {
    assert.ok(champs(v({ poids: { ...PE.poids, media_buyer: { qualite: 50, productivite: 40, assiduite: 15 } } })).includes('primesEvaluees.poids.media_buyer'));
    assert.ok(champs(v({ poids: { ...PE.poids, media_buyer: { qualite: 45, productivite: 40, assiduite: 15, bonus: 0 } } })).includes('primesEvaluees.poids.media_buyer.bonus'));
  });
  test('postes : valeur inconnue refusée ; palierMax 1..4', () => {
    assert.ok(champs(v({ postes: { ...PE.postes, ali: 'chef' } })).includes('primesEvaluees.postes.ali'));
    assert.ok(champs(v({ palierMax: { gerante: 5, media_buyer: 3 } })).includes('primesEvaluees.palierMax.gerante'));
    assert.equal(v({ postes: { ...PE.postes, ali: 'aucun' } }).ok, true);
  });
  test('seuils incohérents refusés', () => {
    assert.ok(champs(v({ tauxErreurBon: 30 })).includes('primesEvaluees.tauxErreurMax'));
    assert.ok(champs(v({ verifBas: 96 })).includes('primesEvaluees.verifHaut'));
    assert.ok(champs(v({ joursOuvres: 0 })).includes('primesEvaluees.joursOuvres'));
    assert.ok(champs(v({ ajustementMax: 30 })).includes('primesEvaluees.ajustementMax'));
    assert.ok(champs(v({ utiliserPourPaie: 'oui' })).includes('primesEvaluees.utiliserPourPaie'));
    assert.ok(champs(v({ arrondiDzd: 0 })).includes('primesEvaluees.arrondiDzd'));
  });
});

describe('scores linéaires', () => {
  test('scoreLineaire (plus = mieux)', () => {
    assert.equal(scoreLineaire(40, 50, 95), 0);
    assert.equal(scoreLineaire(50, 50, 95), 0);
    assert.equal(scoreLineaire(95, 50, 95), 100);
    assert.equal(scoreLineaire(120, 50, 95), 100);
    assert.equal(scoreLineaire(72.5, 50, 95), 50);
  });
  test('scoreInverse (moins = mieux)', () => {
    assert.equal(scoreInverse(0, 2, 20), 100);
    assert.equal(scoreInverse(2, 2, 20), 100);
    assert.equal(scoreInverse(11, 2, 20), 50);
    assert.equal(scoreInverse(5, 2, 20), 83);
    assert.equal(scoreInverse(20, 2, 20), 0);
    assert.equal(scoreInverse(100, 2, 20), 0);
  });
});

describe('palierDe', () => {
  const P = PE.paliers;
  test('seuils inclusifs ; sous le palier 1 → 0', () => {
    assert.equal(palierDe(0, P, 4), 0);
    assert.equal(palierDe(49, P, 4), 0);
    assert.equal(palierDe(50, P, 4), 1);
    assert.equal(palierDe(64, P, 4), 1);
    assert.equal(palierDe(65, P, 4), 2);
    assert.equal(palierDe(79, P, 4), 2);
    assert.equal(palierDe(80, P, 4), 3);
    assert.equal(palierDe(90, P, 4), 4);
    assert.equal(palierDe(100, P, 4), 4);
  });
  test('palier maximal du poste', () => {
    assert.equal(palierDe(100, P, 3), 3);
    assert.equal(palierDe(70, P, 1), 1);
  });
});

describe('budgetPrimes', () => {
  test('15 % du bénéfice, arrondi à l\'inférieur ; bénéfice ≤ 0 → 0', () => {
    assert.equal(budgetPrimes(600000, 15), 90000);
    assert.equal(budgetPrimes(123457, 15), 18518);
    assert.equal(budgetPrimes(0, 15), 0);
    assert.equal(budgetPrimes(-50000, 15), 0);
    assert.equal(budgetPrimes(1.5, 15), 0);
    assert.equal(budgetPrimes(600000, 0), 0);
  });
});

describe('plafonner', () => {
  const base = [
    { employeId: 'wissem', primeCalculeeDzd: 18000 }, { employeId: 'ryma', primeCalculeeDzd: 12000 },
    { employeId: 'douaa', primeCalculeeDzd: 6000 }, { employeId: 'ali', primeCalculeeDzd: 2500 },
  ];
  const fin = (r) => Object.fromEntries(r.lignes.map((l) => [l.employeId, l.primeFinaleDzd]));
  test('sous le budget : aucune réduction', () => {
    const r = plafonner(base, 90000, { primeMinDzd: 2500, arrondiDzd: 100 });
    assert.equal(r.regle, 'aucune');
    assert.equal(r.plafonne, false);
    assert.equal(r.totalCalculeDzd, 38500);
    assert.equal(r.totalFinalDzd, 38500);
    assert.deepEqual(fin(r), { wissem: 18000, ryma: 12000, douaa: 6000, ali: 2500 });
  });
  test('au-dessus du budget, minimums couverts : réduction proportionnelle de la part au-dessus du minimum', () => {
    const r = plafonner(base, 30000, { primeMinDzd: 2500, arrondiDzd: 100 });
    assert.equal(r.regle, 'reduction_au_dessus_minimum');
    assert.equal(r.plafonne, true);
    assert.deepEqual(fin(r), { wissem: 13300, ryma: 9100, douaa: 4900, ali: 2500 });
    assert.equal(r.totalFinalDzd, 29800);
    assert.equal(r.partConserveePct, 70.2);
  });
  test('budget plus petit que les minimums : réduction proportionnelle de tout (le plafond prime)', () => {
    const r = plafonner(base, 8000, { primeMinDzd: 2500, arrondiDzd: 100 });
    assert.equal(r.regle, 'reduction_totale');
    assert.deepEqual(fin(r), { wissem: 3700, ryma: 2400, douaa: 1200, ali: 500 });
    assert.equal(r.totalFinalDzd, 7800);
    assert.equal(r.partConserveePct, 20.8);
  });
  test('budget nul : tout à 0', () => {
    const r = plafonner(base, 0, { primeMinDzd: 2500, arrondiDzd: 100 });
    assert.equal(r.totalFinalDzd, 0);
    assert.ok(r.lignes.every((l) => l.primeFinaleDzd === 0));
  });
  test('les primes à 0 restent à 0 et ne comptent pas dans les minimums', () => {
    const r = plafonner([...base.slice(0, 2), { employeId: 'ali', primeCalculeeDzd: 0 }], 20000, { primeMinDzd: 2500, arrondiDzd: 1 });
    // T = 30000, G = 5000 ; part conservée = 15000 / 25000 = 0,6
    assert.deepEqual(fin(r), { wissem: 2500 + 9300, ryma: 2500 + 5700, ali: 0 });
    assert.equal(r.totalFinalDzd, 20000);
  });
  test('propriétés : jamais au-dessus du budget, ni de la prime calculée ; ordre conservé ; entiers', () => {
    let graine = 7;
    const alea = (n) => { graine = (graine * 1103515245 + 12345) % 2147483648; return graine % n; };
    const montants = [0, 2500, 6000, 12000, 18000];
    for (let k = 0; k < 500; k++) {
      const lignes = ['a', 'b', 'c', 'd'].map((id) => ({ employeId: id, primeCalculeeDzd: montants[alea(5)] }));
      const budget = alea(60000);
      const arr = [1, 10, 100][alea(3)];
      const r = plafonner(lignes, budget, { primeMinDzd: 2500, arrondiDzd: arr });
      assert.ok(r.totalFinalDzd <= Math.max(budget, 0) || r.regle === 'aucune', `budget ${budget}`);
      if (r.regle !== 'aucune') assert.ok(r.totalFinalDzd <= budget);
      const G = lignes.filter((l) => l.primeCalculeeDzd > 0).length * 2500;
      for (const [i, l] of r.lignes.entries()) {
        assert.ok(estEntier(l.primeFinaleDzd));
        assert.ok(l.primeFinaleDzd >= 0 && l.primeFinaleDzd <= lignes[i].primeCalculeeDzd);
        if (budget >= G && lignes[i].primeCalculeeDzd > 0) assert.ok(l.primeFinaleDzd >= 2500, 'minimum garanti si le budget le permet');
      }
      for (const x of r.lignes) for (const y of r.lignes) {
        const px = lignes.find((l) => l.employeId === x.employeId).primeCalculeeDzd;
        const py = lignes.find((l) => l.employeId === y.employeId).primeCalculeeDzd;
        if (px > py) assert.ok(x.primeFinaleDzd >= y.primeFinaleDzd, 'ordre conservé');
      }
    }
  });
});

describe('beneficeReelMois', () => {
  test('résultat du mois, primes payées réintégrées (pas de circularité)', () => {
    const r = beneficeReelMois({
      operations: [
        { statut: 'lance', jourExecution: '2026-11-05', prixDzd: 50000, budgetUsdCents: 10000, tauxAchat: 250 },
        { statut: 'probleme', jourExecution: '2026-11-06', prixDzd: 99999, budgetUsdCents: 0, tauxAchat: 250 },
        { statut: 'termine', jourExecution: '2026-12-01', prixDzd: 99999, budgetUsdCents: 0, tauxAchat: 250 },
      ],
      ventes: [{ date: '2026-11-10', prixDzd: 10000 }],
      depenses: [
        { date: '2026-11-03', categorie: 'loyer', montantDzd: 15000 },
        { date: '2026-11-28', categorie: 'prime', montantDzd: 6000 },
        { date: '2026-10-28', categorie: 'prime', montantDzd: 7000 },
      ],
    }, '2026-11');
    // CA 60000 − coût 25000 − dépenses 21000 = 14000 ; + primes 6000 = 20000
    assert.equal(r.resultatDzd, 14000);
    assert.equal(r.primesPayeesDzd, 6000);
    assert.equal(r.beneficeDzd, 20000);
  });
});

// ---------------------------------------------------------------------------
// Scénario complet (données FICTIVES)
// ---------------------------------------------------------------------------
const MOIS = '2026-11';
const emp = (id, extra = {}) => ({ id, nom: id, actif: true, chefId: null, objectifMensuel: 0, sansPrime: false, ...extra });
const EMPLOYES = [emp('wissem'), emp('douaa'), emp('ryma'), emp('ali'), emp('dirigeant', { sansPrime: true }), emp('ancien', { actif: false })];
const op = (id, executePar, extra = {}) => ({ id, executePar, statut: 'lance', jourExecution: '2026-11-12', nbErreurs: 0, verifiePar: null, ...extra });
function operations() {
  const ops = [];
  for (let i = 1; i <= 20; i++) {
    ops.push(op(`d${i}`, 'douaa', i <= 18 ? { statut: 'verifie', verifiePar: 'wissem' } : {}));
  }
  ops[0].nbErreurs = 1;                 // d1 : erreur imputable (relancée puis vérifiée)
  ops[1].nbErreurs = 1;                 // d2 : erreur déclarée non imputable
  for (let i = 1; i <= 10; i++) ops.push(op(`r${i}`, 'ryma', { statut: 'verifie', verifiePar: 'wissem' }));
  ops.push(op('a1', 'ali', { statut: 'probleme', nbErreurs: 1 }));
  for (let i = 1; i <= 4; i++) ops.push(op(`w${i}`, 'wissem', { statut: 'verifie', verifiePar: 'ryma' }));
  ops.push(op('hors', 'douaa', { jourExecution: '2026-10-31' }));
  return ops;
}
const RECLAMATIONS = [
  { id: 'rc1', date: '2026-11-15', executePar: 'douaa', statut: 'resolue', operationId: null },
  { id: 'rc2', date: '2026-11-16', executePar: 'ryma', statut: 'ouverte', operationId: null },
  { id: 'rc3', date: '2026-11-17', cible: 'compte', executePar: null, statut: 'resolue', operationId: null, clientId: null },
  { id: 'rc4', date: '2026-10-17', executePar: 'douaa', statut: 'ouverte', operationId: null },
];
const TACHES = [{ employeId: 'ryma', date: '2026-11-20', nombre: 10 }];
const ABSENCES = [
  { employeId: 'ryma', date: '2026-11-10', justifiee: true },
  { employeId: 'ali', date: '2026-11-11', justifiee: false },
  { employeId: 'ali', date: '2026-11-12', justifiee: false },
  { employeId: 'ali', date: '2026-10-12', justifiee: false },
];
const SAISIES = {
  douaa: { retards: 1, exclusionsOps: ['d2'], justification: 'Volume au-dessus de l’objectif, une erreur.' },
  ryma: { exclusionsRecl: ['rc2'], justification: 'Réclamation rc2 : panne Meta, non imputable.' },
  ali: { justification: 'Deux absences non justifiées.' },
  wissem: { ajustement: 2, justification: 'Formation de Ali assurée (+2).' },
};
const entree = (extra = {}) => ({
  mois: MOIS, employes: EMPLOYES, operations: operations(), reclamations: RECLAMATIONS, tachesPerf: TACHES,
  absences: ABSENCES, saisies: SAISIES, reglage: PE, ...extra,
});
const parId = (lignes) => Object.fromEntries(lignes.map((l) => [l.employeId, l]));

describe('posteDe', () => {
  test('poste réglé ; « aucun », sans prime, inactif ou inconnu → null', () => {
    assert.equal(posteDe(emp('wissem'), PE), 'gerante');
    assert.equal(posteDe(emp('ali'), PE), 'media_buyer');
    assert.equal(posteDe(emp('dirigeant', { sansPrime: true }), PE), null);
    assert.equal(posteDe(emp('douaa', { actif: false }), PE), null);
    assert.equal(posteDe(emp('emp_x'), PE), null);
    assert.equal(posteDe(emp('ali'), { ...PE, postes: { ...PE.postes, ali: 'aucun' } }), null);
  });
});

describe('evaluerEmployes — scénario fictif', () => {
  const L = parId(evaluerEmployes(entree()));
  test('seuls les 4 employés évalués (dirigeant sans prime, inactif ignoré)', () => {
    assert.deepEqual(Object.keys(L).sort(), ['ali', 'douaa', 'ryma', 'wissem']);
  });
  test('Douaa (media buyer) : qualité 56, productivité 100, assiduité 95 → 79 → palier 2 → 6 000', () => {
    const d = L.douaa;
    assert.equal(d.poste, 'media_buyer');
    assert.equal(d.mesures.executes, 20);
    assert.equal(d.mesures.erreursOps, 1);
    assert.equal(d.mesures.erreursExclues, 1);
    assert.equal(d.mesures.reclamationsImputables, 1);
    assert.equal(d.mesures.volume, 20);
    assert.equal(d.mesures.objectif, 13);
    assert.equal(d.mesures.objectifSource, 'relatif');
    assert.deepEqual(d.scores, { qualite: 56, productivite: 100, assiduite: 95 });
    assert.equal(d.total, 79);
    assert.equal(d.palier, 2);
    assert.equal(d.primeCalculeeDzd, 6000);
  });
  test('Ryma : absence justifiée sans pénalité, réclamation non imputable exclue → 100 → plafonnée au palier 3', () => {
    const r = L.ryma;
    assert.equal(r.mesures.volume, 20);
    assert.equal(r.mesures.absencesJustifiees, 1);
    assert.equal(r.mesures.objectifEffectif, 13);
    assert.equal(r.mesures.reclamationsImputables, 0);
    assert.deepEqual(r.scores, { qualite: 100, productivite: 100, assiduite: 100 });
    assert.equal(r.total, 100);
    assert.equal(r.palier, 3);
    assert.equal(r.palierPlafonne, true);
    assert.equal(r.primeCalculeeDzd, 12000);
  });
  test('Ali : sous le palier 1 → aucune prime', () => {
    const a = L.ali;
    assert.equal(a.mesures.executes, 1);
    assert.equal(a.mesures.volume, 0);
    assert.equal(a.mesures.absencesNonJustifiees, 2);
    assert.equal(a.mesures.objectifEffectif, 12);
    assert.deepEqual(a.scores, { qualite: 0, productivite: 0, assiduite: 50 });
    assert.equal(a.total, 8);
    assert.equal(a.palier, 0);
    assert.equal(a.primeCalculeeDzd, 0);
  });
  test('Wissem (gérante) : critères de responsabilité + ajustement +2 → 84 → palier 3', () => {
    const w = L.wissem;
    assert.equal(w.poste, 'gerante');
    assert.equal(w.mesures.objectif, 7);
    assert.equal(w.mesures.opsEquipe, 34);
    assert.equal(w.mesures.opsVerifiees, 32);
    assert.equal(w.mesures.reclamationsTotal, 3);
    assert.equal(w.mesures.reclamationsResolues, 2);
    assert.deepEqual(w.scores, { qualite: 100, productivite: 57, verifications: 98, suivi: 67, equipe: 67, assiduite: 100 });
    assert.equal(w.scoreBrut, 82);
    assert.equal(w.ajustement, 2);
    assert.equal(w.total, 84);
    assert.equal(w.palier, 3);
    assert.equal(w.primeCalculeeDzd, 12000);
  });
  test('tous les scores et montants sont des entiers', () => {
    for (const l of Object.values(L)) {
      for (const v of Object.values(l.scores)) assert.ok(v === null || estEntier(v));
      for (const k of ['scoreBrut', 'total', 'palier', 'primeCalculeeDzd', 'ajustement']) assert.ok(estEntier(l[k]), k);
    }
  });
  test('ajustement borné à ±ajustementMax ; total borné à [0, 100]', () => {
    const r = parId(evaluerEmployes(entree({ saisies: { ...SAISIES, ali: { ajustement: 50 }, ryma: { ...SAISIES.ryma, ajustement: 3 } } })));
    assert.equal(r.ali.ajustement, 5);
    assert.equal(r.ali.total, 13);
    assert.equal(r.ryma.total, 100);
    const r2 = parId(evaluerEmployes(entree({ saisies: { ali: { ajustement: -50 } } })));
    assert.equal(r2.ali.ajustement, -5);
    assert.equal(r2.ali.total, 3);
  });
  test('sans exclusion, l\'erreur « organisationnelle » pénalise : l\'option du responsable la neutralise', () => {
    const sans = parId(evaluerEmployes(entree({ saisies: {} })));
    assert.equal(sans.douaa.mesures.erreursOps, 2);
    assert.ok(sans.douaa.scores.qualite < L.douaa.scores.qualite);
    assert.ok(sans.ryma.scores.qualite < 100);
  });
  test('une réclamation liée à une opération déjà en erreur ne compte pas deux fois', () => {
    const recl = [{ id: 'x', date: '2026-11-15', executePar: 'douaa', statut: 'ouverte', operationId: 'd1' }];
    const r = parId(evaluerEmployes(entree({ reclamations: recl, saisies: {} })));
    assert.equal(r.douaa.mesures.reclamationsImputables, 0);
  });
  test('objectif de la fiche employé prioritaire sur l\'objectif relatif', () => {
    const employes = EMPLOYES.map((e) => (e.id === 'douaa' ? { ...e, objectifMensuel: 40 } : e));
    const r = parId(evaluerEmployes(entree({ employes })));
    assert.equal(r.douaa.mesures.objectifSource, 'employe');
    assert.equal(r.douaa.mesures.objectif, 40);
    assert.equal(r.douaa.scores.productivite, 50);
  });
  test('objectif du réglage si la fiche n\'en a pas', () => {
    const r = parId(evaluerEmployes(entree({ reglage: { ...PE, objectifs: { media_buyer: 80, gerante: 0 } } })));
    assert.equal(r.douaa.mesures.objectifSource, 'reglage');
    assert.equal(r.douaa.scores.productivite, 25);
  });
  test('aucune donnée de travail mesurable → total 0 (l\'assiduité seule ne donne pas de prime)', () => {
    const r = parId(evaluerEmployes(entree({ operations: [], tachesPerf: [], reclamations: [], saisies: {} })));
    assert.equal(r.douaa.total, 0);
    assert.ok(r.douaa.manquants.includes('aucune_mesure'));
    assert.equal(r.douaa.primeCalculeeDzd, 0);
  });
  test('critère non mesurable : poids redistribués sur les critères mesurés', () => {
    // Gérante sans aucune réclamation dans le mois : suivi non mesurable.
    const r = parId(evaluerEmployes(entree({ reclamations: [] })));
    assert.equal(r.wissem.scores.suivi, null);
    // (15×100 + 15×57 + 20×98 + 20×67 + 15×100) / 85 = 7155 / 85 = 84,18 → 84
    assert.equal(r.wissem.scoreBrut, 84);
  });
});

describe('evaluerMois', () => {
  test('bénéfice 600 000 : budget 90 000, aucune réduction', () => {
    const e = evaluerMois(entree({ beneficeDzd: 600000 }));
    assert.equal(e.budget.budgetDzd, 90000);
    assert.equal(e.budget.totalCalculeDzd, 30000);
    assert.equal(e.budget.totalFinalDzd, 30000);
    assert.equal(e.budget.margeDzd, 60000);
    assert.equal(e.budget.regle, 'aucune');
  });
  test('bénéfice 150 000 : budget 22 500, réduction transparente', () => {
    const e = evaluerMois(entree({ beneficeDzd: 150000 }));
    const L = parId(e.lignes);
    assert.equal(e.budget.budgetDzd, 22500);
    assert.equal(e.budget.regle, 'reduction_au_dessus_minimum');
    assert.equal(L.douaa.primeFinaleDzd, 4800);
    assert.equal(L.ryma.primeFinaleDzd, 8800);
    assert.equal(L.wissem.primeFinaleDzd, 8800);
    assert.equal(L.ali.primeFinaleDzd, 0);
    assert.equal(e.budget.totalFinalDzd, 22400);
    assert.ok(e.budget.totalFinalDzd <= e.budget.budgetDzd);
  });
  test('tout le monde excellent et bénéfice faible : le plafond n\'est jamais dépassé', () => {
    const tous4 = { ...PE, palierMax: { gerante: 4, media_buyer: 4 } };
    for (const benef of [0, 50000, 100000, 200000, 400000, 600000, 1000000]) {
      const e = evaluerMois(entree({ beneficeDzd: benef, reglage: tous4 }));
      assert.ok(e.budget.totalFinalDzd <= budgetPrimes(benef, 15), `bénéfice ${benef}`);
      for (const l of e.lignes) assert.ok(l.primeFinaleDzd <= 18000);
    }
  });
});

describe('validation, figeage, paie, historique', () => {
  test('justification obligatoire (au moins N caractères) pour chaque employé évalué', () => {
    const e = evaluerMois(entree({ beneficeDzd: 600000 }));
    assert.deepEqual(erreursValidation(e, SAISIES), []);
    const manque = erreursValidation(e, { ...SAISIES, ali: { justification: '  court ' } });
    assert.deepEqual(manque, [{ employeId: 'ali', code: 'justification_requise' }]);
    assert.ok(LONGUEUR_MIN_JUSTIFICATION >= 10);
    assert.deepEqual(erreursValidation({ lignes: [], budget: e.budget }, {}), [{ employeId: null, code: 'aucun_employe' }]);
  });
  test('resultatAFiger : objet simple, entiers, aucune valeur undefined', () => {
    const e = evaluerMois(entree({ beneficeDzd: 150000 }));
    const r = resultatAFiger(e, PE);
    assert.equal(r.budgetDzd, 22500);
    assert.equal(r.lignes.douaa.primeFinaleDzd, 4800);
    assert.equal(r.partConserveeDixiemes, 667);
    assert.deepEqual(r.paliers, PE.paliers);
    const parcourir = (v, chemin) => {
      assert.notEqual(v, undefined, chemin);
      if (typeof v === 'number') assert.ok(Number.isSafeInteger(v), `${chemin} = ${v}`);
      if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) parcourir(x, `${chemin}.${k}`);
    };
    parcourir(r, 'resultat');
  });
  test('primesPourPaie : seulement si le mois est validé', () => {
    const e = evaluerMois(entree({ beneficeDzd: 600000 }));
    const doc = { etat: 'valide', resultat: resultatAFiger(e, PE) };
    const m = primesPourPaie(doc);
    assert.equal(m.get('ryma'), 12000);
    assert.equal(m.get('ali'), 0);
    assert.equal(primesPourPaie({ ...doc, etat: 'brouillon' }), null);
    assert.equal(primesPourPaie(null), null);
  });
  test('historique : mois décroissants, brouillons signalés', () => {
    const e = evaluerMois(entree({ beneficeDzd: 600000 }));
    const h = historique([
      { id: '2026-10', mois: '2026-10', etat: 'valide', valideLe: 1, resultat: resultatAFiger(e, PE) },
      { id: '2026-11', mois: '2026-11', etat: 'brouillon', resultat: null },
      { id: 'x', mois: 'pas-un-mois', etat: 'valide' },
    ]);
    assert.deepEqual(h.map((x) => x.mois), ['2026-11', '2026-10']);
    assert.equal(h[0].etat, 'brouillon');
    assert.equal(h[1].totalFinalDzd, 30000);
    assert.equal(h[1].lignes.find((l) => l.employeId === 'ryma').primeFinaleDzd, 12000);
  });
});

describe('saisies du responsable', () => {
  test('validerSaisiesEvaluation : bornes et types', () => {
    assert.equal(validerSaisiesEvaluation(SAISIES).ok, true);
    const champs = (s) => validerSaisiesEvaluation(s).erreurs.map((e) => e.champ);
    assert.deepEqual(champs({ ali: { retards: -1 } }), ['ali.retards']);
    assert.deepEqual(champs({ ali: { retards: 1.5 } }), ['ali.retards']);
    assert.deepEqual(champs({ ali: { ajustement: 21 } }), ['ali.ajustement']);
    assert.deepEqual(champs({ ali: { justification: 'x'.repeat(1001) } }), ['ali.justification']);
    assert.deepEqual(champs({ ali: { exclusionsOps: ['ok', 'pas/sûr'] } }), ['ali.exclusionsOps']);
    assert.deepEqual(champs({ 'a/b': {} }), ['a/b']);
    assert.equal(validerSaisiesEvaluation(null).ok, false);
  });
  test('normaliserSaisies : forme complète ; trace posée quand la justification change', () => {
    const n = normaliserSaisies({ ali: { retards: 2, justification: '  Deux retards notés.  ', exclusionsOps: ['o1', 'o1', 'o2'] } }, { uid: 'u1', now: 1000 });
    assert.deepEqual(n.ali, { retards: 2, ajustement: 0, justification: 'Deux retards notés.', exclusionsOps: ['o1', 'o2'], exclusionsRecl: [],
      justifieLe: 1000, justifieParUid: 'u1' });
    const n2 = normaliserSaisies({ ali: { retards: 3, justification: 'Deux retards notés.' } }, { anciennes: n, uid: 'u2', now: 2000 });
    assert.equal(n2.ali.justifieLe, 1000, 'texte inchangé : trace gardée');
    assert.equal(n2.ali.justifieParUid, 'u1');
    const n3 = normaliserSaisies({ ali: { justification: 'Autre texte complet.' } }, { anciennes: n, uid: 'u2', now: 3000 });
    assert.equal(n3.ali.justifieLe, 3000);
    assert.equal(n3.ali.justifieParUid, 'u2');
    for (const v of Object.values(n3.ali)) assert.notEqual(v, undefined);
  });
});
