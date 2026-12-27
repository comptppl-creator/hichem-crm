import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ErreurMetier, CODES, estErreurMetier } from '../../src/core/erreurs.js';

test('ErreurMetier expose code, details, message === code', () => {
  const e = new ErreurMetier('requis', { champ: 'nom' });
  assert.ok(e instanceof Error);
  assert.ok(e instanceof ErreurMetier);
  assert.equal(e.code, 'requis');
  assert.equal(e.message, 'requis');
  assert.deepEqual(e.details, { champ: 'nom' });
  assert.equal(e.name, 'ErreurMetier');
});

test('details absent ou null → objet vide', () => {
  assert.deepEqual(new ErreurMetier('inconnue').details, {});
  assert.deepEqual(new ErreurMetier('inconnue', null).details, {});
});

test('CODES : les 32 codes (§2.5 + profil_non_cree), sans doublon', () => {
  assert.equal(CODES.length, 32);
  assert.equal(new Set(CODES).size, 32);
  for (const c of ['requis', 'montant_invalide', 'entier_attendu', 'positif_attendu', 'trop_grand', 'trop_long',
    'date_invalide', 'heure_invalide', 'mois_invalide', 'valeur_inconnue', 'executant_requis',
    'verificateur_identique', 'verificateur_requis', 'motif_requis', 'transition_interdite',
    'date_execution_requise', 'date_future', 'date_verrouillee', 'taux_invalide', 'client_introuvable',
    'operation_introuvable', 'doublon', 'refuse', 'hors_ligne', 'profil_absent', 'compte_inactif',
    'connexion_refusee', 'profil_non_cree', 'import_format_inconnu', 'import_vide', 'quota', 'inconnue']) {
    assert.ok(CODES.includes(c), c);
  }
});

test('estErreurMetier', () => {
  assert.equal(estErreurMetier(new ErreurMetier('refuse')), true);
  assert.equal(estErreurMetier(new Error('refuse')), false);
  assert.equal(estErreurMetier(null), false);
  assert.equal(estErreurMetier(undefined), false);
  assert.equal(estErreurMetier({ code: 'refuse' }), false);
  assert.equal(estErreurMetier('refuse'), false);
});

test('assert.throws reconnaît le code', () => {
  assert.throws(() => { throw new ErreurMetier('doublon'); }, { code: 'doublon' });
});
