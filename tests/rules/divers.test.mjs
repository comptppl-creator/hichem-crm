// clients, offres, comptesPub, pubPaiements, pixels, reclamations, équipe/paie, journal, imports.
import { test } from 'node:test';
import { env, U, nid, seed, maj, ok, ko, creer, modifier, supprimer, lire, sans, NOW } from './helpers.mjs';
import * as F from './fabriques.mjs';

await env();
const P = (c) => `${c}/${nid(c.slice(0, 3))}`;

// ---------------------------------------------------------------- clients
test('client : équipe, création soldes à 0 autorisée ; solde d\'ouverture ≠ 0 refusé', async () => {
  await ok(creer(U.douaa, P('clients'), F.client(U.douaa)));
  await ko(creer(U.douaa, P('clients'), F.client(U.douaa, { soldeOuvertureDzd: 5000 })));
  await ko(creer(U.douaa, P('clients'), F.client(U.douaa, { soldeDzd: -5000 })));
});
test('client : admin, création avec solde d\'ouverture autorisée', async () => {
  await ok(creer(U.admin, P('clients'), F.client(U.admin, { soldeOuvertureDzd: 5000, soldeDzd: 5000, detteDepuis: '2026-12-01' })));
});
for (const [nom, fab] of [
  ['nom vide', (u) => F.client(u, { nom: '' })],
  ['nom trop long', (u) => F.client(u, { nom: 'x'.repeat(81) })],
  ['studio non booléen', (u) => F.client(u, { studio: 'oui' })],
  ['solde flottant', (u) => F.client(u, { soldeDzd: 0.5 })],
  ['plafond négatif', (u) => F.client(u, { creditMaxDzd: -1 })],
  ['promesse sans date', (u) => F.client(u, { promesse: { montantDzd: 100 } })],
  ['champ requis manquant', (u) => sans(F.client(u), 'archive')],
  ['createdBy ≠ auth.uid', (u) => F.client(u, { createdBy: U.ryma })],
  ['import par l\'équipe', (u) => F.client(u, { source: 'import' })],
]) {
  test(`client : équipe, création refusée — ${nom}`, async () => { await ko(creer(U.douaa, P('clients'), fab(U.douaa))); });
}
test('client : équipe ne modifie pas le solde d\'ouverture ; admin oui', async () => {
  const p = P('clients'); await seed(p, F.client(U.douaa));
  await ko(modifier(U.douaa, p, { soldeOuvertureDzd: -10000, ...maj(U.douaa) }));
  await ok(modifier(U.admin, p, { soldeOuvertureDzd: -10000, ...maj(U.admin) }));
});
test('client : équipe, relance / promesse autorisées ; source et createdBy immuables', async () => {
  const p = P('clients'); await seed(p, F.client(U.douaa));
  await ok(modifier(U.ryma, p, { derniereRelance: '2026-12-17', promesse: { date: '2026-12-20', montantDzd: 3000 }, ...maj(U.ryma) }));
  await ko(modifier(U.ryma, p, { source: 'import', ...maj(U.ryma) }));
  await ko(modifier(U.ryma, p, { createdBy: U.ryma, ...maj(U.ryma) }));
});

// ---------------------------------------------------------------- offres
test('offre : admin valide autorisée ; prix négatif / durée 400 refusés', async () => {
  await ok(creer(U.admin, P('offres'), F.offre(U.admin)));
  await ko(creer(U.admin, P('offres'), F.offre(U.admin, { prixDzd: -1 })));
  await ko(creer(U.admin, P('offres'), F.offre(U.admin, { dureeJours: 400 })));
  await ko(creer(U.admin, P('offres'), F.offre(U.admin, { budgetUsdCents: 1.5 })));
});

// ---------------------------------------------------------------- comptesPub
test('compte pub : équipe met à jour le solde dû : autorisé', async () => {
  const p = P('comptesPub'); await seed(p, F.comptePub(U.admin));
  await ok(modifier(U.douaa, p, { soldeDuUsdCents: 2500, soldeMisAJourLe: Date.now(), ...maj(U.douaa) }));
});
test('compte pub : équipe, solde négatif / seuil / plateforme / sans date : refusés', async () => {
  const p = P('comptesPub'); await seed(p, F.comptePub(U.admin));
  await ko(modifier(U.douaa, p, { soldeDuUsdCents: -1, soldeMisAJourLe: Date.now(), ...maj(U.douaa) }));
  await ko(modifier(U.douaa, p, { soldeDuUsdCents: 10.5, soldeMisAJourLe: Date.now(), ...maj(U.douaa) }));
  await ko(modifier(U.douaa, p, { seuilUsdCents: 0, ...maj(U.douaa) }));
  await ko(modifier(U.douaa, p, { soldeDuUsdCents: 2500, plateforme: 'tiktok', soldeMisAJourLe: Date.now(), ...maj(U.douaa) }));
  await ko(modifier(U.douaa, p, { soldeDuUsdCents: 2500, ...maj(U.douaa) }));
});

// ---------------------------------------------------------------- pubPaiements
test('paiement pub : équipe, valide autorisé ; montant 0 / flottant / trop de champs refusés', async () => {
  await ok(creer(U.douaa, P('pubPaiements'), F.pubPaiement(U.douaa)));
  await ko(creer(U.douaa, P('pubPaiements'), F.pubPaiement(U.douaa, { usdCents: 0 })));
  await ko(creer(U.douaa, P('pubPaiements'), F.pubPaiement(U.douaa, { usdCents: 10.06 })));
  await ko(creer(U.douaa, P('pubPaiements'), F.pubPaiement(U.douaa, { a: 1, b: 2, c: 3, d: 4, e: 5 })));
  await ko(creer(U.douaa, P('pubPaiements'), F.pubPaiement(U.douaa, { createdBy: U.ryma })));
});

// ---------------------------------------------------------------- pixels
test('pixel : équipe, valide autorisé ; id invalide / plateforme inconnue refusés', async () => {
  await ok(creer(U.douaa, P('pixels'), F.pixel(U.douaa)));
  await ko(creer(U.douaa, P('pixels'), F.pixel(U.douaa, { idPixel: 'abc' })));
  await ko(creer(U.douaa, P('pixels'), F.pixel(U.douaa, { idPixel: '<script>alert(1)</script>' })));
  await ko(creer(U.douaa, P('pixels'), F.pixel(U.douaa, { plateforme: 'snap' })));
});

// ---------------------------------------------------------------- reclamations
test('réclamation : équipe, ouverte valide autorisée ; résolue d\'emblée / executePar hors liste refusés', async () => {
  await ok(creer(U.douaa, P('reclamations'), F.reclamation(U.douaa)));
  await ok(creer(U.douaa, P('reclamations'), F.reclamation(U.douaa, { executePar: null })));
  await ko(creer(U.douaa, P('reclamations'), F.reclamation(U.douaa, { statut: 'resolue' })));
  await ko(creer(U.douaa, P('reclamations'), F.reclamation(U.douaa, { executePar: 'bob' })));
  await ko(creer(U.douaa, P('reclamations'), F.reclamation(U.douaa, { motif: '' })));
  await ko(creer(U.douaa, P('reclamations'), F.reclamation(U.douaa, { resolueParUid: U.douaa })));
});
test('signalement : client avec type (problème, réclamation, sponsor avec erreur) autorisé ; type inconnu refusé', async () => {
  for (const type of ['probleme', 'reclamation', 'sponsor']) {
    await ok(creer(U.douaa, P('reclamations'), F.reclamation(U.douaa, { cible: 'client', type, operationId: null })));
  }
  await ko(creer(U.douaa, P('reclamations'), F.reclamation(U.douaa, { type: 'autre' })));
  await ko(creer(U.douaa, P('reclamations'), F.reclamation(U.douaa, { type: 7 })));
  await ko(creer(U.douaa, P('reclamations'), F.reclamation(U.douaa, { cible: 'serveur' })));
  await ko(creer(U.douaa, P('reclamations'), F.reclamation(U.douaa, { cible: 'client', clientId: null })));
});
test('signalement : compte (sans client) autorisé avec plateforme ou compte pub ; sans les deux refusé', async () => {
  const compte = (over = {}) => {
    const d = F.reclamation(U.ryma, { cible: 'compte', type: 'probleme', plateforme: 'meta', executePar: null, ...over });
    for (const k of Object.keys(d)) if (d[k] === undefined) delete d[k];
    return over.clientId === null ? d : sans(d, 'clientId');
  };
  await ok(creer(U.ryma, P('reclamations'), compte()));
  await ok(creer(U.ryma, P('reclamations'), compte({ comptePubId: 'pub_1', comptePubNom: 'Compte A' })));
  await ok(creer(U.ryma, P('reclamations'), compte({ plateforme: undefined, comptePubId: 'pub_1' })));
  await ok(creer(U.ryma, P('reclamations'), compte({ clientId: null })));
  await ko(creer(U.ryma, P('reclamations'), compte({ plateforme: 'snap' })));
  await ko(creer(U.ryma, P('reclamations'), compte({ plateforme: undefined })));
  await ko(creer(U.ryma, P('reclamations'), compte({ comptePubNom: 'x'.repeat(121) })));
  await ko(creer(U.ryma, P('reclamations'), compte({ motif: '' })));
  await ko(creer(U.ryma, P('reclamations'), compte({ statut: 'resolue' })));
});
test('signalement : compte, l\'équipe règle en son nom ; cible / client / plateforme figés ; admin seul supprime', async () => {
  const p = P('reclamations');
  await seed(p, sans(F.reclamation(U.douaa, { cible: 'compte', type: 'probleme', plateforme: 'meta' }), 'clientId'));
  await ko(modifier(U.ryma, p, { clientId: 'cli_2', ...maj(U.ryma) }));
  await ko(modifier(U.ryma, p, { cible: 'client', ...maj(U.ryma) }));
  await ko(modifier(U.ryma, p, { type: 'autre', ...maj(U.ryma) }));
  await ko(modifier(U.ryma, p, { plateforme: 'snap', ...maj(U.ryma) }));
  await ok(modifier(U.ryma, p, { statut: 'resolue', resolution: 'Compte réactivé', resolueLe: Date.now(), resolueParUid: U.ryma, ...maj(U.ryma) }));
  await ko(supprimer(U.ryma, p));
  await ok(supprimer(U.admin, p));
});
test('réclamation : ancien document (sans cible ni type) toujours lisible, résoluble', async () => {
  const p = P('reclamations'); await seed(p, F.reclamation(U.douaa));
  await ok(lire(U.ryma, p));
  await ok(modifier(U.ryma, p, { statut: 'resolue', resolution: 'Ok', resolueLe: Date.now(), resolueParUid: U.ryma, ...maj(U.ryma) }));
});
test('réclamation : résoudre en son nom autorisé ; au nom d\'un autre refusé', async () => {
  const p = P('reclamations'); await seed(p, F.reclamation(U.douaa));
  await ko(modifier(U.ryma, p, { statut: 'resolue', resolution: 'Relancée', resolueLe: Date.now(), resolueParUid: U.admin, ...maj(U.ryma) }));
  await ok(modifier(U.ryma, p, { statut: 'resolue', resolution: 'Relancée', resolueLe: Date.now(), resolueParUid: U.ryma, ...maj(U.ryma) }));
});
test('réclamation : équipe, executePar hors liste / client / date / statut inconnu refusés', async () => {
  const p = P('reclamations'); await seed(p, F.reclamation(U.douaa));
  await ko(modifier(U.ryma, p, { executePar: 'bob', ...maj(U.ryma) }));
  await ko(modifier(U.ryma, p, { clientId: 'cli_2', ...maj(U.ryma) }));
  await ko(modifier(U.ryma, p, { date: '2026-01-02', ...maj(U.ryma) }));
  await ko(modifier(U.ryma, p, { statut: 'annulee', ...maj(U.ryma) }));
  await ko(modifier(U.ryma, p, { resolution: 'x'.repeat(501), ...maj(U.ryma) }));
});

// ---------------------------------------------------------------- équipe et paie
for (const col of ['contratsPaie', 'avancesSalaire', 'paieMois']) {
  test(`paie : l'équipe ne lit pas ${col} (même son propre contrat)`, async () => {
    const p = `${col}/douaa`; await seed(p, { salaireBaseDzd: 40000 });
    await ko(lire(U.douaa, p));
    await ok(lire(U.admin, p));
  });
}
test('équipe : lit les fiches employés mais ne les modifie pas', async () => {
  const p = 'employes/douaa'; await seed(p, F.employe(U.admin));
  await ok(lire(U.douaa, p));
  await ko(modifier(U.douaa, p, { sansPrime: true, ...maj(U.douaa) }));
  await ko(creer(U.douaa, `tachesPerf/${nid('tp')}`, F.tachePerf(U.douaa, { nombre: 999 })));
  await ko(creer(U.douaa, `absences/douaa_${'2026-12-17'}`, F.absence(U.douaa, { justifiee: true })));
});

// ---------------------------------------------------------------- journal
test('journal : équipe ajoute une trace à son nom ; au nom d\'un autre refusé', async () => {
  await ok(creer(U.douaa, P('journal'), F.journal(U.douaa)));
  await ko(creer(U.douaa, P('journal'), F.journal(U.douaa, { uid: U.ryma })));
  await ko(creer(U.douaa, P('journal'), F.journal(U.douaa, { action: '' })));
  await ko(creer(U.douaa, P('journal'), F.journal(U.douaa, { ts: NOW + 3_600_000 })));
  await ko(creer(U.douaa, P('journal'), F.journal(U.douaa, { a: 1, b: 2, c: 3 })));
});
test('journal : ajout seul — modification et suppression refusées, même pour l\'admin', async () => {
  const p = P('journal'); await seed(p, F.journal(U.douaa));
  await ko(modifier(U.admin, p, { action: 'effacee' }));
  await ko(modifier(U.douaa, p, { action: 'effacee' }));
  await ko(supprimer(U.admin, p));
  await ko(supprimer(U.douaa, p));
  await ko(creer(U.admin, p, F.journal(U.admin))); // écrasement = modification
});
test('journal : l\'équipe ne lit pas le journal', async () => {
  const p = P('journal'); await seed(p, F.journal(U.douaa));
  await ko(lire(U.douaa, p));
});

// ---------------------------------------------------------------- imports, chargesFixes
test('imports et charges fixes : équipe refusée en lecture et écriture', async () => {
  await ko(creer(U.douaa, P('imports'), F.importRapport(U.douaa)));
  await ko(creer(U.douaa, P('chargesFixes'), F.chargeFixe(U.douaa)));
  const p = P('chargesFixes'); await seed(p, F.chargeFixe(U.admin));
  await ko(lire(U.douaa, p));
});

// ---------------------------------------------------------------- collection retirée
test('aucune collection de « demandes de sponsoring en ligne » : tout refusé', async () => {
  for (const col of ['demandes', 'demandesSponsoring', 'requests', 'sponsorRequests']) {
    await ko(creer(null, `${col}/x`, { nom: 'x' }));
    await ko(creer(U.admin, `${col}/x`, { nom: 'x' }));
    await ko(lire(U.admin, `${col}/x`));
  }
});
