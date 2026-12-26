import { test } from 'node:test';
import assert from 'node:assert/strict';
import { posteDe, documentSemaine, semaineEffective, horairesEffectifs, documentHoraires, reaffectationsDeLEquipe } from '../../src/core/planning.js';

const eq = { rotation: ['u1', 'u2', 'u3'], production: 'u4' };
const doc = (o = {}) => ({ du: '2026-12-20', ...eq, soir: ['u3', 'u4'], reaffectations: { '2026-12-21_u1': 'production' }, ...o });

test('du soir ET en rotation ou production : garde son poste, sans le repos du jour', () => {
  assert.deepEqual(posteDe(doc({ du: '2027-01-03' }), [], '2027-01-08', 'u3'), { equipe: 'soir', poste: 'relation_client', repos: null });
  assert.deepEqual(posteDe(doc(), [], '2026-12-26', 'u4'), { equipe: 'soir', poste: 'production', repos: null });
  assert.deepEqual(posteDe(doc(), [], '2026-12-26', 'u1'), { equipe: 'jour', poste: 'repos', repos: 'samedi' });
  assert.equal(documentSemaine({ jour: '2026-12-22', ...eq, soir: ['u3'] }).soir[0], 'u3');
  assert.throws(() => documentSemaine({ jour: '2026-12-22', ...eq, soir: ['u5', 'u5'] }), (e) => e.code === 'doublon');
});

test('réglages par personne : horaire, vendredi, samedi (jamais / un sur deux / chaque semaine)', () => {
  const h = { u1: { horaire: 'jour', vendredi: false, samedi: 'toujours' }, u2: { horaire: 'jour', vendredi: true, samedi: 'alterne', samediRef: '2027-01-02' },
    u3: { horaire: 'jour', vendredi: false, samedi: 'jamais' }, u4: { horaire: 'soir', vendredi: true, samedi: 'jamais' } };
  const r = (jour, uid) => posteDe(doc({ du: '2027-01-03' }), [], jour, uid, h).repos;
  assert.deepEqual(['u1', 'u2', 'u3', 'u4'].map((u) => r('2027-01-08', u)), [null, 'vendredi', null, 'vendredi']);
  assert.deepEqual([r('2027-01-09', 'u1'), r('2027-01-09', 'u2'), r('2027-01-16', 'u2'), r('2026-12-19', 'u2'), r('2027-01-16', 'u3')], ['samedi', null, 'samedi', 'samedi', null]);
  assert.equal(posteDe(doc(), [], '2026-12-26', 'u3', h).equipe, 'jour', 'le réglage l’emporte sur la liste du soir');
  assert.equal(posteDe(doc(), ['2026-12-23'], '2026-12-23', 'u4', h).repos, 'ferie');
});

test('une semaine non enregistrée reprend la dernière équipe, sans les réaffectations ; le contrôle tourne', () => {
  const docs = [doc({ du: '2027-01-03' }), doc({ du: '2027-02-07', production: 'u9', soir: [] })];
  const s = semaineEffective(docs, '2027-01-24');
  assert.deepEqual([s.du, s.production, s.reaffectations, s.controleurUid, s.heritee], ['2027-01-24', 'u4', {}, 'u1', '2027-01-03']);
  assert.equal(semaineEffective(docs, '2027-01-03').heritee, undefined);
  assert.equal(semaineEffective(docs, '2027-02-14').production, 'u9');
  assert.equal(semaineEffective(docs, '2026-12-27'), null, 'rien avant la première équipe');
});

test('les réglages valent à partir de leur semaine, sans réécrire le passé', () => {
  const docs = [{ du: '2027-01-10', personnes: { u1: 1 } }, { du: '2027-02-07', personnes: { u1: 2 } }];
  assert.deepEqual([horairesEffectifs(docs, '2027-01-03'), horairesEffectifs(docs, '2027-01-31'), horairesEffectifs(docs, '2027-02-07')], [{}, { u1: 1 }, { u1: 2 }]);
});

test('réglages enregistrés : propres, et le « prochain repos » est un samedi', () => {
  const d = documentHoraires('2026-12-30', { u1: { horaire: 'jour', vendredi: true, samedi: 'alterne', samediRef: '2027-01-09', x: 1 }, u2: { horaire: 'soir', vendredi: false, samedi: 'jamais', samediRef: '2027-01-01' } });
  assert.deepEqual(d, { du: '2026-12-27', personnes: { u1: { horaire: 'jour', vendredi: true, samedi: 'alterne', samediRef: '2027-01-09' }, u2: { horaire: 'soir', vendredi: false, samedi: 'jamais', samediRef: '' } } });
  for (const x of [{ samedi: 'alterne', samediRef: '2027-01-08' }, { samedi: 'alterne' }]) assert.throws(() => documentHoraires('2026-12-30', { u1: { horaire: 'jour', vendredi: true, ...x } }), (e) => e.code === 'samedi_attendu');
  assert.throws(() => documentHoraires('2026-12-30', { u1: { horaire: 'nuit', vendredi: true, samedi: 'jamais' } }), (e) => e.code === 'valeur_inconnue');
});

test('retirer quelqu’un de l’équipe abandonne ses réaffectations : la semaine reste enregistrable', () => {
  const r = { '2026-12-21_u5': 'controle', '2026-12-22_u1': 'repos' };
  assert.deepEqual(reaffectationsDeLEquipe(r, [...eq.rotation, eq.production, '']), { '2026-12-22_u1': 'repos' });
  assert.ok(documentSemaine({ jour: '2026-12-22', ...eq, reaffectations: reaffectationsDeLEquipe(r, [...eq.rotation, eq.production]) }));
});
