// Règles du bloc demandesVerification (D57) : l'employé/admin DEMANDE (création seule, etat en_attente, champs de réponse
// absents), seul le compte ASSISTANT répond (en_cours, abandon, verdict cohérent), une seule demande active par sponsor
// (ver_{id} puis ver_{id}_{n} consécutifs), lecture : auteur (équipe : les siennes) + admin + assistante, jamais de suppression.
import { test } from 'node:test';
import {
  env, U, ROLES, ROLE_UID, ok, ko, seed, creer, modifier, lire, supprimer, nid, db, getDocs, collection, query, where, NOW, TODAY,
} from './helpers.mjs';
import * as F from './fabriques.mjs';

await env();
const CIB = { ageMin: 18, ageMax: 45, genre: 'femmes', placements: ['facebook', 'instagram'] };
const CRIT_KO = { budget: { ok: false, crm: 5000, plateforme: 6000, ecart: 1000 }, dates: { ok: true }, ciblage: { ok: true, ecarts: [] } };
const CRIT_OK = { budget: { ok: true }, dates: { ok: true }, ciblage: { ok: true, ecarts: [] } };
let n = 0;
async function sponsor(type = 'operation') {
  const cid = nid('cli'); await seed(`clients/${cid}`, F.client(U.admin));
  const sid = nid(type === 'operation' ? 'ope' : 'so');
  if (type === 'operation') await seed(`operations/${sid}`, F.operationLancee(U.admin, { clientId: cid }));
  else {
    await seed(`sponsorsOuverts/${sid}`, {
      clientId: cid, clientNom: 'Client SO', plateforme: 'meta', comptePubId: null, executePar: 'douaa', enregistrePar: U.admin, debut: TODAY, fin: null,
      statut: 'actif', paliers: [{ du: TODAY, budgetUsdCents: 1000, tauxVente: 357, parUid: U.admin, le: NOW }], tauxAchat: 255, note: '', arreteLe: null,
      arreteJour: null, arreteParUid: null, recapOperationId: null, recap: null, clotureLe: null, clotureParUid: null, source: 'app',
      createdAt: NOW, createdBy: U.admin, updatedAt: NOW, updatedBy: U.admin,
    });
  }
  // Budget et date de début : ceux du sponsor (les règles les comparent).
  const sp = type === 'operation' ? { budget: 5000, debut: F.operationLancee(U.admin).jourExecution } : { budget: 1000, debut: TODAY };
  return { cid, sid, type, ...sp };
}
const demande = (s, uid, over = {}) => Object.fromEntries(Object.entries({
  sponsorId: s.sid, type: s.type, clientId: s.cid, clientNom: 'Client Test', plateforme: 'meta', compteId: 'act_1', pageId: 'facebook:p1',
  budgetCrmUsdCents: s.budget, dateDebut: s.debut, dateFin: null, ciblageAttendu: CIB, etat: 'en_attente', demandePar: uid, demandeLe: Date.now(), source: 'crm', controleur: 'assistant', executant: uid, ...over,
}).filter(([, v]) => v !== undefined));
const chemin = (sid, k = 1) => `demandesVerification/${k === 1 ? `ver_${sid}` : `ver_${sid}_${k}`}`;
const sansCle = (o, ...ks) => { const x = { ...o }; for (const k of ks) delete x[k]; return x; };
const verdict = (d, uid, over = {}) => ({ ...d, etat: 'ecart', verifieLe: Date.now(), verifiePar: uid, criteres: CRIT_KO, verdict: 'a_corriger', ...over });
const patchVerdict = (uid, over = {}) => ({ etat: 'ecart', verifieLe: Date.now(), verifiePar: uid, criteres: CRIT_KO, verdict: 'a_corriger', ...over });

// ---------------------------------------------------------------- création
test('création : équipe et admin actifs, pour un sponsoring et pour un sponsor ouvert ; id ver_{sponsorId}', async () => {
  for (const type of ['operation', 'sponsorOuvert']) for (const uid of [U.douaa, U.admin]) {
    const s = await sponsor(type);
    await ok(creer(uid, chemin(s.sid), demande(s, uid)));
  }
  const s = await sponsor();
  await ok(creer(U.ryma, chemin(s.sid), demande(s, U.ryma, { compteId: undefined, pageId: undefined, plateforme: 'tiktok' })));
});
test('création refusée : assistant, anonyme, sans profil, comptes désactivés', async () => {
  const s = await sponsor();
  for (const r of ROLES.filter((x) => !['equipe', 'admin'].includes(x))) await ko(creer(ROLE_UID[r], chemin(s.sid), demande(s, ROLE_UID[r])));
});
test('création refusée : demandePar d\'un autre, état ≠ en_attente, champs de réponse présents, champ inconnu, champ manquant', async () => {
  const s = await sponsor();
  await ko(creer(U.douaa, chemin(s.sid), demande(s, U.ryma)));
  for (const etat of ['en_cours', 'verifie', 'ecart']) await ko(creer(U.douaa, chemin(s.sid), demande(s, U.douaa, { etat })));
  for (const extra of [{ verdict: 'ok' }, { verifiePar: U.douaa }, { verifieLe: Date.now() }, { criteres: CRIT_OK }, { note: 'x' }, { priseEnChargeLe: Date.now() }, { inconnu: 1 }]) {
    await ko(creer(U.douaa, chemin(s.sid), demande(s, U.douaa, extra)));
  }
  for (const k of ['sponsorId', 'type', 'clientId', 'clientNom', 'plateforme', 'dateDebut', 'dateFin', 'ciblageAttendu', 'etat', 'demandePar', 'demandeLe', 'source', 'controleur', 'executant']) {
    await ko(creer(U.douaa, chemin(s.sid), sansCle(demande(s, U.douaa), k)));
  }
});
test('création refusée : source ≠ crm, type/plateforme inconnus, dates invalides, ciblage invalide ou avec note, instants, budget', async () => {
  const s = await sponsor();
  const mauvais = [{ source: 'app' }, { type: 'autre' }, { plateforme: 'autre' }, { dateDebut: '24/12/2026' }, { dateFin: 'x' }, { ciblageAttendu: { ...CIB, ageMin: 5 } },
    { ciblageAttendu: { ...CIB, note: 'n' } }, { ciblageAttendu: null }, { demandeLe: 100 }, { demandeLe: Date.now() + 3_600_000 }, { budgetCrmUsdCents: -1 }, { budgetCrmUsdCents: 1.5 },
    { clientNom: 'n'.repeat(81) }, { compteId: 'c'.repeat(65) }, { pageId: 'p'.repeat(81) }];
  for (const m of mauvais) await ko(creer(U.douaa, chemin(s.sid), demande(s, U.douaa, m)));
});
test('création refusée : sponsor inexistant, mauvais client, mauvais type, id sans rapport avec le sponsor', async () => {
  const s = await sponsor();
  await ko(creer(U.douaa, chemin('ope_fantome'), demande({ ...s, sid: 'ope_fantome' }, U.douaa)));
  await ko(creer(U.douaa, chemin(s.sid), demande(s, U.douaa, { clientId: 'autre_client' })));
  await ko(creer(U.douaa, chemin(s.sid), demande(s, U.douaa, { type: 'sponsorOuvert' })));         // c'est une opération
  await ko(creer(U.douaa, `demandesVerification/libre_${nid('x')}`, demande(s, U.douaa)));
  await ko(creer(U.douaa, `demandesVerification/ver_${s.sid}_1`, demande(s, U.douaa)));
});
test('anti-doublon : la demande ACTIVE n\'est jamais écrasée ; la suivante n\'existe qu\'après un verdict, numéros consécutifs', async () => {
  const s = await sponsor();
  await ok(creer(U.douaa, chemin(s.sid), demande(s, U.douaa)));
  await ko(creer(U.douaa, chemin(s.sid), demande(s, U.douaa)));                 // écrasement = modification : refusée
  await ko(creer(U.ryma, chemin(s.sid), demande(s, U.ryma)));                   // un collègue non plus
  await ko(creer(U.douaa, chemin(s.sid, 2), demande(s, U.douaa)));             // _2 refusée tant que la 1re n'a pas de verdict
  for (const etat of ['en_cours']) { await modifier(U.assistant, chemin(s.sid), { etat, priseEnChargeLe: Date.now() }); await ko(creer(U.douaa, chemin(s.sid, 2), demande(s, U.douaa))); }
  await ok(modifier(U.assistant, chemin(s.sid), patchVerdict(U.assistant, { etat: 'verifie', verdict: 'ok', criteres: CRIT_OK })));
  await ko(creer(U.douaa, chemin(s.sid, 3), demande(s, U.douaa)));             // numéro sauté
  await ok(creer(U.douaa, chemin(s.sid, 2), demande(s, U.douaa)));             // après verdict : OK
  await ko(creer(U.douaa, chemin(s.sid, 3), demande(s, U.douaa)));             // _2 est active
  await ok(modifier(U.assistant, chemin(s.sid, 2), patchVerdict(U.assistant, { etat: 'verifie', verdict: 'ok', criteres: CRIT_OK })));
  await ok(creer(U.admin, chemin(s.sid, 3), demande(s, U.admin)));             // l'admin aussi, quand le 2e est jugé
  await ko(creer(U.douaa, `demandesVerification/ver_${s.sid}_x`, demande(s, U.douaa)));
});

test('D58 : controleur et executant obligatoires (sans eux l\'entrée échappait au contrôle) ; "assistant" ou uid humain ≠ exécutant', async () => {
  const s = await sponsor();
  await ok(creer(U.douaa, chemin(s.sid), demande(s, U.douaa)));                                          // création automatique
  const s2 = await sponsor();
  await ko(creer(U.douaa, chemin(s2.sid), demande(s2, U.douaa, { controleur: undefined, executant: undefined })));
  await ko(creer(U.douaa, chemin(s2.sid), demande(s2, U.douaa, { controleur: undefined })));
  await ko(creer(U.douaa, chemin(s2.sid), demande(s2, U.douaa, { executant: undefined })));
  await ok(creer(U.douaa, chemin(s2.sid), demande(s2, U.douaa, { controleur: U.ryma })));                // humain ≠ exécutant
  const s5 = await sponsor();
  await ok(creer(U.admin, chemin(s5.sid), demande(s5, U.admin)));
});
test('D58 : contrôleur humain = exécutant refusé ; champs vides, trop longs ou non texte refusés', async () => {
  const s = await sponsor();
  await ko(creer(U.douaa, chemin(s.sid), demande(s, U.douaa, { controleur: U.douaa, executant: U.douaa })));
  for (const m of [{ controleur: '' }, { executant: '' }, { controleur: 'c'.repeat(129) }, { executant: 'e'.repeat(129) }, { controleur: 5 }, { executant: 5 }, { controleur: null }]) {
    await ko(creer(U.douaa, chemin(s.sid), demande(s, U.douaa, m)));
  }
});
test('D58 : controleur / executant ne se modifient jamais après coup (champs figés pour l\'assistante aussi)', async () => {
  const s = await sponsor();
  const p = chemin(s.sid);
  await seed(p, demande(s, U.douaa, { controleur: 'assistant', executant: U.douaa }));
  await ko(modifier(U.assistant, p, patchVerdict(U.assistant, { controleur: U.assistant })));
  await ko(modifier(U.douaa, p, { controleur: 'autre' }));
  await ok(modifier(U.assistant, p, patchVerdict(U.assistant)));
});

// ---------------------------------------------------------------- mise à jour
// Entrées d'avant le lot 7 (sans contrôleur) : la réponse D57 reste celle testée ci-dessous.
async function active(uid = U.douaa) { const s = await sponsor(); const d = demande(s, uid, { controleur: undefined, executant: undefined }); await seed(chemin(s.sid), d); return { s, d, p: chemin(s.sid) }; }

test('mise à jour : seul le compte assistant actif répond ; employé, admin, désactivé, anonyme : refusé', async () => {
  const { p } = await active();
  for (const r of ROLES.filter((x) => x !== 'assistant')) {
    await ko(modifier(ROLE_UID[r], p, patchVerdict(ROLE_UID[r])));
    await ko(modifier(ROLE_UID[r], p, { etat: 'en_cours', priseEnChargeLe: Date.now() }));
  }
  await ok(modifier(U.assistant, p, patchVerdict(U.assistant)));
});
test('mise à jour : en_attente → en_cours (priseEnChargeLe) → en_attente (abandon) → en_cours → verdict', async () => {
  const { p } = await active();
  await ko(modifier(U.assistant, p, { etat: 'en_cours' }));                                        // priseEnChargeLe obligatoire
  await ko(modifier(U.assistant, p, { etat: 'en_cours', priseEnChargeLe: 5 }));
  await ok(modifier(U.assistant, p, { etat: 'en_cours', priseEnChargeLe: Date.now() }));
  await ko(modifier(U.assistant, p, { etat: 'en_cours', priseEnChargeLe: Date.now() }));            // en_cours → en_cours : refusé
  await ok(modifier(U.assistant, p, { etat: 'en_attente' }));
  await ok(modifier(U.assistant, p, { etat: 'en_cours', priseEnChargeLe: Date.now() }));
  await ok(modifier(U.assistant, p, patchVerdict(U.assistant, { etat: 'verifie', verdict: 'ok', criteres: CRIT_OK, note: 'Conforme.' })));
});
test('mise à jour : verdict direct depuis en_attente accepté ; verdict définitif (ni retour, ni changement de verdict)', async () => {
  const { p } = await active();
  await ok(modifier(U.assistant, p, patchVerdict(U.assistant)));
  await ko(modifier(U.assistant, p, { etat: 'en_attente' }));
  await ko(modifier(U.assistant, p, { etat: 'en_cours', priseEnChargeLe: Date.now() }));
  await ko(modifier(U.assistant, p, patchVerdict(U.assistant, { etat: 'verifie', verdict: 'ok', criteres: CRIT_OK })));
  await ko(modifier(U.assistant, p, { note: 'tard' }));
});
test('mise à jour : verdict cohérent — ok ⇔ verifie ⇔ 3 critères ok ; verifiePar = auth.uid ; instants ; note ≤ 500', async () => {
  const mauvais = [
    { etat: 'verifie', verdict: 'a_corriger', criteres: CRIT_OK }, { etat: 'ecart', verdict: 'ok', criteres: CRIT_KO },
    { etat: 'verifie', verdict: 'ok', criteres: CRIT_KO }, { etat: 'ecart', verdict: 'a_corriger', criteres: CRIT_OK },
    { verifiePar: U.admin }, { verifieLe: 5 }, { verifieLe: Date.now() + 3_600_000 }, { note: 'n'.repeat(501) }, { verdict: 'peut-etre' },
    { criteres: { budget: { ok: false }, dates: { ok: true } } }, { criteres: { ...CRIT_KO, extra: { ok: true } } },
    { criteres: { budget: { ok: 'non' }, dates: { ok: true }, ciblage: { ok: true } } },
    { criteres: { ...CRIT_KO, ciblage: { ok: true, ecarts: new Array(11).fill('x') } } }, { criteres: 'texte' },
  ];
  for (const m of mauvais) { const { p } = await active(); await ko(modifier(U.assistant, p, patchVerdict(U.assistant, m)), JSON.stringify(m)); }
  const { p } = await active();
  await ok(modifier(U.assistant, p, patchVerdict(U.assistant, { note: 'n'.repeat(500) })));
});
test('mise à jour : l\'assistante ne modifie QUE les champs de réponse (identité, demandePar, ciblage, dates, budget figés)', async () => {
  for (const extra of [{ clientId: 'x' }, { sponsorId: 'x' }, { demandePar: U.assistant }, { demandeLe: 1 }, { ciblageAttendu: { ...CIB, genre: 'tous' } }, { dateDebut: '2020-01-01' },
    { budgetCrmUsdCents: 1 }, { etat: 'ecart', source: 'app' }, { plateforme: 'tiktok' }, { type: 'sponsorOuvert' }]) {
    const { p } = await active();
    await ko(modifier(U.assistant, p, patchVerdict(U.assistant, extra)), JSON.stringify(extra));
  }
});
test('suppression : jamais, pour personne', async () => {
  const { p } = await active();
  for (const r of ROLES) await ko(supprimer(ROLE_UID[r], p));
});

// ---------------------------------------------------------------- lecture
test('lecture : l\'auteur, l\'admin et l\'assistante ; un collègue de l\'équipe ne lit PAS la demande d\'un autre', async () => {
  const { p } = await active(U.douaa);
  await ok(lire(U.douaa, p));
  await ok(lire(U.admin, p));
  await ok(lire(U.assistant, p));
  await ko(lire(U.ryma, p));
  for (const r of ['anonyme', 'sansProfil', 'inactif', 'adminInactif', 'assistantInactif']) await ko(lire(ROLE_UID[r], p));
});
test('lecture en liste : équipe = seulement les siennes (requête filtrée), admin et assistante = tout, requête non filtrée refusée à l\'équipe', async () => {
  const s = await sponsor();
  await seed(chemin(s.sid), demande(s, U.douaa));
  const col = async (uid) => collection(await db(uid), 'demandesVerification');
  await ok(getDocs(query(await col(U.douaa), where('demandePar', '==', U.douaa))));
  await ok(getDocs(query(await col(U.douaa), where('sponsorId', '==', s.sid), where('demandePar', '==', U.douaa))));
  await ko(getDocs(query(await col(U.douaa), where('demandePar', '==', U.ryma))));
  await ko(getDocs(query(await col(U.douaa))));
  await ko(getDocs(query(await col(U.douaa), where('sponsorId', '==', s.sid))));
  await ok(getDocs(query(await col(U.admin))));
  await ok(getDocs(query(await col(U.assistant))));
  await ok(getDocs(query(await col(U.admin), where('sponsorId', '==', s.sid))));
  for (const r of ['anonyme', 'sansProfil', 'inactif', 'adminInactif', 'assistantInactif']) await ko(getDocs(query(await col(ROLE_UID[r]))));
  void n;
});
