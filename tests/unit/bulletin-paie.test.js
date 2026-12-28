import test from 'node:test';
import assert from 'node:assert/strict';
import {
  peutOuvrirBulletin, numeroBulletin, numeroRecuPaie, paiementsEmploye, donneesBulletin, donneesRecuPaie, posteImprimable,
} from '../../src/core/bulletin-paie.js';
import { fichePaie, ficheFigee } from '../../src/core/payroll.js';

// Données inventées.
const employe = { id: 'emp_a', nom: 'Employé Test' };
const depenses = [
  { id: 'dep_2', employeId: 'emp_a', periode: '2026-12', categorie: 'salaire', caisse: 'liquide', montantDzd: 30000, date: '2026-12-28' },
  { id: 'dep_1', employeId: 'emp_a', periode: '2026-12', categorie: 'acompte', caisse: 'baridimob', montantDzd: 10000, date: '2026-12-15' },
  { id: 'dep_3', employeId: 'emp_a', periode: '2026-12', categorie: 'prime', caisse: 'liquide', montantDzd: 2000, date: '2026-12-28' },
  { id: 'dep_x', employeId: 'emp_b', periode: '2026-12', categorie: 'salaire', caisse: 'liquide', montantDzd: 99999, date: '2026-12-28' },
  { id: 'dep_y', employeId: 'emp_a', periode: '2026-11', categorie: 'salaire', caisse: 'liquide', montantDzd: 99999, date: '2026-11-28' },
  { id: 'dep_z', employeId: 'emp_a', periode: '2026-12', categorie: 'avance_salaire', caisse: 'liquide', montantDzd: 5000, date: '2026-12-02' },
];
const avances = [{ id: 'av_1', employeId: 'emp_a', actif: true, montantDzd: 6000, mois: 3, debut: '2026-12' }];
const fiche = fichePaie({ employeId: 'emp_a', mois: '2026-12', salaireBaseDzd: 45000, primeEquipeDzd: 5000, depenses, absences: [], avances });

test('poste : imprimé seulement s\'il est rempli, nettoyé et borné ; bulletin et reçu', () => {
  assert.equal(posteImprimable('  Responsable   médias '), 'Responsable médias');
  assert.equal(posteImprimable('x'.repeat(300)).length, 120);
  for (const v of [undefined, null, '', '   ', 12, {}]) assert.equal(posteImprimable(v), '');
  const b = donneesBulletin({ fiche, employe, mois: '2026-12', depenses, poste: 'Monteur' });
  assert.equal(b.employe.poste, 'Monteur');
  assert.equal(donneesBulletin({ fiche, employe, mois: '2026-12', depenses }).employe.poste, '');
  const depense = depenses[0];
  assert.equal(donneesRecuPaie({ depense, employe, poste: 'Monteur' }).employe.poste, 'Monteur');
  assert.equal(donneesRecuPaie({ depense, employe }).employe.poste, '');
});

test('seul l\'admin peut ouvrir un bulletin ou un reçu de paie', () => {
  assert.equal(peutOuvrirBulletin('admin'), true);
  for (const r of ['equipe', 'assistant', '', null, undefined, 'ADMIN']) assert.equal(peutOuvrirBulletin(r), false);
});

test('bulletin : reprend EXACTEMENT les chiffres de la fiche de paie (rien n\'est recalculé)', () => {
  const b = donneesBulletin({ fiche, employe, mois: '2026-12', depenses, reglages: { entreprise: { nom: 'Agence Test' } } });
  assert.equal(b.baseDzd, 45000);
  assert.equal(b.primeEquipeDzd, 5000);
  assert.equal(b.primesManuellesDzd, 2000);
  assert.equal(b.primesDzd, 7000);
  assert.equal(b.retenueAvancesDzd, 2000);        // 6000 / 3 mois
  assert.equal(b.brutDzd, fiche.brutDzd);
  assert.equal(b.netDzd, fiche.netDzd);            // 45000 + 5000 + 2000 − 2000
  assert.equal(b.netDzd, 50000);
  assert.equal(b.payeDzd, fiche.payeDzd);
  assert.equal(b.resteDzd, fiche.resteDzd);
  assert.equal(b.statut, fiche.statut);
  assert.equal(b.employe.nom, 'Employé Test');
  assert.equal(b.entreprise.nom, 'Agence Test');
  assert.equal(b.mois, '2026-12');
});

test('bulletin : paiements de l\'employé et du mois seulement, dans l\'ordre des dates ; avances de salaire exclues', () => {
  const p = paiementsEmploye(depenses, 'emp_a', '2026-12');
  assert.deepEqual(p.map((x) => x.id), ['dep_1', 'dep_2', 'dep_3']);
  assert.deepEqual(paiementsEmploye(depenses, 'emp_b', '2026-12').map((x) => x.id), ['dep_x']);
  assert.deepEqual(paiementsEmploye(null, 'emp_a', '2026-12'), []);
});

test('bulletin d\'une paie figée : chiffres de la ligne figée (base, primes, retenues gardées), payé recalculé par ficheFigee', () => {
  const figee = ficheFigee({ ...fiche, netDzd: 50000 }, depenses);
  const b = donneesBulletin({ fiche: figee, employe, mois: '2026-12', depenses });
  assert.equal(b.netDzd, 50000);
  assert.equal(b.payeDzd, figee.payeDzd);
});

test('bulletin : refusé (null) sans fiche, sans employé, mois invalide ou fiche d\'un AUTRE employé', () => {
  assert.equal(donneesBulletin({ employe, mois: '2026-12' }), null);
  assert.equal(donneesBulletin({ fiche, mois: '2026-12' }), null);
  assert.equal(donneesBulletin({ fiche, employe, mois: '2026-13' }), null);
  assert.equal(donneesBulletin({ fiche, employe: { id: 'emp_b', nom: 'Autre' }, mois: '2026-12' }), null);
  assert.equal(donneesBulletin(), null);
});

test('numéros stables, jamais aléatoires', () => {
  assert.equal(numeroBulletin('emp_a', '2026-12'), numeroBulletin('emp_a', '2026-12'));
  assert.match(numeroBulletin('emp_a', '2026-12'), /^B-202612-[0-9A-Z]{4}$/);
  assert.notEqual(numeroBulletin('emp_a', '2026-12'), numeroBulletin('emp_b', '2026-12'));
  assert.match(numeroBulletin('emp_a', 'x'), /^B-000000-/);
  assert.match(numeroRecuPaie(depenses[0]), /^P-20261228-[0-9A-Z]{4}$/);
});

test('reçu de paiement de salaire : paiement de CET employé seulement, catégories salaire / acompte / prime', () => {
  const r = donneesRecuPaie({ depense: depenses[0], employe, reglages: {} });
  assert.deepEqual([r.montantDzd, r.categorie, r.caisse, r.date, r.mois, r.employe.nom], [30000, 'salaire', 'liquide', '2026-12-28', '2026-12', 'Employé Test']);
  assert.equal(donneesRecuPaie({ depense: depenses[3], employe }), null);          // paiement d'un autre employé
  assert.equal(donneesRecuPaie({ depense: depenses[5], employe }), null);          // avance sur salaire : pas un paiement de salaire
  assert.equal(donneesRecuPaie({ employe }), null);
  assert.equal(donneesRecuPaie({ depense: depenses[0] }), null);
});
