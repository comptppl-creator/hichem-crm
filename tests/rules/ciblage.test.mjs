// Ciblage attendu (D56) : champ OPTIONNEL `ciblageAttendu` sur clients, operations et sponsorsOuverts.
// Garanti par les règles : forme (map), âges entiers 13–65 ou null, genre, placements sans doublon, note ≤ 200, rôles, autres champs
// intouchés. ageMin ≤ ageMax est garanti par l'application (core/ciblage.js), pas par les règles.
import { test } from 'node:test';
import { env, U, ROLES, ROLE_UID, ok, ko, seed, creer, modifier, nid, maj, meta, NOW, TODAY, jourDe } from './helpers.mjs';
import * as F from './fabriques.mjs';

await env();
const BON = { ageMin: 18, ageMax: 45, genre: 'femmes', placements: ['facebook', 'instagram'], note: 'zone Alger' };
const VIDE = { ageMin: null, ageMax: null, genre: 'tous', placements: [] };
const MAUVAIS = [
  { ...BON, ageMin: 12 }, { ...BON, ageMax: 66 }, { ...BON, ageMin: '18' }, { ...BON, ageMin: 20.5 }, { ...BON, genre: 'x' },
  { ...BON, placements: ['facebook', 'facebook'] }, { ...BON, placements: ['snap'] }, { ...BON, placements: 'facebook' },
  { ...BON, note: 'n'.repeat(201) }, { ...BON, inconnu: 1 }, { ageMin: 18, ageMax: 20, genre: 'tous' }, 'texte', 12, ['a'],
];
const J = (n) => jourDe(NOW + n * 86_400_000);
const so = (uid, cid) => ({
  clientId: cid, clientNom: 'Client SO', plateforme: 'meta', comptePubId: null, executePar: 'douaa', enregistrePar: uid,
  debut: J(-5), fin: null, statut: 'actif', paliers: [{ du: J(-5), budgetUsdCents: 1000, tauxVente: 357, parUid: uid, le: NOW }], tauxAchat: 255, note: '',
  arreteLe: null, arreteJour: null, arreteParUid: null, recapOperationId: null, recap: null, clotureLe: null, clotureParUid: null,
  source: 'app', ...meta(uid),
});

test('clients — ciblageAttendu valide : équipe et admin l\'écrivent (chemin léger), null accepté', async () => {
  for (const uid of [U.douaa, U.admin]) {
    const id = nid('cli'); await seed(`clients/${id}`, F.client(U.admin));
    await ok(modifier(uid, `clients/${id}`, { ciblageAttendu: BON, ...maj(uid) }));
    await ok(modifier(uid, `clients/${id}`, { ciblageAttendu: VIDE, ...maj(uid) }));
    await ok(modifier(uid, `clients/${id}`, { ciblageAttendu: null, ...maj(uid) }));
  }
});
test('clients — ciblageAttendu invalide refusé (âge hors 13–65, genre, doublon, note > 200, champ inconnu, non-map)', async () => {
  const id = nid('cli'); await seed(`clients/${id}`, F.client(U.admin));
  for (const c of MAUVAIS) await ko(modifier(U.douaa, `clients/${id}`, { ciblageAttendu: c, ...maj(U.douaa) }));
});
test('clients — ciblageAttendu : refusé pour assistant, comptes désactivés, anonyme, sans profil ; jamais à la création (chemin léger seulement)', async () => {
  const id = nid('cli'); await seed(`clients/${id}`, F.client(U.admin));
  for (const r of ROLES.filter((x) => !['equipe', 'admin'].includes(x))) {
    await ko(modifier(ROLE_UID[r], `clients/${id}`, { ciblageAttendu: BON, ...maj(ROLE_UID[r]) }));
  }
  // Budget d'expressions : le ciblage se pose APRÈS la création, par le chemin léger (comme `pages`)
  await ko(creer(U.douaa, `clients/${nid('cli')}`, F.client(U.douaa, { ciblageAttendu: BON })));
  await ok(modifier(U.douaa, `clients/${id}`, { ciblageAttendu: BON, ...maj(U.douaa) }));
});
test('clients — ciblageAttendu : interdit sur le chemin complet ; solde d\'ouverture réservé à l\'admin', async () => {
  const id = nid('cli'); await seed(`clients/${id}`, F.client(U.admin));
  await ko(modifier(U.douaa, `clients/${id}`, { ciblageAttendu: { ...BON, ageMin: 3 }, soldeDzd: 99, ...maj(U.douaa) }));   // chemin complet : ciblage revalidé
  await ko(modifier(U.douaa, `clients/${id}`, { ciblageAttendu: BON, soldeOuvertureDzd: 5, ...maj(U.douaa) }));
});

test('operations — chemin léger ciblageAttendu : équipe et admin, à tout moment, seul ce champ ; invalide refusé', async () => {
  for (const [statut, fab] of [['en_attente', F.operation], ['lance', F.operationLancee]]) {
    const id = nid('ope'); await seed(`operations/${id}`, fab(U.admin));
    for (const uid of [U.douaa, U.admin]) {
      await ok(modifier(uid, `operations/${id}`, { ciblageAttendu: BON, ...maj(uid) }));
      await ok(modifier(uid, `operations/${id}`, { ciblageAttendu: null, ...maj(uid) }));
    }
    for (const c of MAUVAIS) await ko(modifier(U.douaa, `operations/${id}`, { ciblageAttendu: c, ...maj(U.douaa) }));
    await ko(modifier(U.douaa, `operations/${id}`, { ciblageAttendu: BON, prixDzd: 1, ...maj(U.douaa) }), statut);
    await ko(modifier(U.douaa, `operations/${id}`, { ciblageAttendu: BON, statut: 'probleme', ...maj(U.douaa) }));
  }
  const id = nid('ope'); await seed(`operations/${id}`, F.operationLancee(U.admin));
  for (const r of ROLES.filter((x) => !['equipe', 'admin'].includes(x))) await ko(modifier(ROLE_UID[r], `operations/${id}`, { ciblageAttendu: BON, ...maj(ROLE_UID[r]) }));
});
test('operations — une opération qui porte ciblageAttendu reste modifiable par les chemins existants', async () => {
  const id = nid('ope'); await seed(`operations/${id}`, F.operationLancee(U.admin, { ciblageAttendu: BON }));
  await ok(modifier(U.admin, `operations/${id}`, { note: 'ok', ...maj(U.admin) }));
  await ok(modifier(U.douaa, `operations/${id}`, { campagne: 'Camp', ...maj(U.douaa) }));
});

test('sponsorsOuverts — chemin léger ciblageAttendu : équipe et admin, tous états, seul ce champ ; invalide refusé', async () => {
  const cid = nid('cli'); await seed(`clients/${cid}`, F.client(U.admin));
  for (const statut of ['actif', 'arrete']) {
    const id = nid('so'); await seed(`sponsorsOuverts/${id}`, { ...so(U.admin, cid), statut });
    for (const uid of [U.douaa, U.admin]) await ok(modifier(uid, `sponsorsOuverts/${id}`, { ciblageAttendu: BON, ...maj(uid) }));
    await ok(modifier(U.douaa, `sponsorsOuverts/${id}`, { ciblageAttendu: null, ...maj(U.douaa) }));
    for (const c of MAUVAIS) await ko(modifier(U.douaa, `sponsorsOuverts/${id}`, { ciblageAttendu: c, ...maj(U.douaa) }));
    await ko(modifier(U.douaa, `sponsorsOuverts/${id}`, { ciblageAttendu: BON, note: 'x', ...maj(U.douaa) }));
    for (const r of ROLES.filter((x) => !['equipe', 'admin'].includes(x))) await ko(modifier(ROLE_UID[r], `sponsorsOuverts/${id}`, { ciblageAttendu: BON, ...maj(ROLE_UID[r]) }));
  }
});
test('sponsorsOuverts — un sponsor qui porte ciblageAttendu reste modifiable par le chemin complet (budget)', async () => {
  const cid = nid('cli'); await seed(`clients/${cid}`, F.client(U.admin));
  const id = nid('so'); await seed(`sponsorsOuverts/${id}`, { ...so(U.admin, cid), ciblageAttendu: BON });
  await ok(modifier(U.admin, `sponsorsOuverts/${id}`, { note: 'maj', ...maj(U.admin) }));
});
void TODAY;

test('création : un sponsoring ne porte JAMAIS ciblageAttendu (posé après, chemin léger) ; un sponsor ouvert seulement s\'il est valide', async () => {
  await ko(creer(U.douaa, `operations/${nid('ope')}`, F.operation(U.douaa, { ciblageAttendu: BON })));
  await ko(creer(U.admin, `operations/${nid('ope')}`, F.operation(U.admin, { ciblageAttendu: { ...BON, ageMin: 3 } })));
  const cid = nid('cli'); await seed(`clients/${cid}`, F.client(U.admin));
  await ok(creer(U.douaa, `sponsorsOuverts/${nid('so')}`, { ...so(U.douaa, cid), ciblageAttendu: BON }));
  await ko(creer(U.douaa, `sponsorsOuverts/${nid('so')}`, { ...so(U.douaa, cid), ciblageAttendu: { ...BON, genre: 'x' } }));
});
test('operations — le chemin complet (opMaj) ne peut pas poser ciblageAttendu avec d\'autres champs', async () => {
  const id = nid('ope'); await seed(`operations/${id}`, F.operationLancee(U.admin));
  await ko(modifier(U.admin, `operations/${id}`, { ciblageAttendu: { ...BON, ageMin: 3 }, note: 'x', ...maj(U.admin) }));
  await ko(modifier(U.admin, `operations/${id}`, { ciblageAttendu: BON, note: 'x', ...maj(U.admin) }));
});
