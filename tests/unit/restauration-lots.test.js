import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ecrituresRestauration, COLLECTIONS_RESTAURABLES } from '../../src/core/restauration-lots.js';

const sauvegarde = (collections) => ({ format: 'hichem-crm', version: 1, collections });

describe('restauration des lots 9, 10 et du planning', () => {
  it('une écriture par document, sans le champ id ; planning et fiche sont re-signés', () => {
    const e = ecrituresRestauration(sauvegarde({
      clients: [{ id: 'c1' }],
      planningSemaines: [{ id: '2027-01-03', du: '2027-01-03', majLe: 5, majPar: 'ancien' }],
      problemes: [{ id: 'p1', titre: 'x', creeLe: 5 }],
      fichesJour: [{ id: '2027-01-03_u1', jour: '2027-01-03', majLe: 5 }],
    }));
    assert.deepEqual(e, [
      { col: 'planningSemaines', id: '2027-01-03', data: { du: '2027-01-03' }, heure: true, auteur: true },
      { col: 'problemes', id: 'p1', data: { titre: 'x', creeLe: 5 }, heure: false, auteur: false },
      { col: 'fichesJour', id: '2027-01-03_u1', data: { jour: '2027-01-03' }, heure: true, auteur: false },
    ]);
    assert.equal(COLLECTIONS_RESTAURABLES.length, 7);
  });
  it('refuse un fichier qui n\'est pas une sauvegarde du CRM, ou un document sans identifiant', () => {
    const code = (c) => (e) => e.name === 'ErreurMetier' && e.code === c;
    assert.throws(() => ecrituresRestauration({ format: 'autre' }), code('valeur_inconnue'));
    assert.throws(() => ecrituresRestauration(sauvegarde({ problemes: [{ titre: 'x' }] })), code('requis'));
  });
});
