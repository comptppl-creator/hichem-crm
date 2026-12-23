// D44 — « Nom de la campagne » : champ OPTIONNEL `campagne` (texte ≤ 120) sur operations et sponsorsOuverts, posé à la création
// ou modifié À TOUT MOMENT (même après clôture) par un premier `allow update` léger qui ne laisse passer QUE
// { campagne, updatedAt, updatedBy } ; champ facultatif `campagne` dans le payload des propositions `sponsor`.
// Garanti par les règles : type texte, ≤ 120, autres champs / montants / statut intouchés, rôles. Le trim et la
// normalisation sont faits par l'application (core/validation.js) — les règles ne peuvent pas « nettoyer » un texte.
import { test } from 'node:test';
import { writeBatch, serverTimestamp, deleteField } from 'firebase/firestore';
import { env, U, ROLES, ROLE_UID, ok, ko, seed, creer, modifier, nid, maj, db, doc, meta, NOW, TODAY, jourDe, lireSansRegles } from './helpers.mjs';
import * as F from './fabriques.mjs';

await env();

const L120 = 'c'.repeat(120);
const JOUR = 86_400_000;
const J = (n) => jourDe(NOW + n * JOUR);
const palier = (uid, du) => ({ du, budgetUsdCents: 1000, tauxVente: 357, parUid: uid, le: NOW });
const sponsorDoc = (uid, cid, over = {}) => ({
  clientId: cid, clientNom: 'Client SO', plateforme: 'meta', comptePubId: null, executePar: 'douaa', enregistrePar: uid,
  debut: J(-5), fin: null, statut: 'actif', paliers: [palier(uid, over.debut ?? J(-5))], tauxAchat: 255, note: '',
  arreteLe: null, arreteJour: null, arreteParUid: null, recapOperationId: null, recap: null, clotureLe: null, clotureParUid: null,
  source: 'app', ...meta(uid), ...over,
});
const sponsorTermine = (uid, cid, statut) => sponsorDoc(uid, cid, statut === 'cloture'
  ? { statut, fin: J(-3), arreteLe: NOW - 9 * JOUR, arreteJour: J(-9), arreteParUid: uid, recapOperationId: null,
    recap: { totalDzd: 0, totalUsdCents: 0 }, clotureLe: NOW - JOUR, clotureParUid: uid }
  : { statut });
const NOMS_OPS = { en_attente: F.operation, lance: F.operationLancee };

// ------------------------------------------------------------------ operations : création
test('operations — création avec campagne (texte ≤ 120, vide accepté) : équipe et admin autorisés', async () => {
  for (const uid of [U.douaa, U.admin]) {
    await ok(creer(uid, `operations/${nid('ope')}`, F.operation(uid, { campagne: 'Plastique 3amo' })));
    await ok(creer(uid, `operations/${nid('ope')}`, F.operation(uid, { campagne: L120 })));
    await ok(creer(uid, `operations/${nid('ope')}`, F.operation(uid, { campagne: '' })));
    await ok(creer(uid, `operations/${nid('ope')}`, F.operation(uid)));                       // sans le champ : inchangé
  }
});
test('operations — création refusée : campagne > 120, non texte, ou champ inconnu', async () => {
  for (const campagne of ['c'.repeat(121), 5, null, true, ['a'], { a: 1 }]) {
    await ko(creer(U.douaa, `operations/${nid('ope')}`, F.operation(U.douaa, { campagne })));
  }
  await ko(creer(U.douaa, `operations/${nid('ope')}`, F.operation(U.douaa, { campagne: 'ok', autreChamp: 'x' })));
});

// ------------------------------------------------------------------ operations : modification légère
for (const role of ROLES) {
  const permis = role === 'equipe' || role === 'admin';
  test(`operations — poser la campagne par ${role} : ${permis ? 'autorisé' : 'refusé'}`, async () => {
    const id = nid('ope');
    await seed(`operations/${id}`, F.operation(U.admin));
    const uid = ROLE_UID[role];
    await (permis ? ok : ko)(modifier(uid, `operations/${id}`, { campagne: 'Plastique 3amo', ...maj(uid) }));
  });
}
test('operations — campagne modifiable à tout moment, même terminé (aucun autre champ touché)', async () => {
  for (const [statut, over] of [['en_attente', {}], ['lance', {}],
    ['verifie', { verifiePar: 'ryma', verifieParUid: U.ryma, verifieLe: NOW }],
    ['termine', { verifiePar: 'ryma', verifieParUid: U.ryma, verifieLe: NOW, termineLe: NOW }],
    ['probleme', { erreur: { motif: 'x' }, nbErreurs: 1 }]]) {
    for (const uid of [U.douaa, U.admin]) {
      const id = nid('ope');
      await seed(`operations/${id}`, F.operationLancee(U.admin, { statut, ...over, campagne: 'Ancien nom' }));
      await ok(modifier(uid, `operations/${id}`, { campagne: `Nom ${statut} ${uid}`, ...maj(uid) }));
      await ok(modifier(uid, `operations/${id}`, { campagne: '', ...maj(uid) }));            // effacer = chaîne vide
      const apres = await lireSansRegles(`operations/${id}`);
      if (apres.statut !== statut || apres.prixDzd !== 20000) throw new Error('un autre champ a bougé');
    }
  }
});
test('operations — modification légère refusée : > 120, non texte, champ retiré, autre champ en plus, au nom d\'un autre', async () => {
  const id = nid('ope');
  await seed(`operations/${id}`, F.operation(U.admin, { campagne: 'x' }));
  const u = U.douaa;
  for (const campagne of ['c'.repeat(121), 5, null, true, ['a']]) await ko(modifier(u, `operations/${id}`, { campagne, ...maj(u) }));
  await ko(modifier(u, `operations/${id}`, { campagne: deleteField(), ...maj(u) }));
  await ko(modifier(u, `operations/${id}`, { campagne: 'ok', prixDzd: 1, ...maj(u) }));
  await ko(modifier(u, `operations/${id}`, { campagne: 'ok', budgetUsdCents: 1, ...maj(u) }));
  await ko(modifier(u, `operations/${id}`, { campagne: 'ok', clientId: 'autre', ...maj(u) }));
  await ko(modifier(u, `operations/${id}`, { campagne: 'ok', statut: 'lance', ...maj(u) }));
  await ko(modifier(u, `operations/${id}`, { campagne: 'ok', note: 'autre champ', ...maj(u) }));
  await ko(modifier(u, `operations/${id}`, { campagne: 'ok', updatedAt: Date.now(), updatedBy: U.ryma }));
  await ko(modifier(u, `operations/${id}`, { campagne: 'ok', updatedAt: 5, updatedBy: u }));
  await ko(modifier(u, `operations/${id}`, { campagne: 'ok', createdBy: U.ryma, ...maj(u) }));
  await ko(modifier(u, `operations/${id}`, { campagne: 'ok' }));                               // sans trace updatedBy/updatedAt
});
test('operations — la modification légère ne contourne pas les droits habituels (statut, montants, lien) ', async () => {
  const id = nid('ope');
  await seed(`operations/${id}`, F.operation(U.admin));
  const u = U.douaa;
  await ko(modifier(u, `operations/${id}`, { prixDzd: 1, ...maj(u) }));                         // équipe : jamais les montants
  await ok(modifier(u, `operations/${id}`, { note: 'ok', ...maj(u) }));                         // chemin habituel intact
  await ok(modifier(u, `operations/${id}`, { statut: 'lance', dateExecution: Date.now() - 60_000, jourExecution: TODAY, ...maj(u) }));
  await ok(modifier(U.admin, `operations/${id}`, { prixDzd: 25000, ...maj(U.admin) }));
});

// ------------------------------------------------------------------ sponsorsOuverts
test('sponsorsOuverts — création avec campagne : autorisée (≤ 120, vide, absente) ; refusée sinon', async () => {
  const cid = nid('cli_cn');
  await seed(`clients/${cid}`, F.client(U.admin));
  const neuf = (uid, over) => sponsorDoc(uid, cid, { debut: TODAY, paliers: [palier(uid, TODAY)], ...over });
  for (const uid of [U.douaa, U.admin]) {
    await ok(creer(uid, `sponsorsOuverts/${nid('so')}`, neuf(uid, { campagne: 'Plastique 3amo' })));
    await ok(creer(uid, `sponsorsOuverts/${nid('so')}`, neuf(uid, { campagne: L120 })));
    await ok(creer(uid, `sponsorsOuverts/${nid('so')}`, neuf(uid, { campagne: '' })));
    await ok(creer(uid, `sponsorsOuverts/${nid('so')}`, neuf(uid)));
  }
  for (const campagne of ['c'.repeat(121), 5, null, true, ['a']]) await ko(creer(U.douaa, `sponsorsOuverts/${nid('so')}`, neuf(U.douaa, { campagne })));
  await ko(creer(U.douaa, `sponsorsOuverts/${nid('so')}`, neuf(U.douaa, { campagne: 'ok', autre: 1 })));
});
for (const role of ROLES) {
  const permis = role === 'equipe' || role === 'admin';
  test(`sponsorsOuverts — poser la campagne par ${role} : ${permis ? 'autorisé' : 'refusé'}`, async () => {
    const cid = nid('cli_cn'); const sid = nid('so');
    await seed(`clients/${cid}`, F.client(U.admin));
    await seed(`sponsorsOuverts/${sid}`, sponsorDoc(U.douaa, cid));
    const uid = ROLE_UID[role];
    await (permis ? ok : ko)(modifier(uid, `sponsorsOuverts/${sid}`, { campagne: 'Plastique 3amo', ...maj(uid) }));
  });
}
test('sponsorsOuverts — campagne modifiable à tout moment : actif, arrêté, clôturé, annulé (le reste reste figé)', async () => {
  for (const statut of ['actif', 'arrete', 'cloture', 'annule']) {
    for (const uid of [U.douaa, U.admin]) {
      const cid = nid('cli_cn'); const sid = nid('so');
      await seed(`clients/${cid}`, F.client(U.admin));
      const base = statut === 'arrete' ? sponsorDoc(U.douaa, cid, { statut, fin: J(-3), arreteLe: NOW - JOUR, arreteJour: J(-1), arreteParUid: U.douaa })
        : sponsorTermine(U.douaa, cid, statut);
      await seed(`sponsorsOuverts/${sid}`, { ...base, campagne: 'Ancien' });
      await ok(modifier(uid, `sponsorsOuverts/${sid}`, { campagne: `Nom ${statut}`, ...maj(uid) }));
      await ok(modifier(uid, `sponsorsOuverts/${sid}`, { campagne: '', ...maj(uid) }));
      const apres = await lireSansRegles(`sponsorsOuverts/${sid}`);
      if (apres.statut !== statut) throw new Error('le statut a bougé');
      // un sponsor clôturé / annulé reste figé pour tout le reste (admin compris)
      if (statut === 'cloture' || statut === 'annule') await ko(modifier(U.admin, `sponsorsOuverts/${sid}`, { note: 'x', ...maj(U.admin) }));
    }
  }
});
test('sponsorsOuverts — modification légère refusée : > 120, non texte, champ retiré, autre champ en plus', async () => {
  const cid = nid('cli_cn'); const sid = nid('so');
  await seed(`clients/${cid}`, F.client(U.admin));
  await seed(`sponsorsOuverts/${sid}`, sponsorDoc(U.douaa, cid, { campagne: 'x' }));
  const u = U.douaa;
  for (const campagne of ['c'.repeat(121), 5, null, true, ['a']]) await ko(modifier(u, `sponsorsOuverts/${sid}`, { campagne, ...maj(u) }));
  await ko(modifier(u, `sponsorsOuverts/${sid}`, { campagne: deleteField(), ...maj(u) }));
  await ko(modifier(u, `sponsorsOuverts/${sid}`, { campagne: 'ok', note: 'x', ...maj(u) }));
  await ko(modifier(u, `sponsorsOuverts/${sid}`, { campagne: 'ok', clientId: 'autre', ...maj(u) }));
  await ko(modifier(u, `sponsorsOuverts/${sid}`, { campagne: 'ok', statut: 'annule', ...maj(u) }));
  await ko(modifier(u, `sponsorsOuverts/${sid}`, { campagne: 'ok', paliers: [palier(u, J(-5)), palier(u, TODAY)], ...maj(u) }));
  await ko(modifier(u, `sponsorsOuverts/${sid}`, { campagne: 'ok', updatedAt: Date.now(), updatedBy: U.ryma }));
});
test('sponsorsOuverts — un sponsor qui porte une campagne s\'arrête, reprend et change de budget comme avant', async () => {
  const cid = nid('cli_cn'); const sid = nid('so');
  await seed(`clients/${cid}`, F.client(U.admin));
  await seed(`sponsorsOuverts/${sid}`, sponsorDoc(U.douaa, cid, { campagne: 'Plastique 3amo' }));
  const u = U.douaa;
  await ok(modifier(u, `sponsorsOuverts/${sid}`, { note: 'ok', ...maj(u) }));
  await ok(modifier(u, `sponsorsOuverts/${sid}`, { statut: 'arrete', fin: TODAY, arreteLe: Date.now(), arreteJour: TODAY, arreteParUid: u, ...maj(u) }));
  await ok(modifier(u, `sponsorsOuverts/${sid}`, { statut: 'actif', fin: null, arreteLe: null, arreteJour: null, arreteParUid: null, ...maj(u) }));
});

// ------------------------------------------------------------------ propositions assistantes `sponsor`
const SP = { clientId: null, clientNom: 'Boutique Nour', offreId: null, libelle: 'Pack 7 jours', plateforme: 'meta', prixDzd: 30000,
  budgetUsdCents: 10000, dureeJours: 7, executePar: 'douaa', note: '' };
const CPT = 'compteursAssistant/propositions';
async function proposerSponsor(payload) {
  const d = await db(U.assistant);
  const k = nid('cn').replace(/[^A-Za-z0-9_-]/g, '_');
  const id = `pa_${k}`;
  await seed(CPT, { n: 0, dernier: 'pa_init' });
  const b = writeBatch(d);
  b.set(doc(d, 'propositionsAssistant', id), { type: 'sponsor', cle: k, payload, motif: '', source: 'assistant', statut: 'a_valider',
    createdBy: U.assistant, creeLe: serverTimestamp() });
  b.set(doc(d, 'auditAssistant', `${id}_creation`), { action: 'creation', propositionId: id, type: 'sponsor', par: U.assistant, le: serverTimestamp(), refId: null, motif: null });
  b.set(doc(d, CPT), { n: 1, dernier: id });
  await b.commit();
}
test('propositions sponsor — `campagne` facultatif (≤ 120) accepté ; > 120, non texte, ou champ inconnu refusés', async () => {
  await ok(proposerSponsor(SP));
  await ok(proposerSponsor({ ...SP, campagne: 'Plastique 3amo' }));
  await ok(proposerSponsor({ ...SP, campagne: L120 }));
  await ok(proposerSponsor({ ...SP, campagne: '' }));
  for (const campagne of ['c'.repeat(121), 5, null, true, ['a']]) await ko(proposerSponsor({ ...SP, campagne }));
  await ko(proposerSponsor({ ...SP, campagne: 'ok', autre: 'x' }));
  // les autres types ne reçoivent pas ce champ
  const d = await db(U.assistant);
  const k = nid('cn').replace(/[^A-Za-z0-9_-]/g, '_');
  const b = writeBatch(d);
  b.set(doc(d, 'propositionsAssistant', `pa_${k}`), { type: 'frais', cle: k, payload: { date: TODAY, categorie: 'transport', libelle: 'Taxi', caisse: 'liquide', montantDzd: 800, montantUsdCents: 0, note: '', campagne: 'x' },
    motif: '', source: 'assistant', statut: 'a_valider', createdBy: U.assistant, creeLe: serverTimestamp() });
  b.set(doc(d, 'auditAssistant', `pa_${k}_creation`), { action: 'creation', propositionId: `pa_${k}`, type: 'frais', par: U.assistant, le: serverTimestamp(), refId: null, motif: null });
  b.set(doc(d, CPT), { n: 1, dernier: `pa_${k}` });
  await ko(b.commit());
});
test('propositions sponsor — l\'admin valide : l\'opération créée porte la campagne (même lot : décision + vraie écriture)', async () => {
  const k = nid('cn').replace(/[^A-Za-z0-9_-]/g, '_');
  const id = `pa_${k}`;
  await seed(`propositionsAssistant/${id}`, { type: 'sponsor', cle: k, payload: { ...SP, campagne: 'Plastique 3amo' }, motif: '', source: 'assistant',
    statut: 'a_valider', createdBy: U.assistant, creeLe: new Date() });
  await seed(`clients/cli_cn_val`, F.client(U.admin));
  // 1. l'admin crée la vraie opération (avec la campagne), 2. puis décide (la décision exige que l'écriture existe déjà)
  await ok(creer(U.admin, `operations/${id}`, F.operation(U.admin, { clientId: 'cli_cn_val', campagne: 'Plastique 3amo' })));
  const d = await db(U.admin);
  const b = writeBatch(d);
  b.update(doc(d, 'propositionsAssistant', id), { statut: 'validee', refId: id, refCollection: 'operations', valideePar: U.admin, valideeLe: serverTimestamp() });
  b.set(doc(d, 'auditAssistant', `${id}_validation`), { action: 'validation', propositionId: id, type: 'sponsor', par: U.admin, le: serverTimestamp(), refId: id, motif: null });
  await ok(b.commit());
  if ((await lireSansRegles(`operations/${id}`)).campagne !== 'Plastique 3amo') throw new Error('campagne absente');
});
