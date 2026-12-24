// Audit défensif des règles : chaque test asserte le comportement SÛR (il échoue si le défaut existe).
import { test } from 'node:test';
import { writeBatch } from 'firebase/firestore';
import {
  env, U, NOW, TODAY, jourDe, nid, seed, meta, maj, ok, ko, creer, modifier, db, doc,
  collection, getDocs, lire, query, where, deleteDoc,
  sans,
} from './helpers.mjs';
import { serverTimestamp } from 'firebase/firestore';
import * as F from './fabriques.mjs';

await env();
const JOUR = 86_400_000;
const ilYa = (n) => jourDe(NOW - n * JOUR);

const palier = (uid, du) => ({ du, budgetUsdCents: 1000, tauxVente: 357, parUid: uid, le: NOW });
const sponsor = (clientId, over = {}) => ({
  clientId, clientNom: 'Client Test', plateforme: 'meta', comptePubId: null, executePar: 'douaa', enregistrePar: U.douaa,
  debut: ilYa(12), fin: null, statut: 'actif', paliers: [palier(U.douaa, ilYa(12))], tauxAchat: 255, note: '',
  arreteLe: null, arreteJour: null, arreteParUid: null, recapOperationId: null, recap: null, clotureLe: null, clotureParUid: null,
  source: 'app', ...meta(U.douaa), ...over,
});
const ligne = (sponsorId, clientId, jour, over = {}) => ({
  sponsorId, clientId, jour, estimeUsdCents: 1000, tauxVente: 357, usdCents: 1000, dzd: 3570, statut: 'estime',
  confirmeParUid: null, confirmeLe: null, source: 'app', ...meta(U.douaa), ...over,
});
/** Sponsor arrêté depuis 10 jours avec une journée facturée de 3 570 DA. */
async function sponsorArrete() {
  const id = nid('so'), cli = nid('cli');
  const d = sponsor(cli, { statut: 'arrete', fin: ilYa(10), arreteLe: NOW - 10 * JOUR, arreteJour: ilYa(10), arreteParUid: U.douaa });
  await seed(`clients/${cli}`, F.client(U.admin, { soldeDzd: 3570 }));
  await seed(`sponsorsOuverts/${id}`, d);
  await seed(`lignesSponsorOuvert/${id}_${ilYa(12)}`, ligne(id, cli, ilYa(12)));
  return { id, cli };
}
const cloture = (recapOperationId, total) => ({
  statut: 'cloture', recapOperationId, recap: { totalDzd: total, totalUsdCents: total ? 1000 : 0 },
  clotureLe: Date.now(), clotureParUid: U.douaa, ...maj(U.douaa),
});

// ---------------------------------------------------------------- sponsor ouvert
test('B1 ligne : l’équipe ne facture pas un jour à un taux et un budget différents du palier', async () => {
  const id = nid('so'), cli = nid('cli');
  await seed(`sponsorsOuverts/${id}`, sponsor(cli));
  await ko(creer(U.douaa, `lignesSponsorOuvert/${id}_${ilYa(2)}`,
    ligne(id, cli, ilYa(2), { estimeUsdCents: 1, usdCents: 1, tauxVente: 1, dzd: 0 })));
});

test('B2 clôture : un total nul est refusé quand une journée facturée existe', async () => {
  const { id } = await sponsorArrete();
  await ko(modifier(U.douaa, `sponsorsOuverts/${id}`, cloture(null, 0)));
});

test('B3 clôture : un récapitulatif de 1 DA est refusé quand les lignes totalisent 3 570 DA', async () => {
  const { id, cli } = await sponsorArrete();
  const d = await db(U.douaa);
  const b = writeBatch(d);
  b.set(doc(d, 'operations', `ope_${id}`), F.operationLancee(U.douaa, { clientId: cli, prixDzd: 1 }));
  b.update(doc(d, 'sponsorsOuverts', id), cloture(`ope_${id}`, 1));
  await ko(b.commit());
});

test('B4 arrêt : l’heure d’arrêt ne peut pas être antidatée (délai de clôture de 7 jours)', async () => {
  const id = nid('so');
  await seed(`sponsorsOuverts/${id}`, sponsor(nid('cli')));
  await ko(modifier(U.douaa, `sponsorsOuverts/${id}`, {
    statut: 'arrete', fin: ilYa(12), arreteLe: NOW - 12 * JOUR, arreteJour: ilYa(12), arreteParUid: U.douaa, ...maj(U.douaa),
  }));
});

// ---------------------------------------------------------------- studio
const shooting = (cli, over = {}) => ({
  clientId: cli, clientNom: 'Client Test', telephone: '', produit: 'Produit', dateShooting: null, dateRemise: TODAY,
  prixDzd: 8000, versements: [], statut: 'a_faire', livreLe: null, venteId: null, note: '', source: 'app', ...meta(U.douaa), ...over,
});

test('S1 versement studio : un encaissement déjà utilisé ne peut pas payer une seconde prestation', async () => {
  const cli = nid('cli'), enc = nid('enc'), s1 = nid('sh'), s2 = nid('sh');
  const v = { encaissementId: enc, montantDzd: 8000, date: TODAY, caisse: 'liquide' };
  await seed(`encaissements/${enc}`, F.encaissement(U.douaa, { clientId: cli, montantDzd: 8000 }));
  await seed(`shootingsStudio/${s1}`, shooting(cli, { versements: [v] }));
  await seed(`shootingsStudio/${s2}`, shooting(cli));
  await ko(modifier(U.douaa, `shootingsStudio/${s2}`, { versements: [v], ...maj(U.douaa) }));
});

test('S2 vente studio : une ancienne vente ne peut pas servir à une nouvelle prestation rendue', async () => {
  const cli = nid('cli'), ven = nid('ven'), s1 = nid('sh'), s2 = nid('sh');
  await seed(`ventes/${ven}`, F.vente(U.douaa, { clientId: cli, prixDzd: 8000 }));
  await seed(`shootingsStudio/${s1}`, shooting(cli, { venteId: ven, statut: 'livre' }));
  await seed(`shootingsStudio/${s2}`, shooting(cli));
  await ko(modifier(U.douaa, `shootingsStudio/${s2}`, { venteId: ven, statut: 'livre', livreLe: TODAY, ...maj(U.douaa) }));
});

// ---------------------------------------------------------------- solde client et remboursements
test('C1 solde : l’équipe ne peut pas écrire un solde démesuré', async () => {
  const cli = nid('cli');
  await seed(`clients/${cli}`, F.client(U.admin));
  await ko(modifier(U.douaa, `clients/${cli}`, { soldeDzd: -9_000_000_000_000_000, ...maj(U.douaa) }));
});


test('C3 remboursement : deux écritures d’un même lot ne dépassent pas l’avance', async () => {
  const cli = nid('cli');
  await seed(`clients/${cli}`, F.client(U.admin, { soldeDzd: -1000, soldeOuvertureDzd: -1000 }));
  const d = await db(U.admin);
  const b = writeBatch(d);
  const r = { clientId: cli, clientNom: 'Client Test', type: 'remboursement', date: TODAY, caisse: 'liquide',
    montantDzd: 1000, motif: '', annuleId: null, source: 'app', ...meta(U.admin) };
  b.set(doc(d, 'remboursements', nid('rem')), r);
  b.set(doc(d, 'remboursements', nid('rem')), r);
  await ko(b.commit());
});

// ---------------------------------------------------------------- verrou, identifiants, dates
test('V1 verrou de caisse : l’équipe ne déplace pas une opération importée avant « depuis »', async () => {
  const id = nid('ope');
  await seed(`operations/${id}`, F.operationLancee(U.admin, { source: 'import' }));
  await ko(modifier(U.douaa, `operations/${id}`,
    { dateExecution: Date.UTC(2025, 5, 1, 10), jourExecution: '2025-06-01', ...maj(U.douaa) }));
});

test('V2 charges fixes : l’équipe ne peut pas occuper l’identifiant réservé cf_{charge}_{mois}', async () => {
  await ko(creer(U.douaa, `depenses/cf_${nid('chg')}_2027-01`, F.depense(U.douaa, { montantDzd: 1 })));
});

test('V3 encaissement : une date impossible est refusée', async () => {
  await ko(creer(U.douaa, `encaissements/${nid('enc')}`, F.encaissement(U.douaa, { date: '9999-99-99' })));
});

// ---------------------------------------------------------------- traçabilité
test('T1 réclamation : l’équipe ne réimpute pas la faute à un autre exécutant', async () => {
  const id = nid('rec');
  await seed(`reclamations/${id}`, F.reclamation(U.admin, { executePar: 'douaa' }));
  await ko(modifier(U.douaa, `reclamations/${id}`, { executePar: 'ryma', ...maj(U.douaa) }));
});

test('T2 fin de service : l’auteur ne réécrit pas un écart de caisse déjà traité par l’admin', async () => {
  const d = F.service(U.douaa, 'douaa', { jour: ilYa(3), ecartTraite: true,
    caisseComptee: { liquideDzd: 0, baridimobDzd: null }, ecart: { liquideDzd: -5000, baridimobDzd: null } });
  const id = `${d.jour}_douaa_${nid('x')}`;
  await seed(`services/${id}`, d);
  await ko(modifier(U.douaa, `services/${id}`, { ecart: { liquideDzd: 0, baridimobDzd: null }, ...maj(U.douaa) }));
});

// ---------------------------------------------------------------- champs en plus
for (const [col, fab] of [['ventes', F.vente], ['depenses', F.depense], ['pubPaiements', F.pubPaiement], ['clients', F.client]]) {
  test(`X ${col} : un champ inconnu (montant parasite) est refusé à l’équipe`, async () => {
    await ko(creer(U.douaa, `${col}/${nid('x')}`, fab(U.douaa, { montantParasiteDzd: -999999999999 })));
  });
}

// ---------------------------------------------------------------- contrôles d'accès (attendus sains)
test('OK accès : anonyme, sans profil, inactifs : aucune liste ; équipe : aucune liste réservée', async () => {
  const toutes = ['users', 'clients', 'operations', 'encaissements', 'demandesVerification', 'comptagesCaisse',
    'objectifsSemaine', 'bilansJour', 'relances', 'paieAssistant', 'evaluationsPrimes', 'dossiersRh', 'conges', 'trackingLiens',
    'trackingPublic', 'propositionsAssistant', 'alertes', 'settings', 'journal'];
  for (const uid of ['anonyme', U.sansProfil, U.inactif, U.adminInactif, U.assistantInactif]) {
    for (const col of toutes) await ko(getDocs(collection(await db(uid), col)));
    await ko(lire(uid, 'settings/general'));
  }
  for (const col of ['demandesVerification', 'comptagesCaisse', 'objectifsSemaine', 'bilansJour', 'paieAssistant',
    'evaluationsPrimes', 'dossiersRh', 'conges', 'trackingLiens', 'trackingPublic', 'propositionsAssistant', 'alertes', 'settings',
    'journal', 'contratsPaie', 'avancesSalaire', 'paieMois', 'chargesFixes', 'auditAssistant', 'imports']) {
    await ko(getDocs(collection(await db(U.douaa), col)));
  }
});

test('OK montants : l’équipe n’écrit ni valeur négative, décimale ou démesurée, ni argent réservé à l’admin', async () => {
  for (const montantDzd of [-1, 0, 1.5, 1e12]) {
    await ko(creer(U.douaa, `encaissements/${nid('e')}`, F.encaissement(U.douaa, { montantDzd })));
    await ko(creer(U.douaa, `depenses/${nid('d')}`, F.depense(U.douaa, { montantDzd })));
    await ko(creer(U.douaa, `ventes/${nid('v')}`, F.vente(U.douaa, { prixDzd: montantDzd })));
  }
  for (const uid of [U.douaa, U.assistant]) {
    await ko(creer(uid, `achatsUsd/${nid('a')}`, F.achatUsd(uid)));
    await ko(creer(uid, `mouvementsCaisse/${nid('m')}`, F.ajustement(uid)));
    await ko(creer(uid, `depenses/${nid('d')}`, F.depense(uid, { categorie: 'salaire', employeId: 'douaa', periode: '2026-12' })));
    await ko(creer(uid, `contratsPaie/${nid('c')}`, F.contratPaie(uid)));
  }
  const enc = nid('e');
  await seed(`encaissements/${enc}`, F.encaissement(U.douaa));
  await ko(modifier(U.douaa, `encaissements/${enc}`, { montantDzd: 1, ...maj(U.douaa) }));
  await ok(lire(U.douaa, `encaissements/${enc}`));
});

// ---------------------------------------------------------------- paie privée et comptage à l'aveugle
test('paie : l’équipe ne lit ni un salaire ni la liste complète des dépenses, seulement les catégories hors paie', async () => {
  const sal = nid('dep'); const loyer = nid('dep');
  await seed(`depenses/${sal}`, { ...F.depense(U.admin), categorie: 'salaire', employeId: 'emp_1', periode: TODAY.slice(0, 7) });
  await seed(`depenses/${loyer}`, { ...F.depense(U.admin), categorie: 'loyer' });
  await ko(lire(U.douaa, `depenses/${sal}`));
  await ok(lire(U.douaa, `depenses/${loyer}`));
  await ok(lire(U.douaa, 'depenses/dep_absente'));
  await ok(lire(U.admin, `depenses/${sal}`));
  const col = async (uid) => collection(await db(uid), 'depenses');
  await ko(getDocs(await col(U.douaa)));
  await ko(getDocs(query(await col(U.douaa), where('date', '>=', TODAY))));
  await ko(getDocs(query(await col(U.douaa), where('categorie', 'in', ['salaire', 'loyer']))));
  await ok(getDocs(query(await col(U.douaa), where('categorie', 'in',
    ['loyer', 'internet_telephone', 'transport', 'materiel', 'pub_interne', 'autre']), where('date', '>=', TODAY))));
  await ok(getDocs(await col(U.admin)));
});

test('rapport de service à l’aveugle : l’équipe n’écrit ni solde théorique ni écart', async () => {
  const id = `services/${TODAY}_douaa`;
  const e = await env();
  await e.withSecurityRulesDisabled(async (c) => { await deleteDoc(doc(c.firestore(), id)); });
  await ko(creer(U.douaa, id, F.service(U.douaa, 'douaa', { caisseTheorique: { liquideDzd: 1000, baridimobDzd: null } })));
  await ko(creer(U.douaa, id, F.service(U.douaa, 'douaa', { ecart: { liquideDzd: 0, baridimobDzd: null } })));
  await ok(creer(U.douaa, id, F.service(U.douaa, 'douaa')));
  await ko(modifier(U.douaa, id, { ecart: { liquideDzd: 5, baridimobDzd: null }, ...maj(U.douaa) }));
});

test('journal : l’équipe écrit avec l’heure du serveur, jamais une heure de poste dans le futur', async () => {
  await ko(creer(U.douaa, `journal/${nid('jrn')}`, sans(F.journal(U.douaa), 'recuLe')));
  await ko(creer(U.douaa, `journal/${nid('jrn')}`, F.journal(U.douaa, { recuLe: new Date(0) })));
  await ko(creer(U.douaa, `journal/${nid('jrn')}`, F.journal(U.douaa, { ts: NOW + 2 * 86400000 })));
  await ok(creer(U.douaa, `journal/${nid('jrn')}`, F.journal(U.douaa)));
});

test('fiche du jour : une heure cochée n’est pas réécrite et ne peut pas être dans le futur', async () => {
  const id = `fichesJour/${TODAY}_${U.douaa}`;
  const e = await env();
  await e.withSecurityRulesDisabled(async (c) => { await deleteDoc(doc(c.firestore(), id)); });
  const t = Date.now();
  const f = (faits) => ({ jour: TODAY, uid: U.douaa, faits, note: '', majLe: serverTimestamp() });
  await ko(creer(U.douaa, id, f({ messages: t + 2 * 3600000 })));
  await ko(creer(U.douaa, id, f({ messages: t - 3 * 86400000 })));
  await ok(creer(U.douaa, id, f({ messages: t })));
  await ko(creer(U.douaa, id, f({ messages: t - 1000 })));
  await ok(creer(U.douaa, id, f({ messages: t, story: t })));
  await ok(creer(U.douaa, id, f({ story: t })));
});
