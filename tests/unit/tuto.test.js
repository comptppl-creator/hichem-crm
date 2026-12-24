import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  VISITES, visitesPour, visiteParId, clesRequises, routeCorrespond, trouverEtape, cleStockage, lireEtat, marquerVue, marquerProposee,
  doitProposerAccueil, normaliser, distanceUn, motCorrespond, chercherFaq, erreursSchemaFaq, idsVisites, ROLES,
} from '../../src/core/tuto.js';
import fr from '../../src/i18n/fr.tuto.js';
import ar from '../../src/i18n/ar.tuto.js';
import frFaq from '../../src/i18n/fr.faq.js';
import arFaq from '../../src/i18n/ar.faq.js';

const memoire = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), _m: m }; };

test('catalogue : ids uniques, étapes bien formées, visite d\'accueil + 6 scénarios', () => {
  assert.equal(new Set(idsVisites()).size, VISITES.length);
  for (const id of ['accueil', 'saisir_sponsor', 'encaisser', 'fin_journee', 'rdv_studio', 'rattacher_page', 'valider_propositions']) assert.ok(visiteParId(id), id);
  for (const v of VISITES) {
    assert.ok(v.etapes.length >= 3, v.id);
    assert.equal(new Set(v.etapes.map((e) => e.id)).size, v.etapes.length, `${v.id} : ids d'étapes`);
    for (const e of v.etapes) {
      assert.ok(e.cible === null || typeof e.cible === 'string');
      assert.ok(['clic', 'suivant'].includes(e.avance));
      if (e.route) assert.match(e.route, /^#\//);
    }
  }
});

test('filtrage par rôle : « valider » réservée à l\'admin ; l\'équipe ne voit pas les visites admin ; rôle inconnu = rien', () => {
  assert.ok(visitesPour('admin').some((v) => v.id === 'valider_propositions'));
  assert.ok(!visitesPour('equipe').some((v) => v.id === 'valider_propositions'));
  assert.ok(visitesPour('equipe').some((v) => v.id === 'accueil'));
  assert.deepEqual(visitesPour('inconnu'), []);
  assert.deepEqual(visitesPour(undefined), []);
});

test('parité fr/ar : mêmes clés, textes non vides, aucune clé manquante pour les visites, jamais de montant USD', () => {
  assert.deepEqual(Object.keys(fr).sort(), Object.keys(ar).sort());
  for (const k of clesRequises()) { assert.ok(fr[k]?.trim(), `fr ${k}`); assert.ok(ar[k]?.trim(), `ar ${k}`); }
  for (const [k, v] of Object.entries({ ...fr, ...ar })) assert.ok(!/\$|\d\s*(usd|dollars?)/i.test(v), `montant USD : ${k}`);
  for (const k of Object.keys(fr)) assert.ok(k.startsWith('tuto.'), k);
});

test('routeCorrespond : chemin et paramètres demandés', () => {
  assert.ok(routeCorrespond('#/clients', '#/clients'));
  assert.ok(routeCorrespond('#/clients?vue=studio', '#/clients'));
  assert.ok(routeCorrespond('#/clients?vue=studio', '#/clients?vue=studio'));
  assert.ok(!routeCorrespond('#/clients', '#/clients?vue=studio'));
  assert.ok(!routeCorrespond('#/clients/abc', '#/clients'));
  assert.ok(routeCorrespond('#/', '#/aujourdhui'));
  assert.ok(routeCorrespond('#/n-importe-quoi', undefined));
});

test('moteur : saute les étapes absentes (avant, milieu, fin) et renvoie -1 s\'il n\'en reste aucune', async () => {
  const etapes = [{ cible: '#a' }, { cible: '#b' }, { cible: null }, { cible: '#d' }];
  const present = (ens) => async (e) => ens.includes(e.cible);
  assert.equal(await trouverEtape(etapes, 0, 1, present(['#a', '#b', '#d'])), 0);
  assert.equal(await trouverEtape(etapes, 0, 1, present(['#d'])), 2); // #a et #b absents → étape centrée (sans cible)
  assert.equal(await trouverEtape(etapes, 3, 1, present([])), -1);
  assert.equal(await trouverEtape(etapes, 4, 1, present(['#a'])), -1);
  assert.equal(await trouverEtape([{ cible: '#a' }, { cible: '#b' }], 0, 1, present(['#b'])), 1);
  assert.equal(await trouverEtape([{ cible: '#a' }, { cible: '#b' }], 0, 1, present([])), -1);
  // marche arrière
  assert.equal(await trouverEtape(etapes, 1, -1, present(['#a'])), 0);
  assert.equal(await trouverEtape([{ cible: '#a' }, { cible: '#b' }], 1, -1, present(['#b'])), 1);
  assert.equal(await trouverEtape([{ cible: '#a' }, { cible: '#b' }], 0, -1, present([])), -1);
});

test('moteur : « preparer » est appelé dans l\'ordre, une fois par étape testée (navigation incluse)', async () => {
  const vus = [];
  const i = await trouverEtape([{ cible: '#a', route: '#/x' }, { cible: '#b' }], 0, 1, async (e) => { vus.push(e.cible); return e.cible === '#b'; });
  assert.equal(i, 1);
  assert.deepEqual(vus, ['#a', '#b']);
});

test('mémorisation : clé par uid, vues cumulées, proposition une seule fois, stockage cassé toléré', () => {
  const m = memoire();
  assert.equal(cleStockage('u1'), 'hichem.tuto.u1');
  assert.deepEqual(lireEtat(m, 'u1'), { vues: [], proposee: false });
  assert.equal(doitProposerAccueil(m, 'u1'), true);
  marquerProposee(m, 'u1');
  assert.equal(doitProposerAccueil(m, 'u1'), false);
  marquerVue(m, 'u1', 'accueil'); marquerVue(m, 'u1', 'accueil'); marquerVue(m, 'u1', 'encaisser');
  assert.deepEqual(lireEtat(m, 'u1').vues, ['accueil', 'encaisser']);
  assert.equal(doitProposerAccueil(m, 'u2'), true, 'autre utilisateur : indépendant');
  const m2 = memoire(); marquerVue(m2, 'u3', 'accueil');
  assert.equal(doitProposerAccueil(m2, 'u3'), false, 'accueil déjà vue : pas de proposition');
  m.setItem(cleStockage('u4'), '{pas du json');
  assert.deepEqual(lireEtat(m, 'u4'), { vues: [], proposee: false });
  m.setItem(cleStockage('u5'), JSON.stringify({ vues: ['a', 3, null], proposee: 'oui' }));
  assert.deepEqual(lireEtat(m, 'u5'), { vues: ['a'], proposee: false });
  const casse = { getItem() { throw new Error('x'); }, setItem() { throw new Error('x'); } };
  assert.doesNotThrow(() => { marquerVue(casse, 'u', 'accueil'); marquerProposee(casse, 'u'); });
  assert.deepEqual(lireEtat(casse, 'u'), { vues: [], proposee: false });
  assert.equal(doitProposerAccueil(null, 'u'), true);
  assert.equal(doitProposerAccueil(m, ''), false);
  assert.equal(m._m.has('hichem.tuto.'), false);
});

test('FAQ : normalisation (accents, casse, apostrophes, ponctuation, arabe)', () => {
  assert.equal(normaliser('  Où voir l’Équipe ?! '), 'ou voir l equipe');
  assert.equal(normaliser('Qu\'est-ce que… ÇA'), 'qu est ce que ca');
  assert.equal(normaliser('إضافة'), 'اضافه');
  assert.ok(distanceUn('paiement', 'paiment') && distanceUn('client', 'cleint') && distanceUn('abc', 'abd') && !distanceUn('abc', 'xyz'));
  assert.ok(motCorrespond('sponso', 'sponsoring') && !motCorrespond('ab', 'abc') && motCorrespond('pyement', 'paiement') === false);
});

test('FAQ : recherche tolérante aux fautes, filtrée par rôle, classée', () => {
  const r = chercherFaq(frFaq, 'equipe', 'paiment recu');
  assert.ok(r.some((x) => x.id === 'faq_encaisser'), r.map((x) => x.id).join());
  assert.ok(chercherFaq(frFaq, 'equipe', 'SPONSORING nouveaux').some((x) => x.id === 'faq_nouveau_sponsor'));
  assert.ok(chercherFaq(frFaq, 'admin', 'valider propositoin').some((x) => x.id === 'faq_a_valider'));
  assert.ok(!chercherFaq(frFaq, 'equipe', 'valider propositoin').some((x) => x.id === 'faq_a_valider'), 'équipe : entrée admin masquée');
  assert.deepEqual(chercherFaq(frFaq, 'admin', 'zzzqqq'), []);
  assert.deepEqual(chercherFaq(frFaq, 'admin', '   '), []);
  assert.ok(chercherFaq(arFaq, 'equipe', 'تحصيل دفعه').some((x) => x.id === 'faq_encaisser'));
});

test('FAQ : schéma (id unique, rôles valides, visite existante, q/r non vides, texte brut sans montant USD) et parité fr/ar', () => {
  assert.deepEqual(erreursSchemaFaq(frFaq), []);
  assert.deepEqual(erreursSchemaFaq(arFaq), []);
  assert.ok(frFaq.length >= 6);
  assert.deepEqual(frFaq.map((x) => x.id).sort(), arFaq.map((x) => x.id).sort());
  for (const x of frFaq) {
    const y = arFaq.find((z) => z.id === x.id);
    assert.deepEqual(y.roles, x.roles, `${x.id} : rôles`);
    assert.equal(y.visite, x.visite, `${x.id} : visite`);
    assert.ok(x.roles.every((r) => ROLES.includes(r)));
  }
  // le contrôle détecte bien les fautes
  const mauvais = [{ id: 'faq_a', roles: ['x'], visite: 'inconnue', q: '', r: '<b>5 USD</b>', mots: [] }, { id: 'faq_a', roles: ['admin'], visite: null, q: 'q', r: 'r', mots: [] }];
  const e = erreursSchemaFaq(mauvais).join(' | ');
  for (const mot of ['rôles invalides', 'visite inconnue', 'question vide', 'HTML interdit', 'en double', 'dollars']) assert.match(e, new RegExp(mot));
});
