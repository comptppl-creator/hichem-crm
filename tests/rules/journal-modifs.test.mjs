// Lot 5 — entrées « valeurs » du journal : ajout seul, lecture admin, forme contrôlée.
import { test } from 'node:test';
import { serverTimestamp } from 'firebase/firestore';
import { U, ok, ko, creer, modifier, lire, supprimer, nid, seed, env, NOW } from './helpers.mjs';

await env();

const P = () => `journal/${nid('jrn')}`;
const entree = (uid, over = {}) => ({
  ts: NOW, uid, action: 'valeurs', col: 'ventes', refId: 'v1', details: { op: 'modification' },
  changements: [{ champ: 'prixDzd', avant: 1, apres: 2 }], recuLe: serverTimestamp(), ...over,
});

test('création par l’équipe et l’admin, en son propre nom seulement', async () => {
  await ok(creer(U.douaa, P(), entree(U.douaa)));
  await ok(creer(U.admin, P(), entree(U.admin)));
  await ko(creer(U.douaa, P(), entree(U.admin)));
  await ko(creer(U.assistant, P(), entree(U.assistant)));
});

test('changements : liste de 30 éléments au plus', async () => {
  await ko(creer(U.douaa, P(), entree(U.douaa, { changements: 'x' })));
  await ko(creer(U.douaa, P(), entree(U.douaa, { changements: Array.from({ length: 31 }, () => ({ champ: 'a' })) })));
});

test('ni modification, ni écrasement, ni suppression, même par l’admin', async () => {
  const p = P();
  await seed(p, entree(U.douaa));
  for (const uid of [U.admin, U.douaa]) {
    await ko(modifier(uid, p, { changements: [] }));
    await ko(creer(uid, p, entree(uid)));
    await ko(supprimer(uid, p));
  }
});

test('lecture : admin oui, équipe non', async () => {
  const p = P();
  await seed(p, entree(U.douaa));
  await ok(lire(U.admin, p));
  await ko(lire(U.douaa, p));
});
