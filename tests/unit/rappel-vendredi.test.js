import { test } from 'node:test';
import assert from 'node:assert/strict';
import { msDe, jourDe } from '../../src/core/dates.js';
import {
  rappelVendrediDu, reportJusquaDemain, acquitterSemaine, lienHttpsValide, afficherPourEmploye, JOUR_RAPPEL,
} from '../../src/core/rappel-vendredi.js';

// Calendrier de référence (heure d'Alger, UTC+1) : le vendredi 2026-12-18 ; lundi 14, samedi 19, dimanche 20.
const V = '2026-12-18';
const at = (jour, h = '12:00') => msDe(jour, h);

test('lundi à jeudi : aucun rappel, même sans acquittement', () => {
  for (const j of ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17']) assert.equal(rappelVendrediDu(at(j, '23:59'), null), null, j);
});

test('vendredi : 19:59 non, 20:00 oui (limite exacte)', () => {
  assert.equal(rappelVendrediDu(at(V, '19:59') + 59_999, null), null);
  const r = rappelVendrediDu(at(V, '20:00'), null);
  assert.deepEqual({ semaine: r.semaine, statut: r.statut }, { semaine: V, statut: 'du' });
  assert.equal(r.peutReporter, true);
});

test('fuseau : 19:00 UTC = 20:00 Alger ; 18:59:59 UTC = 19:59:59 Alger', () => {
  assert.ok(rappelVendrediDu(Date.UTC(2026, 11, 18, 19, 0, 0), null));
  assert.equal(rappelVendrediDu(Date.UTC(2026, 11, 18, 18, 59, 59), null), null);
});

test('samedi et dimanche : toujours dû tant que non acquitté, pour la semaine du vendredi', () => {
  assert.equal(rappelVendrediDu(at('2026-12-19', '00:00'), null).semaine, V);
  assert.equal(rappelVendrediDu(at('2026-12-19', '15:00'), null).semaine, V);
  const d = rappelVendrediDu(at('2026-12-20', '23:59'), null);
  assert.equal(d.semaine, V);
  assert.equal(d.statut, 'dernier_jour');
  assert.equal(d.peutReporter, false);
});

test('lundi 00:00 : le rappel de la semaine est terminé', () => {
  assert.equal(rappelVendrediDu(at('2026-12-21', '00:00'), null), null);
});

test('acquittement de la semaine : plus de rappel ; autre semaine : rappel', () => {
  assert.equal(rappelVendrediDu(at(V, '21:00'), { semaine: V, faitLe: at(V, '20:30') }), null);
  assert.equal(rappelVendrediDu(at('2026-12-19', '10:00'), { semaine: V, faitLe: at(V, '20:30') }), null);
  assert.ok(rappelVendrediDu(at(V, '21:00'), { semaine: '2026-12-11', faitLe: 1 }));
  assert.ok(rappelVendrediDu(at(V, '21:00'), { semaine: '2026-12-25', faitLe: 1 }), 'une valeur d\'une autre semaine n\'acquitte pas');
});

test('report : jusqu\'au lendemain 00:00 Alger, puis de nouveau dû, jamais perdu', () => {
  const rep = reportJusquaDemain(at(V, '21:15'));
  assert.equal(rep, at('2026-12-19', '00:00'));
  const etat = { semaine: '2026-12-11', faitLe: 1, reporteJusqua: rep };
  assert.equal(rappelVendrediDu(rep - 1, etat), null, '23:59:59.999 : reporté');
  assert.equal(rappelVendrediDu(rep, etat).semaine, V, '00:00 samedi : de retour');
  // reporter samedi → dimanche 00:00 ; dimanche n'est plus reportable
  const rep2 = reportJusquaDemain(at('2026-12-19', '10:00'));
  assert.equal(rep2, at('2026-12-20', '00:00'));
  assert.equal(rappelVendrediDu(rep2, { reporteJusqua: rep2 }).statut, 'dernier_jour');
});

test('report à minuit pile et vendredi 23:59 / changement d\'heure UTC', () => {
  assert.equal(reportJusquaDemain(at(V, '23:59')), at('2026-12-19', '00:00'));
  assert.equal(reportJusquaDemain(at('2026-12-19', '00:00')), at('2026-12-20', '00:00'));
  assert.equal(jourDe(reportJusquaDemain(Date.UTC(2026, 11, 18, 22, 59))), '2026-12-19');
  assert.equal(jourDe(reportJusquaDemain(Date.UTC(2026, 11, 18, 23, 0))), '2026-12-20', '23:00 UTC = minuit Alger : déjà samedi');
});

test('semaines à cheval sur l\'année : samedi 2028-01-01 → vendredi 2027-12-31', () => {
  assert.equal(rappelVendrediDu(at('2027-12-31', '19:59'), null), null);
  assert.equal(rappelVendrediDu(at('2027-12-31', '20:00'), null).semaine, '2027-12-31');
  assert.equal(rappelVendrediDu(at('2028-01-01', '09:00'), null).semaine, '2027-12-31');
  assert.equal(rappelVendrediDu(at('2028-01-02', '09:00'), null).semaine, '2027-12-31');
  assert.equal(rappelVendrediDu(at('2028-01-01', '09:00'), { semaine: '2027-12-31' }), null);
  // minuit UTC du 31/12 = 01:00 Alger ; 23:00 UTC le 31/12 = 00:00 Alger le 01/01
  assert.equal(rappelVendrediDu(Date.UTC(2027, 11, 31, 23, 0), null).semaine, '2027-12-31');
  assert.equal(reportJusquaDemain(at('2027-12-31', '21:00')), at('2028-01-01', '00:00'));
  // 1er janvier 2027 est un vendredi
  assert.equal(rappelVendrediDu(at('2027-01-01', '12:00'), null), null);
  assert.equal(rappelVendrediDu(at('2027-01-01', '20:00'), null).semaine, '2027-01-01');
  assert.equal(rappelVendrediDu(at('2027-01-02', '09:00'), null).semaine, '2027-01-01');
});

test('année bissextile : samedi 2028-03-04 → vendredi 2028-03-03 ; mercredi 2028-03-01 : rien', () => {
  assert.equal(rappelVendrediDu(at('2028-03-04', '10:00'), null).semaine, '2028-03-03');
  assert.equal(rappelVendrediDu(at('2028-03-01', '10:00'), null), null);
  assert.equal(rappelVendrediDu(at('2028-02-29', '10:00'), null), null, '29 février 2028 est un mardi');
});

test('entrées invalides : jamais d\'exception, jamais de rappel', () => {
  for (const x of [NaN, Infinity, 'x', undefined, null]) assert.equal(rappelVendrediDu(x, null), null);
  assert.ok(rappelVendrediDu(at(V, '21:00'), 'n\'importe quoi'));
  assert.ok(rappelVendrediDu(at(V, '21:00'), { reporteJusqua: 'abc', semaine: 12 }));
  assert.ok(rappelVendrediDu(at(V, '21:00'), { reporteJusqua: -5 }));
});

test('acquitterSemaine : enregistre semaine + faitLe, efface le report', () => {
  const ms = at(V, '21:00');
  assert.deepEqual(acquitterSemaine(ms), { semaine: V, faitLe: ms, reporteJusqua: 0 });
  assert.deepEqual(acquitterSemaine(at('2026-12-19', '09:00')), { semaine: V, faitLe: at('2026-12-19', '09:00'), reporteJusqua: 0 });
  assert.equal(acquitterSemaine(at('2026-12-16', '09:00')), null, 'hors fenêtre : rien à acquitter');
});

test('employé : fenêtre une fois par jour (dernier jour vu)', () => {
  const r = rappelVendrediDu(at(V, '21:00'), null);
  assert.equal(afficherPourEmploye(r, at(V, '21:00'), null), true);
  assert.equal(afficherPourEmploye(r, at(V, '22:00'), V), false, 'déjà fermée aujourd\'hui');
  assert.equal(afficherPourEmploye(rappelVendrediDu(at('2026-12-19', '10:00'), null), at('2026-12-19', '10:00'), V), true, 'le lendemain : de nouveau');
  assert.equal(afficherPourEmploye(null, at(V, '21:00'), null), false);
});

test('lienHttpsValide : https seulement', () => {
  assert.equal(lienHttpsValide('https://wa.me/213555123456'), true);
  assert.equal(lienHttpsValide('https://chat.whatsapp.com/AbC123'), true);
  assert.equal(lienHttpsValide('  https://t.me/assistante  '), true);
  for (const x of ['http://x.dz', 'javascript:alert(1)', 'data:text/html,x', 'ftp://x', 'https://', 'https:// x.dz', 'wa.me/1', '', null, undefined, 12, 'https://a b.dz', 'https://' + 'a'.repeat(300)]) {
    assert.equal(lienHttpsValide(x), false, String(x));
  }
});

test('JOUR_RAPPEL = vendredi', () => assert.equal(JOUR_RAPPEL, 5));

// ---- Réglages (settings/general) : champs facultatifs lienAssistant et rappelVendredi -------------------------
import { validerReglages } from '../../src/core/validation.js';
import { DEFAUTS_REGLAGES, fusionnerReglages } from '../../src/core/constants.js';

const codes = (r) => r.erreurs.map((e) => `${e.champ}:${e.code}`);

test('validerReglages : lienAssistant vide ou https accepté ; http, javascript, texte libre refusés', () => {
  assert.deepEqual(codes(validerReglages({ lienAssistant: '' })), []);
  assert.deepEqual(codes(validerReglages({ lienAssistant: 'https://wa.me/213555123456' })), []);
  for (const x of ['http://wa.me/1', 'javascript:alert(1)', 'wa.me/1', 'https://a b', 12]) {
    assert.deepEqual(codes(validerReglages({ lienAssistant: x })).length, 1, String(x));
  }
  assert.equal(validerReglages({ lienAssistant: 'https://x.dz/' + 'a'.repeat(300) }).ok, false);
});

test('validerReglages : rappelVendredi {semaine, faitLe, reporteJusqua}', () => {
  assert.deepEqual(codes(validerReglages({ rappelVendredi: { semaine: '2026-12-18', faitLe: 1_800_000_000_000, reporteJusqua: 0 } })), []);
  assert.deepEqual(codes(validerReglages({ rappelVendredi: { semaine: '', faitLe: 0, reporteJusqua: 0 } })), []);
  assert.equal(validerReglages({ rappelVendredi: { semaine: '2026-13-40' } }).ok, false);
  assert.equal(validerReglages({ rappelVendredi: { faitLe: -1 } }).ok, false);
  assert.equal(validerReglages({ rappelVendredi: { reporteJusqua: 1.5 } }).ok, false);
  assert.equal(validerReglages({ rappelVendredi: 'x' }).ok, false);
});

test('valeurs par défaut : lien vide (jamais codé en dur), aucun acquittement', () => {
  assert.equal(DEFAUTS_REGLAGES.lienAssistant, '');
  assert.deepEqual(DEFAUTS_REGLAGES.rappelVendredi, { semaine: '', faitLe: 0, reporteJusqua: 0 });
  assert.equal(fusionnerReglages({}).lienAssistant, '');
  assert.equal(rappelVendrediDu(msDe('2026-12-18', '21:00'), fusionnerReglages({}).rappelVendredi).semaine, '2026-12-18');
});
