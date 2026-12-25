import test from 'node:test';
import assert from 'node:assert/strict';
import {
  codeCourt, numeroDocument, enteteEntreprise, donneesRecu, lienWhatsAppDocument, releveClient,
} from '../../src/core/documents.js';

const client = { id: 'cli_1', nom: 'Sami', telephone: '0555 12 34 56', soldeOuvertureDzd: 1000, soldeDzd: 0 };
const operations = [
  { id: 'ope_a', clientId: 'cli_1', libelle: 'Pack 7 jours', plateforme: 'meta', prixDzd: 30000, dureeJours: 7, date: '2026-12-05',
    jourExecution: '2026-12-06', createdAt: 100, statut: 'lance' },
  { id: 'ope_x', clientId: 'cli_1', libelle: 'Raté', prixDzd: 9999, date: '2026-12-07', createdAt: 150, statut: 'probleme' },
];
const ventes = [{ id: 'ven_a', clientId: 'cli_1', type: 'studio', libelle: 'Shooting', prixDzd: 5000, date: '2026-12-09', createdAt: 300 }];
const encaissements = [
  { id: 'enc_a', clientId: 'cli_1', caisse: 'liquide', montantDzd: 20000, date: '2026-12-06', createdAt: 200, note: 'acompte' },
  { id: 'enc_b', clientId: 'cli_1', caisse: 'baridimob', montantDzd: 16000, date: '2026-12-12', createdAt: 400 },
];
const d = { client, operations, ventes, encaissements, reglages: { nomEntreprise: 'Hichem Sponsor', entreprise: { nom: ' Agence H ', telephone: '0770', adresse: 'Alger' } } };

test('codeCourt : déterministe, 4 caractères [0-9A-Z], varie avec l\'entrée', () => {
  assert.equal(codeCourt('enc_a'), codeCourt('enc_a'));
  assert.match(codeCourt('enc_a'), /^[0-9A-Z]{4}$/);
  assert.notEqual(codeCourt('enc_a'), codeCourt('enc_b'));
  assert.match(codeCourt(undefined), /^[0-9A-Z]{4}$/);
});

test('numeroDocument : R- pour un paiement, F- sinon, jamais aléatoire', () => {
  const n = numeroDocument('encaissement', { id: 'enc_a', date: '2026-12-06' });
  assert.match(n, /^R-20261206-[0-9A-Z]{4}$/);
  assert.equal(n, numeroDocument('encaissement', { id: 'enc_a', date: '2026-12-06' }));
  assert.match(numeroDocument('operation', { id: 'ope_a', date: '2026-12-05' }), /^F-20261205-[0-9A-Z]{4}$/);
  assert.match(numeroDocument('vente', { id: 'v', date: 'faux' }), /^F-00000000-/);
});

test('enteteEntreprise : champs nettoyés, repli sur nomEntreprise', () => {
  assert.deepEqual(enteteEntreprise(d.reglages), { nom: 'Agence H', telephone: '0770', adresse: 'Alger' });
  assert.deepEqual(enteteEntreprise({ nomEntreprise: 'Hichem Sponsor' }), { nom: 'Hichem Sponsor', telephone: '', adresse: '' });
  assert.deepEqual(enteteEntreprise({ nomEntreprise: 'X', entreprise: { nom: '  ' } }).nom, 'X');
  assert.deepEqual(enteteEntreprise(null), { nom: '', telephone: '', adresse: '' });
});

test('donneesRecu : encaissement → montant, reste dû après ce paiement', () => {
  const r = donneesRecu('encaissement', 'enc_a', d);
  assert.equal(r.numero, numeroDocument('encaissement', encaissements[0]));
  assert.equal(r.montantDzd, 20000);
  // ouverture 1000 + 30000 (06 : ope) − 20000 = 11000
  assert.equal(r.resteDuDzd, 11000);
  assert.equal(r.client.nom, 'Sami');
  assert.equal(r.entreprise.nom, 'Agence H');
  assert.equal(r.lignes[0].cle, 'paiement');
  const dernier = donneesRecu('encaissement', 'enc_b', d);
  assert.equal(dernier.resteDuDzd, 1000 + 30000 + 5000 - 20000 - 16000);
});

test('donneesRecu : sponsoring et vente', () => {
  const o = donneesRecu('operation', 'ope_a', d);
  assert.equal(o.montantDzd, 30000);
  assert.equal(o.resteDuDzd, 31000);
  assert.deepEqual([o.lignes[0].libelle, o.lignes[0].dureeJours, o.lignes[0].debut], ['Pack 7 jours', 7, '2026-12-06']);
  assert.equal(o.annule, false);
  assert.equal(donneesRecu('operation', 'ope_x', d).annule, true);
  const v = donneesRecu('vente', 'ven_a', d);
  assert.equal(v.montantDzd, 5000);
  assert.equal(v.resteDuDzd, 1000 + 30000 - 20000 + 5000);
});

test('donneesRecu : document absent, d\'un autre client, type inconnu → null', () => {
  assert.equal(donneesRecu('encaissement', 'nope', d), null);
  assert.equal(donneesRecu('encaissement', 'enc_a', { ...d, client: { ...client, id: 'autre' } }), null);
  assert.equal(donneesRecu('bidon', 'enc_a', d), null);
  assert.equal(donneesRecu('encaissement', 'enc_a', {}), null);
});

test('lienWhatsAppDocument : numéro lisible → wa.me/213…, sinon wa.me sans destinataire', () => {
  assert.equal(lienWhatsAppDocument('0555 12 34 56', 'Bonjour é&'), 'https://wa.me/213555123456?text=Bonjour%20%C3%A9%26');
  assert.equal(lienWhatsAppDocument('', 'Salut'), 'https://wa.me/?text=Salut');
  assert.equal(lienWhatsAppDocument('12', 'x'), 'https://wa.me/?text=x');
});

test('releveClient : tout l\'historique sans bornes', () => {
  const r = releveClient(d);
  assert.equal(r.soldeDebutDzd, 0);
  assert.equal(r.soldeFinDzd, 0 + 1000 + 30000 + 5000 - 20000 - 16000);
  assert.equal(r.lignes.length, 6); // ouverture + ope_a + ope_x (problème : débit 0) + ven_a + 2 encaissements
  assert.equal(r.lignes.at(-1).soldeDzd, r.soldeFinDzd);
});

test('releveClient : période — solde d\'ouverture avant du, solde à la fin de au', () => {
  const r = releveClient(d, { du: '2026-12-07', au: '2026-12-10' });
  assert.equal(r.soldeDebutDzd, 11000);
  assert.deepEqual(r.lignes.map((l) => l.ref?.id), ['ope_x', 'ven_a']);
  assert.equal(r.totalDebitDzd, 5000);
  assert.equal(r.totalCreditDzd, 0);
  assert.equal(r.soldeFinDzd, 16000);
  assert.equal(r.soldeDebutDzd + r.totalDebitDzd - r.totalCreditDzd, r.soldeFinDzd);
  const vide = releveClient(d, { du: '2027-01-01', au: '2027-02-01' });
  assert.deepEqual([vide.lignes.length, vide.soldeDebutDzd, vide.soldeFinDzd], [0, 0, 0]);
  const apres = releveClient(d, { du: '2026-12-13' });
  assert.deepEqual([apres.lignes.length, apres.soldeDebutDzd, apres.soldeFinDzd], [0, 0, 0]);
  assert.equal(releveClient(d, { au: '2026-12-05' }).soldeFinDzd, 31000);
});

test('releveClient : le solde cumulé de chaque ligne se réconcilie', () => {
  const r = releveClient(d, { du: '2026-12-06', au: '2026-12-12' });
  let s = r.soldeDebutDzd;
  for (const l of r.lignes) { s += l.debitDzd - l.creditDzd; assert.equal(s, l.soldeDzd); }
  assert.equal(s, r.soldeFinDzd);
});

test('facture et reçu d’une saisie « avec paiement » : le reste dû tient compte du paiement du même instant', () => {
  const client = { id: 'c1', nom: 'Client essai', soldeDzd: 3000 };
  const operations = [{ id: 'ope_1', clientId: 'c1', date: '2026-11-10', createdAt: 1_800_000_000_000, prixDzd: 5000, statut: 'lance' }];
  const encaissements = [{ id: 'enc_1', clientId: 'c1', date: '2026-11-10', createdAt: 1_800_000_000_000, montantDzd: 2000, caisse: 'liquide' }];
  const src = { client, operations, ventes: [], encaissements, reglages: {} };
  assert.equal(donneesRecu('operation', 'ope_1', src).resteDuDzd, 3000);
  assert.equal(donneesRecu('encaissement', 'enc_1', src).resteDuDzd, 3000);
});
