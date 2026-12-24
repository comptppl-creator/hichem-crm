// Audit « auteurs et limites d'évaluation » : chaque test affirme le comportement CORRECT.
// Un test en échec = un défaut des règles. Les tests « témoin » doivent réussir.
import test from 'node:test';
import { writeBatch, serverTimestamp } from 'firebase/firestore';
import { env, U, seed, maj, ok, ko, creer, modifier, db, doc, NOW, TODAY, meta, nid, DEPUIS, AVANT_VERROU, jourDe } from './helpers.mjs';
import * as F from './fabriques.mjs';
import * as C from '../../src/core/operations.js';
import * as SO from '../../src/core/sponsors-ouverts.js';

await env();

const J = (n) => jourDe(Date.now() + n * 86400000);
const alias = (n) => Array.from({ length: n }, (_, i) => `alias ${i}`);
const CIBLAGE = { ageMin: 18, ageMax: 45, genre: 'femmes', placements: ['facebook'] };
const solde = (uid) => ({ soldeDzd: 100, detteDepuis: TODAY, ...maj(uid) });
const palier = (uid, du) => ({ du, budgetUsdCents: 1000, tauxVente: 357, parUid: uid, le: NOW });
const sponsor = (over = {}) => ({
  clientId: 'cli_aud', clientNom: 'Client Test', plateforme: 'meta', comptePubId: null, executePar: 'douaa', enregistrePar: U.douaa,
  debut: J(-20), fin: null, statut: 'actif', paliers: [palier(U.douaa, J(-20))], tauxAchat: 255, note: '', arreteLe: null,
  arreteJour: null, arreteParUid: null, recapOperationId: null, recap: null, clotureLe: null, clotureParUid: null,
  source: 'app', ...meta(U.douaa), ...over,
});
const arrete = () => ({ statut: 'arrete', fin: J(-10), arreteLe: Date.now() - 10 * 86400000, arreteJour: J(-10), arreteParUid: U.douaa });
await seed('clients/cli_aud', F.client(U.admin));

async function poser(col, data) { const id = nid(col.slice(0, 3)); await seed(`${col}/${id}`, data); return id; }

/** Clôture telle que l'écrit src/data/sponsors-ouverts.js : opération récapitulative + sponsor + journal. */
async function cloturer(uid, id, s) {
  const lignes = [];
  for (let j = s.debut; j <= s.fin; j = J0(j, 1)) lignes.push({ sponsorId: id, jour: j, estimeUsdCents: 1000, usdCents: 1000, dzd: 3570, tauxVente: 357, statut: 'estime' });
  const now = Date.now();
  const r = SO.recapCloture({ id, ...s }, lignes, { depuis: DEPUIS, today: TODAY, now });
  const { id: _i, ...saisie } = r.saisieOperation;
  const d = await db(uid); const b = writeBatch(d);
  b.set(doc(d, 'operations', `ope_${id}`), C.nouvelleOperation(saisie, { uid, now, today: TODAY }));
  b.update(doc(d, 'sponsorsOuverts', id), { statut: 'cloture', recapOperationId: `ope_${id}`, recap: r.recap, clotureLe: now, clotureParUid: uid, ...maj(uid) });
  b.set(doc(d, 'journal', nid('jrn')), F.journal(uid));
  return b.commit();
}
const J0 = (j, n) => new Date(Date.parse(`${j}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

// --------------------------------------------------------------------------- limites
test('témoin — solde d\'un client à 10 alias sans ciblage', async () => {
  const id = await poser('clients', F.client(U.admin, { aliasCampagnes: alias(10) }));
  await ok(modifier(U.douaa, `clients/${id}`, solde(U.douaa)));
});
test('L1a — solde d\'un client à 10 alias + ciblage + dernière relance (tout encaissement / sponsoring)', async () => {
  const id = await poser('clients', F.client(U.admin, { aliasCampagnes: alias(10), ciblageAttendu: CIBLAGE, derniereRelance: TODAY }));
  await ok(modifier(U.douaa, `clients/${id}`, solde(U.douaa)));
});
test('L1b — même défaut avec 7 alias + ciblage + plateformes + promesse, compte admin', async () => {
  const id = await poser('clients', F.client(U.admin, { aliasCampagnes: alias(7), ciblageAttendu: CIBLAGE, plateformesVoulues: ['instagram'], promesse: { date: TODAY, montantDzd: 100 }, detteDepuis: TODAY, derniereRelance: TODAY, creditMaxDzd: 1 }));
  await ok(modifier(U.admin, `clients/${id}`, solde(U.admin)));
});
test('témoin — budget d\'un sponsor ouvert sans ciblage', async () => {
  const id = await poser('sponsorsOuverts', sponsor());
  await ok(modifier(U.douaa, `sponsorsOuverts/${id}`, { paliers: [palier(U.douaa, J(-20)), palier(U.douaa, J(1))], ...maj(U.douaa) }));
});
test('L2 — l\'équipe change le budget d\'un sponsor ouvert qui a un ciblage avec âges', async () => {
  const id = await poser('sponsorsOuverts', sponsor({ ciblageAttendu: CIBLAGE }));
  await ok(modifier(U.douaa, `sponsorsOuverts/${id}`, { paliers: [palier(U.douaa, J(-20)), palier(U.douaa, J(1))], ...maj(U.douaa) }));
});
test('témoin — clôture d\'un sponsor ouvert sans ciblage', async () => {
  const s = sponsor(arrete()); const id = await poser('sponsorsOuverts', s);
  await ok(cloturer(U.admin, id, s));
});
for (const [nom, uid] of [['admin', U.admin]]) {
  test(`L3 — clôture d'un sponsor ouvert avec le ciblage le plus simple (${nom})`, async () => {
    const s = sponsor({ ...arrete(), ciblageAttendu: { ageMin: null, ageMax: null, genre: 'tous', placements: [] } });
    const id = await poser('sponsorsOuverts', s);
    await ok(cloturer(uid, id, s));
  });
}
test('témoin — lots de l\'application : 400 soldes (recalcul) et 400 documents d\'import par collection', async () => {
  const ids = Array.from({ length: 400 }, () => nid('cli'));
  await (await env()).withSecurityRulesDisabled(async (ctx) => {
    const f = ctx.firestore(); const b = writeBatch(f);
    for (const i of ids) b.set(doc(f, 'clients', i), F.client(U.admin));
    await b.commit();
  });
  const d = await db(U.admin);
  let b = writeBatch(d); for (const i of ids) b.update(doc(d, 'clients', i), solde(U.admin)); await ok(b.commit());
  for (const [col, fab] of Object.entries({ clients: F.client, operations: F.operationLancee, encaissements: F.encaissement })) {
    b = writeBatch(d); for (let i = 0; i < 400; i++) b.set(doc(d, col, nid('imp')), fab(U.admin, { source: 'import' })); await ok(b.commit());
  }
});

// --------------------------------------------------------------------------- auteurs, dates, traces
test('A1 — arrêt antidaté de 8 jours (contourne le délai de clôture de 7 jours)', async () => {
  const s = sponsor(); const id = await poser('sponsorsOuverts', s);
  const faux = { statut: 'arrete', fin: J(-8), arreteLe: Date.now() - 8 * 86400000, arreteJour: J(-8), arreteParUid: U.douaa };
  await ko(modifier(U.douaa, `sponsorsOuverts/${id}`, { ...faux, ...maj(U.douaa) }));
});
test('A2 — clôture à total zéro, sans opération, alors que des jours sont facturés', async () => {
  const id = await poser('sponsorsOuverts', sponsor(arrete()));
  await seed(`lignesSponsorOuvert/${id}_${J(-20)}`, { sponsorId: id, clientId: 'cli_aud', jour: J(-20), dzd: 3570, usdCents: 1000, statut: 'estime' });
  await ko(modifier(U.douaa, `sponsorsOuverts/${id}`, { statut: 'cloture', recapOperationId: null, recap: { totalDzd: 0, totalUsdCents: 0 }, clotureLe: Date.now(), clotureParUid: U.douaa, ...maj(U.douaa) }));
});
test('A3 — journal antidaté', async () => {
  await ko(creer(U.douaa, `journal/${nid('jrn')}`, F.journal(U.douaa, { ts: Date.UTC(2018, 0, 1) })));
});
test('A4 — encaissement antidaté (createdAt) : refusé à l\'équipe, permis à l\'admin', async () => {
  const t = Date.UTC(2018, 0, 1);
  await ko(creer(U.douaa, `encaissements/${nid('enc')}`, F.encaissement(U.douaa, { createdAt: t, updatedAt: t })));
  await ok(creer(U.douaa, `encaissements/${nid('enc')}`, F.encaissement(U.douaa, { createdAt: Date.now() - 3600000 })));
  await ok(creer(U.admin, `encaissements/${nid('enc')}`, F.encaissement(U.admin, { createdAt: t })));
});
test('A5 — pixel créé puis modifié au nom d\'un autre compte', async () => {
  const id = nid('pix');
  await ko(creer(U.douaa, `pixels/${id}`, F.pixel(U.admin, { createdAt: 1600000000000 })));
  await seed(`pixels/${id}_b`, F.pixel(U.admin));
  await ko(modifier(U.douaa, `pixels/${id}_b`, { createdBy: U.ryma, updatedBy: U.ryma }));
});
test('A6 — opération créée par l\'équipe avec une date d\'avant le verrou de caisse', async () => {
  await ko(creer(U.douaa, `operations/${nid('ope')}`, F.operation(U.douaa, { date: AVANT_VERROU })));
});
test('A7 — l\'équipe déplace la date métier d\'une opération avant le verrou', async () => {
  const id = await poser('operations', F.operationLancee(U.douaa));
  await ko(modifier(U.douaa, `operations/${id}`, { date: '2020-01-01', ...maj(U.douaa) }));
});
test('A8 — l\'équipe sort une dépense USDT d\'une période verrouillée en re-datant l\'exécution', async () => {
  const ancien = Date.UTC(2025, 11, 20, 10);
  const id = await poser('operations', F.operationLancee(U.douaa, { dateExecution: ancien, jourExecution: '2025-12-20' }));
  const now = Date.now() - 1000;
  await ko(modifier(U.douaa, `operations/${id}`, { dateExecution: now, jourExecution: jourDe(now), ...maj(U.douaa) }));
});
test('A9 — « problème » signalé au nom d\'un collègue (erreur.parUid)', async () => {
  const op = F.operationLancee(U.douaa); const id = await poser('operations', op);
  const p = C.transitionOperation(op, 'probleme', { uid: U.douaa, now: Date.now(), motif: 'x' });
  await ko(modifier(U.douaa, `operations/${id}`, { ...p, erreur: { ...p.erreur, parUid: U.ryma } }));
});
test('A10 — réclamation : l\'équipe réattribue la faute à un autre exécutant', async () => {
  const id = await poser('reclamations', F.reclamation(U.admin, { executePar: 'douaa' }));
  await ko(modifier(U.douaa, `reclamations/${id}`, { executePar: 'ryma', ...maj(U.douaa) }));
});
test('A11 — réclamation : la trace « résolue par » d\'un autre compte est effacée', async () => {
  const id = await poser('reclamations', F.reclamation(U.admin, { statut: 'resolue', resolution: 'ok', resolueLe: NOW, resolueParUid: U.admin }));
  await ko(modifier(U.douaa, `reclamations/${id}`, { resolueParUid: null, resolueLe: null, ...maj(U.douaa) }));
});
test('A12 — alerte : l\'équipe change le nom d\'auteur affiché d\'une note d\'un autre', async () => {
  const id = await poser('alertes', F.alerte(U.admin, { auteurNom: 'Admin' }));
  await ko(modifier(U.douaa, `alertes/${id}`, { auteurNom: 'Autre personne', ...maj(U.douaa) }));
});
test('A13 — studio : un encaissement déjà tracé est rattaché une 2e fois à une fiche', async () => {
  const enc = await poser('encaissements', F.encaissement(U.douaa));
  const v = { encaissementId: enc, montantDzd: 10000, date: TODAY, caisse: 'liquide' };
  const id = await poser('shootingsStudio', {
    clientId: 'cli_1', clientNom: 'Client Test', telephone: '', produit: 'p', dateShooting: null, dateRemise: TODAY, prixDzd: 30000,
    versements: [v], statut: 'a_faire', livreLe: null, venteId: null, note: '', source: 'app', ...meta(U.douaa),
  });
  await ko(modifier(U.douaa, `shootingsStudio/${id}`, { versements: [v, { ...v, date: '2020-01-01', caisse: 'usdt' }], ...maj(U.douaa) }));
});

test('nom affiché : un compte équipe ne signe pas sous le nom d\'un collègue (bilan du jour)', async () => {
  const bilan = (nom) => ({ uid: U.douaa, nom, jour: TODAY, lignes: '', majLe: serverTimestamp() });
  await ko(creer(U.douaa, `bilansJour/${U.douaa}_${TODAY}`, bilan('Ryma')));
  await ok(creer(U.douaa, `bilansJour/${U.douaa}_${TODAY}`, bilan('Douaa')));
});
