// « Arrêter et facturer le consommé » : l'équipe ne peut que BAISSER le prix au prorata, une fois, avec une alerte au dirigeant.
import { test } from 'node:test';
import { writeBatch, serverTimestamp } from 'firebase/firestore';
import { env, U, ROLES, ROLE_UID, ok, ko, seed, modifier, nid, maj, meta, db, doc, TODAY, SETTINGS, creer } from './helpers.mjs';
import * as F from './fabriques.mjs';

await env();

const AVANT = { prixDzd: 9000, budgetUsdCents: 3000 };
async function origine(over = {}, id = nid('ope')) {
  await seed(`operations/${id}`, F.operationLancee(U.admin, { ...AVANT, ...over }));
  return id;
}
const patch = (uid, { le = Date.now(), prix = 3000, budget = 1000, avant = AVANT, statut = 'lance', arret = {}, ...autre } = {}) => ({
  statut: 'termine', prixDzd: prix, budgetUsdCents: budget, termineLe: le,
  arret: { prixAvantDzd: avant.prixDzd, budgetAvantUsdCents: avant.budgetUsdCents, statutAvant: statut, le, par: uid, ...arret },
  ...maj(uid), ...autre,
});
const alerte = (uid, over = {}) => ({ titre: 'Sponsor arrêté', texte: 't', source: 'equipe', niveau: 'urgent', categorie: 'paiement', lien: null, cle: null,
  statut: 'nouvelle', visibilite: 'admin', date: TODAY, resoluPar: null, resoluLe: null, ...meta(uid), ...over });
async function arreter(uid, id, { p = {}, a = {}, sansAlerte = false } = {}) {
  const le = p.le ?? Date.now();
  const base = await db(uid);
  const b = writeBatch(base);
  b.update(doc(base, `operations/${id}`), patch(uid, { ...p, le }));
  if (!sansAlerte) b.set(doc(base, `alertes/arret_${id}_${le}`), alerte(uid, a));
  return b.commit();
}

for (const role of ROLES) {
  const permis = role === 'equipe' || role === 'admin';
  test(`arrêter par ${role} : ${permis ? 'autorisé' : 'refusé'}`, async () => {
    const id = await origine();
    await (permis ? ok : ko)(arreter(ROLE_UID[role], id));
  });
}
test('le lot complet de l’application (dette du client et journal compris) passe', async () => {
  const id = await origine();
  const cli = nid('cli');
  await seed(`clients/${cli}`, F.client(U.admin, { soldeDzd: 1000, detteDepuis: TODAY }));
  const le = Date.now();
  const base = await db(U.douaa);
  const b = writeBatch(base);
  b.update(doc(base, `operations/${id}`), patch(U.douaa, { le }));
  b.set(doc(base, `alertes/arret_${id}_${le}`), alerte(U.douaa, { lien: { type: 'client', id: cli, nom: 'N' } }));
  b.update(doc(base, `clients/${cli}`), { soldeDzd: -5000, detteDepuis: null, ...maj(U.douaa) });
  b.set(doc(base, `journal/${nid('jrn')}`), { ts: Date.now(), uid: U.douaa, action: 'operation.arreter', col: 'operations', refId: id, details: {}, recuLe: serverTimestamp() });
  await ok(b.commit());
});
test('restauration : l’admin recrée un sponsoring arrêté ; l’équipe non', async () => {
  const le = Date.now();
  const op = (uid) => F.operationLancee(uid, { source: 'import', statut: 'termine', termineLe: le, prixDzd: 3000, budgetUsdCents: 1000,
    arret: { prixAvantDzd: 9000, budgetAvantUsdCents: 3000, statutAvant: 'lance', le, par: uid } });
  await ko(creer(U.douaa, `operations/${nid('ope')}`, op(U.douaa)));
  await ok(creer(U.admin, `operations/${nid('ope')}`, op(U.admin)));
});
test('jamais sans alerte au dirigeant, ni avec une alerte visible de l’équipe', async () => {
  await ko(arreter(U.douaa, await origine(), { sansAlerte: true }));
  await ko(arreter(U.douaa, await origine(), { a: { visibilite: 'equipe' } }));
});
test('le prix est EXACTEMENT le prorata ; budget et prix ne montent jamais', async () => {
  for (const p of [{ prix: 2999 }, { prix: 3001 }, { prix: 0 }, { budget: 3001, prix: 9003 }, { budget: 0, prix: 0 }, { prix: -1 }]) {
    await ko(arreter(U.douaa, await origine(), { p }));
  }
  await ok(arreter(U.douaa, await origine(), { p: { budget: 2000, prix: 6000 } }));
  await ok(arreter(U.douaa, await origine(), { p: { budget: 3000, prix: 9000 } }));   // tout consommé : le prix ne change pas
});
test('les anciennes valeurs sont figées et vraies ; rien d’autre ne change', async () => {
  for (const arret of [{ prixAvantDzd: 8000 }, { budgetAvantUsdCents: 1 }, { statutAvant: 'verifie' }, { par: U.ryma }, { note: 'x' }]) {
    await ko(arreter(U.douaa, await origine(), { p: { arret } }));
  }
  for (const autre of [{ clientId: 'autre' }, { note: 'x' }, { executePar: 'ryma' }]) await ko(arreter(U.douaa, await origine(), { p: autre }));
});
test('une seule fois, seulement lancé ou vérifié ; l’équipe n’y revient plus', async () => {
  const id = await origine();
  await ok(arreter(U.douaa, id));
  await ko(arreter(U.douaa, id, { p: { avant: { prixDzd: 3000, budgetUsdCents: 1000 }, prix: 1500, budget: 500, statut: 'termine' } }));
  await ko(modifier(U.douaa, `operations/${id}`, { prixDzd: 1, ...maj(U.douaa) }));
  await ko(modifier(U.douaa, `operations/${id}`, { arret: null, ...maj(U.douaa) }));
  for (const over of [{ statut: 'en_attente', dateExecution: null, jourExecution: null }, { statut: 'probleme', erreur: { motif: 'x' }, nbErreurs: 1 }]) {
    await ko(arreter(U.douaa, await origine(over), { p: { statut: over.statut } }));
  }
});
test('mois clos : refusé', async () => {
  const id = await origine({ jourExecution: '2025-11-10', date: '2025-11-10', dateExecution: Date.UTC(2025, 10, 10, 10) });
  await seed('settings/general', { ...SETTINGS, verrouCompta: '2025-12-01' });
  try { await ko(arreter(U.douaa, id)); } finally { await seed('settings/general', SETTINGS); }
});
test('l’admin annule l’arrêt ; l’équipe non', async () => {
  const id = await origine();
  await ok(arreter(U.douaa, id));
  const retour = (uid) => ({ statut: 'lance', ...AVANT, termineLe: null, arret: null, ...maj(uid) });
  await ko(modifier(U.douaa, `operations/${id}`, retour(U.douaa)));
  await ok(modifier(U.admin, `operations/${id}`, retour(U.admin)));
  await ko(modifier(U.douaa, `operations/${id}`, { arret: { le: 1 }, ...maj(U.douaa) }));
});
test('prolongation : origine et lignes ensemble ; le cumul ne peut que baisser', async () => {
  const id = nid('ope');
  const lid = `pro_${id}_s1`;
  const suite = { jours: 3, dzd: 3000, usd: 1000, derniere: lid };
  const poser = async () => {
    await seed(`operations/${id}`, F.operationLancee(U.admin, { ...AVANT, suite }));
    await seed(`operations/${lid}`, F.operationLancee(U.admin, { prixDzd: 3000, budgetUsdCents: 1000 }));
  };
  const lot = async (uid, { sd = 0, su = 0, ligne = true, origineAussi = true, decalage = 0 } = {}) => {
    const le = Date.now();
    const base = await db(uid);
    const b = writeBatch(base);
    if (origineAussi) {
      b.update(doc(base, `operations/${id}`), patch(uid, { le, suite: { ...suite, dzd: sd, usd: su } }));
      b.set(doc(base, `alertes/arret_${id}_${le}`), alerte(uid));
    }
    if (ligne) b.update(doc(base, `operations/${lid}`), patch(uid, { le: le - decalage, prix: 0, budget: 0, avant: { prixDzd: 3000, budgetUsdCents: 1000 } }));
    return b.commit();
  };
  await poser();
  await ko(lot(U.douaa, { origineAussi: false }));
  await ko(lot(U.douaa, { decalage: 5 }));
  await ko(lot(U.douaa, { sd: 3001 }));
  await ko(lot(U.douaa, { su: 1001 }));
  await ok(lot(U.douaa));
});
