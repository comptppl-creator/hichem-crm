import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ETATS, POINTS, choisirControleur, controleursDuJour, idControle, creerControle, transitionPermise,
  appliquerAction, actionsPossibles, sponsorsSansControle, pointsDepuisVerification, MAX_HISTORIQUE,
} from '../../src/core/controle-sponsor.js';

const NOW = 1_800_000_000_000;
const SPONSOR = { id: 'ope_1', type: 'operation', plateforme: 'meta', clientId: 'cli_1', clientNom: 'Client A', executePar: 'douaa', enregistrePar: 'u_exec' };
const OK = Object.fromEntries(POINTS.map((p) => [p, true]));
const KO = { ...OK, budget: false };
const nouveau = (o = {}) => creerControle({ sponsor: SPONSOR, controleurUid: 'u_ctl', uid: 'u_exec', now: NOW, ...o }).doc;
const faire = (doc, action, uid, o = {}) => appliquerAction(doc, { action, uid, now: NOW + 1000, ...o });

test('les sept états et les cinq points', () => {
  assert.deepEqual(ETATS, ['en_attente', 'en_cours', 'conforme', 'anomalie', 'correction_demandee', 'a_reverifier', 'valide_apres_correction']);
  assert.deepEqual(POINTS, ['statut', 'budget', 'duree', 'ciblage', 'plateforme']);
});

test('choix du contrôleur : le contrôleur de la semaine, sinon l’assistante', () => {
  const base = { executants: ['u_exec'], assistanteUid: 'u_ia' };
  assert.equal(choisirControleur({ ...base, controleurs: ['u_ctl'] }), 'u_ctl');
  assert.equal(choisirControleur({ ...base, controleurs: ['u_exec'] }), 'u_ia', 'jamais son propre sponsor');
  assert.equal(choisirControleur({ ...base, controleurs: [] }), 'u_ia', 'aucun humain disponible');
  assert.equal(choisirControleur({ ...base, controleurs: ['u_exec', 'u_autre'] }), 'u_autre');
});

test('choix du contrôleur : personne de valable → null', () => {
  assert.equal(choisirControleur({ executants: ['u_ia'], controleurs: [], assistanteUid: 'u_ia' }), null);
  assert.equal(choisirControleur({ executants: ['u_exec'], controleurs: [], assistanteUid: null }), null);
});

test('contrôleurs du jour lus dans le planning (poste « controle » seulement)', () => {
  const planning = { jours: [{ jour: '2027-01-04', affectations: { a: { poste: 'controle' }, b: { poste: 'relation_client' } } },
    { jour: '2027-01-08', affectations: { a: { poste: 'repos' } } }] };
  assert.deepEqual(controleursDuJour(planning, '2027-01-04'), ['a']);
  assert.deepEqual(controleursDuJour(planning, '2027-01-08'), []);
  assert.deepEqual(controleursDuJour(null, '2027-01-04'), []);
});

test('entrée créée au lancement : en attente, id unique par sponsor', () => {
  const { id, doc } = creerControle({ sponsor: SPONSOR, controleurUid: 'u_ctl', uid: 'u_exec', now: NOW });
  assert.equal(id, idControle('ope_1'));
  assert.equal(id, 'ctl_ope_1');
  assert.equal(doc.etat, 'en_attente');
  assert.equal(doc.historique.length, 1);
  assert.equal(doc.points, null);
});

test('jamais contrôleur = exécutant', () => {
  assert.throws(() => nouveau({ controleurUid: 'u_exec' }), /controleur_executant/);
  assert.throws(() => nouveau({ membreControleur: 'douaa' }), /controleur_executant/, 'même membre que executePar');
});

test('parcours conforme', () => {
  const enCours = faire(nouveau(), 'prendre', 'u_ctl');
  assert.equal(enCours.etat, 'en_cours');
  const fini = faire(enCours, 'juger', 'u_ctl', { points: OK });
  assert.equal(fini.etat, 'conforme');
  assert.deepEqual(fini.points, OK);
  assert.equal(fini.historique.length, 3);
  assert.deepEqual(actionsPossibles(fini, { uid: 'u_ctl' }), []);
});

test('parcours anomalie → correction → revérification → validé après correction', () => {
  let d = faire(faire(nouveau(), 'prendre', 'u_ctl'), 'juger', 'u_ctl', { points: KO, note: 'budget saisi 20, réel 30' });
  assert.equal(d.etat, 'anomalie');
  d = faire(d, 'demander_correction', 'u_ctl', { note: 'remettre 20' });
  assert.equal(d.etat, 'correction_demandee');
  d = faire(d, 'signaler_corrige', 'u_exec');
  assert.equal(d.etat, 'a_reverifier');
  const encoreFaux = faire(d, 'juger', 'u_ctl', { points: KO, note: 'toujours 30' });
  assert.equal(encoreFaux.etat, 'anomalie');
  const bon = faire(d, 'juger', 'u_ctl', { points: OK });
  assert.equal(bon.etat, 'valide_apres_correction');
});

test('une anomalie exige les cinq points et une note', () => {
  const d = faire(nouveau(), 'prendre', 'u_ctl');
  assert.throws(() => faire(d, 'juger', 'u_ctl', { points: KO }), /note_obligatoire/);
  assert.throws(() => faire(d, 'juger', 'u_ctl', { points: { budget: true } }), /points_invalides/);
});

test('qui peut faire quoi', () => {
  const d = nouveau();
  assert.deepEqual(actionsPossibles(d, { uid: 'u_ctl' }), ['prendre']);
  assert.deepEqual(actionsPossibles(d, { uid: 'u_exec' }), []);
  assert.deepEqual(actionsPossibles(d, { uid: 'u_autre' }), []);
  assert.throws(() => faire(d, 'prendre', 'u_exec'), /action_interdite/);
  const c = faire(faire(faire(d, 'prendre', 'u_ctl'), 'juger', 'u_ctl', { points: KO, note: 'x' }), 'demander_correction', 'u_ctl', { note: 'y' });
  assert.deepEqual(actionsPossibles(c, { uid: 'u_exec' }), ['signaler_corrige']);
  assert.deepEqual(actionsPossibles(c, { uid: 'u_ctl' }), []);
});

test('l’admin peut réaffecter, jamais à l’exécutant, et ne contrôle pas son propre sponsor', () => {
  const d = nouveau();
  const r = faire(d, 'reaffecter', 'u_admin', { estAdmin: true, controleurUid: 'u_autre' });
  assert.equal(r.controleurUid, 'u_autre');
  assert.equal(r.etat, 'en_attente');
  assert.throws(() => faire(d, 'reaffecter', 'u_admin', { estAdmin: true, controleurUid: 'u_exec' }), /controleur_executant/);
  assert.throws(() => faire(d, 'prendre', 'u_exec', { estAdmin: true }), /action_interdite/);
});

test('abandon : retour en attente', () => {
  const d = faire(faire(nouveau(), 'prendre', 'u_ctl'), 'abandonner', 'u_ctl');
  assert.equal(d.etat, 'en_attente');
});

test('abandon d’une revérification : retour à « à revérifier », pas à « en attente »', () => {
  let d = faire(faire(nouveau(), 'prendre', 'u_ctl'), 'juger', 'u_ctl', { points: KO, note: 'x' });
  d = faire(faire(d, 'demander_correction', 'u_ctl', { note: 'y' }), 'signaler_corrige', 'u_exec');
  assert.ok(!actionsPossibles(d, { uid: 'u_ctl' }).includes('abandonner'));
});

test('historique borné, document d’origine jamais modifié', () => {
  const d = nouveau();
  const copie = structuredClone(d);
  faire(d, 'prendre', 'u_ctl');
  assert.deepEqual(d, copie);
  const plein = { ...d, historique: Array(MAX_HISTORIQUE).fill(d.historique[0]) };
  assert.throws(() => faire(plein, 'prendre', 'u_ctl'), /historique_plein/);
  assert.equal(transitionPermise('conforme', 'en_cours'), false);
});

test('contrôle de 100 % : les sponsors lancés sans entrée sont repérés', () => {
  const lances = [{ id: 'ope_1' }, { id: 'ope_2' }, { id: 'so_3' }];
  assert.deepEqual(sponsorsSansControle(lances, [{ sponsorId: 'ope_2' }]).map((s) => s.id), ['ope_1', 'so_3']);
});

test('l’exécutant réel (même membre, autre compte) peut signaler la correction', () => {
  let d = faire(faire(nouveau(), 'prendre', 'u_ctl'), 'juger', 'u_ctl', { points: KO, note: 'x' });
  d = faire(d, 'demander_correction', 'u_ctl', { note: 'y' });
  assert.equal(faire(d, 'signaler_corrige', 'u_autre_compte', { membre: 'douaa' }).etat, 'a_reverifier');
  assert.throws(() => faire(d, 'signaler_corrige', 'u_autre_compte', { membre: 'ryma' }), /action_interdite/);
});

test('points pré-remplis depuis la comparaison de l’assistante', () => {
  const r = { criteres: { budget: { ok: false }, dates: { ok: true }, ciblage: { ok: true } } };
  assert.deepEqual(pointsDepuisVerification(r, { statut: true, plateforme: true }), { statut: true, budget: false, duree: true, ciblage: true, plateforme: true });
});
