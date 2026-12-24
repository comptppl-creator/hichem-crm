// Clôture de caisse (D55, §48) : fenêtres 16 h / fermeture (Alger), théorique du LIQUIDE à un instant, écart, saisie, correction.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  idComptage, estIdComptage, heureFermeture, etatCreneaux, rappel, theorique, ecartDe, validerSaisie, construireComptage,
  peutCorriger, corrigerComptage, lignesEcarts, filtrerHistorique, statsHistorique, FENETRE_CORRECTION_MS,
} from '../../src/core/cloture-caisse.js';
import { lignesCaisse, ouvertureDepuisReglages } from '../../src/core/ledger.js';
import { msDe } from '../../src/core/dates.js';

const J = '2026-12-24';
const at = (h, jour = J) => msDe(jour, h);

test('identifiants et heure de fermeture (défaut 20:00, réglage invalide ignoré)', () => {
  assert.equal(idComptage(J, '16h'), '2026-12-24_16h');
  assert.equal(idComptage(J, 'fin'), '2026-12-24_fin');
  assert.throws(() => idComptage(J, '17h'));
  assert.throws(() => idComptage('2026-02-30', 'fin'));
  assert.ok(estIdComptage('2026-12-24_fin') && !estIdComptage('2026-12-24_17h') && !estIdComptage('2026-13-24_fin') && !estIdComptage(null));
  assert.equal(heureFermeture({}), '20:00');
  assert.equal(heureFermeture(null), '20:00');
  assert.equal(heureFermeture({ heureFermeture: '19:30' }), '19:30');
  assert.equal(heureFermeture({ heureFermeture: '25:00' }), '20:00');
  assert.equal(heureFermeture({ heureFermeture: '7:00' }), '20:00');
});

test('fenêtres Alger : avant 16:00 rien ; 15:59 → rien ; 16:00 → 16h ; 19:59 → 16h ; 20:00 → fin ; réglage 21:15', () => {
  const r = (h, comptages = [], reglages = {}) => rappel({ now: at(h), heureFermeture: heureFermeture(reglages), comptages });
  assert.equal(r('09:00'), null);
  assert.equal(r('15:59'), null);
  assert.equal(r('16:00'), '16h');
  assert.equal(r('19:59'), '16h');
  assert.equal(r('20:00'), 'fin');
  assert.equal(r('23:59'), 'fin');
  assert.equal(r('20:30', [{ date: J, creneau: 'fin' }]), '16h', 'fin faite mais 16h oubliée : on rappelle 16h');
  assert.equal(r('20:30', [{ date: J, creneau: '16h' }]), 'fin');
  assert.equal(r('20:30', [{ date: J, creneau: '16h' }, { date: J, creneau: 'fin' }]), null);
  assert.equal(r('18:00', [{ date: J, creneau: '16h' }]), null);
  assert.equal(r('20:30', [], { heureFermeture: '21:15' }), '16h');
  assert.equal(r('21:15', [], { heureFermeture: '21:15' }), 'fin');
  // Comptages d'un AUTRE jour : ne comptent pas
  assert.equal(r('17:00', [{ date: '2026-12-23', creneau: '16h' }]), '16h');
});

test('fenêtre : à 23:30 UTC le jour d\'Alger a déjà changé (UTC+1) ; fermeture réglée avant 16:00 → après 16h', () => {
  const e = etatCreneaux({ now: msDe('2026-12-24', '23:30') + 40 * 60_000, comptages: [] });   // 00:10 le 25 à Alger
  assert.equal(e[0].jour, '2026-12-25');
  assert.equal(e[0].ouvert, false);
  const f = etatCreneaux({ now: at('16:30'), heureFermeture: '10:00' });
  assert.deepEqual(f.map((x) => [x.creneau, x.ouvert]), [['16h', true], ['fin', true]]);
  assert.equal(f[1].ouvertDepuis, f[0].ouvertDepuis);
});

const livre = (extra = {}) => lignesCaisse({
  encaissements: [
    { id: 'e1', date: J, createdAt: at('09:00'), caisse: 'liquide', montantDzd: 10000, clientNom: 'A' },
    { id: 'e2', date: J, createdAt: at('15:00'), caisse: 'liquide', montantDzd: 5000, clientNom: 'B' },
    { id: 'e3', date: J, createdAt: at('17:00'), caisse: 'liquide', montantDzd: 7000, clientNom: 'C' },       // après 16h
    { id: 'e4', date: J, createdAt: at('10:00'), caisse: 'baridimob', montantDzd: 99999, clientNom: 'D' },    // autre caisse
    { id: 'e5', date: '2026-12-23', createdAt: at('12:00', '2026-12-23'), caisse: 'liquide', montantDzd: 2000, clientNom: 'E' },
    { id: 'e6', date: '2026-12-25', createdAt: at('12:00'), caisse: 'liquide', montantDzd: 111, clientNom: 'F' },  // daté demain
    { id: 'e7', date: J, createdAt: at('11:00'), caisse: 'usdt', montantDzd: 5, montantUsdCents: 300, clientNom: 'G' },
  ],
  depenses: [{ id: 'd1', date: J, createdAt: at('13:00'), caisse: 'liquide', montantDzd: 1500, libelle: 'Café' }],
  mouvementsCaisse: [{ id: 'm1', date: J, createdAt: at('14:00'), type: 'transfert', de: 'liquide', vers: 'baridimob', montant: 3000, motif: 't' }],
  ...extra,
}, { depuis: '2026-12-01' });

test('théorique à un instant : ouverture + liquide seulement, lignes déjà créées, pas les autres caisses ni le futur', () => {
  const lignes = livre();
  const ouv = 100000;
  // 16:00 : 100000 + 2000 (veille) + 10000 + 5000 − 1500 − 3000 = 112500
  assert.equal(theorique({ lignes, ouvertureLiquide: ouv, jour: J, instant: at('16:00') }), 112500);
  // 18:00 : + 7000
  assert.equal(theorique({ lignes, ouvertureLiquide: ouv, jour: J, instant: at('18:00') }), 119500);
  // Avant toute ligne du jour : ouverture + veille
  assert.equal(theorique({ lignes, ouvertureLiquide: ouv, jour: J, instant: at('08:00') }), 102000);
  // L'instant exact d'une ligne compte (≤)
  assert.equal(theorique({ lignes, ouvertureLiquide: 0, jour: J, instant: at('09:00') }), 2000 + 10000);
  // Un solde peut être négatif (dépense sans fonds) : entier relatif accepté
  assert.equal(theorique({ lignes: [{ caisse: 'liquide', date: J, ts: 1, entree: 0, sortie: 50 }], ouvertureLiquide: 0, jour: J, instant: at('16:00') }), -50);
  // Ligne sans heure de création : comptée ; ligne d'un autre jour postérieur : jamais
  assert.equal(theorique({ lignes: [{ caisse: 'liquide', date: J, ts: 0, entree: 40, sortie: 0 }, { caisse: 'liquide', date: '2026-12-25', ts: 0, entree: 9, sortie: 0 }], jour: J, instant: at('16:00') }), 40);
  assert.throws(() => theorique({ lignes, jour: 'x', instant: 1 }));
  assert.throws(() => theorique({ lignes, jour: J, instant: NaN }));
});

test('le livre exclut les lignes importées et celles d\'avant le verrou : le théorique les ignore aussi', () => {
  const lignes = lignesCaisse({
    encaissements: [
      { id: 'a', date: J, createdAt: at('09:00'), caisse: 'liquide', montantDzd: 1000, source: 'import' },
      { id: 'b', date: '2026-11-30', createdAt: at('09:00', '2026-11-30'), caisse: 'liquide', montantDzd: 2000 },
      { id: 'c', date: J, createdAt: at('09:00'), caisse: 'liquide', montantDzd: 300 },
    ],
  }, { depuis: '2026-12-01' });
  assert.equal(theorique({ lignes, ouvertureLiquide: ouvertureDepuisReglages({ liquideDzd: 50 }).liquide, jour: J, instant: at('16:00') }), 350);
});

test('écart = compté − théorique (entiers, signe) ; jamais de décimales', () => {
  assert.equal(ecartDe(112500, 112500), 0);
  assert.equal(ecartDe(112000, 112500), -500);
  assert.equal(ecartDe(113000, 112500), 500);
  assert.equal(ecartDe(0, -50), 50);
  assert.throws(() => ecartDe(1.5, 2));
  assert.throws(() => ecartDe(2, NaN));
});

test('saisie : entier ≥ 0, espaces tolérés, plafond, note nettoyée et bornée', () => {
  assert.deepEqual(validerSaisie({ montant: '112 500', note: '  tout bon\n' }).valeurs, { montantDzd: 112500, note: 'tout bon' });
  assert.equal(validerSaisie({ montant: 0 }).ok, true);
  for (const [m, code] of [['', 'requis'], [null, 'requis'], ['12,5', 'montant_invalide'], ['abc', 'montant_invalide'], [1.5, 'montant_invalide'],
    [-3, 'positif_attendu'], [1_000_000_001, 'trop_grand'], ['-5', 'montant_invalide']]) {
    const r = validerSaisie({ montant: m });
    assert.equal(r.ok, false, String(m));
    assert.equal(r.erreurs[0].code, code, String(m));
  }
  assert.equal(validerSaisie({ montant: 5, note: 'x'.repeat(141) }).erreurs[0].code, 'trop_long');
  assert.equal(validerSaisie({ montant: 5, note: 'x'.repeat(140) }).ok, true);
});

test('document : champs, écart, drapeaux de correction initiaux ; refus sans auteur ou créneau', () => {
  const { id, doc } = construireComptage({ jour: J, creneau: '16h', uid: 'u_a', nom: 'Douaa', montant: '112 000', note: '', theoriqueDzd: 112500 });
  assert.equal(id, '2026-12-24_16h');
  assert.deepEqual(doc, { date: J, creneau: '16h', uid: 'u_a', nom: 'Douaa', montantDzd: 112000, theoriqueDzd: 112500, ecartDzd: -500, note: '',
    corrige: false, corrigeLe: null, montantInitialDzd: null });
  assert.throws(() => construireComptage({ jour: J, creneau: '16h', uid: '', nom: 'x', montant: 1, theoriqueDzd: 0 }));
  assert.throws(() => construireComptage({ jour: J, creneau: 'soir', uid: 'u', nom: 'x', montant: 1, theoriqueDzd: 0 }));
  assert.throws(() => construireComptage({ jour: J, creneau: 'fin', uid: 'u', nom: 'x', montant: -1, theoriqueDzd: 0 }));
});

test('correction : auteur seulement, une fois, 10 minutes ; le théorique ne change jamais', () => {
  const cree = at('16:05');
  const c = { id: `${J}_16h`, date: J, creneau: '16h', uid: 'u_a', montantDzd: 112000, theoriqueDzd: 112500, ecartDzd: -500, note: '', corrige: false, creeLe: cree };
  assert.equal(peutCorriger(c, { uid: 'u_a', now: cree + 60_000 }), true);
  assert.equal(peutCorriger(c, { uid: 'u_a', now: cree + FENETRE_CORRECTION_MS }), true);
  assert.equal(peutCorriger(c, { uid: 'u_a', now: cree + FENETRE_CORRECTION_MS + 1 }), false);
  assert.equal(peutCorriger(c, { uid: 'u_b', now: cree + 1000 }), false);
  assert.equal(peutCorriger({ ...c, corrige: true }, { uid: 'u_a', now: cree + 1000 }), false);
  assert.equal(peutCorriger({ ...c, creeLe: { toMillis: () => cree } }, { uid: 'u_a', now: cree + 1000 }), true);
  const p = corrigerComptage(c, { montant: '112500', note: 'faute de frappe', uid: 'u_a', now: cree + 1000 });
  assert.deepEqual(p, { montantDzd: 112500, ecartDzd: 0, note: 'faute de frappe', corrige: true, montantInitialDzd: 112000 });
  assert.throws(() => corrigerComptage(c, { montant: 5, uid: 'u_a', now: cree + 20 * 60_000 }), (e) => e.code === 'refuse');
});

const hist = [
  { id: 'a', date: '2026-12-24', creneau: '16h', uid: 'u_a', nom: 'Douaa', montantDzd: 1000, theoriqueDzd: 1000, ecartDzd: 0 },
  { id: 'b', date: '2026-12-24', creneau: 'fin', uid: 'u_a', nom: 'Douaa', montantDzd: 900, theoriqueDzd: 1000, ecartDzd: -100 },
  { id: 'c', date: '2026-12-22', creneau: '16h', uid: 'u_b', nom: 'Ryma', montantDzd: 1200, theoriqueDzd: 1000, ecartDzd: 200 },
  { id: 'd', date: '2026-12-10', creneau: 'fin', uid: 'u_b', nom: 'Ryma', montantDzd: 800, theoriqueDzd: 1000, ecartDzd: -200 },
];

test('alertes admin : écarts ≠ 0 des 7 derniers jours, récents d\'abord ; historique filtrable ; statistiques', () => {
  assert.deepEqual(lignesEcarts(hist, { today: J }).map((c) => c.id), ['b', 'c']);
  assert.deepEqual(lignesEcarts(hist, { today: J, jours: 20 }).map((c) => c.id), ['b', 'c', 'd']);
  assert.deepEqual(lignesEcarts(hist, { today: 'x' }), []);
  assert.deepEqual(filtrerHistorique(hist).map((c) => c.id), ['b', 'a', 'c', 'd']);
  assert.deepEqual(filtrerHistorique(hist, { seulementEcarts: true }).map((c) => c.id), ['b', 'c', 'd']);
  assert.deepEqual(filtrerHistorique(hist, { uid: 'u_b' }).map((c) => c.id), ['c', 'd']);
  assert.deepEqual(filtrerHistorique(hist, { creneau: '16h' }).map((c) => c.id), ['a', 'c']);
  assert.deepEqual(filtrerHistorique(hist, { du: '2026-12-22', au: '2026-12-23' }).map((c) => c.id), ['c']);
  assert.deepEqual(statsHistorique(hist), { nb: 4, nbEcarts: 3, cumulDzd: -100 });
  assert.deepEqual(statsHistorique([]), { nb: 0, nbEcarts: 0, cumulDzd: 0 });
});

test('aucune fonction ne modifie ses arguments', () => {
  const copie = JSON.stringify(hist);
  lignesEcarts(hist, { today: J }); filtrerHistorique(hist, { seulementEcarts: true }); statsHistorique(hist);
  assert.equal(JSON.stringify(hist), copie);
});

test('textes branchés dans l\'index i18n (fr et ar) : clôture de caisse et objectifs de la semaine', async () => {
  const { t, definirLangue } = await import('../../src/i18n/index.js');
  for (const l of ['fr', 'ar']) {
    definirLangue(l);
    for (const k of ['cloture.titre', 'cloture.bientot', 'cloture.reglage.libelle', 'objectifs.titre_admin', 'objectifs.type.encaisseDzd']) {
      assert.notEqual(t(k), k, `${l} ${k}`);
    }
  }
  definirLangue('fr');
});

test('réglage heureFermeture : défaut 20:00, valide HH:MM seulement', async () => {
  const { validerReglages } = await import('../../src/core/validation.js');
  const { DEFAUTS_REGLAGES } = await import('../../src/core/constants.js');
  assert.equal(DEFAUTS_REGLAGES.heureFermeture, '20:00');
  assert.equal(validerReglages({ heureFermeture: '21:15' }).ok, true);
  for (const v of ['25:00', '7:00', '', null, 'tard', 2000]) assert.equal(validerReglages({ heureFermeture: v }).ok, false, String(v));
});
