// Ciblage attendu (D56) : forme, bornes, suggestion, alerte « manquant ». Données inventées.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  validerCiblage, normaliserCiblage, ciblageRenseigne, suggestionCiblage, ciblagePourDemande, elementsCiblage, clientsSansCiblage,
} from '../../src/core/ciblage.js';
import { alertesAutomatiques } from '../../src/core/alertes.js';
import { validerClient } from '../../src/core/validation.js';

const ok = { ageMin: 18, ageMax: 45, genre: 'femmes', placements: ['facebook', 'instagram'], note: 'zone Alger' };

test('validerCiblage : forme valide, âges 13–65 ou null, genre, placements sans doublon, note ≤ 200', () => {
  assert.equal(validerCiblage(ok).ok, true);
  assert.equal(validerCiblage({ ageMin: null, ageMax: null, genre: 'tous', placements: [] }).ok, true);
  for (const mauvais of [
    { ...ok, ageMin: 12 }, { ...ok, ageMax: 66 }, { ...ok, ageMin: 20.5 }, { ...ok, ageMin: '18' }, { ...ok, ageMin: 50, ageMax: 30 },
    { ...ok, genre: 'autre' }, { ...ok, placements: ['facebook', 'facebook'] }, { ...ok, placements: ['snap'] },
    { ...ok, note: 'x'.repeat(201) }, { ...ok, inconnu: 1 }, { ageMin: 18 },
  ]) assert.equal(validerCiblage(mauvais).ok, false, JSON.stringify(mauvais));
  assert.equal(validerCiblage({ ...ok, note: 'x'.repeat(200) }).ok, true);
  assert.equal(validerCiblage(null).ok, false);
  assert.equal(validerCiblage([]).ok, false);
});

test('normaliserCiblage : texte → entier, vide → null, placements ordonnés sans doublon, note nettoyée', () => {
  const n = normaliserCiblage({ ageMin: '18', ageMax: '', genre: 'hommes', placements: ['tiktok', 'facebook', 'tiktok'], note: '  a   b ' });
  assert.deepEqual(n, { ageMin: 18, ageMax: null, genre: 'hommes', placements: ['facebook', 'tiktok'], note: 'a b' });
  assert.equal(normaliserCiblage(null), null);
  assert.equal(normaliserCiblage(ok, { avecNote: false }).note, undefined);
});

test('ciblageRenseigne : vide (tous, sans âge ni placement) ≠ renseigné', () => {
  assert.equal(ciblageRenseigne(ok), true);
  assert.equal(ciblageRenseigne({ ageMin: null, ageMax: null, genre: 'tous', placements: [] }), false);
  assert.equal(ciblageRenseigne({ ageMin: null, ageMax: null, genre: 'hommes', placements: [] }), true);
  assert.equal(ciblageRenseigne(undefined), false);
});

test('suggestionCiblage : sponsor précédent d\'abord, sinon client, sinon rien (jamais deviné)', () => {
  const c2 = { ageMin: 25, ageMax: null, genre: 'tous', placements: ['whatsapp'], note: '' };
  assert.deepEqual(suggestionCiblage({ precedent: { ciblageAttendu: c2 }, client: { ciblageAttendu: ok } }), { ...c2 });
  assert.equal(suggestionCiblage({ precedent: {}, client: { ciblageAttendu: ok } }).ageMin, 18);
  assert.equal(suggestionCiblage({ precedent: null, client: {} }), null);
  assert.equal(suggestionCiblage(), null);
});

test('ciblagePourDemande : 4 champs exacts, sans note ; null si invalide', () => {
  assert.deepEqual(Object.keys(ciblagePourDemande(ok)).sort(), ['ageMax', 'ageMin', 'genre', 'placements']);
  assert.equal(ciblagePourDemande({ ...ok, ageMin: 5 }), null);
});

test('elementsCiblage : âge en intervalle, minimum seul, maximum seul', () => {
  assert.equal(elementsCiblage(ok).age, '18–45');
  assert.equal(elementsCiblage({ ...ok, ageMax: null }).age, '18+');
  assert.equal(elementsCiblage({ ...ok, ageMin: null }).age, '–45');
  assert.equal(elementsCiblage({ ageMin: null, ageMax: null, genre: 'tous', placements: [] }).age, null);
});

test('validerClient : ciblageAttendu optionnel (null accepté) ; invalide refusé', () => {
  const base = { nom: 'Client Test', telephone: '', instagram: '', notes: '' };
  assert.equal(validerClient(base).ok, true);
  assert.equal(validerClient({ ...base, ciblageAttendu: null }).ok, true);
  assert.equal(validerClient({ ...base, ciblageAttendu: ok }).ok, true);
  assert.equal(validerClient({ ...base, ciblageAttendu: { ...ok, ageMin: 3 } }).ok, false);
});

test('clientsSansCiblage : clients avec sponsor actif (lancé / ouvert actif), non archivés, sans ciblage renseigné', () => {
  const clients = [{ id: 'a', nom: 'A' }, { id: 'b', nom: 'B', ciblageAttendu: ok }, { id: 'c', nom: 'C', archive: true }, { id: 'd', nom: 'D' }, { id: 'e', nom: 'E' }];
  const operations = [{ clientId: 'a', statut: 'lance' }, { clientId: 'b', statut: 'lance' }, { clientId: 'c', statut: 'lance' }, { clientId: 'd', statut: 'termine' }];
  const sponsorsOuverts = [{ clientId: 'e', statut: 'actif' }, { clientId: 'd', statut: 'cloture' }];
  assert.deepEqual(clientsSansCiblage({ clients, operations, sponsorsOuverts }).map((c) => c.id), ['a', 'e']);
  assert.deepEqual(clientsSansCiblage({}), []);
});

test('alertesAutomatiques : « ciblage manquant » = info, id déterministe auto_ciblage_{clientId}, non bloquante', () => {
  const r = alertesAutomatiques({ today: '2026-12-24', now: 1, clients: [{ id: 'a', nom: 'A', soldeDzd: 0 }], operations: [{ id: 'o1', clientId: 'a', statut: 'lance', jourExecution: '2026-12-20', dureeJours: 7 }] });
  const x = r.filter((a) => a.type === 'ciblage');
  assert.equal(x.length, 1);
  assert.equal(x[0].id, 'auto_ciblage_a');
  assert.equal(x[0].niveau, 'info');
  assert.equal(x[0].visibilite, 'equipe');
  assert.equal(alertesAutomatiques({ today: '2026-12-24', now: 1, clients: [{ id: 'a', nom: 'A', soldeDzd: 0, ciblageAttendu: ok }], operations: [{ id: 'o1', clientId: 'a', statut: 'lance' }] }).some((a) => a.type === 'ciblage'), false);
});
