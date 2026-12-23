// Pont du site de réservation (§39) : champ facultatif `siteOrderId` sur encaissements (acompte, reste) et ventes ;
// ids déterministes `site_{commande}` (jamais deux fois) ; réglages `siteStudio` (admin seul). Aucune autre règle n'a changé.
import { test } from 'node:test';
import { env, U, nid, seed, ok, ko, creer, modifier, supprimer, lire, db, doc, setDoc, SETTINGS, TODAY } from './helpers.mjs';
import { encaissement, vente } from './fabriques.mjs';

await env();

test('encaissement avec siteOrderId : équipe autorisée (acompte à id déterministe)', async () => {
  const cmd = nid('cmd').slice(0, 40);
  await ok(creer(U.douaa, `encaissements/site_${cmd}`, encaissement(U.douaa, { siteOrderId: cmd, note: 'Acompte du site', montantDzd: 1500 })));
  await ok(creer(U.admin, `encaissements/site_${cmd}_r_ab12`, encaissement(U.admin, { siteOrderId: cmd, caisse: 'baridimob' })));
  await ok(creer(U.douaa, `encaissements/${nid('enc')}`, encaissement(U.douaa)));                   // sans le champ : inchangé
});

for (const [nom, over] of [
  ['trop long (> 90)', { siteOrderId: 'x'.repeat(91) }],
  ['pas un texte', { siteOrderId: 12345 }],
  ['liste', { siteOrderId: ['a'] }],
  ['champ voisin non autorisé', { commandeSite: 'x' }],
]) {
  test(`encaissement : refusé — ${nom}`, async () => {
    await ko(creer(U.douaa, `encaissements/${nid('enc')}`, encaissement(U.douaa, over)));
  });
}

test('encaissement du site : l\'équipe ne peut ni l\'écraser (idempotence) ni le modifier ; l\'assistante ne crée pas ; anonyme refusé', async () => {
  const cmd = nid('cmd').slice(0, 40);
  const p = `encaissements/site_${cmd}`;
  await ok(creer(U.douaa, p, encaissement(U.douaa, { siteOrderId: cmd })));
  await ko(creer(U.douaa, p, encaissement(U.douaa, { siteOrderId: cmd, montantDzd: 99999 })));       // 2e écriture = modification : refusée
  await ko(modifier(U.douaa, p, { montantDzd: 1, updatedAt: Date.now(), updatedBy: U.douaa }));
  await ko(supprimer(U.douaa, p));                                                                    // jamais de suppression (équipe)
  await ko(creer(U.assistant, `encaissements/site_${nid('cmd')}`, encaissement(U.assistant, { siteOrderId: 'x' })));
  await ko(creer(null, `encaissements/site_${nid('cmd')}`, encaissement(U.douaa)));
  await ok(lire(U.assistant, p));
});

test('encaissement du site : le verrou de caisse s\'applique (date avant « depuis » refusée)', async () => {
  await ko(creer(U.douaa, `encaissements/site_${nid('cmd')}`, encaissement(U.douaa, { siteOrderId: 'x', date: '2025-12-31' })));
});

test('vente du site : siteOrderId accepté pour l\'équipe, id déterministe non écrasable', async () => {
  const cmd = nid('cmd').slice(0, 40);
  const p = `ventes/site_${cmd}`;
  await ok(creer(U.douaa, p, vente(U.douaa, { siteOrderId: cmd, libelle: `Site STU-2027-000001 · studio ${TODAY} 10:00`, prixDzd: 5000 })));
  await ko(creer(U.douaa, p, vente(U.douaa, { siteOrderId: cmd, prixDzd: 1 })));
  await ko(supprimer(U.douaa, p));
});

test('réglages : `siteStudio` écrit par l\'admin seulement (équipe refusée) ; lisible par l\'équipe', async () => {
  const doc0 = { ...SETTINGS, siteStudio: { apiKey: 'cle-publique-factice', authDomain: 'site.example', projectId: 'projet-factice', appId: '1:2:web:3', caisseAcompte: 'baridimob', adresseEquipe: '' }, updatedAt: Date.now(), updatedBy: U.admin };
  const d = await db(U.admin);
  await ok(setDoc(doc(d, 'settings/general'), doc0));
  const e = await db(U.douaa);
  await ko(setDoc(doc(e, 'settings/general'), { ...doc0, updatedBy: U.douaa }));
  const lu = await lire(U.douaa, 'settings/general');
  if (lu.data().siteStudio?.projectId !== 'projet-factice') throw new Error('siteStudio non lisible par l\'équipe');
  await seed('settings/general', { ...SETTINGS, updatedAt: Date.now(), updatedBy: U.admin });          // remet les réglages d'origine
});
