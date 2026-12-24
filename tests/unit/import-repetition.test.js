// Répétition d'import (27/12) : écarts trouvés avec le jeu inventé (tools/jeu-invente.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { preparerImport } from '../../src/import/index.js';
import { soldesClients } from '../../src/core/debts.js';
import { lignesCaisse } from '../../src/core/ledger.js';
import { transitionOperation } from '../../src/core/operations.js';

const NOW = Date.UTC(2026, 11, 27, 10);
const importer = (base) => preparerImport(JSON.stringify({ currentTab: 'x', ...base }), { now: NOW, uid: 'u' });
const client = (id, unpaid, x = {}) => ({ id, name: `Fictif ${id}`, unpaid, ...x });
const vente = (id, x = {}) => ({ id, clientId: 'c1', priceDzd: 4000, amount: 20, date: '2026-12-01', buyRate: 250, ...x });
const sortiesUsdt = (ops) => lignesCaisse({ operations: ops }, { depuis: '2026-12-27' }).reduce((s, l) => s + l.sortie, 0);
const lancer = (op) => ({ ...op, ...transitionOperation(op, 'lance', { dateExecution: NOW + 3600000, now: NOW + 3600000, uid: 'u' }) });

test('commande « à faire » importée puis lancée : les dollars sortent de la caisse USDT', () => {
  const [op] = importer({ clients: [client('c1', 0)], todoTransactions: [vente('a', { status: 'pending' })] }).collections.operations;
  assert.equal(sortiesUsdt([op]), 0);
  assert.equal(sortiesUsdt([lancer(op)]), 2000);
});

test('sponsoring « problème » importé puis relancé : les dollars sortent ; « lancé » déjà compté : jamais deux fois', () => {
  const [pb, deja] = importer({ clients: [client('c1', 4000)],
    transactions: [vente('p', { status: 'problem' }), vente('l', { status: 'active' })] }).collections.operations;
  assert.equal(sortiesUsdt([lancer(pb)]), 2000);
  const relance = lancer({ ...deja, statut: 'probleme' });   // déjà consommé par l'ancien CRM
  assert.equal(sortiesUsdt([relance]), 0);
});

test('commande « à faire » non payée : son prix entre dans la dette ; payée : rien ne change', () => {
  const plan = importer({ clients: [client('c1', 1000), client('c2', 0)], todoTransactions: [
    vente('a', { status: 'pending' }), vente('b', { status: 'pending', paid: true, paidAccount: 'avance', priceDzd: 500 }),
    vente('c', { clientId: 'c2', status: 'pending', paid: true, paidAccount: 'liquide' })] });
  const s = Object.fromEntries(plan.collections.clients.map((c) => [c.id, c.soldeDzd]));
  assert.deepEqual(s, { c1: 5500, c2: 0 });
  const { clients, operations, ventes, encaissements } = plan.collections;
  const recalcul = soldesClients(clients, operations, ventes, encaissements);
  for (const c of clients) assert.equal(recalcul.get(c.id), c.soldeDzd, c.id);
  assert.deepEqual(plan.rapport.commandesEnAttente, { nb: 2, dzd: 4500 });
  assert.equal(plan.rapport.totaux.detteTotaleDzd, 5500);
});

test('montant écrit en texte illisible : signalé, plus jamais 0 en silence', () => {
  const plan = importer({ clients: [client('c1', '12 000'), client('c2', ''), client('c3', '1500')] });
  assert.deepEqual(plan.rapport.avertissements.filter((a) => a.code === 'montant_invalide').map((a) => a.id), ['c1']);
});

test('client écarté qui avait un solde : le montant est signalé', () => {
  const plan = importer({ clients: [client('ok', 0), { name: 'Sans id', unpaid: 7000 }, client('a/b', 3000)] });
  assert.deepEqual(plan.rapport.avertissements.filter((a) => a.code === 'client_ecarte_avec_solde').map((a) => a.details.unpaid), [7000, 3000]);
});

test('restauration (notre sauvegarde) : une commande pas encore faite sortira ses dollars, une déjà comptée jamais deux fois', () => {
  const op = (id, statut, x = {}) => ({ id, clientId: 'c1', prixDzd: 1000, budgetUsdCents: 2000, tauxAchat: 250, stockUsd: true, statut,
    date: '2026-12-27', jourExecution: statut === 'en_attente' ? null : '2026-12-27', source: 'app', enregistrePar: 'u', ...x });
  const plan = preparerImport(JSON.stringify({ format: 'hichem-crm', collections: {
    clients: [{ id: 'c1', nom: 'Fictif', soldeOuvertureDzd: 0, soldeDzd: 2000 }], operations: [op('a', 'en_attente'), op('l', 'lance')],
  } }), { now: NOW, uid: 'u' });
  const par = Object.fromEntries(plan.collections.operations.map((o) => [o.id, o]));
  assert.equal(sortiesUsdt([lancer(par.a)]), 2000);
  assert.equal(sortiesUsdt([par.l]), 0);
});
