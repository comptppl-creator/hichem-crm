import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { noter, prenom, toutFait, etatDuJour, fusionnerBadges } from '../../src/core/fete.js';

const J = '2026-12-24';
const tache = (cle, genre) => ({ type: 'tache', cle, genre });

describe('gamification : quoi fêter', () => {
  it('prénom = premier mot du nom du compte', () => {
    assert.equal(prenom('  Sara Benali '), 'Sara');
    assert.equal(prenom('سارة بن علي'), 'سارة');
    assert.equal(prenom(null), '');
  });

  it('première tâche : effet + badge ; la même tâche n’est pas refêtée le même jour', () => {
    const a = noter(null, tache('fins:o1'), J);
    assert.equal(a.niveau, 'tache');
    assert.deepEqual(a.badges, ['premiere-tache']);
    const b = noter(a.etat, tache('fins:o1'), J);
    assert.equal(b.niveau, null);
    assert.deepEqual(b.badges, []);
  });

  it('badges de geste (lancer, vérifier, relancer) et série de cinq', () => {
    let r = noter(null, tache('lancer:1', 'lancer'), J);
    assert.ok(r.badges.includes('lanceur'));
    r = noter(r.etat, tache('verifier:1', 'verifier'), J);
    assert.deepEqual(r.badges, ['verificateur']);
    r = noter(r.etat, tache('relance:1', 'relance'), J);
    assert.deepEqual(r.badges, ['relanceur']);
    r = noter(r.etat, tache('a:4'), J);
    r = noter(r.etat, tache('a:5'), J);
    assert.deepEqual(r.badges, ['cinq-du-jour']);
  });

  it('les tâches du jour repartent à zéro le lendemain, les badges restent', () => {
    const a = noter(null, tache('a:1'), J);
    const e = etatDuJour(a.etat, '2026-12-25');
    assert.deepEqual(e.faits, []);
    assert.equal(e.badges['premiere-tache'], J);
    assert.equal(noter(a.etat, tache('a:1'), '2026-12-25').niveau, 'tache');
  });

  it('journée bouclée : une fois par jour, et jamais sans tâche faite', () => {
    assert.equal(noter(null, { type: 'journee' }, J).niveau, null);
    const a = noter(null, tache('a:1'), J);
    const b = noter(a.etat, { type: 'journee' }, J);
    assert.equal(b.niveau, 'jour');
    assert.deepEqual(b.badges, ['journee-bouclee']);
    assert.equal(noter(b.etat, { type: 'journee' }, J).niveau, null);
  });

  it('tableau vidé après travail → journée ; vide dès l’ouverture → rien', () => {
    assert.equal(noter(null, { type: 'tableau', total: 0 }, J).niveau, null);
    let r = noter(null, { type: 'tableau', total: 3 }, J);
    assert.equal(noter(r.etat, { type: 'tableau', total: 0 }, J).niveau, null); // rien fait par cette personne
    r = noter(r.etat, tache('a:1'), J);
    assert.equal(noter(r.etat, { type: 'tableau', total: 0 }, J).niveau, 'jour');
  });

  it('objectif de la semaine : une fois par type et par semaine', () => {
    const a = noter(null, { type: 'objectifs', semaine: '2026-S52', atteints: ['relances'] }, J);
    assert.equal(a.niveau, 'semaine');
    assert.deepEqual(a.badges, ['semaine-reussie']);
    assert.equal(noter(a.etat, { type: 'objectifs', semaine: '2026-S52', atteints: ['relances'] }, J).niveau, null);
    assert.deepEqual(noter(a.etat, { type: 'objectifs', semaine: '2026-S52', atteints: ['relances', 'clients'] }, J).objectifs, ['clients']);
  });

  it('état abîmé toléré ; toutFait', () => {
    assert.equal(noter({ faits: 'x', badges: 3, semaines: {} }, tache('a:1'), J).niveau, 'tache');
    assert.equal(toutFait([{ cle: 'a' }], { a: { etat: 'fait' } }), true);
    assert.equal(toutFait([{ cle: 'a' }, { cle: 'b' }], { a: { etat: 'fait' } }), false);
    assert.equal(toutFait([], {}), false);
  });
});

describe('gamification : cohérence', () => {
  it('chaque badge a un dessin et ses textes FR + AR', async () => {
    const { BADGES } = await import('../../src/core/fete.js');
    const { IDS_BADGES } = await import('../../src/ui/fete-badges.js');
    const fr = (await import('../../src/i18n/fr.fete.js')).default;
    const ar = (await import('../../src/i18n/ar.fete.js')).default;
    assert.deepEqual([...IDS_BADGES], [...BADGES]);
    assert.deepEqual(Object.keys(ar).sort(), Object.keys(fr).sort());
    for (const id of BADGES) for (const k of [`fete.badge.${id}`, `fete.badge.${id}.comment`]) assert.ok(fr[k] && ar[k], k);
  });
});

it('badges du compte : union avec l’appareil, le jour du compte l’emporte, écriture seulement s’il en manque', () => {
  assert.deepEqual(fusionnerBadges({ lanceur: '2027-01-01' }, { lanceur: '2027-02-01' }), { badges: { lanceur: '2027-01-01' }, aEcrire: false });
  assert.deepEqual(fusionnerBadges({}, { relanceur: '2027-01-02', inconnu: '2027-01-02', lanceur: 'hier' }), { badges: { relanceur: '2027-01-02' }, aEcrire: true });
  assert.deepEqual(fusionnerBadges(undefined, undefined), { badges: {}, aEcrire: false });
});
