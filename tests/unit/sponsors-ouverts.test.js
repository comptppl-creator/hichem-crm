// Sponsor ouvert : logique pure (src/core/sponsors-ouverts.js, ARCHITECTURE §7.21, D20).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as SO from '../../src/core/sponsors-ouverts.js';
import { ErreurMetier } from '../../src/core/erreurs.js';
import { SPONSOR_OUVERT } from '../../src/core/constants.js';
import { nouvelleOperation } from '../../src/core/operations.js';
import { validerOperation, validerSponsorOuvert, validerChangementBudget, validerArret } from '../../src/core/validation.js';
import { usdCentsVersDzd } from '../../src/core/money.js';
import { msDe } from '../../src/core/dates.js';

const NOW = Date.UTC(2026, 11, 18, 9, 0, 0); // 18/12/2026 10:00 à Alger
const TODAY = '2026-12-18';
const P = (du, budgetUsdCents, tauxVente = 357, le = 1) => ({ du, budgetUsdCents, tauxVente, parUid: 'u1', le });
const sponsor = (o = {}) => ({
  id: 'so_abc', clientId: 'cli_1', clientNom: 'Client', plateforme: 'meta', comptePubId: null, executePar: 'douaa',
  enregistrePar: 'u1', debut: '2026-12-10', fin: null, statut: 'actif', paliers: [P('2026-12-10', 1000)], tauxAchat: 255,
  note: '', arreteLe: null, arreteJour: null, arreteParUid: null, recapOperationId: null, recap: null, clotureLe: null, clotureParUid: null,
  ...o,
});
const ligne = (jour, o = {}) => ({ id: `so_abc_${jour}`, sponsorId: 'so_abc', clientId: 'cli_1', jour, estimeUsdCents: 1000, tauxVente: 357,
  usdCents: 1000, dzd: 3570, statut: 'estime', ...o });
const leve = (fn, code) => assert.throws(fn, (e) => e instanceof ErreurMetier && e.code === code);

// ------------------------------------------------------------------ paliers
test('palierAu : avant / au / après du, deux paliers au même du (le plus récent gagne), liste non triée', () => {
  const s = sponsor({ paliers: [P('2026-12-10', 1000), P('2026-12-15', 1500, 357, 5), P('2026-12-15', 2000, 360, 9), P('2026-12-12', 1200)] });
  assert.equal(SO.palierAu(s, '2026-12-10').budgetUsdCents, 1000);
  assert.equal(SO.palierAu(s, '2026-12-11').budgetUsdCents, 1000);
  assert.equal(SO.palierAu(s, '2026-12-14').budgetUsdCents, 1200);
  assert.equal(SO.palierAu(s, '2026-12-15').budgetUsdCents, 2000);
  assert.equal(SO.palierAu(s, '2026-12-15').tauxVente, 360);
  assert.equal(SO.palierAu(s, '2027-01-01').budgetUsdCents, 2000);
  assert.equal(SO.palierAu(s, '2026-12-01').budgetUsdCents, 1000, 'à défaut : paliers[0]');
});
test('palierAu : exemple de la spec (10 $ le 14, 15 $ le 15) ; palier invalide → null', () => {
  const s = sponsor({ paliers: [P('2026-12-10', 1000), P('2026-12-15', 1500)] });
  assert.equal(SO.palierAu(s, '2026-12-14').budgetUsdCents, 1000);
  assert.equal(SO.palierAu(s, '2026-12-15').budgetUsdCents, 1500);
  assert.equal(SO.palierAu(sponsor({ paliers: [P('2026-12-10', 1000, 0)] }), '2026-12-12'), null);
  assert.equal(SO.palierAu(sponsor({ paliers: [] }), '2026-12-12'), null);
  assert.equal(SO.palierAu(sponsor({ paliers: [P('x', 1000)] }), '2026-12-12'), null);
});
test('budgetCourant : demain programmé sinon aujourd\'hui', () => {
  const s = sponsor({ paliers: [P('2026-12-10', 1000), P('2026-12-19', 3000)] });
  assert.equal(SO.budgetCourant(s, TODAY).budgetUsdCents, 3000);
  assert.equal(SO.budgetCourant(sponsor(), TODAY).budgetUsdCents, 1000);
});

// ------------------------------------------------------------------ jours à facturer
test('joursAFacturer : jamais aujourd\'hui, jusqu\'à hier, existants sautés', () => {
  const s = sponsor();
  assert.deepEqual(SO.joursAFacturer(s, new Set(), TODAY),
    ['2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17']);
  assert.deepEqual(SO.joursAFacturer(s, new Set(['2026-12-10', '2026-12-12']), TODAY).slice(0, 2), ['2026-12-11', '2026-12-13']);
  assert.ok(!SO.joursAFacturer(s, new Set(), TODAY).includes(TODAY));
});
test('joursAFacturer : fin passée, max, depuis, statut figé, début aujourd\'hui', () => {
  assert.deepEqual(SO.joursAFacturer(sponsor({ statut: 'arrete', fin: '2026-12-11' }), new Set(), TODAY), ['2026-12-10', '2026-12-11']);
  assert.deepEqual(SO.joursAFacturer(sponsor({ statut: 'arrete', fin: TODAY }), new Set(), TODAY).at(-1), '2026-12-17', 'fin = aujourd\'hui : facturé demain');
  assert.equal(SO.joursAFacturer(sponsor(), new Set(), TODAY, { max: 3 }).length, 3);
  assert.deepEqual(SO.joursAFacturer(sponsor(), new Set(), TODAY, { depuis: '2026-12-16' }), ['2026-12-16', '2026-12-17']);
  assert.deepEqual(SO.joursAFacturer(sponsor({ statut: 'cloture' }), new Set(), TODAY), []);
  assert.deepEqual(SO.joursAFacturer(sponsor({ statut: 'annule' }), new Set(), TODAY), []);
  assert.deepEqual(SO.joursAFacturer(sponsor({ debut: TODAY }), new Set(), TODAY), []);
});
test('joursAFacturer : passage 31/12 → 01/01', () => {
  const s = sponsor({ debut: '2026-12-30', paliers: [P('2026-12-30', 1000)] });
  assert.deepEqual(SO.joursAFacturer(s, new Set(), '2027-01-02'), ['2026-12-30', '2026-12-31', '2027-01-01']);
});
test('dernierFacturable', () => {
  assert.equal(SO.dernierFacturable(sponsor(), TODAY), '2026-12-17');
  assert.equal(SO.dernierFacturable(sponsor({ statut: 'arrete', fin: '2026-12-12' }), TODAY), '2026-12-12');
  assert.equal(SO.dernierFacturable(sponsor({ debut: TODAY }), TODAY), null);
  assert.equal(SO.dernierFacturable(sponsor({ statut: 'cloture' }), TODAY), null);
});

// ------------------------------------------------------------------ lignes
test('ligneQuotidienne : montants exacts (arrondi demi s\'éloignant de 0)', () => {
  const l = SO.ligneQuotidienne(sponsor(), '2026-12-11', { uid: 'u1', now: NOW });
  assert.equal(l.dzd, 3570);
  assert.equal(l.usdCents, 1000);
  assert.equal(l.estimeUsdCents, 1000);
  assert.equal(l.statut, 'estime');
  assert.equal(l.sponsorId, 'so_abc');
  assert.equal(l.clientId, 'cli_1');
  assert.equal(l.source, 'app');
  assert.equal(SO.ligneQuotidienne(sponsor({ paliers: [P('2026-12-10', 1250, 357.5)] }), '2026-12-11', { uid: 'u1', now: NOW }).dzd, 4469);
  assert.equal(SO.ligneQuotidienne(sponsor({ paliers: [P('2026-12-10', 1006, 255)] }), '2026-12-11', { uid: 'u1', now: NOW }).dzd, 2565);
  assert.equal(SO.idLigne('so_abc', '2026-12-11'), 'so_abc_2026-12-11');
});
test('ligneQuotidienne : palier inutilisable → lève', () => {
  leve(() => SO.ligneQuotidienne(sponsor({ paliers: [P('2026-12-10', 1000, 0)] }), '2026-12-11', { uid: 'u1', now: NOW }), 'taux_invalide');
  leve(() => SO.ligneQuotidienne(sponsor({ paliers: [P('2026-12-10', -5)] }), '2026-12-11', { uid: 'u1', now: NOW }), 'montant_invalide');
  leve(() => SO.ligneQuotidienne(sponsor(), 'x', { uid: 'u1', now: NOW }), 'date_invalide');
});
test('confirmationLigne : delta négatif / positif / nul, 0 $, non entier', () => {
  assert.equal(SO.confirmationLigne(ligne('2026-12-11'), 837, { uid: 'u2', now: NOW }).deltaDzd, -582);
  assert.equal(SO.confirmationLigne(ligne('2026-12-11'), 837, { uid: 'u2', now: NOW }).patch.dzd, 2988);
  assert.equal(SO.confirmationLigne(ligne('2026-12-11'), 1200, { uid: 'u2', now: NOW }).deltaDzd, 714);
  assert.equal(SO.confirmationLigne(ligne('2026-12-11'), 1000, { uid: 'u2', now: NOW }).deltaDzd, 0);
  const z = SO.confirmationLigne(ligne('2026-12-11'), 0, { uid: 'u2', now: NOW });
  assert.equal(z.patch.dzd, 0);
  assert.equal(z.deltaDzd, -3570);
  assert.equal(z.patch.statut, 'confirme');
  assert.equal(z.patch.confirmeParUid, 'u2');
  leve(() => SO.confirmationLigne(ligne('2026-12-11'), 10.5, { uid: 'u2', now: NOW }), 'montant_invalide');
  leve(() => SO.confirmationLigne(ligne('2026-12-11'), -1, { uid: 'u2', now: NOW }), 'positif_attendu');
});
test('lignesEnDette : clôturé et annulé exclus, inconnu INCLUS', () => {
  const ls = [ligne('2026-12-11'), ligne('2026-12-11', { sponsorId: 'so_clo' }), ligne('2026-12-11', { sponsorId: 'so_ann' }), ligne('2026-12-11', { sponsorId: 'so_inconnu' })];
  const r = SO.lignesEnDette(ls, [sponsor(), { id: 'so_clo', statut: 'cloture' }, { id: 'so_ann', statut: 'annule' }]);
  assert.deepEqual(r.map((l) => l.sponsorId), ['so_abc', 'so_inconnu']);
});
test('totauxSponsor', () => {
  const t = SO.totauxSponsor([ligne('2026-12-11'), ligne('2026-12-10', { statut: 'confirme', usdCents: 837, dzd: 2988 })]);
  assert.deepEqual(t, { usdCents: 1837, dzd: 6558, n: 2, nbEstimes: 1, premierJour: '2026-12-10', dernierJour: '2026-12-11' });
});

// ------------------------------------------------------------------ clôture
test('recapCloture : somme EXACTE au dinar (Σ dzd ≠ usdCentsVersDzd(Σ usd))', () => {
  const s = sponsor({ statut: 'arrete', fin: '2026-12-12', paliers: [P('2026-12-10', 1250, 357.5)] });
  const ls = ['2026-12-10', '2026-12-11', '2026-12-12'].map((j) => ({ ...ligne(j), estimeUsdCents: 1250, usdCents: 1250, tauxVente: 357.5, dzd: 4469 }));
  const { recap, saisieOperation } = SO.recapCloture(s, ls, { depuis: '2026-01-01', today: TODAY, now: NOW });
  assert.equal(recap.totalDzd, 13407);
  assert.equal(usdCentsVersDzd(3750, 357.5), 13406, 'le prix recalculé sur le total différerait d\'1 DA');
  assert.equal(saisieOperation.prixDzd, 13407);
  assert.equal(saisieOperation.budgetUsdCents, 3750);
  assert.equal(saisieOperation.id, 'ope_so_abc');
  assert.equal(saisieOperation.dureeJours, 1);
  assert.equal(recap.jourRecap, '2026-12-12');
  assert.equal(saisieOperation.dateExecution, msDe('2026-12-12', '12:00'));
  assert.ok(saisieOperation.libelle.length <= 80);
  assert.match(saisieOperation.libelle, /Sponsor ouvert Meta 10\/12→12\/12 \(3 j\)/);
  assert.equal(recap.nbEstimes, 3);
});
test('recapCloture : 7 jours à 10 $ / 357 → 24 990 DA ; l\'opération construite est valide', () => {
  const s = sponsor({ statut: 'arrete', fin: '2026-12-16' });
  const ls = ['10', '11', '12', '13', '14', '15', '16'].map((d) => ligne(`2026-12-${d}`));
  const { recap, saisieOperation } = SO.recapCloture(s, ls, { depuis: '2026-01-01', today: TODAY, now: NOW });
  assert.equal(recap.totalDzd, 24990);
  assert.equal(recap.totalUsdCents, 7000);
  const v = validerOperation(saisieOperation, { today: TODAY, now: NOW, depuis: '2026-01-01' });
  assert.deepEqual(v.erreurs, []);
  const op = nouvelleOperation(saisieOperation, { uid: 'u1', now: NOW, today: TODAY });
  assert.equal(op.statut, 'lance');
  assert.equal(op.jourExecution, '2026-12-16');
  assert.equal(op.prixDzd, 24990);
  assert.equal(SO.estRecapSponsorOuvert({ id: 'ope_so_abc' }), true);
  assert.equal(SO.estRecapSponsorOuvert({ id: 'ope_123' }), false);
});
test('recapCloture : jour manquant → lève ; jours avant `depuis` tolérés ; jourRecap = aujourd\'hui si fin < depuis', () => {
  const s = sponsor({ statut: 'arrete', fin: '2026-12-12' });
  leve(() => SO.recapCloture(s, [ligne('2026-12-10'), ligne('2026-12-12')], { depuis: '2026-01-01', today: TODAY, now: NOW }), 'requis');
  const r = SO.recapCloture(s, [ligne('2026-12-12')], { depuis: '2026-12-12', today: TODAY, now: NOW });
  assert.equal(r.recap.totalDzd, 3570);
  const r2 = SO.recapCloture(s, [ligne('2026-12-10'), ligne('2026-12-11'), ligne('2026-12-12')], { depuis: '2026-12-15', today: TODAY, now: NOW });
  assert.equal(r2.recap.jourRecap, TODAY);
  assert.equal(r2.saisieOperation.dateExecution, NOW, 'avant midi : maintenant');
});
test('recapCloture : total 0 → pas d\'opération', () => {
  const s = sponsor({ statut: 'arrete', fin: '2026-12-10' });
  const r = SO.recapCloture(s, [ligne('2026-12-10', { usdCents: 0, dzd: 0, statut: 'confirme' })], { depuis: null, today: TODAY, now: NOW });
  assert.equal(r.saisieOperation, null);
  assert.equal(r.recap.totalDzd, 0);
});
test('recapCloture : au-delà de la limite de jours → trop_grand', () => {
  const s = sponsor({ statut: 'arrete', debut: '2025-01-01', fin: '2026-12-10' });
  leve(() => SO.recapCloture(s, [], { today: TODAY, now: NOW }), 'trop_grand');
});

// ------------------------------------------------------------------ état, plafond, alertes
test('etatSponsor : plafond (7 × budget courant × taux), clôture due à J+7 exactement', () => {
  const s = sponsor();
  const e = SO.etatSponsor(s, [ligne('2026-12-10')], { soldeDzd: 24990 }, TODAY, {});
  assert.equal(e.plafond.limiteDzd, 24990);
  assert.equal(e.plafond.atteint, true);
  assert.ok(e.alertes.includes('plafond'));
  assert.equal(e.manquants, 7);
  assert.equal(e.aConfirmer, 1);
  assert.equal(SO.etatSponsor(s, [], { soldeDzd: 24989 }, TODAY, {}).plafond.atteint, false);
  const a = sponsor({ statut: 'arrete', fin: '2026-12-11', arreteJour: '2026-12-11' });
  assert.equal(SO.etatSponsor(a, [], {}, '2026-12-17', {}).clotureDue, false);
  assert.equal(SO.etatSponsor(a, [], {}, '2026-12-18', {}).clotureDue, true);
  assert.equal(SO.etatSponsor(a, [], {}, '2026-12-18', {}).clotureLe, '2026-12-18');
  assert.equal(SO.etatSponsor(a, [], { soldeDzd: 999999 }, '2026-12-18', {}).plafond.atteint, false, 'arrêté : plus d\'alerte plafond');
});
test('etatSponsor : longue durée, marge faible, client archivé', () => {
  const e = SO.etatSponsor(sponsor({ debut: '2026-01-01', paliers: [P('2026-01-01', 1000, 280)] }), [], { archive: true }, TODAY, {});
  assert.ok(e.alertes.includes('longue_duree'));
  assert.ok(e.alertes.includes('marge_faible'));
  assert.ok(e.alertes.includes('client_archive'));
});
test('parametres : surcharge facultative, délai jamais < 7', () => {
  assert.equal(SO.parametres({}).delaiClotureJours, SPONSOR_OUVERT.delaiClotureJours);
  assert.equal(SO.parametres({ sponsorsOuverts: { delaiClotureJours: 3 } }).delaiClotureJours, 7);
  assert.equal(SO.parametres({ sponsorsOuverts: { delaiClotureJours: 10, plafondJoursBudget: 5 } }).plafondJoursBudget, 5);
  assert.equal(SO.parametres({ sponsorsOuverts: { delaiClotureJours: 10 } }).delaiClotureJours, 10);
});
test('avertissementsSponsorOuvert : marge, taux inhabituel, rattrapage, doublon, plafond', () => {
  const codes = (a) => a.map((x) => x.code);
  const base = { clientId: 'cli_1', plateforme: 'meta', budgetUsdCents: 1000, tauxVente: 357, tauxAchat: 255, debut: TODAY };
  assert.deepEqual(SO.avertissementsSponsorOuvert(base, { today: TODAY }), []);
  assert.deepEqual(codes(SO.avertissementsSponsorOuvert({ ...base, tauxVente: 280 }, { today: TODAY })), ['marge_faible', 'taux_inhabituel']);
  const r = SO.avertissementsSponsorOuvert({ ...base, debut: '2026-12-15' }, { today: TODAY });
  assert.deepEqual(r, [{ code: 'rattrapage', vars: { n: 3, dzd: 10710 } }]);
  assert.deepEqual(codes(SO.avertissementsSponsorOuvert(base, { today: TODAY, sponsors: [sponsor()] })), ['doublon']);
  assert.deepEqual(codes(SO.avertissementsSponsorOuvert(base, { today: TODAY, sponsors: [sponsor({ plateforme: 'tiktok' })] })), []);
  assert.deepEqual(codes(SO.avertissementsSponsorOuvert(base, { today: TODAY, client: { soldeDzd: 30000 } })), ['plafond_depasse']);
});
test('sponsorsAConfirmer : une seule synthèse, sponsors vivants seulement', () => {
  const r = SO.sponsorsAConfirmer([sponsor(), { id: 'so_x', statut: 'cloture' }],
    [ligne('2026-12-12'), ligne('2026-12-11'), ligne('2026-12-10', { statut: 'confirme' }), ligne('2026-12-09', { sponsorId: 'so_x' })]);
  assert.deepEqual(r, { nbLignes: 2, nbSponsors: 1, plusAncien: '2026-12-11' });
});

// ------------------------------------------------------------------ validations
test('validerSponsorOuvert : chaque code', () => {
  const ok = { clientId: 'cli_1', plateforme: 'meta', executePar: 'douaa', debut: TODAY, budgetUsdCents: 1000, tauxVente: 357, note: '' };
  const ctx = { today: TODAY, depuis: '2026-12-01' };
  const code = (o) => validerSponsorOuvert({ ...ok, ...o }, ctx).erreurs.map((e) => `${e.champ}:${e.code}`);
  assert.deepEqual(code({}), []);
  assert.deepEqual(code({ clientId: '' }), ['clientId:requis']);
  assert.deepEqual(code({ executePar: '' }), ['executePar:executant_requis']);
  assert.deepEqual(code({ executePar: 'bob' }), ['executePar:valeur_inconnue']);
  assert.deepEqual(code({ plateforme: 'snap' }), ['plateforme:valeur_inconnue']);
  assert.deepEqual(code({ tauxVente: 50 }), ['tauxVente:taux_invalide']);
  assert.deepEqual(code({ debut: '2026-11-30' }), ['debut:date_verrouillee']);
  assert.deepEqual(code({ debut: '2026-12-19' }), ['debut:date_future']);
  assert.deepEqual(validerSponsorOuvert({ ...ok, debut: '2026-10-01' }, { today: TODAY, depuis: null }).erreurs.map((e) => e.code), ['date_invalide']);
  assert.deepEqual(code({ budgetUsdCents: 0 }), ['budgetUsdCents:positif_attendu']);
  assert.deepEqual(code({ budgetUsdCents: 100_000_001 }), ['budgetUsdCents:trop_grand']);
  assert.deepEqual(code({ budgetUsdCents: null }), ['budgetUsdCents:requis']);
});
test('validerChangementBudget : demain / aujourd\'hui, taux admin seulement, actif seulement', () => {
  const s = sponsor();
  const code = (o, c = {}) => validerChangementBudget({ budgetUsdCents: 2000, du: '2026-12-19', ...o }, { today: TODAY, sponsor: s, estAdmin: false, ...c }).erreurs.map((e) => e.code);
  assert.deepEqual(code({}), []);
  assert.deepEqual(code({ du: TODAY }), []);
  assert.deepEqual(code({ du: '2026-12-17' }), ['date_invalide']);
  assert.deepEqual(code({ du: '2026-12-20' }), ['date_invalide']);
  assert.deepEqual(code({ tauxVente: 360 }), ['refuse']);
  assert.deepEqual(code({ tauxVente: 360 }, { estAdmin: true }), []);
  assert.deepEqual(code({ tauxVente: 357 }), [], 'même taux : permis');
  assert.deepEqual(validerChangementBudget({ budgetUsdCents: 2000, du: '2026-12-19' }, { today: TODAY, sponsor: sponsor({ statut: 'arrete' }) }).erreurs.map((e) => e.code), ['transition_interdite']);
});
test('validerArret', () => {
  const code = (fin, s = sponsor()) => validerArret({ fin }, { today: TODAY, sponsor: s }).erreurs.map((e) => e.code);
  assert.deepEqual(code(TODAY), []);
  assert.deepEqual(code('2026-12-10'), []);
  assert.deepEqual(code('2026-12-09'), ['date_invalide']);
  assert.deepEqual(code('2026-12-19'), ['date_future']);
  assert.deepEqual(code(TODAY, sponsor({ statut: 'arrete' })), ['transition_interdite']);
});

// ------------------------------------------------------------------ dette (debts / documents) : formule §6.1 modifiée
import { soldeClient, soldesClients, historiqueClient } from '../../src/core/debts.js';
import { releveClient, donneesRecu } from '../../src/core/documents.js';

const CLI = { id: 'cli_1', nom: 'Client', soldeOuvertureDzd: 1000, soldeDzd: 0 };
const OPS = [{ id: 'ope_1', clientId: 'cli_1', prixDzd: 30000, statut: 'lance', date: '2026-12-01', createdAt: 1 }];
const ENC = [{ id: 'enc_1', clientId: 'cli_1', montantDzd: 5000, date: '2026-12-02', createdAt: 2 }];
const LIG = [ligne('2026-12-10'), ligne('2026-12-11'), ligne('2026-12-12', { statut: 'confirme' }), ligne('2026-12-10', { clientId: 'cli_2', sponsorId: 'so_z' })];

test('soldeClient / soldesClients : + Σ dzd des lignes ouvertes ; sans paramètre, résultat inchangé', () => {
  assert.equal(soldeClient(CLI, OPS, [], ENC), 26000);
  assert.equal(soldeClient(CLI, OPS, [], ENC, LIG), 26000 + 3 * 3570);
  const m0 = soldesClients([CLI, { id: 'cli_2', soldeOuvertureDzd: 0 }], OPS, [], ENC);
  const m1 = soldesClients([CLI, { id: 'cli_2', soldeOuvertureDzd: 0 }], OPS, [], ENC, LIG);
  assert.equal(m0.get('cli_1'), 26000);
  assert.equal(m1.get('cli_1'), 36710);
  assert.equal(m1.get('cli_2'), 3570);
  // Lignes d'un sponsor clôturé : exclues par lignesEnDette (l'opération récapitulative porte la dette).
  const filtrees = SO.lignesEnDette(LIG, [{ id: 'so_abc', statut: 'cloture' }]);
  assert.equal(soldeClient(CLI, OPS, [], ENC, filtrees), 26000);
});
test('historiqueClient : UNE ligne regroupée par sponsor ouvert, dernier solde = soldeClient', () => {
  const h = historiqueClient(CLI, OPS, [], ENC, LIG);
  const so = h.filter((l) => l.type === 'sponsor_ouvert');
  assert.equal(so.length, 1);
  assert.deepEqual({ ...so[0], soldeDzd: undefined }, {
    date: '2026-12-12', ts: 0, type: 'sponsor_ouvert', ref: { col: 'sponsorsOuverts', id: 'so_abc' }, libelle: '',
    debitDzd: 10710, creditDzd: 0, du: '2026-12-10', au: '2026-12-12', n: 3, nbEstimes: 2, usdCents: 3000, soldeDzd: undefined,
  });
  assert.equal(h.at(-1).soldeDzd, soldeClient(CLI, OPS, [], ENC, LIG));
  assert.deepEqual(historiqueClient(CLI, OPS, [], ENC).map((l) => l.type), ['ouverture', 'operation', 'encaissement']);
});
test('releveClient / donneesRecu : les lignes ouvertes comptent dans le solde', () => {
  const r = releveClient({ client: CLI, operations: OPS, ventes: [], encaissements: ENC, lignesOuvertes: LIG });
  assert.equal(r.soldeFinDzd, 36710);
  assert.equal(releveClient({ client: CLI, operations: OPS, ventes: [], encaissements: ENC }).soldeFinDzd, 26000);
  const recu = donneesRecu('encaissement', 'enc_1', { client: CLI, operations: OPS, ventes: [], encaissements: ENC, lignesOuvertes: LIG });
  assert.equal(recu.resteDuDzd, 26000, 'le reçu du 02/12 précède les lignes du 10/12');
});

// ------------------------------------------------------------------ accueil (aFaire, casADecider, chiffres) et indicateurs
import { aFaire, casADecider, chiffresAccueil } from '../../src/core/dashboard.js';
import { indicateurs } from '../../src/core/operations.js';

test('aFaire : UNE seule ligne confirmer_ouverts ; chiffresAccueil inchangé (5 chiffres)', () => {
  const lignesSo = [ligne('2026-12-12'), ligne('2026-12-11'), ligne('2026-12-11', { sponsorId: 'so_b' })];
  const sponsors = [sponsor(), sponsor({ id: 'so_b', plateforme: 'tiktok' })];
  const t = aFaire({ now: NOW, today: TODAY, operations: [], clients: [], comptesPub: [], servicesDuJour: [], reglages: {}, sponsorsOuverts: sponsors, lignesSo });
  const c = t.filter((x) => x.type === 'confirmer_ouverts');
  assert.equal(c.length, 1);
  assert.deepEqual(c[0].vars, { n: 3, s: 2, depuis: '2026-12-11' });
  assert.equal(c[0].cle, 'afaire.confirmer_ouverts');
  assert.equal(aFaire({ now: NOW, today: TODAY, operations: [], clients: [] }).length, 0, 'sans sponsors : rien');
  const ch = chiffresAccueil({ today: TODAY, encaissements: [], clients: [], operations: [], comptesPub: [], reglages: {}, aDecider: [] });
  assert.deepEqual(Object.keys(ch), ['encaisse', 'aEncaisser', 'sponsoring', 'pub', 'aDecider']);
});
test('casADecider : plafond atteint (actif) et clôture en retard de plus de 2 jours', () => {
  const clients = [{ id: 'cli_1', nom: 'Client', soldeDzd: 25000 }];
  const cas = casADecider({ today: TODAY, operations: [], clients, reclamations: [], services: [], reglages: {},
    sponsorsOuverts: [sponsor(), sponsor({ id: 'so_c', statut: 'arrete', fin: '2026-12-01', arreteJour: '2026-12-09' }), sponsor({ id: 'so_d', statut: 'arrete', fin: '2026-12-05', arreteJour: '2026-12-10' })] });
  assert.deepEqual(cas.map((c) => c.type), ['sponsor_ouvert_plafond', 'sponsor_ouvert_cloture']);
  assert.equal(cas[0].vars.limiteDzd, 24990);
  assert.equal(cas[1].ref.id, 'so_c', 'due le 16/12 : en retard le 18/12 ; so_d due le 17/12 : pas encore');
  assert.equal(casADecider({ today: TODAY, operations: [], clients, reclamations: [], services: [], reglages: {} }).length, 0);
});
test('indicateurs : l\'opération récapitulative ope_so_* est exclue du délai de lancement', () => {
  const op = (id, attente) => ({ id, source: 'app', executePar: 'douaa', jourExecution: TODAY, commandeLe: NOW - attente * 60_000, dateExecution: NOW, nbErreurs: 0 });
  const r = indicateurs({ operations: [op('ope_1', 10), op('ope_so_abc', 100000)] }, {});
  assert.equal(r.executes, 2);
  assert.equal(r.delai.n, 1);
  assert.equal(r.delai.moyenneMin, 10);
});

test('dernierTauxClient : dernier taux du client, fusions comprises, annulés ignorés', () => {
  const so = (id, clientId, paliers, statut = 'actif') => ({ id, clientId, statut, paliers });
  const p = (du, taux, le = 1) => ({ du, budgetUsdCents: 1000, tauxVente: taux, le });
  const liste = [
    so('a', 'c1', [p('2026-11-01', 300), p('2026-12-01', 310)]),
    so('b', 'c2', [p('2026-12-10', 320)]),            // client fusionné dans c1
    so('c', 'c1', [p('2026-12-20', 399)], 'annule'),  // annulé : ignoré
    so('d', 'c3', [p('2026-12-25', 500)]),            // autre client
  ];
  assert.deepEqual(SO.dernierTauxClient(liste, ['c1', 'c2']), { tauxVente: 320, du: '2026-12-10', sponsorId: 'b' });
  assert.deepEqual(SO.dernierTauxClient(liste, ['c1']), { tauxVente: 310, du: '2026-12-01', sponsorId: 'a' });
  assert.equal(SO.dernierTauxClient(liste, ['c9']), null);
  assert.equal(SO.dernierTauxClient([], ['c1']), null);
  assert.equal(SO.dernierTauxClient([so('x', 'c1', [p('2026-12-01', 0)])], ['c1']), null);
});
