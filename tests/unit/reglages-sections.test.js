import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAUTS_REGLAGES, fusionnerReglages } from '../../src/core/constants.js';
import { validerReglages } from '../../src/core/validation.js';
import { enteteEtendue, moyensPaiement, gabaritsRelance, MOYENS_PAIEMENT } from '../../src/core/reglages-sections.js';

const codes = (r, champ) => r.erreurs.filter((e) => e.champ === champ).map((e) => e.code);

test('défauts : anciens réglages inchangés, nouvelles sections avec défauts neutres', () => {
  assert.equal(DEFAUTS_REGLAGES.tauxAchat, 255);
  assert.equal(DEFAUTS_REGLAGES.margeMinDzdParUsd, 40);
  assert.equal(DEFAUTS_REGLAGES.relanceEcartJours, 3);
  assert.equal(DEFAUTS_REGLAGES.doublonMinutes, 15);
  assert.deepEqual(DEFAUTS_REGLAGES.alertes, { clientInactifJours: 30, priseEnChargeH: 12, livraisonH: 48 });
  assert.deepEqual(DEFAUTS_REGLAGES.paiements, { ccp: '', baridimob: '', redotpay: '', usdt: '', afficherSurDocuments: false });
  assert.deepEqual(DEFAUTS_REGLAGES.messages, { relanceDouce: '', relanceFerme: '', relanceUrgente: '' });
  assert.deepEqual(validerReglages(DEFAUTS_REGLAGES), { ok: true, erreurs: [] });
});

test('fusion : un ancien document sans les nouvelles sections reste valide et reçoit les défauts', () => {
  const ancien = { tauxAchat: 260, nomEntreprise: 'Agence', caisses: { depuis: '2026-01-01', liquideDzd: 5, baridimobDzd: 0, usdtCents: 0 }, entreprise: { nom: 'A' } };
  const f = fusionnerReglages(ancien);
  assert.equal(f.tauxAchat, 260);
  assert.equal(f.alertes.clientInactifJours, 30);
  assert.equal(f.paiements.afficherSurDocuments, false);
  assert.deepEqual(validerReglages(f), { ok: true, erreurs: [] });
});

test('fusion : une valeur enregistrée l\'emporte, le reste de la section garde le défaut', () => {
  const f = fusionnerReglages({ alertes: { priseEnChargeH: 6 }, paiements: { ccp: '123 clé 45' } });
  assert.equal(f.alertes.priseEnChargeH, 6);
  assert.equal(f.alertes.livraisonH, 48);
  assert.equal(f.paiements.ccp, '123 clé 45');
  assert.equal(f.paiements.baridimob, '');
});

test('validation : entreprise étendue', () => {
  const ok = { entreprise: { nom: 'A', telephone: '1', adresse: 'x', activite: 'Pub', email: 'a@b.dz', adresse2: 'Alger', nif: '1', rc: '2', nis: '3', ai: '4', mentionLegale: 'Mention' } };
  assert.equal(validerReglages(ok).ok, true);
  assert.deepEqual(codes(validerReglages({ entreprise: { email: 'x'.repeat(121) } }), 'entreprise.email'), ['trop_long']);
  assert.deepEqual(codes(validerReglages({ entreprise: { nif: 'x'.repeat(31) } }), 'entreprise.nif'), ['trop_long']);
  assert.deepEqual(codes(validerReglages({ entreprise: { mentionLegale: 'x'.repeat(201) } }), 'entreprise.mentionLegale'), ['trop_long']);
  assert.deepEqual(codes(validerReglages({ entreprise: { rc: 5 } }), 'entreprise.rc'), ['valeur_inconnue']);
});

test('validation : paiements', () => {
  assert.equal(validerReglages({ paiements: { ccp: '0044 clé 28', baridimob: '0079', redotpay: 'x', usdt: 'T...', afficherSurDocuments: true } }).ok, true);
  assert.deepEqual(codes(validerReglages({ paiements: { ccp: 'x'.repeat(81) } }), 'paiements.ccp'), ['trop_long']);
  assert.deepEqual(codes(validerReglages({ paiements: { afficherSurDocuments: 'oui' } }), 'paiements.afficherSurDocuments'), ['valeur_inconnue']);
  assert.deepEqual(codes(validerReglages({ paiements: 'x' }), 'paiements'), ['valeur_inconnue']);
});

test('validation : alertes (entiers bornés, 0 = pas d\'alerte)', () => {
  assert.equal(validerReglages({ alertes: { clientInactifJours: 0, priseEnChargeH: 0, livraisonH: 720 } }).ok, true);
  assert.deepEqual(codes(validerReglages({ alertes: { clientInactifJours: -1 } }), 'alertes.clientInactifJours'), ['positif_attendu']);
  assert.deepEqual(codes(validerReglages({ alertes: { clientInactifJours: 366 } }), 'alertes.clientInactifJours'), ['trop_grand']);
  assert.deepEqual(codes(validerReglages({ alertes: { priseEnChargeH: 1.5 } }), 'alertes.priseEnChargeH'), ['montant_invalide']);
  assert.deepEqual(codes(validerReglages({ alertes: { livraisonH: 721 } }), 'alertes.livraisonH'), ['trop_grand']);
});

test('validation : messages de relance', () => {
  assert.equal(validerReglages({ messages: { relanceDouce: 'Bonjour {client}', relanceFerme: '', relanceUrgente: 'x' } }).ok, true);
  assert.deepEqual(codes(validerReglages({ messages: { relanceDouce: 'x'.repeat(501) } }), 'messages.relanceDouce'), ['trop_long']);
  assert.deepEqual(codes(validerReglages({ messages: { relanceFerme: 3 } }), 'messages.relanceFerme'), ['valeur_inconnue']);
});

test('enteteEtendue : lignes non vides seulement', () => {
  assert.deepEqual(enteteEtendue({}), { lignes: [], mention: '' });
  const r = enteteEtendue({ entreprise: { activite: ' Pub ', email: 'a@b.dz', adresse2: '', nif: '12', rc: ' ', nis: '3', ai: '4', mentionLegale: ' Merci ' } });
  assert.deepEqual(r.lignes, ['Pub', 'a@b.dz', 'NIF 12', 'NIS 3', 'AI 4']);
  assert.equal(r.mention, 'Merci');
});

test('moyensPaiement : rien tant que l\'affichage n\'est pas coché', () => {
  assert.deepEqual(moyensPaiement({ paiements: { ccp: '1', afficherSurDocuments: false } }), []);
  assert.deepEqual(moyensPaiement({}), []);
  assert.deepEqual(moyensPaiement({ paiements: { ccp: ' 1 ', baridimob: '', redotpay: 'r', afficherSurDocuments: true } }),
    [{ cle: 'ccp', valeur: '1' }, { cle: 'redotpay', valeur: 'r' }]);
  assert.deepEqual(MOYENS_PAIEMENT, ['ccp', 'baridimob', 'redotpay', 'usdt']);
});

test('gabaritsRelance : le message personnalisé remplace le défaut, sinon le défaut reste', () => {
  const def = { douce: 'D', ferme: 'F', urgente: 'U' };
  assert.deepEqual(gabaritsRelance({}, def), def);
  assert.deepEqual(gabaritsRelance({ messages: { relanceDouce: ' Salut ', relanceFerme: '  ' } }, def), { douce: 'Salut', ferme: 'F', urgente: 'U' });
});
