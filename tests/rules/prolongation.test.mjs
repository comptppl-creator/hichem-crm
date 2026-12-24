// Lot 11 — prolonger (ligne liée `prolongeDe` + cumul sur l'origine, ensemble et concordants) et mettre en pause.
import { test } from 'node:test';
import { writeBatch } from 'firebase/firestore';
import { env, U, ROLES, ROLE_UID, ok, ko, seed, creer, modifier, supprimer, nid, maj, db, doc } from './helpers.mjs';
import * as F from './fabriques.mjs';

await env();

async function origine(over = {}) {
  const id = nid('ope');
  await seed(`operations/${id}`, F.operationLancee(U.admin, over));
  return id;
}
const ligne = (uid, over = {}) => F.operationLancee(uid, { dureeJours: 3, prixDzd: 1500, budgetUsdCents: 500, ...over });
const idLigne = (de) => `pro_${de}_${nid('x').replace(/_/g, '-')}`;
const cumul = (lid, over = {}) => ({ jours: 3, dzd: 1500, usd: 500, derniere: lid, ...over });
async function prolonger(uid, de, { l = {}, c = {}, lid = idLigne(de) } = {}) {
  const base = await db(uid);
  const b = writeBatch(base);
  b.set(doc(base, `operations/${lid}`), ligne(uid, l));
  b.update(doc(base, `operations/${de}`), { suite: cumul(lid, c), ...maj(uid) });
  return b.commit();
}

for (const role of ROLES) {
  const permis = role === 'equipe' || role === 'admin';
  test(`prolonger par ${role} : ${permis ? 'autorisé' : 'refusé'}`, async () => {
    const de = await origine();
    await (permis ? ok : ko)(prolonger(ROLE_UID[role], de));
  });
}
test('une 2e prolongation s\'ajoute à la 1re ; le sponsor se modifie ensuite comme d\'habitude', async () => {
  const de = await origine();
  await ok(prolonger(U.douaa, de));
  await ok(prolonger(U.douaa, de, { c: { jours: 6, dzd: 3000, usd: 1000 } }));
  await ok(modifier(U.douaa, `operations/${de}`, { campagne: 'x', ...maj(U.douaa) }));
  await ok(modifier(U.ryma, `operations/${de}`, { statut: 'verifie', verifiePar: 'ryma', verifieParUid: U.ryma, verifieLe: Date.now(), ...maj(U.ryma) }));
});
test('jamais de jours sans argent : le cumul exige sa ligne, du même sponsor, et concorde au centime', async () => {
  const de = await origine();
  await ko(modifier(U.douaa, `operations/${de}`, { suite: cumul(idLigne(de)), ...maj(U.douaa) }));
  for (const c of [{ jours: 30 }, { dzd: 0 }, { usd: 1 }]) await ko(prolonger(U.douaa, de, { c }));
  await ko(prolonger(U.douaa, de, { l: { prixDzd: 0 }, c: { dzd: 0 } }));
  await ko(prolonger(U.douaa, de, { l: { clientId: 'autre' } }));
  await ko(prolonger(U.douaa, de, { lid: idLigne('ope_autre') }));
  const lid = idLigne(de);
  await ok(prolonger(U.douaa, de, { lid }));
  // une ligne déjà existante ne redonne pas des jours
  await ko(modifier(U.douaa, `operations/${de}`, { suite: cumul(lid, { jours: 6, dzd: 3000, usd: 1000 }), ...maj(U.douaa) }));
});
test('on ne prolonge pas un sponsor non lancé, en problème ou terminé', async () => {
  for (const over of [{ statut: 'en_attente', dateExecution: null, jourExecution: null }, { statut: 'probleme', erreur: { motif: 'x' }, nbErreurs: 1 },
    { statut: 'termine', verifiePar: 'ryma', verifieParUid: U.ryma, verifieLe: Date.now(), termineLe: Date.now() }]) {
    await ko(prolonger(U.douaa, await origine(over)));
  }
});
test('l\'équipe ne retouche pas le cumul et n\'annule pas une prolongation ; l\'admin corrige', async () => {
  const de = await origine();
  const lid = idLigne(de);
  await ok(prolonger(U.douaa, de, { lid }));
  await ko(modifier(U.douaa, `operations/${de}`, { suite: cumul(lid, { jours: 90 }), ...maj(U.douaa) }));
  await ko(modifier(U.douaa, `operations/${de}`, { suite: cumul(lid, { jours: 90 }), statut: 'verifie', verifiePar: 'ryma', verifieParUid: U.ryma, verifieLe: Date.now(), ...maj(U.douaa) }));
  await ko(modifier(U.douaa, `operations/${lid}`, { statut: 'probleme', erreur: { motif: 'x' }, nbErreurs: 1, ...maj(U.douaa) }));
  await ko(supprimer(U.douaa, `operations/${lid}`));
  await ok(modifier(U.admin, `operations/${de}`, { suite: { jours: 0, dzd: 0, usd: 0 }, ...maj(U.admin) }));
});

const pause = (uid, val, over = {}) => ({ suite: { pause: val, pauseLe: Date.now(), pausePar: uid, ...over }, ...maj(uid) });
for (const role of ROLES) {
  const permis = role === 'equipe' || role === 'admin';
  test(`pause / reprise par ${role} : ${permis ? 'autorisé' : 'refusé'}`, async () => {
    const id = await origine();
    const uid = ROLE_UID[role];
    await (permis ? ok : ko)(modifier(uid, `operations/${id}`, pause(uid, true)));
    if (permis) await ok(modifier(uid, `operations/${id}`, pause(uid, false)));
  });
}
test('pause refusée : au nom d\'un autre, avec des jours en plus, non booléen, sponsor non lancé ou ligne de prolongation', async () => {
  const id = await origine();
  await ko(modifier(U.douaa, `operations/${id}`, pause(U.douaa, true, { pausePar: U.ryma })));
  await ko(modifier(U.douaa, `operations/${id}`, pause(U.douaa, true, { jours: 30 })));
  await ko(modifier(U.douaa, `operations/${id}`, { ...pause(U.douaa, true), dureeJours: 30 }));
  await ko(modifier(U.douaa, `operations/${id}`, pause(U.douaa, 'oui')));
  await ko(modifier(U.douaa, `operations/${await origine({ statut: 'en_attente', dateExecution: null, jourExecution: null })}`, pause(U.douaa, true)));
  const lid = idLigne(id);
  await seed(`operations/${lid}`, F.operationLancee(U.admin));
  await ko(modifier(U.douaa, `operations/${lid}`, pause(U.douaa, true)));
});
