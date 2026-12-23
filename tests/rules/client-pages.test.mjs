// D38 — fiche client : `pages` (liste ≤ 20), `pixel`, `siteWeb`, `plateformesVoulues` (tous OPTIONNELS) sur clients/{id},
// et proposition assistante `client_pages` (création seule « à valider » ; cible = le CLIENT, refId = clientId).
import { test } from 'node:test';
import { writeBatch, serverTimestamp } from 'firebase/firestore';
import { env, U, ok, ko, seed, creer, modifier, nid, maj, db, doc, lireSansRegles } from './helpers.mjs';
import * as F from './fabriques.mjs';

await env();

const page = (i = 0, over = {}) => ({ plateforme: 'facebook', pageId: `10000000${i}`, nom: `Page ${i}`, lien: `https://facebook.com/p${i}`, principale: i === 0, ...over });
const pages = (n, over = {}) => Array.from({ length: n }, (_, i) => page(i, over));

// ---------------------------------------------------------------------------
// clients : champs facultatifs
// ---------------------------------------------------------------------------
test('clients : sans les nouveaux champs, tout reste valide (création, modification, solde)', async () => {
  const id = nid('cli');
  await ok(creer(U.douaa, `clients/${id}`, F.client(U.douaa)));
  await ok(modifier(U.douaa, `clients/${id}`, { notes: 'x', ...maj(U.douaa) }));
});

test('clients : l\'équipe ET l\'admin posent pages, pixel, siteWeb, plateformesVoulues (création : sans pages ; pages par modification)', async () => {
  const extras = { pixel: '123456789012345', siteWeb: 'https://nour.dz', plateformesVoulues: ['instagram', 'facebook', 'whatsapp', 'tiktok'] };
  const trois = [page(0), page(1, { plateforme: 'instagram', pageId: 'nour.shop', lien: '', principale: true }), page(2, { plateforme: 'tiktok', pageId: '@nour', principale: true })];
  for (const uid of [U.douaa, U.admin]) {
    await ok(creer(uid, `clients/${nid('cli')}`, F.client(uid, extras)));
    const id = nid('cli');
    await seed(`clients/${id}`, F.client(U.admin));
    await ok(modifier(uid, `clients/${id}`, { pages: trois, ...extras, ...maj(uid) }));
    await ok(modifier(uid, `clients/${id}`, { pages: [], pixel: '', siteWeb: '', plateformesVoulues: [], ...maj(uid) }));
  }
  // la création n'accepte pas `pages` (budget des règles : posées ensuite, par modification)
  await ko(creer(U.douaa, `clients/${nid('cli')}`, F.client(U.douaa, { pages: [] })));
  await ko(creer(U.admin, `clients/${nid('cli')}`, F.client(U.admin, { pages: trois })));
});

test('clients : 20 pages (champs au maximum) modifiées dans le budget d\'expressions ; 21 refusées', async () => {
  const max = pages(20).map((p, i) => ({ ...p, nom: 'N'.repeat(120), lien: `https://facebook.com/${'a'.repeat(270)}`, pageId: `${i}`.padStart(64, '9'), principale: false }));
  const id = nid('cli');
  await seed(`clients/${id}`, F.client(U.admin));
  await ok(modifier(U.douaa, `clients/${id}`, { pages: max, ...maj(U.douaa) }));
  await ok(modifier(U.admin, `clients/${id}`, { pages: max.slice(0, 5), ...maj(U.admin) }));
  await ok(modifier(U.admin, `clients/${id}`, { pages: max, ...maj(U.admin) }));
  await ko(modifier(U.douaa, `clients/${id}`, { pages: pages(21), ...maj(U.douaa) }));
});

test('D47 clients : pages ARCHIVÉES (archivee + archiveeLe sur chaque entrée) — 20 entrées au maximum dans le budget ; archiver / réactiver', async () => {
  const max = pages(20).map((p, i) => ({ ...p, nom: 'N'.repeat(120), lien: `https://facebook.com/${'a'.repeat(270)}`, pageId: `${i}`.padStart(64, '9'), principale: false, archivee: true, archiveeLe: '2026-12-23' }));
  const id = nid('cli');
  await seed(`clients/${id}`, F.client(U.admin));
  for (const uid of [U.douaa, U.admin]) {
    await ok(modifier(uid, `clients/${id}`, { pages: max, ...maj(uid) }));
    await ok(modifier(uid, `clients/${id}`, { pages: [page(0), { ...page(1), archivee: true, archiveeLe: '2026-12-23', principale: false }], ...maj(uid) }));   // archiver
    await ok(modifier(uid, `clients/${id}`, { pages: [page(0), { ...page(1), principale: false }], ...maj(uid) }));                                          // réactiver : champs retirés
  }
  await ko(modifier(U.assistant, `clients/${id}`, { pages: [page(0), { ...page(1), archivee: true, archiveeLe: '2026-12-23' }], ...maj(U.assistant) }));   // l'assistante ne modifie pas
  // une entrée archivée reste soumise au contrôle de forme (identifiant, nom, lien)
  await ko(modifier(U.douaa, `clients/${id}`, { pages: [{ ...page(1), archivee: true, archiveeLe: '2026-12-23', lien: 'http://x.dz' }], ...maj(U.douaa) }));
  await ko(modifier(U.douaa, `clients/${id}`, { pages: [{ ...page(1), archivee: true, archiveeLe: '2026-12-23', pageId: '' }], ...maj(U.douaa) }));
});

test('clients : entrée de page hors contrat refusée (création ET modification)', async () => {
  const id = nid('cli');
  await seed(`clients/${id}`, F.client(U.admin));
  // Les règles contrôlent type, bornes, plateforme connue et lien https de CHAQUE entrée (jeu de champs exact et `principale`
  // booléen : normalisés par l'application, voir core/client-pages.js ; la proposition de l'assistante est contrôlée en entier).
  const mauvaises = [
    { plateforme: 'facebook', pageId: '1', nom: 'N', principale: true },                       // lien absent
    page(0, { plateforme: 'youtube' }), page(0, { plateforme: '' }), page(0, { plateforme: 5 }),
    page(0, { pageId: '' }), page(0, { pageId: 'x'.repeat(65) }), page(0, { pageId: 12345 }),
    page(0, { nom: '' }), page(0, { nom: 'x'.repeat(121) }), page(0, { nom: null }),
    page(0, { lien: 'http://facebook.com/x' }), page(0, { lien: 'javascript:alert(1)' }), page(0, { lien: 'https://a b.dz' }),
    page(0, { lien: `https://x.dz/${'a'.repeat(300)}` }), page(0, { lien: null }), page(0, { lien: 5 }),
    'texte', 5, null,
  ];
  for (const p of mauvaises) await ko(modifier(U.douaa, `clients/${id}`, { pages: [page(1), p], ...maj(U.douaa) }));
  for (const l of ['texte', 5, { a: 1 }, null]) await ko(modifier(U.douaa, `clients/${id}`, { pages: l, ...maj(U.douaa) }));
  await ko(modifier(U.douaa, `clients/${id}`, { pages: [page(0)], nom: 'Autre nom', ...maj(U.douaa) }));   // pages seules sur le chemin léger
});

test('clients : pixel, siteWeb, plateformesVoulues hors contrat refusés', async () => {
  const id = nid('cli');
  await seed(`clients/${id}`, F.client(U.admin));
  const mauvais = [
    { pixel: 'x'.repeat(65) }, { pixel: 123 }, { pixel: null },
    { siteWeb: 'http://nour.dz' }, { siteWeb: 'nour.dz' }, { siteWeb: 'https://a b.dz' }, { siteWeb: `https://x.dz/${'a'.repeat(300)}` }, { siteWeb: 5 },
    { plateformesVoulues: ['snapchat'] }, { plateformesVoulues: ['tiktok', 'tiktok'] }, { plateformesVoulues: ['instagram', 'facebook', 'whatsapp', 'tiktok', 'instagram'] },
    { plateformesVoulues: 'instagram' }, { plateformesVoulues: [5] },
  ];
  for (const m of mauvais) {
    await ko(creer(U.douaa, `clients/${nid('cli')}`, F.client(U.douaa, m)));
    await ko(modifier(U.douaa, `clients/${id}`, { ...m, ...maj(U.douaa) }));
    await ko(modifier(U.douaa, `clients/${id}`, { ...m, notes: 'avec autre champ', ...maj(U.douaa) }));
  }
  await ok(modifier(U.douaa, `clients/${id}`, { pixel: 'x'.repeat(64), siteWeb: 'https://nour.dz/boutique?x=1', plateformesVoulues: ['tiktok'], ...maj(U.douaa) }));
});

test('clients : les mises à jour qui ne touchent pas `pages` ne la revalident pas (solde, relance) ; l\'assistant ne modifie pas', async () => {
  const id = nid('cli');
  await seed(`clients/${id}`, F.client(U.admin, { pages: pages(20) }));
  await ok(modifier(U.douaa, `clients/${id}`, { soldeDzd: 5000, detteDepuis: '2026-12-01', ...maj(U.douaa) }));
  await ok(modifier(U.admin, `clients/${id}`, { derniereRelance: '2026-12-02', ...maj(U.admin) }));
  await ko(modifier(U.assistant, `clients/${id}`, { pages: [page(0)], ...maj(U.assistant) }));
  await ko(modifier(U.assistantInactif, `clients/${id}`, { pages: [page(0)], ...maj(U.assistantInactif) }));
  await ko(modifier(U.inactif, `clients/${id}`, { pages: [page(0)], ...maj(U.inactif) }));
  await ko(creer(U.assistant, `clients/${nid('cli')}`, F.client(U.assistant)));
});

// ---------------------------------------------------------------------------
// Proposition `client_pages`
// ---------------------------------------------------------------------------
const CPT = 'compteursAssistant/propositions';
const nCompteur = async () => (await lireSansRegles(CPT))?.n ?? 0;
const poserCompteur = (n) => seed(CPT, { n, dernier: 'pa_init' });
const cle = (p = 'k') => nid(p).replace(/[^A-Za-z0-9_-]/g, '_');
const PAYLOAD = (clientId = 'cli_1', over = {}) => ({ clientId, action: 'ajouter', page: { plateforme: 'facebook', pageId: '1234567890', nom: 'Boutique Nour Officiel', lien: 'https://facebook.com/nour', principale: true }, note: 'Gestionnaire Meta', ...over });

async function proposer(uid, payload, { k = cle(), over = {} } = {}) {
  const d = await db(uid);
  const id = `pa_${k}`;
  const b = writeBatch(d);
  b.set(doc(d, 'propositionsAssistant', id), { type: 'client_pages', cle: k, payload, motif: 'vu dans le gestionnaire', source: 'assistant', statut: 'a_valider', createdBy: uid, creeLe: serverTimestamp(), ...over });
  b.set(doc(d, 'auditAssistant', `${id}_creation`), { action: 'creation', propositionId: id, type: 'client_pages', par: uid, le: serverTimestamp(), refId: null, motif: null });
  b.set(doc(d, CPT), { n: (await nCompteur()) + 1, dernier: id });
  await b.commit();
  return id;
}
async function semerProp(clientId = 'cli_1', payload = PAYLOAD(clientId)) {
  const id = `pa_${cle('s')}`;
  await seed(`propositionsAssistant/${id}`, { type: 'client_pages', cle: id.slice(3), payload, motif: '', source: 'assistant', statut: 'a_valider', createdBy: U.assistant, creeLe: new Date() });
  return id;
}
/** Décision de l'admin en UN lot : (client mis à jour) + proposition + audit — comme data/propositions.js. */
async function decider(uid, id, { clientId = 'cli_1', valider = true, nouvellesPages = [page(0)], over = {}, audit = {}, sansAudit = false, sansClient = false, motif = 'Doublon' } = {}) {
  const d = await db(uid);
  const b = writeBatch(d);
  if (valider && !sansClient) b.update(doc(d, 'clients', clientId), { pages: nouvellesPages, ...maj(uid) });
  b.update(doc(d, 'propositionsAssistant', id), valider
    ? { statut: 'validee', refId: clientId, refCollection: 'clients', valideePar: uid, valideeLe: serverTimestamp(), ...over }
    : { statut: 'refusee', motifRefus: motif, refuseePar: uid, refuseeLe: serverTimestamp(), ...over });
  if (!sansAudit) {
    const action = valider ? 'validation' : 'refus';
    b.set(doc(d, 'auditAssistant', `${id}_${action}`), { action, propositionId: id, type: 'client_pages', par: uid, le: serverTimestamp(), refId: valider ? clientId : null, motif: valider ? null : motif, ...audit });
  }
  await b.commit();
}

test('assistant : crée une proposition client_pages (ajouter / modifier, lien vide, non principale) ; rien dans clients avant validation', async () => {
  await poserCompteur(0);
  const cli = nid('cli');
  await seed(`clients/${cli}`, F.client(U.admin));
  await ok(proposer(U.assistant, PAYLOAD(cli)));
  await ok(proposer(U.assistant, PAYLOAD(cli, { action: 'modifier' })));
  await ok(proposer(U.assistant, PAYLOAD(cli, { page: { plateforme: 'tiktok', pageId: '@nour_shop', nom: 'Nour TikTok', lien: '', principale: false }, note: '' })));
  if ((await lireSansRegles(`clients/${cli}`)).pages !== undefined) throw new Error('le client a été modifié avant validation');
});

test('refusé : payload client_pages hors contrat (champs, action, page exacte, liens http, bornes)', async () => {
  await poserCompteur(0);
  const p = PAYLOAD().page;
  const mauvais = [
    { ...PAYLOAD(), extra: 1 }, (({ note, ...r }) => r)(PAYLOAD()), { ...PAYLOAD(), note: 'x'.repeat(301) },
    PAYLOAD('a/b'), PAYLOAD(''), PAYLOAD(null), PAYLOAD(12),
    PAYLOAD('cli_1', { action: 'supprimer' }), PAYLOAD('cli_1', { action: 'retirer' }), PAYLOAD('cli_1', { action: null }),
    PAYLOAD('cli_1', { page: null }), PAYLOAD('cli_1', { page: 'x' }),
    PAYLOAD('cli_1', { page: { ...p, extra: 1 } }), PAYLOAD('cli_1', { page: { plateforme: 'facebook', pageId: '1', nom: 'N', principale: true } }),
    PAYLOAD('cli_1', { page: { ...p, plateforme: 'whatsapp' } }), PAYLOAD('cli_1', { page: { ...p, pageId: '' } }),
    PAYLOAD('cli_1', { page: { ...p, pageId: 'x'.repeat(65) } }), PAYLOAD('cli_1', { page: { ...p, nom: '' } }),
    PAYLOAD('cli_1', { page: { ...p, archivee: true } }), PAYLOAD('cli_1', { page: { ...p, archivee: true, archiveeLe: '2026-12-23' } }),   // D47 : l'archivage reste humain
    PAYLOAD('cli_1', { page: { ...p, nom: 'x'.repeat(121) } }), PAYLOAD('cli_1', { page: { ...p, lien: 'http://x.dz' } }),
    PAYLOAD('cli_1', { page: { ...p, lien: 'https://a b.dz' } }), PAYLOAD('cli_1', { page: { ...p, principale: 'oui' } }),
  ];
  for (const m of mauvais) await ko(proposer(U.assistant, m));
  // seul l'assistant crée ; l'admin et l'équipe non
  await ko(proposer(U.admin, PAYLOAD(), { over: { createdBy: U.admin } }));
  await ko(proposer(U.douaa, PAYLOAD(), { over: { createdBy: U.douaa } }));
});

test('admin : valide en un lot (client mis à jour + proposition validée refId = clientId + audit) ; état figé', async () => {
  const cli = nid('cli');
  await seed(`clients/${cli}`, F.client(U.admin));
  const id = await semerProp(cli);
  await ko(decider(U.admin, id, { clientId: cli, over: { refId: id } }));                    // refId = id de la proposition : refusé
  await ko(decider(U.admin, id, { clientId: cli, over: { refCollection: 'depenses' } }));
  await ko(decider(U.admin, id, { clientId: cli, audit: { refId: id } }));                   // audit incohérent avec la décision
  await ko(decider(U.admin, id, { clientId: cli, sansAudit: true }));
  await ko(decider(U.admin, id, { clientId: cli, over: { valideePar: U.douaa } }));
  await ko(decider(U.admin, id, { clientId: cli, over: { payload: PAYLOAD(cli, { note: 'retouchée' }) } }));
  await ko(decider(U.admin, id, { clientId: cli, nouvellesPages: pages(21) }));              // le client reste soumis à ses règles
  await ok(decider(U.admin, id, { clientId: cli, nouvellesPages: [page(0)] }));
  const lu = await lireSansRegles(`clients/${cli}`);
  if (lu.pages.length !== 1) throw new Error('pages non écrites');
  await ko(decider(U.admin, id, { clientId: cli }));                                          // déjà décidée
  await ko(decider(U.admin, id, { clientId: cli, valider: false }));
});

test('admin : valider une proposition dont le client n\'existe pas est refusé ; équipe et assistant ne décident jamais', async () => {
  const idAbsent = await semerProp('cli_absent_xyz');
  await ko(decider(U.admin, idAbsent, { clientId: 'cli_absent_xyz', sansClient: true }));
  const cli = nid('cli');
  await seed(`clients/${cli}`, F.client(U.admin));
  const id = await semerProp(cli);
  for (const uid of [U.douaa, U.partage, U.assistant, U.inactif, U.adminInactif]) {
    await ko(decider(uid, id, { clientId: cli }));
    await ko(decider(uid, id, { clientId: cli, valider: false }));
  }
});

test('admin : refuse avec motif (le client existe, c\'est normal) ; sans motif, ou avec champs de validation : refusé', async () => {
  const cli = nid('cli');
  await seed(`clients/${cli}`, F.client(U.admin));
  const id = await semerProp(cli);
  await ko(decider(U.admin, id, { clientId: cli, valider: false, motif: '' }));
  await ko(decider(U.admin, id, { clientId: cli, valider: false, over: { refId: cli } }));
  await ok(decider(U.admin, id, { clientId: cli, valider: false }));
  const lu = await lireSansRegles(`propositionsAssistant/${id}`);
  if (lu.statut !== 'refusee') throw new Error('statut');
  const intact = await lireSansRegles(`clients/${cli}`);
  if (intact.pages !== undefined) throw new Error('un refus ne doit rien écrire dans le client');
});

test('les autres types gardent leur contrat : validation = refId = id de la proposition, vraie écriture au même id', async () => {
  const id = `pa_${cle('f')}`;
  await seed(`propositionsAssistant/${id}`, { type: 'frais', cle: id.slice(3), payload: { date: '2026-12-20', categorie: 'transport', libelle: 'Taxi', caisse: 'liquide', montantDzd: 800, montantUsdCents: 0, note: '' },
    motif: '', source: 'assistant', statut: 'a_valider', createdBy: U.assistant, creeLe: new Date() });
  await seed(`depenses/${id}`, F.depense(U.admin));
  const d = await db(U.admin);
  const b = writeBatch(d);
  b.update(doc(d, 'propositionsAssistant', id), { statut: 'validee', refId: 'cli_1', refCollection: 'depenses', valideePar: U.admin, valideeLe: serverTimestamp() });
  b.set(doc(d, 'auditAssistant', `${id}_validation`), { action: 'validation', propositionId: id, type: 'frais', par: U.admin, le: serverTimestamp(), refId: 'cli_1', motif: null });
  await ko(b.commit());
  await ok(decider(U.admin, id, { clientId: id, sansClient: true, over: { refCollection: 'depenses' }, audit: { type: 'frais' } }));
});
