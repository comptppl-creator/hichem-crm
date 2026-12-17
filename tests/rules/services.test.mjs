// services/{jour}_{membre} : rapport de fin de service et passation.
import { test } from 'node:test';
import { env, U, seed, maj, ok, ko, creer, modifier, NOW } from './helpers.mjs';
import { service } from './fabriques.mjs';

await env();
let n = 0;
const jour = () => new Date(Date.UTC(2028, 0, 1) + (n++) * 86_400_000).toISOString().slice(0, 10);
const nouveau = (uid, membre, over = {}) => { const d = service(uid, membre, { jour: jour(), ...over }); return [`services/${d.jour}_${d.membre}`, d]; };
const existant = async (uid, membre, over = {}) => { const [p, d] = nouveau(uid, membre, over); await seed(p, d); return p; };
const confirmer = (uid) => ({ 'passation.confirmeeLe': Date.now(), 'passation.confirmeeParUid': uid, ...maj(uid) });

test('création : Douaa envoie son propre rapport : autorisé', async () => {
  const [p, d] = nouveau(U.douaa, 'douaa'); await ok(creer(U.douaa, p, d));
});
test('création : compte partagé pour Wissem : autorisé', async () => {
  const [p, d] = nouveau(U.partage, 'wissem'); await ok(creer(U.partage, p, d));
});
test('création : Douaa envoie le rapport de Ryma : refusé', async () => {
  const [p, d] = nouveau(U.douaa, 'ryma'); await ko(creer(U.douaa, p, d));
});
test('création : id ≠ jour_membre : refusé', async () => {
  const [, d] = nouveau(U.douaa, 'douaa'); await ko(creer(U.douaa, `services/${d.jour}_autre`, d));
});
test('création : uid ≠ auth.uid : refusé', async () => {
  const [p, d] = nouveau(U.douaa, 'douaa', { uid: U.ryma }); await ko(creer(U.douaa, p, d));
});
test('création : ecartTraite = true : refusé', async () => {
  const [p, d] = nouveau(U.douaa, 'douaa', { ecartTraite: true }); await ko(creer(U.douaa, p, d));
});
test('création : membre hors liste : refusé', async () => {
  const [p, d] = nouveau(U.partage, 'bob'); await ko(creer(U.partage, p, d));
});
test('création : passation déjà confirmée (par soi) : refusé', async () => {
  const [p, d] = nouveau(U.douaa, 'douaa');
  d.passation = { ...d.passation, confirmeeLe: NOW, confirmeeParUid: U.douaa };
  await ko(creer(U.douaa, p, d));
});
test('création : compte rendu > 2000 caractères : refusé', async () => {
  const [p, d] = nouveau(U.douaa, 'douaa', { compteRendu: 'x'.repeat(2001) }); await ko(creer(U.douaa, p, d));
});

test('auteur : complète son compte rendu : autorisé', async () => {
  const p = await existant(U.douaa, 'douaa');
  await ok(modifier(U.douaa, p, { compteRendu: 'Complété', ...maj(U.douaa) }));
});
test('auteur : marque lui-même l\'écart traité : refusé', async () => {
  const p = await existant(U.douaa, 'douaa');
  await ko(modifier(U.douaa, p, { ecartTraite: true, ...maj(U.douaa) }));
});
test('auteur : confirme lui-même sa passation : refusé', async () => {
  const p = await existant(U.douaa, 'douaa');
  await ko(modifier(U.douaa, p, confirmer(U.douaa)));
});
test('auteur : change de membre / de jour / d\'uid : refusé', async () => {
  const p = await existant(U.douaa, 'douaa');
  await ko(modifier(U.douaa, p, { membre: 'ryma', ...maj(U.douaa) }));
  await ko(modifier(U.douaa, p, { jour: '2030-01-01', ...maj(U.douaa) }));
  await ko(modifier(U.douaa, p, { uid: U.ryma, ...maj(U.douaa) }));
});

test('passation : Ryma (destinataire) confirme : autorisé', async () => {
  const p = await existant(U.douaa, 'douaa');
  await ok(modifier(U.ryma, p, confirmer(U.ryma)));
});
test('passation : confirmation au nom d\'un autre uid : refusée', async () => {
  const p = await existant(U.douaa, 'douaa');
  await ko(modifier(U.ryma, p, { ...confirmer(U.ryma), 'passation.confirmeeParUid': U.admin }));
});
test('passation : confirmer ET modifier les notes : refusé', async () => {
  const p = await existant(U.douaa, 'douaa');
  await ko(modifier(U.ryma, p, { ...confirmer(U.ryma), 'passation.notes': 'réécrit' }));
});
test('passation : un autre membre modifie le compte rendu : refusé', async () => {
  const p = await existant(U.douaa, 'douaa');
  await ko(modifier(U.ryma, p, { compteRendu: 'réécrit', ...maj(U.ryma) }));
});
test('passation : un membre qui n\'est pas le destinataire confirme : refusé', async () => {
  const p = await existant(U.ryma, 'ryma', { passation: { versMembre: 'wissem', faiteLe: NOW, notes: '', confirmeeLe: null, confirmeeParUid: null } });
  await ko(modifier(U.douaa, p, confirmer(U.douaa)));
});
test('passation : compte partagé confirme : autorisé ; reconfirmer ensuite : refusé', async () => {
  const p = await existant(U.douaa, 'douaa');
  await ok(modifier(U.partage, p, confirmer(U.partage)));
  await ko(modifier(U.ryma, p, confirmer(U.ryma)));
});
test('passation : profil désactivé confirme : refusé', async () => {
  const p = await existant(U.douaa, 'douaa');
  await ko(modifier(U.inactif, p, confirmer(U.inactif)));
});

test('admin : marque l\'écart traité : autorisé', async () => {
  const p = await existant(U.douaa, 'douaa');
  await ok(modifier(U.admin, p, { ecartTraite: true, ...maj(U.admin) }));
});
test('admin : changer le membre d\'un rapport : refusé', async () => {
  const p = await existant(U.douaa, 'douaa');
  await ko(modifier(U.admin, p, { membre: 'ryma', ...maj(U.admin) }));
});
