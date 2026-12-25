// Quota Spark : lectures partagées, et tri par solde des clients fusionnés (le solde affiché).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { partagerEnCours } from '../../src/core/cloture-caisse.js';
import { fluxSoldeAvecFusions, fluxAncienneteAvecFusions } from '../../src/core/fusion-clients.js';
import { creerFlux } from '../../src/core/pagination-curseur.js';

describe('partagerEnCours', () => {
  it('deux appels simultanés = une seule lecture ; un appel suivant relit (jamais de chiffre périmé)', async () => {
    let n = 0;
    const lire = partagerEnCours(async () => { n += 1; return n; });
    assert.deepEqual(await Promise.all([lire('a'), lire('a')]), [1, 1]);
    assert.equal(await lire('a'), 2);
    assert.deepEqual(await Promise.all([lire('a'), lire('b')]), [3, 4]);
  });
  it('un échec n’est pas gardé', async () => {
    let n = 0;
    const lire = partagerEnCours(async () => { n += 1; if (n === 1) throw new Error('réseau'); return n; });
    await assert.rejects(lire('a'));
    assert.equal(await lire('a'), 2);
  });
});

describe('fluxSoldeAvecFusions', () => {
  const clients = [{ id: 'a', soldeDzd: 500 }, { id: 'b', soldeDzd: 300 }, { id: 'c', soldeDzd: 100 }, { id: 'd', soldeDzd: 0 }];
  const flux = () => creerFlux(async () => ({ docs: clients, fin: true }), { lot: 100 });
  const tout = async (f) => { const r = []; while (await f.tete()) r.push(f.prendre().id); return r; };
  it('la cible est rangée selon son solde additionné, sans doublon', async () => {
    const absorbes = new Map([['c', [{ id: 'x', soldeDzd: 350 }]]]);        // c affiche 450
    assert.deepEqual(await tout(fluxSoldeAvecFusions(flux(), absorbes, async () => clients[2])), ['a', 'c', 'b', 'd']);
  });
  it('sans fusion : le flux d’origine ; cible filtrée ou illisible : absente, le reste inchangé', async () => {
    const f = flux();
    assert.equal(fluxSoldeAvecFusions(f, new Map(), async () => null), f);
    const absorbes = new Map([['c', [{ id: 'x', soldeDzd: 350 }]]]);
    assert.deepEqual(await tout(fluxSoldeAvecFusions(flux(), absorbes, async () => clients[2], () => false)), ['a', 'b', 'd']);
  });
});

describe('fluxAncienneteAvecFusions', () => {
  const c = (id, soldeDzd, detteDepuis = null, extra = {}) => ({ id, nomRecherche: id, soldeDzd, detteDepuis, ...extra });
  const source = (id, cible, soldeDzd, detteDepuis = null) => c(id, soldeDzd, detteDepuis, { fusionneDans: cible, archive: true });
  const tout = async (f) => { const r = []; while (await f.tete()) r.push(f.prendre().id); return r; };
  const garder = (x) => !x.archive;
  const flux = (docs) => creerFlux(async () => ({ docs: docs.filter(garder), fin: true }), { lot: 100 });
  const tri = (clients, absorbes) => {
    const doit = (x) => x.soldeDzd > 0 && !!x.detteDepuis;
    const dettes = clients.filter(doit).sort((a, b) => a.detteDepuis.localeCompare(b.detteDepuis));
    const autres = clients.filter((x) => !doit(x)).sort((a, b) => a.nomRecherche.localeCompare(b.nomRecherche));
    return tout(fluxAncienneteAvecFusions(flux(dettes), flux(autres), absorbes,
      async (id) => clients.find((x) => x.id === id), garder));
  };

  it('une cible qui ne doit que par sa fiche absorbée est rangée parmi les dettes, à la date absorbée', async () => {
    const clients = [c('a', 500, '2026-01-10'), c('b', 0), c('m', 300, '2026-03-01'), c('z', 0)];
    const absorbes = new Map([['z', [source('x', 'z', 200, '2026-02-01')]]]);
    assert.deepEqual(await tri(clients, absorbes), ['a', 'z', 'm', 'b']);
  });
  it('la dette absorbée plus ancienne avance la cible, sans doublon', async () => {
    const clients = [c('a', 500, '2026-02-01'), c('m', 300, '2026-03-01'), c('n', 0)];
    const absorbes = new Map([['m', [source('x', 'm', 100, '2026-01-01')]]]);
    assert.deepEqual(await tri(clients, absorbes), ['m', 'a', 'n']);
  });
  it('une cible dont l’avoir absorbé couvre la dette passe parmi les autres, par nom', async () => {
    const clients = [c('a', 0), c('b', 100, '2026-01-01'), c('d', 50, '2026-04-01'), c('e', 0)];
    const absorbes = new Map([['b', [source('x', 'b', -100)]]]);
    assert.deepEqual(await tri(clients, absorbes), ['d', 'a', 'b', 'e']);
  });
});
