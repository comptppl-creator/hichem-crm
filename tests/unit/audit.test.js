// Régressions trouvées lors de la revue indépendante (décembre 2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import { usdCentsVersDzd, dzdVersUsdCents } from '../../src/core/money.js';

test('audit : usdCentsVersDzd arrondit exactement les demis (pas d’erreur flottante)', () => {
  // 75 $ à 256,02 = 19 201,50 DA exactement → 19 202 (demi s'éloignant de zéro)
  assert.equal(usdCentsVersDzd(7500, 256.02), 19202);
  assert.equal(usdCentsVersDzd(5000, 256.03), 12802);
  assert.equal(usdCentsVersDzd(1250, 101.32), 1267);
  assert.equal(usdCentsVersDzd(-7500, 256.02), -19202);
});

test('audit : dzdVersUsdCents arrondit exactement les demis', () => {
  // 161 DA / 257,6 = 0,625 $ = 62,5 c → 63
  assert.equal(dzdVersUsdCents(161, 257.6), 63);
  assert.equal(dzdVersUsdCents(25000, 250), 10000);
});

import { doublonEncaissement } from '../../src/core/debts.js';

test('audit D4 : doublon d’encaissement (même client, montant, caisse, < 15 min)', () => {
  const now = Date.UTC(2026, 11, 17, 10, 0);
  const encs = [
    { id: 'e1', clientId: 'c1', montantDzd: 5000, caisse: 'liquide', createdAt: now - 5 * 60_000 },
    { id: 'e2', clientId: 'c1', montantDzd: 5000, caisse: 'liquide', createdAt: now - 60 * 60_000 },
    { id: 'e3', clientId: 'c2', montantDzd: 5000, caisse: 'liquide', createdAt: now - 60_000 },
  ];
  assert.deepEqual(doublonEncaissement({ clientId: 'c1', montantDzd: 5000, caisse: 'liquide' }, encs, { now }),
    { encaissementId: 'e1', minutes: 5, n: 1 });
  assert.equal(doublonEncaissement({ clientId: 'c1', montantDzd: 5000, caisse: 'baridimob' }, encs, { now }), null);
  assert.equal(doublonEncaissement({ clientId: 'c1', montantDzd: 4000, caisse: 'liquide' }, encs, { now }), null);
  assert.equal(doublonEncaissement({ clientId: 'c1', montantDzd: 5000, caisse: 'liquide' }, encs, { now, doublonMinutes: 2 }), null);
});

import { preparerImport } from '../../src/import/index.js';

test('audit : la restauration (format N) garde l’auteur d’origine d’un sponsoring dans `ancien`', () => {
  const now = Date.UTC(2026, 11, 17, 10, 0);
  const sauvegarde = { format: 'hichem-crm', version: 1, exporteLe: now, collections: {
    clients: [{ id: 'cli_a', nom: 'A', soldeDzd: 1000, soldeOuvertureDzd: 0 }],
    operations: [{ id: 'ope_a', clientId: 'cli_a', prixDzd: 1000, statut: 'en_attente', executePar: 'douaa',
      enregistrePar: 'uid_douaa', source: 'app', createdAt: now - 1000 }],
  } };
  const plan = preparerImport(JSON.stringify(sauvegarde), { nomFichier: 's.json', now, uid: 'uid_admin', importExistant: false });
  const op = plan.collections.operations[0];
  assert.equal(op.enregistrePar, 'uid_admin');
  assert.equal(op.ancien.enregistrePar, 'uid_douaa');
  assert.equal(op.executePar, 'douaa');
});
