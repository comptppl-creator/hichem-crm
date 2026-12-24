import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { etatRapportMidi, preparerRapportMidi, preparerPassationSoir, confirmerPassationSoir } from '../../src/core/passation-soir.js';
import { creerProbleme } from '../../src/core/problemes.js';
import { msDe } from '../../src/core/dates.js';

const JOUR = '2027-01-10';
const a = (h) => msDe(JOUR, h);
const code = (c) => (e) => e.name === 'ErreurMetier' && e.code === c;
const probleme = (id, over = {}) => ({ ...creerProbleme({ titre: id, urgence: 'normal', uid: 'u1', now: a('09:00') }), id, ...over });

describe('rapport de mi-journée (15:00)', () => {
  it('attendu à partir de 15:00 heure d\'Alger', () => {
    assert.equal(etatRapportMidi(a('14:59'), false), 'avant');
    assert.equal(etatRapportMidi(a('15:00'), false), 'a_faire');
    assert.equal(etatRapportMidi(a('18:00'), false), 'a_faire');
    assert.equal(etatRapportMidi(a('09:00'), true), 'fait');
  });

  it('garde le texte et l\'état du registre au moment de l\'envoi', () => {
    const r = preparerRapportMidi({ uid: 'u1', now: a('15:05'), fait: ' 3 relances ', reste: '1 devis', problemes: [probleme('p1', { urgence: 'urgent' })] });
    assert.deepEqual(r, { jour: JOUR, uid: 'u1', fait: '3 relances', reste: '1 devis', registre: { ouverts: 1, urgents: 1, enRetard: 1 }, creeLe: a('15:05') });
  });

  it('refuse un rapport vide ou trop long', () => {
    assert.throws(() => preparerRapportMidi({ uid: 'u1', now: a('15:00'), fait: ' ' }), code('requis'));
    assert.throws(() => preparerRapportMidi({ uid: 'u1', now: a('15:00'), fait: 'x'.repeat(501) }), code('trop_long'));
  });
});

describe('passation jour → soir', () => {
  const faire = (over = {}) => preparerPassationSoir({ deUid: 'u1', versUid: 'u5', now: a('16:00'), notes: 'rappeler à 19h',
    problemes: [probleme('p1'), probleme('p2', { etat: 'resolu' })], ...over });

  it('emporte les problèmes non résolus et la note', () => {
    assert.deepEqual(faire(), { jour: JOUR, deUid: 'u1', versUid: 'u5', notes: 'rappeler à 19h', problemeIds: ['p1'], creeLe: a('16:00'), confirmeeLe: null });
  });

  it('refuse de se passer la main à soi-même ou sans destinataire', () => {
    assert.throws(() => faire({ versUid: 'u1' }), code('doublon'));
    assert.throws(() => faire({ versUid: '' }), code('requis'));
  });

  it('seul le destinataire confirme, une seule fois', () => {
    const p = faire();
    assert.throws(() => confirmerPassationSoir(p, { uid: 'u1', now: a('16:10') }), code('refuse'));
    const ok = confirmerPassationSoir(p, { uid: 'u5', now: a('16:10') });
    assert.equal(ok.confirmeeLe, a('16:10'));
    assert.equal(p.confirmeeLe, null);
    assert.throws(() => confirmerPassationSoir(ok, { uid: 'u5', now: a('16:20') }), code('refuse'));
  });
});
