// 02/01/2027 — (1) la période glissante du texte d'une alerte Contrôle ne la réécrit plus chaque jour et ne la rouvre plus ;
// (2) regroupement des alertes à traiter par type, pour les résoudre en une fois.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { controlerPeriode, planifierPublication, texteComparable } from '../../src/core/controle-interne.js';
import { cleTypeAlerte, groupesATraiter, estResolvableEnLot } from '../../src/core/alertes.js';

const J = '2026-12-11';
const op = (id, t, o = {}) => ({ id, clientId: 'c1', clientNom: 'Client', libelle: 'Sponsor ouvert Meta', plateforme: 'meta', offreId: null,
  prixDzd: 5000, date: J, jourExecution: J, statut: 'termine', createdAt: t, dateExecution: t, source: 'import', ...o });
const controle = (today, operations, existantes = []) => {
  const constats = controlerPeriode({ today, operations, historiqueParClient: new Map([['c1', operations]]), clients: [{ id: 'c1', nom: 'Client' }],
    offres: [], encaissements: [], remboursements: [], auteurs: new Map() });
  return planifierPublication(constats, existantes, { uid: 'u', now: 1_800_000_000_000, today });
};
const h = (hh) => Date.UTC(2026, 11, 11, hh - 1, 0);   // heure d'Alger (UTC+1)

test('texteComparable : seule la période finale est ignorée (fr et ar)', () => {
  assert.equal(texteComparable('A. Saisi : 5 000 DA. Période : du 03/12/2026 au 02/01/2027.'), texteComparable('A. Saisi : 5 000 DA. Période : du 04/12/2026 au 03/01/2027.'));
  assert.equal(texteComparable('أ. الفترة: من 03/12/2026 إلى 02/01/2027.'), texteComparable('أ. الفترة: من 04/12/2026 إلى 03/01/2027.'));
  assert.notEqual(texteComparable('A. Saisi : 5 000 DA. Période : du 03/12/2026 au 02/01/2027.'), texteComparable('A. Saisi : 6 000 DA. Période : du 03/12/2026 au 02/01/2027.'));
  assert.equal(texteComparable(null), '');
});

test('alerte Contrôle résolue : le lendemain, ni réécrite ni rouverte (avant : rouverte chaque jour)', () => {
  const ops = [op('ope_a', h(11)), op('ope_b', h(12))];
  const j1 = controle('2027-01-02', ops);
  assert.ok(j1.creations.some((c) => c.id === 'ctl_doublon_ope_b'));
  const resolues = j1.creations.map(({ id, doc }) => ({ id, ...doc, statut: 'resolue' }));
  const j2 = controle('2027-01-03', ops, resolues);
  assert.equal(j2.majs.length, 0);
  assert.equal(j2.creations.length, 0);
  assert.equal(j2.inchanges, resolues.length);
});

test('une vraie différence (prix changé) met toujours l’alerte à jour', () => {
  const ops = [op('ope_a', h(11), { prixDzd: 0 })];
  const j1 = controle('2027-01-02', ops);
  const ex = j1.creations.map(({ id, doc }) => ({ id, ...doc, statut: 'nouvelle' }));
  const j2 = controle('2027-01-03', [op('ope_a', h(11), { prixDzd: -5 })], ex);
  assert.ok(j2.majs.some((m) => m.id === 'ctl_prix_invalide_ope_a'));
});

test('groupesATraiter : par type, stockées et actives seulement, du plus nombreux au moins nombreux', () => {
  const al = [
    { id: 'ctl_doublon_1', source: 'controle', titre: 'Incohérence · Doublon possible — ABED', statut: 'nouvelle' },
    { id: 'ctl_doublon_2', source: 'controle', titre: 'Incohérence · Doublon possible — SARA', statut: 'en_cours' },
    { id: 'ctl_doublon_3', source: 'controle', titre: 'Incohérence · Doublon possible — ALI', statut: 'resolue' },
    { id: 'ctl_nuit_1', source: 'controle', titre: 'À vérifier · Saisie hors horaires — ABED', statut: 'nouvelle' },
    { id: 'alr_1', source: 'equipe', categorie: 'rappel', titre: 'Appeler', statut: 'ouvert' },
    { id: 'auto_x', source: 'auto', cleTexte: 'alertes.auto.x', statut: 'nouvelle' },
  ];
  const g = groupesATraiter(al);
  assert.deepEqual(g.map((x) => [x.cle, x.alertes.length]), [
    ['controle:Incohérence · Doublon possible', 2], ['controle:À vérifier · Saisie hors horaires', 1], ['equipe:rappel', 1]]);
  assert.equal(cleTypeAlerte(al[5]), 'auto:alertes.auto.x');
  assert.equal(estResolvableEnLot(al[5]), false);
  assert.equal(estResolvableEnLot(al[2]), false);
  assert.deepEqual(groupesATraiter(null), []);
});
