// Lot 3 : sauvegarde complète (admin, vraies règles) puis RESTAURATION sur émulateur, comparée document par document.
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/data-restauration.test.mjs"
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

globalThis.__HICHEM_EMU__ = true;
const PROJECT = process.env.GCLOUD_PROJECT || 'demo-crm';
const FS = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';
const AU = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099';
const BASE = `http://${FS}/v1/projects/${PROJECT}/databases/(default)/documents`;

const S = await import('../../src/data/sdk.js');
const { app, db, auth } = await import('../../src/data/firebase.js');
const session = await import('../../src/data/session.js');
const { exporterTout } = await import('../../src/data/sauvegarde.js');
const { COLLECTIONS_SAUVEGARDE } = await import('../../src/core/sauvegarde.js');

const OWNER = { 'content-type': 'application/json', authorization: 'Bearer owner' };
const champs = () => ({
  texte: { stringValue: 'زبون é "guillemets" ;' }, entier: { integerValue: '1500000' }, decimal: { doubleValue: 253.81 },
  vrai: { booleanValue: true }, rien: { nullValue: null }, le: { timestampValue: '2026-12-20T10:11:12.123456Z' },
  liste: { arrayValue: { values: [{ integerValue: '1' }, { mapValue: { fields: { le: { timestampValue: '2026-01-02T03:04:05Z' } } } }] } },
  vide: { arrayValue: {} }, objet: { mapValue: { fields: {} } },
});
async function ecrire(chemin, fields) {
  const r = await fetch(`${BASE}/${chemin}`, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields }) });
  assert.ok(r.ok, `${chemin}: ${r.status} ${await r.text()}`);
}
async function lireBase() {
  const base = {};
  for (const col of COLLECTIONS_SAUVEGARDE) {
    let page = '';
    do {
      const r = await fetch(`${BASE}/${col}?pageSize=100${page ? `&pageToken=${encodeURIComponent(page)}` : ''}`, { headers: OWNER });
      assert.ok(r.ok);
      const j = await r.json();
      for (const d of j.documents ?? []) base[`${col}/${d.name.split('/').pop()}`] = d.fields ?? {};
      page = j.nextPageToken;
    } while (page);
  }
  return base;
}
async function vider() {
  assert.ok((await fetch(`http://${FS}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' })).ok);
}
const outil = (...args) => spawnSync(process.execPath, ['tools/restaurer-sauvegarde.mjs', ...args], {
  encoding: 'utf8', env: { ...process.env, FIRESTORE_EMULATOR_HOST: FS },
});

let dossier;
let fichier;
let avant;
let sauvegarde;

before(async () => {
  await vider();
  const r = await fetch(`http://${AU}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'admin-sauv@test.dz', password: 'motdepasse-test-1', returnSecureToken: true }),
  });
  const { localId } = await r.json();
  assert.ok(localId);
  for (const col of COLLECTIONS_SAUVEGARDE) {
    if (col === 'users') continue;
    const id = col === 'compteursAssistant' ? 'propositions' : 'doc_1';
    await ecrire(`${col}/${id}`, col === 'trackingLiens' ? { ...champs(), code: { stringValue: 'doc_1' } } : champs());
  }
  await ecrire('trackingPublic/ancien_code', { actif: { booleanValue: false } }); // lien révoqué, plus référencé
  for (let i = 0; i < 450; i++) await ecrire(`journal/jrn_${i}`, { n: { integerValue: String(i) } }); // plus d'un lot / d'une page
  await ecrire(`users/${localId}`, {
    nom: { stringValue: 'Responsable' }, role: { stringValue: 'admin' }, actif: { booleanValue: true },
    membre: { stringValue: 'dirigeant' }, langue: { stringValue: 'fr' }, email: { stringValue: 'admin-sauv@test.dz' },
  });
  avant = await lireBase();
  await session.connexion('admin-sauv@test.dz', 'motdepasse-test-1');
  sauvegarde = await exporterTout();
  dossier = mkdtempSync(join(tmpdir(), 'sauv-'));
  fichier = join(dossier, 'sauvegarde.json');
  writeFileSync(fichier, JSON.stringify(sauvegarde, null, 1));
});

after(async () => {
  rmSync(dossier, { recursive: true, force: true });
  await session.deconnexion().catch(() => {});
  await S.deleteApp(app).catch(() => {});
});

describe('sauvegarde complète et restauration', () => {
  it('l’admin exporte chaque collection, remboursements compris', () => {
    assert.deepEqual(Object.keys(sauvegarde.collections).sort(), [...COLLECTIONS_SAUVEGARDE].sort());
    for (const col of COLLECTIONS_SAUVEGARDE) assert.ok(sauvegarde.collections[col].length >= 1, col);
    assert.equal(sauvegarde.controle.total, Object.keys(avant).length - 1); // sans le lien révoqué
    delete avant['trackingPublic/ancien_code'];
  });

  it('sans --ecrire : simulation, rien n’est écrit', async () => {
    await vider();
    const r = outil(fichier, '--emulateur');
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /SIMULATION/);
    assert.deepEqual(await lireBase(), {});
  });

  it('restauration dans une base vide : identique document par document', async () => {
    const r = outil(fichier, '--emulateur', '--ecrire');
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /RESTAURATION VÉRIFIÉE/);
    assert.deepEqual(await lireBase(), avant);
  });

  it('répare modifications et suppressions ; les documents en trop restent sauf --effacer-en-trop', async () => {
    await ecrire('clients/doc_1', { texte: { stringValue: 'abîmé' } });
    await fetch(`${BASE}/remboursements/doc_1`, { method: 'DELETE', headers: OWNER });
    await ecrire('clients/en_trop', { n: { integerValue: '1' } });
    let r = outil(fichier, '--emulateur', '--ecrire');
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /clients\/en_trop/);
    await ecrire('trackingPublic/ancien_code', { actif: { booleanValue: false } });
    const { 'clients/en_trop': trop, 'trackingPublic/ancien_code': revoque, ...reste } = await lireBase();
    assert.ok(trop);
    assert.deepEqual(reste, avant);
    r = outil(fichier, '--emulateur', '--ecrire', '--effacer-en-trop');
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const { 'trackingPublic/ancien_code': encore, ...sansRevoque } = await lireBase();
    assert.ok(revoque && encore, 'un lien révoqué n’est jamais effacé');
    assert.deepEqual(sansRevoque, avant);
    await fetch(`${BASE}/trackingPublic/ancien_code`, { method: 'DELETE', headers: OWNER });
  });

  it('une collection absente du fichier n’est jamais effacée', async () => {
    const partiel = join(dossier, 'partiel.json');
    writeFileSync(partiel, JSON.stringify({ format: 'hichem-crm', version: 1, exporteLe: 1, collections: { offres: sauvegarde.collections.offres }, horodatages: sauvegarde.horodatages }));
    const r = outil(partiel, '--emulateur', '--ecrire', '--effacer-en-trop');
    assert.match(r.stdout, /ATTENTION/);
    const apres = await lireBase();
    assert.ok(apres['clients/doc_1']);
    assert.equal(Object.keys(apres).length, Object.keys(avant).length);
  });

  it('avertit pour un fichier de l’ancien export (dates serveur non conservées)', () => {
    const ancien = join(dossier, 'ancien.json');
    writeFileSync(ancien, JSON.stringify({ format: 'hichem-crm', version: 1, exporteLe: 1, collections: { offres: [] } }));
    assert.match(outil(ancien, '--emulateur').stdout, /ANCIEN FORMAT/);
    assert.doesNotMatch(outil(fichier, '--emulateur').stdout, /ANCIEN FORMAT/);
  });

  it('refuse un fichier modifié ou tronqué, et la vraie base sans confirmation', async () => {
    const abime = join(dossier, 'abime.json');
    writeFileSync(abime, JSON.stringify({ ...sauvegarde, collections: { ...sauvegarde.collections, clients: [] } }));
    let r = outil(abime, '--emulateur', '--ecrire');
    assert.equal(r.status, 1);
    assert.match(r.stderr, /clients/);
    r = outil(fichier, '--projet', 'new-crm-2027', '--ecrire');
    assert.equal(r.status, 1);
    assert.match(r.stderr, /RESTAURER new-crm-2027/);
    assert.deepEqual(await lireBase(), avant);
  });
});
