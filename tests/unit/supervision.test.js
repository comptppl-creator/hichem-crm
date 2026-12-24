// Supervision admin (lot 21) : santé des alertes, fraîcheur de l'assistant, dernier contrôle, matrice des rôles.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  santeAlertes, fraicheurAssistant, dernierControle, matriceRoles, SEUIL_ASSISTANT_HEURES, seuilAssistant, validerSeuil,
} from '../../src/core/supervision.js';

const H = 3_600_000;
const NOW = Date.UTC(2026, 11, 19, 12, 0, 0);
const al = (id, o = {}) => ({ id, source: 'equipe', niveau: 'info', statut: 'nouvelle', date: '2026-12-10', titre: id, ...o });

test('santé : comptes par état (anciens états lus), niveau et origine', () => {
  const l = [al('a'), al('b', { statut: 'ouvert', niveau: 'urgent' }), al('c', { statut: 'regle', source: 'assistant' }),
    al('d', { statut: 'en_cours', source: 'controle', niveau: 'attention' }), al('e', { statut: 'ignoree' }), al('f', { statut: 'confirmee' })];
  const s = santeAlertes(l, { nbAutos: 2 });
  assert.deepEqual(s.parStatut, { nouvelle: 2, en_cours: 1, confirmee: 1, ignoree: 1, resolue: 1 });
  assert.deepEqual(s.parNiveau, { urgent: 1, attention: 1, info: 4 });
  assert.deepEqual(s.parOrigine, { equipe: 4, assistant: 1, auto: 2, controle: 1 });
  assert.equal(s.total, 6);
  assert.equal(s.actives, 4);
});
test('santé : les plus anciennes non traitées d\'abord, closes exclues, jamais plus que la borne', () => {
  const l = [al('r', { date: '2026-01-01', statut: 'resolue' }), al('n1', { date: '2026-12-05' }), al('n2', { date: '2026-11-01', statut: 'en_cours' }),
    al('n3', { date: '2026-12-09' })];
  const s = santeAlertes(l);
  assert.deepEqual(s.plusAnciennes.map((a) => a.id), ['n2', 'n1', 'n3']);
  assert.equal(s.plusAnciennes.length, 3);
});
test('santé : entrée vide ou invalide → zéros, sans erreur', () => {
  const s = santeAlertes(undefined);
  assert.equal(s.total, 0); assert.deepEqual(s.plusAnciennes, []); assert.equal(s.parStatut.nouvelle, 0);
});

test('fraîcheur : jamais reçu sans alerte de l\'assistant (on n\'invente rien)', () => {
  const r = fraicheurAssistant([al('x')], { now: NOW });
  assert.equal(r.etat, 'jamais'); assert.equal(r.dernierLe, null);
  assert.equal(fraicheurAssistant([], { now: NOW }).etat, 'jamais');
});
test('fraîcheur : à jour / en retard selon le seuil (6 h par défaut)', () => {
  assert.equal(SEUIL_ASSISTANT_HEURES, 6);
  const rec = al('a', { source: 'assistant', createdAt: NOW - 10 * H, updatedAt: NOW - 2 * H });
  const r = fraicheurAssistant([rec, al('b', { source: 'assistant', createdAt: NOW - 30 * H })], { now: NOW });
  assert.equal(r.etat, 'a_jour'); assert.equal(r.dernierLe, NOW - 2 * H); assert.equal(r.ageHeures, 2);
  const vieux = fraicheurAssistant([al('a', { source: 'assistant', createdAt: NOW - 7 * H })], { now: NOW });
  assert.equal(vieux.etat, 'en_retard');
  assert.equal(fraicheurAssistant([al('a', { source: 'assistant', createdAt: NOW - 7 * H })], { now: NOW, seuilHeures: 12 }).etat, 'a_jour');
  // pile au seuil : encore à jour
  assert.equal(fraicheurAssistant([al('a', { source: 'assistant', createdAt: NOW - 6 * H })], { now: NOW }).etat, 'a_jour');
});
test('fraîcheur : horodatage absent ou invalide ignoré ; date future → à jour, âge 0', () => {
  assert.equal(fraicheurAssistant([al('a', { source: 'assistant', createdAt: 'x' })], { now: NOW }).etat, 'jamais');
  const f = fraicheurAssistant([al('a', { source: 'assistant', createdAt: NOW + 5 * H })], { now: NOW });
  assert.equal(f.etat, 'a_jour'); assert.equal(f.ageHeures, 0);
});
test('seuil : défaut 6, valeur valide gardée, hors bornes ramenée au défaut ; validation 1..168 entier', () => {
  assert.equal(seuilAssistant(null), 6);
  assert.equal(seuilAssistant({ seuilAssistantHeures: 12 }), 12);
  assert.equal(seuilAssistant({ seuilAssistantHeures: 0 }), 6);
  assert.equal(seuilAssistant({ seuilAssistantHeures: 999 }), 6);
  assert.equal(validerSeuil('12'), 12); assert.equal(validerSeuil(1), 1); assert.equal(validerSeuil(168), 168);
  for (const v of ['', 'a', 0, 169, 1.5, -2, null]) assert.equal(validerSeuil(v), null);
});

test('dernier contrôle : jamais exécuté si le document manque ; ne devine rien', () => {
  assert.deepEqual(dernierControle(null), { execute: false, dernierLe: null, nbConstats: null, nbErreurs: null });
  assert.equal(dernierControle({ nbConstats: 4 }).execute, false);
  const c = dernierControle({ dernierLe: NOW, nbConstats: 4, nbErreurs: 0 });
  assert.deepEqual(c, { execute: true, dernierLe: NOW, nbConstats: 4, nbErreurs: 0 });
  assert.equal(dernierControle({ dernierLe: NOW, nbConstats: null, nbErreurs: 1 }).nbConstats, null);
});

test('matrice des rôles : générée depuis les constantes (rôles, menu, sous-routes admin)', () => {
  const m = matriceRoles({ roles: ['admin', 'equipe', 'assistant'], menu: ['aujourdhui', 'clients', 'argent'],
    sousRoutesAdmin: ['equipe/paie', 'reglages/taux'] });
  assert.deepEqual(m.map((r) => r.role), ['admin', 'equipe', 'assistant']);
  const [a, e, s] = m;
  assert.deepEqual(a.ecrans, ['aujourdhui', 'clients', 'argent']); assert.deepEqual(a.ecransAdmin, ['equipe/paie', 'reglages/taux']);
  assert.deepEqual(e.ecrans, ['aujourdhui', 'clients', 'argent']); assert.deepEqual(e.ecransAdmin, []);
  assert.deepEqual(e.refuse, ['equipe/paie', 'reglages/taux']);
  assert.equal(s.crm, false); assert.deepEqual(s.ecrans, []); assert.equal(s.api, true);
  assert.equal(a.crm, true); assert.equal(a.api, false);
});

test('matrice des rôles : le comptable n’a aucun écran du CRM (page Comptabilité en lecture seule)', () => {
  const [c] = matriceRoles({ roles: ['comptable'], menu: ['aujourdhui', 'clients'], sousRoutesAdmin: ['equipe/paie'] });
  assert.deepEqual(c, { role: 'comptable', crm: false, api: false, ecrans: [], ecransAdmin: [], refuse: [] });
});
