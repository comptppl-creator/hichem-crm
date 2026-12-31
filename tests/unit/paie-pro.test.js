import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cnasPropose, chargesPatronalesEstimees, ecartSalaire, controleSalaireDeclare, jaugePrime, emojiPrime, lignePaieEmploye, fichePro,
  irgMensuel, retenuesLegales, congesMinimumLegal,
} from '../../src/core/paie-pro.js';

// Montants inventés.
test('CNAS proposée = 9 % du brut arrondi ; jamais négative', () => {
  assert.equal(cnasPropose(100000), 9000);
  assert.equal(cnasPropose(45555), 4100);
  for (const v of [0, -5, null, undefined, 1.5, 'x']) assert.equal(cnasPropose(v), 0);
  assert.equal(chargesPatronalesEstimees(100000), 26000);
});

test('écart brut − CNAS − IRG − net : 0 = cohérent, jamais recalculé à la place de l\'admin', () => {
  assert.equal(ecartSalaire({ brutDzd: 100000, cnasDzd: 9000, irgDzd: 12000, netDzd: 79000 }), 0);
  assert.equal(ecartSalaire({ brutDzd: 100000, cnasDzd: 9000, irgDzd: 12000, netDzd: 78000 }), 1000);
  const ok = controleSalaireDeclare({ brutDzd: 100000, cnasDzd: 9000, irgDzd: 12000, netDzd: 79000 });
  assert.deepEqual(ok, { complet: true, ecart: 0, coherent: true });
  const ko = controleSalaireDeclare({ brutDzd: 100000, cnasDzd: 9000, irgDzd: 12000, netDzd: 80000 });
  assert.deepEqual(ko, { complet: true, ecart: -1000, coherent: false });
  assert.equal(controleSalaireDeclare({ brutDzd: 0, netDzd: 0 }).complet, false);
  assert.equal(controleSalaireDeclare({}).coherent, false);
});

test('jauge de prime : bornée 0–100 entre minimum et maximum', () => {
  assert.equal(jaugePrime({ primeDzd: 2500, minDzd: 2500, maxDzd: 18000 }), 0);
  assert.equal(jaugePrime({ primeDzd: 18000, minDzd: 2500, maxDzd: 18000 }), 100);
  assert.equal(jaugePrime({ primeDzd: 99999, minDzd: 2500, maxDzd: 18000 }), 100);
  assert.equal(jaugePrime({ primeDzd: 10250, minDzd: 2500, maxDzd: 18000 }), 50);
  assert.equal(jaugePrime({ primeDzd: 0, minDzd: 0, maxDzd: 0 }), 0);
  assert.equal(jaugePrime({ primeDzd: 500, minDzd: 0, maxDzd: 0 }), 100);
});

test('emoji : de plus en plus souriant, extrêmement heureux dès 7 000 DA', () => {
  const e = (primeDzd) => emojiPrime({ primeDzd, minDzd: 2500 });
  assert.deepEqual([0, 2500, 4000, 5500, 7000, 7020, 18000].map(e), ['😐', '🙂', '😊', '😄', '🤩', '🤩', '🤩']);
  assert.equal(e(6999), '😄');
  assert.equal(emojiPrime({ primeDzd: 7000, minDzd: 9000 }), '🤩');
  assert.equal(emojiPrime({ primeDzd: 3000, minDzd: 9000 }), '🙂');
  assert.equal(emojiPrime({ primeDzd: NaN }), '😐');
  assert.equal(emojiPrime(), '😐');
});

test('ligne publiée : entiers positifs seulement', () => {
  const l = lignePaieEmploye({ employeId: 'emp1', mois: '2026-12', netDzd: 50000, primeDzd: -3, primeMinDzd: 2500, primeMaxDzd: 18000 });
  assert.deepEqual(l, { employeId: 'emp1', mois: '2026-12', netDzd: 50000, primeDzd: 0, primeMinDzd: 2500, primeMaxDzd: 18000 });
});

test('fiche de paie pro : employeur, salarié, salaire déclaré, congés, charges patronales ; rien d\'inventé', () => {
  const reglages = { entreprise: { nom: 'Agence Test', adresse: '1 rue Test', adresse2: 'Alger', rc: 'RC-1', nif: 'NIF-1', nis: 'NIS-1', ai: 'AI-1', cnas: 'C-1' } };
  const dossier = { poste: 'Monteur', matricule: 'M1', numSs: '123', contrat: 'CDI', dateEmbauche: '2026-02-01', declare: true,
    brutDzd: 100000, cnasDzd: 9000, irgDzd: 12000, netDeclareDzd: 79000 };
  const p = fichePro({ reglages, employe: { nom: 'Employé Test' }, dossier, soldeConges: { droit: 30, pris: 5, solde: 25 } });
  assert.equal(p.employeur.raisonSociale, 'Agence Test');
  assert.equal(p.employeur.adresse, '1 rue Test — Alger');
  assert.deepEqual([p.employeur.rc, p.employeur.nif, p.employeur.nis, p.employeur.ai, p.employeur.cnas], ['RC-1', 'NIF-1', 'NIS-1', 'AI-1', 'C-1']);
  assert.deepEqual(p.salarie, { nom: 'Employé Test', poste: 'Monteur', matricule: 'M1', numSs: '123', contrat: 'CDI', dateEmbauche: '2026-02-01' });
  assert.deepEqual(p.declare, { brutDzd: 100000, cnasDzd: 9000, irgDzd: 12000, netDzd: 79000, complet: true, ecart: 0, coherent: true });
  assert.deepEqual(p.conges, { droit: 30, pris: 5, solde: 25 });
  assert.equal(p.chargesPatronalesDzd, 26000);
  // écart signalé, jamais corrigé
  const ko = fichePro({ reglages, employe: {}, dossier: { ...dossier, netDeclareDzd: 80000 } });
  assert.equal(ko.declare.coherent, false);
  assert.equal(ko.declare.netDzd, 80000);
  // non déclaré / dossier absent : aucun montant inventé
  const vide = fichePro({ reglages: {}, employe: { nom: 'X' }, dossier: { declare: false, brutDzd: 100000, netDeclareDzd: 79000 } });
  assert.equal(vide.declare, null);
  assert.equal(vide.chargesPatronalesDzd, 0);
  assert.equal(vide.conges, null);
  assert.equal(fichePro().declare, null);
});

test('IRG au barème (art. 104 CIDTA) : exemples publiés par la DGI', () => {
  assert.equal(irgMensuel(0), 0);
  assert.equal(irgMensuel(22750), 0);     // 25 000 brut : exonéré
  assert.equal(irgMensuel(30000), 0);     // seuil d'exonération
  assert.equal(irgMensuel(32000), 958);   // lissage : 1 656 × 137/51 − 27 925/8 = 957,8
  assert.equal(irgMensuel(35000), 2070);  // fin du lissage
  assert.equal(irgMensuel(45500), 4585);  // 50 000 brut
  assert.equal(irgMensuel(58240), 8025);  // 64 000 brut
  assert.equal(irgMensuel(-5), 0);
  assert.equal(irgMensuel('x'), 0);
  // jamais de saut à la baisse quand l'imposable monte
  let avant = 0;
  for (let r = 29000; r <= 90000; r += 10) { const i = irgMensuel(r); assert.ok(i >= avant, `IRG décroissant à ${r}`); avant = i; }
});

test('retenues légales : déclaré = CNAS + IRG ; non déclaré = aucune retenue', () => {
  assert.deepEqual(retenuesLegales(25000, true), {
    declareCnas: true, soumisDzd: 25000, indemnitesDzd: 0, cnasDzd: 2250, imposableDzd: 22750, irgDzd: 0, salaireNetDzd: 22750, chargesPatronalesDzd: 6500,
  });
  assert.deepEqual(retenuesLegales(25000, false), {
    declareCnas: false, soumisDzd: 25000, indemnitesDzd: 0, cnasDzd: 0, imposableDzd: 25000, irgDzd: 0, salaireNetDzd: 25000, chargesPatronalesDzd: 0,
  });
});

test('retenues légales : panier et transport hors CNAS, imposables à l\'IRG', () => {
  const r = retenuesLegales(43000, true, 21000);
  assert.equal(r.cnasDzd, 3870);
  assert.equal(r.imposableDzd, 60130);
  assert.equal(r.irgDzd, irgMensuel(60130));
  assert.equal(r.salaireNetDzd, 60130 - r.irgDzd);
  assert.equal(retenuesLegales(25000, false, 5000).salaireNetDzd, 30000);
});

test('congés : minimum légal 2,5 jours par mois travaillé, 30 au plus', () => {
  assert.equal(congesMinimumLegal({ mois: '2026-12' }), 30);
  assert.equal(congesMinimumLegal({ mois: '2026-12', dateEmbauche: '2024-03-10' }), 30);
  assert.equal(congesMinimumLegal({ mois: '2026-12', dateEmbauche: '2026-07-01' }), 15);
  assert.equal(congesMinimumLegal({ mois: '2026-12', dateEmbauche: '2026-07-15' }), 12);  // juillet incomplet
  assert.equal(congesMinimumLegal({ mois: '2026-06' }), 15);
  assert.equal(congesMinimumLegal({ mois: '2026-12', dateEmbauche: '2027-01-01' }), 0);
  assert.equal(congesMinimumLegal({ mois: 'x' }), 0);
});
