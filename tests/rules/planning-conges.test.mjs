// Congés affichés au planning : copie sans type ni note. L'équipe lit, le dirigeant seul écrit.
import { test } from 'node:test';
import { serverTimestamp } from 'firebase/firestore';
import { env, U, ROLES, ROLE_UID, ok, ko, seed, creer, lire, supprimer } from './helpers.mjs';

await env();
const doc = (uid, over = {}) => ({ employeId: 'douaa', du: '2027-01-04', au: '2027-01-06', majLe: serverTimestamp(), majPar: uid, ...over });

for (const role of ROLES) {
  test(`écrire un congé affiché par ${role}`, async () => {
    await (role === 'admin' ? ok : ko)(creer(ROLE_UID[role], 'planningConges/c1', doc(ROLE_UID[role])));
  });
}
test('ni type ni note ; dates valides ; l’équipe lit, le dirigeant retire', async () => {
  for (const over of [{ type: 'maladie' }, { note: 'x' }, { au: '2027-01-03' }, { du: 'demain' }]) await ko(creer(U.admin, 'planningConges/c2', doc(U.admin, over)));
  await seed('planningConges/c3', { employeId: 'douaa', du: '2027-01-04', au: '2027-01-04' });
  await ok(lire(U.douaa, 'planningConges/c3'));
  await ko(supprimer(U.douaa, 'planningConges/c3'));
  await ok(supprimer(U.admin, 'planningConges/c3'));
});
