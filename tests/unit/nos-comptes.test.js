// « Nos comptes à sponsoriser » : la dépense créée, les contrôles de date et la liste par compte (données fictives).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { depenseCompte, erreursLancement, lancementsDe, estDepenseCompte } from '../../src/core/nos-comptes.js';

const compte = { id: 'nc_1', nom: 'Page Fictive' };

test('la dépense : pub pour nous, caisse usdt, DA = dollars × taux d\'achat ; ni client ni vente', () => {
  const d = depenseCompte({ compte, usdCents: 1250, date: '2026-12-20', taux: 240 });
  assert.deepEqual(d, { date: '2026-12-20', categorie: 'pub_interne', libelle: 'Pub pour nous — Page Fictive', caisse: 'usdt', montantDzd: 3000, montantUsdCents: 1250, note: 'compte:nc_1' });
  assert.equal(estDepenseCompte(d), true);
  assert.equal(estDepenseCompte({ note: '' }), false);
});

test('date future, mois clos, avant l\'ouverture des caisses, montant nul : refusés', () => {
  const ctx = { today: '2026-12-27', depuis: '2026-11-01', verrouCompta: '2026-12-01' };
  const codes = (s) => erreursLancement(s, ctx).map((e) => `${e.champ}:${e.code}`);
  assert.deepEqual(codes({ usdCents: 100, date: '2026-12-27' }), []);
  assert.deepEqual(codes({ usdCents: 100, date: '2026-12-28' }), ['date:date_future']);
  assert.deepEqual(codes({ usdCents: 100, date: '2026-11-30' }), ['date:date_verrouillee']);
  assert.deepEqual(codes({ usdCents: 0, date: '2026-12-02' }), ['montant:positif_attendu']);
});

test('par compte : les annulés restent listés, marqués, et ne comptent pas', () => {
  const l = lancementsDe('nc_1', [
    { id: 'a', note: 'compte:nc_1', montantUsdCents: 500, date: '2026-12-01', createdAt: 1 },
    { id: 'b', note: 'compte:nc_1', montantUsdCents: 700, date: '2026-12-02', createdAt: 2 },
    { id: 'inv_a', inverseDe: 'a', note: 'erreur', montantUsdCents: -500, date: '2026-12-01', createdAt: 3 },
    { id: 'c', note: 'compte:nc_2', montantUsdCents: 900, date: '2026-12-02', createdAt: 4 },
  ]);
  assert.deepEqual(l.lignes.map((x) => [x.id, x.annule]), [['b', false], ['a', true]]);
  assert.equal(l.totalUsdCents, 700);
});
