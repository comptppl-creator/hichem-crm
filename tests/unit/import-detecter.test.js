import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { detecterFormat } from '../../src/import/detecter.js';
import { ErreurMetier } from '../../src/core/erreurs.js';

const FIX = new URL('../fixtures/', import.meta.url);
const lire = (nom) => readFileSync(new URL(nom, FIX), 'utf8');
const detecterFichier = (nom) => { const t = lire(nom); return detecterFormat(JSON.parse(t), { texte: t, nomFichier: nom }); };

test('format A : appState compact avec clés techniques', () => {
  const r = detecterFichier('ancien-a.json');
  assert.equal(r.format, 'A');
  assert.equal(r.partiel, false);
  assert.ok(Array.isArray(r.donnees.clients));
});

test('format B : données seules', () => {
  assert.equal(detecterFichier('ancien-b.json').format, 'B');
});

test('format C : indenté, nom backup_sponsor_manager', () => {
  assert.equal(detecterFichier('backup_sponsor_manager_2026-12-17.json').format, 'C');
});

test('format D : indenté, nom hichem-sponsor-backup', () => {
  assert.equal(detecterFichier('hichem-sponsor-backup.json').format, 'D');
});

test('C/D sans nom de fichier : C si en-tête ui, sinon D', () => {
  const obj = { clients: [], currentTab: 'x', ui: {} };
  assert.equal(detecterFormat(obj, { texte: '{\n  "clients": []' }).format, 'C');
  assert.equal(detecterFormat({ clients: [], session: {} }, { texte: '{\n  "clients": []' }).format, 'D');
  assert.equal(detecterFormat({ clients: [], session: {} }, { texte: '{"clients":[]}' }).format, 'A');
  assert.equal(detecterFormat({ clients: [], session: {} }).format, 'A');
});

test('format E : enregistrement IndexedDB → donnees = data', () => {
  const r = detecterFichier('ancien-e.json');
  assert.equal(r.format, 'E');
  assert.ok(Array.isArray(r.donnees.transactions));
});

test('format F : partiel', () => {
  const r = detecterFichier('ancien-f.json');
  assert.equal(r.format, 'F');
  assert.equal(r.partiel, true);
});

test('format N : notre sauvegarde', () => {
  const r = detecterFichier('nouveau-n.json');
  assert.equal(r.format, 'N');
  assert.ok(Array.isArray(r.donnees.clients));
});

test('format inconnu et import vide lèvent ErreurMetier avec message français', () => {
  for (const [obj, code] of [
    [{ bonjour: 1 }, 'import_format_inconnu'],
    [[1, 2], 'import_format_inconnu'],
    [null, 'import_format_inconnu'],
    ['texte', 'import_format_inconnu'],
    [{ globalConfig: {}, offers: [] }, 'import_vide'],
    [{ clients: 'non', transactions: {} }, 'import_vide'],
    [{ format: 'hichem-crm' }, 'import_vide'],
    [{ data: {}, kind: 'auto' }, 'import_vide'],
    [{ periode: {}, _ext: {} }, 'import_vide'],
  ]) {
    assert.throws(() => detecterFormat(obj), (e) => e instanceof ErreurMetier && e.code === code && typeof e.details.message === 'string');
  }
});
