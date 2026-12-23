import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  creerFlux, creerPaginateur, pagesMemoire, enchainerFlux, lecteurAvecRepli, comparerRecentsDabord, LOT_PAGE,
} from '../../src/core/pagination-curseur.js';

const n = (k) => Array.from({ length: k }, (_, i) => ({ id: `d${String(i).padStart(3, '0')}`, i }));

/** Faux serveur : sert `liste` par pages, compte les documents lus et les requêtes, peut échouer sur commande. */
function serveur(liste) {
  const s = { lus: 0, requetes: 0, echecs: 0 };
  let pos = 0;
  s.lirePage = async (taille) => {
    s.requetes += 1;
    if (s.echecs > 0) { s.echecs -= 1; throw Object.assign(new Error('réseau'), { code: 'hors_ligne' }); }
    const docs = liste.slice(pos, pos + taille);
    pos += docs.length;
    s.lus += docs.length;
    return { docs, fin: pos >= liste.length };
  };
  return s;
}

test('lot par défaut : 9 (8 affichés + 1 pour savoir s’il en reste)', () => { assert.equal(LOT_PAGE, 9); });

test('30 documents : l’ouverture ne lit que 9 documents, la page 2 seulement quand on l’ouvre', async () => {
  const s = serveur(n(30));
  const p = creerPaginateur({ flux: creerFlux(s.lirePage) });
  await p.suivante();
  assert.equal(p.items.length, 8);
  assert.equal(p.encore, true);
  assert.equal(s.lus, 9, 'seulement 9 lus à l’ouverture');
  assert.equal(s.requetes, 1);
  await p.suivante();
  assert.equal(p.items.length, 16);
  assert.equal(s.lus, 18);
  assert.deepEqual(p.items.map((x) => x.i), Array.from({ length: 16 }, (_, i) => i), 'ordre conservé, sans doublon');
  assert.equal(p.pages, 2);
});

test('fin de liste : plus de bouton, aucune page relue', async () => {
  const s = serveur(n(10));
  const p = creerPaginateur({ flux: creerFlux(s.lirePage) });
  await p.suivante();
  await p.suivante();
  assert.equal(p.items.length, 10);
  assert.equal(p.encore, false);
  const avant = s.requetes;
  await p.suivante();
  assert.equal(s.requetes, avant, 'rien n’est relu quand tout est déjà là');
  assert.equal(p.items.length, 10);
});

test('exactement 8 : une seule lecture, pas de « Voir plus »', async () => {
  const s = serveur(n(8));
  const p = creerPaginateur({ flux: creerFlux(s.lirePage) });
  await p.suivante();
  assert.deepEqual([p.items.length, p.encore, s.requetes], [8, false, 1]);
});

test('liste vide', async () => {
  const p = creerPaginateur({ flux: creerFlux(serveur([]).lirePage) });
  await p.suivante();
  assert.deepEqual([p.items.length, p.encore, p.erreur], [0, false, null]);
});

test('erreur réseau : les éléments déjà affichés restent, « Réessayer » reprend au même curseur', async () => {
  const s = serveur(n(20));
  const p = creerPaginateur({ flux: creerFlux(s.lirePage) });
  await p.suivante();
  s.echecs = 1;
  await p.suivante();
  assert.equal(p.erreur?.code, 'hors_ligne');
  assert.equal(p.items.length, 9, 'le 9e déjà lu est montré, les 8 premiers restent');
  assert.equal(p.encore, true);
  await p.suivante();
  assert.equal(p.erreur, null);
  assert.equal(p.items.length, 17);
  assert.deepEqual(p.items.map((x) => x.i), Array.from({ length: 17 }, (_, i) => i), 'aucun saut ni doublon après l’erreur');
});

test('erreur dès l’ouverture puis réessai', async () => {
  const s = serveur(n(3));
  s.echecs = 1;
  const p = creerPaginateur({ flux: creerFlux(s.lirePage) });
  await p.suivante();
  assert.ok(p.erreur);
  assert.equal(p.items.length, 0);
  await p.suivante();
  assert.deepEqual([p.erreur, p.items.length, p.encore], [null, 3, false]);
});

test('deux clics rapides : une seule lecture en cours', async () => {
  const s = serveur(n(30));
  const p = creerPaginateur({ flux: creerFlux(s.lirePage) });
  await Promise.all([p.suivante(), p.suivante()]);
  assert.equal(p.items.length, 8);
  assert.equal(s.requetes, 1);
});

test('filtre local : lit par lots jusqu’à remplir la page', async () => {
  const s = serveur(n(100));
  const p = creerPaginateur({ flux: creerFlux(s.lirePage, { filtre: (d) => d.i % 10 === 0 }) });
  await p.suivante();
  assert.deepEqual(p.items.map((x) => x.i), [0, 10, 20, 30, 40, 50, 60, 70]);
  assert.equal(p.encore, true);
  assert.ok(s.lus <= 100);
});

test('fusion de plusieurs sources triées (plus récent d’abord)', async () => {
  const a = [{ id: 'a1', date: '2026-12-10', createdAt: 5 }, { id: 'a2', date: '2026-12-01', createdAt: 1 }];
  const b = [{ id: 'b1', date: '2026-12-10', createdAt: 9 }, { id: 'b2', date: '2026-12-05', createdAt: 3 }, { id: 'b3', date: '2026-11-30', createdAt: 0 }];
  const p = creerPaginateur({ flux: [creerFlux(pagesMemoire(a)), creerFlux(pagesMemoire(b))], comparer: comparerRecentsDabord, taille: 3 });
  await p.suivante();
  assert.deepEqual(p.items.map((x) => x.id), ['b1', 'a1', 'b2']);
  assert.equal(p.encore, true);
  await p.suivante();
  assert.deepEqual(p.items.map((x) => x.id), ['b1', 'a1', 'b2', 'a2', 'b3']);
  assert.equal(p.encore, false);
});

test('fusion : à l’ouverture, chaque source ne lit qu’un lot', async () => {
  const s1 = serveur(n(30).map((x) => ({ ...x, date: `2026-01-${String(30 - x.i).padStart(2, '0')}` })));
  const s2 = serveur(n(30).map((x) => ({ ...x, id: `e${x.i}`, date: `2025-12-${String(30 - x.i).padStart(2, '0')}` })));
  const p = creerPaginateur({ flux: [creerFlux(s1.lirePage), creerFlux(s2.lirePage)], comparer: comparerRecentsDabord });
  await p.suivante();
  assert.equal(p.items.length, 8);
  assert.deepEqual([s1.lus, s2.lus], [9, 9]);
});

test('enchaînement de deux sources (la seconde lue seulement quand la première est finie)', async () => {
  const s1 = serveur(n(3));
  const s2 = serveur(n(20).map((x) => ({ ...x, id: `z${x.i}` })));
  const p = creerPaginateur({ flux: enchainerFlux([creerFlux(s1.lirePage), creerFlux(s2.lirePage)]) });
  await p.suivante();
  assert.deepEqual(p.items.map((x) => x.id), ['d000', 'd001', 'd002', 'z0', 'z1', 'z2', 'z3', 'z4']);
  assert.equal(s2.lus, 9);
});

test('flux.lus : tous les documents lus (pris ou en attente)', async () => {
  const f = creerFlux(serveur(n(30)).lirePage);
  const p = creerPaginateur({ flux: f });
  await p.suivante();
  assert.equal(f.lus.length, 9);
});

test('repli si index manquant : lecture complète une seule fois puis pages en mémoire', async () => {
  let complet = 0;
  const lire = lecteurAvecRepli(
    async () => { throw Object.assign(new Error('The query requires an index'), { code: 'failed-precondition' }); },
    async () => { complet += 1; return n(12).reverse(); },
    { trier: (l) => [...l].sort((a, b) => a.i - b.i), estIndexManquant: (e) => e.code === 'failed-precondition' },
  );
  const p = creerPaginateur({ flux: creerFlux(lire) });
  await p.suivante();
  await p.suivante();
  assert.deepEqual(p.items.map((x) => x.i), Array.from({ length: 12 }, (_, i) => i));
  assert.equal(complet, 1);
  assert.equal(p.encore, false);
  assert.equal(lire.repli, true);
});

test('repli : une autre erreur n’est pas masquée', async () => {
  const lire = lecteurAvecRepli(async () => { throw Object.assign(new Error('x'), { code: 'refuse' }); }, async () => [],
    { estIndexManquant: (e) => e.code === 'failed-precondition' });
  const p = creerPaginateur({ flux: creerFlux(lire) });
  await p.suivante();
  assert.equal(p.erreur?.code, 'refuse');
});

test('comparerRecentsDabord : date, puis heure de création, puis id', () => {
  const l = [{ id: 'a', date: '2026-01-01', createdAt: 1 }, { id: 'b', date: '2026-01-02', createdAt: 0 }, { id: 'c', date: '2026-01-01', createdAt: 2 }, { id: 'd', date: '2026-01-01', createdAt: 2 }];
  assert.deepEqual([...l].sort(comparerRecentsDabord).map((x) => x.id), ['b', 'd', 'c', 'a']);
});
