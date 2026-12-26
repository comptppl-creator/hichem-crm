// Horaires et repos par personne : le dirigeant seul écrit ; l'équipe et l'assistant lisent.
import { test } from 'node:test';
import { serverTimestamp } from 'firebase/firestore';
import { env, U, ROLES, ROLE_UID, ok, ko, seed, creer, lire, supprimer } from './helpers.mjs';

await env();
const DU = '2026-12-27';
const doc = (uid, over = {}) => ({ du: DU, personnes: { [U.douaa]: { horaire: 'jour', vendredi: true, samedi: 'jamais', samediRef: '' } }, majLe: serverTimestamp(), majPar: uid, ...over });

for (const role of ROLES) {
  test(`écrire les repos par ${role} : ${role === 'admin' ? 'autorisé' : 'refusé'}`, async () => {
    await (role === 'admin' ? ok : ko)(creer(ROLE_UID[role], `planningHoraires/${DU}`, doc(ROLE_UID[role])));
  });
}
test('forme exacte, et l’équipe lit sans pouvoir supprimer', async () => {
  for (const over of [{ du: '2027-01-03' }, { x: 1 }, { personnes: 'x' }]) await ko(creer(U.admin, `planningHoraires/${DU}`, doc(U.admin, over)));
  await seed(`planningHoraires/${DU}`, { du: DU, personnes: {} });
  await ok(lire(U.douaa, `planningHoraires/${DU}`));
  await ko(supprimer(U.admin, `planningHoraires/${DU}`));
});
