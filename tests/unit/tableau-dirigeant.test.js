import { test } from 'node:test';
import assert from 'node:assert/strict';
import { construireTableau } from '../../src/core/tableau-dirigeant.js';
import { msDe } from '../../src/core/dates.js';

const today = '2026-12-24';
const now = msDe(today, '17:00');
const H = 3_600_000;
const op = (id, statut, over = {}) => ({ id, statut, clientNom: `C ${id}`, createdAt: now - 30 * H, commandeLe: now - 30 * H, ...over });
const ver = (id, etat, over = {}) => ({ id: `ver_${id}`, sponsorId: id, etat, clientNom: `C ${id}`, plateforme: 'meta', demandeLe: now - 3 * H, ...over });

test('à contrôler : sponsors lancés non vérifiés, écarts de la dernière demande, demandes sans réponse depuis 2 h', () => {
  const t = construireTableau({ now, today, operations: [op('o1', 'lance'), op('o2', 'verifie')],
    demandes: [ver('s1', 'ecart'), ver('s2', 'en_attente'), ver('s3', 'en_attente', { demandeLe: now - H }),
      ver('s4', 'ecart'), { ...ver('s4', 'verifie'), id: 'ver_s4_2' }] });
  assert.deepEqual(t.aControler.map((x) => [x.type, x.id]), [['ecart', 's1'], ['sans_reponse', 's2'], ['lance', 'o1']]);
});
test('dossiers en retard : en attente depuis plus de 24 h et problèmes', () => {
  const t = construireTableau({ now, today, operations: [op('a', 'en_attente'), op('b', 'en_attente', { commandeLe: now - H }),
    op('c', 'probleme', { commandeLe: now - H })], demandes: [] });
  assert.deepEqual(t.retard.map((x) => [x.type, x.id]), [['probleme', 'c'], ['non_lance', 'a']]);
});
test('clôture de caisse : les deux créneaux du jour et les écarts des 7 jours', () => {
  const comptage = { id: `${today}_16h`, date: today, creneau: '16h', nom: 'E', montantDzd: 900, theoriqueDzd: 1000, ecartDzd: -100 };
  const t = construireTableau({ now, today, operations: [], demandes: [], comptages: [comptage], reglages: { heureFermeture: '20:00' } });
  assert.deepEqual(t.caisse.creneaux.map((c) => [c.creneau, c.fait, c.ouvert]), [['16h', true, true], ['fin', false, false]]);
  assert.equal(t.caisse.ecarts.length, 1);
});
