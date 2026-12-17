// users/{uid} : auto-promotion, changement de rôle, champs, langue.
import { test } from 'node:test';
import { env, U, nid, seed, maj, ok, ko, creer, modifier, supprimer, profil, sans, deleteField } from './helpers.mjs';
import { userDoc } from './fabriques.mjs';

await env();

test('sans profil : créer son propre profil admin est refusé (auto-promotion)', async () => {
  await ko(creer(U.sansProfil, `users/${U.sansProfil}`, userDoc(U.sansProfil, { role: 'admin' })));
});
test('sans profil : créer son propre profil équipe est refusé', async () => {
  await ko(creer(U.sansProfil, `users/${U.sansProfil}`, userDoc(U.sansProfil)));
});
test('équipe : se promouvoir admin par update partiel est refusé', async () => {
  await ko(modifier(U.douaa, `users/${U.douaa}`, { role: 'admin', ...maj(U.douaa) }));
});
test('équipe : changer son membre est refusé', async () => {
  await ko(modifier(U.douaa, `users/${U.douaa}`, { membre: 'ryma', ...maj(U.douaa) }));
});
test('équipe : se réactiver / changer son nom est refusé', async () => {
  await ko(modifier(U.douaa, `users/${U.douaa}`, { nom: 'Chef', ...maj(U.douaa) }));
});
test('équipe : changer le rôle d\'un autre est refusé', async () => {
  await ko(modifier(U.douaa, `users/${U.ryma}`, { role: 'admin', ...maj(U.douaa) }));
});
test('équipe : créer un autre utilisateur est refusé', async () => {
  await ko(creer(U.douaa, `users/${nid('u')}`, userDoc(U.douaa)));
});
test('équipe : supprimer un utilisateur est refusé', async () => {
  const id = nid('u'); await seed(`users/${id}`, userDoc(U.admin));
  await ko(supprimer(U.douaa, `users/${id}`));
});
test('soi : changer sa langue est autorisé', async () => {
  const id = nid('u_lang'); await seed(`users/${id}`, userDoc(U.admin, { membre: null }));
  // le profil vient d'être créé : on agit en son nom
  await ok(modifier(id, `users/${id}`, { langue: 'ar', ...maj(id) }));
});
test('soi : langue hors liste refusée', async () => {
  await ko(modifier(U.ryma, `users/${U.ryma}`, { langue: 'en', ...maj(U.ryma) }));
});
test('soi : langue + rôle dans le même update refusé (escalade par update partiel)', async () => {
  await ko(modifier(U.ryma, `users/${U.ryma}`, { langue: 'ar', role: 'admin', ...maj(U.ryma) }));
});
test('soi : updatedBy falsifié refusé', async () => {
  await ko(modifier(U.ryma, `users/${U.ryma}`, { langue: 'ar', updatedAt: Date.now(), updatedBy: U.admin }));
});
test('profil désactivé : changer sa langue est refusé', async () => {
  await ko(modifier(U.inactif, `users/${U.inactif}`, { langue: 'ar', ...maj(U.inactif) }));
});
test('profil désactivé : se réactiver est refusé', async () => {
  await ko(modifier(U.inactif, `users/${U.inactif}`, { actif: true, ...maj(U.inactif) }));
});
test('admin désactivé : créer un utilisateur est refusé', async () => {
  await ko(creer(U.adminInactif, `users/${nid('u')}`, userDoc(U.adminInactif, { role: 'admin' })));
});

test('admin : créer un compte équipe valide est autorisé', async () => {
  await ok(creer(U.admin, `users/${nid('u')}`, userDoc(U.admin)));
});
test('admin : créer un autre admin est autorisé', async () => {
  await ok(creer(U.admin, `users/${nid('u')}`, userDoc(U.admin, { role: 'admin', membre: null })));
});
for (const [nom, data] of [
  ['rôle inconnu', userDoc(U.admin, { role: 'superadmin' })],
  ['membre hors liste', userDoc(U.admin, { membre: 'inconnu' })],
  ['langue manquante', sans(userDoc(U.admin), 'langue')],
  ['champ en trop', userDoc(U.admin, { estProprietaire: true })],
  ['actif non booléen', userDoc(U.admin, { actif: 'oui' })],
  ['nom vide', userDoc(U.admin, { nom: '' })],
  ['createdBy ≠ auth.uid', userDoc(U.admin, { createdBy: U.douaa })],
]) {
  test(`admin : création refusée (${nom})`, async () => {
    await ko(creer(U.admin, `users/${nid('u')}`, data));
  });
}
test('admin : changer le rôle d\'un autre est autorisé', async () => {
  const id = nid('u'); await seed(`users/${id}`, userDoc(U.admin));
  await ok(modifier(U.admin, `users/${id}`, { role: 'admin', ...maj(U.admin) }));
});
test('admin : désactiver un autre est autorisé', async () => {
  const id = nid('u'); await seed(`users/${id}`, userDoc(U.admin));
  await ok(modifier(U.admin, `users/${id}`, { actif: false, ...maj(U.admin) }));
});
test('admin : modification qui retire un champ requis refusée', async () => {
  const id = nid('u'); await seed(`users/${id}`, userDoc(U.admin));
  await ko(modifier(U.admin, `users/${id}`, { langue: deleteField(), ...maj(U.admin) }));
});
test('admin : se rétrograder lui-même est refusé', async () => {
  await ko(modifier(U.admin, `users/${U.admin}`, { role: 'equipe', ...maj(U.admin) }));
});
test('admin : se désactiver lui-même est refusé', async () => {
  await ko(modifier(U.admin, `users/${U.admin}`, { actif: false, ...maj(U.admin) }));
});
test('admin : changer son propre e-mail est refusé', async () => {
  await ko(modifier(U.admin, `users/${U.admin}`, { email: 'autre@x.dz', ...maj(U.admin) }));
});
test('admin : changer son propre nom est autorisé', async () => {
  await ok(modifier(U.admin, `users/${U.admin}`, { nom: 'Hichem', ...maj(U.admin) }));
});
test('admin : supprimer son propre profil est refusé', async () => {
  await ko(supprimer(U.admin, `users/${U.admin}`));
});
test('admin : écraser son propre profil (set) sans changer rôle/actif est autorisé', async () => {
  await ok(creer(U.admin, `users/${U.admin}`, profil(U.admin, { nom: 'Dirigeant', updatedBy: U.admin })));
});
