import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evenementsSite, JOURS_NOTIF } from '../../src/core/notif-site.js';
import { lignesAnnulees } from '../../src/core/pont-site.js';

const now = Date.UTC(2026, 11, 25, 12);
const J = 86_400_000;
const c = (id, o) => ({ id, statut: 'pending', creeLe: now - 1000, acompteDzd: 0, acompteLe: 0, annuleeLe: 0, remboursee: false, client: { nom: `N ${id}`, telephone: '' },
  lignes: [{ index: 0, service: 'studio', libelle: 'Studio', prixDzd: 8000, rdv: { date: '2026-12-28', heure: '10:00', dureeMin: 60, debut: 600, fin: 660 } }], ...o });

test('demande, acompte, annulation : une clé stable par événement, plus récent d’abord', () => {
  const l = evenementsSite([c('a'), c('b', { statut: 'confirmed', acompteDzd: 3000, acompteLe: now - 500 }), c('d', { statut: 'cancelled', annuleeLe: now - 100 })], now);
  assert.deepEqual(l.map((e) => e.cle), ['annulation:d', 'acompte:b', 'demande:a']);
  assert.equal(l[1].montantDzd, 3000);
});

test('rien pour le passé lointain, ni pour une commande sans événement', () => {
  const vieux = now - (JOURS_NOTIF + 1) * J;
  assert.deepEqual(evenementsSite([c('a', { statut: 'confirmed', acompteDzd: 3000, acompteLe: vieux }), c('b', { statut: 'cancelled', annuleeLe: vieux }), c('d', { statut: 'done' })], now), []);
  assert.deepEqual(evenementsSite(null, now), []);
});

test('lignesAnnulees : seulement les annulées, avec l’acompte', () => {
  const l = lignesAnnulees([c('a'), c('d', { statut: 'cancelled', acompteDzd: 2000, annuleeLe: now })]);
  assert.deepEqual(l.map((x) => [x.orderId, x.statut, x.acompteDzd, x.remboursee, x.date]), [['d', 'annule', 2000, false, '2026-12-28']]);
});
