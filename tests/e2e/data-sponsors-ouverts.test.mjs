// Sponsor ouvert — couche src/data contre les émulateurs Firestore + Auth (règles réellement appliquées).
// Génération idempotente (exécutions concurrentes), confirmation, budget, arrêt, clôture J+7 (opération
// récapitulative, dette inchangée au dinar), réparation des soldes (0 correction avant ET après la clôture).
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/data-sponsors-ouverts.test.mjs"
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';

globalThis.__HICHEM_EMU__ = true;
const PROJECT = process.env.GCLOUD_PROJECT || 'demo-crm';
const FS = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';
const AU = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099';

const S = await import('../../src/data/sdk.js');
const { app } = await import('../../src/data/firebase.js');
const session = await import('../../src/data/session.js');
const { repos } = await import('../../src/data/repo.js');
const M = await import('../../src/data/metier.js');
const SOD = await import('../../src/data/sponsors-ouverts.js');
const ch = await import('../../src/data/chargements.js');
const sauv = await import('../../src/data/sauvegarde.js');
const { ErreurMetier } = await import('../../src/core/erreurs.js');
const { jourDe, ajouterJours } = await import('../../src/core/dates.js');
const { soldeClient } = await import('../../src/core/debts.js');
const { fusionnerReglages } = await import('../../src/core/constants.js');

const MDP = 'motdepasse-test-1';
const now0 = Date.now();
const today = jourDe(now0);
const J = (n) => ajouterJours(today, n);
const depuis = J(-30);
const UIDS = {};

function enc(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'string') return { stringValue: v };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(enc) } };
  return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, enc(x)])) } };
}
/** Écrit (ou complète, avec `champs`) un document en contournant les règles (jeton « owner »). */
async function adminSet(chemin, data, { champs = null } = {}) {
  const masque = champs ? `?${champs.map((c) => `updateMask.fieldPaths=${encodeURIComponent(c)}`).join('&')}` : '';
  const r = await fetch(`http://${FS}/v1/projects/${PROJECT}/databases/(default)/documents/${chemin}${masque}`, {
    method: 'PATCH', headers: { 'content-type': 'application/json', authorization: 'Bearer owner' },
    body: JSON.stringify({ fields: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, enc(v)])) }),
  });
  assert.ok(r.ok, `adminSet ${chemin}: ${r.status} ${await r.text()}`);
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
  admin: { nom: 'Hichem', role: 'admin', membre: 'dirigeant', actif: true, langue: 'fr' },
  douaa: { nom: 'Douaa', role: 'equipe', membre: 'douaa', actif: true, langue: 'fr' },
  ryma: { nom: 'Ryma', role: 'equipe', membre: 'ryma', actif: true, langue: 'fr' },
};
const login = (cle) => session.connexion(`${cle}@test.dz`, MDP);
async function rejette(promesse, code) {
  await assert.rejects(promesse, (e) => {
    assert.ok(e instanceof ErreurMetier, `ErreurMetier attendue, reçu: ${e?.stack ?? e}`);
    assert.equal(e.code, code, `code attendu ${code}, reçu ${e.code} ${JSON.stringify(e.details)}`);
    return true;
  });
}
const lignesDe = async (sid) => (await repos.lignesSponsorOuvert.list({ where: [['sponsorId', '==', sid]] })).sort((a, b) => a.jour.localeCompare(b.jour));
const solde = async (cid) => (await repos.clients.get(cid)).soldeDzd;
const saisie = (clientId, o = {}) => ({ clientId, plateforme: 'meta', executePar: 'douaa', debut: J(-3), budgetUsdCents: 1000, tauxVente: 357, note: '', ...o });
/** Sponsor écrit directement (sans génération) : pour préparer un début ancien ou un arrêt ancien. */
const sponsorBrut = (cid, o = {}) => ({
  clientId: cid, clientNom: 'X', plateforme: 'meta', comptePubId: null, executePar: 'douaa', enregistrePar: UIDS.douaa,
  debut: o.debut ?? J(-4), fin: null, statut: 'actif',
  paliers: [{ du: o.debut ?? J(-4), budgetUsdCents: 1000, tauxVente: 357, parUid: UIDS.douaa, le: now0 }],
  tauxAchat: 255, note: '', arreteLe: null, arreteJour: null, arreteParUid: null, recapOperationId: null, recap: null,
  clotureLe: null, clotureParUid: null, source: 'app', createdAt: now0, createdBy: UIDS.douaa, updatedAt: now0, updatedBy: UIDS.douaa, ...o,
});

before(async () => {
  await fetch(`http://${FS}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' });
  await fetch(`http://${AU}/emulator/v1/projects/${PROJECT}/accounts`, { method: 'DELETE' });
  for (const cle of Object.keys(PROFILS)) UIDS[cle] = await creerCompte(`${cle}@test.dz`);
  for (const [cle, p] of Object.entries(PROFILS)) {
    await adminSet(`users/${UIDS[cle]}`, { ...p, email: `${cle}@test.dz`, createdAt: now0, createdBy: UIDS.admin, updatedAt: now0, updatedBy: UIDS.admin });
  }
  await adminSet('settings/general', { ...fusionnerReglages({ caisses: { depuis, liquideDzd: 0, baridimobDzd: 0, usdtCents: 0 } }), updatedAt: now0, updatedBy: UIDS.admin });
});
after(async () => {
  try { await session.deconnexion(); } catch { /* ignoré */ }
  await S.deleteApp(app);
  // Laisser les émulateurs vides : data.test.mjs (lancé après ce fichier) ne vide que Firestore, pas les comptes.
  await fetch(`http://${FS}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' });
  await fetch(`http://${AU}/emulator/v1/projects/${PROJECT}/accounts`, { method: 'DELETE' });
});

describe('sponsor ouvert : cycle complet', () => {
  let cid;
  let sid;
  it('création (équipe) : début J−3 → 3 lignes générées tout de suite, dette = 3 × 3 570', async () => {
    await login('douaa');
    cid = await M.creerClient({ nom: 'Client Ouvert', telephone: '0555 11 22 33' });
    sid = await SOD.creerSponsorOuvert(saisie(cid));
    assert.match(sid, /^so_[0-9a-f]{16}$/);
    const sp = await repos.sponsorsOuverts.get(sid);
    assert.equal(sp.statut, 'actif');
    assert.equal(sp.enregistrePar, UIDS.douaa);
    assert.equal(sp.paliers.length, 1);
    assert.equal(sp.tauxAchat, 255);
    const ls = await lignesDe(sid);
    assert.deepEqual(ls.map((l) => l.jour), [J(-3), J(-2), J(-1)]);
    assert.ok(ls.every((l) => l.dzd === 3570 && l.statut === 'estime' && l.id === `${sid}_${l.jour}`));
    assert.ok(!ls.some((l) => l.jour === today), 'jamais aujourd\'hui');
    assert.equal(await solde(cid), 10710);
    const c = await repos.clients.get(cid);
    assert.equal(c.detteDepuis, today);
  });
  it('génération relancée : idempotente (rien de plus)', async () => {
    const r = await SOD.genererLignes();
    assert.equal(r.crees, 0);
    assert.deepEqual(r.erreurs, []);
    assert.equal((await lignesDe(sid)).length, 3);
    assert.equal(await solde(cid), 10710);
  });
  it('réparation des soldes (admin) : 0 correction (les lignes ouvertes sont dans la formule)', async () => {
    await login('admin');
    assert.equal((await M.recalculerSoldesClients()).corriges, 0);
    assert.equal(await solde(cid), 10710);
    const f = await ch.chargerFicheClient(cid);
    assert.equal(f.lignesOuvertes.length, 3);
    assert.equal(soldeClient(f.client, f.operations, f.ventes, f.encaissements, f.lignesOuvertes), 10710);
  });
  it('confirmation 8,37 $ (estimé 10 $) : dette −582 ; modifiable ensuite', async () => {
    await login('ryma');
    const r = await SOD.confirmerLigne(`${sid}_${J(-1)}`, 837);
    assert.deepEqual(r, { confirmees: 1, deltaDzd: -582 });
    const l = await repos.lignesSponsorOuvert.get(`${sid}_${J(-1)}`);
    assert.equal(l.statut, 'confirme');
    assert.equal(l.dzd, 2988);
    assert.equal(l.confirmeParUid, UIDS.ryma);
    assert.equal(await solde(cid), 10128);
    await SOD.confirmerLignes([{ ligneId: `${sid}_${J(-3)}`, usdCents: 1000 }, { ligneId: `${sid}_${J(-2)}`, usdCents: 1000 }]);
    assert.equal(await solde(cid), 10128, 'confirmé au montant prévu : delta 0');
    await rejette(SOD.confirmerLigne(`${sid}_${J(-1)}`, -1), 'positif_attendu');
  });
  it('budget : demain 20 $ (équipe) ; lignes existantes inchangées ; taux réservé à l\'admin', async () => {
    await login('douaa');
    await SOD.changerBudget(sid, { budgetUsdCents: 2000 });
    const sp = await repos.sponsorsOuverts.get(sid);
    assert.equal(sp.paliers.length, 2);
    assert.equal(sp.paliers[1].du, J(1));
    assert.equal(sp.paliers[1].tauxVente, 357);
    assert.equal(sp.paliers[1].parUid, UIDS.douaa);
    assert.equal((await lignesDe(sid))[0].dzd, 3570);
    await rejette(SOD.changerBudget(sid, { budgetUsdCents: 2000, tauxVente: 380 }), 'refuse');
    await rejette(SOD.changerBudget(sid, { budgetUsdCents: 2000, du: J(-1) }), 'date_invalide');
    await login('admin');
    await SOD.changerBudget(sid, { budgetUsdCents: 2000, tauxVente: 360, du: today });
    assert.equal((await repos.sponsorsOuverts.get(sid)).paliers[2].tauxVente, 360);
  });
  it('arrêt : fin avant la dernière ligne refusée ; fin = hier acceptée', async () => {
    await login('douaa');
    await rejette(SOD.arreter(sid, J(-2)), 'date_invalide');
    await rejette(SOD.arreter(sid, J(1)), 'date_future');
    await SOD.arreter(sid, J(-1));
    const sp = await repos.sponsorsOuverts.get(sid);
    assert.equal(sp.statut, 'arrete');
    assert.equal(sp.fin, J(-1));
    assert.equal(sp.arreteJour, today);
    assert.equal(sp.arreteParUid, UIDS.douaa);
    await rejette(SOD.changerBudget(sid, { budgetUsdCents: 3000 }), 'transition_interdite');
  });
  it('clôture avant le délai : rien', async () => {
    const r = await SOD.cloturerDus();
    assert.equal(r.clotures, 0);
    assert.equal((await repos.sponsorsOuverts.get(sid)).statut, 'arrete');
  });
  it('clôture à J+8 : opération récapitulative ope_{id} (lancée, prix = Σ lignes), dette INCHANGÉE, lignes conservées', async () => {
    await adminSet(`sponsorsOuverts/${sid}`, { arreteJour: J(-8), arreteLe: now0 - 8 * 86_400_000 }, { champs: ['arreteJour', 'arreteLe'] });
    const avant = await solde(cid);
    const somme = (await lignesDe(sid)).reduce((t, l) => t + l.dzd, 0);
    assert.equal(avant, somme);
    await login('douaa');
    assert.deepEqual(await SOD.cloturerDus(), { clotures: 0, suspendus: [] }, 'clôture réservée à l\'admin');
    await login('admin');
    const r = await SOD.cloturerDus();
    assert.deepEqual(r, { clotures: 1, suspendus: [] });
    const op = await repos.operations.get(`ope_${sid}`);
    assert.equal(op.statut, 'lance');
    assert.equal(op.prixDzd, somme);
    assert.equal(op.budgetUsdCents, 1000 + 1000 + 837);
    assert.equal(op.clientId, cid);
    assert.equal(op.executePar, 'douaa');
    assert.equal(op.dureeJours, 1);
    assert.equal(op.jourExecution, J(-1));
    assert.equal(op.stockUsd, true);
    assert.match(op.libelle, /^Sponsor ouvert Meta /);
    const sp = await repos.sponsorsOuverts.get(sid);
    assert.equal(sp.statut, 'cloture');
    assert.equal(sp.recapOperationId, `ope_${sid}`);
    assert.equal(sp.recap.totalDzd, somme);
    assert.equal(sp.recap.nbJours, 3);
    assert.equal(await solde(cid), avant, 'la dette ne bouge pas d\'un dinar');
    assert.equal((await lignesDe(sid)).length, 3, 'aucune ligne supprimée');
    assert.equal((await SOD.cloturerDus()).clotures, 0, 'seconde exécution : rien');
  });
  it('après clôture : réparation 0 correction ; confirmation refusée ; fiche cohérente', async () => {
    await login('admin');
    assert.equal((await M.recalculerSoldesClients()).corriges, 0);
    const f = await ch.chargerFicheClient(cid);
    assert.equal(f.lignesOuvertes.length, 0, 'les lignes du sponsor clôturé ne comptent plus');
    assert.equal(soldeClient(f.client, f.operations, f.ventes, f.encaissements, f.lignesOuvertes), f.client.soldeDzd);
    await rejette(SOD.confirmerLigne(`${sid}_${J(-1)}`, 0), 'transition_interdite');
  });
  it('sauvegarde JSON : les deux collections sont exportées', async () => {
    const s = await sauv.exporterTout();
    assert.equal(s.collections.sponsorsOuverts.length >= 1, true);
    assert.equal(s.collections.lignesSponsorOuvert.length, 3);
  });
});

describe('sponsor ouvert : concurrence, annulation, reprise, refus', () => {
  it('deux exécutions CONCURRENTES (et un 3e appel ciblé) : 4 lignes et une seule dette', async () => {
    await login('douaa');
    const cid = await M.creerClient({ nom: 'Client Concurrence' });
    const sid = 'so_concurrence0001';
    await adminSet(`sponsorsOuverts/${sid}`, sponsorBrut(cid, { debut: J(-4) }));
    const rs = await Promise.all([SOD.genererLignes(), SOD.genererLignes(), SOD.genererLignes({ sponsorId: sid })]);
    assert.equal(rs.reduce((t, r) => t + r.crees, 0), 4, JSON.stringify(rs));
    assert.deepEqual(rs.flatMap((r) => r.erreurs), []);
    assert.equal((await lignesDe(sid)).length, 4);
    assert.equal(await solde(cid), 4 * 3570);
    const [a, b] = [SOD.executerSponsorsOuverts(), SOD.executerSponsorsOuverts()];
    assert.equal(a, b, 'une seule exécution à la fois (même promesse)');
    const r = await a;
    assert.equal(r.crees, 0);
  });
  it('annulation : sans ligne oui ; avec lignes non ; reprise après arrêt', async () => {
    await login('douaa');
    const cid = await M.creerClient({ nom: 'Client Annulation' });
    const s1 = await SOD.creerSponsorOuvert(saisie(cid, { debut: today }));
    assert.equal((await lignesDe(s1)).length, 0);
    await SOD.annuler(s1);
    assert.equal((await repos.sponsorsOuverts.get(s1)).statut, 'annule');
    const s2 = await SOD.creerSponsorOuvert(saisie(cid, { debut: J(-2), plateforme: 'tiktok' }));
    await rejette(SOD.annuler(s2), 'transition_interdite');
    await rejette(SOD.arreter(s2, J(-2)), 'date_invalide');           // la ligne d'hier existe déjà
    await SOD.arreter(s2, J(-1));
    await SOD.reprendre(s2);
    const sp = await repos.sponsorsOuverts.get(s2);
    assert.equal(sp.statut, 'actif');
    assert.equal(sp.fin, null);
    assert.equal((await lignesDe(s2)).length, 2);
  });
  it('refus : client archivé (désarchiver d\'abord), exécutant absent, début futur ou trop ancien', async () => {
    await login('douaa');
    const cid = await M.creerClient({ nom: 'Client Archivé' });
    await M.modifierClient(cid, { archive: true });
    await rejette(SOD.creerSponsorOuvert(saisie(cid)), 'valeur_inconnue');
    const c2 = await M.creerClient({ nom: 'Client Refus' });
    await rejette(SOD.creerSponsorOuvert(saisie(c2, { executePar: '' })), 'executant_requis');
    await rejette(SOD.creerSponsorOuvert(saisie(c2, { debut: J(1) })), 'date_future');
    await rejette(SOD.creerSponsorOuvert(saisie(c2, { debut: J(-31) })), 'date_verrouillee');
  });
  it('chargements : sponsors vivants et lignes estimées', async () => {
    const d = await ch.chargerSponsorsOuverts();
    assert.ok(d.sponsorsOuverts.every((s) => ['actif', 'arrete'].includes(s.statut)));
    assert.ok(d.lignesSo.every((l) => l.statut === 'estime'));
    assert.ok(d.lignesSo.length >= 4);
    const so = await ch.chargerSponsorOuvert('so_concurrence0001');
    assert.equal(so.lignes.length, 4);
    assert.equal(so.lignes[0].jour, J(-1), 'plus récent en haut');
    assert.equal(so.client.nom, 'Client Concurrence');
  });
});
