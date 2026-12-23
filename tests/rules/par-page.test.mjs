// D45 — « Suivi par page » : champ OPTIONNEL `pageId` (texte ≤ 64) sur operations, sponsorsOuverts et encaissements, posé à la
// création ou modifié À TOUT MOMENT par un `allow update` léger qui ne laisse passer QUE { pageId, updatedAt, updatedBy } ;
// champ facultatif `pageId` dans le payload des propositions `sponsor`.
// Garanti par les règles : type texte, ≤ 64, autres champs / montants / statut intouchés, rôles.
// NON garanti par les règles (garanti par l'application, core/par-page.js) : pageId ∈ client.pages, obligatoire dès 2 pages.
import { test } from 'node:test';
import { writeBatch, serverTimestamp, deleteField } from 'firebase/firestore';
import { env, U, ROLES, ROLE_UID, ok, ko, seed, creer, modifier, nid, maj, db, doc, meta, NOW, TODAY, AVANT_VERROU, jourDe, lireSansRegles } from './helpers.mjs';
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


// D47 : la clé stockée est « plateforme:pageId » (≤ 10 + 64 caractères) : la limite des règles passe de 64 à 80.
const L64 = 'p'.repeat(64);
const L80 = 'p'.repeat(80);
const L81 = 'p'.repeat(81);
const COMPOSITE_MAX = `instagram:${L64}`;       // 74 caractères : le plus long format composite
const MAUVAIS = [L81, 5, null, true, ['a'], { a: 1 }];

// ------------------------------------------------------------------ D47 : clé « plateforme:pageId » (≤ 80)
test('D47 — la clé composite (≤ 80) passe partout : operations, sponsorsOuverts, encaissements, proposition sponsor ; 81 refusé', async () => {
  const cid = nid('cli_pp');
  await seed(`clients/${cid}`, F.client(U.admin));
  const neuf = (uid, over) => sponsorDoc(uid, cid, { debut: TODAY, paliers: [palier(uid, TODAY)], ...over });
  for (const uid of [U.douaa, U.admin]) {
    await ok(creer(uid, `operations/${nid('ope')}`, F.operation(uid, { pageId: 'facebook:123456789' })));
    await ok(creer(uid, `operations/${nid('ope')}`, F.operation(uid, { pageId: COMPOSITE_MAX })));
    await ok(creer(uid, `operations/${nid('ope')}`, F.operation(uid, { pageId: L80 })));
    await ko(creer(uid, `operations/${nid('ope')}`, F.operation(uid, { pageId: L81 })));
    await ok(creer(uid, `encaissements/${nid('enc')}`, F.encaissement(uid, { pageId: COMPOSITE_MAX })));
    await ko(creer(uid, `encaissements/${nid('enc')}`, F.encaissement(uid, { pageId: L81 })));
    await ok(creer(uid, `sponsorsOuverts/${nid('so')}`, neuf(uid, { pageId: COMPOSITE_MAX })));
    await ko(creer(uid, `sponsorsOuverts/${nid('so')}`, neuf(uid, { pageId: L81 })));
  }
});
test('D47 — rattacher en clé composite (chemin léger) : opération, sponsor ouvert, encaissement ; 81 refusé', async () => {
  const op = nid('ope'); const so = nid('so'); const enc = nid('enc');
  await seed(`operations/${op}`, F.operation(U.admin, { pageId: '123456789' }));            // ancien format : sert de migration
  await seed(`sponsorsOuverts/${so}`, sponsorDoc(U.admin, 'cli_so'));
  await seed(`encaissements/${enc}`, F.encaissement(U.admin));
  for (const uid of [U.douaa, U.admin]) {
    await ok(modifier(uid, `operations/${op}`, { pageId: COMPOSITE_MAX, ...maj(uid) }));
    await ok(modifier(uid, `sponsorsOuverts/${so}`, { pageId: 'tiktok:identite', ...maj(uid) }));
    await ok(modifier(uid, `encaissements/${enc}`, { pageId: COMPOSITE_MAX, ...maj(uid) }));
    await ko(modifier(uid, `operations/${op}`, { pageId: L81, ...maj(uid) }));
    await ko(modifier(uid, `sponsorsOuverts/${so}`, { pageId: L81, ...maj(uid) }));
    await ko(modifier(uid, `encaissements/${enc}`, { pageId: L81, ...maj(uid) }));
  }
});
test('D47 — proposition sponsor avec pageId composite : acceptée (≤ 80, avec campagne au maximum) ; 81 refusée', async () => {
  await ok(proposer('sponsor', { ...SP, pageId: 'facebook:123456789' }));
  await ok(proposer('sponsor', { ...SP, pageId: COMPOSITE_MAX, campagne: L120 }));
  await ko(proposer('sponsor', { ...SP, pageId: L81 }));
});

// ------------------------------------------------------------------ operations
test('operations — création avec pageId (≤ 64, vide, absent) : équipe et admin autorisés', async () => {
  for (const uid of [U.douaa, U.admin]) {
    await ok(creer(uid, `operations/${nid('ope')}`, F.operation(uid, { pageId: 'pg_alpha' })));
    await ok(creer(uid, `operations/${nid('ope')}`, F.operation(uid, { pageId: L64 })));
    await ok(creer(uid, `operations/${nid('ope')}`, F.operation(uid, { pageId: '' })));
    await ok(creer(uid, `operations/${nid('ope')}`, F.operation(uid, { pageId: 'pg_alpha', campagne: L120 })));
    await ok(creer(uid, `operations/${nid('ope')}`, F.operation(uid)));
  }
});
test('operations — création refusée : pageId > 64, non texte ; l\'assistante ne crée pas', async () => {
  for (const pageId of MAUVAIS) await ko(creer(U.douaa, `operations/${nid('ope')}`, F.operation(U.douaa, { pageId })));
  await ko(creer(U.assistant, `operations/${nid('ope')}`, F.operation(U.assistant, { pageId: 'pg_alpha' })));
});
for (const role of ROLES) {
  const permis = role === 'equipe' || role === 'admin';
  test(`operations — rattacher à une page par ${role} : ${permis ? 'autorisé' : 'refusé'}`, async () => {
    const id = nid('ope');
    await seed(`operations/${id}`, F.operation(U.admin));
    const uid = ROLE_UID[role];
    await (permis ? ok : ko)(modifier(uid, `operations/${id}`, { pageId: 'pg_alpha', ...maj(uid) }));
  });
}
test('operations — pageId modifiable à tout moment, même terminé ou en problème (aucun autre champ touché)', async () => {
  for (const [statut, over] of [['en_attente', {}], ['lance', {}],
    ['verifie', { verifiePar: 'ryma', verifieParUid: U.ryma, verifieLe: NOW }],
    ['termine', { verifiePar: 'ryma', verifieParUid: U.ryma, verifieLe: NOW, termineLe: NOW }],
    ['probleme', { erreur: { motif: 'x' }, nbErreurs: 1 }]]) {
    for (const uid of [U.douaa, U.admin]) {
      const id = nid('ope');
      await seed(`operations/${id}`, F.operationLancee(U.admin, { statut, ...over }));          // ancien sponsor : sans pageId
      await ok(modifier(uid, `operations/${id}`, { pageId: `pg_${statut}`, ...maj(uid) }));
      await ok(modifier(uid, `operations/${id}`, { pageId: 'pg_autre', ...maj(uid) }));       // changer de page
      const apres = await lireSansRegles(`operations/${id}`);
      if (apres.statut !== statut || apres.prixDzd !== 20000 || apres.pageId !== 'pg_autre') throw new Error('un autre champ a bougé');
    }
  }
});
test('operations — rattachement refusé : > 64, non texte, champ retiré, autre champ en plus, au nom d\'un autre', async () => {
  const id = nid('ope');
  await seed(`operations/${id}`, F.operation(U.admin, { pageId: 'pg_alpha' }));
  const u = U.douaa;
  for (const pageId of MAUVAIS) await ko(modifier(u, `operations/${id}`, { pageId, ...maj(u) }));
  await ko(modifier(u, `operations/${id}`, { pageId: deleteField(), ...maj(u) }));
  await ko(modifier(u, `operations/${id}`, { pageId: 'pg_b', prixDzd: 1, ...maj(u) }));
  await ko(modifier(u, `operations/${id}`, { pageId: 'pg_b', budgetUsdCents: 1, ...maj(u) }));
  await ko(modifier(u, `operations/${id}`, { pageId: 'pg_b', clientId: 'autre', ...maj(u) }));
  await ko(modifier(u, `operations/${id}`, { pageId: 'pg_b', statut: 'lance', ...maj(u) }));
  await ko(modifier(u, `operations/${id}`, { pageId: 'pg_b', campagne: 'x', ...maj(u) }));      // un seul chemin léger à la fois
  await ko(modifier(u, `operations/${id}`, { pageId: 'pg_b', updatedAt: Date.now(), updatedBy: U.ryma }));
  await ko(modifier(u, `operations/${id}`, { pageId: 'pg_b', updatedAt: 5, updatedBy: u }));
  await ko(modifier(u, `operations/${id}`, { pageId: 'pg_b' }));
});
test('operations — le chemin complet refuse de changer pageId (même avec un autre champ valide en plus)', async () => {
  const id = nid('ope');
  await seed(`operations/${id}`, F.operation(U.admin));
  await ko(modifier(U.admin, `operations/${id}`, { pageId: 'pg_b', prixDzd: 25000, ...maj(U.admin) }));
  await ko(modifier(U.douaa, `operations/${id}`, { pageId: 'pg_b', note: 'ok', ...maj(U.douaa) }));
  await ok(modifier(U.douaa, `operations/${id}`, { note: 'ok', ...maj(U.douaa) }));             // chemin habituel intact
  await ok(modifier(U.admin, `operations/${id}`, { prixDzd: 25000, ...maj(U.admin) }));
});
test('operations — la campagne reste modifiable seule (D44 inchangé)', async () => {
  const id = nid('ope');
  await seed(`operations/${id}`, F.operation(U.admin, { pageId: 'pg_alpha' }));
  await ok(modifier(U.douaa, `operations/${id}`, { campagne: 'Plastique 3amo', ...maj(U.douaa) }));
});

// ------------------------------------------------------------------ sponsorsOuverts
test('sponsorsOuverts — création avec pageId : autorisée (≤ 64, vide, absent) ; refusée sinon', async () => {
  const cid = nid('cli_pp');
  await seed(`clients/${cid}`, F.client(U.admin));
  const neuf = (uid, over) => sponsorDoc(uid, cid, { debut: TODAY, paliers: [palier(uid, TODAY)], ...over });
  for (const uid of [U.douaa, U.admin]) {
    await ok(creer(uid, `sponsorsOuverts/${nid('so')}`, neuf(uid, { pageId: 'pg_alpha' })));
    await ok(creer(uid, `sponsorsOuverts/${nid('so')}`, neuf(uid, { pageId: L64, campagne: L120 })));
    await ok(creer(uid, `sponsorsOuverts/${nid('so')}`, neuf(uid, { pageId: '' })));
    await ok(creer(uid, `sponsorsOuverts/${nid('so')}`, neuf(uid)));
  }
  for (const pageId of MAUVAIS) await ko(creer(U.douaa, `sponsorsOuverts/${nid('so')}`, neuf(U.douaa, { pageId })));
});
for (const role of ROLES) {
  const permis = role === 'equipe' || role === 'admin';
  test(`sponsorsOuverts — rattacher à une page par ${role} : ${permis ? 'autorisé' : 'refusé'}`, async () => {
    const cid = nid('cli_pp'); const sid = nid('so');
    await seed(`clients/${cid}`, F.client(U.admin));
    await seed(`sponsorsOuverts/${sid}`, sponsorDoc(U.douaa, cid));
    const uid = ROLE_UID[role];
    await (permis ? ok : ko)(modifier(uid, `sponsorsOuverts/${sid}`, { pageId: 'pg_alpha', ...maj(uid) }));
  });
}
test('sponsorsOuverts — pageId modifiable à tout moment : actif, arrêté, clôturé, annulé (le reste reste figé)', async () => {
  for (const statut of ['actif', 'arrete', 'cloture', 'annule']) {
    for (const uid of [U.douaa, U.admin]) {
      const cid = nid('cli_pp'); const sid = nid('so');
      await seed(`clients/${cid}`, F.client(U.admin));
      const base = statut === 'arrete' ? sponsorDoc(U.douaa, cid, { statut, fin: J(-3), arreteLe: NOW - JOUR, arreteJour: J(-1), arreteParUid: U.douaa })
        : sponsorTermine(U.douaa, cid, statut);
      await seed(`sponsorsOuverts/${sid}`, base);
      await ok(modifier(uid, `sponsorsOuverts/${sid}`, { pageId: `pg_${statut}`, ...maj(uid) }));
      await ok(modifier(uid, `sponsorsOuverts/${sid}`, { pageId: 'pg_autre', ...maj(uid) }));
      const apres = await lireSansRegles(`sponsorsOuverts/${sid}`);
      if (apres.statut !== statut || apres.pageId !== 'pg_autre') throw new Error('un autre champ a bougé');
      if (statut === 'cloture' || statut === 'annule') await ko(modifier(U.admin, `sponsorsOuverts/${sid}`, { note: 'x', ...maj(U.admin) }));
    }
  }
});
test('sponsorsOuverts — rattachement refusé : > 64, non texte, champ retiré, autre champ en plus', async () => {
  const cid = nid('cli_pp'); const sid = nid('so');
  await seed(`clients/${cid}`, F.client(U.admin));
  await seed(`sponsorsOuverts/${sid}`, sponsorDoc(U.douaa, cid, { pageId: 'pg_alpha' }));
  const u = U.douaa;
  for (const pageId of MAUVAIS) await ko(modifier(u, `sponsorsOuverts/${sid}`, { pageId, ...maj(u) }));
  await ko(modifier(u, `sponsorsOuverts/${sid}`, { pageId: deleteField(), ...maj(u) }));
  await ko(modifier(u, `sponsorsOuverts/${sid}`, { pageId: 'pg_b', note: 'x', ...maj(u) }));
  await ko(modifier(u, `sponsorsOuverts/${sid}`, { pageId: 'pg_b', clientId: 'autre', ...maj(u) }));
  await ko(modifier(u, `sponsorsOuverts/${sid}`, { pageId: 'pg_b', statut: 'annule', ...maj(u) }));
  await ko(modifier(u, `sponsorsOuverts/${sid}`, { pageId: 'pg_b', paliers: [palier(u, J(-5)), palier(u, TODAY)], ...maj(u) }));
  await ko(modifier(u, `sponsorsOuverts/${sid}`, { pageId: 'pg_b', updatedAt: Date.now(), updatedBy: U.ryma }));
});
test('sponsorsOuverts — un sponsor qui porte une page s\'arrête, reprend, change de budget ; le chemin complet refuse pageId', async () => {
  const cid = nid('cli_pp'); const sid = nid('so');
  await seed(`clients/${cid}`, F.client(U.admin));
  await seed(`sponsorsOuverts/${sid}`, sponsorDoc(U.douaa, cid, { pageId: 'pg_alpha' }));
  const u = U.douaa;
  await ok(modifier(u, `sponsorsOuverts/${sid}`, { note: 'ok', ...maj(u) }));
  await ko(modifier(u, `sponsorsOuverts/${sid}`, { note: 'ok2', pageId: 'pg_b', ...maj(u) }));
  await ok(modifier(u, `sponsorsOuverts/${sid}`, { statut: 'arrete', fin: TODAY, arreteLe: Date.now(), arreteJour: TODAY, arreteParUid: u, ...maj(u) }));
  await ok(modifier(u, `sponsorsOuverts/${sid}`, { statut: 'actif', fin: null, arreteLe: null, arreteJour: null, arreteParUid: null, ...maj(u) }));
});

// ------------------------------------------------------------------ encaissements
test('encaissements — création avec pageId facultatif (≤ 64) : équipe et admin ; refusée si > 64 / non texte', async () => {
  for (const uid of [U.douaa, U.admin]) {
    await ok(creer(uid, `encaissements/${nid('enc')}`, F.encaissement(uid, { pageId: 'pg_alpha' })));
    await ok(creer(uid, `encaissements/${nid('enc')}`, F.encaissement(uid, { pageId: L64 })));
    await ok(creer(uid, `encaissements/${nid('enc')}`, F.encaissement(uid, { pageId: '' })));
    await ok(creer(uid, `encaissements/${nid('enc')}`, F.encaissement(uid)));
  }
  for (const pageId of MAUVAIS) await ko(creer(U.douaa, `encaissements/${nid('enc')}`, F.encaissement(U.douaa, { pageId })));
  await ko(creer(U.douaa, `encaissements/${nid('enc')}`, F.encaissement(U.douaa, { pageId: 'pg_alpha', autre: 1 })));
});
for (const role of ROLES) {
  const permis = role === 'equipe' || role === 'admin';
  test(`encaissements — affecter à une page par ${role} : ${permis ? 'autorisé' : 'refusé'}`, async () => {
    const id = nid('enc');
    await seed(`encaissements/${id}`, F.encaissement(U.admin));
    const uid = ROLE_UID[role];
    await (permis ? ok : ko)(modifier(uid, `encaissements/${id}`, { pageId: 'pg_alpha', ...maj(uid) }));
  });
}
test('encaissements — affectation seule : changer, retirer (\'\'), jamais le montant, la date, la caisse ni le client', async () => {
  const id = nid('enc');
  await seed(`encaissements/${id}`, F.encaissement(U.admin, { pageId: 'pg_alpha' }));
  const u = U.douaa;
  await ok(modifier(u, `encaissements/${id}`, { pageId: 'pg_b', ...maj(u) }));
  await ok(modifier(u, `encaissements/${id}`, { pageId: '', ...maj(u) }));                          // non affecté
  const apres = await lireSansRegles(`encaissements/${id}`);
  if (apres.montantDzd !== 10000 || apres.pageId !== '') throw new Error('un autre champ a bougé');
  for (const pageId of MAUVAIS) await ko(modifier(u, `encaissements/${id}`, { pageId, ...maj(u) }));
  await ko(modifier(u, `encaissements/${id}`, { pageId: deleteField(), ...maj(u) }));
  await ko(modifier(u, `encaissements/${id}`, { pageId: 'pg_b', montantDzd: 1, ...maj(u) }));
  await ko(modifier(u, `encaissements/${id}`, { pageId: 'pg_b', date: TODAY, caisse: 'baridimob', ...maj(u) }));
  await ko(modifier(u, `encaissements/${id}`, { pageId: 'pg_b', clientId: 'autre', ...maj(u) }));
  await ko(modifier(u, `encaissements/${id}`, { pageId: 'pg_b', note: 'x', ...maj(u) }));
  await ko(modifier(u, `encaissements/${id}`, { pageId: 'pg_b', updatedAt: Date.now(), updatedBy: U.ryma }));
  // l'équipe ne modifie toujours pas un montant (admin seul) ; l'admin garde sa modification complète
  await ko(modifier(u, `encaissements/${id}`, { montantDzd: 1, ...maj(u) }));
});
test('encaissements — l\'affectation ne dépend pas du verrou de caisse (rien ne bouge dans les caisses)', async () => {
  const id = nid('enc');
  await seed(`encaissements/${id}`, F.encaissement(U.admin, { date: AVANT_VERROU }));
  await ok(modifier(U.douaa, `encaissements/${id}`, { pageId: 'pg_alpha', ...maj(U.douaa) }));
  await ko(modifier(U.douaa, `encaissements/${id}`, { date: TODAY, ...maj(U.douaa) }));
});

// ------------------------------------------------------------------ propositions assistantes `sponsor`
const SP = { clientId: null, clientNom: 'Boutique Nour', offreId: null, libelle: 'Pack 7 jours', plateforme: 'meta', prixDzd: 30000,
  budgetUsdCents: 10000, dureeJours: 7, executePar: 'douaa', note: '' };
const CPT = 'compteursAssistant/propositions';
async function proposer(type, payload) {
  const d = await db(U.assistant);
  const k = nid('pp').replace(/[^A-Za-z0-9_-]/g, '_');
  const id = `pa_${k}`;
  await seed(CPT, { n: 0, dernier: 'pa_init' });
  const b = writeBatch(d);
  b.set(doc(d, 'propositionsAssistant', id), { type, cle: k, payload, motif: '', source: 'assistant', statut: 'a_valider',
    createdBy: U.assistant, creeLe: serverTimestamp() });
  b.set(doc(d, 'auditAssistant', `${id}_creation`), { action: 'creation', propositionId: id, type, par: U.assistant, le: serverTimestamp(), refId: null, motif: null });
  b.set(doc(d, CPT), { n: 1, dernier: id });
  await b.commit();
}
test('propositions sponsor — `pageId` facultatif (≤ 64) accepté, avec ou sans campagne ; > 64, non texte, champ inconnu refusés', async () => {
  await ok(proposer('sponsor', SP));
  await ok(proposer('sponsor', { ...SP, pageId: 'pg_alpha' }));
  await ok(proposer('sponsor', { ...SP, pageId: L64 }));
  await ok(proposer('sponsor', { ...SP, pageId: '' }));
  await ok(proposer('sponsor', { ...SP, pageId: L64, campagne: L120 }));
  for (const pageId of MAUVAIS) await ko(proposer('sponsor', { ...SP, pageId }));
  await ko(proposer('sponsor', { ...SP, pageId: 'pg_alpha', autre: 'x' }));
});
test('propositions — les autres types refusent `pageId` (frais, encaissement)', async () => {
  await ko(proposer('frais', { date: TODAY, categorie: 'transport', libelle: 'Taxi', caisse: 'liquide', montantDzd: 800, montantUsdCents: 0, note: '', pageId: 'pg_alpha' }));
  await ko(proposer('encaissement', { clientId: null, clientNom: 'Boutique Nour', date: TODAY, caisse: 'liquide', montantDzd: 800, montantUsdCents: 0, note: '', pageId: 'pg_alpha' }));
});
test('propositions sponsor — l\'admin valide : l\'opération créée porte la page (décision + vraie écriture)', async () => {
  const k = nid('pp').replace(/[^A-Za-z0-9_-]/g, '_');
  const id = `pa_${k}`;
  await seed(`propositionsAssistant/${id}`, { type: 'sponsor', cle: k, payload: { ...SP, pageId: 'pg_alpha' }, motif: '', source: 'assistant',
    statut: 'a_valider', createdBy: U.assistant, creeLe: new Date() });
  await seed(`clients/cli_pp_val`, F.client(U.admin));
  await ok(creer(U.admin, `operations/${id}`, F.operation(U.admin, { clientId: 'cli_pp_val', pageId: 'pg_alpha' })));
  const d = await db(U.admin);
  const b = writeBatch(d);
  b.update(doc(d, 'propositionsAssistant', id), { statut: 'validee', refId: id, refCollection: 'operations', valideePar: U.admin, valideeLe: serverTimestamp() });
  b.set(doc(d, 'auditAssistant', `${id}_validation`), { action: 'validation', propositionId: id, type: 'sponsor', par: U.admin, le: serverTimestamp(), refId: id, motif: null });
  await ok(b.commit());
  if ((await lireSansRegles(`operations/${id}`)).pageId !== 'pg_alpha') throw new Error('pageId absent');
});

// ------------------------------------------------------------------ rattachement du récapitulatif d'un sponsor clôturé (même chemin léger)
test('operations — l\'opération récapitulative d\'un sponsor clôturé se rattache à la même page (pageId seul)', async () => {
  const id = `ope_${nid('so')}`;
  await seed(`operations/${id}`, F.operationLancee(U.admin, { statut: 'termine', verifiePar: 'ryma', verifieParUid: U.ryma, verifieLe: NOW, termineLe: NOW }));
  await ok(modifier(U.douaa, `operations/${id}`, { pageId: 'pg_alpha', ...maj(U.douaa) }));
});
