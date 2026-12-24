import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { creerProbleme, changerEtat, enRetard, trierRegistre, resumeRegistre } from '../../src/core/problemes.js';

const H = 3_600_000;
const T = 1_800_000_000_000;
const code = (c) => (e) => e.name === 'ErreurMetier' && e.code === c;
const p = (over = {}) => ({ ...creerProbleme({ titre: 'Page bloquée', urgence: 'normal', uid: 'u1', now: T }), ...over });

describe('registre des problèmes', () => {
  it('un problème naît « nouveau », tracé au nom de son auteur', () => {
    assert.deepEqual(creerProbleme({ titre: '  Page   bloquée ', detail: 'x', urgence: 'urgent', uid: 'u1', now: T }), {
      titre: 'Page bloquée', detail: 'x', urgence: 'urgent', etat: 'nouveau', responsableUid: null, creeParUid: 'u1', creeLe: T,
      resoluLe: null, historique: [{ etat: 'nouveau', uid: 'u1', le: T, note: '' }],
    });
  });

  it('refuse un titre vide ou trop long, une urgence inconnue, un auteur absent', () => {
    const essai = (over) => () => creerProbleme({ titre: 't', urgence: 'normal', uid: 'u1', now: T, ...over });
    assert.throws(essai({ titre: '  ' }), code('requis'));
    assert.throws(essai({ titre: 'a'.repeat(121) }), code('trop_long'));
    assert.throws(essai({ detail: 'a'.repeat(501) }), code('trop_long'));
    assert.throws(essai({ urgence: 'haute' }), code('valeur_inconnue'));
    assert.throws(essai({ uid: '' }), code('requis'));
  });

  it('change d\'état en ajoutant une ligne d\'historique, sans modifier l\'original', () => {
    const avant = p();
    const apres = changerEtat(avant, { etat: 'en_cours', uid: 'u2', now: T + H, note: 'je prends' });
    assert.equal(avant.etat, 'nouveau');
    assert.equal(avant.historique.length, 1);
    assert.equal(apres.etat, 'en_cours');
    assert.equal(apres.responsableUid, 'u2');
    assert.deepEqual(apres.historique[1], { etat: 'en_cours', uid: 'u2', le: T + H, note: 'je prends' });
  });

  it('« résolu » est daté et définitif ; on ne revient pas à « nouveau » ni au même état', () => {
    const fini = changerEtat(p(), { etat: 'resolu', uid: 'u2', now: T + H });
    assert.equal(fini.resoluLe, T + H);
    assert.throws(() => changerEtat(fini, { etat: 'en_cours', uid: 'u2', now: T + 2 * H }), code('transition_interdite'));
    assert.throws(() => changerEtat(p({ etat: 'en_cours' }), { etat: 'nouveau', uid: 'u2', now: T }), code('transition_interdite'));
    assert.throws(() => changerEtat(p(), { etat: 'nouveau', uid: 'u2', now: T }), code('transition_interdite'));
    assert.throws(() => changerEtat(p(), { etat: 'ferme', uid: 'u2', now: T }), code('valeur_inconnue'));
  });

  it('en retard après 1 h si urgent, 24 h sinon, tant qu\'il n\'est pas résolu', () => {
    const u = p({ urgence: 'urgent' });
    assert.equal(enRetard(u, T + H), false);
    assert.equal(enRetard(u, T + H + 1), true);
    assert.equal(enRetard(p(), T + 24 * H), false);
    assert.equal(enRetard(p({ etat: 'en_attente' }), T + 24 * H + 1), true);
    assert.equal(enRetard(p({ etat: 'resolu' }), T + 100 * H), false);
  });

  it('trie : non résolus d\'abord, retards, urgents, puis les plus anciens', () => {
    const now = T + 30 * H;
    const l = [
      p({ id: 'resolu', etat: 'resolu' }),
      p({ id: 'normal_recent', creeLe: now - H }),
      p({ id: 'urgent_frais', urgence: 'urgent', creeLe: now - 60_000 }),
      p({ id: 'normal_retard' }),
      p({ id: 'urgent_retard', urgence: 'urgent', creeLe: now - 2 * H }),
    ];
    assert.deepEqual(trierRegistre(l, now).map((x) => x.id), ['urgent_retard', 'normal_retard', 'urgent_frais', 'normal_recent', 'resolu']);
    assert.equal(l[0].id, 'resolu');
    assert.deepEqual(resumeRegistre(l, now), { ouverts: 4, urgents: 2, enRetard: 2 });
  });
});
