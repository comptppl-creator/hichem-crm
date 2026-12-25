// Détecteur d'anomalies (src/core/anomalies.js) : aucune donnée personnelle, bornes, bruit ignoré, une seule fois par jour.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  nettoyer, fichierDe, pageDeHash, pileReduite, estBruit, empreinte, idAnomalie, construireAnomalie, appareilDe, creerFile, resumeAnomalies,
  LIMITE_SESSION, MAX_MESSAGE, MAX_PILE,
} from '../../src/core/anomalies.js';

const CTX = { jour: '2026-12-25', version: '', appareil: 'Chrome / Android' };

test('nettoyer : e-mails, numéros, longs identifiants et adresses effacés ; longueur bornée', () => {
  assert.equal(nettoyer('Erreur pour ali@exemple.dz au 0555123456'), 'Erreur pour [mail] au [n]');
  assert.equal(nettoyer('lien https://site.dz/tracking/ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789?k=1 ko'), 'lien [url]/ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 ko'.replace('ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789', '[id]'));
  assert.equal(nettoyer('mot '.repeat(200)).length, MAX_MESSAGE);
  assert.equal(nettoyer(null), '');
  assert.equal(nettoyer({ toString() { throw new Error('x'); } }), '');
});
test('fichierDe / pageDeHash : nom de fichier seul, écran seul (jamais un identifiant ni un lien secret)', () => {
  assert.equal(fichierDe('https://crm.exemple.dz/src/ui/clients.js?v=3#x'), 'clients.js');
  assert.equal(fichierDe(''), '');
  assert.equal(pageDeHash('#/clients/cli_abc123?x=1'), 'clients');
  assert.equal(pageDeHash('#/tracking/SECRET123456789012345678901234567890'), 'tracking');
  assert.equal(pageDeHash(''), 'accueil');
  assert.equal(pageDeHash('#/'), 'accueil');
});
test('pileReduite : sans dossier ni adresse, bornée', () => {
  const pile = 'TypeError: x\n    at f (https://crm.exemple.dz/src/ui/clients.js:10:5)\n    at g (https://crm.exemple.dz/src/core/a.js?v=2:3:1)';
  const r = pileReduite(pile);
  assert.match(r, /clients\.js:10:5/);
  assert.doesNotMatch(r, /https?:|crm\.exemple/);
  assert.ok(pileReduite('x\n'.repeat(5000)).length <= MAX_PILE);
  assert.equal(pileReduite(undefined), '');
});
test('bruit ignoré : ResizeObserver, « Script error. », extensions, rejets sans message', () => {
  assert.ok(estBruit('ResizeObserver loop completed with undelivered notifications.'));
  assert.ok(estBruit('Script error.'));
  assert.equal(construireAnomalie({ type: 'js', message: 'Script error.' }, CTX), null);
  assert.equal(construireAnomalie({ type: 'js', message: 'boum', source: 'chrome-extension://abc/x.js' }, CTX), null);
  assert.equal(construireAnomalie({ type: 'promesse', message: '' }, CTX), null);
  assert.equal(construireAnomalie({ type: 'autre', message: 'x' }, CTX), null);
  assert.equal(construireAnomalie(null, CTX), null);
});
test('construireAnomalie : enregistrement borné, sans donnée personnelle, id = jour_empreinte stable', () => {
  const brut = { type: 'js', message: 'Cannot read x of ali@exemple.dz', source: 'https://crm.exemple.dz/src/ui/clients.js?v=1', ligne: 42, colonne: 3,
    pile: 'Error\n at f (https://crm.exemple.dz/src/ui/clients.js:42:3)', hash: '#/clients/cli_x9' };
  const a = construireAnomalie(brut, CTX);
  assert.equal(a.message, 'Cannot read x of [mail]');
  assert.equal(a.fichier, 'clients.js');
  assert.equal(a.page, 'clients');
  assert.equal(a.ligne, 42);
  assert.equal(a.id, idAnomalie('2026-12-25', a.cle));
  assert.equal(construireAnomalie(brut, CTX).id, a.id, 'même erreur, même jour → même document');
  assert.notEqual(construireAnomalie({ ...brut, ligne: 43 }, CTX).id, a.id);
  assert.notEqual(construireAnomalie(brut, { ...CTX, jour: '2026-12-26' }).id, a.id);
  assert.match(a.cle, /^[a-z0-9]{1,12}$/);
  assert.equal(JSON.stringify(a).includes('exemple.dz'), false);
});
test('empreinte stable', () => { assert.equal(empreinte('abc'), empreinte('abc')); assert.notEqual(empreinte('abc'), empreinte('abd')); });
test('appareilDe : navigateur et système en clair, sans numéro de version', () => {
  assert.equal(appareilDe('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36'), 'Chrome / Android');
  assert.equal(appareilDe('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Version/17.5 Mobile Safari/604.1'), 'Safari / iOS');
  assert.equal(appareilDe(''), '? / ?');
});
test('creerFile : au plus LIMITE_SESSION envois par session, jamais deux fois la même', () => {
  const f = creerFile();
  assert.equal(f.accepter({ id: 'a' }), true);
  assert.equal(f.accepter({ id: 'a' }), false);
  for (const id of ['b', 'c', 'd', 'e']) assert.equal(f.accepter({ id }), true);
  assert.equal(f.envoyees, LIMITE_SESSION);
  assert.equal(f.accepter({ id: 'z' }), false, 'au-delà de la limite');
  assert.equal(f.accepter(null), false);
});
test('resumeAnomalies : récentes d\'abord, compteurs 24 h / 7 jours', () => {
  const now = Date.UTC(2026, 11, 25, 12);
  const r = resumeAnomalies([{ message: 'a', creeLe: now - 3600_000 }, { message: 'b', creeLe: now - 3 * 86_400_000 }, { message: 'c', creeLe: now - 20 * 86_400_000 }, { x: 1 }], { now });
  assert.deepEqual(r.liste.map((d) => d.message), ['a', 'b', 'c']);
  assert.equal(r.derniere24h, 1);
  assert.equal(r.derniere7j, 2);
  assert.equal(resumeAnomalies(null, { now }).total, 0);
});
