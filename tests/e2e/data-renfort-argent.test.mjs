// Renfort « argent » : écritures contre totaux, sur les émulateurs (aucune donnée réelle).
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';

const PROJECT = process.env.GCLOUD_PROJECT || 'demo-crm';
const FS = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';
const AU = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099';

const S = await import('../../src/data/sdk.js');
const { app, db, auth } = await import('../../src/data/firebase.js');
const session = await import('../../src/data/session.js');
const { repos } = await import('../../src/data/repo.js');
const reglages = await import('../../src/data/reglages.js');
const M = await import('../../src/data/metier.js');
const ch = await import('../../src/data/chargements.js');
const users = await import('../../src/data/utilisateurs.js');
const sauv = await import('../../src/data/sauvegarde.js');
const { ErreurMetier } = await import('../../src/core/erreurs.js');
const { jourDe, ajouterJours, bornesMois, moisDe } = await import('../../src/core/dates.js');
const { soldeClient } = await import('../../src/core/debts.js');
const { lignesCaisse, ouvertureDepuisReglages, soldes } = await import('../../src/core/ledger.js');

// ---------------------------------------------------------------------------
// Aides : amorçage par REST (contourne les règles), assertions d'erreur
// ---------------------------------------------------------------------------
const MDP = 'motdepasse-test-1';
const now0 = Date.now();
const today = jourDe(now0);
const depuis = ajouterJours(today, -30);
const moisCourant = moisDe(today);
const UIDS = {};

function enc(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'string') return { stringValue: v };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(enc) } };
  return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, enc(x)])) } };
}
async function adminSet(chemin, data) {
  const r = await fetch(`http://${FS}/v1/projects/${PROJECT}/databases/(default)/documents/${chemin}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', authorization: 'Bearer owner' },
    body: JSON.stringify({ fields: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, enc(v)])) }),
  });
  assert.ok(r.ok, `adminSet ${chemin}: ${r.status} ${await r.text()}`);
}
async function viderFirestore() {
  const r = await fetch(`http://${FS}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' });
  assert.ok(r.ok);
}
async function creerCompte(email) {
  const r = await fetch(`http://${AU}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: MDP, returnSecureToken: true }),
  });
  const j = await r.json();
  assert.ok(j.localId, JSON.stringify(j));
  return j.localId;
}
const PROFILS = {
  admin: { nom: 'Admin', role: 'admin', membre: 'dirigeant', actif: true, langue: 'fr' },
  douaa: { nom: 'Équipe 1', role: 'equipe', membre: 'douaa', actif: true, langue: 'fr' },
  ryma: { nom: 'Équipe 2', role: 'equipe', membre: 'ryma', actif: true, langue: 'fr' },
  partage: { nom: 'Compte partagé', role: 'equipe', membre: null, actif: true, langue: 'fr' },
  inactif: { nom: 'Inactif', role: 'equipe', membre: 'wissem', actif: false, langue: 'fr' },
};
async function semerProfils({ avecReglages = true } = {}) {
  for (const [cle, p] of Object.entries(PROFILS)) {
    await adminSet(`users/${UIDS[cle]}`, { ...p, email: `${cle}@test.dz`, createdAt: now0, createdBy: UIDS.admin, updatedAt: now0, updatedBy: UIDS.admin });
  }
  if (avecReglages) await semerReglages();
}
async function semerReglages(caisses = {}) {
  const { fusionnerReglages } = await import('../../src/core/constants.js');
  await adminSet('settings/general', {
    ...fusionnerReglages({ caisses: { depuis, liquideDzd: 0, baridimobDzd: 0, usdtCents: 0, ...caisses } }),
    updatedAt: now0, updatedBy: UIDS.admin,
  });
}
const login = (cle) => session.connexion(`${cle}@test.dz`, MDP);

async function rejette(promesse, code, { regles = false } = {}) {
  await assert.rejects(promesse, (e) => {
    assert.ok(e instanceof ErreurMetier, `ErreurMetier attendue, reçu: ${e?.stack ?? e}`);
    assert.equal(e.code, code, `code attendu ${code}, reçu ${e.code} ${JSON.stringify(e.details)}`);
    if (regles) assert.match(String(e.details?.cause), /permission-denied/, 'le refus doit venir des règles Firestore');
    return true;
  });
}
const refusRegles = (p) => rejette(p, 'refuse', { regles: true });

const lire = (col, id) => repos[col].get(id);
const client = (nom = 'Client Test') => M.creerClient({ nom, telephone: '0555 12 34 56' });
const saisieOp = (clientId, o = {}) => ({
  clientId, offreId: null, libelle: 'Boost 7 jours', plateforme: 'meta', comptePubId: null,
  prixDzd: 30000, budgetUsdCents: 10000, tauxAchat: 250, dureeJours: 7, executePar: 'douaa',
  lanceMaintenant: false, ...o,
});
const espece = (montantDzd) => ({ caisse: 'liquide', montantDzd, montantUsdCents: 0 });

const C = await import('../../src/data/cloture-mois.js');
const { fichePaie } = await import('../../src/core/payroll.js');

const verrou = `${moisCourant}-01`;
const moisClos = ajouterJours(verrou, -5);            // une date du mois clos
const meta = () => ({ source: 'app', createdAt: now0, createdBy: UIDS.admin, updatedAt: now0, updatedBy: UIDS.admin });

before(async () => {
  await viderFirestore();
  for (const cle of Object.keys(PROFILS)) UIDS[cle] = await creerCompte(`renfort-${cle}@test.dz`);
  await semerProfils({ avecReglages: false });
  await semerReglages({ depuis: ajouterJours(verrou, -90) });
  const { fusionnerReglages } = await import('../../src/core/constants.js');
  await adminSet('settings/general', {
    ...fusionnerReglages({ caisses: { depuis: ajouterJours(verrou, -90), liquideDzd: 0, baridimobDzd: 0, usdtCents: 0 } }),
    verrouCompta: verrou, updatedAt: now0, updatedBy: UIDS.admin,
  });
  await session.connexion('renfort-admin@test.dz', MDP);
});
after(async () => {
  try { await session.deconnexion(); } catch { /* ignoré */ }
  await S.deleteApp(app);
});

describe('contre-passation d’une avance sur salaire', () => {
  it('l’avance est désactivée : la paie ne retient plus un argent revenu en caisse', async () => {
    const debut = moisDe(moisClos);
    await adminSet('avancesSalaire/av1', { employeId: 'emp1', montantDzd: 30000, mois: 3, debut, actif: true, ...meta() });
    await adminSet('depenses/dep_av1', {
      date: moisClos, categorie: 'avance_salaire', libelle: 'Avance sur salaire', caisse: 'liquide', montantDzd: 30000,
      montantUsdCents: 0, employeId: 'emp1', periode: debut, chargeFixeId: null, avanceId: 'av1', note: '', ...meta(),
    });
    await C.contrepasser('depenses', 'dep_av1', 'avance jamais remise');
    const avances = await repos.avancesSalaire.list();
    const fiche = fichePaie({ employeId: 'emp1', mois: moisCourant, salaireBaseDzd: 50000, avances });
    assert.equal(fiche.retenueAvancesDzd, 0);
  });
});

describe('fiche d’un client fusionné', () => {
  it('« Dépensé chez nous » et le nombre de sponsors comptent aussi le client absorbé', async () => {
    const a = await client('Doublon A');
    const b = await client('Doublon B');
    await M.enregistrerOperation(saisieOp(a, { lanceMaintenant: true, dateExecution: Date.now(), prixDzd: 12000 }));
    await M.enregistrerOperation(saisieOp(b, { lanceMaintenant: true, dateExecution: Date.now(), prixDzd: 8000 }));
    await M.fusionnerClients(a, b);
    const st = await ch.statsClientServeur(b, [a]);
    assert.equal(st.totalDzd, 20000);
    assert.equal(st.nbSponsors, 2);
  });
});
