import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planTaux, ligneQuotidienne, palierAu } from '../../src/core/sponsors-ouverts.js';

const sp = { id: 'so_1', clientId: 'c1', statut: 'actif', debut: '2027-01-29', paliers: [{ du: '2027-01-29', budgetUsdCents: 1000, tauxVente: 357, parUid: 'a', le: 1 }] };
const l = (jour, usdCents = 1000) => ({ id: `so_1_${jour}`, sponsorId: 'so_1', jour, usdCents, tauxVente: 357, dzd: Math.round(usdCents * 357 / 100) });
const lignes = [l('2027-01-30'), l('2027-01-31'), l('2027-02-01'), l('2027-02-02', 500)];
const ctx = { today: '2027-02-03', depuis: null, verrou: '2027-02-01', uid: 'adm', now: 9 };

test('globalité : recalcule les jours des mois ouverts ; les mois clos ne bougent pas', () => {
  const p = planTaux(sp, lignes, { ...ctx, tauxVente: 300, portee: 'tout' });
  assert.deepEqual(p.lignes.map((x) => [x.id.slice(5), x.dzd, x.tauxVente]), [['2027-02-01', 3000, 300], ['2027-02-02', 1500, 300]]);
  assert.deepEqual([p.avantDzd, p.apresDzd, p.delta, p.nbClos], [3570 * 3 + 1785, 3570 * 2 + 4500, -855, 2]);
  assert.equal(ligneQuotidienne({ ...sp, paliers: p.paliers }, '2027-02-03', { uid: 'a', now: 1 }).tauxVente, 300);
});

test('jours à venir : nouveau palier demain au budget en vigueur, rien de facturé ne change', () => {
  const p = planTaux(sp, lignes, { ...ctx, tauxVente: 300, portee: 'avenir' });
  assert.deepEqual([p.lignes, p.delta, p.du], [[], 0, '2027-02-04']);
  assert.deepEqual([palierAu({ paliers: p.paliers }, '2027-02-03').tauxVente, palierAu({ paliers: p.paliers }, '2027-02-04').tauxVente], [357, 300]);
  assert.equal(p.paliers[1].budgetUsdCents, 1000);
});

test('refus : taux invalide ou identique, sponsor clôturé, jours à venir sur un sponsor arrêté', () => {
  const k = (code) => (e) => e.code === code;
  assert.throws(() => planTaux(sp, lignes, { ...ctx, tauxVente: 0, portee: 'tout' }), k('taux_invalide'));
  assert.throws(() => planTaux(sp, lignes, { ...ctx, tauxVente: 357, portee: 'avenir' }), k('taux_identique'));
  assert.throws(() => planTaux({ ...sp, statut: 'cloture' }, lignes, { ...ctx, tauxVente: 300, portee: 'tout' }), k('transition_interdite'));
  assert.throws(() => planTaux({ ...sp, statut: 'arrete' }, lignes, { ...ctx, tauxVente: 300, portee: 'avenir' }), k('transition_interdite'));
});
