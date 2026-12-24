// Lot 5 — journal des modifications (montants et statuts) : calcul des différences et écriture qui ne bloque jamais.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { changementsDe, entreeJournal, consigner, observer, filtrerEntrees, ACTION_VALEURS } from '../../src/core/journal-modifs.js';

describe('changementsDe', () => {
  it('ne garde que les montants et statuts qui changent', () => {
    assert.deepEqual(changementsDe(
      { prixDzd: 100, statut: 'lance', note: 'a', updatedAt: 1 },
      { prixDzd: 150, statut: 'lance', note: 'b', updatedAt: 2 }),
    [{ champ: 'prixDzd', avant: 100, apres: 150 }]);
  });
  it('création et suppression', () => {
    assert.deepEqual(changementsDe(null, { montantDzd: 5, nom: 'x' }), [{ champ: 'montantDzd', avant: null, apres: 5 }]);
    assert.deepEqual(changementsDe({ statut: 'termine' }, null), [{ champ: 'statut', avant: 'termine', apres: null }]);
  });
  it('création / suppression : les zéros et les « faux » ne sont pas du bruit à consigner', () => {
    assert.deepEqual(changementsDe(null, { soldeDzd: 0, soldeOuvertureDzd: 0, archive: false }), []);
    assert.deepEqual(changementsDe({ soldeDzd: 0, prixDzd: 3 }, null), [{ champ: 'prixDzd', avant: 3, apres: null }]);
  });
  it('un oui/non n’est pas un montant (stockUsd), mais reste un statut (actif)', () => {
    assert.deepEqual(changementsDe({ stockUsd: false, actif: true }, { stockUsd: true, actif: false }), [{ champ: 'actif', avant: true, apres: false }]);
  });
  it('descend dans les objets et les listes (réglages, paliers)', () => {
    assert.deepEqual(changementsDe(
      { caisses: { liquideDzd: 0, depuis: '2026-01-01' }, paliers: [{ budgetUsdCents: 500 }] },
      { caisses: { liquideDzd: 9, depuis: '2026-02-01' }, paliers: [{ budgetUsdCents: 500 }, { budgetUsdCents: 700 }] }),
    [{ champ: 'caisses.liquideDzd', avant: 0, apres: 9 }, { champ: 'paliers.1.budgetUsdCents', avant: null, apres: 700 }]);
  });
  it('suit les taux, les drapeaux de statut ; ignore les horodatages ; borne la taille', () => {
    assert.deepEqual(changementsDe({ tauxAchat: 250, actif: true, statutLe: 1 }, { tauxAchat: 255, actif: false, statutLe: 2 }).map((c) => c.champ),
      ['actif', 'tauxAchat']);
    const gros = Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`m${i}Dzd`, i]));
    assert.equal(changementsDe(null, gros).length, 30);
  });
});

describe('entreeJournal', () => {
  it('rien à consigner → null ; sinon au plus 7 champs (les règles en admettent 8)', () => {
    assert.equal(entreeJournal({ col: 'clients', id: 'c', avant: { nom: 'a' }, apres: { nom: 'b' } }, { uid: 'u', ts: 1 }), null);
    assert.equal(entreeJournal({ col: 'journal', id: 'j', avant: null, apres: { montantDzd: 1 } }, { uid: 'u', ts: 1 }), null);
    assert.deepEqual(entreeJournal({ col: 'clients', id: 'c', avant: { nom: 'N', soldeDzd: 0 }, apres: { nom: 'N', soldeDzd: 4 } }, { uid: 'u', ts: 1 }), {
      ts: 1, uid: 'u', action: ACTION_VALEURS, col: 'clients', refId: 'c', details: { op: 'modification', nom: 'N' },
      changements: [{ champ: 'soldeDzd', avant: 0, apres: 4 }],
    });
  });
});

describe('observer (transaction)', () => {
  const faux = (docs) => {
    const ecrits = [];
    return { ecrits, tx: {
      get: async (r) => ({ exists: () => r.path in docs, data: () => docs[r.path] }),
      set: (...a) => ecrits.push(['set', ...a]), update: (...a) => ecrits.push(['update', ...a]), delete: (...a) => ecrits.push(['delete', ...a]),
    } };
  };
  it('relève avant/après sans changer les écritures', async () => {
    const f = faux({ 'clients/c': { soldeDzd: 1, nom: 'N' }, 'ventes/v': { prixDzd: 7 } });
    const notes = new Map();
    const tx = observer(f.tx, notes);
    await tx.get({ path: 'clients/c' });
    await tx.get({ path: 'ventes/v' });
    tx.update({ path: 'clients/c' }, { soldeDzd: 2 });
    tx.delete({ path: 'ventes/v' });
    tx.set({ path: 'depenses/d' }, { montantDzd: 3 });
    assert.equal(f.ecrits.length, 3);
    assert.deepEqual([...notes.values()].map((n) => [n.col, n.id, n.avant?.soldeDzd ?? n.avant?.prixDzd ?? null, n.apres?.soldeDzd ?? n.apres?.montantDzd ?? null]),
      [['clients', 'c', 1, 2], ['ventes', 'v', 7, null], ['depenses', 'd', null, 3]]);
  });
  it('mise à jour sans lecture préalable : valeur « avant » inconnue, jamais inventée', () => {
    const notes = new Map();
    observer(faux({}).tx, notes).update({ path: 'clients/c' }, { soldeDzd: 2 });
    const e = entreeJournal([...notes.values()][0], { uid: 'u', ts: 1 });
    assert.equal(e.details.op, 'modification');
    assert.deepEqual(e.changements, [{ champ: 'soldeDzd', avant: null, apres: 2 }]);
  });
});

describe('consigner ne bloque jamais', () => {
  const notes = [{ col: 'ventes', id: 'v', avant: null, apres: { prixDzd: 1 } }];
  const meta = { uid: 'u', ts: 1 };
  it('écriture refusée', async () => {
    await consigner(notes, meta, async () => { throw new Error('permission-denied'); });
    await consigner(notes, meta, () => { throw new Error('synchrone'); });
  });
  it('écriture qui ne répond pas (hors ligne)', async () => {
    const t = Date.now();
    await consigner(notes, meta, () => new Promise(() => {}), 30);
    assert.ok(Date.now() - t < 1000);
  });
});

describe('filtrerEntrees', () => {
  const l = [
    { uid: 'a', col: 'ventes', refId: 'v1', details: { nom: 'Élodie' }, changements: [{ champ: 'prixDzd' }] },
    { uid: 'b', col: 'operations', refId: 'o1', details: {}, changements: [{ champ: 'statut' }] },
  ];
  it('par auteur, type, nature et recherche', () => {
    assert.deepEqual(filtrerEntrees(l, { uid: 'b' }).map((e) => e.refId), ['o1']);
    assert.deepEqual(filtrerEntrees(l, { col: 'ventes' }).map((e) => e.refId), ['v1']);
    assert.deepEqual(filtrerEntrees(l, { nature: 'statut' }).map((e) => e.refId), ['o1']);
    assert.deepEqual(filtrerEntrees(l, { nature: 'montant' }).map((e) => e.refId), ['v1']);
    assert.deepEqual(filtrerEntrees(l, { recherche: 'elodie' }).map((e) => e.refId), ['v1']);
  });
});
