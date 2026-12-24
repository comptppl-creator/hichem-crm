// Remboursements d'avances clients (D51, §44) : admin seul, plafond = avance, append-only, annulation par écriture inverse.
import { test } from 'node:test';
import {
  env, ROLES, ROLE_UID, U, nid, seed, ok, ko, lire, creer, modifier, supprimer, sans, meta, maj, AVANT_VERROU, TODAY, db, getDocs, collection,
} from './helpers.mjs';
import * as F from './fabriques.mjs';

await env();

/** Client en avance de `avance` DA (solde −avance), créé hors règles. */
async function clientEnAvance(avance = 10000, over = {}) {
  const id = nid('cli');
  await seed(`clients/${id}`, F.client(U.admin, { soldeDzd: -avance, ...over }));
  return id;
}
const rmb = (uid, clientId, over = {}) => ({
  clientId, clientNom: 'Client Test', type: 'remboursement', date: TODAY, caisse: 'liquide', montantDzd: 4000,
  motif: 'Demande du client', annuleId: null, source: 'app', ...meta(uid), ...over,
});
const annul = (uid, clientId, annuleId, over = {}) => ({
  clientId, clientNom: 'Client Test', type: 'annulation', date: TODAY, caisse: 'liquide', montantDzd: 4000,
  motif: 'Saisi par erreur', annuleId, source: 'app', ...meta(uid), ...over,
});
const P = () => `remboursements/${nid('rmb')}`;

test('admin : remboursement valide (liquide, baridimob, motif vide, montant = toute l\'avance)', async () => {
  const c = await clientEnAvance(10000);
  await ok(creer(U.admin, P(), rmb(U.admin, c)));
  await ok(creer(U.admin, P(), rmb(U.admin, c, { caisse: 'baridimob', motif: '' })));
  await ok(creer(U.admin, P(), rmb(U.admin, c, { montantDzd: 10000 })));
});

test('plafond : jamais plus que l\'avance du client ; client qui doit de l\'argent, soldé ou inexistant refusé', async () => {
  const c = await clientEnAvance(10000);
  await ko(creer(U.admin, P(), rmb(U.admin, c, { montantDzd: 10001 })));
  const soldé = await clientEnAvance(0);
  await ko(creer(U.admin, P(), rmb(U.admin, soldé, { montantDzd: 1 })));
  const dette = await clientEnAvance(-2500);
  await ko(creer(U.admin, P(), rmb(U.admin, dette, { montantDzd: 1 })));
  await ko(creer(U.admin, P(), rmb(U.admin, 'cli_inexistant', { montantDzd: 1 })));
});

for (const [nom, over] of [
  ['usdt', { caisse: 'usdt' }], ['caisse inconnue (ccp)', { caisse: 'ccp' }], ['montant 0', { montantDzd: 0 }],
  ['montant négatif', { montantDzd: -100 }], ['montant flottant', { montantDzd: 100.5 }], ['montant texte', { montantDzd: '100' }],
  ['date avant le verrou', { date: AVANT_VERROU }], ['date mal formée', { date: '2026-1-5' }], ['motif trop long', { motif: 'x'.repeat(201) }],
  ['champ en trop', { rembourse: true }], ['import', { source: 'import' }], ['type inconnu', { type: 'avoir' }],
  ['annuleId sur un remboursement', { annuleId: 'rmb_x' }], ['createdBy ≠ auth.uid', { createdBy: U.ryma }],
]) {
  test(`admin : remboursement refusé — ${nom}`, async () => {
    const c = await clientEnAvance(10000);
    await ko(creer(U.admin, P(), rmb(U.admin, c, over)));
  });
}
test('admin : remboursement refusé — champ manquant', async () => {
  const c = await clientEnAvance(10000);
  await ko(creer(U.admin, P(), sans(rmb(U.admin, c), 'motif')));
  await ko(creer(U.admin, P(), sans(rmb(U.admin, c), 'annuleId')));
});

test('l\'équipe, l\'assistante, un compte inactif ou anonyme ne créent JAMAIS un remboursement', async () => {
  const c = await clientEnAvance(10000);
  for (const role of ROLES.filter((r) => r !== 'admin')) {
    const uid = ROLE_UID[role];
    await ko(creer(uid, P(), rmb(uid === 'anonyme' ? U.admin : uid, c)));
  }
});

test('lecture : admin et assistante seulement (l\'équipe ne voit rien)', async () => {
  const c = await clientEnAvance(10000);
  const chemin = P();
  await ok(creer(U.admin, chemin, rmb(U.admin, c)));
  await ok(lire(U.admin, chemin));
  await ok(lire(U.assistant, chemin));
  for (const role of ['anonyme', 'sansProfil', 'inactif', 'adminInactif', 'equipe']) await ko(lire(ROLE_UID[role], chemin));
  await ko(lire(U.assistantInactif, chemin));
  // une liste est refusée à l'équipe
  await ko(getDocs(collection(await db(U.douaa), 'remboursements')));
  await ok(getDocs(collection(await db(U.admin), 'remboursements')));
});

test('immuabilité : aucune modification ni suppression, admin compris', async () => {
  const c = await clientEnAvance(10000);
  const chemin = P();
  await ok(creer(U.admin, chemin, rmb(U.admin, c)));
  await ko(modifier(U.admin, chemin, { montantDzd: 1, ...maj(U.admin) }));
  await ko(modifier(U.admin, chemin, { motif: 'autre', ...maj(U.admin) }));
  await ko(modifier(U.admin, chemin, { type: 'annulation', ...maj(U.admin) }));
  await ko(supprimer(U.admin, chemin));
  await ko(modifier(U.douaa, chemin, { motif: 'x', ...maj(U.douaa) }));
  await ko(supprimer(U.douaa, chemin));
  await ko(supprimer(U.assistant, chemin));
  // recréer le même id (= écraser) est une modification : refusé
  await ko(creer(U.admin, chemin, rmb(U.admin, c, { montantDzd: 1 })));
});

test('annulation : écriture inverse valide, id imposé ann_<id>, une seule par remboursement', async () => {
  const c = await clientEnAvance(10000);
  const id = nid('rmb');
  await ok(creer(U.admin, `remboursements/${id}`, rmb(U.admin, c)));
  await ok(creer(U.admin, `remboursements/ann_${id}`, annul(U.admin, c, id)));
  // une 2ᵉ annulation du même remboursement : même id = écrasement (refusé) ; autre id refusé
  await ko(creer(U.admin, `remboursements/ann_${id}`, annul(U.admin, c, id, { motif: 'Encore' })));
  await ko(creer(U.admin, `remboursements/${nid('ann')}`, annul(U.admin, c, id)));
});

for (const [nom, over] of [
  ['motif vide', { motif: '' }], ['montant différent', { montantDzd: 3999 }], ['caisse différente', { caisse: 'baridimob' }],
  ['autre client', { clientId: 'cli_autre' }], ['annuleId null', { annuleId: null }], ['source import', { source: 'import' }],
  ['date avant le verrou', { date: AVANT_VERROU }],
]) {
  test(`annulation refusée — ${nom}`, async () => {
    const c = await clientEnAvance(10000);
    const id = nid('rmb');
    await ok(creer(U.admin, `remboursements/${id}`, rmb(U.admin, c)));
    await ko(creer(U.admin, `remboursements/ann_${id}`, annul(U.admin, c, id, over)));
  });
}
test('annulation refusée — mauvais id, original absent, annulation d\'une annulation, rôles non admin', async () => {
  const c = await clientEnAvance(10000);
  const id = nid('rmb');
  await ok(creer(U.admin, `remboursements/${id}`, rmb(U.admin, c)));
  await ko(creer(U.admin, `remboursements/${nid('x')}`, annul(U.admin, c, id)));
  await ko(creer(U.admin, 'remboursements/ann_rmb_absent', annul(U.admin, c, 'rmb_absent')));
  await ok(creer(U.admin, `remboursements/ann_${id}`, annul(U.admin, c, id)));
  await ko(creer(U.admin, `remboursements/ann_ann_${id}`, annul(U.admin, c, `ann_${id}`)));
  const id2 = nid('rmb');
  await ok(creer(U.admin, `remboursements/${id2}`, rmb(U.admin, c)));
  await ko(creer(U.douaa, `remboursements/ann_${id2}`, annul(U.douaa, c, id2)));
  await ko(creer(U.assistant, `remboursements/ann_${id2}`, annul(U.assistant, c, id2)));
});

test('une annulation n\'a pas besoin d\'avance (l\'argent est revenu) mais exige un remboursement existant', async () => {
  const c = await clientEnAvance(4000);
  const id = nid('rmb');
  await ok(creer(U.admin, `remboursements/${id}`, rmb(U.admin, c)));
  await seed(`clients/${c}`, F.client(U.admin, { soldeDzd: 0 })); // avance rendue en totalité
  await ok(creer(U.admin, `remboursements/ann_${id}`, annul(U.admin, c, id)));
});
