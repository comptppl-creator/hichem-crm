// Fusion de doublons clients (D59) : champs OPTIONNELS `fusionneDans` / `fusionneLe` sur clients. L'ADMIN SEUL archive + pose l'alias
// (chemin léger) ou défusionne ; l'équipe ne peut ni poser ni retirer l'alias ; aucun solde ni opération touchés ; pas de suppression.
import { test } from 'node:test';
import { env, U, ROLES, ROLE_UID, ok, ko, seed, creer, modifier, supprimer, nid, maj, lire, NOW } from './helpers.mjs';
import * as F from './fabriques.mjs';

await env();
const nouveau = async (over = {}) => { const id = nid('cli'); await seed(`clients/${id}`, F.client(U.admin, over)); return id; };
const FUS = (cible, le = Date.now()) => ({ archive: true, fusionneDans: cible, fusionneLe: le });

test('admin : fusionne A dans B (archive + alias), puis défusionne (alias retiré) ; B et les autres champs intacts', async () => {
  const a = await nouveau({ soldeDzd: 4000 }); const b = await nouveau();
  await ok(modifier(U.admin, `clients/${a}`, { ...FUS(b), ...maj(U.admin) }));
  const d = (await lire(U.admin, `clients/${a}`)).data();
  if (d.fusionneDans !== b || d.archive !== true || d.soldeDzd !== 4000) throw new Error('alias non posé ou solde touché');
  await ok(modifier(U.admin, `clients/${a}`, { archive: false, fusionneDans: null, fusionneLe: null, ...maj(U.admin) }));
});
test('équipe, assistant, comptes désactivés, anonyme : ni fusion ni défusion', async () => {
  const b = await nouveau();
  for (const r of ROLES.filter((x) => x !== 'admin')) {
    const a = await nouveau();
    await ko(modifier(ROLE_UID[r], `clients/${a}`, { ...FUS(b), ...maj(ROLE_UID[r]) }));
  }
  const f = await nouveau({ archive: true, fusionneDans: b, fusionneLe: NOW - 1000 });
  for (const r of ROLES.filter((x) => x !== 'admin')) {
    await ko(modifier(ROLE_UID[r], `clients/${f}`, { archive: false, fusionneDans: null, fusionneLe: null, ...maj(ROLE_UID[r]) }));
  }
  // chemin « fiche » de l'équipe : l'alias n'est pas modifiable non plus avec une autre modification valide
  const a2 = await nouveau();
  await ko(modifier(U.douaa, `clients/${a2}`, { notes: 'x', fusionneDans: b, fusionneLe: Date.now(), ...maj(U.douaa) }));
  await ko(modifier(U.douaa, `clients/${f}`, { notes: 'x', fusionneDans: null, ...maj(U.douaa) }));
});
test('équipe : les modifications ordinaires d\'un client (fiche, archive, solde) restent possibles, alias présent ou non', async () => {
  const b = await nouveau(); const f = await nouveau({ archive: true, fusionneDans: b, fusionneLe: NOW - 1000 });
  await ok(modifier(U.douaa, `clients/${b}`, { notes: 'rappel', ...maj(U.douaa) }));
  await ok(modifier(U.douaa, `clients/${f}`, { notes: 'note sur archivé', ...maj(U.douaa) }));
  await ok(modifier(U.douaa, `clients/${b}`, { pixel: 'abc', ...maj(U.douaa) }));
});
test('admin : refus d\'une fusion mal formée (cible = soi, alias sans date, date sans alias, types faux, champ en plus)', async () => {
  const a = await nouveau(); const b = await nouveau();
  await ko(modifier(U.admin, `clients/${a}`, { ...FUS(a), ...maj(U.admin) }));                                  // fusion avec soi-même
  await ko(modifier(U.admin, `clients/${a}`, { archive: true, fusionneDans: b, ...maj(U.admin) }));             // pas de fusionneLe
  await ko(modifier(U.admin, `clients/${a}`, { archive: true, fusionneDans: null, fusionneLe: Date.now(), ...maj(U.admin) }));
  await ko(modifier(U.admin, `clients/${a}`, { ...FUS(b), archive: 'oui', ...maj(U.admin) }));
  await ko(modifier(U.admin, `clients/${a}`, { ...FUS(5), ...maj(U.admin) }));
  await ko(modifier(U.admin, `clients/${a}`, { ...FUS(''), ...maj(U.admin) }));
  await ko(modifier(U.admin, `clients/${a}`, { ...FUS('x'.repeat(129)), ...maj(U.admin) }));
  await ko(modifier(U.admin, `clients/${a}`, { ...FUS(b, 100), ...maj(U.admin) }));                              // instant invalide
  await ko(modifier(U.admin, `clients/${a}`, { ...FUS(b, Date.now() + 3_600_000), ...maj(U.admin) }));
  await ko(modifier(U.admin, `clients/${a}`, { ...FUS(b), soldeDzd: 5, ...maj(U.admin) }));                      // le solde ne se touche pas ici
  await ko(modifier(U.admin, `clients/${a}`, { ...FUS(b), nom: 'Autre', ...maj(U.admin) }));
  await ko(modifier(U.admin, `clients/${a}`, { ...FUS(b), updatedAt: Date.now(), updatedBy: U.douaa }));          // auteur falsifié
});
test('création d\'un client avec alias refusée (équipe et admin) ; suppression : admin seulement, comme avant', async () => {
  const b = await nouveau();
  const id = nid('cli');
  await ko(creer(U.douaa, `clients/${id}`, F.client(U.douaa, { fusionneDans: b, fusionneLe: Date.now() })));
  await ko(creer(U.admin, `clients/${id}`, F.client(U.admin, { fusionneDans: b, fusionneLe: Date.now() })));
  await ok(creer(U.douaa, `clients/${id}`, F.client(U.douaa)));
  await ko(supprimer(U.douaa, `clients/${id}`));
});
test('lecture d\'un client fusionné : équipe, admin, assistant (comme avant)', async () => {
  const b = await nouveau(); const f = await nouveau({ archive: true, fusionneDans: b, fusionneLe: NOW - 1000 });
  for (const uid of [U.douaa, U.admin, U.assistant]) await ok(lire(uid, `clients/${f}`));
});
