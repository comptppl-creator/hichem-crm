#!/usr/bin/env node
// Répétition de l'import DELTA puis d'une sauvegarde / restauration, sur ÉMULATEUR uniquement, jeu inventé.
// 1er fichier importé, saisies dans le nouveau CRM, ancien CRM encore utilisé, 2e fichier importé, contrôle des soldes,
// des doublons et des « non importés » ; puis sauvegarde, dégâts volontaires, restauration avec tools/restaurer-sauvegarde.mjs.
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node tools/repetition-delta.mjs"
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { genererJeu } from './jeu-invente.mjs';

const PROJECT = process.env.GCLOUD_PROJECT || '';
const FS = process.env.FIRESTORE_EMULATOR_HOST;
const AU = process.env.FIREBASE_AUTH_EMULATOR_HOST;
if (!FS || !AU || !PROJECT.startsWith('demo-')) { console.error('Refusé : à lancer seulement sous les émulateurs (projet demo-…).'); process.exit(1); }
globalThis.__HICHEM_EMU__ = true;

const S = await import('../src/data/sdk.js');
const { app, db } = await import('../src/data/firebase.js');
const session = await import('../src/data/session.js');
const { repos } = await import('../src/data/repo.js');
const metier = await import('../src/data/metier.js');
const { exporterTout } = await import('../src/data/sauvegarde.js');
const { listerRestes, supprimerRestes } = await import('../src/data/import-restes.js');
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
assert.ok((await fetch(`http://${FS}/v1/projects/${PROJECT}/databases/(default)/documents/users/${cr.localId}`, {
  method: 'PATCH', headers: { 'content-type': 'application/json', authorization: 'Bearer owner' },
  body: JSON.stringify({ fields: Object.fromEntries(Object.entries(profil).map(([k, v]) => [k, champ(v)])) }),
})).ok);
await session.connexion('admin@test.dz', MDP);

let ecarts = 0;
const voir = (lib, attendu, obtenu) => {
  const ok = isDeepStrictEqual(obtenu, attendu);
  if (!ok) ecarts += 1;
  console.log(`  ${ok ? 'OK   ' : 'ÉCART'} ${lib.padEnd(66)} attendu ${String(attendu).padStart(10)}  obtenu ${String(obtenu).padStart(10)}`);
};
const preparer = (texte, importExistant) => preparerImport(texte, { nomFichier: 'jeu-invente.json', now: Date.now(), uid: cr.localId, importExistant });
const importer = async (texte, importExistant, options) => ecrireImport(preparer(texte, importExistant), options);
const solde = async (id) => (await repos.clients.get(id))?.soldeDzd ?? null;
const liquide = async () => {
  const d = {};
  for (const n of ['operations', 'encaissements', 'ventes', 'depenses', 'achatsUsd', 'mouvementsCaisse']) d[n] = await repos[n].list();
  const reglages = await repos.settings.get('general');
  return soldes(ouvertureDepuisReglages(reglages.caisses), lignesCaisse(d, { depuis: reglages.caisses.depuis })).liquide;
};
const supprimerEnBase = async (chemin) => assert.ok((await fetch(`http://${FS}/v1/projects/${PROJECT}/databases/(default)/documents/${chemin}`, { method: 'DELETE', headers: { authorization: 'Bearer owner' } })).ok);

// ---------------------------------------------------------------- 1er fichier (le 27)
const { texte: texte1 } = genererJeu({ nbClients: Number(process.env.NB_CLIENTS) || 300 });
const r1 = await importer(texte1, false);
console.log(`Premier import : ${r1.ecrits} documents écrits.`);

// Choix des clients d'essai : un client différent par cas, sans commande « à faire » ni doublon.
const vieux = JSON.parse(texte1);
const enAttente = new Set(vieux.todoTransactions.map((t) => t.clientId));
const libres = vieux.clients.filter((c) => !enAttente.has(c.id));
const unpaidTx = (c) => vieux.transactions.find((t) => t.clientId === c.id && !t.paid && t.status !== 'problem');
const prendre = (cond = () => true) => { const i = libres.findIndex(cond); assert.ok(i >= 0, 'jeu trop petit'); return libres.splice(i, 1)[0]; };
const cSupprimeOp = prendre((c) => unpaidTx(c));
const cPaye = prendre((c) => unpaidTx(c));
const cEfface = prendre((c) => vieux.payments.some((p) => p.clientId === c.id));
const cVente = prendre(); const cPaiement = prendre(); const cSaisiCrm = prendre(); const cSupprime = prendre();

// ---------------------------------------------------------------- saisies dans le nouveau CRM, entre les deux fichiers
await metier.enregistrerEncaissement({ clientId: cSaisiCrm.id, caisse: 'liquide', montantDzd: 700 });
const nouveauCrm = await metier.creerClient({ nom: 'Client Saisi Dans Le Nouveau CRM', telephone: '0770999999' });
const opSupprimee = unpaidTx(cSupprimeOp);
await metier.supprimerOperation(opSupprimee.id);
await supprimerEnBase(`clients/${cSupprime.id}`);

// ---------------------------------------------------------------- l'ancien CRM continue d'être utilisé, puis 2e fichier (le 31)
const neuf = JSON.parse(texte1);
const client = (id) => neuf.clients.find((c) => c.id === id);
const du = (id, v) => { client(id).unpaid += v; client(id).updatedAt += 1; };
const ms = Date.parse('2026-12-22T11:00:00Z');
const vente = (c, id, prix, createdAt = ms) => ({ id, clientId: c.id, clientName: c.name, offerName: 'Pack fictif', priceDzd: prix, amount: 10, paid: false, paidAccount: null, status: 'active', date: '2026-12-22', createdAt, buyRate: 250, customDurationDays: 7 });
const paiement = (c, id, montant) => ({ id, clientId: c.id, clientName: c.name, amount: montant, method: 'Cash', date: '2026-12-22', createdAt: ms });

neuf.transactions.push(vente(cVente, 'tx_delta_vente', 4000)); du(cVente.id, 4000);
neuf.payments.push(paiement(cPaiement, 'pay_delta', 1500)); du(cPaiement.id, -1500);
const payee = neuf.transactions.find((t) => t.id === unpaidTx(cPaye).id);
Object.assign(payee, { paid: true, paidAccount: 'liquide' }); du(cPaye.id, -payee.priceDzd);
neuf.transactions.push(vente(cSaisiCrm, 'tx_delta_crm', 5000)); du(cSaisiCrm.id, 5000);
neuf.clients.push({ id: 'client_delta', name: 'Client Nouveau Ancien CRM', phone: '0551999999', createdAt: ms, updatedAt: ms, unpaid: 3000 });
neuf.transactions.push(vente({ id: 'client_delta', name: 'Client Nouveau Ancien CRM' }, 'tx_delta_nouveau', 3000));
// lignes liées à ce qui a été supprimé dans le nouveau CRM : « non importés »
neuf.payments.push(paiement(cSupprime, 'pay_delta_client_supprime', 900)); du(cSupprime.id, -900);
const opPayee = neuf.transactions.find((t) => t.id === opSupprimee.id);
Object.assign(opPayee, { paid: true, paidAccount: 'liquide' }); du(cSupprimeOp.id, -opPayee.priceDzd);
// un paiement EFFACÉ dans l'ancien CRM après le 1er fichier
const efface = neuf.payments.find((p) => p.clientId === cEfface.id);
neuf.payments = neuf.payments.filter((p) => p.id !== efface.id); du(cEfface.id, efface.amount);
// commandes « à faire » validées dans l'ancien CRM après le 1er fichier (nouvel id, même client et même heure de création)
const valider = (payeeDejaEncaissee) => {
  const i = neuf.todoTransactions.findIndex((t) => (!!t.paid && t.paidAccount !== 'avance') === payeeDejaEncaissee);
  assert.ok(i >= 0, 'jeu trop petit');
  const [todo] = neuf.todoTransactions.splice(i, 1);
  neuf.transactions.push({ ...todo, id: `tx_valide_${todo.id}`, status: 'active' });
  if (!payeeDejaEncaissee) du(todo.clientId, todo.priceDzd);
  return todo;
};
const todoImpayee = valider(false);
const todoPayee = valider(true);

const soldeSupprimeOp = await solde(cSupprimeOp.id);
const r2 = await importer(JSON.stringify(neuf), true);
console.log(`Import delta : ${r2.ecrits} documents écrits ; conservés (saisis, modifiés ou supprimés dans le CRM) : ${r2.laisses.conserves} ; non importés, à vérifier : ${r2.laisses.retenus}.`);

console.log('\n=== Soldes et caisse après le delta ===');
voir('vente ajoutée dans l’ancien CRM', client(cVente.id).unpaid, await solde(cVente.id));
voir('paiement ajouté dans l’ancien CRM', client(cPaiement.id).unpaid, await solde(cPaiement.id));
voir('vente marquée payée dans l’ancien CRM', Math.round(client(cPaye.id).unpaid), await solde(cPaye.id));
voir('client créé dans l’ancien CRM', 3000, await solde('client_delta'));
voir('client encaissé dans le nouveau CRM + vente dans l’ancien', client(cSaisiCrm.id).unpaid - 700, await solde(cSaisiCrm.id));
voir('client créé dans le nouveau CRM : toujours là', 0, await solde(nouveauCrm));
voir('client supprimé dans le nouveau CRM : pas recréé', null, await solde(cSupprime.id));
voir('paiement du client supprimé : non importé', null, await repos.encaissements.get('pay_delta_client_supprime'));
voir('vente supprimée dans le nouveau CRM : pas recréée', null, await repos.operations.get(opSupprimee.id));
voir('paiement de la vente supprimée : non importé', null, await repos.encaissements.get(`enc_${opSupprimee.id}`));
voir('solde du client de la vente supprimée : inchangé', soldeSupprimeOp, await solde(cSupprimeOp.id));

console.log('\n=== Effacé ou déplacé dans l’ancien CRM : liste puis suppression (bouton de l’écran d’import) ===');
const restes = await listerRestes(preparer(JSON.stringify(neuf), true));
voir('lignes proposées à la suppression', [todoImpayee.id, todoPayee.id, efface.id, `enc_${todoPayee.id}`].sort().join(' '), restes.map((r) => r.doc.id).sort().join(' '));
voir('suppressions refusées', 0, (await supprimerRestes(restes)).refuses.length);
voir('paiement effacé : solde égal à l’ancien', client(cEfface.id).unpaid, await solde(cEfface.id));
voir('« à faire » validée : l’ancienne commande a disparu', null, await repos.operations.get(todoImpayee.id));
voir('« à faire » déjà payée validée : une seule fois en caisse', 1,
  [await repos.encaissements.get(`enc_${todoPayee.id}`), await repos.encaissements.get(`enc_tx_valide_${todoPayee.id}`)].filter(Boolean).length);
voir('« à faire » déjà payée validée : solde du client égal à l’ancien', Math.round(client(todoPayee.clientId).unpaid), await solde(todoPayee.clientId));
voir('plus rien à supprimer', 0, (await listerRestes(preparer(JSON.stringify(neuf), true))).length);
voir('« Réparer les soldes » ensuite : aucun client corrigé', 0, (await metier.recalculerSoldesClients()).corriges);

console.log('\n=== Caisses au delta ===');
const ancienne = preparer(JSON.stringify(neuf), true).ouvertureCaisses.liquideDzd;
const gardee = await liquide();
console.log(`  info : réponse proposée « Non » → liquide ${gardee} DA ; l’ancien CRM + la saisie du nouveau donnent ${ancienne + 700} DA`);
await importer(JSON.stringify(neuf), true, { remplacerCaisses: true });
voir('caisses remplacées (« Oui ») : liquide = ancien CRM + saisie du jour', ancienne + 700, await liquide());

const nbAvant = (await repos.clients.list()).length;
const r3 = await importer(JSON.stringify(neuf), true);
console.log('\n=== Même fichier relancé ===');
voir('aucun client en plus', nbAvant, (await repos.clients.list()).length);
voir('toujours les mêmes non importés', r2.laisses.retenus, r3.laisses.retenus);

// ---------------------------------------------------------------- sauvegarde, dégâts, restauration
console.log('\n=== Sauvegarde puis restauration ===');
const trier = (s) => Object.fromEntries(Object.entries(s.collections).map(([n, l]) => [n, [...l].sort((a, b) => a.id.localeCompare(b.id))]));
const avant = JSON.parse(JSON.stringify(await exporterTout()));   // comme le fichier (JSON écrit -0 comme 0)
const dossier = mkdtempSync(join(tmpdir(), 'repetition-'));
const fichier = join(dossier, 'sauvegarde.json');
writeFileSync(fichier, JSON.stringify(avant));
await supprimerEnBase(`clients/${cVente.id}`);
await supprimerEnBase('operations/tx_delta_vente');
await S.updateDoc(S.doc(db, 'clients', cPaiement.id), { notes: 'abîmé exprès' });
await metier.creerClient({ nom: 'Client En Trop', telephone: '0770888888' });
const outil = fileURLToPath(new URL('./restaurer-sauvegarde.mjs', import.meta.url));
const sortie = execFileSync(process.execPath, [outil, fichier, '--emulateur', '--projet', PROJECT, '--ecrire', '--effacer-en-trop'], { encoding: 'utf8' });
console.log(sortie.trim().split('\n').slice(-2).join('\n'));
const apres = trier(JSON.parse(JSON.stringify(await exporterTout())));
const differentes = Object.entries(trier(avant)).filter(([n, l]) => !isDeepStrictEqual(l, apres[n]));
for (const [n, l] of differentes) {
  const la = new Map(apres[n].map((d) => [d.id, d]));
  const x = l.find((d) => !isDeepStrictEqual(d, la.get(d.id)));
  console.log(`  différence ${n} : ${l.length} → ${apres[n].length} ; ${JSON.stringify(x)?.slice(0, 300)} → ${JSON.stringify(la.get(x?.id))?.slice(0, 300)}`);
}
voir('base identique à la sauvegarde (collections différentes)', 0, differentes.length);
rmSync(dossier, { recursive: true, force: true });

console.log(`\n${ecarts} écart(s).`);
await session.deconnexion();
await S.deleteApp(app);
process.exit(ecarts ? 2 : 0);
