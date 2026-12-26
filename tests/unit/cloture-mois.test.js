// Lot 4 : clôture mensuelle (logique pure).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  premierJourApres, moisACloturer, depuisEcriture, totauxMois, contrepassation,
} from '../../src/core/cloture-mois.js';
import { lignesCaisse, soldes, flux } from '../../src/core/ledger.js';
import { soldeClient } from '../../src/core/debts.js';
import { recapCloture } from '../../src/core/sponsors-ouverts.js';
import { tauxActuel, tauxMoyen } from '../../src/core/usd-purchases.js';

test('premierJourApres : passe l\'année', () => {
  assert.equal(premierJourApres('2026-11'), '2026-12-01');
  assert.equal(premierJourApres('2026-12'), '2027-01-01');
});

test('moisACloturer : le mois précédent la 1re fois, puis le mois qui suit le verrou ; jamais le mois en cours', () => {
  assert.equal(moisACloturer({}, '2027-01-10'), '2026-12');
  assert.equal(moisACloturer({ verrouCompta: '2026-11-01' }, '2027-01-10'), '2026-11');
  assert.equal(moisACloturer({ verrouCompta: '2027-01-01' }, '2027-01-10'), null);
});

test('depuisEcriture : le plus tardif du départ des caisses et du verrou', () => {
  assert.equal(depuisEcriture({ caisses: { depuis: '2026-01-01' } }), '2026-01-01');
  assert.equal(depuisEcriture({ caisses: { depuis: '2026-01-01' }, verrouCompta: '2026-12-01' }), '2026-12-01');
  assert.equal(depuisEcriture({ caisses: { depuis: '2027-01-01' }, verrouCompta: '2026-12-01' }), '2027-01-01');
  assert.equal(depuisEcriture({}), null);
});

const donnees = () => ({
  clients: [{ id: 'c1', soldeDzd: 7000 }],
  operations: [
    { id: 'o1', clientId: 'c1', statut: 'lance', prixDzd: 20000, budgetUsdCents: 4000, tauxAchat: 250, date: '2026-11-02', jourExecution: '2026-11-02', stockUsd: true },
    { id: 'o2', clientId: 'c1', statut: 'lance', prixDzd: 5000, budgetUsdCents: 0, tauxAchat: 250, date: '2026-12-02', jourExecution: '2026-12-02', stockUsd: true },
  ],
  ventes: [{ id: 'v1', clientId: 'c1', date: '2026-11-03', prixDzd: 3000 }],
  encaissements: [{ id: 'e1', clientId: 'c1', date: '2026-11-04', caisse: 'liquide', montantDzd: 15000, montantUsdCents: 0 }],
  depenses: [
    { id: 'd1', date: '2026-11-05', categorie: 'loyer', caisse: 'liquide', montantDzd: 2000, montantUsdCents: 0 },
    { id: 'd2', date: '2026-11-06', categorie: 'salaire', caisse: 'liquide', montantDzd: 4000, montantUsdCents: 0 },
  ],
  achatsUsd: [{ id: 'a1', date: '2026-11-07', usdCents: 1000, totalDzd: 2500, caisseDzd: 'liquide' }],
  remboursements: [
    { id: 'r1', clientId: 'c1', type: 'remboursement', date: '2026-11-08', caisse: 'liquide', montantDzd: 1000 },
    { id: 'ann_r1', clientId: 'c1', type: 'annulation', date: '2026-11-09', caisse: 'liquide', montantDzd: 400 },
    { id: 'r2', clientId: 'c1', type: 'remboursement', date: '2026-12-09', caisse: 'liquide', montantDzd: 100 },
  ],
  mouvementsCaisse: [],
});

test('totauxMois : totaux du mois, remboursements compris ; la paie n\'est que dans la partie privée', () => {
  const { totaux, prive } = totauxMois({ mois: '2026-11', ...donnees(), ouverture: { liquide: 10000, baridimob: 0, usdt: 0 } });
  assert.deepEqual(totaux, {
    caDzd: 23000, coutPubDzd: 10000, margeBruteDzd: 13000, encaisseDzd: 15000, depensesHorsPaieDzd: 2000,
    achatsUsdDzd: 2500, achatsUsdCents: 1000, rembourseDzd: 1000, annuleRembourseDzd: 400, rembourseNetDzd: 600,
    // créances à fin novembre = solde actuel 7000 − (décembre : opération 5000 + remboursement 100)
    creancesDzd: 1900, nbSponsoring: 1, nbVentes: 1, nbEncaissements: 1, nbDepenses: 1, nbRemboursements: 2,
  });
  assert.deepEqual(prive, {
    paieDzd: 4000, depensesDzd: 6000, resultatDzd: 7000,
    liquideDzd: 10000 + 15000 - 2000 - 4000 - 2500 - 1000 + 400, baridimobDzd: 0, usdtCents: 1000 - 4000,
  });
});

test('contrepassation : montant opposé, motif, id imposé ; l\'effet sur solde client', () => {
  const e = { id: 'e1', clientId: 'c1', clientNom: 'N', date: '2026-11-04', caisse: 'liquide', montantDzd: 15000, montantUsdCents: 0,
    operationId: null, note: '', source: 'app', createdAt: 1, createdBy: 'x', updatedAt: 1, updatedBy: 'x' };
  const r = contrepassation('encaissements', e, { date: '2026-12-02', motif: ' Saisi en double ' });
  assert.equal(r.collection, 'encaissements');
  assert.equal(r.id, 'inv_e1');
  assert.deepEqual(r.doc, { clientId: 'c1', clientNom: 'N', date: '2026-12-02', caisse: 'liquide', montantDzd: -15000,
    montantUsdCents: 0, operationId: null, note: 'Saisi en double', inverseDe: 'e1' });
  assert.equal(r.deltaSolde, 15000);
  assert.equal(soldeClient({ id: 'c1' }, [], [], [e, { ...r.doc, id: r.id }]), 0);
});

test('contrepassation d\'une vente, d\'une dépense, d\'un achat, d\'un sponsoring', () => {
  const v = contrepassation('ventes', { id: 'v1', clientId: 'c1', clientNom: 'N', date: '2026-11-03', type: 'studio', libelle: 'S', prixDzd: 3000 },
    { date: '2026-12-02', motif: 'm' });
  assert.equal(v.doc.prixDzd, -3000);
  assert.equal(v.deltaSolde, -3000);
  const d = contrepassation('depenses', { id: 'd1', date: '2026-11-05', categorie: 'loyer', libelle: 'L', caisse: 'liquide', montantDzd: 2000,
    montantUsdCents: 0, employeId: null, periode: null, chargeFixeId: null, avanceId: null }, { date: '2026-12-02', motif: 'm' });
  assert.equal(d.doc.montantDzd, -2000);
  assert.equal(d.deltaSolde, 0);
  const a = contrepassation('achatsUsd', { id: 'a1', date: '2026-11-07', usdCents: 1000, taux: 250, totalDzd: 2500, caisseDzd: 'liquide', fournisseur: 'F' },
    { date: '2026-12-02', motif: 'm' });
  assert.deepEqual([a.doc.usdCents, a.doc.totalDzd, a.doc.note], [-1000, -2500, 'm']);
  const o = contrepassation('operations', donnees().operations[0], { date: '2026-12-02', motif: 'm' });
  assert.equal(o.collection, 'ventes');
  assert.equal(o.id, 'inv_op_o1');
  assert.deepEqual([o.doc.prixDzd, o.doc.inverseCol, o.doc.type], [-20000, 'operations', 'autre']);
});

test('contrepassation : motif obligatoire, pas d\'inverse d\'un inverse', () => {
  const e = donnees().encaissements[0];
  assert.throws(() => contrepassation('encaissements', e, { date: '2026-12-02', motif: ' ' }), { code: 'motif_requis' });
  assert.throws(() => contrepassation('encaissements', { ...e, inverseDe: 'x' }, { date: '2026-12-02', motif: 'm' }), { code: 'valeur_inconnue' });
});

test('caisses et flux : l\'écriture inverse annule l\'original ; un montant négatif sans inverseDe reste ignoré', () => {
  const d = donnees();
  const inv = [
    ['encaissements', d.encaissements[0]], ['depenses', d.depenses[0]], ['achatsUsd', d.achatsUsd[0]],
  ].map(([col, o]) => ({ col, ...contrepassation(col, o, { date: '2026-12-02', motif: 'm' }) }));
  const avec = {
    encaissements: [d.encaissements[0], { ...inv[0].doc, id: inv[0].id }],
    depenses: [d.depenses[0], { ...inv[1].doc, id: inv[1].id }],
    achatsUsd: [d.achatsUsd[0], { ...inv[2].doc, id: inv[2].id }],
  };
  const L = lignesCaisse(avec);
  assert.deepEqual(soldes({ liquide: 0, baridimob: 0, usdt: 0 }, L), { liquide: 0, baridimob: 0, usdt: 0 });
  assert.deepEqual(flux(L, '2026-12-01', '2026-12-31'), { entreesDzd: -15000, sortiesDzd: -2000, achatsUsdDzd: -2500, netDzd: -13000 });
  assert.equal(lignesCaisse({ encaissements: [{ ...d.encaissements[0], montantDzd: -5 }] }).length, 0);
});

test('récapitulatif d\'un sponsor ouvert dont la fin tombe dans un mois clos : daté d\'aujourd\'hui, rien n\'est oublié', () => {
  const s = { id: 'so_1', clientId: 'c1', debut: '2026-11-29', fin: '2026-11-30', plateforme: 'meta', tauxAchat: 250, executePar: 'dirigeant' };
  const lignes = ['2026-11-29', '2026-11-30'].map((jour) => ({ sponsorId: 'so_1', jour, usdCents: 100, dzd: 400, statut: 'estime' }));
  const opts = { depuis: '2026-01-01', verrou: '2026-12-01', today: '2026-12-10', now: Date.parse('2026-12-10T12:00:00Z') };
  assert.equal(recapCloture(s, lignes, opts).recap.jourRecap, '2026-12-10');
  assert.throws(() => recapCloture(s, lignes.slice(1), opts), { code: 'requis' });
});

test('totauxMois : créances d\'un client fusionné — son avance ou sa dette compte chez la cible (D59)', () => {
  const clients = [{ id: 'c1', soldeDzd: 10000 }, { id: 'c2', soldeDzd: -3000, fusionneDans: 'c1', archive: true }];
  const { totaux } = totauxMois({ mois: '2026-11', clients, ouverture: { liquide: 0, baridimob: 0, usdt: 0 } });
  assert.equal(totaux.creancesDzd, 7000);
});

test('contrepassation d\'un encaissement affecté à une page : l\'inverse garde la page', () => {
  const e = { ...donnees().encaissements[0], pageId: 'facebook:123' };
  assert.equal(contrepassation('encaissements', e, { date: '2026-12-02', motif: 'm' }).doc.pageId, 'facebook:123');
  assert.ok(!('pageId' in contrepassation('encaissements', donnees().encaissements[0], { date: '2026-12-02', motif: 'm' }).doc));
});

test('achat contre-passé : ni l\'original ni l\'inverse ne comptent dans le taux actuel et le taux moyen', () => {
  const bon = { id: 'a0', date: '2026-11-01', createdAt: 1, taux: 250, usdCents: 1000, totalDzd: 2500 };
  const faux = { id: 'a1', date: '2026-11-07', createdAt: 2, taux: 300, usdCents: 1000, totalDzd: 3000 };
  const inv = contrepassation('achatsUsd', faux, { date: '2026-12-02', motif: 'm' });
  const achats = [bon, faux, { ...inv.doc, id: inv.id, createdAt: 3 }];
  assert.equal(tauxActuel(achats, 255), 250);
  assert.equal(tauxMoyen(achats, null, null), 250);
  assert.equal(tauxMoyen(achats, '2026-11-01', '2026-11-30'), 250);
});

test('totauxMois : nouveau départ au 1er du mois suivant → caisses de fin de mois = comptage, rien compté deux fois', () => {
  const ouverture = { liquide: 12345, baridimob: 678, usdt: 900 };
  const sans = totauxMois({ mois: '2026-12', ...donnees(), ouverture: { liquide: 0, baridimob: 0, usdt: 0 } });
  const avec = totauxMois({ mois: '2026-12', ...donnees(), ouverture, depuis: '2027-01-01' });
  assert.deepEqual([avec.prive.liquideDzd, avec.prive.baridimobDzd, avec.prive.usdtCents, avec.prive.comptage], [12345, 678, 900, true]);
  assert.deepEqual(avec.totaux, sans.totaux, 'le mois (CA, encaissé, créances) ne change pas');
  assert.equal(avec.prive.resultatDzd, sans.prive.resultatDzd, 'le résultat ne change pas');
  // Départ plus tard que le 1er : le comptage n'est pas celui de la fin du mois, pas de mention.
  assert.equal('comptage' in totauxMois({ mois: '2026-12', ...donnees(), ouverture, depuis: '2027-01-05' }).prive, false);
  assert.equal('comptage' in sans.prive, false);
});
