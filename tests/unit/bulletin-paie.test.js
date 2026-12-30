import test from 'node:test';
import assert from 'node:assert/strict';
import {
  peutOuvrirBulletin, numeroBulletin, numeroRecuPaie, paiementsEmploye, donneesBulletin, donneesRecuPaie, posteImprimable, verifierBulletin,
} from '../../src/core/bulletin-paie.js';
import { fichePaie, ficheFigee } from '../../src/core/payroll.js';
import { fichePro } from '../../src/core/paie-pro.js';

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

// ---------------------------------------------------------------------------
// Bulletin unique et cohérent (30/12/2026) : un seul salaire, contrôles avant impression.
// ---------------------------------------------------------------------------
const codes = (r) => r.erreurs.map((e) => e.code);
const proDe = (dossier, conges = { droit: 30, pris: 0, solde: 30 }) => fichePro({ employe, dossier, soldeConges: conges });

test('bulletin déclaré : un seul salaire, cohérent de bout en bout, contrôles verts', () => {
  const f = fichePaie({ employeId: 'emp_a', mois: '2026-12', salaireBaseDzd: 46000, primeEquipeDzd: 18000, depenses: [], declareCnas: true });
  const b = donneesBulletin({ fiche: f, employe, mois: '2026-12', depenses: [], pro: proDe({ declare: true, dateEmbauche: '2025-01-05' }) });
  assert.equal(b.brutDzd, 64000);
  assert.equal(b.cnasDzd, 5760);
  assert.equal(b.irgDzd, 8025);
  assert.equal(b.netDzd, 50215);
  assert.equal(b.resteDzd, 50215);
  const r = verifierBulletin(b);
  assert.deepEqual(r.erreurs, []);
  assert.equal(r.ok, true);
  assert.deepEqual(r.avertissements, []);
});

test('bulletin non déclaré : aucune retenue légale, signalé en avertissement (pas inventé)', () => {
  const b = donneesBulletin({ fiche, employe, mois: '2026-12', depenses, pro: proDe({}) });
  const r = verifierBulletin(b);
  assert.equal(r.ok, true, JSON.stringify(r.erreurs));
  assert.deepEqual(r.avertissements.map((a) => a.code), ['non_declare']);
  assert.equal(b.cnasDzd, 0);
  assert.equal(b.irgDzd, 0);
});

test('contrôles : bloquent un bulletin dont un chiffre ne suit pas le calcul', () => {
  const f = fichePaie({ employeId: 'emp_a', mois: '2026-12', salaireBaseDzd: 46000, primeEquipeDzd: 18000, depenses, declareCnas: true });
  const ok = donneesBulletin({ fiche: f, employe, mois: '2026-12', depenses });
  assert.equal(verifierBulletin(ok).ok, true);
  assert.deepEqual(codes(verifierBulletin({ ...ok, irgDzd: 200 })), ['irg', 'salaire_net']);
  assert.deepEqual(codes(verifierBulletin({ ...ok, netDzd: ok.netDzd + 1 })), ['net', 'reste']);
  assert.deepEqual(codes(verifierBulletin({ ...ok, brutDzd: 25000 })), ['brut', 'soumis']);
  assert.deepEqual(codes(verifierBulletin({ ...ok, payeDzd: 0 })), ['paye', 'reste']);
  assert.deepEqual(codes(verifierBulletin({ ...ok, cnasDzd: 0 })), ['cnas', 'imposable']);
  assert.equal(verifierBulletin(null).ok, false);
});

test('contrôles : situation CNAS du dossier ≠ paie, ou ancien brut « déclaré » différent → bloqué', () => {
  // la paie a été calculée sans CNAS alors que le dossier dit « déclaré » (paie figée avant, par exemple)
  const b = donneesBulletin({ fiche, employe, mois: '2026-12', depenses, pro: proDe({ declare: true }) });
  assert.deepEqual(codes(verifierBulletin(b)), ['cnas_dossier']);
  // l'ancienne saisie du dossier (25 000 « déclarés ») ne correspond pas au salaire réellement calculé (64 000)
  const f = fichePaie({ employeId: 'emp_a', mois: '2026-12', salaireBaseDzd: 46000, primeEquipeDzd: 18000, declareCnas: true });
  const ancien = proDe({ declare: true, brutDzd: 25000, cnasDzd: 2250, irgDzd: 200, netDeclareDzd: 22550 });
  const r = verifierBulletin(donneesBulletin({ fiche: f, employe, mois: '2026-12', pro: ancien }));
  assert.deepEqual(r.erreurs, [{ code: 'ancien_brut', valeurs: { ancien: 25000, paie: 64000 } }]);
});

test('congés : solde = droit − pris ; droit sous le minimum légal = avertissement', () => {
  const f = fichePaie({ employeId: 'emp_a', mois: '2026-12', salaireBaseDzd: 46000, declareCnas: true });
  const b = donneesBulletin({ fiche: f, employe, mois: '2026-12', pro: proDe({ declare: true, droitAnnuel: 15 }, { droit: 15, pris: 0, solde: 15 }) });
  const r = verifierBulletin(b);
  assert.equal(r.ok, true);
  assert.deepEqual(r.avertissements, [{ code: 'conges_minimum', valeurs: { droit: 15, minimum: 30 } }]);
  // embauchée le 1er juillet : 15 jours acquis, pas d'avertissement
  const b2 = donneesBulletin({ fiche: f, employe, mois: '2026-12', pro: proDe({ declare: true, dateEmbauche: '2026-07-01' }, { droit: 15, pris: 0, solde: 15 }) });
  assert.deepEqual(verifierBulletin(b2).avertissements, []);
  const b3 = { ...b, pro: { ...b.pro, conges: { droit: 30, pris: 4, solde: 30 } } };
  assert.deepEqual(codes(verifierBulletin(b3)), ['conges']);
});

test('paie figée d\'un salarié déclaré : une prime versée après le gel est soumise (bulletin toujours cohérent)', () => {
  const f = fichePaie({ employeId: 'emp_a', mois: '2026-12', salaireBaseDzd: 46000, declareCnas: true });
  const apres = [{ id: 'p1', employeId: 'emp_a', periode: '2026-12', categorie: 'prime', caisse: 'liquide', montantDzd: 18000, date: '2026-12-30' }];
  const figee = ficheFigee(f, apres);
  assert.equal(figee.brutDzd, 64000);
  assert.equal(figee.cnasDzd, 5760);
  assert.equal(figee.netDzd, 50215);
  const b = donneesBulletin({ fiche: figee, employe, mois: '2026-12', depenses: apres });
  assert.deepEqual(verifierBulletin(b).erreurs, []);
});

test('bulletin avec panier et transport : total juste, CNAS sur la seule partie cotisable, contrôles verts', () => {
  const f = fichePaie({ employeId: 'emp_a', mois: '2026-12', salaireBaseDzd: 25000, primeEquipeDzd: 18000, declareCnas: true,
    indemnitePanierDzd: 12000, indemniteTransportDzd: 9000 });
  const b = donneesBulletin({ fiche: f, employe, mois: '2026-12', pro: proDe({ declare: true }) });
  assert.equal(b.brutDzd, 64000);
  assert.equal(b.indemnitePanierDzd, 12000);
  assert.equal(b.cnasDzd, 3870);
  assert.deepEqual(verifierBulletin(b).erreurs, []);
  // on ne peut pas faire passer une indemnité pour cotisable ni l'inverse sans que le contrôle le voie
  assert.deepEqual(codes(verifierBulletin({ ...b, indemnitePanierDzd: 0 })), ['brut', 'soumis', 'imposable']);
});

test('salarié déclaré : salaire de base sous le SNMG (24 000 DA) → bulletin bloqué', () => {
  const f = fichePaie({ employeId: 'emp_a', mois: '2026-12', salaireBaseDzd: 15000, primeEquipeDzd: 30000, declareCnas: true, indemnitePanierDzd: 19000 });
  const r = verifierBulletin(donneesBulletin({ fiche: f, employe, mois: '2026-12', pro: proDe({ declare: true }) }));
  assert.deepEqual(r.erreurs, [{ code: 'snmg', valeurs: { attendu: 24000, trouve: 15000 } }]);
});
