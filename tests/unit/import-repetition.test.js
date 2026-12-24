// Répétition d'import (27/12) : écarts trouvés avec le jeu inventé (tools/jeu-invente.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { preparerImport } from '../../src/import/index.js';
import { soldesClients } from '../../src/core/debts.js';
import { lignesCaisse } from '../../src/core/ledger.js';
import { transitionOperation, effetDette } from '../../src/core/operations.js';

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

test('commande « à faire » impayée : hors dette à l\'import, facturée au lancement, une seule fois', () => {
  const plan = importer({ clients: [client('c1', 1000), client('c2', 0)], todoTransactions: [
    vente('a', { status: 'pending' }), vente('b', { status: 'pending', paid: true, paidAccount: 'avance', priceDzd: 500 }),
    vente('c', { clientId: 'c2', status: 'pending', paid: true, paidAccount: 'liquide' })] });
  const { clients, operations, ventes, encaissements } = plan.collections;
  const soldesDe = (ops) => soldesClients(clients, ops, ventes, encaissements);
  assert.deepEqual(Object.fromEntries(clients.map((c) => [c.id, c.soldeDzd])), { c1: 1000, c2: 0 });
  assert.deepEqual(Object.fromEntries(soldesDe(operations)), { c1: 1000, c2: 0 });
  assert.deepEqual(plan.rapport.commandesEnAttente, { nb: 2, dzd: 4500 });
  assert.equal(plan.rapport.totaux.detteTotaleDzd, 1000);
  const [a, , c] = ['a', 'b', 'c'].map((id) => operations.find((o) => o.id === id));
  const avec = (op, neuf) => operations.map((o) => (o === op ? neuf : o));
  assert.equal(effetDette(a, lancer(a)), 4000);
  assert.equal(soldesDe(avec(a, lancer(a))).get('c1'), 5000);
  assert.equal(effetDette(c, lancer(c)), 0);                           // payée d'avance en espèces : déjà réglée
  const probleme = { ...a, statut: 'probleme' };
  assert.equal(effetDette(a, probleme), 0);                            // jamais facturée : rien à retirer
  assert.equal(effetDette(probleme, { statut: 'en_attente' }), 0);
  assert.equal(effetDette(probleme, lancer(probleme)), 4000);
  assert.equal(effetDette(lancer(a), { statut: 'probleme' }), -4000);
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
