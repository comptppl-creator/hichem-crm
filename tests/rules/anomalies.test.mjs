// Règles anomalies (§59) : création seule par admin ou équipe, id = jour + empreinte, champs exacts et bornés, heure du serveur ;
// lecture admin + assistante ; jamais de modification ni de suppression.
import { test } from 'node:test';
import { env, U, ROLES, ROLE_UID, ok, ko, seed, creer, modifier, lire, supprimer, db, getDocs, collection, TODAY } from './helpers.mjs';
import { serverTimestamp } from 'firebase/firestore';

await env();
const chemin = (cle = 'abc12', jour = TODAY) => `anomalies/${jour}_${cle}`;
const doc = (uid, role, over = {}) => ({
  uid, role, jour: TODAY, cle: 'abc12', type: 'js', message: 'x is undefined', fichier: 'app.js', ligne: 12, pile: 'f app.js:12',
  page: 'clients', appareil: 'Chrome / Android', version: '', creeLe: serverTimestamp(), ...over,
});

test('création : un employé et l\'admin, pour eux, id = jour_empreinte', async () => {
  await ok(creer(U.douaa, chemin(), doc(U.douaa, 'equipe')));
  await ok(creer(U.admin, chemin('adm9'), doc(U.admin, 'admin', { cle: 'adm9' })));
});
test('création refusée : assistante, comptable, uid d\'un autre, rôle faux, id qui ne suit pas, champ en plus, texte trop long, heure inventée, type inconnu', async () => {
  for (const r of ROLES.filter((x) => x !== 'equipe' && x !== 'admin')) await ko(creer(ROLE_UID[r], chemin(), doc(ROLE_UID[r], r)), r);
  await ko(creer(U.douaa, chemin(), doc(U.ryma, 'equipe')));
  await ko(creer(U.douaa, chemin(), doc(U.douaa, 'admin')));
  await ko(creer(U.douaa, chemin('autre'), doc(U.douaa, 'equipe')));
  for (const m of [{ nom: 'x' }, { message: '' }, { message: 'a'.repeat(201) }, { pile: 'a'.repeat(601) }, { page: '' }, { type: 'autre' },
    { ligne: -1 }, { ligne: 1.5 }, { jour: 'hier' }, { cle: 'AB C' }, { creeLe: new Date(0) }]) {
    await ko(creer(U.douaa, chemin(), doc(U.douaa, 'equipe', m)), JSON.stringify(m));
  }
});
test('lecture : admin et assistante ; pas l\'équipe ; jamais de modification ni de suppression, pour personne', async () => {
  await seed(chemin('lu1'), { ...doc(U.douaa, 'equipe', { cle: 'lu1' }), creeLe: new Date() });
  await ok(lire(U.admin, chemin('lu1')));
  await ok(lire(U.assistant, chemin('lu1')));
  await ok(getDocs(collection(await db(U.admin), 'anomalies')));
  await ko(lire(U.douaa, chemin('lu1')));
  await ko(getDocs(collection(await db(U.douaa), 'anomalies')));
  for (const r of ROLES) {
    await ko(modifier(ROLE_UID[r], chemin('lu1'), { message: 'changé' }), r);
    await ko(supprimer(ROLE_UID[r], chemin('lu1')), r);
  }
});
