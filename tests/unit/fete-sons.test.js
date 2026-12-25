import { test } from 'node:test';
import assert from 'node:assert/strict';

// Faux contexte audio : retient les oscillateurs créés et leurs arrêts.
class Param {
  value = 0;
  setValueAtTime() {}
  linearRampToValueAtTime() {}
  exponentialRampToValueAtTime() {}
}
const noeud = (plus = {}) => ({ connect() {}, disconnect() {}, ...plus });
const oscillateurs = [];
let etatVoulu = 'running';
let repriseReussit = true;
class FauxContexte {
  currentTime = 0;
  destination = noeud();
  state = etatVoulu;
  resume() {
    if (!repriseReussit) return Promise.reject(new Error('bloqué'));
    this.state = 'running';
    return Promise.resolve();
  }
  createGain() { return noeud({ gain: new Param() }); }
  createWaveShaper() { return noeud({ curve: null }); }
  createBiquadFilter() { return noeud({ frequency: new Param() }); }
  createOscillator() {
    const o = noeud({
      frequency: new Param(), detune: new Param(), arrets: [], debut: null,
      start(t) { o.debut = t; }, stop(t) { o.arrets.push(t); },
    });
    oscillateurs.push(o);
    return o;
  }
}

const donnees = new Map();
const stockage = { getItem: (k) => donnees.get(k) ?? null, setItem: (k, v) => donnees.set(k, String(v)) };
const poser = (nom, valeur) => Object.defineProperty(globalThis, nom, { value: valeur, configurable: true, writable: true });
const micro = () => new Promise((r) => setImmediate(r));

// Chaque import avec un suffixe différent donne un module neuf.
const charger = (nom) => import(`../../src/ui/fete-sons.js?${nom}`);
const NIVEAUX = ['tache', 'jour', 'semaine', 'badge'];

test('sans Web Audio ni localStorage : import et appels sans erreur', async () => {
  poser('AudioContext', undefined);
  poser('localStorage', undefined);
  const s = await charger('sans');
  assert.equal(s.sonActif(), true);
  s.preparerSon();
  NIVEAUX.forEach((n) => s.jouerSon(n, { delai: 0.3 }));
  s.couperSons();
  s.definirSonActif(false);
  assert.equal(s.sonActif(), false);
});

test('réglage actif par défaut, mémorisé sous hichem.fete.son', async () => {
  poser('localStorage', stockage);
  donnees.clear();
  const s = await charger('persiste');
  assert.equal(s.sonActif(), true);
  s.definirSonActif(false);
  assert.equal(donnees.get('hichem.fete.son'), '0');
  assert.equal((await charger('persiste-bis')).sonActif(), false);
  s.definirSonActif(true);
  assert.equal(s.sonActif(), true);
});

test('localStorage qui refuse : le réglage tient en mémoire', async () => {
  const refus = () => { throw new Error('refusé'); };
  poser('localStorage', { getItem: refus, setItem: refus });
  const s = await charger('refus');
  assert.equal(s.sonActif(), true);
  s.definirSonActif(false);
  assert.equal(s.sonActif(), false);
});

test('rien sans preparerSon ; rien quand le son est coupé ; couper arrête ce qui joue', async () => {
  poser('localStorage', stockage);
  poser('AudioContext', FauxContexte);
  donnees.clear();
  etatVoulu = 'running';
  oscillateurs.length = 0;
  const s = await charger('muet');
  s.jouerSon('jour');
  assert.equal(oscillateurs.length, 0);
  s.preparerSon();
  s.jouerSon('inconnu');
  s.jouerSon('toString');
  assert.equal(oscillateurs.length, 0);
  NIVEAUX.forEach((n) => s.jouerSon(n));
  assert.ok(oscillateurs.length > 10);
  const avant = oscillateurs.length;
  s.definirSonActif(false);
  assert.ok(oscillateurs.every((o) => o.arrets.includes(0.035)));
  s.jouerSon('semaine');
  assert.equal(oscillateurs.length, avant);
});

test('delai décale le début ; tache change de notes à chaque appel', async () => {
  poser('localStorage', stockage);
  poser('AudioContext', FauxContexte);
  donnees.clear();
  etatVoulu = 'running';
  const s = await charger('delai');
  s.preparerSon();
  oscillateurs.length = 0;
  s.jouerSon('badge', { delai: 0.8 });
  assert.ok(Math.abs(oscillateurs[0].debut - 0.81) < 1e-9);
  const freqs = [];
  Param.prototype.setValueAtTime = function set(v) { this.pose = v; };
  for (let i = 0; i < 30; i += 1) {
    oscillateurs.length = 0;
    s.jouerSon('tache');
    freqs.push(`${oscillateurs[0].frequency.pose}/${oscillateurs[2].frequency.pose}`);
  }
  assert.ok(freqs.every((f, i) => i === 0 || f !== freqs[i - 1]));
});

test('lecture bloquée par le navigateur : aucun son programmé, même plus tard', async () => {
  poser('localStorage', stockage);
  poser('AudioContext', FauxContexte);
  donnees.clear();
  etatVoulu = 'suspended';
  repriseReussit = false;
  oscillateurs.length = 0;
  const s = await charger('bloque');
  s.preparerSon();
  s.jouerSon('jour');
  await micro();
  assert.equal(oscillateurs.length, 0);
  repriseReussit = true;
  s.preparerSon();
  await micro();
  assert.equal(oscillateurs.length, 0);
});

test('contexte qui se réveille : le son part, sauf s’il a été coupé entre-temps', async () => {
  poser('localStorage', stockage);
  poser('AudioContext', FauxContexte);
  donnees.clear();
  etatVoulu = 'suspended';
  repriseReussit = true;
  oscillateurs.length = 0;
  const s = await charger('reveil');
  s.preparerSon();
  await micro();
  s.jouerSon('badge');
  assert.ok(oscillateurs.length > 0);

  const t = await charger('reveil-coupe');
  repriseReussit = false;
  t.preparerSon();
  repriseReussit = true;
  oscillateurs.length = 0;
  t.jouerSon('badge');
  t.couperSons();
  await micro();
  assert.equal(oscillateurs.length, 0);
});

test('constructeur AudioContext qui échoue : aucune erreur', async () => {
  poser('localStorage', stockage);
  poser('AudioContext', class { constructor() { throw new Error('trop de contextes'); } });
  donnees.clear();
  const s = await charger('casse');
  s.preparerSon();
  s.jouerSon('tache');
});
