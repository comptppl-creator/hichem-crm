import { test } from 'node:test';
import assert from 'node:assert/strict';
import { etatFin, etatOperation, etatSponsorOuvert, initiales, statsClient, requetesStatsClient, URGENCES } from '../../src/core/etat-fin.js';

const J = '2026-12-18';

test('etatFin : aujourd’hui, jours restants, terminé, en retard', () => {
  assert.deepEqual(etatFin('2026-12-10', J, J), { clef: 'aujourdhui', jours: 0, urgence: 'alerte' });
  assert.deepEqual(etatFin('2026-12-10', '2026-12-25', J), { clef: 'restants', jours: 7, urgence: 'bon' });
  assert.deepEqual(etatFin('2026-12-10', '2026-12-20', J), { clef: 'restants', jours: 2, urgence: 'alerte' }, '≤ 2 jours : orange');
  assert.deepEqual(etatFin('2026-12-01', '2026-12-15', J), { clef: 'retard', jours: 3, urgence: 'danger' });
  assert.deepEqual(etatFin('2026-12-01', '2026-12-15', J, { termine: true }), { clef: 'termine', jours: null, urgence: 'neutre' });
});

test('etatFin : à venir, sans fin, valeurs invalides (jamais d’exception)', () => {
  assert.deepEqual(etatFin('2026-12-21', '2026-12-28', J), { clef: 'a_venir', jours: 3, urgence: 'info' });
  assert.deepEqual(etatFin('2026-12-01', null, J), { clef: 'en_cours', jours: null, urgence: 'bon' });
  assert.deepEqual(etatFin(null, null, J), { clef: 'en_cours', jours: null, urgence: 'bon' });
  assert.deepEqual(etatFin('x', 'y', 'z'), { clef: 'inconnu', jours: null, urgence: 'neutre' });
  assert.deepEqual(etatFin(undefined, '2026-13-45', J), { clef: 'en_cours', jours: null, urgence: 'bon' });
  for (const u of ['alerte', 'bon', 'danger', 'neutre', 'info']) assert.ok(URGENCES.includes(u));
});

test('etatOperation : statut + campagne (début + durée − 1)', () => {
  const op = (o) => ({ statut: 'lance', jourExecution: '2026-12-12', dureeJours: 7, date: '2026-12-12', ...o });
  assert.equal(etatOperation(op(), J).clef, 'aujourdhui', '12 → 18 inclus');
  assert.deepEqual(etatOperation(op({ dureeJours: 10 }), J), { clef: 'restants', jours: 3, urgence: 'bon' });
  assert.deepEqual(etatOperation(op({ statut: 'verifie', dureeJours: 3 }), J), { clef: 'retard', jours: 4, urgence: 'danger' }, 'finie mais pas clôturée');
  assert.equal(etatOperation(op({ statut: 'termine' }), J).clef, 'termine');
  assert.deepEqual(etatOperation(op({ statut: 'probleme' }), J), { clef: 'probleme', jours: null, urgence: 'danger' });
  assert.deepEqual(etatOperation(op({ statut: 'en_attente', jourExecution: null, date: J }), J), { clef: 'a_lancer', jours: 0, urgence: 'alerte' });
  assert.deepEqual(etatOperation(op({ statut: 'en_attente', jourExecution: null, date: '2026-12-15' }), J), { clef: 'a_lancer', jours: 3, urgence: 'danger' });
  assert.equal(etatOperation(op({ jourExecution: null }), J).clef, 'en_cours', 'ancien import sans jour : pas d’erreur');
  assert.equal(etatOperation(null, J).clef, 'inconnu');
});

test('etatSponsorOuvert : actif sans fin, arrêté, clôturé', () => {
  assert.deepEqual(etatSponsorOuvert({ statut: 'actif', debut: '2026-12-01', fin: null }, J), { clef: 'en_cours', jours: null, urgence: 'bon' });
  assert.equal(etatSponsorOuvert({ statut: 'actif', debut: '2026-12-01', fin: '2026-12-20' }, J).clef, 'restants');
  assert.equal(etatSponsorOuvert({ statut: 'arrete', debut: '2026-12-01', fin: J }, J).clef, 'aujourdhui');
  assert.equal(etatSponsorOuvert({ statut: 'arrete', debut: '2026-12-01', fin: '2026-12-10' }, J).clef, 'termine', 'arrêté et fini : pas « en retard »');
  assert.equal(etatSponsorOuvert({ statut: 'cloture', debut: '2026-12-01', fin: '2026-12-10' }, J).clef, 'termine');
  assert.equal(etatSponsorOuvert({ statut: 'annule', debut: '2026-12-01' }, J).clef, 'termine');
});

test('initiales : 1 ou 2 lettres, arabe compris', () => {
  assert.equal(initiales('Client Alpha'), 'CA');
  assert.equal(initiales('  boutique  '), 'B');
  assert.equal(initiales('éléonore beauté'), 'ÉB');
  assert.equal(initiales('متجر النور'), 'ما');
  assert.equal(initiales(''), '?');
  assert.equal(initiales(null), '?');
});

test('statsClient : chiffres entiers à partir des totaux serveur', () => {
  assert.deepEqual(statsClient({ operations: { n: 5 }, realises: { n: 3, prixDzd: 45000 }, reclamations: { n: 1 } }),
    { totalDzd: 45000, nbSponsors: 5, nbReclamations: 1 });
  assert.deepEqual(statsClient({}), { totalDzd: 0, nbSponsors: 0, nbReclamations: 0 });
  assert.deepEqual(statsClient({ operations: { n: -2 }, realises: { prixDzd: 12.7 } }), { totalDzd: 13, nbSponsors: 0, nbReclamations: 0 });
  assert.equal(statsClient({ operations: null, realises: undefined, reclamations: { n: 'x' } }).nbReclamations, 0);
});

test('requetesStatsClient : 3 agrégats count()/sum() filtrés par client (aucun document lu)', () => {
  const r = requetesStatsClient('cli_1');
  assert.deepEqual(r.operations, { collection: 'operations', where: [['clientId', '==', 'cli_1']], sommes: [] });
  assert.deepEqual(r.realises, { collection: 'operations', where: [['clientId', '==', 'cli_1'], ['statut', 'in', ['lance', 'verifie', 'termine']]], sommes: ['prixDzd'] });
  assert.deepEqual(r.reclamations, { collection: 'reclamations', where: [['clientId', '==', 'cli_1']], sommes: [] });
});

test('libelleEtat (carte résultat) : textes du badge en français et en arabe', async () => {
  const { libelleEtat } = await import('../../src/ui/carte-resultat.js');
  const { definirLangue } = await import('../../src/i18n/index.js');
  definirLangue('fr');
  assert.equal(libelleEtat({ clef: 'aujourdhui', jours: 0 }), "Se termine aujourd'hui");
  assert.equal(libelleEtat({ clef: 'restants', jours: 3 }), '3 jours restants');
  assert.equal(libelleEtat({ clef: 'restants', jours: 1 }), '1 jour restant');
  assert.equal(libelleEtat({ clef: 'termine', jours: null }), 'Terminé');
  assert.equal(libelleEtat({ clef: 'retard', jours: 2 }), 'En retard de 2 j');
  assert.equal(libelleEtat({ clef: 'a_lancer', jours: 4 }), 'À lancer depuis 4 j');
  assert.equal(libelleEtat(null), '');
  definirLangue('ar');
  assert.equal(libelleEtat({ clef: 'aujourdhui', jours: 0 }), 'ينتهي اليوم');
  assert.equal(libelleEtat({ clef: 'retard', jours: 2 }), 'متأخر بـ 2 يوم');
  definirLangue('fr');
});

test('etatOperation : en pause, une campagne finie reste « à clôturer »', () => {
  const suite = { pause: true };
  const op = (o) => ({ statut: 'lance', jourExecution: '2026-12-12', dureeJours: 7, date: '2026-12-12', ...o });
  assert.equal(etatOperation(op({ dureeJours: 10, suite }), J).clef, 'pause');
  assert.equal(etatOperation(op({ statut: 'verifie', dureeJours: 3, suite }), J).clef, 'retard');
});
