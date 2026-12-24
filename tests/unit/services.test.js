import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { etatPassation, preparerRapport, idService } from '../../src/core/services.js';
import { msDe } from '../../src/core/dates.js';

const fenetre = { debut: '16:00', fin: '16:30' };

describe('etatPassation (16h-16h30 à Alger)', () => {
  const cas = [
    ['09:00', 'avant'], ['15:59', 'avant'], ['16:00', 'maintenant'], ['16:15', 'maintenant'],
    ['16:29', 'maintenant'], ['16:30', 'en_retard'], ['23:59', 'en_retard'], ['00:00', 'avant'],
  ];
  for (const [h, attendu] of cas) {
    test(`${h} → ${attendu}`, () => assert.equal(etatPassation(msDe('2026-12-17', h), fenetre, false), attendu));
  }
  test('rapport envoyé → faite, quelle que soit l\'heure', () => {
    for (const [h] of cas) assert.equal(etatPassation(msDe('2026-12-17', h), fenetre, true), 'faite');
  });
  test('heure d\'Alger, pas UTC : 15h10 UTC = 16h10 Alger', () => {
    assert.equal(etatPassation(Date.UTC(2026, 11, 17, 15, 10), fenetre, false), 'maintenant');
    assert.equal(etatPassation(Date.UTC(2026, 11, 17, 14, 59), fenetre, false), 'avant');
  });
  test('fenêtre réglable', () => {
    assert.equal(etatPassation(msDe('2026-12-17', '17:10'), { debut: '17:00', fin: '18:00' }, false), 'maintenant');
  });
  test('fenêtre absente : défaut 16:00-16:30', () => {
    assert.equal(etatPassation(msDe('2026-12-17', '16:10'), undefined, false), 'maintenant');
    assert.equal(etatPassation(msDe('2026-12-17', '16:40'), {}, false), 'en_retard');
  });
});

describe('idService', () => {
  test('id déterministe', () => assert.equal(idService('2026-12-17', 'douaa'), '2026-12-17_douaa'));
});

describe('preparerRapport', () => {
  const NOW = msDe('2026-12-17', '16:10');
  const operations = [
    { id: 'o3', statut: 'en_attente', executePar: 'douaa', jourExecution: null },
    { id: 'o1', statut: 'en_attente', executePar: 'ryma', jourExecution: null },
    { id: 'o2', statut: 'lance', executePar: 'douaa', jourExecution: '2026-12-17' },
    { id: 'o4', statut: 'verifie', executePar: 'douaa', jourExecution: '2026-12-17' },
    { id: 'o5', statut: 'probleme', executePar: 'douaa', jourExecution: '2026-12-17' },
    { id: 'o6', statut: 'termine', executePar: 'douaa', jourExecution: '2026-12-16' },
    { id: 'o7', statut: 'lance', executePar: 'ryma', jourExecution: '2026-12-17' },
  ];
  const base = {
    jour: '2026-12-17', membre: 'douaa', uid: 'uidD', now: NOW, operations,
    soldesTheoriques: { liquide: 28000, baridimob: -110000, usdt: 39000 },
    caisseComptee: { liquideDzd: 27500, baridimobDzd: null },
    compteRendu: '3 lancés, 2 en attente', problemes: 'Compte pub bloqué',
    passation: { versMembre: 'ryma', notes: 'Relancer Sami' },
  };

  test('document complet', () => {
    assert.deepEqual(preparerRapport(base), {
      jour: '2026-12-17', membre: 'douaa', uid: 'uidD', debut: null, fin: null,
      compteRendu: '3 lancés, 2 en attente', nbLances: 3, enAttenteFin: ['o1', 'o3'], nbEnAttenteFin: 2,
      problemes: 'Compte pub bloqué',
      caisseComptee: { liquideDzd: 27500, baridimobDzd: null },
      caisseTheorique: { liquideDzd: 28000, baridimobDzd: -110000 },
      ecart: { liquideDzd: -500, baridimobDzd: null },
      ecartTraite: false, compteLe: NOW,
      passation: { versMembre: 'ryma', faiteLe: NOW, notes: 'Relancer Sami', confirmeeLe: null, confirmeeParUid: null },
      source: 'app', createdAt: NOW, createdBy: 'uidD', updatedAt: NOW, updatedBy: 'uidD',
    });
  });
  test('nbLances : seulement ce membre, ce jour, statut ≠ en_attente (problème compris)', () => {
    assert.equal(preparerRapport({ ...base, membre: 'ryma' }).nbLances, 1);
    assert.equal(preparerRapport({ ...base, membre: 'wissem' }).nbLances, 0);
    assert.equal(preparerRapport({ ...base, jour: '2026-12-16' }).nbLances, 1);
  });
  test('enAttenteFin : toutes les opérations en attente (instantané), ids triés', () => {
    const r = preparerRapport({ ...base, membre: 'wissem' });
    assert.deepEqual(r.enAttenteFin, ['o1', 'o3']);
    assert.equal(r.nbEnAttenteFin, 2);
  });
  test('caisse comptée conforme : écart 0', () => {
    const r = preparerRapport({ ...base, caisseComptee: { liquideDzd: 28000, baridimobDzd: -110000 } });
    assert.deepEqual(r.ecart, { liquideDzd: 0, baridimobDzd: 0 });
  });
  test('caisse non comptée ou illisible : null', () => {
    const r = preparerRapport({ ...base, caisseComptee: { liquideDzd: 12.5, baridimobDzd: undefined } });
    assert.deepEqual(r.caisseComptee, { liquideDzd: null, baridimobDzd: null });
    assert.deepEqual(r.ecart, { liquideDzd: null, baridimobDzd: null });
    assert.deepEqual(preparerRapport({ ...base, caisseComptee: null }).ecart, { liquideDzd: null, baridimobDzd: null });
  });
  test('comptage à 0 sur une caisse théorique positive : écart négatif', () => {
    assert.equal(preparerRapport({ ...base, caisseComptee: { liquideDzd: 0 } }).ecart.liquideDzd, -28000);
  });
  test('soldes théoriques absents (à l\'aveugle) : null', () => {
    const r = preparerRapport({ ...base, soldesTheoriques: undefined, caisseComptee: { liquideDzd: 100 } });
    assert.deepEqual(r.caisseTheorique, { liquideDzd: null, baridimobDzd: null });
    assert.equal(r.ecart.liquideDzd, null);
  });
  test('jour sans opération, sans passation', () => {
    const r = preparerRapport({ ...base, operations: [], passation: undefined, compteRendu: undefined, problemes: null });
    assert.equal(r.nbLances, 0);
    assert.deepEqual(r.enAttenteFin, []);
    assert.equal(r.nbEnAttenteFin, 0);
    assert.equal(r.compteRendu, '');
    assert.equal(r.problemes, '');
    assert.deepEqual(r.passation, { versMembre: null, faiteLe: null, notes: '', confirmeeLe: null, confirmeeParUid: null });
  });
  test('faiteLe saisi conservé ; heures du service', () => {
    const r = preparerRapport({ ...base, passation: { versMembre: 'ryma', faiteLe: NOW - 1000, notes: '' }, debut: '08:30', fin: '16:30' });
    assert.equal(r.passation.faiteLe, NOW - 1000);
    assert.equal(r.debut, '08:30');
    assert.equal(r.fin, '16:30');
  });
  test('ne modifie pas ses arguments', () => {
    const copie = structuredClone(base);
    preparerRapport(base);
    assert.deepEqual(base, copie);
  });
});
