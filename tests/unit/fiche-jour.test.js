import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ficheDuJour, cocher, resteAFaire, LIGNES_PAR_PROFIL } from '../../src/core/fiche-jour.js';

const code = (c) => (e) => e.name === 'ErreurMetier' && e.code === c;

describe('fiche du jour par profil', () => {
  it('une courte liste par profil, sans note ni score', () => {
    for (const profil of ['relation_client', 'controle', 'production']) {
      const f = ficheDuJour({ jour: '2027-01-10', uid: 'u1', profil });
      assert.deepEqual(Object.keys(f), ['jour', 'uid', 'profil', 'lignes']);
      assert.ok(f.lignes.length >= 3 && f.lignes.length <= 6);
      assert.deepEqual(f.lignes.map((l) => l.cle), LIGNES_PAR_PROFIL[profil]);
      assert.ok(f.lignes.every((l) => l.fait === false));
    }
  });

  it('pas de fiche un jour de repos ou avant la rotation', () => {
    assert.equal(ficheDuJour({ jour: '2027-01-08', uid: 'u1', profil: 'repos' }), null);
    assert.equal(ficheDuJour({ jour: '2026-12-28', uid: 'u1', profil: null }), null);
    assert.throws(() => ficheDuJour({ jour: '2027-01-10', uid: 'u1', profil: 'vente' }), code('valeur_inconnue'));
  });

  it('cocher et décocher sans modifier l\'original', () => {
    const f = ficheDuJour({ jour: '2027-01-10', uid: 'u1', profil: 'controle' });
    const cle = f.lignes[0].cle;
    const g = cocher(f, cle, true);
    assert.equal(f.lignes[0].fait, false);
    assert.equal(g.lignes[0].fait, true);
    assert.equal(resteAFaire(g), f.lignes.length - 1);
    assert.equal(resteAFaire(cocher(g, cle, false)), f.lignes.length);
    assert.throws(() => cocher(f, 'autre', true), code('valeur_inconnue'));
  });
});
