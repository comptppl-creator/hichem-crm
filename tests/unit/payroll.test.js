import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  joursAbsenceNonJustifies, retenueAvance, fichePaie, ficheFigee, avertissementPaiement,
} from '../../src/core/payroll.js';

const abs = (date, justifiee = false, employeId = 'douaa') => ({ id: `${employeId}_${date}`, employeId, date, justifiee, motif: '' });
const dep = (categorie, montantDzd, extra = {}) => ({ categorie, montantDzd, employeId: 'douaa', periode: '2026-12', caisse: 'liquide', ...extra });
const avance = (extra = {}) => ({ id: 'av_1', employeId: 'douaa', montantDzd: 30000, mois: 3, debut: '2026-12', actif: true, ...extra });

describe('joursAbsenceNonJustifies', () => {
  test('compte les non justifiées du mois et de l\'employé', () => {
    const a = [abs('2026-12-01'), abs('2026-12-02'), abs('2026-12-03', true), abs('2026-11-30'), abs('2027-01-01'), abs('2026-12-05', false, 'ryma')];
    assert.equal(joursAbsenceNonJustifies(a, 'douaa', '2026-12'), 2);
    assert.equal(joursAbsenceNonJustifies(a, 'ryma', '2026-12'), 1);
    assert.equal(joursAbsenceNonJustifies(a, 'wissem', '2026-12'), 0);
  });
  test('un jour compte une fois', () => {
    assert.equal(joursAbsenceNonJustifies([abs('2026-12-01'), abs('2026-12-01')], 'douaa', '2026-12'), 1);
  });
  test('justifiee absente = non justifiée ; liste vide ou nulle', () => {
    assert.equal(joursAbsenceNonJustifies([{ employeId: 'douaa', date: '2026-12-09' }], 'douaa', '2026-12'), 1);
    assert.equal(joursAbsenceNonJustifies([], 'douaa', '2026-12'), 0);
    assert.equal(joursAbsenceNonJustifies(null, 'douaa', '2026-12'), 0);
  });
  test('février (28 j) et mois de 31 j', () => {
    const fev = Array.from({ length: 28 }, (_, i) => abs(`2027-02-${String(i + 1).padStart(2, '0')}`));
    assert.equal(joursAbsenceNonJustifies(fev, 'douaa', '2027-02'), 28);
    const dec = Array.from({ length: 31 }, (_, i) => abs(`2026-12-${String(i + 1).padStart(2, '0')}`));
    assert.equal(joursAbsenceNonJustifies(dec, 'douaa', '2026-12'), 31);
  });
});

describe('retenueAvance', () => {
  test('30 000 sur 3 mois dès 2026-12 : 10 000 en déc., janv., févr. ; rien en mars ni avant', () => {
    assert.equal(retenueAvance(avance(), '2026-11'), 0);
    assert.equal(retenueAvance(avance(), '2026-12'), 10000);
    assert.equal(retenueAvance(avance(), '2027-01'), 10000);
    assert.equal(retenueAvance(avance(), '2027-02'), 10000);
    assert.equal(retenueAvance(avance(), '2027-03'), 0);
  });
  test('10 000 / 3 → 3334, 3333, 3333 (somme exacte)', () => {
    const a = avance({ montantDzd: 10000 });
    const r = ['2026-12', '2027-01', '2027-02'].map((m) => retenueAvance(a, m));
    assert.deepEqual(r, [3334, 3333, 3333]);
    assert.equal(r.reduce((x, y) => x + y), 10000);
  });
  test('reste réparti sur les premiers mois : 11 / 4 → 3, 3, 3, 2', () => {
    const a = avance({ montantDzd: 11, mois: 4 });
    assert.deepEqual(['2026-12', '2027-01', '2027-02', '2027-03'].map((m) => retenueAvance(a, m)), [3, 3, 3, 2]);
  });
  test('1 mois et 24 mois', () => {
    assert.equal(retenueAvance(avance({ mois: 1 }), '2026-12'), 30000);
    assert.equal(retenueAvance(avance({ mois: 1 }), '2027-01'), 0);
    const a = avance({ montantDzd: 24001, mois: 24 });
    let total = 0;
    for (let k = 0; k < 24; k++) {
      const mois = `${2026 + Math.floor((11 + k) / 12)}-${String(((11 + k) % 12) + 1).padStart(2, '0')}`;
      total += retenueAvance(a, mois);
    }
    assert.equal(total, 24001);
    assert.equal(retenueAvance(a, '2028-11'), 1000); // 24e mois
    assert.equal(retenueAvance(a, '2028-12'), 0);    // 25e mois
  });
  test('inactive (arrêtée) : 0', () => {
    assert.equal(retenueAvance(avance({ actif: false }), '2026-12'), 0);
  });
  test('données invalides : 0', () => {
    assert.equal(retenueAvance(null, '2026-12'), 0);
    assert.equal(retenueAvance(avance({ mois: 0 }), '2026-12'), 0);
    assert.equal(retenueAvance(avance({ montantDzd: 0 }), '2026-12'), 0);
    assert.equal(retenueAvance(avance({ montantDzd: -5000 }), '2026-12'), 0);
    assert.equal(retenueAvance(avance({ montantDzd: 100.5 }), '2026-12'), 0);
    assert.equal(retenueAvance(avance({ debut: '2026-13' }), '2026-12'), 0);
    assert.equal(retenueAvance(avance(), 'décembre'), 0);
  });
});

describe('fichePaie', () => {
  test('exemple du contrat : base 40 000, 2 absences, prime 5 000, avance 10 000, payé 20 000', () => {
    const f = fichePaie({
      employeId: 'douaa', mois: '2026-12', salaireBaseDzd: 40000, primeEquipeDzd: 5000,
      depenses: [dep('salaire', 15000), dep('acompte', 5000), dep('avance_salaire', 30000, { avanceId: 'av_1' })],
      absences: [abs('2026-12-03'), abs('2026-12-04'), abs('2026-12-05', true)],
      avances: [avance()],
    });
    assert.deepEqual(f, {
      employeId: 'douaa', mois: '2026-12', baseDzd: 40000, primeEquipeDzd: 5000, primesManuellesDzd: 0, indemnitePanierDzd: 0, indemniteTransportDzd: 0,
      joursAbsence: 2, retenueAbsenceDzd: 2667, retenueAvancesDzd: 10000, avanceEcheanceDzd: 10000, avanceReporteeDzd: 0, avanceResteDzd: 0, brutDzd: 45000,
      // non déclaré : aucune retenue légale (mêmes chiffres qu'avant)
      declareCnas: false, soumisDzd: 42333, indemnitesDzd: 0, cnasDzd: 0, imposableDzd: 42333, irgDzd: 0, salaireNetDzd: 42333, chargesPatronalesDzd: 0,
      netDzd: 32333, payeDzd: 20000, resteDzd: 12333, statut: 'partiel',
    });
  });
  test('salarié déclaré : un seul salaire — brut, CNAS 9 %, imposable, IRG au barème, net, avances, net à payer', () => {
    const f = fichePaie({ employeId: 'douaa', mois: '2026-12', salaireBaseDzd: 46000, primeEquipeDzd: 18000, declareCnas: true });
    assert.equal(f.brutDzd, 64000);
    assert.equal(f.soumisDzd, 64000);
    assert.equal(f.cnasDzd, 5760);
    assert.equal(f.imposableDzd, 58240);
    assert.equal(f.irgDzd, 8025);
    assert.equal(f.salaireNetDzd, 50215);
    assert.equal(f.netDzd, 50215);
    assert.equal(f.chargesPatronalesDzd, 16640);
    // cohérence de bout en bout
    assert.equal(f.netDzd, f.brutDzd - f.retenueAbsenceDzd - f.cnasDzd - f.irgDzd - f.retenueAvancesDzd);
  });
  test('panier et transport : dans le total, HORS CNAS, mais imposables à l\'IRG (exemple : 64 000 découpés)', () => {
    const f = fichePaie({ employeId: 'douaa', mois: '2026-12', salaireBaseDzd: 25000, primeEquipeDzd: 18000, declareCnas: true,
      indemnitePanierDzd: 12000, indemniteTransportDzd: 9000 });
    assert.equal(f.brutDzd, 64000);
    assert.equal(f.soumisDzd, 43000);           // cotisable : base + prime
    assert.equal(f.indemnitesDzd, 21000);
    assert.equal(f.cnasDzd, 3870);              // 9 % de 43 000 seulement
    assert.equal(f.imposableDzd, 43000 - 3870 + 21000);
    assert.equal(f.irgDzd, 8535);               // barème sur 60 130 imposables
    assert.equal(f.netDzd, f.brutDzd - f.cnasDzd - f.irgDzd);
    assert.equal(f.chargesPatronalesDzd, 11180);
    // non déclaré : aucune retenue, indemnités payées
    const n = fichePaie({ employeId: 'douaa', mois: '2026-12', salaireBaseDzd: 25000, indemnitePanierDzd: 5000 });
    assert.equal(n.netDzd, 30000);
  });
  test('salarié déclaré : absences et avances retenues APRÈS les retenues légales, jamais de net négatif', () => {
    const f = fichePaie({
      employeId: 'douaa', mois: '2026-12', salaireBaseDzd: 30000, declareCnas: true,
      absences: [abs('2026-12-03')], avances: [{ id: 'av', employeId: 'douaa', actif: true, montantDzd: 100000, mois: 1, debut: '2026-12' }],
    });
    assert.equal(f.soumisDzd, 29000);
    assert.equal(f.cnasDzd, 2610);
    assert.equal(f.irgDzd, 0);           // 26 390 imposables : exonéré (≤ 30 000)
    assert.equal(f.retenueAvancesDzd, 26390);
    assert.equal(f.avanceResteDzd, 100000 - 26390);
    assert.equal(f.netDzd, 0);
  });
  test('base/30 même en février (décision D6) et en mois de 31 jours', () => {
    const fev = fichePaie({ employeId: 'douaa', mois: '2027-02', salaireBaseDzd: 30000, absences: [abs('2027-02-10')] });
    assert.equal(fev.retenueAbsenceDzd, 1000);
    const dec = fichePaie({ employeId: 'douaa', mois: '2026-12', salaireBaseDzd: 30000, absences: [abs('2026-12-31')] });
    assert.equal(dec.retenueAbsenceDzd, 1000);
  });
  test('arrondi demi vers le haut : 45 000 × 1/30 = 1 500 ; 40 001 × 1 / 30 = 1333,37 → 1 333', () => {
    assert.equal(fichePaie({ employeId: 'douaa', mois: '2026-12', salaireBaseDzd: 40001, absences: [abs('2026-12-01')] }).retenueAbsenceDzd, 1333);
    assert.equal(fichePaie({ employeId: 'douaa', mois: '2026-12', salaireBaseDzd: 45, absences: [abs('2026-12-01')] }).retenueAbsenceDzd, 2); // 1,5 → 2
  });
  test('primes manuelles : dans le brut et dans le payé', () => {
    const f = fichePaie({ employeId: 'douaa', mois: '2026-12', salaireBaseDzd: 40000, depenses: [dep('prime', 3000), dep('salaire', 43000)] });
    assert.equal(f.primesManuellesDzd, 3000);
    assert.equal(f.brutDzd, 43000);
    assert.equal(f.payeDzd, 46000);
    assert.equal(f.resteDzd, -3000);
    assert.equal(f.statut, 'trop_paye');
  });
  test('soldé', () => {
    const f = fichePaie({ employeId: 'douaa', mois: '2026-12', salaireBaseDzd: 40000, depenses: [dep('salaire', 40000)] });
    assert.equal(f.resteDzd, 0);
    assert.equal(f.statut, 'solde');
  });
  test('non payé', () => {
    assert.equal(fichePaie({ employeId: 'douaa', mois: '2026-12', salaireBaseDzd: 40000 }).statut, 'non_paye');
  });
  test('rien : net 0 et payé 0 (salarié sans contrat)', () => {
    const f = fichePaie({ employeId: 'douaa', mois: '2026-12', salaireBaseDzd: 0 });
    assert.equal(f.netDzd, 0);
    assert.equal(f.statut, 'rien');
  });
  test('net jamais négatif : 30 absences + avance', () => {
    const absences = Array.from({ length: 31 }, (_, i) => abs(`2026-12-${String(i + 1).padStart(2, '0')}`));
    const f = fichePaie({ employeId: 'douaa', mois: '2026-12', salaireBaseDzd: 30000, absences, avances: [avance()] });
    assert.equal(f.joursAbsence, 31);
    assert.equal(f.retenueAbsenceDzd, 31000);
    assert.equal(f.netDzd, 0);
    assert.equal(f.statut, 'rien');
  });
  test('net 0 mais acompte versé : trop payé', () => {
    const absences = Array.from({ length: 30 }, (_, i) => abs(`2026-12-${String(i + 1).padStart(2, '0')}`));
    const f = fichePaie({ employeId: 'douaa', mois: '2026-12', salaireBaseDzd: 30000, absences, depenses: [dep('acompte', 5000)] });
    assert.equal(f.netDzd, 0);
    assert.equal(f.statut, 'trop_paye');
  });
  test('filtre employé et période ; avance_salaire et autres catégories exclues du payé', () => {
    const f = fichePaie({
      employeId: 'douaa', mois: '2026-12', salaireBaseDzd: 40000,
      depenses: [dep('salaire', 10000), dep('salaire', 9999, { employeId: 'ryma' }), dep('salaire', 7777, { periode: '2026-11' }),
        dep('avance_salaire', 30000), dep('autre', 500), dep('salaire', 12.5)],
      avances: [avance({ employeId: 'ryma' })],
    });
    assert.equal(f.payeDzd, 10000);
    assert.equal(f.retenueAvancesDzd, 0);
  });
  test('plusieurs avances cumulées, dont une arrêtée', () => {
    const f = fichePaie({ employeId: 'douaa', mois: '2027-01', salaireBaseDzd: 50000,
      avances: [avance(), avance({ id: 'av_2', montantDzd: 6000, mois: 2, debut: '2027-01' }), avance({ id: 'av_3', actif: false })] });
    assert.equal(f.retenueAvancesDzd, 13000);
    assert.equal(f.netDzd, 37000);
  });
  test('montants invalides ou négatifs → 0', () => {
    const f = fichePaie({ employeId: 'douaa', mois: '2026-12', salaireBaseDzd: -1000, primeEquipeDzd: 12.5 });
    assert.equal(f.baseDzd, 0);
    assert.equal(f.primeEquipeDzd, 0);
    assert.equal(f.brutDzd, 0);
  });
  test('arguments vides', () => {
    const f = fichePaie({ employeId: 'x', mois: '2026-12' });
    assert.equal(f.statut, 'rien');
    assert.equal(f.joursAbsence, 0);
  });
});

describe('avance arrêtée', () => {
  test('les mois passés gardent leur retenue, plus rien à partir du mois d\'arrêt', () => {
    const a = { actif: true, debut: '2026-10', mois: 3, montantDzd: 9000, arretMois: '2026-12' };
    assert.deepEqual(['2026-10', '2026-11', '2026-12'].map((m) => retenueAvance(a, m)), [3000, 3000, 0]);
  });
});

describe('ficheFigee', () => {
  const figee = {
    employeId: 'douaa', mois: '2026-12', baseDzd: 40000, primeEquipeDzd: 5000, primesManuellesDzd: 0, joursAbsence: 2,
    retenueAbsenceDzd: 2667, retenueAvancesDzd: 10000, brutDzd: 45000, netDzd: 32333, payeDzd: 0, resteDzd: 32333, statut: 'non_paye',
  };
  test('garde les montants figés, recalcule payé/reste/statut', () => {
    const r = ficheFigee(figee, [dep('salaire', 20000), dep('acompte', 2333)]);
    assert.deepEqual(r, { ...figee, payeDzd: 22333, resteDzd: 10000, statut: 'partiel' });
  });
  test('soldé puis trop payé', () => {
    assert.equal(ficheFigee(figee, [dep('salaire', 32333)]).statut, 'solde');
    assert.equal(ficheFigee(figee, [dep('salaire', 32334)]).statut, 'trop_paye');
  });
  test('une prime versée après le gel s\'ajoute au net, elle ne diminue pas le salaire dû', () => {
    const r = ficheFigee(figee, [dep('prime', 5000)]);
    assert.equal(r.netDzd, 37333);
    assert.equal(r.brutDzd, 50000);
    assert.equal(r.primesManuellesDzd, 5000);
    assert.equal(r.resteDzd, 32333);
  });
  test('les absences ajoutées après le gel ne changent rien', () => {
    const r = ficheFigee(figee, []);
    assert.equal(r.retenueAbsenceDzd, 2667);
    assert.equal(r.netDzd, 32333);
    assert.equal(r.statut, 'non_paye');
  });
  test('ne modifie pas la ligne', () => {
    const copie = structuredClone(figee);
    ficheFigee(figee, [dep('salaire', 1)]);
    assert.deepEqual(figee, copie);
  });
});

describe('avertissementPaiement', () => {
  const fiche = { netDzd: 32333, payeDzd: 20000 };
  test('dépassement salaire / acompte', () => {
    assert.equal(avertissementPaiement(fiche, 12334, 'salaire'), 'depassement');
    assert.equal(avertissementPaiement(fiche, 12334, 'acompte'), 'depassement');
  });
  test('pile le reste : pas d\'avertissement', () => {
    assert.equal(avertissementPaiement(fiche, 12333, 'salaire'), null);
  });
  test('prime et avance : jamais', () => {
    assert.equal(avertissementPaiement(fiche, 999999, 'prime'), null);
    assert.equal(avertissementPaiement(fiche, 999999, 'avance_salaire'), null);
  });
  test('net 0 : tout versement dépasse', () => {
    assert.equal(avertissementPaiement({ netDzd: 0, payeDzd: 0 }, 1, 'salaire'), 'depassement');
    assert.equal(avertissementPaiement({ netDzd: 0, payeDzd: 0 }, 0, 'salaire'), null);
  });
});

describe('fichePaie : avance supérieure au salaire (report, jamais perdue)', () => {
  const f = (mois, base, extra = {}) => fichePaie({ employeId: 'douaa', mois, salaireBaseDzd: base, ...extra });
  test('avance < salaire : retenue entière, rien à reporter', () => {
    const r = f('2026-12', 40000, { avances: [avance({ montantDzd: 10000, mois: 1 })] });
    assert.equal(r.retenueAvancesDzd, 10000);
    assert.equal(r.avanceResteDzd, 0);
    assert.equal(r.netDzd, 30000);
  });
  test('avance = salaire : net 0, rien à reporter', () => {
    const r = f('2026-12', 40000, { avances: [avance({ montantDzd: 40000, mois: 1 })] });
    assert.equal(r.retenueAvancesDzd, 40000);
    assert.equal(r.avanceResteDzd, 0);
    assert.equal(r.netDzd, 0);
  });
  test('avance > salaire sur 3 mois : le surplus est reporté puis retenu, total exact', () => {
    const av = avance({ montantDzd: 150000, mois: 1 }); // 150 000 dus en 1 mois, salaire 40 000
    const r1 = f('2026-12', 40000, { avances: [av] });
    assert.deepEqual([r1.avanceEcheanceDzd, r1.retenueAvancesDzd, r1.avanceResteDzd, r1.netDzd], [150000, 40000, 110000, 0]);
    const r2 = f('2027-01', 40000, { avances: [av], avanceReporteeDzd: r1.avanceResteDzd });
    assert.deepEqual([r2.retenueAvancesDzd, r2.avanceResteDzd, r2.netDzd], [40000, 70000, 0]);
    const r3 = f('2027-02', 40000, { avances: [av], avanceReporteeDzd: r2.avanceResteDzd });
    assert.deepEqual([r3.retenueAvancesDzd, r3.avanceResteDzd], [40000, 30000]);
    const r4 = f('2027-03', 50000, { avances: [av], avanceReporteeDzd: r3.avanceResteDzd });
    assert.deepEqual([r4.retenueAvancesDzd, r4.avanceResteDzd, r4.netDzd], [30000, 0, 20000]);
    assert.equal(r1.retenueAvancesDzd + r2.retenueAvancesDzd + r3.retenueAvancesDzd + r4.retenueAvancesDzd, 150000);
  });
  test('report seul (échéancier terminé) + échéance du mois s\'additionnent', () => {
    const r = f('2027-05', 30000, { avanceReporteeDzd: 12000 });
    assert.equal(r.retenueAvancesDzd, 12000);
    assert.equal(r.netDzd, 18000);
    const r2 = f('2027-01', 30000, { avances: [avance()], avanceReporteeDzd: 25000 }); // 10 000 + 25 000 > 30 000
    assert.deepEqual([r2.retenueAvancesDzd, r2.avanceResteDzd, r2.netDzd], [30000, 5000, 0]);
  });
  test('absences d\'abord : la capacité = brut − absences ; report invalide ignoré', () => {
    const r = f('2026-12', 30000, { absences: [abs('2026-12-01'), abs('2026-12-02')], avances: [avance({ montantDzd: 30000, mois: 1 })], avanceReporteeDzd: -5 });
    assert.equal(r.retenueAbsenceDzd, 2000);
    assert.equal(r.retenueAvancesDzd, 28000);
    assert.equal(r.avanceResteDzd, 2000);
    assert.equal(r.netDzd, 0);
  });
  test('annulation : avance inactive → plus de retenue ; sans report, pas de reste', () => {
    const r = f('2026-12', 40000, { avances: [avance({ actif: false })] });
    assert.equal(r.retenueAvancesDzd, 0);
    assert.equal(r.avanceResteDzd, 0);
    assert.equal(r.netDzd, 40000);
  });
  test('paie figée : les lignes déjà figées gardent net, retenue et reste', () => {
    const ligne = f('2026-12', 40000, { avances: [avance({ montantDzd: 90000, mois: 1 })] });
    const fig = ficheFigee(ligne, []);
    assert.equal(fig.retenueAvancesDzd, 40000);
    assert.equal(fig.avanceResteDzd, 50000);
    assert.equal(fig.netDzd, 0);
  });
});
