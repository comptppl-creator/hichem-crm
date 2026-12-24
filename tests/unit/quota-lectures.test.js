// Quota Spark : lectures partagées, et tri par solde des clients fusionnés (le solde affiché).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { partagerEnCours } from '../../src/core/cloture-caisse.js';
import { fluxSoldeAvecFusions } from '../../src/core/fusion-clients.js';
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
