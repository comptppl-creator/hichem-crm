import { etatDemande } from '../../src/core/verification.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ETATS, ETATS_FINAUX, POINTS, controleurPourCreation, actionsPossibles, preparerAction,
} from '../../src/core/controle-sponsor.js';

const NOW = 1_800_000_000_000;
const OK = Object.fromEntries(POINTS.map((p) => [p, { ok: true }]));
const KO = { ...OK, budget: { ok: false } };
const base = { id: 'ver_ope_1', etat: 'en_attente', executant: 'u_exec', demandePar: 'u_exec', controleur: 'u_ctl' };
const faire = (d, action, o = {}) => ({ ...d, ...preparerAction(d, { action, uid: 'u_ctl', now: NOW, ...o }) });

test('les sept états et les cinq points (durée = dates)', () => {
  assert.deepEqual(ETATS, ['en_attente', 'en_cours', 'verifie', 'ecart', 'correction_demandee', 'a_reverifier', 'valide_apres_correction']);
  assert.deepEqual(ETATS_FINAUX, ['verifie', 'valide_apres_correction']);
  assert.deepEqual(POINTS, ['statut', 'budget', 'dates', 'ciblage', 'plateforme']);
});

test('contrôleur à la création : le contrôleur du jour, sinon l’assistante', () => {
  assert.equal(controleurPourCreation({ executant: 'u_exec', controleurs: ['u_ctl'] }), 'u_ctl');
  assert.equal(controleurPourCreation({ executant: 'u_exec', controleurs: ['u_exec'] }), 'assistant');
  assert.equal(controleurPourCreation({ executant: 'u_exec', controleurs: [] }), 'assistant');
  assert.equal(controleurPourCreation({ executant: 'u_exec', controleurs: ['u_exec', 'u_b'] }), 'u_b');
});

test('parcours conforme', () => {
  const c = faire(base, 'prendre');
  assert.equal(c.etat, 'en_cours');
  assert.equal(c.priseEnChargeLe, NOW);
  const f = faire(c, 'juger', { criteres: OK });
  assert.equal(f.etat, 'verifie');
  assert.equal(f.verdict, 'ok');
  assert.equal(f.verifiePar, 'u_ctl');
  assert.deepEqual(actionsPossibles(f, { uid: 'u_ctl' }), []);
});

test('anomalie → correction demandée → à revérifier → validé après correction', () => {
  let d = faire(faire(base, 'prendre'), 'juger', { criteres: KO, note: 'budget différent' });
  assert.equal(d.etat, 'ecart');
  assert.equal(d.verdict, 'a_corriger');
  d = faire(d, 'demander_correction', { note: 'remettre le budget' });
  assert.equal(d.etat, 'correction_demandee');
  assert.equal(d.consigne, 'remettre le budget');
  d = faire(d, 'signaler_corrige', { uid: 'u_exec' });
  assert.equal(d.etat, 'a_reverifier');
  assert.equal(faire(d, 'juger', { criteres: KO, note: 'toujours faux' }).etat, 'ecart');
  assert.equal(faire(d, 'juger', { criteres: OK }).etat, 'valide_apres_correction');
});

test('une anomalie exige les cinq points et une note', () => {
  const d = faire(base, 'prendre');
  assert.throws(() => faire(d, 'juger', { criteres: KO }), /note_obligatoire/);
  assert.throws(() => faire(d, 'juger', { criteres: { budget: { ok: true } } }), /points_invalides/);
});

test('jamais l’exécutant ni le demandeur, même désigné contrôleur', () => {
  for (const d of [{ ...base, controleur: 'u_exec' }, { ...base, controleur: 'u_dem', demandePar: 'u_dem' }]) {
    assert.deepEqual(actionsPossibles(d, { uid: d.controleur }), []);
  }
  assert.deepEqual(actionsPossibles(base, { uid: 'u_autre' }), []);
});

test('entrée confiée à l’assistante : seul le rôle assistant contrôle', () => {
  const d = { ...base, controleur: 'assistant' };
  assert.deepEqual(actionsPossibles(d, { uid: 'u_ia', role: 'assistant' }), ['prendre', 'juger']);
  assert.deepEqual(actionsPossibles(d, { uid: 'u_ctl', role: 'equipe' }), []);
});

test('demande sans contrôleur (D57) : inchangée, aucune action ici', () => {
  const d = { ...base, controleur: undefined };
  assert.deepEqual(actionsPossibles(d, { uid: 'u_ctl', role: 'assistant' }), []);
});

test('demandesVerification : les états de correction bloquent une nouvelle demande et ont un badge', async () => {
  const { etatDemande, badgeDemande } = await import('../../src/core/verification.js');
  for (const etat of ['correction_demandee', 'a_reverifier']) {
    assert.equal(etatDemande([{ id: 'ver_ope_1', sponsorId: 'ope_1', etat }], 'ope_1').peutDemander, false);
  }
  assert.equal(etatDemande([{ id: 'ver_ope_1', sponsorId: 'ope_1', etat: 'valide_apres_correction' }], 'ope_1').peutDemander, true);
  for (const etat of ETATS) assert.notEqual(badgeDemande({ etat }).cle, 'aucune', etat);
});

test('une anomalie ouverte n’est pas effacée par une nouvelle demande (D57 sans contrôleur inchangé)', () => {
  const d = { id: 'ver_s1', sponsorId: 's1', etat: 'ecart', demandeLe: 1 };
  assert.equal(etatDemande([{ ...d, controleur: 'assistant' }], 's1').peutDemander, false);
  assert.equal(etatDemande([d], 's1').peutDemander, true);
  assert.equal(etatDemande([{ ...d, etat: 'valide_apres_correction', controleur: 'assistant' }], 's1').peutDemander, true);
});

test('entrée de l’assistante : l’admin demande la correction et revérifie, sauf son propre lancement', () => {
  const d = { controleur: 'assistant', executant: 'u_e', demandePar: 'u_e' };
  const admin = { uid: 'u_a', role: 'admin' };
  assert.deepEqual(actionsPossibles({ ...d, etat: 'ecart' }, admin), ['demander_correction']);
  assert.deepEqual(actionsPossibles({ ...d, etat: 'a_reverifier' }, admin), ['juger']);
  assert.deepEqual(actionsPossibles({ ...d, etat: 'en_attente' }, admin), []);
  assert.deepEqual(actionsPossibles({ ...d, etat: 'a_reverifier', executant: 'u_a' }, admin), []);
  assert.deepEqual(actionsPossibles({ ...d, etat: 'ecart' }, { uid: 'u_x', role: 'equipe' }), []);
});
