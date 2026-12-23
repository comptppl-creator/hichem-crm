// D44 — « Nom de la campagne » (champ facultatif ≤ 120) + colonne « Compte pub » : logique pure.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_CAMPAGNE, normaliserCampagne, champCampagne, validerCampagne, indexComptesPub, comptePubDe, textePubSponsor, texteRechercheSponsor,
} from '../../src/core/campagne-nom.js';
import { validerOperation, validerSponsorOuvert } from '../../src/core/validation.js';
import { nouvelleOperation } from '../../src/core/operations.js';
import { filtrerSponsors } from '../../src/core/recherche.js';
import { filtrerHistorique } from '../../src/core/historique.js';
import { validerPayload, saisieDeValidation, CHAMPS_PAYLOAD } from '../../src/core/propositions.js';
import { recapCloture } from '../../src/core/sponsors-ouverts.js';

const NOW = 1_800_000_000_000;
const codes = (r, champ) => r.erreurs.filter((e) => e.champ === champ).map((e) => e.code);

test('normaliserCampagne : trim, espaces multiples réduits, non-texte → chaîne vide', () => {
  assert.equal(normaliserCampagne('  3amo   plastique  '), '3amo plastique');
  for (const v of [null, undefined, 5, {}, [], true]) assert.equal(normaliserCampagne(v), '');
  assert.equal(MAX_CAMPAGNE, 120);
});

test('validerCampagne : vide accepté (jamais obligatoire), 120 accepté, 121 refusé, non-texte refusé', () => {
  for (const v of [undefined, null, '', '   ', 'Plastique 3amo', 'c'.repeat(120)]) assert.equal(validerCampagne(v).ok, true, String(v));
  assert.deepEqual(validerCampagne('c'.repeat(121)).erreurs, [{ champ: 'campagne', code: 'trop_long' }]);
  for (const v of [5, true, {}, ['a']]) assert.deepEqual(validerCampagne(v).erreurs, [{ champ: 'campagne', code: 'valeur_inconnue' }]);
  // la longueur se mesure APRÈS trim (même contrat que l'enregistrement)
  assert.equal(validerCampagne(`  ${'c'.repeat(120)}  `).ok, true);
});

test('champCampagne : {} si vide, {campagne} normalisée sinon (jamais un champ vide écrit à la création)', () => {
  assert.deepEqual(champCampagne(''), {});
  assert.deepEqual(champCampagne('   '), {});
  assert.deepEqual(champCampagne(undefined), {});
  assert.deepEqual(champCampagne('  Plastique 3amo '), { campagne: 'Plastique 3amo' });
});

const saisieOp = (o = {}) => ({ clientId: 'c1', libelle: 'Pack', plateforme: 'meta', prixDzd: 100, budgetUsdCents: 100, tauxAchat: 255, dureeJours: 7, executePar: 'douaa', ...o });
test('validerOperation : campagne facultative ≤ 120', () => {
  assert.equal(validerOperation(saisieOp()).ok, true);
  assert.equal(validerOperation(saisieOp({ campagne: '' })).ok, true);
  assert.equal(validerOperation(saisieOp({ campagne: 'Plastique 3amo' })).ok, true);
  assert.deepEqual(codes(validerOperation(saisieOp({ campagne: 'c'.repeat(121) })), 'campagne'), ['trop_long']);
  assert.deepEqual(codes(validerOperation(saisieOp({ campagne: 12 })), 'campagne'), ['valeur_inconnue']);
});
test('nouvelleOperation : la campagne est enregistrée (trim) seulement si elle n\'est pas vide', () => {
  const ctx = { uid: 'u', now: NOW, today: '2026-12-23' };
  assert.equal(nouvelleOperation(saisieOp({ campagne: '  Plastique 3amo ' }), ctx).campagne, 'Plastique 3amo');
  assert.equal('campagne' in nouvelleOperation(saisieOp({ campagne: '  ' }), ctx), false);
  assert.equal('campagne' in nouvelleOperation(saisieOp(), ctx), false);
});

const saisieSo = (o = {}) => ({ clientId: 'c1', plateforme: 'meta', executePar: 'douaa', budgetUsdCents: 1000, tauxVente: 357, debut: '2026-12-23', ...o });
test('validerSponsorOuvert : campagne facultative ≤ 120', () => {
  const ctx = { today: '2026-12-23' };
  assert.equal(validerSponsorOuvert(saisieSo(), ctx).ok, true);
  assert.equal(validerSponsorOuvert(saisieSo({ campagne: 'Plastique' }), ctx).ok, true);
  assert.deepEqual(codes(validerSponsorOuvert(saisieSo({ campagne: 'c'.repeat(121) }), ctx), 'campagne'), ['trop_long']);
  assert.deepEqual(codes(validerSponsorOuvert(saisieSo({ campagne: 3 }), ctx), 'campagne'), ['valeur_inconnue']);
});

const comptes = [
  { id: 'pub_1', nom: 'Compte Alpha', idExterne: 'act_111' },
  { id: 'pub_2', nom: 'Compte Beta', idExterne: '222' },
  { id: 'pub_3', nom: '', idExterne: '' },
];
test('comptePubDe : id du CRM, sinon identifiant plateforme (compteId), « Organique » si vide, « Inconnu » si introuvable', () => {
  const idx = indexComptesPub(comptes);
  assert.deepEqual(comptePubDe({ comptePubId: 'pub_1' }, idx), { clef: 'nom', nom: 'Compte Alpha' });
  assert.deepEqual(comptePubDe({ comptePubId: null, compteId: 'act_111' }, idx), { clef: 'nom', nom: 'Compte Alpha' });
  assert.deepEqual(comptePubDe({ compteId: '111' }, idx), { clef: 'nom', nom: 'Compte Alpha' });          // avec ou sans préfixe act_
  assert.deepEqual(comptePubDe({ compteId: 'act_222' }, idx), { clef: 'nom', nom: 'Compte Beta' });
  assert.deepEqual(comptePubDe({ comptePubId: 'pub_1', compteId: 'act_222' }, idx), { clef: 'nom', nom: 'Compte Alpha' });   // l'id CRM prime
  for (const s of [{}, { comptePubId: null }, { comptePubId: '' }, { comptePubId: '  ', compteId: '' }, null, undefined]) {
    assert.deepEqual(comptePubDe(s, idx), { clef: 'organique', nom: '' }, JSON.stringify(s));
  }
  assert.deepEqual(comptePubDe({ comptePubId: 'pub_zzz' }, idx), { clef: 'inconnu', nom: '' });
  assert.deepEqual(comptePubDe({ compteId: 'act_999' }, idx), { clef: 'inconnu', nom: '' });
  assert.deepEqual(comptePubDe({ comptePubId: 'pub_3' }, idx), { clef: 'inconnu', nom: '' });               // compte sans nom
  assert.deepEqual(comptePubDe({ comptePubId: 'pub_1' }, indexComptesPub(null)), { clef: 'inconnu', nom: '' });
});

test('textePubSponsor : étiquette prête à afficher (traduction fournie par l\'appelant)', () => {
  const idx = indexComptesPub(comptes);
  const lib = { organique: 'Organique', inconnu: 'Inconnu' };
  assert.equal(textePubSponsor({ comptePubId: 'pub_2' }, idx, lib), 'Compte Beta');
  assert.equal(textePubSponsor({}, idx, lib), 'Organique');
  assert.equal(textePubSponsor({ comptePubId: 'x' }, idx, lib), 'Inconnu');
});

const clients = new Map([['c1', { id: 'c1', nom: '3amo Lahcen', nomRecherche: '3amo lahcen' }], ['c2', { id: 'c2', nom: 'Karim Auto' }]]);
const sponsors = [
  { id: 's1', clientId: 'c1', campagne: 'Plastique été', date: '2026-12-01' },
  { id: 's2', clientId: 'c1', campagne: 'Chaussures', date: '2026-12-02' },
  { id: 's3', clientId: 'c2', campagne: 'Plastique', date: '2026-12-03' },
  { id: 's4', clientId: 'c2', date: '2026-12-04' },
];
test('recherche : « 3amo plastique » trouve le sponsor (client + campagne, accents / casse ignorés)', () => {
  assert.deepEqual(filtrerSponsors(sponsors, clients, '3amo plastique').map((s) => s.id), ['s1']);
  assert.deepEqual(filtrerSponsors(sponsors, clients, 'PLASTIQUE').map((s) => s.id), ['s1', 's3']);
  assert.deepEqual(filtrerSponsors(sponsors, clients, 'plastique ete').map((s) => s.id), ['s1']);
  assert.deepEqual(filtrerSponsors(sponsors, clients, 'chauss 3amo').map((s) => s.id), ['s2']);
  assert.deepEqual(filtrerSponsors(sponsors, clients, '').map((s) => s.id), ['s1', 's2', 's3', 's4']);
  assert.deepEqual(filtrerSponsors(sponsors, clients, 'zzz'), []);
  assert.deepEqual(filtrerSponsors(null, clients, 'a'), []);
  assert.equal(texteRechercheSponsor({ clientNom: 'Ali', campagne: 'Été' }, null).includes('ete'), true);
});
test('historique : la recherche trouve aussi par campagne', () => {
  const liste = filtrerHistorique(sponsors.map((s) => ({ ...s, statut: 'lance' })), [...clients.values()], { recherche: '3amo plastique' });
  assert.deepEqual(liste.map((s) => s.id), ['s1']);
});

const SP = { clientId: null, clientNom: 'Boutique Nour', offreId: null, libelle: 'Pack 7 jours', plateforme: 'meta', prixDzd: 30000,
  budgetUsdCents: 10000, dureeJours: 7, executePar: 'douaa', note: '' };
test('proposition sponsor : `campagne` facultatif (≤ 120, texte), les autres types la refusent', () => {
  assert.equal(validerPayload('sponsor', SP).ok, true);
  assert.equal(validerPayload('sponsor', { ...SP, campagne: 'Plastique 3amo' }).ok, true);
  assert.equal(validerPayload('sponsor', { ...SP, campagne: '' }).ok, true);
  assert.equal(validerPayload('sponsor', { ...SP, campagne: 'c'.repeat(120) }).ok, true);
  assert.equal(validerPayload('sponsor', { ...SP, campagne: 'c'.repeat(121) }).ok, false);
  for (const v of [5, null, true, ['a']]) assert.equal(validerPayload('sponsor', { ...SP, campagne: v }).ok, false);
  assert.equal(validerPayload('sponsor', { ...SP, autre: 'x' }).ok, false);
  assert.equal(validerPayload('frais', { date: '2026-12-20', categorie: 'transport', libelle: 'Taxi', caisse: 'liquide', montantDzd: 800, montantUsdCents: 0, note: '', campagne: 'x' }).ok, false);
  assert.deepEqual(CHAMPS_PAYLOAD.sponsor.includes('campagne'), false);        // facultatif : jamais exigé
});
test('proposition sponsor validée : l\'opération est créée avec la campagne (trim), sans elle sinon', () => {
  const a = saisieDeValidation({ id: 'pa_s', type: 'sponsor', payload: { ...SP, campagne: '  Plastique 3amo ' } }, { reglages: { tauxAchat: 255 }, clientId: 'cli_9' });
  assert.equal(a.fonction, 'enregistrerOperation');
  assert.equal(a.saisie.campagne, 'Plastique 3amo');
  const b = saisieDeValidation({ id: 'pa_s', type: 'sponsor', payload: SP }, { reglages: { tauxAchat: 255 }, clientId: 'cli_9' });
  assert.equal('campagne' in b.saisie, false);
});

test('clôture d\'un sponsor ouvert : l\'opération récapitulative reprend la campagne', () => {
  const s = { id: 'so_1', clientId: 'c1', clientNom: 'X', plateforme: 'meta', comptePubId: null, executePar: 'douaa', tauxAchat: 255, debut: '2026-12-01', fin: '2026-12-02',
    statut: 'arrete', arreteJour: '2026-12-02', paliers: [{ du: '2026-12-01', budgetUsdCents: 1000, tauxVente: 357 }], campagne: 'Plastique' };
  const lignes = ['2026-12-01', '2026-12-02'].map((jour) => ({ id: `so_1_${jour}`, sponsorId: 'so_1', clientId: 'c1', jour, estimeUsdCents: 1000, usdCents: 1000, dzd: 3570, statut: 'confirme', tauxVente: 357 }));
  const r = recapCloture(s, lignes, { today: '2026-12-23', now: NOW });
  assert.equal(r.saisieOperation.campagne, 'Plastique');
  const r2 = recapCloture({ ...s, campagne: undefined }, lignes, { today: '2026-12-23', now: NOW });
  assert.equal('campagne' in r2.saisieOperation, false);
});

import { aFaire } from '../../src/core/dashboard.js';
import { DEFAUTS_REGLAGES } from '../../src/core/constants.js';
test('Aujourd\'hui : la tâche « à lancer » porte la campagne seulement si elle existe', () => {
  const ope = (id, extra) => ({ id, clientId: 'c1', clientNom: 'Client 1', libelle: 'Pack', statut: 'en_attente', executePar: 'douaa', prixDzd: 1, budgetUsdCents: 1, tauxAchat: 255,
    dureeJours: 7, date: '2026-12-17', commandeLe: 1, createdAt: 1, dateExecution: null, jourExecution: null, nbErreurs: 0, erreur: null, ...extra });
  const base = { now: Date.UTC(2026, 11, 17, 10), today: '2026-12-17', membre: null, operations: [ope('1', { campagne: 'Plastique' }), ope('2')], clients: [], comptesPub: [],
    servicesDuJour: [], reglages: DEFAUTS_REGLAGES };
  const l = aFaire(base).filter((x) => x.type === 'lancer');
  assert.equal(l.find((x) => x.ref.id === '1').vars.campagne, 'Plastique');
  assert.equal('campagne' in l.find((x) => x.ref.id === '2').vars, false);
});
