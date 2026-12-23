import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  TAILLE_PAGE, TAILLE_MOBILE, TAILLE_COMBO, ELLIPSE, taillePage, nombrePages, pageValide, page, pagesAffichees,
  pageApresChangementTaille, tranche,
} from '../../src/core/pagination.js';

const n = (k) => Array.from({ length: k }, (_, i) => i);
const E = ELLIPSE;

test('tailles : 8 sur grand écran, 5 sur écran étroit (≤ 640 px)', () => {
  assert.equal(TAILLE_PAGE, 8);
  assert.equal(TAILLE_MOBILE, 5);
  assert.equal(taillePage(1280), 8);
  assert.equal(taillePage(641), 8);
  assert.equal(taillePage(640), 5, '640 px est étroit (max-width: 640px)');
  assert.equal(taillePage(390), 5);
  assert.equal(taillePage(1), 5);
});
test('taillePage : largeur inconnue ou invalide → 8', () => {
  for (const v of [undefined, null, NaN, 0, -3, 'x']) assert.equal(taillePage(v), 8);
});

test('nombrePages : liste vide = 1 page ; arrondi par excès', () => {
  assert.equal(nombrePages(0, 8), 1);
  assert.equal(nombrePages(1, 8), 1);
  assert.equal(nombrePages(8, 8), 1);
  assert.equal(nombrePages(9, 8), 2);
  assert.equal(nombrePages(94, 8), 12);
  assert.equal(nombrePages(94, 5), 19);
  assert.equal(nombrePages(NaN, 8), 1);
  assert.equal(nombrePages(20, 0), 3, 'taille invalide → 8');
});

test('pageValide : bornée dans [1, pages]', () => {
  assert.equal(pageValide(0, 5), 1);
  assert.equal(pageValide(-4, 5), 1);
  assert.equal(pageValide(9, 5), 5);
  assert.equal(pageValide(3.7, 5), 3);
  assert.equal(pageValide(NaN, 5), 1);
});

test('page : 94 éléments, 8 par page → 12 pages, dernière de 6', () => {
  const p1 = page(n(94), 1, 8);
  assert.deepEqual([p1.visibles.length, p1.pages, p1.total, p1.debut, p1.fin, p1.page], [8, 12, 94, 1, 8, 1]);
  const p2 = page(n(94), 2, 8);
  assert.deepEqual([p2.debut, p2.fin], [9, 16], 'compteur « 9–16 sur 94 »');
  assert.deepEqual(p2.visibles, [8, 9, 10, 11, 12, 13, 14, 15]);
  const p12 = page(n(94), 12, 8);
  assert.deepEqual([p12.visibles.length, p12.debut, p12.fin], [6, 89, 94]);
});
test('page : 5 par page (mobile)', () => {
  const p = page(n(94), 3, 5);
  assert.deepEqual([p.debut, p.fin, p.pages, p.visibles.length], [11, 15, 19, 5]);
});
test('page : limites 0 / 1 / 2 pages', () => {
  const v = page([], 1, 8);
  assert.deepEqual([v.visibles, v.pages, v.debut, v.fin, v.page, v.total], [[], 1, 0, 0, 1, 0]);
  const un = page(n(8), 1, 8);
  assert.deepEqual([un.pages, un.visibles.length, un.debut, un.fin], [1, 8, 1, 8]);
  const deux = page(n(9), 2, 8);
  assert.deepEqual([deux.pages, deux.visibles, deux.debut, deux.fin], [2, [8], 9, 9]);
  const exact = page(n(16), 2, 8);
  assert.deepEqual([exact.pages, exact.visibles.length], [2, 8]);
});
test('page : numéro hors limites ramené, entrées invalides sans erreur', () => {
  assert.equal(page(n(20), 99, 8).page, 3);
  assert.equal(page(n(20), 0, 8).page, 1);
  assert.equal(page(n(20), -2, 8).page, 1);
  assert.equal(page(null, 1, 8).total, 0);
  assert.equal(page(n(20), 1, 0).visibles.length, 8, 'taille invalide → 8');
  assert.equal(page(n(20), NaN, 8).page, 1);
});
test('page : une page qui n’existe plus (liste raccourcie) revient à la dernière', () => {
  assert.equal(page(n(17), 3, 8).page, 3);
  assert.equal(page(n(16), 3, 8).page, 2, 'une ligne validée a fait disparaître la page 3');
  assert.deepEqual(page(n(16), 3, 8).visibles, [8, 9, 10, 11, 12, 13, 14, 15]);
});

test('pagesAffichees : 0 à 5 pages, tout est montré', () => {
  assert.deepEqual(pagesAffichees(1, 0), []);
  assert.deepEqual(pagesAffichees(1, 1), [1]);
  assert.deepEqual(pagesAffichees(2, 2), [1, 2]);
  assert.deepEqual(pagesAffichees(3, 5), [1, 2, 3, 4, 5]);
});
test('pagesAffichees : 6 pages, aucune ellipse inutile', () => {
  for (let c = 1; c <= 6; c += 1) assert.deepEqual(pagesAffichees(c, 6).filter((x) => x === E), [], `c=${c}`);
  assert.deepEqual(pagesAffichees(1, 6), [1, 2, 3, 4, 5, 6]);
});
test('pagesAffichees : 12 pages, courante au début / au milieu / à la fin', () => {
  assert.deepEqual(pagesAffichees(1, 12), [1, 2, 3, 4, E, 12]);
  assert.deepEqual(pagesAffichees(3, 12), [1, 2, 3, 4, E, 12]);
  assert.deepEqual(pagesAffichees(4, 12), [1, 2, 3, 4, 5, E, 12]);
  assert.deepEqual(pagesAffichees(6, 12), [1, E, 5, 6, 7, E, 12]);
  assert.deepEqual(pagesAffichees(9, 12), [1, E, 8, 9, 10, 11, 12]);
  assert.deepEqual(pagesAffichees(10, 12), [1, E, 9, 10, 11, 12]);
  assert.deepEqual(pagesAffichees(12, 12), [1, E, 9, 10, 11, 12]);
});
test('pagesAffichees : toujours première, dernière et courante ; jamais deux ellipses de suite ni une ellipse pour un seul numéro', () => {
  for (const total of [6, 7, 8, 12, 19, 50]) {
    for (let c = 1; c <= total; c += 1) {
      const r = pagesAffichees(c, total);
      assert.equal(r[0], 1);
      assert.equal(r.at(-1), total);
      assert.ok(r.includes(c), `courante ${c}/${total}`);
      const nombres = r.filter((x) => x !== E);
      assert.deepEqual(nombres, [...nombres].sort((a, b) => a - b));
      assert.equal(new Set(nombres).size, nombres.length);
      r.forEach((x, i) => {
        if (x !== E) return;
        assert.notEqual(r[i - 1], E);
        assert.equal(r[i + 1] - r[i - 1] > 2, true, `ellipse inutile ${c}/${total}`);
      });
      if (c > 1) assert.ok(r.includes(c - 1)); // voisine précédente
      if (c < total) assert.ok(r.includes(c + 1)); // voisine suivante
    }
  }
});
test('pagesAffichees : courante invalide → première page', () => {
  assert.deepEqual(pagesAffichees(0, 12), pagesAffichees(1, 12));
  assert.deepEqual(pagesAffichees(99, 12), pagesAffichees(12, 12));
});

test('changement de taille 8 → 5 : le premier élément visible reste visible', () => {
  // page 2 à 8/page = éléments 9..16 ; premier = rang 9 (index 8) → 5/page : page 2 (index 5..9)
  assert.equal(pageApresChangementTaille(2, 8, 5), 2);
  // page 3 à 8/page : premier index 16 → 5/page : page 4 (index 15..19)
  assert.equal(pageApresChangementTaille(3, 8, 5), 4);
  const avant = page(n(94), 3, 8);
  const apres = page(n(94), pageApresChangementTaille(3, 8, 5), 5);
  assert.ok(apres.visibles.includes(avant.visibles[0]));
});
test('changement de taille 5 → 8', () => {
  assert.equal(pageApresChangementTaille(4, 5, 8), 2); // premier index 15 → page 2 (8..15)
  const avant = page(n(94), 7, 5);
  const apres = page(n(94), pageApresChangementTaille(7, 5, 8), 8);
  assert.ok(apres.visibles.includes(avant.visibles[0]));
  assert.equal(pageApresChangementTaille(1, 5, 8), 1);
  assert.equal(pageApresChangementTaille(1, 8, 5), 1);
  assert.equal(pageApresChangementTaille(3, 8, 8), 3, 'même taille : inchangé');
});
test('changement de taille : toujours le premier élément visible, sur toutes les pages', () => {
  for (const [a, b] of [[8, 5], [5, 8]]) {
    const total = 94;
    for (let p = 1; p <= nombrePages(total, a); p += 1) {
      const premier = page(n(total), p, a).visibles[0];
      assert.ok(page(n(total), pageApresChangementTaille(p, a, b), b).visibles.includes(premier), `${a}→${b} page ${p}`);
    }
  }
});

test('tranche (menu déroulant) : 7 options à la fois', () => {
  assert.equal(TAILLE_COMBO, 7);
  const r = tranche(n(100));
  assert.equal(r.visibles.length, 7);
  assert.deepEqual([r.reste, r.total, r.suivant], [93, 100, 7]);
  const f = tranche(n(10), 14);
  assert.deepEqual([f.visibles.length, f.reste, f.suivant], [10, 0, 0]);
  assert.deepEqual(tranche([]).visibles, []);
  assert.equal(tranche(null).total, 0);
  assert.equal(tranche(n(20), NaN).visibles.length, 7);
});

import { nombrePagesCurseur } from '../../src/core/pagination.js';
test('nombrePagesCurseur : tout lu → exact ; sinon au moins une page de plus ; total connu → total', () => {
  assert.equal(nombrePagesCurseur({ charges: 0, encore: false, taille: 8 }), 1);
  assert.equal(nombrePagesCurseur({ charges: 8, encore: false, taille: 8 }), 1);
  assert.equal(nombrePagesCurseur({ charges: 9, encore: false, taille: 8 }), 2);
  assert.equal(nombrePagesCurseur({ charges: 8, encore: true, taille: 8 }), 2, 'un 9e existe');
  assert.equal(nombrePagesCurseur({ charges: 16, encore: true, taille: 8 }), 3);
  assert.equal(nombrePagesCurseur({ charges: 8, encore: true, total: 94, taille: 8 }), 12);
  assert.equal(nombrePagesCurseur({ charges: 8, encore: true, total: 94, taille: 5 }), 19);
  assert.equal(nombrePagesCurseur({ charges: 8, encore: true, total: 3, taille: 8 }), 2, 'total périmé : jamais moins que ce qui est lu');
  assert.equal(nombrePagesCurseur({ charges: 20, encore: false, total: 94, taille: 8 }), 3, 'tout lu : le total connu est ignoré');
});
