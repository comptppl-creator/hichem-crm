// Argent : settings (verrou), encaissements, ventes, dépenses, achatsUsd, mouvementsCaisse.
import { test } from 'node:test';
import { env, U, nid, seed, maj, ok, ko, lire, creer, modifier, supprimer, sans, SETTINGS, AVANT_VERROU, NOW } from './helpers.mjs';
import { encaissement, vente, depense, achatUsd, ajustement, transfert } from './fabriques.mjs';

await env();
const P = (c) => `${c}/${nid(c.slice(0, 3))}`;

// ---------------------------------------------------------------- settings
test('settings : l\'équipe ne peut pas écrire les réglages (ni décaler le verrou)', async () => {
  await ko(modifier(U.douaa, 'settings/general', { 'caisses.depuis': '2000-01-01', ...maj(U.douaa) }));
  await ko(creer(U.douaa, 'settings/general', SETTINGS));
});
test('settings : admin réécrit les réglages valides', async () => {
  await ok(creer(U.admin, 'settings/general', SETTINGS));
});
test('settings : admin, taux négatif / caisses sans depuis / doc ≠ general refusés', async () => {
  await ko(creer(U.admin, 'settings/general', { ...SETTINGS, tauxAchat: -1 }));
  await ko(creer(U.admin, 'settings/general', { ...SETTINGS, caisses: { ...SETTINGS.caisses, depuis: null } }));
  await ko(creer(U.admin, 'settings/general', { ...SETTINGS, caisses: { ...SETTINGS.caisses, liquideDzd: 10.5 } }));
  await ko(creer(U.admin, 'settings/autre', SETTINGS));
});
test('settings : modelesWhatsApp (lot 26) facultatif : admin l\'écrit, l\'équipe le lit mais ne l\'écrit pas', async () => {
  await ok(creer(U.admin, 'settings/general', SETTINGS));                 // absent : valide (anciens documents)
  const avec = { ...SETTINGS, modelesWhatsApp: { rappel: 'Cher {client}, {montant} le {date}.', finSponsor: '', bienvenue: '', renouvellement: '' } };
  await ok(creer(U.admin, 'settings/general', avec));
  await ok(lire(U.douaa, 'settings/general'));
  await ko(creer(U.douaa, 'settings/general', avec));
  await ko(modifier(U.douaa, 'settings/general', { 'modelesWhatsApp.rappel': 'piraté', ...maj(U.douaa) }));
});
test('settings : rappelVendredi + lienAssistant (lot 36) acceptés SANS changement de règle : admin écrit, équipe lit, ne modifie ni l\'un ni l\'autre', async () => {
  const avec = { ...SETTINGS, lienAssistant: 'https://wa.me/213555000111', rappelVendredi: { semaine: '2026-12-18', faitLe: NOW, reporteJusqua: 0 } };
  await ok(creer(U.admin, 'settings/general', avec));
  await ok(creer(U.admin, 'settings/general', { ...SETTINGS, lienAssistant: '', rappelVendredi: { semaine: '', faitLe: 0, reporteJusqua: 0 } }));
  await ok(creer(U.admin, 'settings/general', SETTINGS));                 // champs absents : anciens documents toujours valides
  await ok(lire(U.douaa, 'settings/general'));
  await ko(creer(U.douaa, 'settings/general', avec));
  await ko(modifier(U.douaa, 'settings/general', { 'rappelVendredi.semaine': '2026-12-18', ...maj(U.douaa) }));
  await ko(modifier(U.douaa, 'settings/general', { lienAssistant: 'https://pirate.example', ...maj(U.douaa) }));
  await ok(lire(U.assistant, 'settings/general'));
  await ko(creer(U.assistant, 'settings/general', avec));
});
test('settings : entreprise (en-tête des documents) et budgetsDepenses acceptés par les règles, lisibles par l\'équipe', async () => {
  const complet = { ...SETTINGS, entreprise: { nom: 'Agence', telephone: '0770 00 00 00', adresse: 'Alger' },
    budgetsDepenses: { loyer: 100000, transport: 0 } };
  await ok(creer(U.admin, 'settings/general', complet));
  await ko(creer(U.douaa, 'settings/general', complet));
  await ok(lire(U.douaa, 'settings/general'));
  await ok(creer(U.admin, 'settings/general', SETTINGS)); // état de référence rétabli pour les autres fichiers
});
test('settings : suppression refusée (admin compris)', async () => {
  await ko(supprimer(U.admin, 'settings/general'));
});

// ---------------------------------------------------------------- encaissements
test('encaissement : équipe, valide (liquide puis usdt) autorisé', async () => {
  await ok(creer(U.douaa, P('encaissements'), encaissement(U.douaa)));
  await ok(creer(U.douaa, P('encaissements'), encaissement(U.douaa, { caisse: 'usdt', montantUsdCents: 4000 })));
});
for (const [nom, fab] of [
  ['date avant le verrou', (u) => encaissement(u, { date: AVANT_VERROU })],
  ['usdt sans centimes', (u) => encaissement(u, { caisse: 'usdt', montantUsdCents: 0 })],
  ['liquide avec centimes', (u) => encaissement(u, { montantUsdCents: 100 })],
  ['montant 0', (u) => encaissement(u, { montantDzd: 0 })],
  ['montant négatif', (u) => encaissement(u, { montantDzd: -1000 })],
  ['montant flottant', (u) => encaissement(u, { montantDzd: 1000.5 })],
  ['montant en texte', (u) => encaissement(u, { montantDzd: '1000' })],
  ['caisse inconnue', (u) => encaissement(u, { caisse: 'banque' })],
  ['champ manquant', (u) => sans(encaissement(u), 'operationId')],
  ['champ en trop', (u) => encaissement(u, { rembourse: true })],
  ['createdBy ≠ auth.uid', (u) => encaissement(u, { createdBy: U.ryma })],
  ['import par l\'équipe', (u) => encaissement(u, { source: 'import' })],
  ['date mal formée', (u) => encaissement(u, { date: '2026-1-5' })],
]) {
  test(`encaissement : équipe, refusé — ${nom}`, async () => { await ko(creer(U.douaa, P('encaissements'), fab(U.douaa))); });
}
test('encaissement : admin, date avant le verrou refusée ; import admin avant le verrou autorisé', async () => {
  await ko(creer(U.admin, P('encaissements'), encaissement(U.admin, { date: AVANT_VERROU })));
  await ok(creer(U.admin, P('encaissements'), encaissement(U.admin, { date: AVANT_VERROU, source: 'import', createdAt: 1_600_000_000_000 })));
});
test('encaissement : admin modifie le montant (autorisé) mais pas la date avant le verrou', async () => {
  const p = P('encaissements'); await seed(p, encaissement(U.douaa));
  await ok(modifier(U.admin, p, { montantDzd: 9000, ...maj(U.admin) }));
  await ko(modifier(U.admin, p, { date: AVANT_VERROU, ...maj(U.admin) }));
  await ko(modifier(U.admin, p, { montantDzd: -9000, ...maj(U.admin) }));
});
test('encaissement : équipe ne modifie ni ne supprime', async () => {
  const p = P('encaissements'); await seed(p, encaissement(U.douaa));
  await ko(modifier(U.douaa, p, { montantDzd: 1, ...maj(U.douaa) }));
  await ko(supprimer(U.douaa, p));
});

// ---------------------------------------------------------------- ventes
test('vente : équipe, valide autorisée', async () => { await ok(creer(U.douaa, P('ventes'), vente(U.douaa))); });
for (const [nom, fab] of [
  ['prix 0', (u) => vente(u, { prixDzd: 0 })],
  ['prix négatif', (u) => vente(u, { prixDzd: -10 })],
  ['prix flottant', (u) => vente(u, { prixDzd: 10.5 })],
  ['type inconnu', (u) => vente(u, { type: 'cadeau' })],
  ['clientId vide', (u) => vente(u, { clientId: '' })],
  ['createdBy ≠ auth.uid', (u) => vente(u, { createdBy: U.ryma })],
  ['import par l\'équipe', (u) => vente(u, { source: 'import' })],
  ['trop de champs', (u) => vente(u, { a: 1, b: 2, c: 3, d: 4 })],
  ['date avant le verrou (audit)', (u) => vente(u, { date: AVANT_VERROU })],
  ['note trop longue (audit)', (u) => vente(u, { note: 'x'.repeat(301) })],
]) {
  test(`vente : équipe, refusée — ${nom}`, async () => { await ko(creer(U.douaa, P('ventes'), fab(U.douaa))); });
}
test('vente : admin corrige le prix (autorisé), prix négatif refusé', async () => {
  const p = P('ventes'); await seed(p, vente(U.douaa));
  await ok(modifier(U.admin, p, { prixDzd: 4000, ...maj(U.admin) }));
  await ko(modifier(U.admin, p, { prixDzd: -4000, ...maj(U.admin) }));
});

// ---------------------------------------------------------------- dépenses
test('dépense : équipe hors paie autorisée (liquide et usdt)', async () => {
  await ok(creer(U.douaa, P('depenses'), depense(U.douaa)));
  await ok(creer(U.douaa, P('depenses'), depense(U.douaa, { caisse: 'usdt', montantUsdCents: 1006, montantDzd: 2565 })));
});
for (const cat of ['salaire', 'acompte', 'prime', 'avance_salaire']) {
  test(`dépense : équipe, catégorie de paie « ${cat} » refusée`, async () => {
    await ko(creer(U.douaa, P('depenses'), depense(U.douaa, { categorie: cat, employeId: 'douaa', periode: '2026-12' })));
  });
}
for (const [nom, fab] of [
  ['date avant le verrou', (u) => depense(u, { date: AVANT_VERROU })],
  ['catégorie inconnue', (u) => depense(u, { categorie: 'cadeau' })],
  ['montant 0', (u) => depense(u, { montantDzd: 0 })],
  ['montant flottant', (u) => depense(u, { montantDzd: 99.9 })],
  ['usdt sans centimes', (u) => depense(u, { caisse: 'usdt' })],
  ['champ manquant', (u) => sans(depense(u), 'avanceId')],
  ['rattachée à une avance', (u) => depense(u, { avanceId: 'av_1' })],
  ['rattachée à une charge fixe', (u) => depense(u, { chargeFixeId: 'cf_1' })],
  ['periode mal formée', (u) => depense(u, { periode: '2026-12-01' })],
  ['import par l\'équipe', (u) => depense(u, { source: 'import' })],
]) {
  test(`dépense : équipe, refusée — ${nom}`, async () => { await ko(creer(U.douaa, P('depenses'), fab(U.douaa))); });
}
test('dépense : admin, salaire avec employé et mois autorisé ; sans employé ou sans mois refusé', async () => {
  await ok(creer(U.admin, P('depenses'), depense(U.admin, { categorie: 'salaire', employeId: 'douaa', periode: '2026-12' })));
  await ko(creer(U.admin, P('depenses'), depense(U.admin, { categorie: 'salaire', employeId: null, periode: '2026-12' })));
  await ko(creer(U.admin, P('depenses'), depense(U.admin, { categorie: 'salaire', employeId: 'douaa', periode: null })));
});
test('dépense : admin, charge fixe et avance autorisées', async () => {
  await ok(creer(U.admin, P('depenses'), depense(U.admin, { categorie: 'loyer', chargeFixeId: 'cf_1' })));
  await ok(creer(U.admin, P('depenses'), depense(U.admin, { categorie: 'avance_salaire', avanceId: 'av_1', employeId: 'douaa', periode: '2026-12' })));
});
test('dépense : équipe, transformer une dépense en salaire par update partiel : refusé', async () => {
  const p = P('depenses'); await seed(p, depense(U.douaa));
  await ko(modifier(U.douaa, p, { categorie: 'salaire', employeId: 'douaa', periode: '2026-12', ...maj(U.douaa) }));
});
test('dépense : admin, date déplacée avant le verrou refusée', async () => {
  const p = P('depenses'); await seed(p, depense(U.douaa));
  await ko(modifier(U.admin, p, { date: AVANT_VERROU, ...maj(U.admin) }));
});

// ---------------------------------------------------------------- achatsUsd
test('achat USD : admin valide autorisé ; équipe refusée', async () => {
  await ok(creer(U.admin, P('achatsUsd'), achatUsd(U.admin)));
  await ko(creer(U.douaa, P('achatsUsd'), achatUsd(U.douaa)));
});
for (const [nom, fab] of [
  ['date avant le verrou', (u) => achatUsd(u, { date: AVANT_VERROU })],
  ['usdCents 0', (u) => achatUsd(u, { usdCents: 0 })],
  ['usdCents flottant', (u) => achatUsd(u, { usdCents: 10.5 })],
  ['taux 0', (u) => achatUsd(u, { taux: 0 })],
  ['total négatif', (u) => achatUsd(u, { totalDzd: -1 })],
  ['caisse usdt', (u) => achatUsd(u, { caisseDzd: 'usdt' })],
]) {
  test(`achat USD : admin, refusé — ${nom}`, async () => { await ko(creer(U.admin, P('achatsUsd'), fab(U.admin))); });
}
test('achat USD : admin, date déplacée avant le verrou refusée', async () => {
  const p = P('achatsUsd'); await seed(p, achatUsd(U.admin));
  await ko(modifier(U.admin, p, { date: AVANT_VERROU, ...maj(U.admin) }));
  await ok(modifier(U.admin, p, { fournisseur: 'X', ...maj(U.admin) }));
});

// ---------------------------------------------------------------- mouvementsCaisse
test('mouvement : admin, ajustement et transfert valides autorisés ; équipe refusée', async () => {
  await ok(creer(U.admin, P('mouvementsCaisse'), ajustement(U.admin)));
  await ok(creer(U.admin, P('mouvementsCaisse'), transfert(U.admin)));
  await ko(creer(U.douaa, P('mouvementsCaisse'), ajustement(U.douaa)));
});
for (const [nom, fab] of [
  ['ajustement à 0', (u) => ajustement(u, { montant: 0 })],
  ['ajustement flottant', (u) => ajustement(u, { montant: 1.5 })],
  ['ajustement sans motif', (u) => ajustement(u, { motif: '' })],
  ['transfert de = vers', (u) => transfert(u, { vers: 'liquide' })],
  ['transfert vers usdt', (u) => transfert(u, { vers: 'usdt' })],
  ['transfert négatif', (u) => transfert(u, { montant: -100 })],
  ['type inconnu', (u) => ajustement(u, { type: 'cadeau' })],
  ['date avant le verrou', (u) => ajustement(u, { date: AVANT_VERROU })],
]) {
  test(`mouvement : admin, refusé — ${nom}`, async () => { await ko(creer(U.admin, P('mouvementsCaisse'), fab(U.admin))); });
}
test('mouvement : non modifiable même par l\'admin', async () => {
  const p = P('mouvementsCaisse'); await seed(p, ajustement(U.admin));
  await ko(modifier(U.admin, p, { montant: 100000, ...maj(U.admin) }));
});
void NOW;

test('settings : admin, nouveaux sous-champs de primes (mode, classique, encadrement) autorisés', async () => {
  await ok(creer(U.admin, 'settings/general', {
    ...SETTINGS,
    primes: {
      ...SETTINGS.primes, mode: 'classique',
      classique: {
        tarifTacheDzd: 100, bareme: [{ min: 50, primeDzd: 2000 }, { min: 100, primeDzd: 5000 }],
        encadrement: { actif: true, tarifTacheDzd: 20, bareme: [], objectifPrimeDzd: 3000 },
      },
    },
  }));
  await ok(creer(U.admin, 'settings/general', SETTINGS));
});
test('settings : l\'équipe ne peut pas modifier les primes', async () => {
  await ko(modifier(U.douaa, 'settings/general', { 'primes.mode': 'equipe', ...maj(U.douaa) }));
});

test('vente (audit) : admin ne déplace pas une vente avant le verrou ; import admin autorisé', async () => {
  const p = P('ventes'); await seed(p, vente(U.douaa));
  await ko(modifier(U.admin, p, { date: AVANT_VERROU, ...maj(U.admin) }));
  await ok(creer(U.admin, P('ventes'), vente(U.admin, { date: AVANT_VERROU, source: 'import', createdAt: 1_600_000_000_000 })));
});
