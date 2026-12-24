// Tests de la couche src/data contre les émulateurs Firestore + Auth.
// Lancement :
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/"
// Les règles (firestore.rules) sont réellement appliquées : un mauvais rôle reçoit permission-denied
// traduit en ErreurMetier('refuse'). Les comptes sont créés par l'API REST des émulateurs, les profils
// `users/*` par l'API REST Firestore avec le jeton « owner » (qui contourne les règles).
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';

globalThis.__HICHEM_EMU__ = true;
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
  admin: { nom: 'Hichem', role: 'admin', membre: 'dirigeant', actif: true, langue: 'fr' },
  douaa: { nom: 'Douaa', role: 'equipe', membre: 'douaa', actif: true, langue: 'fr' },
  ryma: { nom: 'Ryma', role: 'equipe', membre: 'ryma', actif: true, langue: 'fr' },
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

before(async () => {
  await viderFirestore();
  for (const cle of Object.keys(PROFILS)) UIDS[cle] = await creerCompte(`${cle}@test.dz`);
  UIDS.sansprofil = await creerCompte('sansprofil@test.dz');
  await semerProfils({ avecReglages: false });
});
after(async () => {
  try { await session.deconnexion(); } catch { /* ignoré */ }
  await S.deleteApp(app);
});

// ---------------------------------------------------------------------------
describe('session', () => {
  it('refuse de mauvais identifiants (connexion_refusee)', async () => {
    await rejette(session.connexion('admin@test.dz', 'mauvais-mdp-xx'), 'connexion_refusee');
    await rejette(session.connexion('inconnu@test.dz', MDP), 'connexion_refusee');
  });
  it('refuse un compte sans profil (profil_absent) et se déconnecte', async () => {
    await rejette(session.connexion('sansprofil@test.dz', MDP), 'profil_absent');
    assert.equal(auth.currentUser, null);
    assert.equal(session.sessionCourante(), null);
  });
  it('refuse un compte inactif (compte_inactif)', async () => {
    await rejette(login('inactif'), 'compte_inactif');
    assert.equal(auth.currentUser, null);
  });
  it('connecte un admin et expose la session', async () => {
    const s = await login('admin');
    assert.equal(s.estAdmin, true);
    assert.equal(s.role, 'admin');
    assert.equal(s.membre, 'dirigeant');
    assert.equal(s.uid, UIDS.admin);
    assert.deepEqual(session.sessionCourante(), s);
  });
  it('surSession émet la session puis null à la déconnexion', async () => {
    const vus = [];
    const stop = session.surSession((s) => vus.push(s?.uid ?? null));
    await new Promise((r) => setTimeout(r, 600));
    assert.ok(vus.includes(UIDS.admin));
    await session.deconnexion();
    await new Promise((r) => setTimeout(r, 400));
    assert.equal(vus.at(-1), null);
    stop();
    await login('admin');
  });
  it('un profil désactivé déconnecte la personne', async () => {
    await login('partage');
    const vus = [];
    const stop = session.surSession((s) => vus.push(s?.uid ?? null));
    await new Promise((r) => setTimeout(r, 600));
    await adminSet(`users/${UIDS.partage}`, { ...PROFILS.partage, actif: false, email: 'partage@test.dz', createdAt: now0, createdBy: UIDS.admin, updatedAt: now0, updatedBy: UIDS.admin });
    await new Promise((r) => setTimeout(r, 1500));
    assert.equal(vus.at(-1), null);
    assert.equal(auth.currentUser, null);
    stop();
    await adminSet(`users/${UIDS.partage}`, { ...PROFILS.partage, email: 'partage@test.dz', createdAt: now0, createdBy: UIDS.admin, updatedAt: now0, updatedBy: UIDS.admin });
  });
  it('changerLangue met à jour le profil de soi', async () => {
    await login('douaa');
    await session.changerLangue('ar');
    assert.equal(session.sessionCourante().langue, 'ar');
    assert.equal((await lire('users', UIDS.douaa)).langue, 'ar');
    await session.changerLangue('fr');
    await rejette(session.changerLangue('de'), 'valeur_inconnue');
  });
});

// ---------------------------------------------------------------------------
describe('règles brutes (SDK direct, sans passer par metier.js)', () => {
  it('anonyme et compte sans profil : aucune lecture', async () => {
    await session.deconnexion();
    await assert.rejects(S.getDoc(S.doc(db, 'clients', 'x')), /permission|insufficient/i);
    await S.signInWithEmailAndPassword(auth, 'sansprofil@test.dz', MDP);
    await assert.rejects(S.getDocs(S.collection(db, 'clients')), /permission|insufficient/i);
    await S.signOut(auth);
  });
  it("l'équipe ne peut ni lire la paie ni s'auto-promouvoir ni modifier un encaissement", async () => {
    await login('admin');
    await reglages.initialiserReglages(today);
    await semerReglages();
    const c = await client('Brut');
    const enc = await M.enregistrerEncaissement({ clientId: c, caisse: 'liquide', montantDzd: 1000, montantUsdCents: 0 });
    const op = await M.enregistrerOperation(saisieOp(c));
    await login('douaa');
    await assert.rejects(S.getDocs(S.collection(db, 'contratsPaie')), /permission|insufficient/i);
    await assert.rejects(S.updateDoc(S.doc(db, 'users', UIDS.douaa), { role: 'admin' }), /permission|insufficient/i);
    await assert.rejects(S.updateDoc(S.doc(db, 'encaissements', enc), { montantDzd: 1 }), /permission|insufficient/i);
    await assert.rejects(S.updateDoc(S.doc(db, 'operations', op), { prixDzd: 1 }), /permission|insufficient/i);
    await assert.rejects(S.setDoc(S.doc(db, 'depenses', 'dep_brut'), {
      date: today, categorie: 'salaire', libelle: 'x', caisse: 'liquide', montantDzd: 100, montantUsdCents: 0,
      employeId: 'douaa', periode: moisCourant, chargeFixeId: null, avanceId: null, note: '', source: 'app',
      createdAt: Date.now(), createdBy: UIDS.douaa, updatedAt: Date.now(), updatedBy: UIDS.douaa,
    }), /permission|insufficient/i);
  });
});

// ---------------------------------------------------------------------------
describe('reglages', () => {
  it('lireReglages renvoie null tant que settings/general est absent', async () => {
    await viderFirestore();
    await semerProfils({ avecReglages: false });
    await login('admin');
    assert.equal(await reglages.lireReglages(), null);
  });
  it('initialiserReglages crée les défauts une seule fois', async () => {
    assert.equal(await reglages.initialiserReglages(today), true);
    assert.equal(await reglages.initialiserReglages(today), false);
    const r = await reglages.lireReglages();
    assert.equal(r.tauxAchat, 255);
    assert.equal(r.caisses.depuis, today);
    assert.equal(r.nomEntreprise, 'Hichem Sponsor');
  });
  it('ecrireReglages fusionne et valide', async () => {
    await reglages.ecrireReglages({ tauxAchat: 260, primes: { pctMin: 40 } });
    const r = await reglages.lireReglages();
    assert.equal(r.tauxAchat, 260);
    assert.equal(r.primes.pctMin, 40);
    assert.equal(r.primes.pctMax, 80);
    assert.equal(r.primes.bareme.length, 4);
    await rejette(reglages.ecrireReglages({ tauxAchat: 5000 }), 'taux_invalide');
    await rejette(reglages.ecrireReglages({ seuilAlertePub: 0 }), 'positif_attendu');
  });
  it("l'équipe lit mais n'écrit pas les réglages (règles)", async () => {
    await login('douaa');
    assert.equal((await reglages.lireReglages()).tauxAchat, 260);
    await refusRegles(reglages.ecrireReglages({ tauxAchat: 270 }));
    assert.equal(await reglages.initialiserReglages(today), false, 'déjà créé : aucune écriture tentée');
  });
  it('nouveauDepartCaisses (admin) change ouverture et verrou ; refusé à l\'équipe', async () => {
    await refusRegles(M.nouveauDepartCaisses({ depuis, liquideDzd: 0, baridimobDzd: 0, usdtCents: 0 }));
    await login('admin');
    await M.nouveauDepartCaisses({ depuis, liquideDzd: 5000, baridimobDzd: 100, usdtCents: 700 });
    const r = await reglages.lireReglages();
    assert.deepEqual(r.caisses, { depuis, liquideDzd: 5000, baridimobDzd: 100, usdtCents: 700 });
    assert.equal(r.tauxAchat, 260, 'les autres réglages restent');
    await rejette(M.nouveauDepartCaisses({ depuis: 'pas-une-date', liquideDzd: 0, baridimobDzd: 0, usdtCents: 0 }), 'date_invalide');
    await rejette(M.nouveauDepartCaisses({ depuis, liquideDzd: 1.5, baridimobDzd: 0, usdtCents: 0 }), 'montant_invalide');
    await M.nouveauDepartCaisses({ depuis, liquideDzd: 0, baridimobDzd: 0, usdtCents: 0 });
  });
});

// ---------------------------------------------------------------------------
describe('clients', () => {
  let id;
  it('creerClient pose les champs dérivés, soldes à 0, journal', async () => {
    await login('douaa');
    id = await M.creerClient({ nom: '  Élodie Ben  ', telephone: '+213 555 12 34 56', instagram: '@elodie.ben', notes: 'VIP' });
    const c = await lire('clients', id);
    assert.equal(c.nom, 'Élodie Ben');
    assert.equal(c.nomRecherche, 'elodie ben');
    assert.equal(c.telKey, '555123456');
    assert.equal(c.instagram, 'elodie.ben');
    assert.equal(c.soldeDzd, 0);
    assert.equal(c.soldeOuvertureDzd, 0);
    assert.equal(c.detteDepuis, null);
    assert.equal(c.source, 'app');
    assert.equal(c.createdBy, UIDS.douaa);
    await login('admin');
    const j = await repos.journal.list({ where: [['refId', '==', id]] });
    assert.deepEqual(j.map((x) => x.action), ['client.creer']);
    assert.equal(j[0].uid, UIDS.douaa);
  });
  it('creerClient valide la saisie', async () => {
    await login('douaa');
    await rejette(M.creerClient({ nom: '' }), 'requis');
    await rejette(M.creerClient({ nom: 'x'.repeat(81) }), 'trop_long');
  });
  it('creerClient est idempotent avec un id choisi', async () => {
    const a = await M.creerClient({ id: 'cli_fixe_1', nom: 'Fixe' });
    const b = await M.creerClient({ id: 'cli_fixe_1', nom: 'Autre nom' });
    assert.equal(a, b);
    assert.equal((await lire('clients', 'cli_fixe_1')).nom, 'Fixe');
  });
  it('modifierClient ignore les soldes et recalcule les champs dérivés', async () => {
    await M.modifierClient(id, { nom: 'Élodie Benali', telephone: '0666 11 22 33', soldeDzd: 99999, soldeOuvertureDzd: 5 });
    const c = await lire('clients', id);
    assert.equal(c.nomRecherche, 'elodie benali');
    assert.equal(c.telKey, '666112233');
    assert.equal(c.soldeDzd, 0);
    assert.equal(c.soldeOuvertureDzd, 0);
    await rejette(M.modifierClient('cli_absent', { nom: 'x' }), 'client_introuvable');
  });
  it('noterRelance', async () => {
    await M.noterRelance(id, today);
    assert.equal((await lire('clients', id)).derniereRelance, today);
    await rejette(M.noterRelance(id, '2026-13-45'), 'date_invalide');
  });
  it('corrigerSoldeOuverture : admin seulement, solde recalculé', async () => {
    await refusRegles(M.corrigerSoldeOuverture(id, 5000));
    await login('admin');
    await M.corrigerSoldeOuverture(id, 5000);
    let c = await lire('clients', id);
    assert.equal(c.soldeOuvertureDzd, 5000);
    assert.equal(c.soldeDzd, 5000);
    assert.equal(c.detteDepuis, today);
    await M.corrigerSoldeOuverture(id, -2000);
    c = await lire('clients', id);
    assert.equal(c.soldeDzd, -2000);
    assert.equal(c.detteDepuis, null);
    await M.corrigerSoldeOuverture(id, 0);
  });
});

// ---------------------------------------------------------------------------
describe('sponsoring', () => {
  let c;
  before(async () => { await login('douaa'); c = await client('Client Sponso'); });

  it('sans paiement : dette ajoutée, dette depuis aujourd\'hui, journal', async () => {
    await login('douaa');
    const id = await M.enregistrerOperation(saisieOp(c));
    const op = await lire('operations', id);
    assert.equal(op.statut, 'en_attente');
    assert.equal(op.executePar, 'douaa');
    assert.equal(op.enregistrePar, UIDS.douaa);
    assert.equal(op.clientNom, 'Client Sponso');
    assert.equal(op.tauxAchat, 250);
    const cl = await lire('clients', c);
    assert.equal(cl.soldeDzd, 30000);
    assert.equal(cl.detteDepuis, today);
    await login('admin');
    assert.ok((await repos.journal.list({ where: [['refId', '==', id]] })).some((j) => j.action === 'operation.creer'));
  });
  it('avec paiement immédiat : le solde reste inchangé et l\'encaissement est lié', async () => {
    await login('douaa');
    const avant = (await lire('clients', c)).soldeDzd;
    const id = await M.enregistrerOperation(saisieOp(c, { prixDzd: 20000 }), { paiement: espece(20000) });
    assert.equal((await lire('clients', c)).soldeDzd, avant);
    const encs = await repos.encaissements.list({ where: [['operationId', '==', id]] });
    assert.equal(encs.length, 1);
    assert.equal(encs[0].montantDzd, 20000);
    assert.equal(encs[0].montantUsdCents, 0);
    assert.equal(encs[0].caisse, 'liquide');
  });
  it('exécutant obligatoire, jamais de valeur par défaut', async () => {
    await rejette(M.enregistrerOperation(saisieOp(c, { executePar: undefined })), 'executant_requis');
    await rejette(M.enregistrerOperation(saisieOp(c, { executePar: 'personne' })), 'valeur_inconnue');
    await rejette(M.enregistrerOperation(saisieOp(c, { clientId: 'cli_absent' })), 'client_introuvable');
  });
  it('lancement immédiat : date requise, pas future, pas verrouillée', async () => {
    await rejette(M.enregistrerOperation(saisieOp(c, { lanceMaintenant: true })), 'date_execution_requise');
    await rejette(M.enregistrerOperation(saisieOp(c, { lanceMaintenant: true, dateExecution: Date.now() + 3_600_000 })), 'date_future');
    await rejette(M.enregistrerOperation(saisieOp(c, { lanceMaintenant: true, dateExecution: Date.now() - 90 * 86_400_000 })), 'date_verrouillee');
    const id = await M.enregistrerOperation(saisieOp(c, { lanceMaintenant: true, dateExecution: Date.now() - 60_000 }));
    const op = await lire('operations', id);
    assert.equal(op.statut, 'lance');
    assert.equal(op.jourExecution, jourDe(op.dateExecution));
  });
  it('un paiement invalide annule tout (atomicité)', async () => {
    const avant = (await lire('clients', c)).soldeDzd;
    const nb = (await repos.operations.list({ where: [['clientId', '==', c]] })).length;
    await rejette(M.enregistrerOperation(saisieOp(c), { paiement: { caisse: 'usdt', montantDzd: 100, montantUsdCents: 0 } }), 'positif_attendu');
    await rejette(M.enregistrerOperation(saisieOp(c), { paiement: { caisse: 'tiroir', montantDzd: 100, montantUsdCents: 0 } }), 'valeur_inconnue');
    assert.equal((await lire('clients', c)).soldeDzd, avant);
    assert.equal((await repos.operations.list({ where: [['clientId', '==', c]] })).length, nb);
  });
  it('idempotence : même id rejoué (y compris en parallèle) = un seul effet', async () => {
    const c2 = await client('Idem');
    const id = 'ope_idem_0001';
    const res = await Promise.all([1, 2, 3].map(() => M.enregistrerOperation(saisieOp(c2, { id }), { paiement: espece(5000) })));
    assert.deepEqual(new Set(res), new Set([id]));
    assert.equal((await lire('clients', c2)).soldeDzd, 25000);
    assert.equal((await repos.encaissements.list({ where: [['clientId', '==', c2]] })).length, 1);
    await M.enregistrerOperation(saisieOp(c2, { id }));
    assert.equal((await lire('clients', c2)).soldeDzd, 25000);
  });
  it('concurrence : 6 sponsorings simultanés pour un client, solde exact', async () => {
    const c3 = await client('Concurrent');
    await Promise.all([1, 2, 3, 4, 5, 6].map((i) => M.enregistrerOperation(saisieOp(c3, { prixDzd: 1000 * i }))));
    const cl = await lire('clients', c3);
    assert.equal(cl.soldeDzd, 21000);
    const ops = await repos.operations.list({ where: [['clientId', '==', c3]] });
    assert.equal(ops.length, 6);
    assert.equal(soldeClient(cl, ops, [], []), cl.soldeDzd);
  });

  describe('cycle de vie', () => {
    let op, cl;
    before(async () => {
      await login('douaa');
      cl = await client('Cycle');
      op = await M.enregistrerOperation(saisieOp(cl, { prixDzd: 12000, executePar: 'douaa' }));
    });
    it('en_attente → lance (date requise)', async () => {
      await rejette(M.changerStatut(op, 'lance', {}), 'date_execution_requise');
      await rejette(M.changerStatut(op, 'verifie', { verifiePar: 'ryma' }), 'transition_interdite');
      await M.changerStatut(op, 'lance', { dateExecution: Date.now() - 1000 });
      const o = await lire('operations', op);
      assert.equal(o.statut, 'lance');
      assert.ok(o.jourExecution);
    });
    it('vérification : pas par l\'exécutant, pas au nom d\'un autre', async () => {
      await rejette(M.changerStatut(op, 'verifie', {}), 'verificateur_requis');
      await rejette(M.changerStatut(op, 'verifie', { verifiePar: 'douaa' }), 'verificateur_identique');
      await rejette(M.changerStatut(op, 'verifie', { verifiePar: 'wissem' }), 'refuse'); // douaa vérifie « pour wissem »
    });
    it('vérifié par ryma (tracé par uid), puis terminé', async () => {
      await login('ryma');
      await M.changerStatut(op, 'verifie', { verifiePar: 'ryma' });
      const o = await lire('operations', op);
      assert.equal(o.verifiePar, 'ryma');
      assert.equal(o.verifieParUid, UIDS.ryma);
      assert.equal(typeof o.verifieLe, 'number');
      await M.changerStatut(op, 'termine', {});
      assert.equal((await lire('operations', op)).statut, 'termine');
      assert.equal(typeof (await lire('operations', op)).termineLe, 'number');
      await rejette(M.changerStatut(op, 'lance', { dateExecution: Date.now() }), 'transition_interdite');
    });
    it('problème → dette retirée ; relance → dette rétablie', async () => {
      const cl2 = await client('Problème');
      const o2 = await M.enregistrerOperation(saisieOp(cl2, { prixDzd: 8000, lanceMaintenant: true, dateExecution: Date.now() - 1000 }));
      assert.equal((await lire('clients', cl2)).soldeDzd, 8000);
      await rejette(M.changerStatut(o2, 'probleme', {}), 'motif_requis');
      await M.changerStatut(o2, 'probleme', { motif: 'Compte pub refusé' });
      let cc = await lire('clients', cl2);
      assert.equal(cc.soldeDzd, 0);
      assert.equal(cc.detteDepuis, null);
      const o = await lire('operations', o2);
      assert.equal(o.erreur.motif, 'Compte pub refusé');
      assert.equal(o.nbErreurs, 1);
      await M.changerStatut(o2, 'en_attente', {});
      cc = await lire('clients', cl2);
      assert.equal(cc.soldeDzd, 8000);
      assert.equal(cc.detteDepuis, today);
      assert.equal((await lire('operations', o2)).dateExecution, null);
      assert.equal((await lire('operations', o2)).nbErreurs, 1, "l'historique d'erreur est conservé");
    });
    it('probleme sur une opération déjà payée → le client a une avance', async () => {
      const cl3 = await client('Payé puis problème');
      const o3 = await M.enregistrerOperation(saisieOp(cl3, { prixDzd: 9000, lanceMaintenant: true, dateExecution: Date.now() - 1000 }), { paiement: espece(9000) });
      await M.changerStatut(o3, 'probleme', { motif: 'Annulé' });
      assert.equal((await lire('clients', cl3)).soldeDzd, -9000);
    });
    it('opération introuvable', async () => {
      await rejette(M.changerStatut('ope_absente', 'lance', { dateExecution: Date.now() }), 'operation_introuvable');
    });
  });

  describe('corrections admin', () => {
    let cl, op;
    before(async () => {
      await login('douaa');
      cl = await client('Correction');
      op = await M.enregistrerOperation(saisieOp(cl, { prixDzd: 10000 }));
    });
    it('modifierOperation / supprimerOperation refusés à l\'équipe', async () => {
      await rejette(M.modifierOperation(op, { prixDzd: 1 }), 'refuse');
      await refusRegles(M.supprimerOperation(op));
      assert.equal((await lire('clients', cl)).soldeDzd, 10000);
    });
    it('modifierOperation ajuste le solde de la différence de prix', async () => {
      await login('admin');
      await M.modifierOperation(op, { prixDzd: 14000 });
      assert.equal((await lire('operations', op)).prixDzd, 14000);
      assert.equal((await lire('clients', cl)).soldeDzd, 14000);
      await M.modifierOperation(op, { statut: 'probleme', erreur: { motif: 'x', le: Date.now(), parUid: UIDS.admin }, nbErreurs: 1 });
      assert.equal((await lire('clients', cl)).soldeDzd, 0);
    });
    it('supprimerOperation retire le prix du solde', async () => {
      await M.modifierOperation(op, { statut: 'en_attente' });
      assert.equal((await lire('clients', cl)).soldeDzd, 14000);
      await M.supprimerOperation(op);
      assert.equal(await lire('operations', op), null);
      assert.equal((await lire('clients', cl)).soldeDzd, 0);
    });
  });
});

// ---------------------------------------------------------------------------
describe('encaissements et ventes', () => {
  let c;
  before(async () => { await login('douaa'); c = await client('Payeur'); await M.corrigerSoldeOuverture?.length; });

  it('encaissement : solde diminue, avance si trop payé', async () => {
    await login('admin');
    await M.corrigerSoldeOuverture(c, 10000);
    await login('douaa');
    const id = await M.enregistrerEncaissement({ clientId: c, caisse: 'baridimob', montantDzd: 4000, montantUsdCents: 0, note: 'ccp' });
    let cl = await lire('clients', c);
    assert.equal(cl.soldeDzd, 6000);
    assert.equal(cl.detteDepuis, today);
    const e = await lire('encaissements', id);
    assert.equal(e.caisse, 'baridimob');
    assert.equal(e.date, today);
    assert.equal(e.operationId, null);
    await M.enregistrerEncaissement({ clientId: c, caisse: 'liquide', montantDzd: 8000, montantUsdCents: 0 });
    cl = await lire('clients', c);
    assert.equal(cl.soldeDzd, -2000);
    assert.equal(cl.detteDepuis, null);
  });
  it('encaissement USDT exige les centimes ; liquide les force à 0', async () => {
    await rejette(M.enregistrerEncaissement({ clientId: c, caisse: 'usdt', montantDzd: 2500, montantUsdCents: 0 }), 'positif_attendu');
    const id = await M.enregistrerEncaissement({ clientId: c, caisse: 'usdt', montantDzd: 2500, montantUsdCents: 1000 });
    assert.equal((await lire('encaissements', id)).montantUsdCents, 1000);
    const id2 = await M.enregistrerEncaissement({ clientId: c, caisse: 'liquide', montantDzd: 100, montantUsdCents: 0 });
    assert.equal((await lire('encaissements', id2)).montantUsdCents, 0);
  });
  it('validations : montant, caisse, client, verrou de date', async () => {
    await rejette(M.enregistrerEncaissement({ clientId: c, caisse: 'liquide', montantDzd: 0, montantUsdCents: 0 }), 'positif_attendu');
    await rejette(M.enregistrerEncaissement({ clientId: c, caisse: 'liquide', montantDzd: 10.5, montantUsdCents: 0 }), 'montant_invalide');
    await rejette(M.enregistrerEncaissement({ clientId: c, caisse: 'coffre', montantDzd: 10, montantUsdCents: 0 }), 'valeur_inconnue');
    await rejette(M.enregistrerEncaissement({ clientId: 'cli_absent', caisse: 'liquide', montantDzd: 10, montantUsdCents: 0 }), 'client_introuvable');
    await rejette(M.enregistrerEncaissement({ clientId: c, caisse: 'liquide', montantDzd: 10, montantUsdCents: 0, date: ajouterJours(depuis, -1) }), 'date_verrouillee');
  });
  it('les règles refusent aussi la date verrouillée si la validation JS est contournée', async () => {
    await assert.rejects(S.setDoc(S.doc(db, 'encaissements', 'enc_contourne'), {
      clientId: c, clientNom: 'x', date: ajouterJours(depuis, -5), caisse: 'liquide', montantDzd: 100, montantUsdCents: 0,
      operationId: null, note: '', source: 'app', createdAt: Date.now(), createdBy: UIDS.douaa, updatedAt: Date.now(), updatedBy: UIDS.douaa,
    }), /permission|insufficient/i);
  });
  it('concurrence : 8 encaissements simultanés, solde exact et 8 documents', async () => {
    const c2 = await client('Concurrence enc');
    await login('admin');
    await M.corrigerSoldeOuverture(c2, 100000);
    await login('douaa');
    await Promise.all([1, 2, 3, 4, 5, 6, 7, 8].map((i) => M.enregistrerEncaissement({ clientId: c2, caisse: 'liquide', montantDzd: 1000 * i, montantUsdCents: 0 })));
    const cl = await lire('clients', c2);
    assert.equal(cl.soldeDzd, 100000 - 36000);
    const encs = await repos.encaissements.list({ where: [['clientId', '==', c2]] });
    assert.equal(encs.length, 8);
    assert.equal(soldeClient(cl, [], [], encs), cl.soldeDzd);
  });
  it('idempotence : même id encaissé deux fois en parallèle = un encaissement', async () => {
    const c2 = await client('Idem enc');
    const saisie = { id: 'enc_idem_0001', clientId: c2, caisse: 'liquide', montantDzd: 700, montantUsdCents: 0 };
    await Promise.all([M.enregistrerEncaissement(saisie), M.enregistrerEncaissement(saisie), M.enregistrerEncaissement(saisie)]);
    assert.equal((await lire('clients', c2)).soldeDzd, -700);
  });
  it('supprimerEncaissement : admin seulement, annule l\'effet sur le solde', async () => {
    const c2 = await client('Annulation');
    const id = await M.enregistrerEncaissement({ clientId: c2, caisse: 'liquide', montantDzd: 3000, montantUsdCents: 0 });
    assert.equal((await lire('clients', c2)).soldeDzd, -3000);
    await refusRegles(M.supprimerEncaissement(id));
    await login('admin');
    await M.supprimerEncaissement(id);
    assert.equal(await lire('encaissements', id), null);
    const cl = await lire('clients', c2);
    assert.equal(cl.soldeDzd, 0);
    await rejette(M.supprimerEncaissement(id), 'inconnue');
  });
  it('vente avec paiement partiel : dette = prix − paiement ; annulation', async () => {
    await login('douaa');
    const c2 = await client('Studio');
    const id = await M.enregistrerVente({ clientId: c2, type: 'studio', libelle: 'Shooting studio', prixDzd: 15000 }, { paiement: espece(5000) });
    const v = await lire('ventes', id);
    assert.equal(v.type, 'studio');
    assert.equal(v.prixDzd, 15000);
    assert.equal((await lire('clients', c2)).soldeDzd, 10000);
    assert.equal((await repos.encaissements.list({ where: [['clientId', '==', c2]] })).length, 1);
    await rejette(M.enregistrerVente({ clientId: c2, type: 'cinema', libelle: 'x', prixDzd: 100 }), 'valeur_inconnue');
    await rejette(M.enregistrerVente({ clientId: c2, type: 'studio', libelle: 'x', prixDzd: 0 }), 'positif_attendu');
    await refusRegles(M.supprimerVente(id));
    await login('admin');
    await M.supprimerVente(id);
    assert.equal((await lire('clients', c2)).soldeDzd, -5000);
  });
});

// ---------------------------------------------------------------------------
describe('dépenses, charges fixes, achats USD, mouvements de caisse', () => {
  it('dépense hors paie par l\'équipe ; en USDT avec centimes', async () => {
    await login('douaa');
    const id = await M.enregistrerDepense({ categorie: 'transport', libelle: 'Taxi', caisse: 'liquide', montantDzd: 800, montantUsdCents: 0 });
    const d = await lire('depenses', id);
    assert.equal(d.date, today);
    assert.equal(d.employeId, null);
    const id2 = await M.enregistrerDepense({ categorie: 'pub_interne', caisse: 'usdt', montantDzd: 2550, montantUsdCents: 1000, libelle: 'Boost' });
    assert.equal((await lire('depenses', id2)).montantUsdCents, 1000);
    await rejette(M.enregistrerDepense({ categorie: 'autre', caisse: 'usdt', montantDzd: 2550, montantUsdCents: 0 }), 'positif_attendu');
    await rejette(M.enregistrerDepense({ categorie: 'inconnue', caisse: 'liquide', montantDzd: 10, montantUsdCents: 0 }), 'valeur_inconnue');
    await rejette(M.enregistrerDepense({ categorie: 'autre', caisse: 'liquide', montantDzd: 10, montantUsdCents: 0, date: ajouterJours(depuis, -2) }), 'date_verrouillee');
  });
  it('dépense de paie : refusée à l\'équipe', async () => {
    await rejette(M.enregistrerDepense({ categorie: 'salaire', caisse: 'liquide', montantDzd: 100, montantUsdCents: 0, employeId: 'douaa', periode: moisCourant }), 'refuse');
    await rejette(M.payerSalaire({ employeId: 'douaa', periode: moisCourant, categorie: 'salaire', montantDzd: 100, caisse: 'liquide' }), 'refuse');
  });
  it('supprimerDepense : admin seulement', async () => {
    const id = await M.enregistrerDepense({ categorie: 'autre', libelle: 'À supprimer', caisse: 'liquide', montantDzd: 50, montantUsdCents: 0 });
    await refusRegles(M.supprimerDepense(id));
    await login('admin');
    await M.supprimerDepense(id);
    assert.equal(await lire('depenses', id), null);
  });
  it('charges fixes : génération idempotente, admin seulement', async () => {
    await login('admin');
    await repos.chargesFixes.create({ libelle: 'Loyer', categorie: 'loyer', caisse: 'liquide', montantDzd: 40000, jour: 1, actif: true }, { id: 'cf_loyer' });
    await repos.chargesFixes.create({ libelle: 'Internet', categorie: 'internet_telephone', caisse: 'baridimob', montantDzd: 3000, jour: 10, actif: true }, { id: 'cf_net' });
    await repos.chargesFixes.create({ libelle: 'Ancienne', categorie: 'autre', caisse: 'liquide', montantDzd: 1, jour: 5, actif: false }, { id: 'cf_off' });
    const moisG = moisCourant;
    assert.equal(await M.genererChargesFixes(moisG), 2);
    assert.equal(await M.genererChargesFixes(moisG), 0);
    const d = await lire('depenses', `cf_cf_loyer_${moisG}`);
    assert.equal(d.montantDzd, 40000);
    assert.equal(d.chargeFixeId, 'cf_loyer');
    assert.equal(d.date, `${moisG}-01`.replace(/-01$/, '-01'));
    await rejette(M.genererChargesFixes('2026-99'), 'mois_invalide');
    await login('douaa');
    await refusRegles(M.genererChargesFixes(moisG));
  });
  it('achat USD : total calculé, admin seulement', async () => {
    await login('douaa');
    await refusRegles(M.enregistrerAchatUsd({ usdCents: 50000, taux: 255, caisseDzd: 'liquide', fournisseur: 'X' }));
    await login('admin');
    const id = await M.enregistrerAchatUsd({ usdCents: 50000, taux: 255, caisseDzd: 'baridimob', fournisseur: 'Binance P2P' });
    const a = await lire('achatsUsd', id);
    assert.equal(a.totalDzd, 127500);
    assert.equal(a.date, today);
    await rejette(M.enregistrerAchatUsd({ usdCents: 50000, taux: 5000, caisseDzd: 'liquide' }), 'taux_invalide');
    await rejette(M.enregistrerAchatUsd({ usdCents: 0, taux: 250, caisseDzd: 'liquide' }), 'positif_attendu');
    await rejette(M.enregistrerAchatUsd({ usdCents: 100, taux: 250, caisseDzd: 'usdt' }), 'valeur_inconnue');
    await M.supprimerAchatUsd(id);
    assert.equal(await lire('achatsUsd', id), null);
  });
  it('mouvements de caisse : ajustement et transfert, admin seulement', async () => {
    await login('douaa');
    await refusRegles(M.enregistrerMouvementCaisse({ type: 'ajustement', caisse: 'liquide', montant: 100, motif: 'x' }));
    await login('admin');
    const a = await M.enregistrerMouvementCaisse({ type: 'ajustement', caisse: 'liquide', montant: -250, motif: 'Erreur de comptage' });
    assert.equal((await lire('mouvementsCaisse', a)).montant, -250);
    const t = await M.enregistrerMouvementCaisse({ type: 'transfert', de: 'liquide', vers: 'baridimob', montant: 1000, motif: 'Dépôt' });
    assert.equal((await lire('mouvementsCaisse', t)).vers, 'baridimob');
    await rejette(M.enregistrerMouvementCaisse({ type: 'transfert', de: 'liquide', vers: 'liquide', montant: 10, motif: 'x' }), 'valeur_inconnue');
    await rejette(M.enregistrerMouvementCaisse({ type: 'ajustement', caisse: 'liquide', montant: 0, motif: 'x' }), 'montant_invalide');
    await rejette(M.enregistrerMouvementCaisse({ type: 'ajustement', caisse: 'liquide', montant: 5 }), 'requis');
  });
});

// ---------------------------------------------------------------------------
describe('paie (admin)', () => {
  it('payerSalaire et creerAvance', async () => {
    await login('admin');
    const id = await M.payerSalaire({ employeId: 'douaa', periode: moisCourant, categorie: 'salaire', montantDzd: 20000, caisse: 'liquide' });
    const d = await lire('depenses', id);
    assert.equal(d.categorie, 'salaire');
    assert.equal(d.periode, moisCourant);
    await rejette(M.payerSalaire({ employeId: 'douaa', periode: moisCourant, categorie: 'loyer', montantDzd: 100, caisse: 'liquide' }), 'valeur_inconnue');
    await rejette(M.payerSalaire({ employeId: 'douaa', periode: '2026-13', categorie: 'prime', montantDzd: 100, caisse: 'liquide' }), 'mois_invalide');
    const av = await M.creerAvance({ employeId: 'ryma', montantDzd: 30000, mois: 3, debut: moisCourant, caisse: 'liquide' });
    const a = await lire('avancesSalaire', av);
    assert.equal(a.actif, true);
    assert.equal(a.mois, 3);
    const deps = await repos.depenses.list({ where: [['avanceId', '==', av]] });
    assert.equal(deps.length, 1);
    assert.equal(deps[0].categorie, 'avance_salaire');
    assert.equal(deps[0].periode, moisCourant);
    await rejette(M.creerAvance({ employeId: 'ryma', montantDzd: 30000, mois: 0, debut: moisCourant, caisse: 'liquide' }), 'valeur_inconnue');
    // Annuler la dépense de l'avance désactive l'avance liée (jamais supprimée) et trace l'écriture.
    await M.supprimerDepense(deps[0].id);
    assert.equal(await lire('depenses', deps[0].id), null);
    const apres = await lire('avancesSalaire', av);
    assert.equal(apres.actif, false);
    assert.equal(apres.montantDzd, 30000);
    const jr = (await repos.journal.list()).filter((j) => j.action === 'paie.avance_annulee' && j.refId === av);
    assert.equal(jr.length, 1);
  });
  it('figerPaie / rouvrirPaie', async () => {
    const fiches = [{ employeId: 'douaa', mois: moisCourant, netDzd: 20000 }, { employeId: 'ryma', mois: moisCourant, netDzd: 1 }];
    await M.figerPaie('2025-11', fiches);
    const p = (await repos.paieMois.get('2025-11'));
    assert.equal(p.figePar, UIDS.admin);
    assert.equal(p.lignes.douaa.netDzd, 20000);
    await rejette(M.figerPaie('2025-11', fiches), 'doublon');
    await rejette(M.rouvrirPaie('2025-11', '  '), 'motif_requis');
    await M.rouvrirPaie('2025-11', 'Erreur de prime');
    assert.equal(await repos.paieMois.get('2025-11'), null);
  });
  it('tout est refusé à l\'équipe (règles)', async () => {
    await login('douaa');
    await refusRegles(M.creerAvance({ employeId: 'ryma', montantDzd: 100, mois: 1, debut: moisCourant, caisse: 'liquide' }));
    await refusRegles(M.figerPaie('2025-10', [{ employeId: 'douaa' }]));
    await refusRegles(repos.avancesSalaire.list());
    await refusRegles(repos.contratsPaie.list());
  });
});

// ---------------------------------------------------------------------------
describe('comptes pub', () => {
  let cp;
  before(async () => {
    await login('admin');
    cp = await repos.comptesPub.create({
      nom: 'Compte A', plateforme: 'meta', idExterne: 'act_123', seuilUsdCents: 10000, soldeDuUsdCents: 8500,
      soldeMisAJourLe: null, actif: true,
    });
  });
  it("l'équipe met à jour le solde dû", async () => {
    await login('douaa');
    await M.majSoldePub(cp, 9000);
    const c = await lire('comptesPub', cp);
    assert.equal(c.soldeDuUsdCents, 9000);
    assert.equal(typeof c.soldeMisAJourLe, 'number');
    await rejette(M.majSoldePub(cp, -5), 'montant_invalide');
    await rejette(M.majSoldePub('pub_absent', 5), 'inconnue');
  });
  it('payerComptePub : trace + solde remis à jour (jamais négatif)', async () => {
    const pp = await M.payerComptePub(cp, { usdCents: 5000, note: 'facture déc.' });
    assert.equal((await lire('comptesPub', cp)).soldeDuUsdCents, 4000);
    assert.equal((await lire('pubPaiements', pp)).usdCents, 5000);
    await M.payerComptePub(cp, { usdCents: 99999 });
    assert.equal((await lire('comptesPub', cp)).soldeDuUsdCents, 0);
    await rejette(M.payerComptePub(cp, { usdCents: 0 }), 'positif_attendu');
    await rejette(M.payerComptePub(cp, { usdCents: 100, date: 'hier' }), 'date_invalide');
  });
  it("l'équipe ne peut pas créer un compte pub (règles)", async () => {
    await assert.rejects(S.setDoc(S.doc(db, 'comptesPub', 'pub_x'), { nom: 'x' }), /permission|insufficient/i);
  });
});

// ---------------------------------------------------------------------------
describe('réclamations', () => {
  it('ouvrir copie executePar de l\'opération ; résoudre', async () => {
    await login('douaa');
    const c = await client('Réclamant');
    const op = await M.enregistrerOperation(saisieOp(c, { executePar: 'wissem' }));
    const id = await M.ouvrirReclamation({ clientId: c, operationId: op, motif: 'Pas de résultats' });
    const r = await lire('reclamations', id);
    assert.equal(r.executePar, 'wissem');
    assert.equal(r.statut, 'ouverte');
    assert.equal(r.date, today);
    await rejette(M.ouvrirReclamation({ clientId: c, motif: '' }), 'requis');
    await rejette(M.ouvrirReclamation({ clientId: c, operationId: 'ope_absente', motif: 'x' }), 'operation_introuvable');
    await rejette(M.resoudreReclamation(id, ''), 'requis');
    await M.resoudreReclamation(id, 'Rembourse la moitié');
    const r2 = await lire('reclamations', id);
    assert.equal(r2.statut, 'resolue');
    assert.equal(r2.resolueParUid, UIDS.douaa);
  });
});

// ---------------------------------------------------------------------------
describe('scénario caisses et fin de service', () => {
  let c, opLance, opAttente;
  before(async () => {
    await viderFirestore();
    await semerProfils({ avecReglages: false });
    await semerReglages({ depuis: today, liquideDzd: 10000, baridimobDzd: 200000, usdtCents: 0 });
  });

  it('enchaîne les flux et retrouve les soldes attendus', async () => {
    await login('admin');
    await M.enregistrerAchatUsd({ usdCents: 50000, taux: 250, caisseDzd: 'baridimob', fournisseur: 'P2P' }); // baridimob −125000, usdt +50000
    await login('douaa');
    c = await client('Scénario');
    opLance = await M.enregistrerOperation(
      saisieOp(c, { prixDzd: 30000, budgetUsdCents: 10000, lanceMaintenant: true, dateExecution: Date.now() - 1000 }),
      { paiement: espece(30000) }); // liquide +30000, usdt −10000
    opAttente = await M.enregistrerOperation(saisieOp(c, { prixDzd: 7000, executePar: 'ryma' }));
    await M.enregistrerDepense({ categorie: 'transport', libelle: 'Taxi', caisse: 'liquide', montantDzd: 2000, montantUsdCents: 0 }); // liquide −2000
    await M.enregistrerEncaissement({ clientId: c, caisse: 'baridimob', montantDzd: 5000, montantUsdCents: 0 }); // baridimob +5000
    await M.enregistrerEncaissement({ clientId: c, caisse: 'usdt', montantDzd: 25000, montantUsdCents: 10000 }); // usdt +10000
    await login('admin');
    await M.enregistrerMouvementCaisse({ type: 'ajustement', caisse: 'liquide', montant: -1000, motif: 'Écart' }); // liquide −1000
    await M.enregistrerMouvementCaisse({ type: 'transfert', de: 'baridimob', vers: 'liquide', montant: 3000, motif: 'Retrait' });

    const r = await reglages.lireReglages();
    const donnees = await ch.chargerCaisses(r);
    const s = soldes(ouvertureDepuisReglages(r.caisses), lignesCaisse(donnees, { depuis: r.caisses.depuis }));
    // liquide : 10000 + 30000 − 2000 − 1000 + 3000 = 40000 ; baridimob : 200000 − 125000 + 5000 − 3000 = 77000 ; usdt : 50000 − 10000 + 10000 = 50000
    assert.deepEqual(s, { liquide: 40000, baridimob: 77000, usdt: 50000 });
    const cl = await lire('clients', c);
    assert.equal(cl.soldeDzd, 7000 + 30000 - 30000 - 5000 - 25000 + 0 + 0, 'dette = ops 37000 − encaissements 60000');
    const [ops, ventes, encs] = await Promise.all([repos.operations.list(), repos.ventes.list(), repos.encaissements.list()]);
    assert.equal(soldeClient(cl, ops, ventes, encs), cl.soldeDzd);
  });

  it('rapport de fin de service : instantané, écart de caisse, passation', async () => {
    await login('douaa');
    const id = await M.enregistrerRapportService({
      jour: today, membre: 'douaa', debut: '09:00', fin: '16:00', compteRendu: 'RAS', problemes: '',
      caisseComptee: { liquideDzd: 40000, baridimobDzd: 77100 }, passation: { versMembre: 'ryma', notes: 'Un en attente' },
    });
    assert.equal(id, `${today}_douaa`);
    const s = await lire('services', id);
    assert.equal(s.nbLances, 1);
    assert.deepEqual(s.enAttenteFin, [opAttente]);
    assert.equal(s.nbEnAttenteFin, 1);
    assert.deepEqual(s.caisseTheorique, { liquideDzd: null, baridimobDzd: null }, 'à l\'aveugle : rien d\'enregistré');
    assert.deepEqual(s.ecart, { liquideDzd: null, baridimobDzd: null });
    assert.equal(s.ecartTraite, false);
    assert.equal(s.passation.versMembre, 'ryma');
    assert.equal(s.passation.confirmeeLe, null);
    assert.equal(s.uid, UIDS.douaa);
  });
  it('rapport pour un autre membre refusé (règles) ; réécriture par l\'auteur autorisée', async () => {
    await login('ryma');
    await refusRegles(M.enregistrerRapportService({ jour: today, membre: 'douaa', compteRendu: 'usurpation' }));
    await refusRegles(M.enregistrerRapportService({ jour: today, membre: 'wissem', compteRendu: 'autre' }));
    await login('douaa');
    await M.enregistrerRapportService({ jour: today, membre: 'douaa', compteRendu: 'Mis à jour', caisseComptee: { liquideDzd: 40000, baridimobDzd: 77000 } });
    const s = await lire('services', `${today}_douaa`);
    assert.equal(s.compteRendu, 'Mis à jour');
    assert.deepEqual(s.ecart, { liquideDzd: null, baridimobDzd: null });
    assert.deepEqual(s.caisseComptee, { liquideDzd: 40000, baridimobDzd: 77000 });
    assert.equal(s.createdBy, UIDS.douaa);
    assert.equal(s.ecartTraite, false);
    await rejette(M.enregistrerRapportService({ jour: today, membre: 'inconnu' }), 'valeur_inconnue');
  });
  it('confirmerPassation par un autre membre', async () => {
    await login('ryma');
    await M.confirmerPassation(`${today}_douaa`);
    const s = await lire('services', `${today}_douaa`);
    assert.equal(s.passation.confirmeeParUid, UIDS.ryma);
    assert.equal(typeof s.passation.confirmeeLe, 'number');
    assert.equal(s.passation.versMembre, null, 'les autres champs ne sont pas touchés (versMembre revient à null après la réécriture)');
    await rejette(M.confirmerPassation('2020-01-01_douaa'), 'inconnue');
  });
});

// ---------------------------------------------------------------------------
describe('recalculerSoldesClients', () => {
  it('répare un cache faux ; refusé à l\'équipe', async () => {
    await login('admin');
    const c = await client('Cache faux');
    await M.enregistrerOperation(saisieOp(c, { prixDzd: 4000 }));
    const { id: _id, ...champsClient } = await lire('clients', c);
    await adminSet(`clients/${c}`, { ...champsClient, soldeDzd: 123, detteDepuis: null });
    await login('douaa');
    await rejette(M.recalculerSoldesClients(), 'refuse');
    await login('admin');
    const r = await M.recalculerSoldesClients();
    assert.ok(r.corriges >= 1);
    const cl = await lire('clients', c);
    assert.equal(cl.soldeDzd, 4000);
    assert.equal(cl.detteDepuis, today);
    assert.equal((await M.recalculerSoldesClients()).corriges, 0, 'idempotent');
  });
});

// ---------------------------------------------------------------------------
describe('utilisateurs', () => {
  let nouvelUid;
  it('creerUtilisateur : la session admin reste intacte et le compte se connecte', async () => {
    await login('admin');
    nouvelUid = await users.creerUtilisateur({ email: 'wissem@test.dz', motDePasse: MDP, nom: 'Wissem', role: 'equipe', membre: 'wissem', langue: 'fr' });
    assert.equal(auth.currentUser.uid, UIDS.admin);
    assert.equal(session.sessionCourante().uid, UIDS.admin);
    const p = await lire('users', nouvelUid);
    assert.deepEqual([p.nom, p.role, p.membre, p.actif, p.langue], ['Wissem', 'equipe', 'wissem', true, 'fr']);
    const s = await session.connexion('wissem@test.dz', MDP);
    assert.equal(s.uid, nouvelUid);
    assert.equal(s.estAdmin, false);
  });
  it('creerUtilisateur : compte assistant (rôle assistant, sans membre)', async () => {
    await login('admin');
    const uid = await users.creerUtilisateur({ email: 'assistant@test.dz', motDePasse: MDP, nom: 'Assistant', role: 'assistant', membre: null, langue: 'fr' });
    const p = await lire('users', uid);
    assert.deepEqual([p.nom, p.role, p.membre, p.actif], ['Assistant', 'assistant', null, true]);
  });
  it('rattachement : un compte Auth existant sans fiche reçoit sa fiche (mauvais mot de passe refusé, fiche existante = doublon)', async () => {
    await login('admin');
    const r = await fetch(`http://${AU}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'orphelin@test.dz', password: MDP, returnSecureToken: true }),
    });
    assert.ok(r.ok);
    // Sans rattachement : « doublon » (comportement historique).
    await rejette(users.creerUtilisateur({ email: 'orphelin@test.dz', motDePasse: MDP, nom: 'Assistant', role: 'assistant', membre: null, langue: 'fr' }), 'doublon');
    // Rattachement avec un mauvais mot de passe : refusé, rien de créé.
    await rejette(users.creerUtilisateur({ email: 'orphelin@test.dz', motDePasse: 'mauvais-mdp-123', nom: 'Assistant', role: 'assistant', membre: null, langue: 'fr', rattacher: true }), 'connexion_refusee');
    const uid = await users.creerUtilisateur({ email: 'orphelin@test.dz', motDePasse: MDP, nom: 'Assistant', role: 'assistant', membre: null, langue: 'fr', rattacher: true });
    const p = await lire('users', uid);
    assert.deepEqual([p.nom, p.role, p.actif, p.email], ['Assistant', 'assistant', true, 'orphelin@test.dz']);
    assert.equal(auth.currentUser.uid, UIDS.admin, 'la session admin reste intacte');
    // Une fiche existe déjà : on ne la remplace pas.
    await rejette(users.creerUtilisateur({ email: 'orphelin@test.dz', motDePasse: MDP, nom: 'Autre', role: 'equipe', membre: null, langue: 'fr', rattacher: true }), 'doublon');
    assert.equal((await lire('users', uid)).role, 'assistant');
  });
  it('doublon d\'e-mail, mot de passe court, rôle inconnu, refus à l\'équipe', async () => {
    await login('admin');
    await rejette(users.creerUtilisateur({ email: 'wissem@test.dz', motDePasse: MDP, nom: 'W', role: 'equipe', membre: null, langue: 'fr' }), 'doublon');
    await rejette(users.creerUtilisateur({ email: 'a@test.dz', motDePasse: 'court', nom: 'A', role: 'equipe', membre: null, langue: 'fr' }), 'valeur_inconnue');
    await rejette(users.creerUtilisateur({ email: 'a@test.dz', motDePasse: MDP, nom: 'A', role: 'roi', membre: null, langue: 'fr' }), 'valeur_inconnue');
    await login('douaa');
    await rejette(users.creerUtilisateur({ email: 'z@test.dz', motDePasse: MDP, nom: 'Z', role: 'admin', membre: null, langue: 'fr' }), 'refuse');
  });
  it('modifierUtilisateur / listerUtilisateurs', async () => {
    await login('admin');
    await users.modifierUtilisateur(nouvelUid, { nom: 'Wissem B.', role: 'admin', email: 'pirate@x.dz' });
    const p = await lire('users', nouvelUid);
    assert.equal(p.nom, 'Wissem B.');
    assert.equal(p.role, 'admin');
    assert.equal(p.email, 'wissem@test.dz', "l'e-mail n'est pas modifiable ici");
    await users.modifierUtilisateur(nouvelUid, { actif: false });
    await rejette(session.connexion('wissem@test.dz', MDP), 'compte_inactif');
    await login('admin');
    const liste = await users.listerUtilisateurs();
    assert.ok(liste.length >= 6);
    await rejette(users.modifierUtilisateur(UIDS.admin, { role: 'equipe' }), 'refuse');
  });
});

// ---------------------------------------------------------------------------
describe('chargements et sauvegarde', () => {
  it('chargerAccueil : lit les débiteurs, les avances et les clients cités, pas les clients à jour (quota Spark)', async () => {
    await login('admin');
    const aJour = await client('A jour sans rien');
    const cite = await client('A jour avec reclamation');
    await M.ouvrirReclamation({ clientId: cite, motif: 'Essai' });
    const a = await ch.chargerAccueil(today, 'douaa');
    const tous = (await ch.chargerClients()).clients;
    const ids = new Set(a.clients.map((c) => c.id));
    assert.ok(!ids.has(aJour), 'un client à jour et non cité n’est pas lu');
    assert.ok(ids.has(cite), 'le client d’une réclamation ouverte est lu (nom affiché)');
    for (const c of tous.filter((x) => x.soldeDzd !== 0)) {
      assert.equal(a.clients.find((x) => x.id === c.id)?.soldeDzd, c.soldeDzd, `solde de ${c.nom}`);
    }
  });
  it('chargerAccueil / Clients / FicheClient / Periode / Pub / Equipe (admin)', async () => {
    await login('admin');
    const a = await ch.chargerAccueil(today, 'douaa');
    assert.ok(a.clients.length > 0);
    assert.ok(a.operations.some((o) => o.statut === 'en_attente'));
    assert.ok(Array.isArray(a.encaissements) && Array.isArray(a.comptesPub) && Array.isArray(a.reclamations));
    assert.equal(a.aRapport, true);
    const cl = await ch.chargerClients();
    const noms = cl.clients.map((c) => c.nomRecherche);
    assert.deepEqual(noms, [...noms].sort((x, y) => x.localeCompare(y)));
    const c = cl.clients.find((x) => x.nom === 'Scénario');
    const f = await ch.chargerFicheClient(c.id);
    assert.equal(f.client.id, c.id);
    assert.equal(f.operations.length, 2);
    assert.equal(f.encaissements.length, 3);
    assert.ok(f.encaissements[0].date >= f.encaissements.at(-1).date, 'trié par date décroissante');
    const p = await ch.chargerPeriode(today, today);
    assert.ok(p.operations.length >= 1 && p.encaissements.length >= 3 && p.depenses.length >= 1);
    const pub = await ch.chargerPub();
    assert.deepEqual(Object.keys(pub).sort(), ['comptesPub', 'pixels', 'pubPaiements']);
    const { du, au } = bornesMois(moisCourant);
    assert.ok(du < au);
    const eq = await ch.chargerEquipe(moisCourant);
    assert.ok(eq.contratsPaie && eq.avancesSalaire && eq.absences && eq.depenses && 'paieMois' in eq);
    assert.ok(eq.depenses.every((d) => ['salaire', 'acompte', 'prime', 'avance_salaire'].includes(d.categorie)));
  });
  it("chargerEquipe pour l'équipe : sans paie", async () => {
    await login('douaa');
    const eq = await ch.chargerEquipe(moisCourant);
    assert.ok(Array.isArray(eq.operations) && Array.isArray(eq.services) && Array.isArray(eq.employes));
    assert.equal(eq.contratsPaie, undefined);
    assert.equal(eq.paieMois, undefined);
  });
  it('exporterTout : admin, toutes les collections, imports compris', async () => {
    await login('admin');
    const e = await sauv.exporterTout();
    assert.equal(e.format, 'hichem-crm');
    assert.equal(e.version, 1);
    assert.equal(typeof e.exporteLe, 'number');
    assert.ok(e.collections.clients.length > 0);
    assert.ok(e.collections.operations.length > 0);
    assert.ok(e.collections.journal.length > 0);
    assert.ok(e.collections.settings.length === 1);
    assert.ok(Array.isArray(e.collections.imports));
    assert.ok(Object.values(e.collections).every(Array.isArray));
    JSON.stringify(e);
    await login('douaa');
    await rejette(sauv.exporterTout(), 'refuse');
  });
});

describe('repo générique', () => {
  it('list/get/create/update/remove, watch et conversion des erreurs', async () => {
    await login('admin');
    const id = await repos.offres.create({ nom: 'Pack', prixDzd: 10000, budgetUsdCents: 2000, dureeJours: 7, actif: true });
    assert.match(id, /^off_[0-9a-f]{16}$/);
    const o = await repos.offres.get(id);
    assert.equal(o.nom, 'Pack');
    assert.equal(o.createdBy, UIDS.admin);
    const vus = [];
    const stop = repos.offres.watch({}, (docs) => vus.push(docs.length));
    await repos.offres.update(id, { prixDzd: 12000 });
    for (let i = 0; i < 150 && vus.length < 1; i += 1) await new Promise((r) => setTimeout(r, 100));
    stop();
    assert.ok(vus.length >= 1);
    assert.equal((await repos.offres.get(id)).prixDzd, 12000);
    assert.equal((await repos.offres.list({ where: [['actif', '==', true]], orderBy: [['prixDzd', 'desc']], limit: 1 })).length, 1);
    await login('douaa');
    await refusRegles(repos.offres.remove(id));
    await login('admin');
    await repos.offres.remove(id);
    assert.equal(await repos.offres.get(id), null);
  });
});
