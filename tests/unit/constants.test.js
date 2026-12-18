import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../../src/core/constants.js';

test('listes fermées du §7.1', () => {
  assert.deepEqual(C.EXECUTANTS, ['douaa', 'ryma', 'wissem', 'ali', 'dirigeant']);
  assert.deepEqual(C.LIBELLES_EXECUTANTS, { douaa: 'Douaa', ryma: 'Ryma', wissem: 'Wissem', ali: 'Ali', dirigeant: 'Dirigeant' });
  assert.deepEqual(C.STATUTS, ['en_attente', 'lance', 'verifie', 'probleme', 'termine']);
  assert.deepEqual(C.STATUTS_DETTE, ['en_attente', 'lance', 'verifie', 'termine']);
  assert.deepEqual(C.STATUTS_REALISES, ['lance', 'verifie', 'termine']);
  assert.deepEqual(C.CAISSES, ['liquide', 'baridimob', 'usdt']);
  assert.deepEqual(C.CAISSES_DZD, ['liquide', 'baridimob']);
  assert.equal(C.CATEGORIES.length, 10);
  assert.deepEqual(C.CATEGORIES_PAIE, ['salaire', 'acompte', 'prime', 'avance_salaire']);
  assert.deepEqual(C.PLATEFORMES, ['meta', 'tiktok', 'autre']);
  assert.deepEqual(C.TYPES_VENTE, ['studio', 'shooting', 'autre']);
  assert.deepEqual(C.ROLES, ['admin', 'equipe']);
  assert.deepEqual(C.LANGUES, ['fr', 'ar']);
});

test('cohérence entre listes', () => {
  for (const c of C.CATEGORIES_PAIE) assert.ok(C.CATEGORIES.includes(c));
  for (const s of C.STATUTS_DETTE) assert.ok(C.STATUTS.includes(s));
  assert.ok(!C.STATUTS_DETTE.includes('probleme'));
  assert.ok(!C.STATUTS_REALISES.includes('en_attente'));
  for (const c of C.CAISSES_DZD) assert.ok(C.CAISSES.includes(c));
  for (const k of Object.keys(C.LIBELLES_EXECUTANTS)) assert.ok(C.EXECUTANTS.includes(k));
  assert.equal(Object.keys(C.LIBELLES_EXECUTANTS).length, C.EXECUTANTS.length);
});

test('plafonds et taux', () => {
  assert.equal(C.MAX_DZD, 1_000_000_000);
  assert.equal(C.MAX_USD_CENTS, 100_000_000);
  assert.deepEqual(C.TAUX_LIMITES, { min: 100, max: 1000 });
  assert.deepEqual(C.TAUX_PLAUSIBLE, { min: 240, max: 265 });
});

test('DEFAUTS_REGLAGES', () => {
  const d = C.DEFAUTS_REGLAGES;
  assert.equal(d.tauxAchat, 255);
  assert.equal(d.tauxUsdt, 250);
  assert.equal(d.tauxVente, 357);
  assert.equal(d.margeMinDzdParUsd, 40);
  assert.equal(d.seuilAlertePub, 0.8);
  assert.equal(d.relanceEcartJours, 3);
  assert.equal(d.doublonMinutes, 15);
  assert.deepEqual(d.primes.bareme, [{ min: 130, primeDzd: 5000 }, { min: 200, primeDzd: 8000 },
    { min: 300, primeDzd: 12000 }, { min: 400, primeDzd: 15000 }]);
  assert.equal(d.primes.pctMin, 50);
  assert.equal(d.primes.pctMax, 80);
  assert.deepEqual(d.passation, { debut: '16:00', fin: '16:30' });
  assert.deepEqual(d.caisses, { depuis: null, liquideDzd: 0, baridimobDzd: 0, usdtCents: 0 });
  assert.equal(d.nomEntreprise, 'Hichem Sponsor');
});

test('fusionnerReglages(null/undefined/absurde) = défauts (copie)', () => {
  for (const v of [null, undefined, 5, 'x', [], NaN]) {
    const r = C.fusionnerReglages(v);
    assert.deepEqual(r, C.DEFAUTS_REGLAGES);
    assert.notEqual(r, C.DEFAUTS_REGLAGES);
    assert.notEqual(r.primes, C.DEFAUTS_REGLAGES.primes);
  }
});

test('fusionnerReglages : fusion profonde, le document l’emporte', () => {
  const r = C.fusionnerReglages({ tauxAchat: 260, passation: { fin: '17:00' }, caisses: { depuis: '2026-12-01', liquideDzd: 5000 }, extra: 1 });
  assert.equal(r.tauxAchat, 260);
  assert.equal(r.tauxUsdt, 250);
  assert.deepEqual(r.passation, { debut: '16:00', fin: '17:00' });
  assert.deepEqual(r.caisses, { depuis: '2026-12-01', liquideDzd: 5000, baridimobDzd: 0, usdtCents: 0 });
  assert.equal(r.extra, 1);
});

test('fusionnerReglages : primes.bareme remplacé en entier', () => {
  const r = C.fusionnerReglages({ primes: { bareme: [{ min: 50, primeDzd: 1000 }], pctMax: 90 } });
  assert.deepEqual(r.primes.bareme, [{ min: 50, primeDzd: 1000 }]);
  assert.equal(r.primes.pctMin, 50);
  assert.equal(r.primes.pctMax, 90);
});

test('fusionnerReglages : null/undefined du document ignorés, 0 conservé', () => {
  const r = C.fusionnerReglages({ tauxAchat: null, tauxUsdt: undefined, margeMinDzdParUsd: 0, relanceEcartJours: 0 });
  assert.equal(r.tauxAchat, 255);
  assert.equal(r.tauxUsdt, 250);
  assert.equal(r.margeMinDzdParUsd, 0);
  assert.equal(r.relanceEcartJours, 0);
});

test('fusionnerReglages ne modifie ni le document ni les défauts', () => {
  const avant = JSON.stringify(C.DEFAUTS_REGLAGES);
  const doc = { primes: { bareme: [{ min: 1, primeDzd: 2 }] }, caisses: { depuis: '2026-01-01' } };
  const copieDoc = JSON.stringify(doc);
  const r = C.fusionnerReglages(doc);
  r.primes.bareme.push({ min: 9, primeDzd: 9 });
  r.caisses.liquideDzd = 123;
  r.passation.debut = 'x';
  assert.equal(JSON.stringify(doc), copieDoc);
  assert.equal(JSON.stringify(C.DEFAUTS_REGLAGES), avant);
});

test('fusionnerReglages : __proto__ ne pollue pas', () => {
  const doc = JSON.parse('{"__proto__": {"pollue": true}}');
  C.fusionnerReglages(doc);
  assert.equal({}.pollue, undefined);
});

test('primes : mode Équipe par défaut, mode classique pré-réglé', () => {
  assert.deepEqual(C.MODES_PRIMES, ['equipe', 'classique']);
  const p = C.DEFAUTS_REGLAGES.primes;
  assert.equal(p.mode, 'equipe');
  assert.deepEqual(p.classique, {
    tarifTacheDzd: 1700,
    bareme: [{ min: 150000, primeDzd: 5000 }, { min: 250000, primeDzd: 8000 }, { min: 350000, primeDzd: 12000 }],
    encadrement: { actif: false, tarifTacheDzd: 0, bareme: [], objectifPrimeDzd: 0 },
  });
});

test('fusionnerReglages : mode et sous-objet classique fusionnés, barèmes remplacés en entier', () => {
  const r = C.fusionnerReglages({ primes: { mode: 'classique', classique: { bareme: [{ min: 100000, primeDzd: 3000 }], encadrement: { actif: true } } } });
  assert.equal(r.primes.mode, 'classique');
  assert.deepEqual(r.primes.bareme, C.DEFAUTS_REGLAGES.primes.bareme);
  assert.equal(r.primes.classique.tarifTacheDzd, 1700);
  assert.deepEqual(r.primes.classique.bareme, [{ min: 100000, primeDzd: 3000 }]);
  assert.deepEqual(r.primes.classique.encadrement, { actif: true, tarifTacheDzd: 0, bareme: [], objectifPrimeDzd: 0 });
  assert.equal(C.fusionnerReglages({}).primes.mode, 'equipe');
});
