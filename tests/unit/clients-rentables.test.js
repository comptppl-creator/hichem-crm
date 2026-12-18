import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SEUIL_MARGE_DEFAUT, periodeRentables, classementClients, ventesMargeFaible, filtrerClassement, totauxClassement, coutLigneOperation,
} from '../../src/core/clients-rentables.js';
import { rentabiliteParGroupe } from '../../src/core/resultat.js';

const DU = '2026-12-01';
const AU = '2026-12-31';
const op = (id, clientId, prixDzd, budgetUsdCents, tauxAchat, extra = {}) => ({
  id, clientId, clientNom: `Nom ${clientId}`, statut: 'lance', jourExecution: '2026-12-10', prixDzd, budgetUsdCents, tauxAchat, libelle: 'Pack', ...extra,
});
const clients = [{ id: 'a', nom: 'Alpha' }, { id: 'b', nom: 'Béta' }, { id: 'c', nom: 'Gamma' }, { id: 'z', nom: 'Zéro' }];

test('seuil par défaut 10 %', () => assert.equal(SEUIL_MARGE_DEFAUT, 10));

test('période : 30 / 90 / 365 jours inclusifs, tout = sans borne', () => {
  assert.deepEqual(periodeRentables('30', '2026-12-31'), { du: '2026-12-02', au: '2026-12-31' });
  assert.deepEqual(periodeRentables('90', '2026-12-31'), { du: '2026-10-03', au: '2026-12-31' });
  assert.deepEqual(periodeRentables('365', '2026-12-31'), { du: '2026-01-01', au: '2026-12-31' });
  assert.deepEqual(periodeRentables('tout', '2026-12-31'), { du: null, au: '2026-12-31' });
  assert.deepEqual(periodeRentables('???', '2026-12-31'), { du: '2026-10-03', au: '2026-12-31' });
});

test('coût d\'une opération : 100 $ à 250 = 25 000 ; taux illisible ou budget nul = 0', () => {
  assert.equal(coutLigneOperation(op('o', 'a', 30000, 10000, 250)), 25000);
  assert.equal(coutLigneOperation(op('o', 'a', 30000, 0, 250)), 0);
  assert.equal(coutLigneOperation(op('o', 'a', 30000, 10000, null)), 0);
});

test('bénéfice, marge % arrondie à 1 décimale, nombre de sponsors', () => {
  const r = classementClients({ operations: [op('1', 'a', 30000, 10000, 250), op('2', 'a', 10000, 2000, 255)], clients, du: DU, au: AU });
  assert.equal(r.length, 1);
  assert.deepEqual(r[0], {
    clientId: 'a', nom: 'Alpha', nb: 2, caDzd: 40000, coutDzd: 25000 + 5100, margeDzd: 9900, pct: 24.8, perte: false, faible: false,
  });
});

test('cohérent avec rentabiliteParGroupe (réutilisé)', () => {
  const ops = [op('1', 'a', 30000, 10000, 250), op('2', 'b', 12345, 3333, 251), op('3', 'b', 999, 100, 255)];
  const ref = rentabiliteParGroupe(ops, DU, AU, 'clientId');
  const mine = classementClients({ operations: ops, clients, du: DU, au: AU });
  for (const g of ref) {
    const m = mine.find((x) => x.clientId === g.cle);
    assert.equal(m.caDzd, g.caDzd); assert.equal(m.coutDzd, g.coutDzd); assert.equal(m.margeDzd, g.margeDzd); assert.equal(m.pct, g.pct); assert.equal(m.nb, g.n);
  }
});

test('statuts et période : seules les opérations réalisées de la période comptent', () => {
  const ops = [
    op('1', 'a', 10000, 2000, 250, { statut: 'en_attente' }), op('2', 'a', 10000, 2000, 250, { statut: 'probleme' }),
    op('3', 'a', 10000, 2000, 250, { jourExecution: '2026-11-30' }), op('4', 'a', 10000, 2000, 250, { jourExecution: null }),
    op('5', 'a', 10000, 2000, 250, { statut: 'termine' }), op('6', 'a', 10000, 2000, 250, { statut: 'verifie' }),
  ];
  const r = classementClients({ operations: ops, clients, du: DU, au: AU });
  assert.equal(r[0].nb, 2);
  assert.equal(r[0].caDzd, 20000);
});

test('ventes à perte : bénéfice négatif, perte et faible vrais', () => {
  const r = classementClients({ operations: [op('1', 'a', 20000, 10000, 255)], clients, du: DU, au: AU });
  assert.equal(r[0].margeDzd, 20000 - 25500);
  assert.equal(r[0].pct, -27.5);
  assert.equal(r[0].perte, true);
  assert.equal(r[0].faible, true);
});

test('marge faible : strictement sous le seuil (exactement 10 % n\'est pas faible)', () => {
  // prix 10000, coût 9000 → marge 10 % pile
  const pile = classementClients({ operations: [op('1', 'a', 10000, 3600, 250)], clients, du: DU, au: AU, seuilPct: 10 });
  assert.equal(pile[0].pct, 10);
  assert.equal(pile[0].faible, false);
  const sous = classementClients({ operations: [op('1', 'a', 10000, 3604, 250)], clients, du: DU, au: AU, seuilPct: 10 });
  assert.equal(sous[0].faible, true);
  const seuil20 = classementClients({ operations: [op('1', 'a', 10000, 3600, 250)], clients, du: DU, au: AU, seuilPct: 20 });
  assert.equal(seuil20[0].faible, true);
});

test('chiffre d\'affaires nul avec coût : perte, pct null', () => {
  const r = classementClients({ operations: [op('1', 'a', 0, 1000, 250)], clients, du: DU, au: AU });
  assert.equal(r[0].pct, null);
  assert.equal(r[0].perte, true);
  assert.equal(r[0].faible, true);
});

test('clients sans vente : absents par défaut, présents à zéro avec inclureSansVente', () => {
  const ops = [op('1', 'a', 30000, 10000, 250)];
  assert.equal(classementClients({ operations: ops, clients, du: DU, au: AU }).length, 1);
  const tous = classementClients({ operations: ops, clients, du: DU, au: AU, inclureSansVente: true });
  assert.equal(tous.length, 4);
  const z = tous.find((x) => x.clientId === 'z');
  assert.deepEqual(z, { clientId: 'z', nom: 'Zéro', nb: 0, caDzd: 0, coutDzd: 0, margeDzd: 0, pct: null, perte: false, faible: false });
  assert.equal(tous.at(-1).nb, 0);
});

test('opération sans client : ligne « sans client » (clientId null), nom de l\'opération sinon null', () => {
  const r = classementClients({ operations: [op('1', null, 10000, 1000, 250, { clientNom: null })], clients, du: DU, au: AU });
  assert.equal(r[0].clientId, null);
  assert.equal(r[0].nom, null);
});

test('nom : liste de clients prioritaire, sinon clientNom de l\'opération', () => {
  const r = classementClients({ operations: [op('1', 'inconnu', 10000, 1000, 250)], clients, du: DU, au: AU });
  assert.equal(r[0].nom, 'Nom inconnu');
});

test('lignes génériques {clientId, caDzd, coutDzd} fusionnées ; jour hors période exclu', () => {
  const lignes = [
    { clientId: 'a', caDzd: 5000, coutDzd: 4000 },
    { clientId: 'a', caDzd: 7000, coutDzd: 1000, jour: '2026-12-15' },
    { clientId: 'a', caDzd: 99999, coutDzd: 0, jour: '2026-01-01' },
    { clientId: 'c', caDzd: 3000, coutDzd: 3500, clientNom: 'Gamma ouvert' },
  ];
  const r = classementClients({ operations: [op('1', 'a', 30000, 10000, 250)], lignes, clients, du: DU, au: AU });
  const a = r.find((x) => x.clientId === 'a');
  assert.equal(a.nb, 3); assert.equal(a.caDzd, 42000); assert.equal(a.coutDzd, 30000); assert.equal(a.margeDzd, 12000);
  assert.equal(r.find((x) => x.clientId === 'c').perte, true);
});

test('lignes invalides ignorées, montants non entiers → 0', () => {
  const r = classementClients({ operations: [null, undefined, 3], lignes: [null, { clientId: 'a', caDzd: 'x', coutDzd: 12.7 }], clients, du: DU, au: AU });
  assert.equal(r[0].caDzd, 0);
  assert.equal(Number.isInteger(r[0].coutDzd), true);
});

test('tri : bénéfice, chiffre d\'affaires, marge ; égalités par nom ; pct null en dernier', () => {
  const ops = [op('1', 'a', 10000, 2000, 250), op('2', 'b', 50000, 10000, 250), op('3', 'c', 30000, 1200, 250), op('4', 'z', 0, 0, 250)];
  const rows = classementClients({ operations: ops, clients, du: DU, au: AU });
  const par = (tri) => filtrerClassement(rows, { tri }).map((x) => x.clientId);
  assert.deepEqual(par('benefice'), ['c', 'b', 'a', 'z']);   // 27000, 25000, 5000, 0
  assert.deepEqual(par('ca'), ['b', 'c', 'a', 'z']);
  assert.deepEqual(par('marge'), ['c', 'a', 'b', 'z']);      // 90 %, 50 % (Alpha avant Béta), 50 %, null en dernier
  assert.deepEqual(par(undefined), ['c', 'b', 'a', 'z']);
});

test('filtres : recherche sans accent, marge faible, perte, combinés', () => {
  const ops = [op('1', 'a', 10000, 3604, 250), op('2', 'b', 20000, 10000, 255), op('3', 'c', 30000, 1200, 250)];
  const rows = classementClients({ operations: ops, clients, du: DU, au: AU });
  assert.deepEqual(filtrerClassement(rows, { recherche: 'beta' }).map((x) => x.clientId), ['b']);
  assert.deepEqual(filtrerClassement(rows, { faibleSeulement: true }).map((x) => x.clientId).sort(), ['a', 'b']);
  assert.deepEqual(filtrerClassement(rows, { perteSeulement: true }).map((x) => x.clientId), ['b']);
  assert.deepEqual(filtrerClassement(rows, { faibleSeulement: true, recherche: 'alp' }).map((x) => x.clientId), ['a']);
  assert.equal(filtrerClassement(rows, {}).length, 3);
});

test('totaux sur l\'ensemble filtré, pas sur une page', () => {
  const ops = [op('1', 'a', 10000, 3604, 250), op('2', 'b', 20000, 10000, 255), op('3', 'c', 30000, 1200, 250)];
  const rows = classementClients({ operations: ops, clients, du: DU, au: AU });
  const t = totauxClassement(rows);
  assert.equal(t.caDzd, 60000);
  assert.equal(t.coutDzd, 9010 + 25500 + 3000);
  assert.equal(t.margeDzd, 60000 - 37510);
  assert.equal(t.pct, 37.5);
  assert.equal(t.nbClients, 3); assert.equal(t.nbPerte, 1); assert.equal(t.nbFaible, 2); assert.equal(t.nbSponsors, 3);
  assert.deepEqual(totauxClassement([]), { caDzd: 0, coutDzd: 0, margeDzd: 0, pct: null, nbClients: 0, nbPerte: 0, nbFaible: 0, nbSponsors: 0 });
});

test('ventes à marge faible : pire d\'abord, perte signalée, seuil et période respectés', () => {
  const ops = [
    op('1', 'a', 10000, 3604, 250), op('2', 'b', 20000, 10000, 255), op('3', 'c', 30000, 1200, 250),
    op('4', 'c', 10000, 3600, 250), op('5', 'a', 10000, 3604, 250, { jourExecution: '2026-11-01' }),
    op('6', 'a', 10000, 3604, 250, { statut: 'en_attente' }),
  ];
  const v = ventesMargeFaible({ operations: ops, clients, du: DU, au: AU });
  assert.deepEqual(v.map((x) => x.id), ['2', '1']);
  assert.equal(v[0].perte, true);
  assert.equal(v[0].pct, -27.5);
  assert.equal(v[0].nom, 'Béta');
  assert.equal(v[1].pct, 9.9);
  assert.equal(v[1].perte, false);
  assert.equal(v[1].margeDzd, 10000 - 9010);
  assert.equal(ventesMargeFaible({ operations: ops, clients, du: DU, au: AU, seuilPct: 5 }).map((x) => x.id).join(), '2');
  assert.deepEqual(ventesMargeFaible({ operations: [], clients, du: DU, au: AU }), []);
});

test('ventes à marge faible : lignes génériques incluses, tri stable par jour récent', () => {
  const lignes = [{ id: 'sp1', clientId: 'a', caDzd: 1000, coutDzd: 1000, jour: '2026-12-02' }, { id: 'sp2', clientId: 'a', caDzd: 1000, coutDzd: 1000, jour: '2026-12-20' }];
  const v = ventesMargeFaible({ operations: [], lignes, clients, du: DU, au: AU });
  assert.deepEqual(v.map((x) => x.id), ['sp2', 'sp1']);
  assert.equal(v[0].pct, 0);
});

test('arrondis entiers : aucun flottant dans les montants', () => {
  const r = classementClients({ operations: [op('1', 'a', 33333, 3333, 251.37)], clients, du: DU, au: AU });
  for (const k of ['caDzd', 'coutDzd', 'margeDzd']) assert.equal(Number.isInteger(r[0][k]), true, k);
});
