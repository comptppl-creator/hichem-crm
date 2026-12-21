// Demande d'actualisation client (lot 20) : id déterministe (client + jour d'Alger), états, transitions,
// validation miroir des règles, état du bouton « Demander une actualisation ».
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ETATS, CHAMPS_DEMANDE, CHAMPS_OBLIGATOIRES, TRANSITIONS, MAX_MESSAGE, tonEtat,
  idDemande, creerDemande, transitionPermise, validerDemande, validerMiseAJour, etatBouton,
} from '../../src/core/actualisation.js';

// 19/12/2026 11:20 à Alger = 10:20 UTC
const NOW = Date.UTC(2026, 11, 19, 10, 20);
const codes = (r) => r.erreurs.map((e) => `${e.champ}:${e.code}`);

test('états : 4 états, transitions en avant seulement, jamais de retour', () => {
  assert.deepEqual(ETATS, ['en_attente', 'en_cours', 'terminee', 'echouee']);
  assert.deepEqual(TRANSITIONS.en_attente, ['en_cours', 'terminee', 'echouee']);
  assert.deepEqual(TRANSITIONS.en_cours, ['terminee', 'echouee']);
  assert.deepEqual(TRANSITIONS.terminee, []);
  assert.deepEqual(TRANSITIONS.echouee, []);
  assert.equal(transitionPermise('en_attente', 'en_cours'), true);
  assert.equal(transitionPermise('en_cours', 'en_attente'), false);
  assert.equal(transitionPermise('terminee', 'en_cours'), false);
  assert.equal(transitionPermise('en_attente', 'en_attente'), false);
  assert.equal(transitionPermise('x', 'en_cours'), false);
});

test('idDemande : client + jour d\'Alger (UTC+1) ; minuit d\'Alger = nouveau jour', () => {
  assert.equal(idDemande('cli_1', '2026-12-19'), 'cli_1_2026-12-19');
  assert.equal(creerDemande({ clientId: 'cli_1', clientNom: 'A', uid: 'u', now: NOW }).id, 'cli_1_2026-12-19');
  // 23:30 UTC le 19 = 00:30 le 20 à Alger
  const t = Date.UTC(2026, 11, 19, 23, 30);
  assert.equal(creerDemande({ clientId: 'cli_1', clientNom: 'A', uid: 'u', now: t }).id, 'cli_1_2026-12-20');
  assert.throws(() => idDemande('', '2026-12-19'));
  assert.throws(() => idDemande('cli_1', '19/12/2026'));
});

test('creerDemande : exactement les champs obligatoires, état en_attente, nom nettoyé et borné', () => {
  const { id, doc } = creerDemande({ clientId: 'cli_1', clientNom: '  Ali   Ben  ', uid: 'u_douaa', now: NOW });
  assert.equal(id, 'cli_1_2026-12-19');
  assert.deepEqual(Object.keys(doc).sort(), [...CHAMPS_OBLIGATOIRES].sort());
  assert.deepEqual(doc, { clientId: 'cli_1', clientNom: 'Ali Ben', jour: '2026-12-19', statut: 'en_attente', demandeLe: NOW, demandePar: 'u_douaa' });
  const long = creerDemande({ clientId: 'cli_1', clientNom: 'é'.repeat(200), uid: 'u', now: NOW }).doc;
  assert.equal([...long.clientNom].length, 80);
  assert.ok(validerDemande(doc, id, { now: NOW }).ok);
});

test('validerDemande : accepte une demande valide, avec ses champs facultatifs de suivi', () => {
  const { id, doc } = creerDemande({ clientId: 'cli_1', clientNom: 'A', uid: 'u', now: NOW });
  assert.ok(validerDemande(doc, id, { now: NOW }).ok);
  const suivie = { ...doc, statut: 'echouee', majLe: NOW + 1000, majPar: 'u_assistant', message: 'Compte pub non autorisé' };
  assert.ok(validerDemande(suivie, id, { now: NOW + 2000 }).ok);
});

test('validerDemande : refus (id, jour, état, champs inconnus ou absents, bornes, futur)', () => {
  const { id, doc } = creerDemande({ clientId: 'cli_1', clientNom: 'A', uid: 'u', now: NOW });
  assert.ok(codes(validerDemande(doc, 'cli_1_2026-12-18', { now: NOW })).includes('id:id_incoherent'));
  assert.ok(codes(validerDemande({ ...doc, jour: '2026-13-40' }, id, { now: NOW })).includes('jour:jour_invalide'));
  assert.ok(codes(validerDemande({ ...doc, statut: 'annulee' }, id, { now: NOW })).includes('statut:etat_inconnu'));
  assert.ok(codes(validerDemande({ ...doc, secret: 'x' }, id, { now: NOW })).includes('secret:champ_inconnu'));
  for (const c of CHAMPS_OBLIGATOIRES) {
    const d = { ...doc }; delete d[c];
    assert.ok(validerDemande(d, id, { now: NOW }).erreurs.some((e) => e.champ === c), c);
  }
  assert.ok(codes(validerDemande({ ...doc, clientNom: 'x'.repeat(81) }, id, { now: NOW })).includes('clientNom:trop_long'));
  assert.ok(codes(validerDemande({ ...doc, message: 'x'.repeat(MAX_MESSAGE + 1) }, id, { now: NOW })).includes('message:trop_long'));
  assert.ok(codes(validerDemande({ ...doc, demandeLe: NOW + 10 * 60_000 }, id, { now: NOW })).includes('demandeLe:instant_invalide'));
  assert.ok(codes(validerDemande({ ...doc, demandeLe: 5 }, id, { now: NOW })).includes('demandeLe:instant_invalide'));
  assert.equal(validerDemande(null, id).ok, false);
  assert.ok(CHAMPS_DEMANDE.includes('message'));
});

test('validerMiseAJour : l\'assistant fait avancer l\'état ; identité figée ; final = plus de changement', () => {
  const { doc } = creerDemande({ clientId: 'cli_1', clientNom: 'A', uid: 'u', now: NOW });
  const t1 = NOW + 60_000;
  const enCours = { ...doc, statut: 'en_cours', majLe: t1, majPar: 'u_assistant' };
  assert.ok(validerMiseAJour(doc, enCours, { now: t1 }).ok);
  const fini = { ...enCours, statut: 'terminee', majLe: t1 + 1, majPar: 'u_assistant', message: 'Résultats publiés' };
  assert.ok(validerMiseAJour(enCours, fini, { now: t1 + 5 }).ok);
  assert.ok(validerMiseAJour(doc, { ...doc, statut: 'echouee', majLe: t1, majPar: 'u_assistant', message: 'Échec' }, { now: t1 }).ok);
  // retour en arrière, état final modifié
  assert.ok(codes(validerMiseAJour(enCours, { ...doc, majLe: t1, majPar: 'u' }, { now: t1 })).includes('statut:transition_interdite'));
  assert.ok(codes(validerMiseAJour(fini, { ...fini, statut: 'echouee' }, { now: t1 + 5 })).includes('statut:transition_interdite'));
  // identité figée
  for (const [c, v] of [['clientId', 'autre'], ['jour', '2026-12-20'], ['demandeLe', NOW + 1], ['demandePar', 'x'], ['clientNom', 'B']]) {
    assert.ok(validerMiseAJour(doc, { ...enCours, [c]: v }, { now: t1 }).erreurs.some((e) => e.champ === c && e.code === 'champ_fige'), c);
  }
  // majLe/majPar obligatoires à chaque changement d'état
  assert.ok(validerMiseAJour(doc, { ...doc, statut: 'en_cours' }, { now: t1 }).erreurs.some((e) => e.champ === 'majLe'));
});

test('etatBouton : actif sans demande ; désactivé avec motif clair si déjà demandée aujourd\'hui ; hier ne bloque pas', () => {
  const sans = etatBouton(null, NOW);
  assert.deepEqual(sans, { peutDemander: true, etat: null, motif: null, ton: 'neutre' });
  const { doc } = creerDemande({ clientId: 'cli_1', clientNom: 'A', uid: 'u', now: NOW });
  for (const e of ETATS) {
    const r = etatBouton({ ...doc, statut: e }, NOW + 3600_000);
    assert.equal(r.peutDemander, false, e);
    assert.equal(r.etat, e);
    assert.equal(r.motif, 'deja_demandee');
    assert.equal(r.ton, tonEtat(e));
  }
  // la demande d'hier ne bloque plus aujourd'hui (le dernier résultat reste visible, rien n'est effacé)
  const demain = Date.UTC(2026, 11, 20, 10, 0);
  assert.equal(etatBouton(doc, demain).peutDemander, true);
  assert.equal(etatBouton(doc, demain).etat, null);
});

test('tonEtat : un ton par état, neutre si inconnu', () => {
  assert.equal(tonEtat('en_attente'), 'alerte');
  assert.equal(tonEtat('en_cours'), 'info');
  assert.equal(tonEtat('terminee'), 'bon');
  assert.equal(tonEtat('echouee'), 'danger');
  assert.equal(tonEtat('?'), 'neutre');
});
