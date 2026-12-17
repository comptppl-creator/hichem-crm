import test from 'node:test';
import assert from 'node:assert/strict';
import {
  lignesCaisse, ouvertureDepuisReglages, soldes, livre, flux, ecartComptage, alertesCaisses, valeurTotaleDzd,
} from '../../src/core/ledger.js';
import { ErreurMetier } from '../../src/core/erreurs.js';

function leveCode(fn, code) {
  assert.throws(fn, (e) => e instanceof ErreurMetier && e.code === code);
}
const ZERO = { liquide: 0, baridimob: 0, usdt: 0 };

// --- Exemple du §7.8 (= inv-rules §1.3 dans le nouveau modèle) --------------------------------
function exemple() {
  return {
    encaissements: [
      { id: 'enc_1', clientId: 'c1', clientNom: 'A', date: '2026-12-10', caisse: 'baridimob', montantDzd: 10000, montantUsdCents: 0, createdAt: 100, source: 'app' },
      { id: 'enc_2', clientId: 'c2', clientNom: 'B', date: '2026-12-10', caisse: 'liquide', montantDzd: 30000, montantUsdCents: 0, createdAt: 200, operationId: 'ope_1', source: 'app' },
    ],
    operations: [
      { id: 'ope_1', clientId: 'c2', libelle: 'Offre', statut: 'lance', prixDzd: 30000, budgetUsdCents: 10000, tauxAchat: 250, stockUsd: true, jourExecution: '2026-12-10', dateExecution: 250, source: 'app' },
      { id: 'ope_2', clientId: 'c3', libelle: 'Pb', statut: 'probleme', prixDzd: 5000, budgetUsdCents: 2000, tauxAchat: 250, stockUsd: true, jourExecution: null, dateExecution: null, source: 'app' },
    ],
    depenses: [
      { id: 'dep_1', date: '2026-12-11', categorie: 'autre', libelle: 'Frais', caisse: 'liquide', montantDzd: 2000, montantUsdCents: 0, createdAt: 300, source: 'app' },
      { id: 'dep_2', date: '2026-12-12', categorie: 'pub_interne', libelle: 'Pub', caisse: 'usdt', montantDzd: 2550, montantUsdCents: 1000, createdAt: 500, source: 'app' },
    ],
    achatsUsd: [
      { id: 'ach_1', date: '2026-12-11', usdCents: 50000, taux: 240, totalDzd: 120000, caisseDzd: 'baridimob', fournisseur: 'F', createdAt: 400, source: 'app' },
    ],
    mouvementsCaisse: [],
  };
}

test('exemple du §7.8 : soldes et flux', () => {
  const L = lignesCaisse(exemple(), { depuis: '2026-12-01' });
  assert.deepEqual(soldes(ZERO, L), { liquide: 28000, baridimob: -110000, usdt: 39000 });
  assert.deepEqual(flux(L, '2026-12-01', '2026-12-31'), { entreesDzd: 40000, sortiesDzd: 4550, achatsUsdDzd: 120000, netDzd: 35450 });
});

test('exemple du §7.8 : lignes détaillées et ordre', () => {
  const L = lignesCaisse(exemple(), { depuis: '2026-12-01' });
  assert.deepEqual(L.map((l) => [l.type, l.caisse, l.entree, l.sortie, l.valeurDzd, l.ref.id]), [
    ['ENC', 'baridimob', 10000, 0, 10000, 'enc_1'],
    ['ENC', 'liquide', 30000, 0, 30000, 'enc_2'],
    ['OPE', 'usdt', 0, 10000, 25000, 'ope_1'],
    ['DEP', 'liquide', 0, 2000, 2000, 'dep_1'],
    ['ACH', 'baridimob', 0, 120000, 120000, 'ach_1'],
    ['ACH', 'usdt', 50000, 0, 120000, 'ach_1'],
    ['DEP', 'usdt', 0, 1000, 2550, 'dep_2'],
  ]);
  assert.deepEqual(L[0].ref, { col: 'encaissements', id: 'enc_1' });
  assert.deepEqual(L[2].ref, { col: 'operations', id: 'ope_1' });
  assert.equal(L[2].date, '2026-12-10');
  assert.equal(L[2].ts, 250);
  assert.deepEqual(L[4].ref, { col: 'achatsUsd', id: 'ach_1' });
  assert.deepEqual(L[3].ref, { col: 'depenses', id: 'dep_1' });
  assert.equal(L[0].libelle, 'A');
  assert.equal(L[3].libelle, 'Frais');
  for (const l of L) {
    assert.ok(Number.isSafeInteger(l.entree) && l.entree >= 0);
    assert.ok(Number.isSafeInteger(l.sortie) && l.sortie >= 0);
    assert.ok(Number.isSafeInteger(l.valeurDzd) && l.valeurDzd >= 0);
  }
});

test('lignesCaisse : sans argument → []', () => {
  assert.deepEqual(lignesCaisse(), []);
  assert.deepEqual(lignesCaisse({}, {}), []);
});

test('verrou depuis : lignes antérieures exclues (OPE par jourExecution), jour même inclus', () => {
  const s = {
    encaissements: [
      { id: 'e1', date: '2026-11-30', caisse: 'liquide', montantDzd: 100, createdAt: 1 },
      { id: 'e2', date: '2026-12-01', caisse: 'liquide', montantDzd: 200, createdAt: 1 },
    ],
    operations: [
      { id: 'o1', statut: 'lance', budgetUsdCents: 500, tauxAchat: 250, stockUsd: true, jourExecution: '2026-11-30', date: '2026-12-05', dateExecution: 1 },
      { id: 'o2', statut: 'verifie', budgetUsdCents: 700, tauxAchat: 250, stockUsd: true, jourExecution: '2026-12-01', date: '2026-11-01', dateExecution: 1 },
    ],
    mouvementsCaisse: [{ id: 'm1', type: 'ajustement', date: '2026-11-15', caisse: 'liquide', montant: 999, motif: 'x' }],
  };
  const L = lignesCaisse(s, { depuis: '2026-12-01' });
  assert.deepEqual(L.map((l) => l.ref.id), ['e2', 'o2']);
  assert.deepEqual(soldes(ZERO, L), { liquide: 200, baridimob: 0, usdt: -700 });
  // sans verrou, tout compte
  assert.equal(lignesCaisse(s, { depuis: null }).length, 5);
  assert.equal(lignesCaisse(s).length, 5);
});

test('documents importés exclus des caisses (§6.2, §10.5)', () => {
  const s = {
    encaissements: [{ id: 'e1', date: '2026-12-02', caisse: 'liquide', montantDzd: 100, source: 'import' }],
    depenses: [{ id: 'd1', date: '2026-12-02', caisse: 'liquide', montantDzd: 100, source: 'import' }],
    achatsUsd: [{ id: 'a1', date: '2026-12-02', usdCents: 100, taux: 250, totalDzd: 250, caisseDzd: 'liquide', source: 'import' }],
    operations: [{ id: 'o1', statut: 'termine', budgetUsdCents: 100, tauxAchat: 250, stockUsd: true, jourExecution: '2026-12-02', source: 'import' }],
    mouvementsCaisse: [{ id: 'm1', type: 'ajustement', date: '2026-12-02', caisse: 'liquide', montant: 5, source: 'import' }],
  };
  assert.deepEqual(lignesCaisse(s, { depuis: '2026-12-01' }), []);
});

test('opérations : seuls les statuts réalisés avec stockUsd et budget > 0 sortent des dollars', () => {
  const base = { budgetUsdCents: 1000, tauxAchat: 255, stockUsd: true, jourExecution: '2026-12-05', dateExecution: 10 };
  const ops = [
    { ...base, id: 'a', statut: 'en_attente' },
    { ...base, id: 'b', statut: 'lance' },
    { ...base, id: 'c', statut: 'verifie' },
    { ...base, id: 'd', statut: 'termine' },
    { ...base, id: 'e', statut: 'probleme' },
    { ...base, id: 'f', statut: 'termine', stockUsd: false }, // ancien completed (D8)
    { ...base, id: 'g', statut: 'lance', budgetUsdCents: 0 },
    { ...base, id: 'h', statut: 'lance', jourExecution: null },
    { ...base, id: 'i', statut: 'lance', budgetUsdCents: 12.5 },
  ];
  const L = lignesCaisse({ operations: ops }, { depuis: null });
  assert.deepEqual(L.map((l) => l.ref.id), ['b', 'c', 'd']);
  assert.ok(L.every((l) => l.valeurDzd === 2550 && l.sortie === 1000 && l.caisse === 'usdt'));
});

test('OPE : taux illisible → valeurDzd 0 mais la sortie de dollars reste comptée', () => {
  const L = lignesCaisse({ operations: [{ id: 'o', statut: 'lance', budgetUsdCents: 1000, tauxAchat: null, stockUsd: true, jourExecution: '2026-12-05' }] });
  assert.equal(L.length, 1);
  assert.equal(L[0].sortie, 1000);
  assert.equal(L[0].valeurDzd, 0);
});

test('encaissement et dépense USDT : unité de la caisse = centimes, valeurDzd = montantDzd', () => {
  const L = lignesCaisse({
    encaissements: [{ id: 'e', date: '2026-12-02', caisse: 'usdt', montantDzd: 25000, montantUsdCents: 10000, createdAt: 1 }],
    depenses: [{ id: 'd', date: '2026-12-02', caisse: 'usdt', montantDzd: 2565, montantUsdCents: 1006, createdAt: 2 }],
  });
  assert.deepEqual(L.map((l) => [l.caisse, l.entree, l.sortie, l.valeurDzd]), [['usdt', 10000, 0, 25000], ['usdt', 0, 1006, 2565]]);
  assert.deepEqual(soldes(ZERO, L), { liquide: 0, baridimob: 0, usdt: 8994 });
});

test('montants invalides (0, négatifs, NaN, flottants) et caisses inconnues ignorés : jamais de ligne négative', () => {
  const L = lignesCaisse({
    encaissements: [
      { id: 'e1', date: '2026-12-02', caisse: 'liquide', montantDzd: 0 },
      { id: 'e2', date: '2026-12-02', caisse: 'liquide', montantDzd: -500 },
      { id: 'e3', date: '2026-12-02', caisse: 'liquide', montantDzd: NaN },
      { id: 'e4', date: '2026-12-02', caisse: 'liquide', montantDzd: 10.5 },
      { id: 'e5', date: '2026-12-02', caisse: 'coffre', montantDzd: 100 },
      { id: 'e6', date: '2026-12-02', caisse: 'usdt', montantDzd: 100, montantUsdCents: 0 },
      { id: 'e7', date: '2026-02-30', caisse: 'liquide', montantDzd: 100 },
      { id: 'e8', date: null, caisse: 'liquide', montantDzd: 100 },
    ],
    depenses: [{ id: 'd1', date: '2026-12-02', caisse: 'liquide', montantDzd: -1 }],
    achatsUsd: [
      { id: 'a1', date: '2026-12-02', usdCents: 0, totalDzd: 100, caisseDzd: 'liquide' },
      { id: 'a2', date: '2026-12-02', usdCents: 100, totalDzd: 250, caisseDzd: 'usdt' },
    ],
    mouvementsCaisse: [
      { id: 'm1', type: 'ajustement', date: '2026-12-02', caisse: 'liquide', montant: 0 },
      { id: 'm2', type: 'transfert', date: '2026-12-02', de: 'liquide', vers: 'liquide', montant: 10 },
      { id: 'm3', type: 'transfert', date: '2026-12-02', de: 'liquide', vers: 'usdt', montant: 10 },
      { id: 'm4', type: 'transfert', date: '2026-12-02', de: 'liquide', vers: 'baridimob', montant: -10 },
      { id: 'm5', type: 'inconnu', date: '2026-12-02', caisse: 'liquide', montant: 10 },
    ],
  });
  assert.deepEqual(L, []);
});

test('ajustements (signés, unité de la caisse) et transferts', () => {
  const L = lignesCaisse({
    mouvementsCaisse: [
      { id: 'm1', type: 'ajustement', date: '2026-12-03', caisse: 'liquide', montant: 500, motif: 'oubli', createdAt: 1 },
      { id: 'm2', type: 'ajustement', date: '2026-12-03', caisse: 'baridimob', montant: -300, motif: 'frais', createdAt: 2 },
      { id: 'm3', type: 'ajustement', date: '2026-12-03', caisse: 'usdt', montant: -150, motif: 'écart', createdAt: 3 },
      { id: 'm4', type: 'transfert', date: '2026-12-03', de: 'liquide', vers: 'baridimob', montant: 10000, motif: 'dépôt', createdAt: 4 },
    ],
  });
  assert.deepEqual(L.map((l) => [l.type, l.caisse, l.entree, l.sortie, l.valeurDzd, l.libelle]), [
    ['AJU', 'liquide', 500, 0, 500, 'oubli'],
    ['AJU', 'baridimob', 0, 300, 300, 'frais'],
    ['AJU', 'usdt', 0, 150, 0, 'écart'],
    ['TRF', 'liquide', 0, 10000, 10000, 'dépôt'],
    ['TRF', 'baridimob', 10000, 0, 10000, 'dépôt'],
  ]);
  assert.deepEqual(soldes({ liquide: 20000, baridimob: 0, usdt: 1000 }, L), { liquide: 10500, baridimob: 9700, usdt: 850 });
  assert.deepEqual(L[3].ref, { col: 'mouvementsCaisse', id: 'm4' });
  // un transfert ne change pas le total DZD
  const t = lignesCaisse({ mouvementsCaisse: [{ id: 'x', type: 'transfert', date: '2026-12-03', de: 'baridimob', vers: 'liquide', montant: 777 }] });
  const s = soldes(ZERO, t);
  assert.equal(s.liquide + s.baridimob, 0);
});

test('tri : date, puis ts, puis ref.id', () => {
  const L = lignesCaisse({
    encaissements: [
      { id: 'b', date: '2026-12-02', caisse: 'liquide', montantDzd: 1, createdAt: 5 },
      { id: 'a', date: '2026-12-02', caisse: 'liquide', montantDzd: 1, createdAt: 5 },
      { id: 'c', date: '2026-12-02', caisse: 'liquide', montantDzd: 1, createdAt: 1 },
      { id: 'd', date: '2026-12-01', caisse: 'liquide', montantDzd: 1, createdAt: 99 },
    ],
  });
  assert.deepEqual(L.map((l) => l.ref.id), ['d', 'c', 'a', 'b']);
});

test('ouvertureDepuisReglages', () => {
  assert.deepEqual(ouvertureDepuisReglages({ depuis: '2026-12-01', liquideDzd: 5000, baridimobDzd: -200, usdtCents: 12345 }),
    { liquide: 5000, baridimob: -200, usdt: 12345 });
  assert.deepEqual(ouvertureDepuisReglages(null), ZERO);
  assert.deepEqual(ouvertureDepuisReglages({ liquideDzd: 1.5, baridimobDzd: '3' }), ZERO);
});

test('soldes : ouverture + Σ ; ne modifie pas l\'ouverture', () => {
  const o = { liquide: 1000, baridimob: 2000, usdt: 300 };
  const L = lignesCaisse(exemple(), { depuis: '2026-12-01' });
  assert.deepEqual(soldes(o, L), { liquide: 29000, baridimob: -108000, usdt: 39300 });
  assert.deepEqual(o, { liquide: 1000, baridimob: 2000, usdt: 300 });
  assert.deepEqual(soldes(null, []), ZERO);
  assert.deepEqual(soldes(o, [{ caisse: 'coffre', entree: 5, sortie: 0 }]), o);
});

test('propriété : Σ soldes des caisses = ouverture + Σ des mouvements, et livre final = solde', () => {
  let g = 7;
  const alea = (n) => { g = (g * 1103515245 + 12345) % 2147483648; return g % n; };
  const caisses = ['liquide', 'baridimob', 'usdt'];
  const jour = () => `2026-12-${String(1 + alea(28)).padStart(2, '0')}`;
  const src = {
    encaissements: Array.from({ length: 60 }, (_, i) => {
      const caisse = caisses[alea(3)];
      return { id: `e${i}`, date: jour(), caisse, montantDzd: 1 + alea(50000), montantUsdCents: caisse === 'usdt' ? 1 + alea(20000) : 0, createdAt: alea(1e6), source: alea(10) ? 'app' : 'import' };
    }),
    depenses: Array.from({ length: 40 }, (_, i) => {
      const caisse = caisses[alea(3)];
      return { id: `d${i}`, date: jour(), caisse, montantDzd: 1 + alea(9000), montantUsdCents: caisse === 'usdt' ? 1 + alea(3000) : 0, createdAt: alea(1e6) };
    }),
    achatsUsd: Array.from({ length: 10 }, (_, i) => ({ id: `a${i}`, date: jour(), usdCents: 1 + alea(100000), taux: 250, totalDzd: 1 + alea(250000), caisseDzd: caisses[alea(2)], createdAt: alea(1e6) })),
    operations: Array.from({ length: 50 }, (_, i) => ({ id: `o${i}`, statut: ['en_attente', 'lance', 'verifie', 'probleme', 'termine'][alea(5)], budgetUsdCents: alea(20000), tauxAchat: 252.5, stockUsd: true, jourExecution: jour(), dateExecution: alea(1e6) })),
    mouvementsCaisse: Array.from({ length: 10 }, (_, i) => (alea(2)
      ? { id: `m${i}`, type: 'ajustement', date: jour(), caisse: caisses[alea(3)], montant: alea(2001) - 1000 }
      : { id: `m${i}`, type: 'transfert', date: jour(), de: 'liquide', vers: 'baridimob', montant: 1 + alea(5000) })),
  };
  const depuis = '2026-12-05';
  const L = lignesCaisse(src, { depuis });
  const o = { liquide: 1234, baridimob: -50, usdt: 999 };
  const s = soldes(o, L);
  for (const c of caisses) {
    const attendu = o[c] + L.filter((l) => l.caisse === c).reduce((t, l) => t + l.entree - l.sortie, 0);
    assert.equal(s[c], attendu);
    const lv = livre(L, c, o[c]);
    assert.equal(lv.length ? lv.at(-1).solde : o[c], s[c]);
  }
  // recalcul indépendant à partir des documents sources
  const ok = (d, j = d.date) => d.source !== 'import' && j >= depuis;
  let liq = o.liquide; let bar = o.baridimob; let usd = o.usdt;
  const add = (c, v) => { if (c === 'liquide') liq += v; else if (c === 'baridimob') bar += v; else usd += v; };
  for (const e of src.encaissements) if (ok(e)) add(e.caisse, e.caisse === 'usdt' ? e.montantUsdCents : e.montantDzd);
  for (const d of src.depenses) if (ok(d)) add(d.caisse, -(d.caisse === 'usdt' ? d.montantUsdCents : d.montantDzd));
  for (const a of src.achatsUsd) if (ok(a)) { add(a.caisseDzd, -a.totalDzd); add('usdt', a.usdCents); }
  for (const op of src.operations) if (ok(op, op.jourExecution) && ['lance', 'verifie', 'termine'].includes(op.statut) && op.budgetUsdCents > 0) add('usdt', -op.budgetUsdCents);
  for (const m of src.mouvementsCaisse) {
    if (!ok(m)) continue;
    if (m.type === 'ajustement') add(m.caisse, m.montant);
    else { add(m.de, -m.montant); add(m.vers, m.montant); }
  }
  assert.deepEqual(s, { liquide: liq, baridimob: bar, usdt: usd });
  // dates triées
  for (let i = 1; i < L.length; i++) assert.ok(L[i - 1].date <= L[i].date);
  assert.ok(L.every((l) => l.date >= depuis));
});

test('livre : lignes d\'une caisse avec solde cumulé, objets neufs', () => {
  const L = lignesCaisse(exemple(), { depuis: '2026-12-01' });
  const lv = livre(L, 'usdt', 1000);
  assert.deepEqual(lv.map((l) => [l.type, l.solde]), [['OPE', -9000], ['ACH', 41000], ['DEP', 40000]]);
  assert.equal('solde' in L[2], false);
  const liq = livre(L, 'liquide', 0);
  assert.deepEqual(liq.map((l) => l.solde), [30000, 28000]);
  assert.deepEqual(livre([], 'liquide', 500), []);
});

test('flux : bornes incluses, achats USD côté DZD seulement, OPE et AJU ignorés', () => {
  const L = lignesCaisse(exemple(), { depuis: '2026-12-01' });
  assert.deepEqual(flux(L, '2026-12-10', '2026-12-10'), { entreesDzd: 40000, sortiesDzd: 0, achatsUsdDzd: 0, netDzd: 40000 });
  assert.deepEqual(flux(L, '2026-12-11', '2026-12-12'), { entreesDzd: 0, sortiesDzd: 4550, achatsUsdDzd: 120000, netDzd: -4550 });
  assert.deepEqual(flux(L, null, null), { entreesDzd: 40000, sortiesDzd: 4550, achatsUsdDzd: 120000, netDzd: 35450 });
  assert.deepEqual(flux(L, '2027-01-01', '2027-01-31'), { entreesDzd: 0, sortiesDzd: 0, achatsUsdDzd: 0, netDzd: 0 });
  const aju = lignesCaisse({ mouvementsCaisse: [{ id: 'm', type: 'ajustement', date: '2026-12-03', caisse: 'liquide', montant: 500 }] });
  assert.deepEqual(flux(aju, null, null), { entreesDzd: 0, sortiesDzd: 0, achatsUsdDzd: 0, netDzd: 0 });
});

test('ecartComptage : exemple inv-rules §1.5 et cas limites', () => {
  assert.deepEqual(ecartComptage(28000, 27500), { ecart: -500, conforme: false });
  assert.deepEqual(ecartComptage(28000, 28000), { ecart: 0, conforme: true });
  assert.deepEqual(ecartComptage(28000, 30000), { ecart: 2000, conforme: false });
  assert.deepEqual(ecartComptage(-500, 0), { ecart: 500, conforme: false });
  assert.deepEqual(ecartComptage(28000, null), { ecart: null, conforme: true });
  assert.deepEqual(ecartComptage(28000, undefined), { ecart: null, conforme: true });
  leveCode(() => ecartComptage(100, NaN), 'montant_invalide');
  leveCode(() => ecartComptage(100, 10.5), 'montant_invalide');
  leveCode(() => ecartComptage(100, '100'), 'montant_invalide');
});

test('alertesCaisses : une alerte par caisse négative', () => {
  assert.deepEqual(alertesCaisses({ liquide: 28000, baridimob: -110000, usdt: 39000 }), [{ caisse: 'baridimob', code: 'negatif' }]);
  assert.deepEqual(alertesCaisses({ liquide: -1, baridimob: 0, usdt: -5 }), [{ caisse: 'liquide', code: 'negatif' }, { caisse: 'usdt', code: 'negatif' }]);
  assert.deepEqual(alertesCaisses(ZERO), []);
  assert.deepEqual(alertesCaisses(null), []);
});

test('valeurTotaleDzd', () => {
  assert.equal(valeurTotaleDzd({ liquide: 28000, baridimob: -110000, usdt: 39000 }, 250), 28000 - 110000 + 97500);
  assert.equal(valeurTotaleDzd({ liquide: 0, baridimob: 0, usdt: 1006 }, 255), 2565);
  assert.equal(valeurTotaleDzd({ liquide: 0, baridimob: 0, usdt: 1 }, 250), 3); // 2,5 → 3
  assert.equal(valeurTotaleDzd({ liquide: 0, baridimob: 0, usdt: -1 }, 250), -3); // −2,5 → −3
  leveCode(() => valeurTotaleDzd(ZERO, 0), 'taux_invalide');
  leveCode(() => valeurTotaleDzd(ZERO, NaN), 'taux_invalide');
  leveCode(() => valeurTotaleDzd(ZERO, -250), 'taux_invalide');
});

test('D1 : opération payée puis passée en problème — l\'argent reste en caisse, aucun dollar ne sort', () => {
  const op = { id: 'o', clientId: 'c', statut: 'probleme', prixDzd: 30000, budgetUsdCents: 10000, tauxAchat: 250, stockUsd: true, jourExecution: '2026-12-10', dateExecution: 5 };
  const enc = { id: 'e', clientId: 'c', date: '2026-12-10', caisse: 'liquide', montantDzd: 30000, montantUsdCents: 0, createdAt: 1, operationId: 'o' };
  const L = lignesCaisse({ encaissements: [enc], operations: [op] }, { depuis: '2026-12-01' });
  assert.deepEqual(soldes(ZERO, L), { liquide: 30000, baridimob: 0, usdt: 0 });
  // relancée : les dollars sortent à nouveau
  const L2 = lignesCaisse({ encaissements: [enc], operations: [{ ...op, statut: 'lance' }] }, { depuis: '2026-12-01' });
  assert.deepEqual(soldes(ZERO, L2), { liquide: 30000, baridimob: 0, usdt: -10000 });
  assert.deepEqual(alertesCaisses(soldes(ZERO, L2)), [{ caisse: 'usdt', code: 'negatif' }]);
});

test('ne modifie pas les documents sources', () => {
  const src = exemple();
  const avant = JSON.stringify(src);
  const L = lignesCaisse(src, { depuis: '2026-12-01' });
  livre(L, 'usdt', 0);
  soldes(ZERO, L);
  assert.equal(JSON.stringify(src), avant);
});
