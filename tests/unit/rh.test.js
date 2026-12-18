import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  joursOuvres, droitAnnuel, congesPris, soldeConges, verifierSolde, chevauche, alertesEmploye, alertesEquipe,
  filtrerEmployes, validerDossier, validerConge, DROIT_DEFAUT,
} from '../../src/core/rh.js';

// 2026-12-18 est un vendredi ; week-end = vendredi + samedi.
test('joursOuvres : exclut vendredi et samedi, bornes incluses', () => {
  assert.equal(joursOuvres('2026-12-13', '2026-12-17'), 5);   // dim → jeu
  assert.equal(joursOuvres('2026-12-13', '2026-12-19'), 5);   // + ven, sam
  assert.equal(joursOuvres('2026-12-18', '2026-12-19'), 0);
  assert.equal(joursOuvres('2026-12-17', '2026-12-17'), 1);
  assert.equal(joursOuvres('2026-12-20', '2026-12-13'), 0);   // inversé
  assert.equal(joursOuvres('x', '2026-12-13'), 0);
});

test('droit annuel : 30 par défaut, valeur du dossier sinon', () => {
  assert.equal(DROIT_DEFAUT, 30);
  assert.equal(droitAnnuel(null), 30);
  assert.equal(droitAnnuel({ droitAnnuel: 25 }), 25);
  assert.equal(droitAnnuel({ droitAnnuel: -1 }), 30);
  assert.equal(droitAnnuel({ droitAnnuel: 2.5 }), 30);
});

const c = (o) => ({ employeId: 'douaa', type: 'annuel', du: '2026-03-01', au: '2026-03-05', jours: 5, ...o });
test('congés pris : annuel seulement, année, employé', () => {
  const l = [c(), c({ jours: 3 }), c({ type: 'maladie', jours: 9 }), c({ employeId: 'ali', jours: 4 }), c({ du: '2025-12-30', jours: 2 })];
  assert.equal(congesPris(l, 'douaa', '2026'), 8);
  assert.equal(congesPris(l, 'ali', '2026'), 4);
  assert.equal(congesPris(null, 'ali', '2026'), 0);
});

test('solde et vérification (avertissement, pas blocage)', () => {
  assert.deepEqual(soldeConges({ droitAnnuel: 30 }, [c({ jours: 28 })], 'douaa', '2026'), { droit: 30, pris: 28, solde: 2 });
  assert.deepEqual(verifierSolde(2, 5), { suffisant: false, manque: 3, soldeApres: -3 });
  assert.deepEqual(verifierSolde(10, 5), { suffisant: true, manque: 0, soldeApres: 5 });
});

test('chevauchement', () => {
  const l = [c()];
  assert.equal(chevauche(l, 'douaa', '2026-03-05', '2026-03-09'), true);
  assert.equal(chevauche(l, 'douaa', '2026-03-06', '2026-03-09'), false);
  assert.equal(chevauche(l, 'ali', '2026-03-01', '2026-03-09'), false);
  assert.equal(chevauche(l, 'douaa', '2026-03-01', '2026-03-09', 'x'), true);
});

const T = '2026-12-18';
const codes = (d, abs = 0, e = {}) => alertesEmploye({ employeId: 'e', dossier: d, today: T, absencesMois: abs, ...e }).map((a) => a.code);
test('alertes : fin de contrat, contrat terminé, essai, anniversaire, absences', () => {
  assert.deepEqual(codes({ finContrat: '2027-01-17' }), ['fin_contrat']);       // 30 j pile
  assert.deepEqual(codes({ finContrat: '2027-01-18' }), []);                     // 31 j
  assert.deepEqual(codes({ finContrat: T }), ['fin_contrat']);                   // aujourd'hui
  assert.deepEqual(codes({ finContrat: '2026-12-01' }), ['contrat_termine']);
  assert.deepEqual(codes({ finEssai: '2026-12-25' }), ['fin_essai']);
  assert.deepEqual(codes({ dateEmbauche: '2024-12-30' }), ['anniversaire']);
  assert.deepEqual(codes({ dateEmbauche: '2026-12-30' }), []);                   // pas encore un an
  assert.deepEqual(codes({ dateEmbauche: '2024-03-05' }), []);
  assert.deepEqual(codes({}, 3), ['absences']);
  assert.deepEqual(codes({}, 2), []);
  assert.deepEqual(codes(null), []);
  const a = alertesEmploye({ employeId: 'e', dossier: { finContrat: '2026-12-28' }, today: T });
  assert.equal(a[0].jours, 10);
});
test('anniversaire à cheval sur l\'année et 29 février', () => {
  assert.deepEqual(alertesEmploye({ employeId: 'e', dossier: { dateEmbauche: '2020-01-05' }, today: '2026-12-20' }).map((a) => [a.code, a.annees]), [['anniversaire', 7]]);
  assert.deepEqual(alertesEmploye({ employeId: 'e', dossier: { dateEmbauche: '2020-02-29' }, today: '2026-02-20' }).map((a) => a.code), ['anniversaire']);
});

const emps = [
  { id: 'douaa', nom: 'Douaa', actif: true }, { id: 'ali', nom: 'Ali', actif: false }, { id: 'ryma', nom: 'Ryma' },
];
const dos = { douaa: { contrat: 'CDD', finContrat: '2026-12-30' }, ryma: { contrat: 'CDI' } };
test('alertesEquipe et filtres', () => {
  const al = alertesEquipe({ employes: emps, dossiers: dos, today: T, absences: [] });
  assert.deepEqual(Object.keys(al), ['douaa']);
  const f = (o) => filtrerEmployes({ employes: emps, dossiers: dos, alertes: al, ...o }).map((e) => e.id);
  assert.deepEqual(f({}), ['douaa', 'ryma']);                 // actifs par défaut
  assert.deepEqual(f({ statut: 'archive' }), ['ali']);
  assert.deepEqual(f({ statut: 'tous' }), ['ali', 'douaa', 'ryma']);
  assert.deepEqual(f({ contrat: 'CDI' }), ['ryma']);
  assert.deepEqual(f({ alerte: 'avec' }), ['douaa']);
  assert.deepEqual(f({ alerte: 'sans' }), ['ryma']);
  assert.deepEqual(f({ q: ' DOU ' }), ['douaa']);
});
test('absences du mois comptées (jours distincts)', () => {
  const abs = [{ employeId: 'ryma', date: '2026-12-01' }, { employeId: 'ryma', date: '2026-12-02' }, { employeId: 'ryma', date: '2026-12-02' }, { employeId: 'ryma', date: '2026-12-03' }, { employeId: 'ryma', date: '2026-11-03' }];
  assert.deepEqual(Object.keys(alertesEquipe({ employes: emps, dossiers: {}, today: T, absences: abs })), ['ryma']);
});

test('validation du dossier', () => {
  assert.equal(validerDossier({ contrat: 'CDI', dateEmbauche: '2026-01-01' }).ok, true);
  assert.equal(validerDossier({}).ok, true);
  const r = validerDossier({ contrat: 'XXX', dateEmbauche: '2026-02-30', finContrat: '2025-01-01', droitAnnuel: 400 });
  assert.equal(r.ok, false);
  assert.deepEqual(r.erreurs.map((e) => e.champ).sort(), ['contrat', 'dateEmbauche', 'droitAnnuel']);
  assert.equal(validerDossier({ dateEmbauche: '2026-05-01', finContrat: '2026-04-01' }).erreurs[0].champ, 'finContrat');
  assert.equal(validerDossier({ notes: 'x'.repeat(2001) }).ok, false);
});
test('validation du congé', () => {
  assert.equal(validerConge({ employeId: 'a', type: 'annuel', du: '2026-03-01', au: '2026-03-05' }).ok, true);
  assert.equal(validerConge({ employeId: 'a', type: 'annuel', du: '2026-03-05', au: '2026-03-01' }).ok, false);
  assert.equal(validerConge({ employeId: '', type: 'zz', du: 'x', au: 'y' }).erreurs.length, 4);
  assert.equal(validerConge({ employeId: 'a', type: 'annuel', du: '2026-01-01', au: '2026-06-01' }).erreurs[0].code, 'trop_long');
  assert.equal(validerConge({ employeId: 'a', type: 'annuel', du: '2026-03-06', au: '2026-03-07' }).erreurs[0].code, 'rh_aucun_jour_ouvre');
});
