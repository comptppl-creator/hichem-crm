import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { preparerImport } from '../../src/import/index.js';
import { ecrireImport, rapportTronque, reglagesAEcrire, TAILLE_LOT } from '../../src/import/ecrire.js';
import { ErreurMetier } from '../../src/core/erreurs.js';
import { soldesClients } from '../../src/core/debts.js';

const FIX = new URL('../fixtures/', import.meta.url);
const NOW = Date.UTC(2026, 11, 17, 9);
const UID = 'uid_admin_test';
const plan = (nom = 'ancien-a.json', o = {}) => preparerImport(readFileSync(new URL(nom, FIX), 'utf8'), { now: NOW, uid: UID, nomFichier: nom, ...o });

/** Faux Firestore en mémoire (mêmes signatures que les dépendances de ecrire.js). */
function fauxDepot({ echecAuLot = -1, reglages = null } = {}) {
  const store = new Map();
  const appels = [];
  let lots = 0;
  let n = 0;
  if (reglages) store.set('settings/general', reglages);
  const deps = {
    uid: () => UID,
    now: () => NOW + 1000,
    nouvelId: (p) => `${p}_${String(++n).padStart(16, '0')}`,
    async lireReglages() { return store.get('settings/general') ?? null; },
    async ecrireReglages(doc) { appels.push('settings'); store.set('settings/general', structuredClone(doc)); },
    async ecrireLot(col, docs) {
      if (lots === echecAuLot) { lots++; throw new ErreurMetier('hors_ligne'); }
      lots++;
      assert.ok(docs.length <= TAILLE_LOT);
      appels.push(`${col}:${docs.length}`);
      for (const d of docs) store.set(`${col}/${d.id}`, structuredClone(d));
    },
    async creerImport(data, id) { appels.push('imports.create'); store.set(`imports/${id}`, { ...data }); return id; },
    async majImport(id, patch) { appels.push(`imports.update:${patch.etat}`); Object.assign(store.get(`imports/${id}`), patch); },
    recalculs: 0,
    async recalculerSoldesClients() { deps.recalculs++; appels.push('recalcul'); return { corriges: 0 }; },
  };
  return { store, appels, deps };
}

test('ordre d\'écriture §10.7, rapport, recalcul des soldes à la fin', async () => {
  const { store, appels, deps } = fauxDepot();
  const p = plan();
  const prog = [];
  const r = await ecrireImport(p, { onProgression: (f, t) => prog.push([f, t]) }, deps);
  assert.match(r.idImport, /^imp_/);
  const cols = appels.filter((a) => a.includes(':') && !a.startsWith('imports')).map((a) => a.split(':')[0]);
  const ordre = ['employes', 'contratsPaie', 'clients', 'offres', 'comptesPub', 'pixels', 'operations', 'encaissements', 'ventes', 'depenses', 'achatsUsd', 'chargesFixes', 'absences', 'avancesSalaire', 'tachesPerf'];
  assert.deepEqual(cols, ordre.filter((c) => p.collections[c]?.length));
  assert.equal(appels[0], 'imports.create');
  assert.equal(appels[1], 'settings');
  assert.deepEqual(appels.slice(-2), ['recalcul', 'imports.update:termine']);
  const total = 1 + Object.values(p.collections).reduce((s, l) => s + l.length, 0);
  assert.deepEqual(prog.at(-1), [total, total]);
  assert.equal(store.get(`imports/${r.idImport}`).etat, 'termine');
  assert.equal(store.get(`imports/${r.idImport}`).format, 'A');
  assert.equal(r.avertissement, null);
});

test('caisses : remplacées au premier import, gardées si remplacerCaisses=false', async () => {
  const existant = { tauxAchat: 255, tauxUsdt: 250, tauxVente: 357, caisses: { depuis: '2026-01-01', liquideDzd: 1, baridimobDzd: 2, usdtCents: 3 } };
  const a = fauxDepot({ reglages: existant });
  await ecrireImport(plan(), {}, a.deps);
  assert.deepEqual(a.store.get('settings/general').caisses, plan().ouvertureCaisses);
  const b = fauxDepot({ reglages: existant });
  await ecrireImport(plan(), { remplacerCaisses: false }, b.deps);
  assert.deepEqual(b.store.get('settings/general').caisses, existant.caisses);
  // second import (importExistant) : par défaut on garde
  const c = fauxDepot({ reglages: existant });
  await ecrireImport(plan('ancien-a.json', { importExistant: true }), {}, c.deps);
  assert.deepEqual(c.store.get('settings/general').caisses, existant.caisses);
  // pas de réglages du tout : caisses posées quoi qu'il arrive (les règles l'exigent)
  const d = fauxDepot();
  await ecrireImport(plan('ancien-a.json', { importExistant: true }), {}, d.deps);
  assert.deepEqual(d.store.get('settings/general').caisses, plan().ouvertureCaisses);
});

test('réglages écrits : taux et barème repris, document complet', () => {
  const p = plan('ancien-b.json');
  const doc = reglagesAEcrire(null, p, true, { uid: UID, now: NOW });
  assert.equal(doc.tauxAchat, 250);
  assert.equal(doc.tauxVente, 357);
  assert.equal(doc.tauxUsdt, 250);
  assert.deepEqual(doc.primes.bareme, [{ min: 100, primeDzd: 4000 }, { min: 200, primeDzd: 7000 }]);
  assert.equal(doc.primes.pctMin, 40);
  assert.equal(doc.nomEntreprise, 'Hichem Sponsor');
  assert.equal(doc.updatedBy, UID);
});

test('relance de l\'import idempotente : même contenu après deux écritures', async () => {
  const { store, deps } = fauxDepot();
  await ecrireImport(plan(), {}, deps);
  const avant = new Map([...store].filter(([k]) => !k.startsWith('imports/')).map(([k, v]) => [k, { ...v, updatedAt: 0 }]));
  await ecrireImport(preparerImport(readFileSync(new URL('ancien-a.json', FIX), 'utf8'), { now: NOW + 86400000, uid: UID, importExistant: true }), {}, deps);
  const apres = new Map([...store].filter(([k]) => !k.startsWith('imports/')).map(([k, v]) => [k, { ...v, updatedAt: 0 }]));
  assert.equal(apres.size, avant.size);
  for (const [k, v] of avant) {
    if (k === 'settings/general') continue;
    const { termineLe: _a, ...x } = v;
    const { termineLe: _b, ...y } = apres.get(k);
    assert.deepEqual(y, x, k);
  }
  // les soldes recalculés depuis le dépôt restent ceux de l'ancien CRM
  const docs = (col) => [...store].filter(([k]) => k.startsWith(col + '/')).map(([, v]) => v);
  const s = soldesClients(docs('clients'), docs('operations'), docs('ventes'), docs('encaissements'));
  for (const c of docs('clients')) assert.equal(s.get(c.id), c.soldeDzd, c.id);
  assert.equal(deps.recalculs, 2);
});

test('échec d\'un lot : arrêt, imports.etat = erreur, erreur métier remontée', async () => {
  const { store, appels, deps } = fauxDepot({ echecAuLot: 2 });
  await assert.rejects(ecrireImport(plan(), {}, deps), (e) => e instanceof ErreurMetier && e.code === 'hors_ligne');
  const imp = [...store].find(([k]) => k.startsWith('imports/'))[1];
  assert.equal(imp.etat, 'erreur');
  assert.equal(imp.erreur.code, 'hors_ligne');
  assert.ok(!appels.includes('recalcul'));
  // relancer après une erreur est sans risque
  deps.ecrireLot = fauxDepot().deps.ecrireLot;
  await assert.doesNotReject(ecrireImport(plan(), {}, deps));
});

test('recalcul indisponible ou en échec : import terminé avec avertissement', async () => {
  const a = fauxDepot();
  a.deps.recalculerSoldesClients = null;
  const r = await ecrireImport(plan(), {}, a.deps);
  assert.match(r.avertissement, /Réglages/);
  const b = fauxDepot();
  b.deps.recalculerSoldesClients = async () => { throw new ErreurMetier('refuse'); };
  const r2 = await ecrireImport(plan(), {}, b.deps);
  assert.deepEqual(r2.recalcul, { erreur: 'refuse' });
});

test('plan absent ou invalide : erreur claire, rien d\'écrit', async () => {
  const { appels, deps } = fauxDepot();
  await assert.rejects(ecrireImport(null, {}, deps), (e) => e.code === 'import_vide');
  await assert.rejects(ecrireImport({}, {}, deps), (e) => e.code === 'import_vide');
  assert.equal(appels.length, 0);
});

test('lots de 400 au plus', async () => {
  const clients = Array.from({ length: 1001 }, (_, i) => ({ id: `client_${i}`, name: `C ${i}`, unpaid: 0 }));
  const p = preparerImport(JSON.stringify({ clients }), { now: NOW, uid: UID });
  const { appels, deps } = fauxDepot();
  await ecrireImport(p, {}, deps);
  assert.deepEqual(appels.filter((a) => a.startsWith('clients:')), ['clients:400', 'clients:400', 'clients:201']);
});

test('rapport tronqué à 200 éléments par liste', () => {
  const r = rapportTronque({ ignores: Array.from({ length: 450 }, (_, i) => ({ collection: 'c', id: String(i), raison: 'demo' })), avertissements: [], totaux: {} });
  assert.equal(r.ignores.length, 200);
  assert.equal(r.totauxListes.ignores, 450);
  assert.deepEqual(r.doublonsClients, []);
});
