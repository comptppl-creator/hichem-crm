import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  PREMIER_CYCLE, motifRepos, controleurSemaine, planningSemaine, posteDe, documentSemaine,
} from '../../src/core/planning.js';

const EQUIPE = Object.freeze({ rotation: Object.freeze(['u1', 'u2', 'u3']), production: 'u4' });
const jourDe = (p, jour) => p.jours.find((j) => j.jour === jour);
const postes = (p, jour) => Object.fromEntries(Object.entries(jourDe(p, jour).affectations).map(([uid, a]) => [uid, a.poste]));
const code = (c) => (e) => e.name === 'ErreurMetier' && e.code === c;

describe('repos de l\'équipe de jour', () => {
  it('le vendredi est un jour de repos', () => assert.equal(motifRepos('2027-01-08'), 'vendredi'));

  it('un samedi sur deux, à partir du samedi 26/12/2026, avant comme après', () => {
    for (const j of ['2026-12-12', '2026-12-26', '2027-01-09', '2027-01-23']) assert.equal(motifRepos(j), 'samedi', j);
    for (const j of ['2026-12-19', '2027-01-02', '2027-01-16']) assert.equal(motifRepos(j), null, j);
  });

  it('les autres jours sont travaillés tant que le calendrier des fériés est vide', () => {
    assert.equal(motifRepos('2027-01-01'), 'vendredi');
    assert.equal(motifRepos('2027-01-03'), null);
    assert.equal(motifRepos('2027-07-05'), null);
  });

  it('un jour férié saisi est un repos', () => assert.equal(motifRepos('2027-07-05', ['2027-07-05']), 'ferie'));

  it('le repos hebdomadaire ne concerne que l\'équipe de jour : le soir travaille 7 j/7', () => {
    assert.equal(motifRepos('2027-01-08', [], 'soir'), null);
    assert.equal(motifRepos('2027-01-09', [], 'soir'), null);
  });

  it('un férié vaut pour les deux équipes, sauf celle saisie comme travaillant ce jour', () => {
    assert.equal(motifRepos('2027-07-05', ['2027-07-05'], 'soir'), 'ferie');
    const feries = [{ jour: '2027-07-05', travaille: ['soir'] }];
    assert.equal(motifRepos('2027-07-05', feries, 'soir'), null);
    assert.equal(motifRepos('2027-07-05', feries), 'ferie');
    assert.equal(motifRepos('2027-07-05', [{ jour: '2027-07-05', travaille: ['jour'] }]), null);
    // férié travaillé un vendredi : l'exception l'emporte sur le repos hebdomadaire
    assert.equal(motifRepos('2027-01-08', [{ jour: '2027-01-08', travaille: ['jour'] }]), null);
  });

  it('refuse une équipe inconnue', () => {
    assert.throws(() => motifRepos('2027-01-03', [], 'nuit'), code('valeur_inconnue'));
    assert.throws(() => motifRepos('2027-01-03', [{ jour: '2027-01-03', travaille: ['nuit'] }]), code('valeur_inconnue'));
  });

  it('une date invalide, dans le jour ou le calendrier, est refusée', () => {
    assert.throws(() => motifRepos('2027-02-30'), code('date_invalide'));
    assert.throws(() => motifRepos('2027-01-03', ['5 juillet']), code('date_invalide'));
  });
});

describe('rotation sur 3 semaines', () => {
  it('le premier cycle commence le dimanche 03/01/2027', () => {
    assert.equal(PREMIER_CYCLE, '2027-01-03');
    assert.equal(controleurSemaine(EQUIPE.rotation, '2027-01-02'), null);
    assert.equal(controleurSemaine(EQUIPE.rotation, '2027-01-03'), 'u1');
  });

  it('le contrôle change chaque dimanche et revient toutes les 3 semaines', () => {
    const suite = ['2027-01-09', '2027-01-10', '2027-01-17', '2027-01-24', '2027-03-28'].map((j) => controleurSemaine(EQUIPE.rotation, j));
    assert.deepEqual(suite, ['u1', 'u2', 'u3', 'u1', 'u1']);
  });
});

describe('planning d\'une semaine', () => {
  it('va du dimanche au samedi de la date demandée', () => {
    const p = planningSemaine({ jour: '2027-01-13', ...EQUIPE });
    assert.deepEqual([p.du, p.au, p.jours.length, p.jours[0].jour, p.jours[6].jour], ['2027-01-10', '2027-01-16', 7, '2027-01-10', '2027-01-16']);
  });

  it('jour travaillé : un contrôle, deux relation client, le 4e en production', () => {
    const p = planningSemaine({ jour: '2027-01-10', ...EQUIPE });
    assert.deepEqual(postes(p, '2027-01-11'), { u1: 'relation_client', u2: 'controle', u3: 'relation_client', u4: 'production' });
  });

  it('jour de repos : toute l\'équipe au repos, avec le motif', () => {
    const p = planningSemaine({ jour: '2027-01-03', ...EQUIPE });
    assert.equal(jourDe(p, '2027-01-08').repos, 'vendredi');
    assert.deepEqual(postes(p, '2027-01-08'), { u1: 'repos', u2: 'repos', u3: 'repos', u4: 'repos' });
    assert.equal(jourDe(p, '2027-01-09').repos, 'samedi');
    assert.equal(jourDe(p, '2027-01-07').repos, null);
  });

  it('avant le premier cycle : repos connus, postes de rotation non définis, production inchangée', () => {
    const p = planningSemaine({ jour: '2026-12-26', ...EQUIPE });
    assert.equal(jourDe(p, '2026-12-26').repos, 'samedi');
    assert.deepEqual(postes(p, '2026-12-21'), { u1: null, u2: null, u3: null, u4: 'production' });
  });

  it('une réaffectation ponctuelle ne change qu\'une personne un jour, même un jour de repos', () => {
    const p = planningSemaine({ jour: '2027-01-03', ...EQUIPE, reaffectations: [
      { jour: '2027-01-04', uid: 'u2', poste: 'controle' },
      { jour: '2027-01-08', uid: 'u4', poste: 'production' },
      { jour: '2027-02-01', uid: 'u1', poste: 'repos' },
    ] });
    assert.deepEqual(jourDe(p, '2027-01-04').affectations.u2, { poste: 'controle', reaffecte: true });
    assert.deepEqual(jourDe(p, '2027-01-04').affectations.u1, { poste: 'controle', reaffecte: false });
    assert.deepEqual(postes(p, '2027-01-05'), { u1: 'controle', u2: 'relation_client', u3: 'relation_client', u4: 'production' });
    assert.deepEqual(postes(p, '2027-01-08'), { u1: 'repos', u2: 'repos', u3: 'repos', u4: 'production' });
  });

  it('les arguments ne sont pas modifiés (listes gelées acceptées)', () => {
    const reaffectations = Object.freeze([Object.freeze({ jour: '2027-01-04', uid: 'u1', poste: 'repos' })]);
    planningSemaine({ jour: '2027-01-04', ...EQUIPE, feries: Object.freeze([]), reaffectations });
  });

  it('refuse une équipe incomplète ou avec un doublon', () => {
    const essai = (over) => () => planningSemaine({ jour: '2027-01-04', ...EQUIPE, ...over });
    assert.throws(essai({ rotation: ['u1', 'u2'] }), code('requis'));
    assert.throws(essai({ rotation: ['u1', 'u2', ''] }), code('requis'));
    assert.throws(essai({ production: undefined }), code('requis'));
    assert.throws(essai({ rotation: ['u1', 'u2', 'u2'] }), code('doublon'));
    assert.throws(essai({ production: 'u1' }), code('doublon'));
  });

  it('refuse une réaffectation inconnue ou en double', () => {
    const essai = (l) => () => planningSemaine({ jour: '2027-01-04', ...EQUIPE, reaffectations: l });
    const r = { jour: '2027-01-04', uid: 'u1', poste: 'controle' };
    assert.throws(essai([{ ...r, uid: 'u9' }]), code('valeur_inconnue'));
    assert.throws(essai([{ ...r, poste: 'pause' }]), code('valeur_inconnue'));
    assert.throws(essai([{ ...r, jour: 'lundi' }]), code('date_invalide'));
    assert.throws(essai([r, { ...r, poste: 'repos' }]), code('doublon'));
  });
});

describe('affectation stockée d\'une semaine', () => {
  const doc = { du: '2027-01-10', rotation: ['u1', 'u2', 'u3'], production: 'u4', soir: ['u5'], reaffectations: { '2027-01-11_u2': 'production', '2027-01-12_u5': 'controle' } };

  it('donne le poste d\'une personne un jour, réaffectation comprise', () => {
    assert.deepEqual(posteDe(doc, [], '2027-01-11', 'u2'), { equipe: 'jour', poste: 'production', repos: null });
    assert.deepEqual(posteDe(doc, [], '2027-01-11', 'u1'), { equipe: 'jour', poste: 'relation_client', repos: null });
    assert.deepEqual(posteDe(doc, [], '2027-01-15', 'u1'), { equipe: 'jour', poste: 'repos', repos: 'vendredi' });
  });

  it('équipe du soir : travaille le vendredi, sans poste sauf réaffectation ; férié = repos', () => {
    assert.deepEqual(posteDe(doc, [], '2027-01-15', 'u5'), { equipe: 'soir', poste: null, repos: null });
    assert.deepEqual(posteDe(doc, [], '2027-01-12', 'u5'), { equipe: 'soir', poste: 'controle', repos: null });
    assert.deepEqual(posteDe(doc, ['2027-01-13'], '2027-01-13', 'u5'), { equipe: 'soir', poste: 'repos', repos: 'ferie' });
  });

  it('personne hors planning ou semaine absente : null', () => {
    assert.equal(posteDe(doc, [], '2027-01-11', 'u9'), null);
    assert.equal(posteDe(null, [], '2027-01-11', 'u1'), null);
  });

  it('construit le document d\'une semaine, contrôleur compris', () => {
    const d = documentSemaine({ jour: '2027-01-13', rotation: ['u1', 'u2', 'u3'], production: 'u4', soir: ['u5'], reaffectations: doc.reaffectations });
    assert.deepEqual(d, { ...doc, controleurUid: 'u2' });
    assert.throws(() => documentSemaine({ jour: '2027-01-13', rotation: ['u1', 'u2', 'u3'], production: 'u4', soir: ['u5', 'u5'] }), code('doublon'));
    assert.throws(() => documentSemaine({ jour: '2027-01-13', rotation: ['u1', 'u2', 'u3'], production: 'u4', reaffectations: { '2027-01-20_u1': 'repos' } }), code('valeur_inconnue'));
  });
});
