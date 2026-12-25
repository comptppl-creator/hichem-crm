import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import {
  validerClient, validerOperation, validerEncaissement, validerVente, validerDepense, validerAchatUsd,
  validerMouvementCaisse, validerTransition, validerService, validerReclamation, validerReglages,
  validerUtilisateur,
} from '../../src/core/validation.js';
import { CODES } from '../../src/core/erreurs.js';
import { DEFAUTS_REGLAGES, MAX_DZD, MAX_USD_CENTS } from '../../src/core/constants.js';
import { msDe } from '../../src/core/dates.js';

const codes = (r, champ) => r.erreurs.filter((e) => e.champ === champ).map((e) => e.code);
const OK = { ok: true, erreurs: [] };

function verifierForme(r) {
  assert.equal(typeof r.ok, 'boolean');
  assert.ok(Array.isArray(r.erreurs));
  assert.equal(r.ok, r.erreurs.length === 0);
  for (const e of r.erreurs) {
    assert.equal(typeof e.champ, 'string');
    assert.ok(CODES.includes(e.code), `code hors liste : ${e.code}`);
  }
  return r;
}

// ---------- client ----------
test('validerClient : valide / minimal', () => {
  assert.deepEqual(validerClient({ nom: 'Ali' }), OK);
  assert.deepEqual(validerClient({ nom: 'Ali', telephone: '0555', instagram: 'ali', creditMaxDzd: 0 }), OK);
  assert.deepEqual(validerClient({ nom: 'Ali', creditMaxDzd: null }), OK);
  assert.deepEqual(validerClient({ nom: 'x'.repeat(80), telephone: 'x'.repeat(30), instagram: 'x'.repeat(60) }), OK);
});

test('validerClient : erreurs', () => {
  for (const nom of [undefined, null, '', '   ']) assert.deepEqual(codes(validerClient({ nom }), 'nom'), ['requis']);
  assert.deepEqual(codes(validerClient({ nom: 'x'.repeat(81) }), 'nom'), ['trop_long']);
  assert.deepEqual(codes(validerClient({ nom: 'a', telephone: 'x'.repeat(31) }), 'telephone'), ['trop_long']);
  assert.deepEqual(codes(validerClient({ nom: 'a', instagram: 'x'.repeat(61) }), 'instagram'), ['trop_long']);
  assert.deepEqual(codes(validerClient({ nom: 'a', creditMaxDzd: -1 }), 'creditMaxDzd'), ['positif_attendu']);
  assert.deepEqual(codes(validerClient({ nom: 'a', creditMaxDzd: NaN }), 'creditMaxDzd'), ['montant_invalide']);
  assert.deepEqual(codes(validerClient({ nom: 'a', creditMaxDzd: 1.5 }), 'creditMaxDzd'), ['montant_invalide']);
  assert.deepEqual(codes(validerClient({ nom: 'a', creditMaxDzd: '500' }), 'creditMaxDzd'), ['montant_invalide']);
  assert.deepEqual(codes(validerClient({ nom: 'a', creditMaxDzd: MAX_DZD + 1 }), 'creditMaxDzd'), ['trop_grand']);
  assert.deepEqual(codes(validerClient({ nom: 42 }), 'nom'), ['valeur_inconnue']);
});

test('entrées absurdes : jamais d’exception, toujours { ok:false }', () => {
  const fns = [validerClient, validerOperation, validerEncaissement, validerVente, validerDepense, validerAchatUsd,
    validerMouvementCaisse, validerService, validerReclamation, validerUtilisateur];
  for (const f of fns) {
    for (const v of [null, undefined, 0, 'x', NaN, [], {}, 42, true]) {
      const r = verifierForme(f(v, {}));
      if (f !== validerService) assert.equal(r.ok, false, `${f.name}(${String(v)})`);
    }
  }
  // service vide : membre requis
  assert.equal(validerService({}).ok, false);
  // réglages vides = patch vide valide
  assert.deepEqual(validerReglages({}), OK);
  assert.deepEqual(validerReglages(null), OK);
});

// ---------- opération ----------
const today = '2026-12-17';
const now = msDe('2026-12-17', '14:00');
const ctxOp = { today, now, depuis: '2026-12-01' };
const opOk = () => ({
  clientId: 'cli_1', libelle: 'Pack 100 $', plateforme: 'meta', prixDzd: 30000, budgetUsdCents: 10000,
  tauxAchat: 255, dureeJours: 7, executePar: 'douaa', lanceMaintenant: false,
});

test('validerOperation : valide (en attente, lancée, avec paiement)', () => {
  assert.deepEqual(validerOperation(opOk(), ctxOp), OK);
  assert.deepEqual(validerOperation({ ...opOk(), prixDzd: 0, budgetUsdCents: 0 }, ctxOp), OK);
  assert.deepEqual(validerOperation({ ...opOk(), lanceMaintenant: true, dateExecution: now - 60_000 }, ctxOp), OK);
  assert.deepEqual(validerOperation({ ...opOk(), paiement: { caisse: 'liquide', montantDzd: 30000, montantUsdCents: 0 } }, ctxOp), OK);
  assert.deepEqual(validerOperation({ ...opOk(), paiement: { caisse: 'usdt', montantDzd: 30000, montantUsdCents: 12000 } }, ctxOp), OK);
  assert.deepEqual(validerOperation({ ...opOk(), tauxAchat: 252.5 }, ctxOp), OK);
});

test('validerOperation : executePar (pas de défaut)', () => {
  for (const v of [undefined, null, '', '  ']) {
    const o = { ...opOk(), executePar: v };
    assert.deepEqual(codes(validerOperation(o, ctxOp), 'executePar'), ['executant_requis'], String(v));
  }
  assert.deepEqual(codes(validerOperation({ ...opOk(), executePar: 'bob' }, ctxOp), 'executePar'), ['valeur_inconnue']);
  assert.deepEqual(codes(validerOperation({ ...opOk(), executePar: 'inconnu' }, ctxOp), 'executePar'), ['valeur_inconnue']);
  assert.deepEqual(codes(validerOperation({ ...opOk(), executePar: 'Douaa' }, ctxOp), 'executePar'), ['valeur_inconnue']);
  for (const m of ['douaa', 'ryma', 'wissem', 'ali', 'dirigeant'])
    assert.equal(validerOperation({ ...opOk(), executePar: m }, ctxOp).ok, true, m);
});

test('validerOperation : champs obligatoires et montants', () => {
  const sans = (k) => { const o = opOk(); delete o[k]; return validerOperation(o, ctxOp); };
  assert.deepEqual(codes(sans('clientId'), 'clientId'), ['requis']);
  assert.deepEqual(codes(sans('libelle'), 'libelle'), ['requis']);
  assert.deepEqual(codes(sans('plateforme'), 'plateforme'), ['requis']);
  assert.deepEqual(codes(sans('prixDzd'), 'prixDzd'), ['requis']);
  assert.deepEqual(codes(sans('budgetUsdCents'), 'budgetUsdCents'), ['requis']);
  assert.deepEqual(codes(sans('tauxAchat'), 'tauxAchat'), ['requis']);
  assert.deepEqual(codes(sans('dureeJours'), 'dureeJours'), ['requis']);
  const v = (patch, champ) => codes(validerOperation({ ...opOk(), ...patch }, ctxOp), champ);
  assert.deepEqual(v({ plateforme: 'fb' }, 'plateforme'), ['valeur_inconnue']);
  assert.deepEqual(v({ libelle: 'x'.repeat(81) }, 'libelle'), ['trop_long']);
  assert.deepEqual(v({ note: 'x'.repeat(501) }, 'note'), ['trop_long']);
  assert.deepEqual(v({ prixDzd: -1 }, 'prixDzd'), ['positif_attendu']);
  assert.deepEqual(v({ prixDzd: NaN }, 'prixDzd'), ['montant_invalide']);
  assert.deepEqual(v({ prixDzd: 10.5 }, 'prixDzd'), ['montant_invalide']);
  assert.deepEqual(v({ prixDzd: Infinity }, 'prixDzd'), ['montant_invalide']);
  assert.deepEqual(v({ prixDzd: '30000' }, 'prixDzd'), ['montant_invalide']);
  assert.deepEqual(v({ prixDzd: MAX_DZD }, 'prixDzd'), []);
  assert.deepEqual(v({ prixDzd: MAX_DZD + 1 }, 'prixDzd'), ['trop_grand']);
  assert.deepEqual(v({ prixDzd: Number.MAX_SAFE_INTEGER * 2 }, 'prixDzd'), ['trop_grand']);
  assert.deepEqual(v({ budgetUsdCents: MAX_USD_CENTS + 1 }, 'budgetUsdCents'), ['trop_grand']);
  assert.deepEqual(v({ budgetUsdCents: -5 }, 'budgetUsdCents'), ['positif_attendu']);
  assert.deepEqual(v({ prixDzd: null }, 'prixDzd'), ['requis']);
  assert.deepEqual(v({ prixDzd: '' }, 'prixDzd'), ['requis']);
});

test('validerOperation : taux dans TAUX_LIMITES', () => {
  const v = (t) => codes(validerOperation({ ...opOk(), tauxAchat: t }, ctxOp), 'tauxAchat');
  assert.deepEqual(v(100), []);
  assert.deepEqual(v(1000), []);
  assert.deepEqual(v(99.99), ['taux_invalide']);
  assert.deepEqual(v(1000.01), ['taux_invalide']);
  assert.deepEqual(v(0), ['taux_invalide']);
  assert.deepEqual(v(-250), ['taux_invalide']);
  assert.deepEqual(v(NaN), ['taux_invalide']);
  assert.deepEqual(v(Infinity), ['taux_invalide']);
  assert.deepEqual(v('255'), ['taux_invalide']);
  assert.deepEqual(v(255.123), ['taux_invalide']);   // plus de 2 décimales
  assert.deepEqual(v(null), ['requis']);
});

test('validerOperation : dureeJours 1–365', () => {
  const v = (d) => codes(validerOperation({ ...opOk(), dureeJours: d }, ctxOp), 'dureeJours');
  assert.deepEqual(v(1), []);
  assert.deepEqual(v(365), []);
  assert.deepEqual(v(0), ['positif_attendu']);
  assert.deepEqual(v(-3), ['positif_attendu']);
  assert.deepEqual(v(366), ['trop_grand']);
  assert.deepEqual(v(7.5), ['entier_attendu']);
  assert.deepEqual(v(NaN), ['entier_attendu']);
  assert.deepEqual(v('7'), ['entier_attendu']);
  assert.deepEqual(v(null), ['requis']);
});

test('validerOperation : lancement immédiat', () => {
  const v = (patch) => codes(validerOperation({ ...opOk(), lanceMaintenant: true, ...patch }, ctxOp), 'dateExecution');
  assert.deepEqual(v({}), ['date_execution_requise']);
  assert.deepEqual(v({ dateExecution: null }), ['date_execution_requise']);
  assert.deepEqual(v({ dateExecution: now }), []);
  assert.deepEqual(v({ dateExecution: now + 5 * 60_000 }), []);
  assert.deepEqual(v({ dateExecution: now + 5 * 60_000 + 1 }), ['date_future']);
  assert.deepEqual(v({ dateExecution: now + 86_400_000 }), ['date_future']);
  assert.deepEqual(v({ dateExecution: msDe('2026-12-01', '00:00') }), []);
  assert.deepEqual(v({ dateExecution: msDe('2026-12-01', '00:00') - 1 }), ['date_verrouillee']);
  assert.deepEqual(v({ dateExecution: msDe('2026-01-01') }), ['date_verrouillee']);
  assert.deepEqual(v({ dateExecution: NaN }), ['date_invalide']);
  assert.deepEqual(v({ dateExecution: 'hier' }), ['date_invalide']);
  assert.deepEqual(v({ dateExecution: Infinity }), ['date_invalide']);
  // sans lancement, dateExecution n'est pas contrôlée
  assert.deepEqual(codes(validerOperation({ ...opOk(), dateExecution: NaN }, ctxOp), 'dateExecution'), []);
  // sans verrou (depuis null), pas de date_verrouillee
  assert.equal(validerOperation({ ...opOk(), lanceMaintenant: true, dateExecution: msDe('2020-01-01') }, { now, depuis: null }).ok, true);
});

test('validerOperation : paiement validé comme un encaissement', () => {
  const v = (p) => validerOperation({ ...opOk(), paiement: p }, ctxOp);
  assert.deepEqual(codes(v({ caisse: 'x', montantDzd: 10 }), 'paiement.caisse'), ['valeur_inconnue']);
  assert.deepEqual(codes(v({ montantDzd: 10 }), 'paiement.caisse'), ['requis']);
  assert.deepEqual(codes(v({ caisse: 'liquide', montantDzd: 0 }), 'paiement.montantDzd'), ['positif_attendu']);
  assert.deepEqual(codes(v({ caisse: 'liquide', montantDzd: NaN }), 'paiement.montantDzd'), ['montant_invalide']);
  assert.deepEqual(codes(v({ caisse: 'usdt', montantDzd: 100 }), 'paiement.montantUsdCents'), ['requis']);
  assert.deepEqual(codes(v({ caisse: 'usdt', montantDzd: 100, montantUsdCents: 0 }), 'paiement.montantUsdCents'), ['positif_attendu']);
  assert.deepEqual(codes(v({ caisse: 'liquide', montantDzd: 100, montantUsdCents: 50 }), 'paiement.montantUsdCents'), ['montant_invalide']);
  assert.deepEqual(codes(v('oui'), 'paiement'), ['valeur_inconnue']);
  assert.equal(validerOperation({ ...opOk(), paiement: null }, ctxOp).ok, true);
});

// ---------- encaissement ----------
const encOk = () => ({ clientId: 'c', date: '2026-12-17', caisse: 'liquide', montantDzd: 5000, montantUsdCents: 0 });

test('validerEncaissement', () => {
  const ctx = { depuis: '2026-12-01' };
  assert.deepEqual(validerEncaissement(encOk(), ctx), OK);
  assert.deepEqual(validerEncaissement({ ...encOk(), caisse: 'usdt', montantUsdCents: 2000 }, ctx), OK);
  assert.deepEqual(validerEncaissement({ ...encOk(), date: '2026-12-01' }, ctx), OK);
  assert.deepEqual(validerEncaissement({ ...encOk(), date: '2026-11-30' }, ctx).erreurs, [{ champ: 'date', code: 'date_verrouillee' }]);
  assert.deepEqual(validerEncaissement({ ...encOk(), date: '2026-02-30' }, ctx).erreurs, [{ champ: 'date', code: 'date_invalide' }]);
  assert.deepEqual(codes(validerEncaissement({ ...encOk(), date: '' }, ctx), 'date'), ['requis']);
  assert.deepEqual(codes(validerEncaissement({ ...encOk(), clientId: '' }, ctx), 'clientId'), ['requis']);
  assert.deepEqual(codes(validerEncaissement({ ...encOk(), caisse: 'cash' }, ctx), 'caisse'), ['valeur_inconnue']);
  for (const m of [0, -5]) assert.deepEqual(codes(validerEncaissement({ ...encOk(), montantDzd: m }, ctx), 'montantDzd'), ['positif_attendu']);
  assert.deepEqual(codes(validerEncaissement({ ...encOk(), montantDzd: 0.1 + 0.2 }, ctx), 'montantDzd'), ['montant_invalide']);
  assert.deepEqual(codes(validerEncaissement({ ...encOk(), montantDzd: NaN }, ctx), 'montantDzd'), ['montant_invalide']);
  assert.deepEqual(codes(validerEncaissement({ ...encOk(), montantDzd: undefined }, ctx), 'montantDzd'), ['requis']);
  assert.deepEqual(codes(validerEncaissement({ ...encOk(), montantDzd: MAX_DZD + 1 }, ctx), 'montantDzd'), ['trop_grand']);
  assert.deepEqual(codes(validerEncaissement({ ...encOk(), caisse: 'usdt' }, ctx), 'montantUsdCents'), ['positif_attendu']);
  assert.deepEqual(codes(validerEncaissement({ ...encOk(), caisse: 'usdt', montantUsdCents: null }, ctx), 'montantUsdCents'), ['requis']);
  assert.deepEqual(codes(validerEncaissement({ ...encOk(), caisse: 'usdt', montantUsdCents: MAX_USD_CENTS + 1 }, ctx), 'montantUsdCents'), ['trop_grand']);
  assert.deepEqual(codes(validerEncaissement({ ...encOk(), note: 'x'.repeat(301) }, ctx), 'note'), ['trop_long']);
  // sans verrou
  assert.equal(validerEncaissement({ ...encOk(), date: '2000-01-01' }, {}).ok, true);
  assert.equal(validerEncaissement({ ...encOk(), date: '2000-01-01' }).ok, true);
});

// ---------- vente ----------
const venteOk = () => ({ clientId: 'c', date: '2026-12-17', type: 'studio', libelle: 'Shooting', prixDzd: 8000 });

test('validerVente', () => {
  const ctx = { depuis: '2026-12-01' };
  assert.deepEqual(validerVente(venteOk(), ctx), OK);
  assert.deepEqual(validerVente({ ...venteOk(), paiement: { caisse: 'baridimob', montantDzd: 8000 } }, ctx), OK);
  assert.deepEqual(codes(validerVente({ ...venteOk(), type: 'x' }, ctx), 'type'), ['valeur_inconnue']);
  assert.deepEqual(codes(validerVente({ ...venteOk(), libelle: '' }, ctx), 'libelle'), ['requis']);
  assert.deepEqual(codes(validerVente({ ...venteOk(), prixDzd: 0 }, ctx), 'prixDzd'), ['positif_attendu']);
  assert.deepEqual(codes(validerVente({ ...venteOk(), date: '2026-11-01' }, ctx), 'date'), ['date_verrouillee']);
  assert.deepEqual(codes(validerVente({ ...venteOk(), clientId: null }, ctx), 'clientId'), ['requis']);
  assert.deepEqual(codes(validerVente({ ...venteOk(), paiement: { caisse: 'usdt', montantDzd: 5 } }, ctx), 'paiement.montantUsdCents'), ['requis']);
});

// ---------- dépense ----------
const depOk = () => ({ date: '2026-12-17', categorie: 'loyer', caisse: 'liquide', montantDzd: 20000, montantUsdCents: 0 });

test('validerDepense : cas normaux', () => {
  const ctx = { depuis: '2026-12-01', estAdmin: false };
  assert.deepEqual(validerDepense(depOk(), ctx), OK);
  assert.deepEqual(validerDepense({ ...depOk(), caisse: 'usdt', montantUsdCents: 1000, montantDzd: 2550 }, ctx), OK);
  assert.deepEqual(codes(validerDepense({ ...depOk(), categorie: 'xx' }, ctx), 'categorie'), ['valeur_inconnue']);
  assert.deepEqual(codes(validerDepense({ ...depOk(), categorie: '' }, ctx), 'categorie'), ['requis']);
  assert.deepEqual(codes(validerDepense({ ...depOk(), caisse: 'usdt' }, ctx), 'montantUsdCents'), ['positif_attendu']);
  assert.deepEqual(codes(validerDepense({ ...depOk(), montantDzd: 0 }, ctx), 'montantDzd'), ['positif_attendu']);
  assert.deepEqual(codes(validerDepense({ ...depOk(), date: '2026-11-30' }, ctx), 'date'), ['date_verrouillee']);
  assert.deepEqual(codes(validerDepense({ ...depOk(), libelle: 'x'.repeat(81) }, ctx), 'libelle'), ['trop_long']);
});

test('validerDepense : catégories de paie', () => {
  const paie = { ...depOk(), categorie: 'salaire', employeId: 'ryma', periode: '2026-12' };
  assert.deepEqual(validerDepense(paie, { estAdmin: true }), OK);
  assert.deepEqual(validerDepense(paie, { estAdmin: false }).erreurs, [{ champ: 'categorie', code: 'refuse' }]);
  assert.deepEqual(validerDepense(paie, {}).erreurs, [{ champ: 'categorie', code: 'refuse' }]);
  for (const cat of ['salaire', 'acompte', 'prime', 'avance_salaire']) {
    assert.equal(validerDepense({ ...paie, categorie: cat }, { estAdmin: true }).ok, true, cat);
    assert.deepEqual(codes(validerDepense({ ...paie, categorie: cat }, { estAdmin: false }), 'categorie'), ['refuse'], cat);
  }
  assert.deepEqual(codes(validerDepense({ ...paie, employeId: null }, { estAdmin: true }), 'employeId'), ['requis']);
  assert.deepEqual(codes(validerDepense({ ...paie, periode: null }, { estAdmin: true }), 'periode'), ['requis']);
  assert.deepEqual(codes(validerDepense({ ...paie, periode: '2026-13' }, { estAdmin: true }), 'periode'), ['mois_invalide']);
  assert.deepEqual(codes(validerDepense({ ...paie, periode: '2026-12-01' }, { estAdmin: true }), 'periode'), ['mois_invalide']);
  // hors paie : employeId et periode non exigés
  assert.equal(validerDepense({ ...depOk(), categorie: 'autre' }, { estAdmin: false }).ok, true);
});

// ---------- achat USD ----------
const achOk = () => ({ date: '2026-12-17', usdCents: 50000, taux: 255, caisseDzd: 'baridimob' });

test('validerAchatUsd', () => {
  const ctx = { depuis: '2026-12-01' };
  assert.deepEqual(validerAchatUsd(achOk(), ctx), OK);
  assert.deepEqual(codes(validerAchatUsd({ ...achOk(), usdCents: 0 }, ctx), 'usdCents'), ['positif_attendu']);
  assert.deepEqual(codes(validerAchatUsd({ ...achOk(), usdCents: -1 }, ctx), 'usdCents'), ['positif_attendu']);
  assert.deepEqual(codes(validerAchatUsd({ ...achOk(), usdCents: 1.5 }, ctx), 'usdCents'), ['montant_invalide']);
  assert.deepEqual(codes(validerAchatUsd({ ...achOk(), usdCents: MAX_USD_CENTS + 1 }, ctx), 'usdCents'), ['trop_grand']);
  assert.deepEqual(codes(validerAchatUsd({ ...achOk(), taux: 50 }, ctx), 'taux'), ['taux_invalide']);
  assert.deepEqual(codes(validerAchatUsd({ ...achOk(), taux: 5000 }, ctx), 'taux'), ['taux_invalide']);
  assert.deepEqual(codes(validerAchatUsd({ ...achOk(), taux: 100 }, ctx), 'taux'), []);
  assert.deepEqual(codes(validerAchatUsd({ ...achOk(), taux: 1000 }, ctx), 'taux'), []);
  assert.deepEqual(codes(validerAchatUsd({ ...achOk(), caisseDzd: 'usdt' }, ctx), 'caisseDzd'), ['valeur_inconnue']);
  assert.deepEqual(codes(validerAchatUsd({ ...achOk(), caisseDzd: undefined }, ctx), 'caisseDzd'), ['requis']);
  assert.deepEqual(codes(validerAchatUsd({ ...achOk(), date: '2026-11-30' }, ctx), 'date'), ['date_verrouillee']);
  assert.deepEqual(codes(validerAchatUsd({ ...achOk(), fournisseur: 'x'.repeat(61) }, ctx), 'fournisseur'), ['trop_long']);
});

test('validerAchatUsd : champs facultatifs plateforme, reference, totalDzd (lot 35)', () => {
  const ctx = { depuis: '2026-12-01' };
  const ok = { ...achOk(), plateforme: 'binance', reference: 'histo-2026-12', totalDzd: 127500 };
  assert.deepEqual(validerAchatUsd(ok, ctx), OK);
  // absents ou vides : inchangé (anciens achats, saisie manuelle de l'écran Dollars)
  assert.deepEqual(validerAchatUsd({ ...achOk(), plateforme: '', reference: '' }, ctx), OK);
  assert.deepEqual(codes(validerAchatUsd({ ...ok, plateforme: 'kraken' }, ctx), 'plateforme'), ['valeur_inconnue']);
  assert.deepEqual(codes(validerAchatUsd({ ...ok, reference: 'a b' }, ctx), 'reference'), ['valeur_inconnue']);
  assert.deepEqual(codes(validerAchatUsd({ ...ok, reference: 'x'.repeat(61) }, ctx), 'reference'), ['valeur_inconnue']);
  assert.deepEqual(codes(validerAchatUsd({ ...ok, totalDzd: 0 }, ctx), 'totalDzd'), ['positif_attendu']);
  assert.deepEqual(codes(validerAchatUsd({ ...ok, totalDzd: 1.5 }, ctx), 'totalDzd'), ['montant_invalide']);
  assert.deepEqual(codes(validerAchatUsd({ ...ok, totalDzd: 130000 }, ctx), 'totalDzd'), ['montant_invalide']);   // incohérent avec usd × taux
  // le verrou de date s'applique toujours (rien n'est contourné)
  assert.deepEqual(codes(validerAchatUsd({ ...ok, date: '2026-06-30' }, ctx), 'date'), ['date_verrouillee']);
});

// ---------- mouvement de caisse ----------
test('validerMouvementCaisse : ajustement', () => {
  const ctx = { depuis: '2026-12-01' };
  const aj = { type: 'ajustement', date: '2026-12-17', caisse: 'liquide', montant: -500, motif: 'erreur de comptage' };
  assert.deepEqual(validerMouvementCaisse(aj, ctx), OK);
  assert.deepEqual(validerMouvementCaisse({ ...aj, montant: 500 }, ctx), OK);
  assert.deepEqual(validerMouvementCaisse({ ...aj, caisse: 'usdt', montant: 250 }, ctx), OK);
  assert.deepEqual(codes(validerMouvementCaisse({ ...aj, montant: 0 }, ctx), 'montant'), ['montant_invalide']);
  assert.deepEqual(codes(validerMouvementCaisse({ ...aj, montant: NaN }, ctx), 'montant'), ['montant_invalide']);
  assert.deepEqual(codes(validerMouvementCaisse({ ...aj, montant: 1.5 }, ctx), 'montant'), ['montant_invalide']);
  assert.deepEqual(codes(validerMouvementCaisse({ ...aj, montant: undefined }, ctx), 'montant'), ['requis']);
  assert.deepEqual(codes(validerMouvementCaisse({ ...aj, montant: -(MAX_DZD + 1) }, ctx), 'montant'), ['trop_grand']);
  assert.deepEqual(codes(validerMouvementCaisse({ ...aj, caisse: 'usdt', montant: MAX_USD_CENTS + 1 }, ctx), 'montant'), ['trop_grand']);
  assert.deepEqual(codes(validerMouvementCaisse({ ...aj, motif: '' }, ctx), 'motif'), ['requis']);
  assert.deepEqual(codes(validerMouvementCaisse({ ...aj, caisse: 'x' }, ctx), 'caisse'), ['valeur_inconnue']);
  assert.deepEqual(codes(validerMouvementCaisse({ ...aj, date: '2026-11-01' }, ctx), 'date'), ['date_verrouillee']);
  assert.deepEqual(codes(validerMouvementCaisse({ ...aj, type: 'autre' }, ctx), 'type'), ['valeur_inconnue']);
  assert.deepEqual(codes(validerMouvementCaisse({ ...aj, type: undefined }, ctx), 'type'), ['requis']);
});

test('validerMouvementCaisse : transfert', () => {
  const ctx = { depuis: '2026-12-01' };
  const tr = { type: 'transfert', date: '2026-12-17', de: 'liquide', vers: 'baridimob', montant: 10000, motif: 'dépôt' };
  assert.deepEqual(validerMouvementCaisse(tr, ctx), OK);
  assert.equal(validerMouvementCaisse({ ...tr, de: 'baridimob', vers: 'liquide' }, ctx).ok, true);
  assert.equal(validerMouvementCaisse({ ...tr, vers: 'liquide' }, ctx).ok, false);
  assert.deepEqual(codes(validerMouvementCaisse({ ...tr, vers: 'liquide' }, ctx), 'vers'), ['valeur_inconnue']);
  assert.deepEqual(codes(validerMouvementCaisse({ ...tr, vers: 'usdt' }, ctx), 'vers'), ['valeur_inconnue']);
  assert.deepEqual(codes(validerMouvementCaisse({ ...tr, de: 'usdt' }, ctx), 'de'), ['valeur_inconnue']);
  assert.deepEqual(codes(validerMouvementCaisse({ ...tr, de: undefined }, ctx), 'de'), ['requis']);
  assert.deepEqual(codes(validerMouvementCaisse({ ...tr, montant: 0 }, ctx), 'montant'), ['positif_attendu']);
  assert.deepEqual(codes(validerMouvementCaisse({ ...tr, montant: -10 }, ctx), 'montant'), ['positif_attendu']);
  assert.deepEqual(codes(validerMouvementCaisse({ ...tr, montant: MAX_DZD + 1 }, ctx), 'montant'), ['trop_grand']);
});

// ---------- transition (délègue à operations.js) ----------
const opsPresent = existsSync(new URL('../../src/core/operations.js', import.meta.url));
test('validerTransition : délègue à transitionOperation', { skip: !opsPresent && 'operations.js absent' }, () => {
  const op = {
    id: 'ope_1', statut: 'en_attente', executePar: 'douaa', prixDzd: 1000, nbErreurs: 0,
    verifiePar: null, dateExecution: null, jourExecution: null,
  };
  const p = { uid: 'u1', now: msDe('2026-12-17', '14:00') };
  assert.deepEqual(validerTransition(op, 'termine', p).erreurs, [{ champ: 'statut', code: 'transition_interdite' }]);
  assert.deepEqual(validerTransition(op, 'probleme', p).erreurs, [{ champ: 'motif', code: 'motif_requis' }]);
  assert.deepEqual(validerTransition(op, 'probleme', { ...p, motif: 'photo floue' }), OK);
  assert.deepEqual(validerTransition(op, 'lance', p).erreurs, [{ champ: 'dateExecution', code: 'date_execution_requise' }]);
  assert.deepEqual(validerTransition(op, 'lance', { ...p, dateExecution: p.now }), OK);
  const lancee = { ...op, statut: 'lance', dateExecution: p.now, jourExecution: '2026-12-17' };
  assert.deepEqual(validerTransition(lancee, 'verifie', p).erreurs, [{ champ: 'verifiePar', code: 'verificateur_requis' }]);
  assert.deepEqual(validerTransition(lancee, 'verifie', { ...p, verifiePar: 'douaa' }).erreurs, [{ champ: 'verifiePar', code: 'verificateur_identique' }]);
  assert.deepEqual(validerTransition(lancee, 'verifie', { ...p, verifiePar: 'ryma' }), OK);
});

// ---------- service / réclamation ----------
test('validerService', () => {
  assert.deepEqual(validerService({ membre: 'douaa' }), OK);
  assert.deepEqual(validerService({ membre: 'douaa', caisseComptee: { liquideDzd: 0, baridimobDzd: null }, compteRendu: 'ok' }), OK);
  assert.deepEqual(validerService({ membre: 'douaa', caisseComptee: { liquideDzd: 100, baridimobDzd: 200 } }), OK);
  assert.deepEqual(codes(validerService({}), 'membre'), ['requis']);
  assert.deepEqual(codes(validerService({ membre: 'zoe' }), 'membre'), ['valeur_inconnue']);
  assert.deepEqual(codes(validerService({ membre: 'ryma', caisseComptee: { liquideDzd: -1 } }), 'caisseComptee.liquideDzd'), ['positif_attendu']);
  assert.deepEqual(codes(validerService({ membre: 'ryma', caisseComptee: { baridimobDzd: NaN } }), 'caisseComptee.baridimobDzd'), ['montant_invalide']);
  assert.deepEqual(codes(validerService({ membre: 'ryma', caisseComptee: { liquideDzd: 1.5 } }), 'caisseComptee.liquideDzd'), ['montant_invalide']);
  assert.deepEqual(codes(validerService({ membre: 'ryma', compteRendu: 'x'.repeat(2001) }), 'compteRendu'), ['trop_long']);
  assert.deepEqual(validerService({ membre: 'ryma', compteRendu: 'x'.repeat(2000) }), OK);
  assert.deepEqual(codes(validerService({ membre: 'ryma', problemes: 'x'.repeat(1001) }), 'problemes'), ['trop_long']);
});

test('validerReclamation', () => {
  assert.deepEqual(validerReclamation({ clientId: 'c', motif: 'retard' }), OK);
  assert.deepEqual(validerReclamation({ clientId: 'c', motif: 'x'.repeat(300) }), OK);
  assert.deepEqual(codes(validerReclamation({ clientId: 'c', motif: 'x'.repeat(301) }), 'motif'), ['trop_long']);
  assert.deepEqual(codes(validerReclamation({ clientId: '', motif: 'a' }), 'clientId'), ['requis']);
  assert.deepEqual(codes(validerReclamation({ clientId: 'c', motif: '' }), 'motif'), ['requis']);
});

test('validerReclamation : signalements (cible, type, compte) — champs facultatifs, anciens documents valides', () => {
  // Client avec type
  for (const type of ['probleme', 'reclamation', 'sponsor']) {
    assert.deepEqual(validerReclamation({ cible: 'client', type, clientId: 'c', motif: 'n' }), OK);
  }
  assert.deepEqual(codes(validerReclamation({ clientId: 'c', type: 'autre', motif: 'n' }), 'type'), ['valeur_inconnue']);
  assert.deepEqual(codes(validerReclamation({ cible: 'x', clientId: 'c', motif: 'n' }), 'cible'), ['valeur_inconnue']);
  assert.deepEqual(codes(validerReclamation({ cible: 'client', motif: 'n' }), 'clientId'), ['requis']);
  // Compte : clientId absent accepté, plateforme ou comptePubId requis
  assert.deepEqual(validerReclamation({ cible: 'compte', plateforme: 'meta', motif: 'n' }), OK);
  assert.deepEqual(validerReclamation({ cible: 'compte', comptePubId: 'pub_1', comptePubNom: 'Compte A', motif: 'n' }), OK);
  assert.deepEqual(validerReclamation({ cible: 'compte', clientId: null, plateforme: 'tiktok', motif: 'n' }), OK);
  assert.deepEqual(codes(validerReclamation({ cible: 'compte', motif: 'n' }), 'plateforme'), ['requis']);
  assert.deepEqual(codes(validerReclamation({ cible: 'compte', plateforme: 'snap', motif: 'n' }), 'plateforme'), ['valeur_inconnue']);
  assert.deepEqual(codes(validerReclamation({ cible: 'compte', plateforme: 'meta', motif: '' }), 'motif'), ['requis']);
  assert.deepEqual(codes(validerReclamation({ cible: 'compte', plateforme: 'meta', comptePubNom: 'x'.repeat(121), motif: 'n' }), 'comptePubNom'), ['trop_long']);
  assert.deepEqual(codes(validerReclamation({ clientId: 'c', motif: null }), 'motif'), ['requis']);
});

// ---------- réglages ----------
test('validerReglages : défauts valides', () => {
  assert.deepEqual(validerReglages(DEFAUTS_REGLAGES), OK);
  assert.deepEqual(validerReglages({ ...DEFAUTS_REGLAGES, caisses: { depuis: '2026-12-17', liquideDzd: -500, baridimobDzd: 0, usdtCents: 1000 } }), OK);
});

test('validerReglages : taux et seuils', () => {
  for (const k of ['tauxAchat', 'tauxUsdt', 'tauxVente']) {
    assert.deepEqual(codes(validerReglages({ [k]: 99 }), k), ['taux_invalide']);
    assert.deepEqual(codes(validerReglages({ [k]: 1001 }), k), ['taux_invalide']);
    assert.deepEqual(codes(validerReglages({ [k]: NaN }), k), ['taux_invalide']);
    assert.deepEqual(codes(validerReglages({ [k]: null }), k), ['requis']);
    assert.deepEqual(codes(validerReglages({ [k]: 252.5 }), k), []);
  }
  const s = (v) => codes(validerReglages({ seuilAlertePub: v }), 'seuilAlertePub');
  assert.deepEqual(s(0.8), []);
  assert.deepEqual(s(1), []);
  assert.deepEqual(s(0.01), []);
  assert.deepEqual(s(0), ['positif_attendu']);
  assert.deepEqual(s(-0.5), ['positif_attendu']);
  assert.deepEqual(s(1.01), ['trop_grand']);
  assert.deepEqual(s(NaN), ['montant_invalide']);
  assert.deepEqual(s('0.8'), ['montant_invalide']);
  assert.deepEqual(codes(validerReglages({ margeMinDzdParUsd: -1 }), 'margeMinDzdParUsd'), ['positif_attendu']);
  assert.deepEqual(codes(validerReglages({ margeMinDzdParUsd: 0 }), 'margeMinDzdParUsd'), []);
  assert.deepEqual(codes(validerReglages({ doublonMinutes: 1.5 }), 'doublonMinutes'), ['montant_invalide']);
  assert.deepEqual(codes(validerReglages({ relanceEcartJours: -2 }), 'relanceEcartJours'), ['positif_attendu']);
  assert.deepEqual(codes(validerReglages({ nomEntreprise: '' }), 'nomEntreprise'), ['requis']);
  assert.deepEqual(codes(validerReglages({ nomEntreprise: 'x'.repeat(61) }), 'nomEntreprise'), ['trop_long']);
});

test('validerReglages : barème des primes', () => {
  const b = (bareme) => validerReglages({ primes: { bareme } });
  assert.deepEqual(b([{ min: 1, primeDzd: 0 }]), OK);
  assert.deepEqual(b([{ min: 1, primeDzd: 0 }, { min: 2, primeDzd: 0 }, { min: 3, primeDzd: 0 }, { min: 4, primeDzd: 0 }]), OK);
  assert.deepEqual(codes(b([]), 'primes.bareme'), ['requis']);
  assert.deepEqual(codes(b(null), 'primes.bareme'), ['requis']);
  assert.deepEqual(codes(b('x'), 'primes.bareme'), ['requis']);
  assert.deepEqual(codes(b([1, 2, 3, 4, 5].map((n) => ({ min: n, primeDzd: 0 }))), 'primes.bareme'), ['trop_grand']);
  assert.deepEqual(codes(b([{ min: 0, primeDzd: 0 }]), 'primes.bareme[0].min'), ['positif_attendu']);
  assert.deepEqual(codes(b([{ min: -3, primeDzd: 0 }]), 'primes.bareme[0].min'), ['positif_attendu']);
  assert.deepEqual(codes(b([{ min: 1.5, primeDzd: 0 }]), 'primes.bareme[0].min'), ['montant_invalide']);
  assert.deepEqual(codes(b([{ primeDzd: 0 }]), 'primes.bareme[0].min'), ['requis']);
  // strictement croissants
  assert.deepEqual(codes(b([{ min: 100, primeDzd: 1 }, { min: 100, primeDzd: 2 }]), 'primes.bareme[1].min'), ['valeur_inconnue']);
  assert.deepEqual(codes(b([{ min: 100, primeDzd: 1 }, { min: 50, primeDzd: 2 }]), 'primes.bareme[1].min'), ['valeur_inconnue']);
  assert.deepEqual(codes(b([{ min: 100, primeDzd: -1 }]), 'primes.bareme[0].primeDzd'), ['positif_attendu']);
  assert.deepEqual(codes(b([{ min: 100, primeDzd: NaN }]), 'primes.bareme[0].primeDzd'), ['montant_invalide']);
  assert.deepEqual(codes(b([{ min: 100 }]), 'primes.bareme[0].primeDzd'), ['requis']);
  assert.equal(b([null]).ok, false);
});

test('validerReglages : pourcentages et passation', () => {
  const p = (primes) => validerReglages({ primes });
  assert.deepEqual(p({ pctMin: 0, pctMax: 100 }), OK);
  assert.deepEqual(p({ pctMin: 50, pctMax: 50 }), OK);
  assert.deepEqual(p({ pctMin: 50.5, pctMax: 80.25 }), OK);
  assert.deepEqual(codes(p({ pctMin: 60, pctMax: 50 }), 'primes.pctMax'), ['valeur_inconnue']);
  assert.deepEqual(codes(p({ pctMin: -1, pctMax: 50 }), 'primes.pctMin'), ['positif_attendu']);
  assert.deepEqual(codes(p({ pctMin: 10, pctMax: 101 }), 'primes.pctMax'), ['trop_grand']);
  assert.deepEqual(codes(p({ pctMin: NaN, pctMax: 50 }), 'primes.pctMin'), ['montant_invalide']);
  assert.deepEqual(codes(p({ pctMin: 10 }), 'primes.pctMax'), ['requis']);
  const q = (passation) => validerReglages({ passation });
  assert.deepEqual(q({ debut: '16:00', fin: '16:30' }), OK);
  assert.deepEqual(q({ debut: '00:00', fin: '23:59' }), OK);
  assert.deepEqual(codes(q({ debut: '16:30', fin: '16:30' }), 'passation.fin'), ['heure_invalide']);
  assert.deepEqual(codes(q({ debut: '17:00', fin: '16:30' }), 'passation.fin'), ['heure_invalide']);
  assert.deepEqual(codes(q({ debut: '25:00', fin: '26:00' }), 'passation.debut'), ['heure_invalide']);
  assert.deepEqual(codes(q({ debut: '16:00', fin: '16h30' }), 'passation.fin'), ['heure_invalide']);
  assert.deepEqual(codes(q({ debut: '16:00' }), 'passation.fin'), ['requis']);
});

test('validerReglages : caisses d’ouverture', () => {
  const k = (caisses) => validerReglages({ caisses });
  assert.deepEqual(codes(k({ depuis: '2026-02-30' }), 'caisses.depuis'), ['date_invalide']);
  assert.deepEqual(codes(k({ liquideDzd: 1.5 }), 'caisses.liquideDzd'), ['montant_invalide']);
  assert.deepEqual(codes(k({ usdtCents: MAX_USD_CENTS + 1 }), 'caisses.usdtCents'), ['trop_grand']);
  assert.deepEqual(codes(k({ baridimobDzd: NaN }), 'caisses.baridimobDzd'), ['montant_invalide']);
  assert.deepEqual(k({ depuis: null, liquideDzd: 0 }), OK);
});

// ---------- utilisateur ----------
const userOk = () => ({ email: 'a@b.dz', nom: 'Ali', role: 'equipe', membre: 'douaa', langue: 'fr', motDePasse: '12345678' });

test('validerUtilisateur : valide', () => {
  assert.deepEqual(validerUtilisateur(userOk()), OK);
  assert.deepEqual(validerUtilisateur({ ...userOk(), membre: null }), OK);
  assert.deepEqual(validerUtilisateur({ ...userOk(), membre: undefined, role: 'admin', langue: 'ar' }), OK);
  assert.deepEqual(validerUtilisateur({ ...userOk(), motDePasse: 'x'.repeat(8) }), OK);
});

test('validerUtilisateur : erreurs', () => {
  assert.deepEqual(codes(validerUtilisateur({ ...userOk(), email: 'abc' }), 'email'), ['valeur_inconnue']);
  assert.deepEqual(codes(validerUtilisateur({ ...userOk(), email: '@b' }), 'email'), ['valeur_inconnue']);
  assert.deepEqual(codes(validerUtilisateur({ ...userOk(), email: '' }), 'email'), ['requis']);
  assert.deepEqual(codes(validerUtilisateur({ ...userOk(), email: 'a@' + 'b'.repeat(120) }), 'email'), ['trop_long']);
  assert.deepEqual(codes(validerUtilisateur({ ...userOk(), nom: '' }), 'nom'), ['requis']);
  assert.deepEqual(codes(validerUtilisateur({ ...userOk(), nom: 'x'.repeat(61) }), 'nom'), ['trop_long']);
  assert.deepEqual(codes(validerUtilisateur({ ...userOk(), role: 'root' }), 'role'), ['valeur_inconnue']);
  assert.deepEqual(codes(validerUtilisateur({ ...userOk(), role: undefined }), 'role'), ['requis']);
  assert.deepEqual(codes(validerUtilisateur({ ...userOk(), membre: 'zoe' }), 'membre'), ['valeur_inconnue']);
  assert.deepEqual(codes(validerUtilisateur({ ...userOk(), langue: 'en' }), 'langue'), ['valeur_inconnue']);
  assert.deepEqual(codes(validerUtilisateur({ ...userOk(), motDePasse: '1234567' }), 'motDePasse'), ['valeur_inconnue']);
  assert.deepEqual(codes(validerUtilisateur({ ...userOk(), motDePasse: '' }), 'motDePasse'), ['requis']);
  assert.deepEqual(codes(validerUtilisateur({ ...userOk(), motDePasse: 12345678 }), 'motDePasse'), ['valeur_inconnue']);
});

test('validerUtilisateur : mot de passe facultatif hors création', () => {
  const { motDePasse, ...sans } = userOk();
  assert.deepEqual(codes(validerUtilisateur(sans), 'motDePasse'), ['requis']);                       // création par défaut
  assert.deepEqual(codes(validerUtilisateur(sans, { creation: true }), 'motDePasse'), ['requis']);
  assert.deepEqual(validerUtilisateur(sans, { creation: false }), OK);
  assert.deepEqual(codes(validerUtilisateur({ ...sans, motDePasse: 'court' }, { creation: false }), 'motDePasse'), ['valeur_inconnue']);
});

test('tous les codes émis appartiennent à la liste fermée', () => {
  const rs = [
    validerClient({}), validerOperation({}, ctxOp), validerEncaissement({}, {}), validerVente({}, {}),
    validerDepense({}, {}), validerAchatUsd({}, {}), validerMouvementCaisse({}, {}), validerService({}),
    validerReclamation({}), validerUtilisateur({}), validerReglages({ tauxAchat: 1, primes: { bareme: [], pctMin: 9 }, passation: {}, caisses: { depuis: 'x' } }),
  ];
  for (const r of rs) { verifierForme(r); assert.equal(r.ok, false); }
});

test('les saisies ne sont pas modifiées', () => {
  const o = { ...opOk(), paiement: { caisse: 'liquide', montantDzd: 5 } };
  const copie = JSON.stringify(o);
  validerOperation(o, ctxOp);
  assert.equal(JSON.stringify(o), copie);
});

test('validerReglages : mode de primes', () => {
  const m = (mode) => codes(validerReglages({ primes: { mode } }), 'primes.mode');
  assert.deepEqual(m('equipe'), []);
  assert.deepEqual(m('classique'), []);
  assert.deepEqual(m('Classique'), ['valeur_inconnue']);
  assert.deepEqual(m('autre'), ['valeur_inconnue']);
  assert.deepEqual(m(''), ['requis']);
  assert.deepEqual(m(null), ['requis']);
});

test('validerReglages : mode classique (tarif, barème DZD, encadrement)', () => {
  const k = (classique) => validerReglages({ primes: { classique } });
  assert.deepEqual(k(DEFAUTS_REGLAGES.primes.classique), OK);
  assert.deepEqual(validerReglages({ ...DEFAUTS_REGLAGES, primes: { ...DEFAUTS_REGLAGES.primes, mode: 'classique' } }), OK);
  assert.deepEqual(k({ tarifTacheDzd: 0 }), OK);
  assert.deepEqual(codes(k({ tarifTacheDzd: -1 }), 'primes.classique.tarifTacheDzd'), ['positif_attendu']);
  assert.deepEqual(codes(k({ tarifTacheDzd: 1700.5 }), 'primes.classique.tarifTacheDzd'), ['montant_invalide']);
  assert.deepEqual(codes(k({ tarifTacheDzd: null }), 'primes.classique.tarifTacheDzd'), ['requis']);
  assert.deepEqual(codes(k({ bareme: [] }), 'primes.classique.bareme'), ['requis']);
  assert.deepEqual(codes(k({ bareme: [1, 2, 3, 4, 5].map((n) => ({ min: n * 1000, primeDzd: 0 })) }), 'primes.classique.bareme'), ['trop_grand']);
  assert.deepEqual(codes(k({ bareme: [{ min: 250000, primeDzd: 8000 }, { min: 150000, primeDzd: 5000 }] }), 'primes.classique.bareme[1].min'), ['valeur_inconnue']);
  assert.deepEqual(codes(k({ bareme: [{ min: 150000, primeDzd: -5 }] }), 'primes.classique.bareme[0].primeDzd'), ['positif_attendu']);
  assert.deepEqual(codes(k(null), 'primes.classique'), ['requis']);
  const e = (encadrement) => validerReglages({ primes: { classique: { encadrement } } });
  assert.deepEqual(e({ actif: true, tarifTacheDzd: 100, bareme: [], objectifPrimeDzd: 0 }), OK); // barème vide admis
  assert.deepEqual(e({ actif: true, bareme: [{ min: 50, primeDzd: 2000 }, { min: 100, primeDzd: 4000 }] }), OK);
  assert.deepEqual(codes(e({ actif: 'oui' }), 'primes.classique.encadrement.actif'), ['valeur_inconnue']);
  assert.deepEqual(codes(e({ tarifTacheDzd: -3 }), 'primes.classique.encadrement.tarifTacheDzd'), ['positif_attendu']);
  assert.deepEqual(codes(e({ objectifPrimeDzd: 1.5 }), 'primes.classique.encadrement.objectifPrimeDzd'), ['montant_invalide']);
  assert.deepEqual(codes(e({ bareme: [{ min: 0, primeDzd: 1 }] }), 'primes.classique.encadrement.bareme[0].min'), ['positif_attendu']);
  assert.deepEqual(codes(e({ bareme: 'x' }), 'primes.classique.encadrement.bareme'), ['requis']);
  assert.deepEqual(codes(e(null), 'primes.classique.encadrement'), ['requis']);
});

test('validerReglages : entreprise (en-tête des documents) facultative et bornée', () => {
  assert.equal(validerReglages({ entreprise: { nom: 'Agence', telephone: '0555', adresse: 'Alger' } }).ok, true);
  assert.equal(validerReglages({ entreprise: { nom: '', telephone: '', adresse: '' } }).ok, true);
  assert.equal(validerReglages({ entreprise: {} }).ok, true);
  const trop = validerReglages({ entreprise: { nom: 'x'.repeat(61), telephone: 'y'.repeat(31), adresse: 'z'.repeat(121) } });
  assert.deepEqual(trop.erreurs.map((e) => [e.champ, e.code]), [['entreprise.nom', 'trop_long'], ['entreprise.telephone', 'trop_long'], ['entreprise.adresse', 'trop_long']]);
  assert.equal(validerReglages({ entreprise: 'Agence' }).ok, false);
  assert.equal(validerReglages({ entreprise: { nom: 12 } }).erreurs[0].code, 'valeur_inconnue');
});

test('validerReglages : budgets de dépenses par catégorie (0 = pas de plafond)', () => {
  assert.equal(validerReglages({ budgetsDepenses: { loyer: 50000, transport: 0 } }).ok, true);
  assert.equal(validerReglages({ budgetsDepenses: {} }).ok, true);
  assert.deepEqual(validerReglages({ budgetsDepenses: { loyer: -1 } }).erreurs, [{ champ: 'budgetsDepenses.loyer', code: 'positif_attendu' }]);
  assert.deepEqual(validerReglages({ budgetsDepenses: { loyer: 1.5 } }).erreurs, [{ champ: 'budgetsDepenses.loyer', code: 'montant_invalide' }]);
  assert.deepEqual(validerReglages({ budgetsDepenses: { loyer: 2_000_000_000 } }).erreurs, [{ champ: 'budgetsDepenses.loyer', code: 'trop_grand' }]);
  assert.deepEqual(validerReglages({ budgetsDepenses: { salaire: 100 } }).erreurs, [{ champ: 'budgetsDepenses.salaire', code: 'valeur_inconnue' }]);
  assert.deepEqual(validerReglages({ budgetsDepenses: { inconnue: 100 } }).erreurs, [{ champ: 'budgetsDepenses.inconnue', code: 'valeur_inconnue' }]);
  assert.equal(validerReglages({ budgetsDepenses: [] }).ok, false);
});

test('argent : aucune écriture datée d’un jour à venir', () => {
  const today = '2026-12-10';
  for (const f of [validerDepense, validerAchatUsd, validerEncaissement, validerVente, validerMouvementCaisse]) {
    assert.ok(f({ date: '2026-12-11' }, { today }).erreurs.some((e) => e.champ === 'date' && e.code === 'date_future'), f.name);
    assert.ok(!f({ date: today }, { today }).erreurs.some((e) => e.champ === 'date'), f.name);
  }
});
