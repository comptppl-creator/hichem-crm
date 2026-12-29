import test from 'node:test';
import assert from 'node:assert/strict';
import { dimensionsReduites, cachetValide, cachetImprimable, CACHET_MAX_CARACTERES } from '../../src/core/cachet.js';
import { donneesBonPaiement, numeroBonPaiement } from '../../src/core/bon-paiement.js';

const IMG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

test('cachet : réduction proportionnelle, jamais agrandie', () => {
  assert.deepEqual(dimensionsReduites(2000, 1000), { largeur: 400, hauteur: 200 });
  assert.deepEqual(dimensionsReduites(100, 50), { largeur: 100, hauteur: 50 });
  assert.deepEqual(dimensionsReduites(0, 10), { largeur: 0, hauteur: 0 });
  assert.deepEqual(dimensionsReduites(5000, 1), { largeur: 400, hauteur: 1 });
});

test('cachet : seules les images png / jpeg / webp en data URL bornées sont valides', () => {
  assert.equal(cachetValide(IMG), true);
  for (const v of [null, undefined, '', 12, 'http://x/c.png', 'data:text/html;base64,AAAA', 'data:image/svg+xml;base64,AAAA',
    `data:image/png;base64,${'A'.repeat(CACHET_MAX_CARACTERES)}`, 'data:image/png;base64,<script>']) assert.equal(cachetValide(v), false);
  assert.equal(cachetImprimable(IMG), IMG);
  assert.equal(cachetImprimable('http://x'), null);
});

test('bon de paiement : numéro stable, bénéficiaire, montant, motif, cachet ; refusé sans montant', () => {
  const dep = { id: 'dep_1', date: '2027-01-05', categorie: 'salaire', libelle: 'Salaire janvier', note: 'Salaire janvier', caisse: 'liquide', montantDzd: 30000, periode: '2027-01' };
  const b = donneesBonPaiement({ depense: dep, employe: { nom: 'Employé Test' }, reglages: { entreprise: { nom: 'Agence Test' } }, cachet: IMG });
  assert.equal(b.numero, numeroBonPaiement(dep));
  assert.match(b.numero, /^BP-20270105-[0-9A-Z]{4}$/);
  assert.equal(b.beneficiaire, 'Employé Test');
  assert.equal(b.montantDzd, 30000);
  assert.equal(b.motif, 'Salaire janvier');
  assert.equal(b.caisse, 'liquide');
  assert.equal(b.cachet, IMG);
  // autre paiement sortant : bénéficiaire = libellé ; cachet invalide ignoré
  const f = donneesBonPaiement({ depense: { id: 'd2', date: '2027-01-06', categorie: 'autre', libelle: 'Loyer', caisse: 'ccp', montantDzd: 80000 }, cachet: 'http://x' });
  assert.equal(f.beneficiaire, 'Loyer');
  assert.equal(f.cachet, null);
  assert.equal(donneesBonPaiement({ depense: { id: 'd3', montantDzd: 0 } }), null);
  assert.equal(donneesBonPaiement({}), null);
});
