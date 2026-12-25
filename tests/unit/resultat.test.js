import test from 'node:test';
import assert from 'node:assert/strict';
import { resultatPeriode, rentabiliteParGroupe, beneficesEncaisseEtAvecDettes, creancesFinPeriode } from '../../src/core/resultat.js';
import { ErreurMetier } from '../../src/core/erreurs.js';

const DU = '2026-12-01';
const AU = '2026-12-31';

test('exemple du §7.9 (= inv-rules §4) : CA 35 000, coût 25 000, résultat 5 500', () => {
  const r = resultatPeriode({
    operations: [{ id: 'o', statut: 'lance', jourExecution: '2026-12-10', prixDzd: 30000, budgetUsdCents: 10000, tauxAchat: 250 }],
    ventes: [{ id: 'v', date: '2026-12-11', type: 'studio', prixDzd: 5000 }],
    depenses: [
      { id: 'd1', date: '2026-12-12', montantDzd: 2000, caisse: 'liquide' },
      { id: 'd2', date: '2026-12-12', montantDzd: 2500, montantUsdCents: 1000, caisse: 'usdt' },
    ],
  }, DU, AU);
  assert.deepEqual(r, {
    caDzd: 35000, coutDzd: 25000, margeBruteDzd: 10000, depensesDzd: 4500, resultatDzd: 5500,
    nbSponsoring: 1, nbVentes: 1, margePct: 28.6,
  });
});

test('profit d\'une vente (inv-rules §4) : 30 000 − 100 $ × 250 = 5 000', () => {
  const r = resultatPeriode({ operations: [{ statut: 'termine', jourExecution: DU, prixDzd: 30000, budgetUsdCents: 10000, tauxAchat: 250 }] }, DU, AU);
  assert.equal(r.margeBruteDzd, 5000);
  assert.equal(r.margePct, 16.7);
});

test('statuts : en_attente et probleme hors CA/coût, réalisés comptés (D11)', () => {
  const base = { jourExecution: '2026-12-05', prixDzd: 10000, budgetUsdCents: 2000, tauxAchat: 255 };
  const ops = ['en_attente', 'lance', 'verifie', 'probleme', 'termine'].map((statut, i) => ({ ...base, id: `o${i}`, statut }));
  const r = resultatPeriode({ operations: ops }, DU, AU);
  assert.equal(r.caDzd, 30000);
  assert.equal(r.coutDzd, 3 * 5100);
  assert.equal(r.nbSponsoring, 3);
  // une opération importée (stockUsd false, ancien completed) compte quand même dans le CA (D8)
  const imp = resultatPeriode({ operations: [{ ...base, statut: 'termine', stockUsd: false, source: 'import' }] }, DU, AU);
  assert.equal(imp.caDzd, 10000);
});

test('période : bornes incluses, opérations par jourExecution (pas par date de commande)', () => {
  const ops = [
    { statut: 'lance', date: '2026-11-28', jourExecution: '2026-12-01', prixDzd: 1, budgetUsdCents: 0, tauxAchat: 250 },
    { statut: 'lance', date: '2026-12-31', jourExecution: '2026-12-31', prixDzd: 10, budgetUsdCents: 0, tauxAchat: 250 },
    { statut: 'lance', date: '2026-12-15', jourExecution: '2027-01-01', prixDzd: 100, budgetUsdCents: 0, tauxAchat: 250 },
    { statut: 'lance', date: '2026-12-15', jourExecution: '2026-11-30', prixDzd: 1000, budgetUsdCents: 0, tauxAchat: 250 },
    { statut: 'lance', date: '2026-12-15', jourExecution: null, prixDzd: 10000, budgetUsdCents: 0, tauxAchat: 250 },
  ];
  const ventes = [{ date: '2026-12-01', prixDzd: 2 }, { date: '2027-01-01', prixDzd: 200 }, { date: '2026-12-31', prixDzd: 20 }];
  const deps = [{ date: '2026-11-30', montantDzd: 5 }, { date: '2026-12-31', montantDzd: 7 }];
  const r = resultatPeriode({ operations: ops, ventes, depenses: deps }, DU, AU);
  assert.equal(r.caDzd, 33);
  assert.equal(r.nbSponsoring, 2);
  assert.equal(r.nbVentes, 2);
  assert.equal(r.depensesDzd, 7);
});

test('coût arrondi ligne par ligne, puis additionné', () => {
  // 1 c × 250 = 2,5 DA → 3 par opération ; deux opérations → 6 (et non arrondi(5) = 5)
  const op = { statut: 'lance', jourExecution: '2026-12-02', prixDzd: 100, budgetUsdCents: 1, tauxAchat: 250 };
  const r = resultatPeriode({ operations: [op, { ...op }] }, DU, AU);
  assert.equal(r.coutDzd, 6);
  assert.equal(r.margeBruteDzd, 194);
});

test('dépenses de paie comprises, résultat négatif possible, margePct null si CA nul', () => {
  const r = resultatPeriode({ depenses: [{ date: '2026-12-05', categorie: 'salaire', montantDzd: 40000 }] }, DU, AU);
  assert.deepEqual(r, { caDzd: 0, coutDzd: 0, margeBruteDzd: 0, depensesDzd: 40000, resultatDzd: -40000, nbSponsoring: 0, nbVentes: 0, margePct: null });
  assert.deepEqual(resultatPeriode({}, DU, AU), { caDzd: 0, coutDzd: 0, margeBruteDzd: 0, depensesDzd: 0, resultatDzd: 0, nbSponsoring: 0, nbVentes: 0, margePct: null });
  assert.equal(resultatPeriode(undefined, DU, AU).caDzd, 0);
});

test('vente à perte : marge brute et margePct négatifs, arrondi au dixième (demi s\'éloignant de zéro)', () => {
  const r = resultatPeriode({ operations: [{ statut: 'lance', jourExecution: DU, prixDzd: 25000, budgetUsdCents: 10000, tauxAchat: 255 }] }, DU, AU);
  assert.equal(r.margeBruteDzd, -500);
  assert.equal(r.margePct, -2); // inv-rules §4.2 : prix 25000 → −2 %
  const r2 = resultatPeriode({ operations: [{ statut: 'lance', jourExecution: DU, prixDzd: 27000, budgetUsdCents: 10000, tauxAchat: 255 }] }, DU, AU);
  assert.equal(r2.margePct, 5.6); // 1500/27000 = 5,555… → 5,6
  const r3 = resultatPeriode({ operations: [{ statut: 'lance', jourExecution: DU, prixDzd: 30000, budgetUsdCents: 10000, tauxAchat: 255 }] }, DU, AU);
  assert.equal(r3.margePct, 15);
});

test('données imparfaites : montants non entiers = 0, taux illisible = coût 0, sans exception', () => {
  const r = resultatPeriode({
    operations: [
      { statut: 'lance', jourExecution: DU, prixDzd: NaN, budgetUsdCents: 100, tauxAchat: 250 },
      { statut: 'lance', jourExecution: DU, prixDzd: 1000, budgetUsdCents: 100, tauxAchat: null },
      { statut: 'lance', jourExecution: DU, prixDzd: 1000, budgetUsdCents: 1.5, tauxAchat: 250 },
      null,
    ],
    ventes: [{ date: DU, prixDzd: '500' }],
    depenses: [{ date: DU, montantDzd: 12.5 }],
  }, DU, AU);
  assert.equal(r.caDzd, 2000);
  assert.equal(r.coutDzd, 250);
  assert.equal(r.nbSponsoring, 3);
  assert.equal(r.nbVentes, 1);
  assert.equal(r.depensesDzd, 0);
});

test('propriété : résultat = CA − coût − dépenses, et Σ des groupes = total', () => {
  let g = 99;
  const alea = (n) => { g = (g * 1103515245 + 12345) % 2147483648; return g % n; };
  const statuts = ['en_attente', 'lance', 'verifie', 'probleme', 'termine'];
  const ops = Array.from({ length: 150 }, (_, i) => ({
    id: `o${i}`, statut: statuts[alea(5)], jourExecution: `2026-12-${String(1 + alea(28)).padStart(2, '0')}`,
    prixDzd: alea(60000), budgetUsdCents: alea(20000), tauxAchat: [250, 252.5, 255, 260][alea(4)],
    offreId: alea(3) ? `off${alea(4)}` : null, clientId: `c${alea(5)}`, comptePubId: alea(2) ? 'pub1' : null,
    executePar: ['douaa', 'ryma', 'wissem', 'ali', 'dirigeant'][alea(5)],
  }));
  const r = resultatPeriode({ operations: ops, ventes: [], depenses: [{ date: '2026-12-03', montantDzd: 12345 }] }, '2026-12-05', '2026-12-20');
  assert.equal(r.resultatDzd, r.caDzd - r.coutDzd - r.depensesDzd);
  for (const cle of ['offreId', 'clientId', 'comptePubId', 'executePar']) {
    const gr = rentabiliteParGroupe(ops, '2026-12-05', '2026-12-20', cle);
    assert.equal(gr.reduce((s, x) => s + x.caDzd, 0), r.caDzd);
    assert.equal(gr.reduce((s, x) => s + x.coutDzd, 0), r.coutDzd);
    assert.equal(gr.reduce((s, x) => s + x.n, 0), r.nbSponsoring);
    for (let i = 1; i < gr.length; i++) assert.ok(gr[i - 1].margeDzd >= gr[i].margeDzd);
    for (const x of gr) assert.equal(x.margeDzd, x.caDzd - x.coutDzd);
  }
});

test('rentabiliteParGroupe : groupes, null (organique / offre perso), pct, tri', () => {
  const ops = [
    { statut: 'lance', jourExecution: '2026-12-02', prixDzd: 30000, budgetUsdCents: 10000, tauxAchat: 250, comptePubId: 'pubA' },
    { statut: 'verifie', jourExecution: '2026-12-03', prixDzd: 20000, budgetUsdCents: 5000, tauxAchat: 250, comptePubId: 'pubA' },
    { statut: 'termine', jourExecution: '2026-12-04', prixDzd: 5000, budgetUsdCents: 0, tauxAchat: 250, comptePubId: null },
    { statut: 'lance', jourExecution: '2026-12-04', prixDzd: 0, budgetUsdCents: 1000, tauxAchat: 250, comptePubId: 'pubB' },
    { statut: 'probleme', jourExecution: '2026-12-04', prixDzd: 99999, budgetUsdCents: 0, tauxAchat: 250, comptePubId: 'pubC' },
    { statut: 'en_attente', jourExecution: null, prixDzd: 99999, budgetUsdCents: 0, tauxAchat: 250, comptePubId: 'pubC' },
  ];
  assert.deepEqual(rentabiliteParGroupe(ops, DU, AU, 'comptePubId'), [
    { cle: 'pubA', caDzd: 50000, coutDzd: 37500, margeDzd: 12500, pct: 25, n: 2 },
    { cle: null, caDzd: 5000, coutDzd: 0, margeDzd: 5000, pct: 100, n: 1 },
    { cle: 'pubB', caDzd: 0, coutDzd: 2500, margeDzd: -2500, pct: null, n: 1 },
  ]);
  assert.deepEqual(rentabiliteParGroupe([], DU, AU, 'offreId'), []);
});

test('rentabiliteParGroupe : clé inconnue rejetée', () => {
  assert.throws(() => rentabiliteParGroupe([], DU, AU, 'prixDzd'), (e) => e instanceof ErreurMetier && e.code === 'valeur_inconnue');
  assert.throws(() => rentabiliteParGroupe([], DU, AU), (e) => e instanceof ErreurMetier && e.code === 'valeur_inconnue');
});

// ---- Lot 35 (D35) : bénéfice encaissé vs bénéfice avec dettes (fonctions ajoutées, resultatPeriode inchangée) ----
const donnees = () => ({
  operations: [
    { id: 'o1', statut: 'lance', jourExecution: '2026-12-10', prixDzd: 30000, budgetUsdCents: 10000, tauxAchat: 250 }, // coût 25 000
    { id: 'o2', statut: 'probleme', jourExecution: '2026-12-11', prixDzd: 9000, budgetUsdCents: 5000, tauxAchat: 250 },  // ne compte pas
    { id: 'o3', statut: 'lance', jourExecution: '2026-11-30', prixDzd: 7000, budgetUsdCents: 1000, tauxAchat: 250 },    // hors période
  ],
  ventes: [{ id: 'v', date: '2026-12-11', prixDzd: 5000 }],
  depenses: [{ id: 'd1', date: '2026-12-12', montantDzd: 2000 }, { id: 'd0', date: '2026-11-30', montantDzd: 999 }],
  encaissements: [
    { id: 'e1', date: '2026-12-05', montantDzd: 12000, clientId: 'c1' },
    { id: 'e2', date: '2026-12-20', montantDzd: 8000, clientId: 'c2' },
    { id: 'e3', date: '2027-01-02', montantDzd: 777, clientId: 'c2' },   // hors période
  ],
});

test('beneficesEncaisseEtAvecDettes : encaissé = encaissements réels − coûts − dépenses de la période', () => {
  const r = beneficesEncaisseEtAvecDettes(donnees(), DU, AU, 15000);
  assert.deepEqual(r, {
    encaisseDzd: 20000, nbEncaissements: 2, coutDzd: 25000, depensesDzd: 2000,
    beneficeEncaisseDzd: 20000 - 25000 - 2000,
    creancesDzd: 15000, beneficeAvecDettesDzd: 20000 - 25000 - 2000 + 15000,
  });
});

test('beneficesEncaisseEtAvecDettes : créances inconnues → « avec dettes » null ; entiers ; entrées vides', () => {
  const r = beneficesEncaisseEtAvecDettes(donnees(), DU, AU, null);
  assert.equal(r.creancesDzd, null);
  assert.equal(r.beneficeAvecDettesDzd, null);
  assert.equal(r.beneficeEncaisseDzd, -7000);
  const v = beneficesEncaisseEtAvecDettes({}, DU, AU, 0);
  assert.deepEqual(v, { encaisseDzd: 0, nbEncaissements: 0, coutDzd: 0, depensesDzd: 0, beneficeEncaisseDzd: 0, creancesDzd: 0, beneficeAvecDettesDzd: 0 });
  for (const x of Object.values(r)) assert.ok(x === null || Number.isInteger(x));
});

test('beneficesEncaisseEtAvecDettes : cohérent avec resultatPeriode (même coût, mêmes dépenses) et ne la modifie pas', () => {
  const d = donnees();
  const avant = JSON.stringify(d);
  const rp = resultatPeriode(d, DU, AU);
  const r = beneficesEncaisseEtAvecDettes(d, DU, AU, 0);
  assert.equal(r.coutDzd, rp.coutDzd);
  assert.equal(r.depensesDzd, rp.depensesDzd);
  assert.equal(JSON.stringify(d), avant);
  assert.equal(rp.resultatDzd, 30000 + 5000 - 25000 - 2000);   // formule §6.3 inchangée
});

test('creancesFinPeriode : solde de chaque client à la fin de la période = solde actuel − mouvements postérieurs (soldes de debts.js)', () => {
  const clients = [
    { id: 'c1', soldeDzd: 10000 },   // actuel
    { id: 'c2', soldeDzd: 0 },
    { id: 'c3', soldeDzd: -500 },    // avance : ne compte jamais comme créance
    { id: 'c4', soldeDzd: 3000, archive: true },
  ];
  // Après le 31/12 : c1 a commandé 4000 (en attente) et payé 1000 ; c2 a reçu une vente de 6000 non payée.
  const apres = {
    operations: [{ id: 'oa', clientId: 'c1', statut: 'en_attente', date: '2027-01-03', prixDzd: 4000 },
      { id: 'ob', clientId: 'c1', statut: 'probleme', date: '2027-01-04', prixDzd: 999 },
      { id: 'oc', clientId: 'c1', statut: 'lance', date: '2026-12-30', prixDzd: 123456 }],   // avant la fin : ignorée ici
    ventes: [{ id: 'va', clientId: 'c2', date: '2027-01-05', prixDzd: 6000 }],
    encaissements: [{ id: 'ea', clientId: 'c1', date: '2027-01-06', montantDzd: 1000 }],
  };
  // c1 : 10000 − 4000 + 1000 = 7000 ; c2 : 0 − 6000 = −6000 (avance) → 0 ; c3 : 0 ; c4 : 3000 (archivé, compte encore)
  const r = creancesFinPeriode({ clients, ...{ operations: apres.operations, ventes: apres.ventes, encaissements: apres.encaissements } }, AU);
  assert.deepEqual(r, { creancesDzd: 10000, nbClients: 2 });
});

test('creancesFinPeriode : mois en cours (aucun mouvement postérieur) = somme des soldes positifs ; entrées vides', () => {
  const clients = [{ id: 'a', soldeDzd: 2500 }, { id: 'b', soldeDzd: -10 }, { id: 'c', soldeDzd: 100 }];
  assert.deepEqual(creancesFinPeriode({ clients }, AU), { creancesDzd: 2600, nbClients: 2 });
  assert.deepEqual(creancesFinPeriode({}, AU), { creancesDzd: 0, nbClients: 0 });
  assert.deepEqual(creancesFinPeriode(undefined, AU), { creancesDzd: 0, nbClients: 0 });
  const entree = { clients, operations: [], ventes: [], encaissements: [] };
  const copie = JSON.stringify(entree);
  creancesFinPeriode(entree, AU);
  assert.equal(JSON.stringify(entree), copie);
});

test('bénéfice encaissé : les avances rendues sur la période sont retirées, leur annulation les remet', () => {
  const d = { encaissements: [{ date: '2026-11-10', montantDzd: 9000 }], remboursements: [
    { date: '2026-11-11', type: 'remboursement', montantDzd: 2000 },
    { date: '2026-11-12', type: 'remboursement', montantDzd: 500 },
    { date: '2026-11-13', type: 'annulation', montantDzd: 500 },
  ] };
  assert.equal(beneficesEncaisseEtAvecDettes(d, '2026-11-01', '2026-11-30', 0).encaisseDzd, 7000);
});
