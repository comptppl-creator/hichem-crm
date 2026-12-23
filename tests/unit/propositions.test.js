// Lot 24 (D27) — propositions « à valider » du compte assistant : contrat pur (miroir des règles), appel de la logique
// existante à la validation (même id), projection paie minimale, audit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  TYPES_PROPOSITION, CHAMPS_PAYLOAD, COLLECTION_CIBLE, MAX_ATTENTE, MAX_MONTANT, CATEGORIES_FRAIS, CATEGORIES_PAIE_PROPOSABLES,
  idProposition, idAudit, validerPayload, creerProposition, validerProposition, motifRefusValide, saisieDeValidation,
  clientAChoisir, resumeProposition, planifierLotAchats, dateVerrouilleeAchat, filtrerPropositions, compterParStatut, compteurApresDecision, msDe,
  projectionPaie, validerProjectionPaie, entreeAudit, CHAMPS_PAIE_ASSISTANT,
} from '../../src/core/propositions.js';

const codes = (r) => r.erreurs.map((e) => `${e.champ}:${e.code}`);
const P = {
  frais: { date: '2026-12-20', categorie: 'transport', libelle: 'Taxi', caisse: 'liquide', montantDzd: 800, montantUsdCents: 0, note: '' },
  encaissement: { clientId: 'cli_1', clientNom: 'Boutique Nour', date: '2026-12-20', caisse: 'baridimob', montantDzd: 15000, montantUsdCents: 0, note: 'CCP' },
  sponsor: { clientId: null, clientNom: 'Boutique Nour', offreId: 'off_1', libelle: 'Pack 7 jours', plateforme: 'meta', prixDzd: 30000,
    budgetUsdCents: 10000, dureeJours: 7, executePar: 'douaa', note: '' },
  paie: { employeId: 'douaa', periode: '2026-12', categorie: 'salaire', date: '2026-12-20', caisse: 'liquide', montantDzd: 40000, montantUsdCents: 0, note: '' },
  achat_usd: { date: '2026-06-30', usdCents: 196998, dzd: 500000, plateforme: 'binance', reference: 'histo-2026-06', note: '' },
  client_pages: { clientId: 'cli_1', action: 'ajouter', page: { plateforme: 'facebook', pageId: '1234567890', nom: 'Boutique Nour Officiel', lien: 'https://facebook.com/nour', principale: true }, note: 'Vu dans le gestionnaire Meta' },
};

test('constantes : 6 types, plafond 200, frais hors paie, paie sans avance', () => {
  assert.deepEqual(TYPES_PROPOSITION, ['frais', 'encaissement', 'sponsor', 'paie', 'achat_usd', 'client_pages']);
  assert.equal(MAX_ATTENTE, 200);
  assert.equal(MAX_MONTANT, 100_000_000);
  for (const c of ['salaire', 'acompte', 'prime', 'avance_salaire']) assert.ok(!CATEGORIES_FRAIS.includes(c));
  assert.deepEqual(CATEGORIES_PAIE_PROPOSABLES, ['salaire', 'acompte', 'prime']);
  assert.deepEqual(COLLECTION_CIBLE, { frais: 'depenses', paie: 'depenses', encaissement: 'encaissements', sponsor: 'operations', achat_usd: 'achatsUsd', client_pages: 'clients' });
});

test('idProposition : pa_ + clé d\'idempotence ; clé invalide refusée', () => {
  assert.equal(idProposition('frais-2026-12-20-taxi'), 'pa_frais-2026-12-20-taxi');
  for (const c of ['', 'a b', 'a.b', 'a:b', 'x'.repeat(101), null, 12]) assert.throws(() => idProposition(c));
  assert.equal(idAudit('pa_x', 'creation'), 'pa_x_creation');
});

test('validerPayload : chaque type valide tel quel', () => {
  for (const t of TYPES_PROPOSITION) assert.deepEqual(validerPayload(t, P[t]), { ok: true, erreurs: [] }, t);
  for (const t of TYPES_PROPOSITION) assert.deepEqual(Object.keys(P[t]).sort(), [...CHAMPS_PAYLOAD[t]].sort());
});

test('validerPayload : champ inconnu, champ manquant, type inconnu refusés', () => {
  assert.ok(codes(validerPayload('frais', { ...P.frais, solde: 1 })).includes('solde:champ_inconnu'));
  const { note: _n, ...sansNote } = P.frais;
  assert.ok(codes(validerPayload('frais', sansNote)).includes('note:requis'));
  assert.ok(codes(validerPayload('vente', P.frais)).includes('type:valeur_inconnue'));
  assert.equal(validerPayload('frais', null).ok, false);
  assert.equal(validerPayload('frais', [1]).ok, false);
});

test('validerPayload : montants ENTIERS bornés, USDT cohérent', () => {
  for (const m of [0, -5, 1.5, '800', MAX_MONTANT + 1, NaN]) {
    assert.equal(validerPayload('frais', { ...P.frais, montantDzd: m }).ok, false, String(m));
  }
  assert.equal(validerPayload('frais', { ...P.frais, montantDzd: MAX_MONTANT }).ok, true);
  assert.equal(validerPayload('frais', { ...P.frais, caisse: 'usdt', montantUsdCents: 0 }).ok, false);
  assert.equal(validerPayload('frais', { ...P.frais, caisse: 'usdt', montantUsdCents: 1000 }).ok, true);
  assert.equal(validerPayload('frais', { ...P.frais, montantUsdCents: 5 }).ok, false);
  assert.equal(validerPayload('sponsor', { ...P.sponsor, prixDzd: 0 }).ok, true);
  assert.equal(validerPayload('sponsor', { ...P.sponsor, budgetUsdCents: 2.5 }).ok, false);
  assert.equal(validerPayload('sponsor', { ...P.sponsor, dureeJours: 0 }).ok, false);
  assert.equal(validerPayload('sponsor', { ...P.sponsor, dureeJours: 366 }).ok, false);
});

test('validerPayload : listes fermées (catégorie, caisse, plateforme, exécutant) et formats', () => {
  assert.equal(validerPayload('frais', { ...P.frais, categorie: 'salaire' }).ok, false);
  assert.equal(validerPayload('frais', { ...P.frais, caisse: 'banque' }).ok, false);
  assert.equal(validerPayload('frais', { ...P.frais, date: '20/12/2026' }).ok, false);
  assert.equal(validerPayload('frais', { ...P.frais, libelle: '' }).ok, false);
  assert.equal(validerPayload('frais', { ...P.frais, note: 'x'.repeat(301) }).ok, false);
  assert.equal(validerPayload('paie', { ...P.paie, categorie: 'avance_salaire' }).ok, false);
  assert.equal(validerPayload('paie', { ...P.paie, categorie: 'transport' }).ok, false);
  assert.equal(validerPayload('paie', { ...P.paie, periode: '2026-12-01' }).ok, false);
  assert.equal(validerPayload('sponsor', { ...P.sponsor, plateforme: 'snap' }).ok, false);
  assert.equal(validerPayload('sponsor', { ...P.sponsor, executePar: 'inconnu' }).ok, false);
  assert.equal(validerPayload('encaissement', { ...P.encaissement, clientId: 'a/b' }).ok, false);
  assert.equal(validerPayload('encaissement', { ...P.encaissement, clientId: null }).ok, true);
  assert.equal(validerPayload('encaissement', { ...P.encaissement, clientNom: '' }).ok, false);
});

test('creerProposition : document exact, statut a_valider, source assistant ; sans creeLe (horodatage serveur)', () => {
  const { id, doc } = creerProposition({ type: 'frais', cle: 'k1', payload: P.frais, motif: 'ticket photo' }, { uid: 'u_ass' });
  assert.equal(id, 'pa_k1');
  assert.deepEqual(Object.keys(doc).sort(), ['cle', 'createdBy', 'motif', 'payload', 'source', 'statut', 'type']);
  assert.equal(doc.statut, 'a_valider');
  assert.equal(doc.source, 'assistant');
  assert.throws(() => creerProposition({ type: 'frais', cle: 'k1', payload: { ...P.frais, montantDzd: 0 } }, { uid: 'u' }));
  assert.throws(() => creerProposition({ type: 'frais', cle: 'k1', payload: P.frais }, {}));
  assert.throws(() => creerProposition({ type: 'frais', cle: 'k1', payload: P.frais, motif: 'x'.repeat(301) }, { uid: 'u' }));
});

test('validerProposition : création, validée (refId = id), refusée (motif), champ en trop', () => {
  const base = { ...creerProposition({ type: 'encaissement', cle: 'e1', payload: P.encaissement }, { uid: 'u' }).doc, creeLe: 1 };
  assert.equal(validerProposition('pa_e1', base).ok, true);
  assert.equal(validerProposition('pa_autre', base).ok, false);
  const v = { ...base, statut: 'validee', refId: 'pa_e1', refCollection: 'encaissements', valideePar: 'adm', valideeLe: 2 };
  assert.equal(validerProposition('pa_e1', v).ok, true);
  assert.equal(validerProposition('pa_e1', { ...v, refCollection: 'depenses' }).ok, false);
  assert.equal(validerProposition('pa_e1', { ...v, refId: 'enc_x' }).ok, false);
  const r = { ...base, statut: 'refusee', motifRefus: 'Doublon', refuseePar: 'adm', refuseeLe: 2 };
  assert.equal(validerProposition('pa_e1', r).ok, true);
  assert.equal(validerProposition('pa_e1', { ...r, motifRefus: '' }).ok, false);
  assert.ok(codes(validerProposition('pa_e1', { ...base, refId: 'x' })).includes('refId:champ_inconnu'));
  assert.equal(validerProposition('pa_e1', { ...base, creeLe: undefined }).ok, false);
});

test('motifRefusValide : nettoyé, 1..300', () => {
  assert.equal(motifRefusValide('  Doublon   du  ticket '), 'Doublon du ticket');
  assert.equal(motifRefusValide('   '), null);
  assert.equal(motifRefusValide('x'.repeat(301)), null);
  assert.equal(motifRefusValide(null), null);
});

test('saisieDeValidation : appelle la logique existante avec id = id de la proposition', () => {
  const frais = saisieDeValidation({ id: 'pa_f', type: 'frais', payload: P.frais });
  assert.equal(frais.fonction, 'enregistrerDepense');
  assert.equal(frais.saisie.id, 'pa_f');
  assert.equal(frais.saisie.montantDzd, 800);
  assert.equal(frais.saisie.employeId, null);
  const paie = saisieDeValidation({ id: 'pa_p', type: 'paie', payload: P.paie });
  assert.equal(paie.fonction, 'payerSalaire');
  assert.deepEqual([paie.saisie.employeId, paie.saisie.periode, paie.saisie.categorie], ['douaa', '2026-12', 'salaire']);
  const enc = saisieDeValidation({ id: 'pa_e', type: 'encaissement', payload: P.encaissement });
  assert.equal(enc.fonction, 'enregistrerEncaissement');
  assert.equal(enc.saisie.clientId, 'cli_1');
  assert.equal(saisieDeValidation({ id: 'pa_e', type: 'encaissement', payload: P.encaissement }, { clientId: 'cli_2' }).saisie.clientId, 'cli_2');
  const sp = saisieDeValidation({ id: 'pa_s', type: 'sponsor', payload: P.sponsor }, { reglages: { tauxAchat: 255 }, clientId: 'cli_9' });
  assert.equal(sp.fonction, 'enregistrerOperation');
  assert.equal(sp.saisie.tauxAchat, 255);
  assert.equal(sp.saisie.clientId, 'cli_9');
  assert.equal(sp.saisie.executePar, 'douaa');
  assert.throws(() => saisieDeValidation({ id: 'pa_s', type: 'sponsor', payload: P.sponsor }), /client_requis/);
  assert.throws(() => saisieDeValidation({ id: 'dep_1', type: 'frais', payload: P.frais }), /id_invalide/);
  assert.throws(() => saisieDeValidation({ id: 'pa_x', type: 'vente', payload: {} }), /type_inconnu/);
  // USD forcé à 0 hors caisse usdt
  assert.equal(saisieDeValidation({ id: 'pa_f', type: 'frais', payload: { ...P.frais, montantUsdCents: 99 } }).saisie.montantUsdCents, 0);
});

test('clientAChoisir : encaissement / sponsor sans client connu', () => {
  assert.equal(clientAChoisir({ type: 'sponsor', payload: P.sponsor }, new Set(['cli_1'])), true);
  assert.equal(clientAChoisir({ type: 'encaissement', payload: P.encaissement }, new Set(['cli_1'])), false);
  assert.equal(clientAChoisir({ type: 'encaissement', payload: P.encaissement }, ['cli_2']), true);
  assert.equal(clientAChoisir({ type: 'frais', payload: P.frais }, []), false);
});

test('resumeProposition, msDe', () => {
  assert.equal(resumeProposition({ type: 'sponsor', payload: P.sponsor }).montantDzd, 30000);
  assert.equal(resumeProposition({ type: 'sponsor', payload: P.sponsor }).montantUsdCents, 10000);
  assert.equal(resumeProposition({ type: 'frais', payload: P.frais }).montantDzd, 800);
  assert.equal(resumeProposition({}).montantDzd, 0);
  assert.equal(msDe(5), 5);
  assert.equal(msDe(new Date(7)), 7);
  assert.equal(msDe({ toMillis: () => 9 }), 9);
  assert.equal(msDe({ seconds: 2, nanoseconds: 5e6 }), 2005);
  assert.equal(msDe('x'), null);
  assert.equal(msDe(null), null);
});

test('filtrerPropositions : file (plus ancienne d\'abord) ; décidées (plus récente d\'abord) ; compteurs', () => {
  const l = [
    { id: 'pa_b', statut: 'a_valider', type: 'frais', creeLe: 20 },
    { id: 'pa_a', statut: 'a_valider', type: 'paie', creeLe: 10 },
    { id: 'pa_c', statut: 'validee', type: 'frais', creeLe: 5 },
    { id: 'pa_d', statut: 'refusee', type: 'frais', creeLe: 30 },
  ];
  assert.deepEqual(filtrerPropositions(l).map((p) => p.id), ['pa_a', 'pa_b']);
  assert.deepEqual(filtrerPropositions(l, { statut: 'a_valider', type: 'frais' }).map((p) => p.id), ['pa_b']);
  assert.deepEqual(filtrerPropositions(l, { statut: 'tous' }).map((p) => p.id), ['pa_d', 'pa_b', 'pa_a', 'pa_c']);
  assert.deepEqual(compterParStatut(l), { a_valider: 2, validee: 1, refusee: 1 });
  assert.equal(compteurApresDecision(3), 2);
  assert.equal(compteurApresDecision(0), 0);
  assert.equal(compteurApresDecision(undefined), 0);
});

test('projectionPaie : champs strictement nécessaires, JAMAIS base, primes, retenues ni dossier RH', () => {
  const fiche = { netDzd: 52000, payeDzd: 20000, resteDzd: 32000, baseDzd: 45000, primeEquipeDzd: 7000, retenueAbsenceDzd: 0 };
  const doc = projectionPaie({ employe: { id: 'douaa', nom: ' Douaa  B ', telephone: '0555' }, fiche, solde: { droit: 30, pris: 4, solde: 26 }, mois: '2026-12' });
  assert.deepEqual(doc, { employeId: 'douaa', nom: 'Douaa B', mois: '2026-12', netDzd: 52000, payeDzd: 20000, resteDzd: 32000,
    droitConges: 30, congesPris: 4, soldeConges: 26 });
  for (const k of Object.keys(doc)) assert.ok(CHAMPS_PAIE_ASSISTANT.includes(k));
  assert.equal(JSON.stringify(doc).includes('45000'), false);
  assert.equal(validerProjectionPaie('douaa', doc).ok, true);
  assert.equal(validerProjectionPaie('ryma', doc).ok, false);
  assert.ok(codes(validerProjectionPaie('douaa', { ...doc, baseDzd: 1 })).includes('baseDzd:champ_inconnu'));
  assert.equal(validerProjectionPaie('douaa', { ...doc, netDzd: 1.5 }).ok, false);
  // trop payé : reste négatif accepté
  assert.equal(projectionPaie({ employe: { id: 'x' }, fiche: { netDzd: 1, payeDzd: 5, resteDzd: -4 }, mois: '2026-12' }).resteDzd, -4);
  assert.throws(() => projectionPaie({ employe: { id: 'a/b' }, mois: '2026-12' }));
  assert.throws(() => projectionPaie({ employe: { id: 'x' }, mois: '12-2026' }));
});

test('entreeAudit : id déterministe {proposition}_{action}, refId seulement à la validation, motif seulement au refus', () => {
  assert.deepEqual(entreeAudit({ action: 'creation', propositionId: 'pa_k', type: 'frais', uid: 'u' }),
    { id: 'pa_k_creation', doc: { action: 'creation', propositionId: 'pa_k', type: 'frais', par: 'u', refId: null, motif: null } });
  assert.equal(entreeAudit({ action: 'validation', propositionId: 'pa_k', type: 'frais', uid: 'a' }).doc.refId, 'pa_k');
  assert.equal(entreeAudit({ action: 'refus', propositionId: 'pa_k', type: 'frais', uid: 'a', motif: 'Non' }).doc.motif, 'Non');
  assert.throws(() => entreeAudit({ action: 'suppression', propositionId: 'pa_k', type: 'frais', uid: 'a' }));
  assert.throws(() => entreeAudit({ action: 'creation', propositionId: 'dep_k', type: 'frais', uid: 'a' }));
});

// ---------------------------------------------------------------------------
// Lot 35 (D35) — type `achat_usd` : création seule, validée vers achatsUsd
// ---------------------------------------------------------------------------
test('achat_usd : payload exact (date, usdCents, dzd, plateforme, reference, note), entiers > 0 bornés', () => {
  assert.deepEqual(Object.keys(P.achat_usd).sort(), ['date', 'dzd', 'note', 'plateforme', 'reference', 'usdCents']);
  assert.deepEqual(validerPayload('achat_usd', P.achat_usd), { ok: true, erreurs: [] });
  for (const k of ['usdCents', 'dzd']) {
    for (const v of [0, -1, 1.5, '100', NaN, MAX_MONTANT + 1]) {
      assert.equal(validerPayload('achat_usd', { ...P.achat_usd, [k]: v }).ok, false, `${k}=${v}`);
    }
  }
  assert.ok(codes(validerPayload('achat_usd', { ...P.achat_usd, taux: 250 })).includes('taux:champ_inconnu'));
  const { reference: _r, ...sansRef } = P.achat_usd;
  assert.ok(codes(validerPayload('achat_usd', sansRef)).includes('reference:requis'));
  assert.equal(validerPayload('achat_usd', { ...P.achat_usd, plateforme: 'kraken' }).ok, false);
  for (const pf of ['binance', 'bybit', 'autre']) assert.equal(validerPayload('achat_usd', { ...P.achat_usd, plateforme: pf }).ok, true);
  assert.equal(validerPayload('achat_usd', { ...P.achat_usd, date: '30/06/2026' }).ok, false);
  assert.equal(validerPayload('achat_usd', { ...P.achat_usd, note: 'x'.repeat(301) }).ok, false);
});

test('achat_usd : référence 1..60 caractères [A-Za-z0-9._-] ; taux implicite entre 100 et 1000', () => {
  for (const r of ['', 'a b', 'é', 'x'.repeat(61), 'a/b', null, 5]) {
    assert.equal(validerPayload('achat_usd', { ...P.achat_usd, reference: r }).ok, false, String(r));
  }
  for (const r of ['8123456789', 'histo-2026-06', 'x'.repeat(60), 'A.b_c-1']) {
    assert.equal(validerPayload('achat_usd', { ...P.achat_usd, reference: r }).ok, true, r);
  }
  // dzd/usdCents*100 doit rester dans [100 ; 1000] (limites du taux du CRM)
  assert.equal(validerPayload('achat_usd', { ...P.achat_usd, usdCents: 10000, dzd: 9999 }).ok, false);
  assert.equal(validerPayload('achat_usd', { ...P.achat_usd, usdCents: 10000, dzd: 10000 }).ok, true);
  assert.equal(validerPayload('achat_usd', { ...P.achat_usd, usdCents: 10000, dzd: 100000 }).ok, true);
  assert.equal(validerPayload('achat_usd', { ...P.achat_usd, usdCents: 10000, dzd: 100001 }).ok, false);
});

test('achat_usd : creerProposition + validerProposition (refId = id, collection achatsUsd)', () => {
  const { id, doc } = creerProposition({ type: 'achat_usd', cle: 'achat-histo-2026-06', payload: P.achat_usd, motif: 'Import histo' }, { uid: 'ass' });
  assert.equal(id, 'pa_achat-histo-2026-06');
  assert.equal(doc.statut, 'a_valider');
  assert.equal(validerProposition(id, { ...doc, creeLe: 1, statut: 'validee', refId: id, refCollection: 'achatsUsd', valideePar: 'adm', valideeLe: 2 }).ok, true);
  assert.equal(validerProposition(id, { ...doc, creeLe: 1, statut: 'validee', refId: id, refCollection: 'depenses', valideePar: 'adm', valideeLe: 2 }).ok, false);
});

test('achat_usd : saisieDeValidation → enregistrerAchatUsd (id = proposition, taux = dzd/usd×100, total exact, caisse choisie)', () => {
  const r = saisieDeValidation({ id: 'pa_a1', type: 'achat_usd', payload: P.achat_usd }, { caisseDzd: 'baridimob' });
  assert.equal(r.fonction, 'enregistrerAchatUsd');
  assert.deepEqual(r.saisie, { id: 'pa_a1', date: '2026-06-30', usdCents: 196998, taux: 253.81, totalDzd: 500000, caisseDzd: 'baridimob',
    fournisseur: 'Binance', plateforme: 'binance', reference: 'histo-2026-06' });
  assert.throws(() => saisieDeValidation({ id: 'pa_a1', type: 'achat_usd', payload: P.achat_usd }), /caisse_requise/);
  assert.throws(() => saisieDeValidation({ id: 'pa_a1', type: 'achat_usd', payload: P.achat_usd }, { caisseDzd: 'usdt' }), /caisse_requise/);
  assert.equal(saisieDeValidation({ id: 'pa_a1', type: 'achat_usd', payload: { ...P.achat_usd, plateforme: 'bybit' } }, { caisseDzd: 'liquide' }).saisie.fournisseur, 'Bybit');
  // un achat n'a pas de client à choisir
  assert.equal(clientAChoisir({ type: 'achat_usd', payload: P.achat_usd }, []), false);
});

test('achat_usd : les 7 lignes mensuelles 2026 ont un taux plausible et un total exact', () => {
  const m = [['06', 196998, 500000], ['07', 1075941, 2719200], ['08', 766127, 1921700], ['09', 1340864, 3352431],
    ['10', 1426016, 3639170], ['11', 1140278, 2984779], ['12', 699945, 1889200]];
  let usd = 0; let dzd = 0;
  for (const [mm, u, d] of m) {
    const payload = { date: `2026-${mm}-28`, usdCents: u, dzd: d, plateforme: 'binance', reference: `histo-2026-${mm}`, note: '' };
    assert.equal(validerPayload('achat_usd', payload).ok, true, mm);
    const s = saisieDeValidation({ id: `pa_a${mm}`, type: 'achat_usd', payload }, { caisseDzd: 'baridimob' }).saisie;
    assert.ok(s.taux > 240 && s.taux < 285, `${mm} ${s.taux}`);
    assert.equal(s.totalDzd, d);
    usd += u; dzd += d;
  }
  assert.equal(usd, 6646169);
  assert.equal(dzd, 17006480);
});

test('achat_usd : resumeProposition (montants, plateforme, référence, taux)', () => {
  const r = resumeProposition({ type: 'achat_usd', payload: P.achat_usd });
  assert.equal(r.montantDzd, 500000);
  assert.equal(r.montantUsdCents, 196998);
  assert.equal(r.plateforme, 'binance');
  assert.equal(r.reference, 'histo-2026-06');
  assert.equal(r.taux, 253.81);
  assert.equal(r.date, '2026-06-30');
});

test('dateVerrouilleeAchat : strictement avant le verrou caisses.depuis (jamais contourné)', () => {
  assert.equal(dateVerrouilleeAchat('2026-06-30', '2026-12-01'), true);
  assert.equal(dateVerrouilleeAchat('2026-12-01', '2026-12-01'), false);
  assert.equal(dateVerrouilleeAchat('2026-12-02', '2026-12-01'), false);
  assert.equal(dateVerrouilleeAchat('2026-06-30', null), false);
});

test('planifierLotAchats : séparation validables / bloquées (verrou, doublon de référence, doublon dans le lot) — rien n\'est contourné', () => {
  const mk = (n, over = {}) => ({ id: `pa_${n}`, type: 'achat_usd', statut: 'a_valider', payload: { ...P.achat_usd, reference: `r-${n}`, date: '2026-12-10', ...over } });
  const props = [mk('a'), mk('b', { date: '2026-06-30' }), mk('c'), mk('d', { reference: 'r-a' }), mk('e', { reference: 'deja' }),
    { id: 'pa_f', type: 'frais', statut: 'a_valider', payload: P.frais }];
  const r = planifierLotAchats(props, { depuis: '2026-12-01', achatsUsd: [{ id: 'ach_1', reference: 'deja' }, { id: 'pa_c', reference: 'r-c' }] });
  assert.deepEqual(r.aValider.map((p) => p.id), ['pa_a', 'pa_c']);
  assert.deepEqual(r.bloquees.map((b) => [b.prop.id, b.raison]), [['pa_b', 'date_verrouillee'], ['pa_d', 'doublon_lot'], ['pa_e', 'doublon_reference']]);
  // sans verrou : plus de blocage par date
  assert.equal(planifierLotAchats([mk('b', { date: '2026-06-30' })], { depuis: null, achatsUsd: [] }).aValider.length, 1);
});

// ---------------------------------------------------------------------------
// D38 — type `client_pages` (création seule « à valider ») : ajoute / met à jour une page dans clients/{id}.pages
// ---------------------------------------------------------------------------
test('client_pages : payload exact {clientId, action, page{5 champs}, note} ; tout écart refusé', () => {
  assert.equal(validerPayload('client_pages', P.client_pages).ok, true);
  assert.equal(validerPayload('client_pages', { ...P.client_pages, action: 'modifier' }).ok, true);
  assert.equal(validerPayload('client_pages', { ...P.client_pages, page: { ...P.client_pages.page, lien: '', principale: false } }).ok, true);
  const cas = [
    [{ ...P.client_pages, clientId: null }, 'clientId:requis'],
    [{ ...P.client_pages, clientId: 'a b' }, 'clientId:requis'],
    [{ ...P.client_pages, action: 'supprimer' }, 'action:valeur_inconnue'],
    [{ ...P.client_pages, action: undefined }, 'action:requis'],
    [{ ...P.client_pages, extra: 1 }, 'extra:champ_inconnu'],
    [{ ...P.client_pages, note: 'x'.repeat(301) }, 'note:trop_long'],
    [{ ...P.client_pages, page: null }, 'page:requis'],
    [{ ...P.client_pages, page: { ...P.client_pages.page, plateforme: 'youtube' } }, 'page.plateforme:valeur_inconnue'],
    [{ ...P.client_pages, page: { ...P.client_pages.page, pageId: '' } }, 'page.pageId:requis'],
    [{ ...P.client_pages, page: { ...P.client_pages.page, pageId: 'x'.repeat(65) } }, 'page.pageId:trop_long'],
    [{ ...P.client_pages, page: { ...P.client_pages.page, nom: 'x'.repeat(121) } }, 'page.nom:trop_long'],
    [{ ...P.client_pages, page: { ...P.client_pages.page, lien: 'http://x.dz' } }, 'page.lien:lien_invalide'],
    [{ ...P.client_pages, page: { ...P.client_pages.page, principale: 'oui' } }, 'page.principale:valeur_inconnue'],
    [{ ...P.client_pages, page: { ...P.client_pages.page, extra: 1 } }, 'page.extra:champ_inconnu'],
    [{ ...P.client_pages, page: { plateforme: 'facebook', pageId: '1', nom: 'N', principale: false } }, 'page.lien:requis'],
  ];
  for (const [payload, attendu] of cas) assert.ok(codes(validerPayload('client_pages', payload)).includes(attendu), `${attendu} ← ${JSON.stringify(payload)}`);
});

test('client_pages : creerProposition, cible = clients, refId = id du CLIENT à la validation', () => {
  const { id, doc } = creerProposition({ type: 'client_pages', cle: 'pages-nour-k7q2x9', payload: P.client_pages, motif: 'Gestionnaire Meta' }, { uid: 'u_assistant' });
  assert.equal(id, 'pa_pages-nour-k7q2x9');
  assert.equal(doc.type, 'client_pages');
  const base = { ...doc, creeLe: 1 };
  assert.equal(validerProposition(id, base).ok, true);
  const decidee = { ...base, statut: 'validee', refId: 'cli_1', refCollection: 'clients', valideePar: 'u', valideeLe: 2 };
  assert.equal(validerProposition(id, decidee).ok, true);
  assert.equal(validerProposition(id, { ...decidee, refId: id }).ok, false, 'refId = id de la proposition : refusé pour ce type');
  assert.equal(validerProposition(id, { ...decidee, refCollection: 'depenses' }).ok, false);
});

test('client_pages : saisieDeValidation = appel de la logique existante (modifier les pages du client), aucune caisse', () => {
  const prop = { id: 'pa_x', type: 'client_pages', payload: P.client_pages };
  const a = saisieDeValidation(prop);
  assert.equal(a.fonction, 'appliquerPageClient');
  assert.deepEqual(a.saisie, { propositionId: 'pa_x', clientId: 'cli_1', action: 'ajouter', page: P.client_pages.page });
  assert.throws(() => saisieDeValidation({ ...prop, id: 'x' }), /id_invalide/);
});

test('client_pages : entreeAudit de validation porte le refId fourni (client) ; clientAChoisir : non concerné', () => {
  assert.equal(entreeAudit({ action: 'validation', propositionId: 'pa_x', type: 'client_pages', uid: 'u', refId: 'cli_1' }).doc.refId, 'cli_1');
  assert.equal(entreeAudit({ action: 'validation', propositionId: 'pa_x', type: 'frais', uid: 'u' }).doc.refId, 'pa_x');
  assert.equal(clientAChoisir({ type: 'client_pages', payload: P.client_pages }, new Set()), false);
});

test('client_pages : resumeProposition donne client, action, page (plateforme, identifiant, nom, lien, principale)', () => {
  const r = resumeProposition({ type: 'client_pages', payload: P.client_pages, motif: 'm' });
  assert.equal(r.type, 'client_pages');
  assert.equal(r.clientId, 'cli_1');
  assert.equal(r.action, 'ajouter');
  assert.deepEqual(r.page, P.client_pages.page);
  assert.equal(r.montantDzd, 0);
});
