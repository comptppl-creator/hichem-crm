import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { preparerImport, essayerImport, apercu, texteRapport, messageErreurImport } from '../../src/import/index.js';
import { nettoyer } from '../../src/import/nettoyer.js';
import { anciennesCaisses } from '../../src/import/ancien-calcul.js';
import { soldesClients } from '../../src/core/debts.js';
import { lignesCaisse, soldes } from '../../src/core/ledger.js';
import { ErreurMetier } from '../../src/core/erreurs.js';
import { arrondi } from '../../src/core/money.js';

const FIX = new URL('../fixtures/', import.meta.url);
const lire = (nom) => readFileSync(new URL(nom, FIX), 'utf8');
const NOW = Date.UTC(2026, 11, 17, 9);
const OPTS = { now: NOW, uid: 'uid_admin_test' };
const prep = (nom, o = {}) => preparerImport(lire(nom), { ...OPTS, nomFichier: nom, ...o });

const ANCIENS = ['ancien-a.json', 'ancien-b.json', 'backup_sponsor_manager_2026-12-17.json', 'hichem-sponsor-backup.json', 'ancien-e.json', 'ancien-f.json'];
const ATTENDU = { 'ancien-a.json': 'A', 'ancien-b.json': 'B', 'backup_sponsor_manager_2026-12-17.json': 'C', 'hichem-sponsor-backup.json': 'D', 'ancien-e.json': 'E', 'ancien-f.json': 'F', 'nouveau-n.json': 'N' };

/** Vérifie la forme de chaque document produit (contrat §3, règles Firestore). */
function verifierDocs(plan) {
  for (const [col, docs] of Object.entries(plan.collections)) {
    const ids = new Set();
    for (const d of docs) {
      assert.match(d.id, /^[A-Za-z0-9_-]{1,120}$/, `${col} id`);
      assert.ok(!ids.has(d.id), `${col} doublon ${d.id}`);
      ids.add(d.id);
      const json = JSON.stringify(d);
      assert.equal(/undefined|NaN|Infinity/.test(json) && !/"[^"]*(NaN|Infinity)[^"]*"/.test(json), false, `${col} ${d.id}`);
      assert.equal(/password|clientToken|paymentProof|base64/i.test(json), false, `${col} ${d.id} sensible`);
      if (col !== 'paieMois') assert.equal(d.source, 'import', `${col} ${d.id} source`);
      assert.equal(d.createdBy, OPTS.uid);
      assert.ok(Number.isSafeInteger(d.createdAt));
      for (const [k, v] of Object.entries(d)) {
        if (/Dzd$|UsdCents$|^usdCents$|^montant/.test(k) && typeof v !== 'string' && v !== null) assert.ok(Number.isSafeInteger(v), `${col} ${d.id}.${k} entier`);
      }
    }
  }
}

for (const nom of [...ANCIENS, 'nouveau-n.json']) {
  test(`fixture ${nom} : format ${ATTENDU[nom]}, plan complet et documents valides`, () => {
    const plan = prep(nom);
    assert.equal(plan.format, ATTENDU[nom]);
    assert.equal(plan.partiel, nom === 'ancien-f.json');
    assert.equal(plan.rapport.format, plan.format);
    assert.equal(plan.rapport.fichier, nom);
    assert.ok(plan.collections.clients.length > 0);
    for (const k of ['lu', 'aImporter', 'ignores', 'avertissements', 'doublonsClients', 'ecartsAnciens', 'caisses', 'nonRepris', 'totaux']) assert.ok(k in plan.rapport, k);
    for (const [col, l] of Object.entries(plan.collections)) assert.equal(plan.rapport.aImporter[col], l.length);
    assert.equal(plan.ouvertureCaisses.depuis, '2026-12-17');
    for (const k of ['liquideDzd', 'baridimobDzd', 'usdtCents']) assert.ok(Number.isSafeInteger(plan.ouvertureCaisses[k]));
    verifierDocs(plan);
  });
}

test('formats A-E du même jeu : mêmes documents (hors exclusions de A)', () => {
  const b = prep('ancien-b.json');
  for (const nom of ['backup_sponsor_manager_2026-12-17.json', 'hichem-sponsor-backup.json', 'ancien-e.json']) {
    assert.deepEqual(prep(nom).collections, b.collections, nom);
  }
});

test('« reconstruit les mêmes totaux que l\'ancien calcul » : dettes et caisses', () => {
  for (const nom of ['ancien-b.json', 'ancien-a.json']) {
    const plan = prep(nom);
    const { clients, operations, ventes, encaissements } = plan.collections;
    // 1. Dettes : le solde recalculé (§6.1) égale l'ancien `unpaid` arrondi, client par client
    const recalc = soldesClients(clients, operations, ventes, encaissements);
    for (const c of clients) assert.equal(recalc.get(c.id), c.soldeDzd, `${nom} ${c.id}`);
    const brut = JSON.parse(lire(nom));
    const totalAncien = brut.clients.filter((c) => c && typeof c.id === 'string' && /^[A-Za-z0-9_-]+$/.test(c.id) && !c.id.startsWith('demo_') && !c._deleted)
      .reduce((m, c) => m.set(c.id, c), new Map());
    const detteAncienne = [...totalAncien.values()].reduce((s, c) => s + Math.max(0, arrondi(Number(c.unpaid) || 0)), 0);
    if (nom === 'ancien-b.json') assert.equal(plan.rapport.totaux.detteTotaleDzd, detteAncienne);
    // 2. Caisses : l'ouverture = solde affiché par l'ancien CRM
    const anc = anciennesCaisses(nettoyer(brut, 'B').base);
    assert.deepEqual(plan.ouvertureCaisses, { depuis: '2026-12-17', liquideDzd: arrondi(anc.liquide), baridimobDzd: arrondi(anc.baridimob), usdtCents: arrondi(anc.usdt * 100) });
  }
  // 3. Contre-épreuve sur le jeu « propre » : les documents importés, comptés comme des lignes de
  //    caisse du nouveau CRM (§6.2), redonnent exactement les caisses de l'ancien calcul.
  const plan = prep('ancien-b.json');
  const commeApp = (l) => l.map((d) => ({ ...d, source: 'app' }));
  const c = plan.collections;
  const lignes = lignesCaisse({ encaissements: commeApp(c.encaissements), depenses: commeApp(c.depenses), achatsUsd: commeApp(c.achatsUsd), operations: commeApp(c.operations), mouvementsCaisse: [] }, { depuis: null });
  const nouveau = soldes({ liquide: 0, baridimob: 0, usdt: 0 }, lignes);
  assert.deepEqual(nouveau, { liquide: plan.ouvertureCaisses.liquideDzd, baridimob: plan.ouvertureCaisses.baridimobDzd, usdt: plan.ouvertureCaisses.usdtCents });
});

test('fixture A : exclusions attendues et données piégées écartées', () => {
  const plan = prep('ancien-a.json');
  const ign = plan.rapport.ignores.map((i) => `${i.raison}:${i.id}`);
  for (const attendu of ['demo:demo_client_1', 'supprime:client_del', 'id_dangereux:client<script>', 'sans_id:', 'doublon_id:client_aa04',
    'demo:demo_txn_1', 'suppression_en_attente:pay_supprime', 'todo_validee:todo_valide', 'montant_invalide:pay_neg',
    'montant_invalide:pay_nan', 'frais_paie_lie:exp_pay_payment-1765400000000-ab12', 'paie_planifiee:payment-1765600000000-ef56']) {
    assert.ok(ign.includes(attendu), attendu);
  }
  const ids = new Set(Object.values(plan.collections).flat().map((d) => d.id));
  for (const exclu of ['demo_client_1', 'client_del', 'pay_supprime', 'todo_valide', 'tx-emp-1765000000000-0']) assert.ok(!ids.has(exclu), exclu);
  // le doublon le plus récent est gardé
  assert.equal(plan.collections.clients.find((c) => c.id === 'client_aa04').nom, 'Boulangerie Lune');
  // client disparu → créé ; date illisible corrigée ; taux impossible signalé
  const codes = plan.rapport.avertissements.map((a) => `${a.code}:${a.id}`);
  assert.ok(codes.includes('client_cree:tx_orphelin'));
  assert.ok(codes.includes('date_invalide_corrigee:tx_orphelin'));
  assert.ok(codes.includes('taux_impossible:tx_sansnom'));
  assert.equal(codes.filter((x) => x === 'date_invalide_corrigee:tx_orphelin').length, 1);
  // doublon de client proposé, jamais fusionné
  assert.ok(plan.rapport.doublonsClients.some((d) => d.ids.includes('client_aa05')));
  assert.ok(plan.collections.clients.some((c) => c.id === 'client_aa05'));
});

test('demandes en ligne (clientRequests) : comptées dans nonRepris, jamais importées ni affichées', () => {
  const plan = prep('ancien-a.json');
  assert.equal(plan.rapport.nonRepris.clientRequests, 1);
  assert.equal(JSON.stringify(plan.collections).includes('REQ-'), false);
  assert.equal(texteRapport(plan).includes('clientRequests'), false);
  assert.equal(apercu(plan).some((l) => /demande/i.test(l.libelle)), false);
});

test('écarts de dette (information) : ancien unpaid ≠ ancienne formule', () => {
  const plan = prep('ancien-b.json');
  const e = Object.fromEntries(plan.rapport.ecartsAnciens.map((x) => [x.clientId, x]));
  assert.deepEqual(e.client_aa03, { clientId: 'client_aa03', nom: 'Studio Orchidée', unpaid: 12000, recalcule: 4000 });
  assert.deepEqual(e.client_aa04, { clientId: 'client_aa04', nom: 'Boulangerie Lune', unpaid: 0, recalcule: -5000 });
  assert.equal(e.client_aa01, undefined);
  assert.equal(e.client_aa02, undefined);
});

test('relance idempotente : deux préparations → mêmes ids et mêmes documents (hors updatedAt)', () => {
  const p1 = prep('ancien-a.json');
  const p2 = preparerImport(lire('ancien-a.json'), { ...OPTS, now: NOW + 3600000, nomFichier: 'ancien-a.json', importExistant: true });
  const sans = (plan) => Object.fromEntries(Object.entries(plan.collections).map(([k, l]) => [k, l.map(({ updatedAt, termineLe, ...r }) => r)]));
  assert.deepEqual(sans(p1), sans(p2));
  assert.equal(p1.remplacerCaissesParDefaut, true);
  assert.equal(p2.remplacerCaissesParDefaut, false);
});

test('fichier partiel (F) : ne remplace pas les caisses par défaut, aperçu le signale', () => {
  const plan = prep('ancien-f.json');
  assert.equal(plan.remplacerCaissesParDefaut, false);
  assert.ok(apercu(plan).some((l) => l.cle === 'partiel' && /partiel/i.test(l.libelle)));
});

test('format N : restauration (source import, compte restaurant, caisses au jour de restauration)', () => {
  const plan = prep('nouveau-n.json');
  assert.equal(plan.collections.operations[0].enregistrePar, OPTS.uid);
  assert.equal(plan.collections.operations[0].statut, 'verifie');
  assert.deepEqual(plan.ouvertureCaisses, { depuis: '2026-12-17', liquideDzd: 20000, baridimobDzd: 0, usdtCents: -10000 });
  assert.equal(plan.reglages.tauxAchat, 260);
  assert.equal('caisses' in plan.reglages, false);
  assert.equal(plan.rapport.nonRepris.users, 1);
  assert.equal(plan.rapport.nonRepris.journal, 1);
  assert.equal(plan.rapport.nonRepris.reclamations_resolues, 1);
  assert.ok(plan.rapport.ignores.some((i) => i.raison === 'id_dangereux'));
  assert.deepEqual(plan.rapport.totaux, { detteTotaleDzd: 20000, avancesTotalesDzd: 0, nbClientsEnDette: 1 });
});

test('fichiers corrompus : erreur métier avec message français, jamais de plantage', () => {
  const cas = [
    ['corrompu-tronque.json', 'import_format_inconnu', /incomplet/],
    ['corrompu-pas-json.json', 'import_format_inconnu', /abîmé/],
    ['corrompu-vide.json', 'import_vide', /vide/],
    ['corrompu-inconnu.json', 'import_format_inconnu', /reconnue/],
    ['corrompu-sans-donnees.json', 'import_vide', /ni liste/],
  ];
  for (const [nom, code, re] of cas) {
    assert.throws(() => prep(nom), (e) => e instanceof ErreurMetier && e.code === code && re.test(messageErreurImport(e)), nom);
    const r = essayerImport(lire(nom), OPTS);
    assert.equal(r.ok, false);
    assert.equal(r.erreur.code, code);
    assert.match(r.erreur.message, re);
  }
});

test('types faux, montants négatifs, NaN, dates invalides : importé avec rapport', () => {
  const plan = prep('corrompu-types-faux.json');
  verifierDocs(plan);
  const codes = new Set(plan.rapport.avertissements.map((a) => a.code));
  for (const c of ['collection_illisible', 'date_invalide_corrigee', 'montant_invalide', 'taux_impossible', 'achat_total_corrige']) assert.ok(codes.has(c), c);
  assert.ok(plan.rapport.ignores.some((i) => i.id === 'exp_neg' && i.raison === 'montant_invalide'));
  assert.ok(plan.collections.clients.some((c) => c.id === '12345'));
  for (const a of plan.collections.achatsUsd) assert.ok(a.taux > 0 && a.taux <= 1000);
  assert.ok(Math.abs(plan.ouvertureCaisses.liquideDzd) < 1e9);
});

test('entrées invalides : texte absent, binaire, BOM, tout écarté', () => {
  assert.throws(() => preparerImport(null, OPTS), (e) => e.code === 'import_vide');
  assert.throws(() => preparerImport('{}', { now: NOW }), (e) => e.code === 'requis');
  assert.throws(() => preparerImport('{}', { uid: 'x' }), (e) => e.code === 'requis');
  const bom = '\uFEFF' + JSON.stringify({ clients: [{ id: 'c1', name: 'A' }] });
  assert.equal(preparerImport(bom, OPTS).format, 'B');
  const bin = new TextEncoder().encode(JSON.stringify({ clients: [{ id: 'c1', name: 'A' }] }));
  assert.equal(preparerImport(bin, OPTS).collections.clients.length, 1);
  assert.throws(() => preparerImport(JSON.stringify({ clients: [{ id: 'demo_client_1' }], transactions: [] }), OPTS),
    (e) => e.code === 'import_vide' && /écartés/.test(e.details.message));
});

test('très gros fichier (20 000 clients, 40 000 ventes) : préparé sans erreur, soldes alignés', () => {
  const clients = [];
  const transactions = [];
  const payments = [];
  for (let i = 0; i < 20000; i++) {
    clients.push({ id: `client_${i}`, name: `Client ${i}`, phone: `0555${String(i).padStart(6, '0')}`, unpaid: (i % 7) * 1000 });
    transactions.push({ id: `tx_${i}_a`, clientId: `client_${i}`, priceDzd: 5000, amount: 20, paid: i % 2 === 0, paidAccount: 'liquide', date: '2026-12-01', createdAt: NOW - 86400000 - i });
    transactions.push({ id: `tx_${i}_b`, clientId: `client_${i}`, priceDzd: 3000, amount: 10, paid: false, status: 'problem', date: '2026-12-02' });
    payments.push({ id: `pay_${i}`, clientId: `client_${i}`, amount: 1000, method: i % 3 ? 'Cash' : 'CCP', date: '2026-12-03' });
  }
  const texte = JSON.stringify({ clients, transactions, payments, activityLog: new Array(500).fill({ action: 'x'.repeat(100) }) });
  const t0 = Date.now();
  const plan = preparerImport(texte, OPTS);
  assert.ok(Date.now() - t0 < 30000);
  assert.equal(plan.collections.clients.length, 20000);
  assert.equal(plan.collections.operations.length, 40000);
  const s = soldesClients(plan.collections.clients, plan.collections.operations, plan.collections.ventes, plan.collections.encaissements);
  for (const c of plan.collections.clients) assert.equal(s.get(c.id), c.soldeDzd);
});

test('aperçu : lignes lisibles en français', () => {
  const plan = prep('ancien-b.json');
  const l = apercu(plan);
  const lib = Object.fromEntries(l.map((x) => [x.cle, x.libelle]));
  assert.equal(lib.clients, '5 clients');
  assert.equal(lib.operations, '8 sponsorings');
  assert.match(lib.detteTotale, /^Reste à encaisser : /);
  assert.match(lib.caisses, /USDT/);
  assert.match(lib.ecartsAnciens, /écart de dette/);
  const t = texteRapport(plan);
  assert.match(t, /Format : B/);
  assert.match(t, /Écartés/);
});

test('sauvegarde du nouveau CRM : les six collections des lots comptent (fichier qui n’a qu’elles : pas « vide »)', () => {
  const problemes = [{ id: 'pb_1', titre: 'Panne' }];
  const texte = JSON.stringify({ format: 'hichem-crm', version: 1, collections: { clients: [], problemes } });
  const plan = preparerImport(texte, { now: Date.UTC(2027, 0, 2), uid: 'u1' });
  assert.deepEqual(plan.lots, { problemes });
  assert.equal(plan.rapport.nonRepris.problemes, undefined);
});
