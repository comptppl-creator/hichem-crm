// Règles du bloc controlesSponsors (lot 7) : une entrée par sponsor lancé, contrôleur ≠ exécutant (compte ET membre), transitions
// d'états, verdict cohérent avec les 5 points, historique ajout seul, réaffectation par l'admin, jamais de suppression.
import { test } from 'node:test';
import { env, U, ok, ko, seed, creer, modifier, lire, supprimer, nid, NOW, TODAY } from './helpers.mjs';
import * as F from './fabriques.mjs';
import { creerControle, appliquerAction, POINTS } from '../../src/core/controle-sponsor.js';

await env();
const OK = Object.fromEntries(POINTS.map((p) => [p, true]));
const KO = { ...OK, budget: false };
const chemin = (id) => `controlesSponsors/${id}`;

/** Sponsor lancé par douaa (saisi par son compte). */
async function sponsor(over = {}) {
  const id = nid('ope');
  const s = F.operationLancee(U.douaa, { clientId: 'cli_1', executePar: 'douaa', enregistrePar: U.douaa, ...over });
  await seed(`operations/${id}`, s);
  return { ...s, id, type: 'operation' };
}
const entree = (s, controleurUid = U.ryma, o = {}) => creerControle({ sponsor: s, controleurUid, uid: U.douaa, now: Date.now(), ...o });

/** Entrée posée sans règles, pour partir d'un état donné. */
async function posee(controleurUid = U.ryma) {
  const s = await sponsor();
  const { id, doc } = entree(s, controleurUid);
  await seed(chemin(id), doc);
  return { id, doc };
}
/** Applique une action par les règles : écrit les champs modifiés. */
async function agir(cible, uid, action, o = {}) {
  const suite = appliquerAction(cible.doc, { action, uid, now: Date.now(), ...o });
  const patch = Object.fromEntries(Object.entries(suite).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(cible.doc[k])));
  await modifier(uid, chemin(cible.id), patch);
  cible.doc = suite;
}

test('création : l’équipe crée l’entrée d’un sponsor lancé, contrôleur collègue ou assistante', async () => {
  for (const ctl of [U.ryma, U.assistant]) {
    const e = entree(await sponsor(), ctl);
    await ok(creer(U.douaa, chemin(e.id), e.doc));
  }
});

test('création refusée : contrôleur = exécutant (compte ou membre), inactif, inexistant', async () => {
  const s = await sponsor();
  const { id, doc } = entree(s);
  await ko(creer(U.douaa, chemin(id), { ...doc, controleurUid: U.douaa }));
  const saisiParAdmin = await sponsor({ enregistrePar: U.admin });
  const e = entree(saisiParAdmin);
  await ko(creer(U.douaa, chemin(e.id), { ...e.doc, controleurUid: U.douaa }), 'même membre que executePar');
  await ko(creer(U.douaa, chemin(e.id), { ...e.doc, controleurUid: U.admin }), 'celui qui a saisi');
  await ko(creer(U.douaa, chemin(id), { ...doc, controleurUid: U.inactif }));
  await ko(creer(U.douaa, chemin(id), { ...doc, controleurUid: 'u_fantome' }));
});

test('création refusée : exécutant falsifié, état avancé, mauvais id, sponsor non lancé, assistante', async () => {
  const s = await sponsor();
  const { id, doc } = entree(s);
  await ko(creer(U.douaa, chemin(id), { ...doc, executantUid: U.admin }));
  await ko(creer(U.douaa, chemin(id), { ...doc, executantMembre: 'wissem' }));
  await ko(creer(U.douaa, chemin(id), { ...doc, etat: 'conforme', points: OK }));
  await ko(creer(U.douaa, chemin(`ctl_${nid('x')}`), doc));
  await ko(creer(U.assistant, chemin(id), { ...doc, majPar: U.assistant, historique: [{ etat: 'en_attente', uid: U.assistant, le: doc.majLe }] }));
  const aFaire = await sponsor({ statut: 'a_faire' });
  const e = entree(aFaire);
  await ko(creer(U.douaa, chemin(e.id), e.doc));
});

test('parcours complet jusqu’à « validé après correction »', async () => {
  const c = await posee();
  await ok(agir(c, U.ryma, 'prendre'));
  await ok(agir(c, U.ryma, 'juger', { points: KO, note: 'budget différent' }));
  await ok(agir(c, U.ryma, 'demander_correction', { note: 'à remettre' }));
  await ok(agir(c, U.douaa, 'signaler_corrige'));
  await ok(agir(c, U.ryma, 'juger', { points: OK }));
  await ko(modifier(U.ryma, chemin(c.id), { etat: 'en_cours' }), 'un état final est figé');
});

test('l’assistante contrôle quand elle est désignée', async () => {
  const c = await posee(U.assistant);
  await ok(agir(c, U.assistant, 'prendre'));
  await ok(agir(c, U.assistant, 'juger', { points: OK }));
});

test('mise à jour refusée : mauvais compte, saut d’état, verdict incohérent, historique réécrit, champ figé', async () => {
  const c = await posee();
  const maj = (uid, patch, etat) => ({ ...patch, etat, majLe: NOW, majPar: uid, historique: [...c.doc.historique, { etat, uid, le: NOW }] });
  await ko(modifier(U.douaa, chemin(c.id), maj(U.douaa, {}, 'en_cours')), 'l’exécutant ne prend pas');
  await ko(modifier(U.admin, chemin(c.id), maj(U.admin, {}, 'en_cours')), 'l’admin non désigné non plus');
  await ko(modifier(U.ryma, chemin(c.id), maj(U.ryma, { points: OK }, 'conforme')), 'saut d’état');
  await agir(c, U.ryma, 'prendre');
  await ko(modifier(U.ryma, chemin(c.id), maj(U.ryma, { points: KO, note: 'x' }, 'conforme')));
  await ko(modifier(U.ryma, chemin(c.id), maj(U.ryma, { points: OK, note: '' }, 'anomalie')));
  await ko(modifier(U.ryma, chemin(c.id), maj(U.ryma, { points: KO, note: '' }, 'anomalie')));
  await ko(modifier(U.ryma, chemin(c.id), maj(U.ryma, { points: { budget: true } }, 'conforme')));
  await ko(modifier(U.ryma, chemin(c.id), { ...maj(U.ryma, { points: OK }, 'conforme'), historique: [{ etat: 'conforme', uid: U.ryma, le: NOW }] }));
  await ko(modifier(U.ryma, chemin(c.id), maj(U.ryma, { points: OK, executantUid: U.ryma }, 'conforme')));
});

test('réaffectation : admin seulement, jamais vers l’exécutant', async () => {
  const c = await posee();
  await ko(agir(c, U.ryma, 'reaffecter', { estAdmin: true, controleurUid: U.assistant }), 'pas admin');
  await ko(modifier(U.admin, chemin(c.id), { controleurUid: U.douaa, majLe: NOW, majPar: U.admin,
    historique: [...c.doc.historique, { etat: 'en_attente', uid: U.admin, le: NOW }] }));
  await ok(agir(c, U.admin, 'reaffecter', { estAdmin: true, controleurUid: U.assistant }));
});

test('lecture équipe et assistante ; jamais de suppression', async () => {
  const c = await posee();
  for (const u of [U.douaa, U.ryma, U.admin, U.assistant]) await ok(lire(u, chemin(c.id)));
  await ko(lire(U.inactif, chemin(c.id)));
  for (const u of [U.admin, U.ryma, U.assistant]) await ko(supprimer(u, chemin(c.id)));
});
