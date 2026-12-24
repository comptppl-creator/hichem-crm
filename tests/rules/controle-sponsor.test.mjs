// Règles du contrôle 100 % (lot 7) sur demandesVerification avec `controleur` : contrôleur ≠ exécutant, 5 points, correction et
// revérification, assistante, réaffectation par l'admin. Les demandes sans `controleur` restent celles de D57 (verification.test.mjs).
import { test } from 'node:test';
import { env, U, ok, ko, seed, modifier, lire, nid, creer, NOW, TODAY } from './helpers.mjs';
import { preparerAction, POINTS } from '../../src/core/controle-sponsor.js';

await env();
const OK = Object.fromEntries(POINTS.map((p) => [p, { ok: true }]));
const KO = { ...OK, budget: { ok: false } };

async function posee(controleur = U.ryma, over = {}) {
  const sid = nid('ope');
  const chemin = `demandesVerification/ver_${sid}`;
  const doc = {
    sponsorId: sid, type: 'operation', clientId: 'cli_1', clientNom: 'Client Test', plateforme: 'meta', dateDebut: TODAY, dateFin: null,
    ciblageAttendu: { ageMin: 18, ageMax: 45, genre: 'tous', placements: ['facebook'] }, etat: 'en_attente', demandePar: U.douaa,
    demandeLe: NOW, source: 'crm', executant: U.douaa, controleur, ...over,
  };
  await seed(chemin, doc);
  return { chemin, doc };
}
async function agir(c, uid, action, o = {}) {
  const role = uid === U.assistant ? 'assistant' : 'equipe';
  const patch = preparerAction(c.doc, { action, uid, role, now: Date.now(), ...o });
  await modifier(uid, c.chemin, patch);
  c.doc = { ...c.doc, ...patch };
}
const verdict = (uid, etat, criteres, note = '') => ({ etat, verdict: etat === 'ecart' ? 'a_corriger' : 'ok', criteres, note, verifieLe: Date.now(), verifiePar: uid });

test('parcours complet par un collègue jusqu’à « validé après correction »', async () => {
  const c = await posee();
  await ok(agir(c, U.ryma, 'prendre'));
  await ok(agir(c, U.ryma, 'juger', { criteres: KO, note: 'budget différent' }));
  await ok(agir(c, U.ryma, 'demander_correction', { note: 'à remettre' }));
  await ok(agir(c, U.douaa, 'signaler_corrige'));
  await ok(agir(c, U.ryma, 'juger', { criteres: OK }));
  await ko(modifier(U.ryma, c.chemin, { etat: 'en_cours', priseEnChargeLe: Date.now() }));
});

test('l’assistante contrôle avec les 5 points, et sa réponse D57 à 3 critères reste acceptée', async () => {
  const c = await posee('assistant');
  await ok(agir(c, U.assistant, 'juger', { criteres: OK }));
  const d = await posee('assistant');
  const trois = { budget: { ok: true }, dates: { ok: true }, ciblage: { ok: true } };
  await ok(modifier(U.assistant, d.chemin, { etat: 'verifie', verdict: 'ok', criteres: trois, note: '', verifieLe: Date.now(), verifiePar: U.assistant }));
});

test('l’exécutant ne contrôle jamais, même désigné ; un autre compte non plus', async () => {
  const soi = await posee(U.douaa);
  await ko(modifier(U.douaa, soi.chemin, verdict(U.douaa, 'verifie', OK)));
  const admin = await posee(U.admin, { executant: U.admin });
  await ko(modifier(U.admin, admin.chemin, verdict(U.admin, 'verifie', OK)));
  const c = await posee();
  await ko(modifier(U.admin, c.chemin, verdict(U.admin, 'verifie', OK)));
  await ko(modifier(U.assistant, c.chemin, { etat: 'en_cours', priseEnChargeLe: Date.now() }));
});

test('refus : verdict incohérent, note absente, champ figé, saut d’état, compte désactivé', async () => {
  const c = await posee();
  await ko(modifier(U.ryma, c.chemin, verdict(U.ryma, 'verifie', KO, 'x')));
  await ko(modifier(U.ryma, c.chemin, verdict(U.ryma, 'ecart', KO)));
  await ko(modifier(U.ryma, c.chemin, verdict(U.ryma, 'ecart', OK, 'x')));
  await ko(modifier(U.ryma, c.chemin, verdict(U.ryma, 'valide_apres_correction', OK)));
  await ko(modifier(U.ryma, c.chemin, { ...verdict(U.ryma, 'verifie', OK), executant: U.ryma }));
  await ko(modifier(U.ryma, c.chemin, { etat: 'a_reverifier', corrigeLe: Date.now() }));
  const inactif = await posee(U.inactif);
  await ko(modifier(U.inactif, inactif.chemin, verdict(U.inactif, 'verifie', OK)));
});

test('demande sans contrôleur : un collègue ne peut rien écrire', async () => {
  const c = await posee(U.ryma, { controleur: 'x' });
  const { controleur, executant, ...d57 } = c.doc;
  await seed(c.chemin, d57);
  await ko(modifier(U.ryma, c.chemin, { etat: 'en_cours', priseEnChargeLe: Date.now() }));
});

test('réaffectation par l’admin : jamais à l’exécutant, jamais après un état final', async () => {
  const c = await posee();
  await ko(modifier(U.ryma, c.chemin, { controleur: 'assistant' }));
  await ko(modifier(U.admin, c.chemin, { controleur: U.douaa }));
  await ko(modifier(U.admin, c.chemin, { controleur: 'u_fantome' }));
  await ok(modifier(U.admin, c.chemin, { controleur: 'assistant' }));
  const fini = await posee(U.ryma, { etat: 'verifie' });
  await ko(modifier(U.admin, fini.chemin, { controleur: 'assistant' }));
});

test('lecture : le contrôleur désigné lit l’entrée, pas un autre collègue', async () => {
  const c = await posee();
  await ok(lire(U.ryma, c.chemin));
  await ko(lire(U.partage, c.chemin));
});

test('création : exécutant = auteur ; contrôleur humain existant, jamais celui qui a saisi ou lancé le sponsor', async () => {
  const sid = nid('ope');
  await seed(`operations/${sid}`, { clientId: 'cli_1', enregistrePar: U.douaa, createdBy: U.douaa, executePar: null });
  const d = (executant, controleur) => ({
    sponsorId: sid, type: 'operation', clientId: 'cli_1', clientNom: 'Client Test', plateforme: 'meta', dateDebut: TODAY, dateFin: null,
    ciblageAttendu: { ageMin: 18, ageMax: 45, genre: 'tous', placements: ['facebook'] }, etat: 'en_attente', demandePar: U.ryma,
    demandeLe: Date.now(), source: 'crm', executant, controleur,
  });
  const p = `demandesVerification/ver_${sid}`;
  await ko(creer(U.ryma, p, d(U.ryma, U.douaa)));       // le lanceur désigné contrôleur par un complice
  await ko(creer(U.ryma, p, d(U.douaa, 'assistant')));  // exécutant ≠ auteur
  await ko(creer(U.ryma, p, d(U.ryma, 'u_fantome')));
  await ko(creer(U.ryma, p, d(U.ryma, U.inactif)));
  await ok(creer(U.ryma, p, d(U.ryma, 'assistant')));
});

test('anomalie : pas de nouvelle demande ; l’admin fait corriger puis revérifie l’entrée de l’assistante', async () => {
  const c = await posee('assistant');
  await ok(agir(c, U.assistant, 'juger', { criteres: KO, note: 'budget différent' }));
  await seed(`operations/${c.doc.sponsorId}`, { clientId: 'cli_1', enregistrePar: U.douaa });
  const suivante = { ...c.doc, etat: 'en_attente', demandeLe: Date.now() };
  for (const k of ['verdict', 'criteres', 'note', 'verifieLe', 'verifiePar']) delete suivante[k];
  await ko(creer(U.douaa, `${c.chemin}_2`, suivante));
  const admin = async (action, o = {}) => {
    const patch = preparerAction(c.doc, { action, uid: U.admin, role: 'admin', now: Date.now(), ...o });
    await modifier(U.admin, c.chemin, patch);
    c.doc = { ...c.doc, ...patch };
  };
  await ok(admin('demander_correction', { note: 'à remettre' }));
  await ok(agir(c, U.douaa, 'signaler_corrige'));
  await ok(admin('juger', { criteres: OK }));
  await ok(creer(U.douaa, `${c.chemin}_2`, suivante));
});

test('création : budget et dates sont ceux du sponsor ; la revérification garde l’anomalie d’origine, sans antidatage', async () => {
  const sid = nid('ope');
  await seed(`operations/${sid}`, { clientId: 'cli_1', enregistrePar: U.douaa, budgetUsdCents: 5000, jourExecution: '2026-03-01', dureeJours: 7 });
  const d = (over) => ({
    sponsorId: sid, type: 'operation', clientId: 'cli_1', clientNom: 'Client Test', plateforme: 'meta', dateDebut: '2026-03-01', dateFin: '2026-03-07',
    ciblageAttendu: { ageMin: 18, ageMax: 45, genre: 'tous', placements: ['facebook'] }, etat: 'en_attente', demandePar: U.douaa,
    demandeLe: Date.now(), source: 'crm', executant: U.douaa, controleur: 'assistant', budgetCrmUsdCents: 5000, ...over,
  });
  const p = `demandesVerification/ver_${sid}`;
  await ko(creer(U.douaa, p, d({ budgetCrmUsdCents: 1 })));
  const sans = d(); delete sans.budgetCrmUsdCents;
  await ko(creer(U.douaa, p, sans));
  await ko(creer(U.douaa, p, d({ dateDebut: '2026-03-02' })));
  await ko(creer(U.douaa, p, d({ dateFin: '2026-03-20' })));
  await ok(creer(U.douaa, p, d({})));

  const c = await posee('assistant');
  await ko(modifier(U.assistant, c.chemin, { ...verdict(U.assistant, 'ecart', KO, 'x'), verifieLe: Date.now() - 30 * 86400000 }));   // antidaté
  await ok(agir(c, U.assistant, 'juger', { criteres: KO, note: 'budget différent' }));
  const admin = async (action, o = {}) => {
    const patch = preparerAction(c.doc, { action, uid: U.admin, role: 'admin', now: Date.now(), ...o });
    await modifier(U.admin, c.chemin, patch);
    c.doc = { ...c.doc, ...patch };
  };
  await ok(admin('demander_correction', { note: 'à remettre' }));
  await ok(agir(c, U.douaa, 'signaler_corrige'));
  await ko(modifier(U.admin, c.chemin, verdict(U.admin, 'valide_apres_correction', OK)));   // trace effacée
  await ok(admin('juger', { criteres: OK }));
  if (c.doc.anomalie.note !== 'budget différent') throw new Error('anomalie perdue');
});
