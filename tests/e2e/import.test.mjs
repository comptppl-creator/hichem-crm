// Lot Import (src/import/*) contre les émulateurs Firestore + Auth, avec les vraies règles.
// Lancement :
//   npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/import.test.mjs"
// Toutes les données sont fictives (tests/fixtures + jeu généré). Aucun document réel n'est écrit.
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

globalThis.__HICHEM_EMU__ = true;
const PROJECT = process.env.GCLOUD_PROJECT || 'demo-crm';
const FS = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';
const AU = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099';

const S = await import('../../src/data/sdk.js');
const { app, db, auth } = await import('../../src/data/firebase.js');
const session = await import('../../src/data/session.js');
const { repos, creerRepo } = await import('../../src/data/repo.js');
const { ErreurMetier } = await import('../../src/core/erreurs.js');
const { jourDe } = await import('../../src/core/dates.js');
const { soldesClients } = await import('../../src/core/debts.js');
const { lignesCaisse, ouvertureDepuisReglages, soldes: soldesCaisses } = await import('../../src/core/ledger.js');
const { preparerImport, essayerImport, ORDRE_COLLECTIONS } = await import('../../src/import/index.js');
const { ecrireImport, TAILLE_LOT } = await import('../../src/import/ecrire.js');

const MDP = 'motdepasse-test-1';
const FIX = new URL('../fixtures/', import.meta.url);
const fixture = (nom) => readFileSync(new URL(nom, FIX), 'utf8');
const UIDS = {};
const now0 = Date.now();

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
const PROFILS = {
  admin: { nom: 'Hichem', role: 'admin', membre: 'dirigeant', actif: true, langue: 'fr' },
  douaa: { nom: 'Douaa', role: 'equipe', membre: 'douaa', actif: true, langue: 'fr' },
};
async function semerProfils() {
  for (const [cle, p] of Object.entries(PROFILS)) {
    await adminSet(`users/${UIDS[cle]}`, { ...p, email: `${cle}@test.dz`, createdAt: now0, createdBy: UIDS.admin, updatedAt: now0, updatedBy: UIDS.admin });
  }
}
const login = (cle) => session.connexion(`${cle}@test.dz`, MDP);

/** Lit tout le contenu pertinent de Firestore (en admin). */
async function toutLire() {
  const noms = [...ORDRE_COLLECTIONS, 'mouvementsCaisse', 'reclamations', 'pubPaiements', 'paieMois', 'journal', 'imports'];
  const out = {};
  for (const n of noms) out[n] = await (repos[n] ?? creerRepo(n)).list(); // collections studio : hors du registre `repos`
  out.settings = await repos.settings.get('general');
  return out;
}
const SANS_META = (d) => { const { createdAt, createdBy, updatedAt, updatedBy, ...r } = d; return r; };
const parId = (l) => new Map(l.map((d) => [d.id, d]));
const total = (o) => Object.values(o).reduce((s, l) => s + (Array.isArray(l) ? l.length : 0), 0);
const compteDocs = (lu) => Object.fromEntries(ORDRE_COLLECTIONS.map((n) => [n, lu[n].length]));

function verifierPlanEcrit(plan, lu) {
  // 1. chaque document du plan existe, avec les mêmes champs (hors soldes recalculés, déjà égaux ici)
  for (const [nom, docs] of Object.entries(plan.collections)) {
    const dansFs = parId(lu[nom]);
    assert.equal(dansFs.size, docs.length, `${nom}: nombre de documents`);
    for (const d of docs) {
      const l = dansFs.get(d.id);
      assert.ok(l, `${nom}/${d.id} absent`);
      const attendu = JSON.parse(JSON.stringify(d));
      if (nom === 'clients') {
        // soldeDzd / detteDepuis sont réparés par le recalcul : comparés plus bas
        delete attendu.soldeDzd; delete attendu.detteDepuis;
        const { soldeDzd, detteDepuis, ...reste } = l;
        assert.deepEqual(reste, attendu, `${nom}/${d.id}`);
      } else {
        assert.deepEqual(l, attendu, `${nom}/${d.id}`);
      }
    }
  }
  // 2. soldes clients = aperçu (plan) = formule §6.1
  const recalc = soldesClients(lu.clients, lu.operations, lu.ventes, lu.encaissements);
  for (const c of lu.clients) {
    assert.equal(c.soldeDzd, recalc.get(c.id) ?? 0, `solde cache de ${c.id}`);
  }
  if (plan.format === 'N') {
    for (const c of plan.collections.clients ?? []) {
      const l = lu.clients.find((x) => x.id === c.id);
      assert.equal(l.soldeDzd, recalc.get(c.id) ?? 0);
    }
  } else {
    // Ancien CRM : le solde affiché de l'ancien CRM (aperçu) est le solde repris, au centime près
    const ecarts = new Set((plan.rapport.ecartsAnciens ?? []).map((e) => e.clientId));
    for (const c of plan.collections.clients ?? []) {
      const l = lu.clients.find((x) => x.id === c.id);
      if (!ecarts.has(c.id)) assert.equal(l.soldeDzd, c.soldeDzd, `solde aperçu de ${c.id}`);
    }
  }
  const dette = lu.clients.filter((c) => c.soldeDzd > 0).reduce((s, c) => s + c.soldeDzd, 0);
  if (plan.format !== 'N' && !(plan.rapport.ecartsAnciens ?? []).length) assert.equal(dette, plan.rapport.totaux.detteTotaleDzd, 'dette totale de l\'aperçu');
  // 3. caisses : réglages = aperçu, et recalcul depuis les documents lus = aperçu
  assert.deepEqual(lu.settings.caisses, plan.ouvertureCaisses);
  assert.deepEqual({ liquideDzd: lu.settings.caisses.liquideDzd, baridimobDzd: lu.settings.caisses.baridimobDzd, usdtCents: lu.settings.caisses.usdtCents },
    plan.rapport.caisses);
  const lignes = lignesCaisse(lu, { depuis: lu.settings.caisses.depuis });
  const s = soldesCaisses(ouvertureDepuisReglages(lu.settings.caisses), lignes);
  assert.deepEqual({ liquideDzd: s.liquide, baridimobDzd: s.baridimob, usdtCents: s.usdt }, plan.rapport.caisses, 'caisses recalculées depuis Firestore');
  // 4. aucun champ sensible
  const brut = JSON.stringify(lu);
  assert.doesNotMatch(brut, /passwordHash|passwordSalt|paymentProof|clientToken|redot-fictif/);
  // 5. trace d'import
  const imp = lu.imports.find((i) => i.etat === 'termine');
  assert.ok(imp, 'imports/{id} terminé');
  assert.equal(imp.format, plan.format);
}

before(async () => {
  await viderFirestore();
  // Les comptes Auth survivent d'un fichier e2e à l'autre : on les vide aussi (sinon EMAIL_EXISTS).
  await fetch(`http://${AU}/emulator/v1/projects/${PROJECT}/accounts`, { method: 'DELETE' });
  for (const cle of Object.keys(PROFILS)) UIDS[cle] = await creerCompte(`${cle}@test.dz`);
  UIDS.sansprofil = await creerCompte('sansprofil@test.dz');
  await semerProfils();
});
after(async () => {
  try { await session.deconnexion(); } catch { /* ignoré */ }
  await S.deleteApp(app);
});

const FORMATS = [
  ['A', 'ancien-a.json'], ['B', 'ancien-b.json'], ['C', 'backup_sponsor_manager_2026-12-17.json'],
  ['D', 'hichem-sponsor-backup.json'], ['E', 'ancien-e.json'], ['F', 'ancien-f.json'], ['N', 'nouveau-n.json'],
];

describe('import réel : écriture sous les règles, par format', () => {
  beforeEach(async () => {
    await viderFirestore();
    await semerProfils();
    await login('admin');
  });

  for (const [format, nom] of FORMATS) {
    describe(`format ${format} (${nom})`, () => {
      it('écrit tout sans permission-denied et relit des documents identiques', async () => {
        const plan = preparerImport(fixture(nom), { nomFichier: nom, now: Date.now(), uid: UIDS.admin });
        assert.equal(plan.format, format);
        const progres = [];
        const r = await ecrireImport(plan, { onProgression: (f, t) => progres.push([f, t]) });
        assert.equal(r.avertissement, null, 'recalcul des soldes réussi');
        assert.equal(r.recalcul?.erreur, undefined);
        assert.equal(r.ecrits, 1 + total(plan.collections));
        assert.deepEqual(progres.at(-1), [r.ecrits, r.ecrits]);
        const lu = await toutLire();
        verifierPlanEcrit(plan, lu);
        // ouvrir et relire l'import
        const imp = await repos.imports.get(r.idImport);
        assert.equal(imp.etat, 'termine');
        assert.equal(imp.ecrits, r.ecrits);
      });

      it('relancer le même import est idempotent (aucun doublon, aucune erreur)', async () => {
        const now = Date.now();
        const plan = preparerImport(fixture(nom), { nomFichier: nom, now, uid: UIDS.admin });
        await ecrireImport(plan);
        const avant = await toutLire();
        const plan2 = preparerImport(fixture(nom), { nomFichier: nom, now, uid: UIDS.admin, importExistant: true });
        const r2 = await ecrireImport(plan2);
        assert.equal(r2.avertissement, null);
        const apres = await toutLire();
        assert.deepEqual(compteDocs(apres), compteDocs(avant), 'même nombre de documents');
        const rapports = (l) => l.filter((i) => i.type !== 'ids').length;
        assert.equal(rapports(apres.imports), rapports(avant.imports) + 1, 'un rapport d\'import de plus seulement');
        assert.deepEqual(r2.laisses, { conserves: 0, retenus: 0 });
        for (const n of ORDRE_COLLECTIONS) {
          assert.deepEqual(apres[n].map(SANS_META).sort((a, b) => a.id.localeCompare(b.id)),
            avant[n].map(SANS_META).sort((a, b) => a.id.localeCompare(b.id)), `${n} identique`);
        }
        assert.deepEqual(apres.settings.caisses, avant.settings.caisses, 'caisses inchangées au second import');
        verifierPlanEcrit(plan2, { ...apres, settings: { ...apres.settings, caisses: plan.ouvertureCaisses } });
      });
    });
  }
});

describe('relance / import delta : les saisies du CRM ne sont jamais touchées', () => {
  beforeEach(async () => {
    await viderFirestore();
    await semerProfils();
    await login('admin');
  });
  it('modifié et supprimé dans le CRM restent ainsi ; soldes justes ; paiement de l\'ancien CRM repris', async () => {
    const brut = () => ({
      clients: [{ id: 'c1', name: 'Client Un', unpaid: 3000 }, { id: 'c2', name: 'Client Deux', unpaid: 1000 }],
      transactions: ['1', '2'].map((n) => ({ id: `t${n}`, clientId: `c${n}`, offerName: 'Offre', priceDzd: n === '1' ? 3000 : 1000,
        amount: 5, paid: false, status: 'active', date: '2026-12-10', createdAt: now0 - 100000 })),
      payments: [],
    });
    const planDe = (b) => preparerImport(JSON.stringify(b), { now: Date.now(), uid: UIDS.admin });
    await ecrireImport(planDe(brut()));
    // saisies dans le CRM : téléphone corrigé, sponsoring du client 2 supprimé
    await repos.clients.update('c1', { telephone: '0550000000' });
    const metier = await import('../../src/data/metier.js');
    await metier.supprimerOperation('t2');
    // ancien CRM, depuis : le sponsoring du client 1 a été payé
    const b = brut();
    Object.assign(b.transactions[0], { paid: true, paidAccount: 'liquide', paidAt: now0 });
    b.clients[0].unpaid = 0;
    const r = await ecrireImport(planDe(b));
    assert.equal(r.avertissement, null);
    const lu = await toutLire();
    assert.equal(parId(lu.clients).get('c1').telephone, '0550000000');
    assert.equal(parId(lu.operations).has('t2'), false, 'pas ressuscité');
    assert.ok(parId(lu.encaissements).has('enc_t1'), 'paiement repris');
    assert.equal(parId(lu.clients).get('c1').soldeDzd, 0);
    assert.equal(parId(lu.clients).get('c2').soldeDzd, 0);
    assert.deepEqual(r.conserves, { clients: ['c1', 'c2'], operations: ['t2'] });
  });
});

describe('import refusé hors admin', () => {
  let plan;
  before(async () => {
    await viderFirestore();
    await semerProfils();
    plan = preparerImport(fixture('ancien-b.json'), { nomFichier: 'ancien-b.json', now: Date.now(), uid: UIDS.admin });
  });
  const rien = async () => {
    await login('admin');
    const lu = await toutLire();
    assert.equal(total(Object.fromEntries(ORDRE_COLLECTIONS.map((n) => [n, lu[n]]))), 0, 'aucun document écrit');
    assert.equal(lu.settings, null);
    assert.equal(lu.imports.length, 0);
    await session.deconnexion();
  };
  it('utilisateur « equipe » : refus par les règles, rien écrit', async () => {
    await login('douaa');
    await assert.rejects(ecrireImport(plan), (e) => {
      assert.ok(e instanceof ErreurMetier);
      assert.equal(e.code, 'refuse');
      return true;
    });
    await rien();
  });
  it('non connecté : refus, rien écrit', async () => {
    await session.deconnexion();
    await assert.rejects(ecrireImport(plan), (e) => {
      assert.ok(e instanceof ErreurMetier);
      assert.equal(e.code, 'refuse');
      return true;
    });
    await rien();
  });
  it('écriture directe d\'un lot par l\'équipe : permission-denied', async () => {
    await login('douaa');
    const b = S.writeBatch(db);
    b.set(S.doc(db, 'clients', 'cli_x'), { nom: 'x' });
    await assert.rejects(b.commit(), /permission|insufficient/i);
    await session.deconnexion();
  });
});

describe('fichiers corrompus : rapport, aucune écriture', () => {
  beforeEach(async () => {
    await viderFirestore();
    await semerProfils();
    await login('admin');
  });
  const CAS = [
    ['corrompu-vide.json', 'import_vide'],
    ['corrompu-pas-json.json', 'import_format_inconnu'],
    ['corrompu-tronque.json', 'import_format_inconnu'],
    ['corrompu-inconnu.json', 'import_format_inconnu'],
    ['corrompu-sans-donnees.json', 'import_vide'],
  ];
  for (const [nom, code] of CAS) {
    it(`${nom} → ${code} avec message lisible, rien d'écrit`, async () => {
      const r = essayerImport(fixture(nom), { nomFichier: nom, now: Date.now(), uid: UIDS.admin });
      assert.equal(r.ok, false);
      assert.equal(r.erreur.code, code);
      assert.ok(r.erreur.message.length > 10);
      // l'écran n'appelle pas ecrireImport sans plan ; un appel sans plan est refusé sans écrire
      await assert.rejects(ecrireImport(undefined), (e) => e instanceof ErreurMetier && e.code === 'import_vide');
      await assert.rejects(ecrireImport({}), (e) => e instanceof ErreurMetier && e.code === 'import_vide');
      const lu = await toutLire();
      assert.equal(lu.settings, null);
      assert.equal(lu.imports.length, 0);
      assert.equal(total(Object.fromEntries(ORDRE_COLLECTIONS.map((n) => [n, lu[n]]))), 0);
    });
  }
  it('corrompu-types-faux.json : types faux assainis, plan écrit sans permission-denied', async () => {
    const plan = preparerImport(fixture('corrompu-types-faux.json'), { nomFichier: 'corrompu-types-faux.json', now: Date.now(), uid: UIDS.admin });
    assert.ok(plan.rapport.avertissements.length + plan.rapport.ignores.length > 0, 'rapport non vide');
    const r = await ecrireImport(plan);
    assert.equal(r.avertissement, null);
    const lu = await toutLire();
    verifierPlanEcrit(plan, lu);
  });
});

describe('gros import (limites de lot)', () => {
  const NB_CLIENTS = 3000;
  const NB_TX = 5000;
  const NB_PAY = 5000;
  function genere() {
    const j = (i) => `2026-12-${String(1 + (i % 16)).padStart(2, '0')}`;
    const clients = [];
    for (let i = 0; i < NB_CLIENTS; i++) {
      clients.push({ id: `client_g${i}`, name: `Client généré ${i}`, phone: `0555${String(100000 + i).slice(-6)}`, unpaid: 0, createdAt: 1796115600000 + i });
    }
    const transactions = [];
    for (let i = 0; i < NB_TX; i++) {
      transactions.push({
        id: `tx_g${i}`, clientId: `client_g${i % NB_CLIENTS}`, clientName: `Client généré ${i % NB_CLIENTS}`, offerName: 'Offre générée',
        priceDzd: 1000 + (i % 50) * 100, amount: 5 + (i % 20), paid: i % 3 === 0, paidAccount: i % 3 === 0 ? (i % 2 ? 'liquide' : 'baridimob') : null,
        status: 'active', date: j(i), customDurationDays: 7, buyRate: 250, createdAt: 1796115600000 + i,
      });
    }
    const payments = [];
    for (let i = 0; i < NB_PAY; i++) {
      payments.push({ id: `pay_g${i}`, date: j(i), clientId: `client_g${(i * 7) % NB_CLIENTS}`, amount: 500 + (i % 30) * 100, method: i % 2 ? 'Cash' : 'BaridiMob', createdAt: 1796115600000 + i });
    }
    return { clients, transactions, payments };
  }
  it('3 000 clients et 10 000 lignes : lots ≤ 400, aucun refus, soldes et caisses exacts', { timeout: 570000 }, async () => {
    await viderFirestore();
    await semerProfils();
    await login('admin');
    const brut = genere();
    // soldes de l'ancien CRM cohérents avec leurs mouvements (évite les écarts d'aperçu)
    const dette = new Map();
    for (const t of brut.transactions) if (!t.paid) dette.set(t.clientId, (dette.get(t.clientId) ?? 0) + t.priceDzd);
    for (const p of brut.payments) dette.set(p.clientId, (dette.get(p.clientId) ?? 0) - p.amount);
    for (const c of brut.clients) c.unpaid = dette.get(c.id) ?? 0;
    const plan = preparerImport(JSON.stringify(brut), { nomFichier: 'genere.json', now: Date.now(), uid: UIDS.admin });
    assert.equal(plan.collections.clients.length, NB_CLIENTS);
    assert.equal(plan.collections.operations.length, NB_TX);
    assert.ok(plan.collections.encaissements.length >= NB_PAY);

    const progres = [];
    const r = await ecrireImport(plan, { onProgression: (f, t) => progres.push([f, t]) });
    assert.equal(r.avertissement, null);
    assert.equal(r.recalcul?.erreur, undefined);
    const totalDocs = total(plan.collections);
    assert.equal(r.ecrits, 1 + totalDocs);
    // progression par lots de 400 au plus
    let prec = 0;
    for (const [f] of progres) { assert.ok(f - prec <= TAILLE_LOT, `lot de ${f - prec} > ${TAILLE_LOT}`); prec = f; }
    assert.ok(progres.length >= Math.ceil(totalDocs / TAILLE_LOT));

    const lu = await toutLire();
    for (const [nom, docs] of Object.entries(plan.collections)) assert.equal(lu[nom].length, docs.length, nom);
    const recalc = soldesClients(lu.clients, lu.operations, lu.ventes, lu.encaissements);
    for (const c of lu.clients) assert.equal(c.soldeDzd, recalc.get(c.id) ?? 0);
    const attendu = parId(plan.collections.clients);
    for (const c of lu.clients) assert.equal(c.soldeDzd, attendu.get(c.id).soldeDzd, `solde ${c.id}`);
    assert.deepEqual(lu.settings.caisses, plan.ouvertureCaisses);
    // relance : idempotente
    const r2 = await ecrireImport(preparerImport(JSON.stringify(brut), { nomFichier: 'genere.json', now: Date.now() + 1000, uid: UIDS.admin, importExistant: true }));
    assert.equal(r2.avertissement, null);
    const lu2 = await toutLire();
    for (const nom of ORDRE_COLLECTIONS) assert.equal(lu2[nom].length, lu[nom].length, `${nom} sans doublon`);
  });
});
