// Lot 23 — « Confirmer le lien de la campagne » : règles de `campagnesPub` (liste lue par le CRM, écrite par l'assistant),
// champs facultatifs du lien sur `operations`, `aliasCampagnes` sur `clients`, catégorie d'alerte `suivi` de l'assistant.
import { test } from 'node:test';
import {
  env, U, ok, ko, seed, creer, modifier, lire, supprimer, nid, maj, meta, db, getDocs, collection, query, where,
} from './helpers.mjs';
import * as F from './fabriques.mjs';

await env();
const ID = (suffixe = '') => `meta_act_${nid('c')}${suffixe}`;
const dans = (ms) => new Date(Date.now() + ms);

// ---------------------------------------------------------------------------
// campagnesPub
// ---------------------------------------------------------------------------
test('campagnesPub : assistant et admin créent un document valide (meta et tiktok)', async () => {
  await ok(creer(U.assistant, `campagnesPub/${ID()}`, F.campagnesPub(U.assistant)));
  await ok(creer(U.admin, `campagnesPub/${ID()}`, F.campagnesPub(U.admin)));
  await ok(creer(U.assistant, `campagnesPub/tiktok_${nid('t')}`, F.campagnesPub(U.assistant)));
});
test('campagnesPub : liste vide de campagnes acceptée ; 200 campagnes acceptées, 201 refusées', async () => {
  await ok(creer(U.assistant, `campagnesPub/${ID()}`, F.campagnesPub(U.assistant, { campagnes: [] })));
  const n = (k) => Array.from({ length: k }, (_, i) => ({ id: String(500 + i), nom: `C${i}`, statut: 'ACTIVE' }));
  await ok(creer(U.assistant, `campagnesPub/${ID()}`, F.campagnesPub(U.assistant, { campagnes: n(200) })));
  await ko(creer(U.assistant, `campagnesPub/${ID()}`, F.campagnesPub(U.assistant, { campagnes: n(201) })));
});
test('campagnesPub : l\'équipe ne crée ni ne modifie ; anonyme, sans profil, comptes désactivés : refusé', async () => {
  for (const uid of [U.douaa, U.ryma, U.partage, 'anonyme', U.sansProfil, U.inactif, U.adminInactif, U.assistantInactif]) {
    await ko(creer(uid, `campagnesPub/${ID()}`, F.campagnesPub(uid)));
  }
  const id = ID();
  await seed(`campagnesPub/${id}`, F.campagnesPub(U.admin));
  await ko(modifier(U.douaa, `campagnesPub/${id}`, { compteNom: 'Piraté' }));
});
test('campagnesPub : assistant et admin remplacent la liste (mise à jour), l\'équipe jamais', async () => {
  const id = ID();
  await seed(`campagnesPub/${id}`, F.campagnesPub(U.admin));
  await ok(modifier(U.assistant, `campagnesPub/${id}`, { maj: new Date(), campagnes: [{ id: '9', nom: 'Neuve', statut: 'ACTIVE' }] }));
  await ok(modifier(U.admin, `campagnesPub/${id}`, { compteNom: 'Renommé' }));
  await ko(modifier(U.douaa, `campagnesPub/${id}`, { campagnes: [] }));
  await ko(modifier(U.assistant, `campagnesPub/${id}`, { campagnes: 'x' }));
  await ko(modifier(U.assistant, `campagnesPub/${id}`, { jeton: 'secret' }));
});
test('campagnesPub : lecture par l\'équipe, l\'admin et l\'assistant ; refusée à tous les autres ; list idem', async () => {
  const id = ID();
  await seed(`campagnesPub/${id}`, F.campagnesPub(U.admin));
  for (const uid of [U.douaa, U.admin, U.assistant]) {
    await ok(lire(uid, `campagnesPub/${id}`));
    await ok(getDocs(query(collection(await db(uid), 'campagnesPub'))));
  }
  for (const uid of ['anonyme', U.sansProfil, U.inactif, U.adminInactif, U.assistantInactif]) {
    await ko(lire(uid, `campagnesPub/${id}`));
    await ko(getDocs(query(collection(await db(uid), 'campagnesPub'))));
  }
});
test('campagnesPub : suppression admin seulement (jamais l\'équipe ni l\'assistant)', async () => {
  const id = ID();
  await seed(`campagnesPub/${id}`, F.campagnesPub(U.admin));
  await ko(supprimer(U.douaa, `campagnesPub/${id}`));
  await ko(supprimer(U.assistant, `campagnesPub/${id}`));
  await ko(supprimer('anonyme', `campagnesPub/${id}`));
  await ok(supprimer(U.admin, `campagnesPub/${id}`));
});
test('campagnesPub : refus — id mal formé, champ inconnu, champ manquant, textes et types invalides', async () => {
  const bon = F.campagnesPub(U.assistant);
  await ko(creer(U.assistant, 'campagnesPub/snap_act_1', bon));
  await ko(creer(U.assistant, 'campagnesPub/meta', bon));
  await ko(creer(U.assistant, 'campagnesPub/meta_', bon));
  await ko(creer(U.assistant, `campagnesPub/meta_${'x'.repeat(65)}`, bon));
  await ko(creer(U.assistant, `campagnesPub/${ID()}`, { ...bon, jeton: 'x' }));
  for (const champ of ['compteNom', 'maj', 'campagnes']) {
    const e = { ...bon }; delete e[champ];
    await ko(creer(U.assistant, `campagnesPub/${ID()}`, e));
  }
  for (const over of [{ compteNom: '' }, { compteNom: 'x'.repeat(81) }, { compteNom: 5 }, { maj: Date.now() }, { maj: 'hier' },
    { maj: dans(3_600_000) }, { campagnes: 'x' }, { campagnes: null }, { campagnes: { a: 1 } }]) {
    await ko(creer(U.assistant, `campagnesPub/${ID()}`, F.campagnesPub(U.assistant, over)));
  }
});

// ---------------------------------------------------------------------------
// operations : lien de campagne facultatif
// ---------------------------------------------------------------------------
const LIEN = { lienPlateforme: 'meta', compteId: 'act_123', campagnesLiees: ['120001', '120002'], statutLien: 'confirme' };

test('operations : création sans lien (comme avant) acceptée ; avec lien refusée (le lien se pose par modification)', async () => {
  await ok(creer(U.douaa, `operations/${nid('ope')}`, F.operation(U.douaa)));
  await ko(creer(U.douaa, `operations/${nid('ope')}`, F.operation(U.douaa, LIEN)));
  await ko(creer(U.admin, `operations/${nid('ope')}`, F.operation(U.admin, LIEN)));
});
test('operations : lien invalide ou incomplet refusé en modification ; 10 identifiants acceptés, 11 refusés', async () => {
  const id = nid('ope');
  await seed(`operations/${id}`, F.operation(U.admin));
  const dix = Array.from({ length: 10 }, (_, i) => String(100 + i));
  await ok(modifier(U.douaa, `operations/${id}`, { ...LIEN, campagnesLiees: dix, ...maj(U.douaa) }));
  const id2 = nid('ope');
  await seed(`operations/${id2}`, F.operation(U.admin));
  await ko(modifier(U.douaa, `operations/${id2}`, { ...LIEN, campagnesLiees: [...dix, '999'], ...maj(U.douaa) }));
  // tout ou rien : un seul des 4 champs sur un document sans lien
  for (const k of Object.keys(LIEN)) await ko(modifier(U.douaa, `operations/${id2}`, { [k]: LIEN[k], ...maj(U.douaa) }));
  await ko(modifier(U.douaa, `operations/${id2}`, { ...LIEN, campagnesLiees: ['1', '1'], ...maj(U.douaa) }));
});
test('operations : l\'équipe ajoute le lien après coup (confirmation depuis la fiche), le modifie, sans toucher au reste', async () => {
  const id = nid('ope');
  await seed(`operations/${id}`, F.operation(U.admin));
  await ok(modifier(U.douaa, `operations/${id}`, { ...LIEN, statutLien: 'propose', ...maj(U.douaa) }));
  await ok(modifier(U.douaa, `operations/${id}`, { statutLien: 'confirme', campagnesLiees: ['1'], ...maj(U.douaa) }));
  await ok(modifier(U.admin, `operations/${id}`, { compteId: 'act_9', ...maj(U.admin) }));
});
test('operations : modification refusée si lien invalide ; anonyme, assistant, sans profil refusés', async () => {
  const id = nid('ope');
  await seed(`operations/${id}`, F.operation(U.admin));
  for (const patch of [{ lienPlateforme: 'autre' }, { compteId: 'a/b' }, { campagnesLiees: ['x y'] }, { campagnesLiees: [] },
    { campagnesLiees: Array.from({ length: 11 }, (_, i) => String(i)) }, { statutLien: 'x' }, { secret: 1 }]) {
    await ko(modifier(U.douaa, `operations/${id}`, { ...LIEN, ...patch, ...maj(U.douaa) }));
  }
  for (const uid of ['anonyme', U.assistant, U.sansProfil, U.inactif]) {
    await ko(modifier(uid, `operations/${id}`, { ...LIEN, ...maj(uid) }));
  }
});
test('operations : le lien ne permet toujours pas de toucher aux montants (équipe)', async () => {
  const id = nid('ope');
  await seed(`operations/${id}`, F.operation(U.admin));
  await ko(modifier(U.douaa, `operations/${id}`, { ...LIEN, prixDzd: 1, ...maj(U.douaa) }));
});

// ---------------------------------------------------------------------------
// clients : aliasCampagnes facultatif
// ---------------------------------------------------------------------------
test('clients : aliasCampagnes facultatif (≤ 10 noms de ≤ 80 caractères)', async () => {
  await ok(creer(U.douaa, `clients/${nid('cli')}`, F.client(U.douaa)));
  await ok(creer(U.douaa, `clients/${nid('cli')}`, F.client(U.douaa, { aliasCampagnes: ['Promo A', 'Soldes'] })));
  await ok(creer(U.douaa, `clients/${nid('cli')}`, F.client(U.douaa, { aliasCampagnes: [] })));
  await ok(creer(U.douaa, `clients/${nid('cli')}`, F.client(U.douaa, { aliasCampagnes: Array.from({ length: 10 }, (_, i) => `n${i}`) })));
  for (const a of [Array.from({ length: 11 }, (_, i) => `n${i}`), ['x'.repeat(81)], [5], 'texte', [''], null]) {
    await ko(creer(U.douaa, `clients/${nid('cli')}`, F.client(U.douaa, { aliasCampagnes: a })));
  }
});
test('clients : l\'équipe modifie les alias ; refus si invalides', async () => {
  const id = nid('cli');
  await seed(`clients/${id}`, F.client(U.admin));
  await ok(modifier(U.douaa, `clients/${id}`, { aliasCampagnes: ['Promo A'], ...maj(U.douaa) }));
  await ko(modifier(U.douaa, `clients/${id}`, { aliasCampagnes: ['x'.repeat(81)], ...maj(U.douaa) }));
  await ko(modifier(U.douaa, `clients/${id}`, { aliasCampagnes: Array.from({ length: 11 }, (_, i) => `n${i}`), ...maj(U.douaa) }));
});

// ---------------------------------------------------------------------------
// Alertes : l'assistant peut poster une alerte « suivi » (clé stable)
// ---------------------------------------------------------------------------
test('alertes : l\'assistant crée une alerte de catégorie « suivi » avec clé stable ; hors liste refusée', async () => {
  const d = F.alerteAssistant(U.assistant, { categorie: 'suivi', cle: `suivi:campagne:${nid('x')}`, titre: 'Lien de campagne à confirmer' });
  await ok(creer(U.assistant, `alertes/cle_${d.cle}`, d));
  const e = F.alerteAssistant(U.assistant, { categorie: 'inconnue' });
  await ko(creer(U.assistant, `alertes/cle_${e.cle}`, e));
});
