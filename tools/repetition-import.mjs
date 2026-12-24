#!/usr/bin/env node
// Répétition d'import sur ÉMULATEUR uniquement, avec un jeu inventé (tools/jeu-invente.mjs) :
// import réel sous les règles, relecture de Firestore, comparaison de chaque total au corrigé, puis
// gestes du lendemain (lancer une commande « à faire », relancer un problème, supprimer une commande).
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node tools/repetition-import.mjs"
// NB_CLIENTS=5000 par défaut ; NOUVEAU_DEPART=1 pour le cas avec « nouveau départ comptable ».
import assert from 'node:assert/strict';
import { genererJeu } from './jeu-invente.mjs';

const PROJECT = process.env.GCLOUD_PROJECT || '';
const FS = process.env.FIRESTORE_EMULATOR_HOST;
const AU = process.env.FIREBASE_AUTH_EMULATOR_HOST;
// Garde-fou : jamais autre chose que l'émulateur d'un projet de démonstration.
if (!FS || !AU || !PROJECT.startsWith('demo-')) { console.error('Refusé : à lancer seulement sous les émulateurs (projet demo-…).'); process.exit(1); }
globalThis.__HICHEM_EMU__ = true;

const S = await import('../src/data/sdk.js');
const { app } = await import('../src/data/firebase.js');
const session = await import('../src/data/session.js');
const { repos } = await import('../src/data/repo.js');
const metier = await import('../src/data/metier.js');
const { soldesClients } = await import('../src/core/debts.js');
const { lignesCaisse, soldes, ouvertureDepuisReglages } = await import('../src/core/ledger.js');
const { preparerImport } = await import('../src/import/index.js');
const { ecrireImport } = await import('../src/import/ecrire.js');

const MDP = 'motdepasse-test-1';
await fetch(`http://${FS}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' });
await fetch(`http://${AU}/emulator/v1/projects/${PROJECT}/accounts`, { method: 'DELETE' });
const cr = await (await fetch(`http://${AU}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake`, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'admin@test.dz', password: MDP }),
})).json();
const champ = (v) => (typeof v === 'string' ? { stringValue: v } : typeof v === 'boolean' ? { booleanValue: v } : { integerValue: String(v) });
const profil = { nom: 'Admin fictif', role: 'admin', membre: 'dirigeant', actif: true, langue: 'fr', email: 'admin@test.dz', createdAt: Date.now(), createdBy: cr.localId, updatedAt: Date.now(), updatedBy: cr.localId };
const p = await fetch(`http://${FS}/v1/projects/${PROJECT}/databases/(default)/documents/users/${cr.localId}`, {
  method: 'PATCH', headers: { 'content-type': 'application/json', authorization: 'Bearer owner' },
  body: JSON.stringify({ fields: Object.fromEntries(Object.entries(profil).map(([k, v]) => [k, champ(v)])) }),
});
assert.ok(p.ok);
await session.connexion('admin@test.dz', MDP);

const nouveauDepart = process.env.NOUVEAU_DEPART === '1';
const { texte, verite } = genererJeu({ nbClients: Number(process.env.NB_CLIENTS) || 5000, nouveauDepart });
console.log(`Jeu inventé : ${(texte.length / 1048576).toFixed(1)} Mo, nouveau départ : ${nouveauDepart ? 'oui' : 'non'}`);
let t0 = Date.now();
const plan = preparerImport(texte, { nomFichier: 'jeu-invente.json', now: Date.now(), uid: cr.localId });
console.log(`Aperçu préparé en ${Date.now() - t0} ms`);
t0 = Date.now();
const r = await ecrireImport(plan);
console.log(`Import écrit : ${r.ecrits} documents en ${Math.round((Date.now() - t0) / 1000)} s ; avertissement : ${r.avertissement ?? 'aucun'} ; recalcul : ${JSON.stringify(r.recalcul)}`);

async function lire() {
  const noms = ['clients', 'operations', 'encaissements', 'ventes', 'depenses', 'achatsUsd', 'mouvementsCaisse', 'avancesSalaire', 'employes', 'absences', 'chargesFixes'];
  const o = {};
  for (const n of noms) o[n] = await repos[n].list();
  o.settings = await repos.settings.get('general');
  return o;
}
let ecarts = 0;
const voir = (lib, attendu, obtenu, tolerance = 0) => {
  const ok = Math.abs(obtenu - attendu) <= tolerance;
  if (!ok) ecarts += 1;
  console.log(`  ${ok ? 'OK   ' : 'ÉCART'} ${lib.padEnd(58)} attendu ${String(attendu).padStart(12)}  obtenu ${String(obtenu).padStart(12)}`);
};
const somme = (l, f) => l.reduce((s, x) => s + f(x), 0);
const caissesDe = (d) => soldes(ouvertureDepuisReglages(d.settings.caisses), lignesCaisse(d, { depuis: d.settings.caisses.depuis }));
const arr = (x) => Math.sign(x) * Math.round(Math.abs(x)) + 0;

const lu = await lire();
console.log('\n=== Totaux après import (relus dans l’émulateur) ===');
const attendu = (id) => arr(verite.unpaid.get(id)) + 0;
const attendus = [...verite.unpaid.keys()].map(attendu);
const soldesLus = soldesClients(lu.clients, lu.operations, lu.ventes, lu.encaissements);
voir('clients', verite.unpaid.size, lu.clients.length);
voir('reste à encaisser (DA)', somme(attendus, (v) => Math.max(0, v)), somme(lu.clients, (c) => Math.max(0, c.soldeDzd)));
voir('avances clients (DA)', somme(attendus, (v) => Math.max(0, -v)), somme(lu.clients, (c) => Math.max(0, -c.soldeDzd)));
let faux = 0;
for (const c of lu.clients) if (c.soldeDzd !== attendu(c.id) || (soldesLus.get(c.id) ?? 0) !== c.soldeDzd) faux += 1;
voir('clients dont le solde diffère', 0, faux);
const k = caissesDe(lu);
voir('caisse liquide (DA)', arr(verite.caisses.liquide), k.liquide, 1);
voir('caisse BaridiMob (DA)', arr(verite.caisses.baridimob), k.baridimob, 1);
voir('caisse USDT (cents)', arr(verite.caisses.usdt * 100), k.usdt, 1);
const reel = lu.operations.filter((o) => o.statut !== 'probleme');
// le corrigé garde les décimales ; le nouveau CRM arrondit ligne par ligne
voir('chiffre d’affaires, tout l’historique (DA)', arr(verite.ca), somme(reel, (o) => o.prixDzd) + somme(lu.ventes, (v) => v.prixDzd), 700);
voir('ventes studio / shooting (nombre)', verite.nbVentesStudio, lu.ventes.length);
voir('encaissé par paiements + studio (DA)', verite.encaisse, somme(lu.encaissements.filter((e) => !e.operationId), (e) => e.montantDzd));
voir('frais hors paie (DA)', verite.fraisDzd, somme(lu.depenses.filter((d) => d.categorie !== 'salaire'), (d) => d.montantDzd));
voir('salaires payés (DA)', verite.paieDzd, somme(lu.depenses.filter((d) => d.categorie === 'salaire'), (d) => d.montantDzd));
voir('dollars achetés (cents)', verite.achatsUsdCents, somme(lu.achatsUsd, (a) => a.usdCents));
voir('avances sur salaire (DA)', verite.avancesSalaire, somme(lu.avancesSalaire, (a) => a.montantDzd));
console.log(`  info : ${verite.sponsorsOuverts.actifs} sponsors ouverts actifs (${verite.sponsorsOuverts.joursDzd} DA de jours facturés) non recréés ; ${verite.attente.nb} commandes « à faire » impayées (${verite.attente.dzd} DA)`);
console.log(`  info : rapport → ${plan.rapport.doublonsClients.length} doublons de clients, ${plan.rapport.ecartsAnciens.length} écarts anciens, ${plan.rapport.ignores.length} écartés`);

console.log('\n=== Gestes du lendemain (nouveau CRM) ===');
const solde = async (id) => (await repos.clients.get(id)).soldeDzd;
const usdt = async () => caissesDe(await lire()).usdt;

const attente = verite.attente.ids.find((x) => x.impayee);
let u = await usdt(); let s;
await metier.changerStatut(attente.id, 'lance', { dateExecution: Date.now() });
voir('commande « à faire » lancée : sortie USDT (cents)', attente.usd * 100, u - await usdt());
voir('commande « à faire » lancée : facturée à ce moment-là', attendu(attente.clientId) + attente.prix, await solde(attente.clientId));
voir('« Réparer les soldes » ensuite : aucun client corrigé', 0, (await metier.recalculerSoldesClients()).corriges);

const pb = verite.probleme.ids[0];
u = await usdt();
await metier.changerStatut(pb.id, 'lance', { dateExecution: Date.now() });
voir('sponsoring « problème » relancé : sortie USDT (cents)', arr(pb.usd * 100), u - await usdt());

const autre = verite.attente.ids.filter((x) => x.impayee && x.clientId !== attente.clientId)[0];
s = await solde(autre.clientId);
await metier.supprimerOperation(autre.id);
voir('commande « à faire » supprimée avant lancement : rien à déduire', s, await solde(autre.clientId));

// le même lancement par un compte « équipe » : les règles doivent accepter la dette qui naît
const eq = await (await fetch(`http://${AU}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake`, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'equipe@test.dz', password: MDP }),
})).json();
const pe = await fetch(`http://${FS}/v1/projects/${PROJECT}/databases/(default)/documents/users/${eq.localId}`, {
  method: 'PATCH', headers: { 'content-type': 'application/json', authorization: 'Bearer owner' },
  body: JSON.stringify({ fields: Object.fromEntries(Object.entries({ ...profil, nom: 'Equipe fictive', role: 'equipe', membre: 'ali', email: 'equipe@test.dz' }).map(([k, v]) => [k, champ(v)])) }),
});
assert.ok(pe.ok);
const troisieme = verite.attente.ids.find((x) => x.impayee && x.clientId !== attente.clientId && x.clientId !== autre.clientId);
s = await solde(troisieme.clientId);
await session.deconnexion();
await session.connexion('equipe@test.dz', MDP);
await metier.changerStatut(troisieme.id, 'lance', { dateExecution: Date.now() });
await session.deconnexion();
await session.connexion('admin@test.dz', MDP);
voir('commande lancée par l’équipe : facturée aussi', s + troisieme.prix, await solde(troisieme.clientId));

// relance de l'import avec le même fichier : ce qui a été lancé reste lancé et facturé, une seule fois
const avantRelance = { dettes: somme(await repos.clients.list(), (c) => c.soldeDzd), usdt: await usdt(), lance: await solde(attente.clientId) };
await ecrireImport(preparerImport(texte, { nomFichier: 'jeu-invente.json', now: Date.now(), uid: cr.localId, importExistant: true }));
voir('après relance : client de la commande lancée', avantRelance.lance, await solde(attente.clientId));
voir('après relance : total des soldes clients (hors commande supprimée)', avantRelance.dettes, somme(await repos.clients.list(), (c) => c.soldeDzd));
voir('après relance : caisse USDT (cents)', avantRelance.usdt, await usdt());

console.log(`\n${ecarts} écart(s).`);
await session.deconnexion();
await S.deleteApp(app);
process.exit(ecarts ? 2 : 0);
