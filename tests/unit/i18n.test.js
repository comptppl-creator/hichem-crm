import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';

const racine = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const dicos = async (lang) => {
  const noms = lang === 'fr'
    ? ['fr', 'fr.clients', 'fr.argent', 'fr.pub', 'fr.equipe', 'fr.reglages', 'fr.suivi', 'fr.historique', 'fr.clients-rentables', 'fr.rh', 'fr.alertes', 'fr.sections', 'fr.studio', 'fr.cartes', 'fr.supervision', 'fr.campagnes', 'fr.avalider', 'fr.pages', 'fr.fin', 'fr.relances', 'fr.parpage', 'fr.tuto', 'fr.objectifs', 'fr.cloture', 'fr.rembours', 'fr.verif', 'fr.fusion', 'fr.journal', 'fr.controle', 'fr.tableau', 'fr.compta', 'fr.prolonger', 'fr.fete', 'fr.discussion']
    : ['ar', 'ar.clients', 'ar.argent', 'ar.pub', 'ar.equipe', 'ar.reglages', 'ar.suivi', 'ar.historique', 'ar.clients-rentables', 'ar.rh', 'ar.alertes', 'ar.sections', 'ar.studio', 'ar.cartes', 'ar.supervision', 'ar.campagnes', 'ar.avalider', 'ar.pages', 'ar.fin', 'ar.relances', 'ar.parpage', 'ar.tuto', 'ar.objectifs', 'ar.cloture', 'ar.rembours', 'ar.verif', 'ar.fusion', 'ar.journal', 'ar.controle', 'ar.tableau', 'ar.compta', 'ar.prolonger', 'ar.fete', 'ar.discussion'];
  const r = {};
  for (const n of noms) Object.assign(r, (await import(`../../src/i18n/${n}.js`)).default);
  return r;
};

const fichiersUi = readdirSync(join(racine, 'src/ui')).filter((f) => f.endsWith('.js'));

/** Clés littérales t('…') et préfixes des clés dynamiques t(`pref.${…}`) dans src/ui. */
function clesUtilisees() {
  const litterales = new Map(); // clé → fichiers
  const prefixes = new Map();
  for (const f of fichiersUi) {
    const src = readFileSync(join(racine, 'src/ui', f), 'utf8');
    for (const m of src.matchAll(/(?<![\w.$])(?:t|aCle)\(\s*(['"])([A-Za-z0-9_.]+)\1/g)) {
      if (!litterales.has(m[2])) litterales.set(m[2], new Set());
      litterales.get(m[2]).add(f);
    }
    for (const m of src.matchAll(/(?<![\w.$])(?:t|aCle)\(\s*`([A-Za-z0-9_.]+?)\$\{/g)) {
      if (!prefixes.has(m[1])) prefixes.set(m[1], new Set());
      prefixes.get(m[1]).add(f);
    }
  }
  return { litterales, prefixes };
}

test('toutes les clés t(\'…\') utilisées dans src/ui existent en français', async () => {
  const fr = await dicos('fr');
  const { litterales } = clesUtilisees();
  assert.ok(litterales.size > 100, 'le parsing doit trouver les clés');
  const manquantes = [...litterales].filter(([k]) => typeof fr[k] !== 'string')
    .map(([k, fs]) => `${k} (${[...fs].join(', ')})`);
  assert.deepEqual(manquantes, [], `clés absentes de fr : ${manquantes.join(' ; ')}`);
});

test('les clés dynamiques t(`préfixe.${…}`) ont au moins une clé fr de ce préfixe', async () => {
  const fr = await dicos('fr');
  const { prefixes } = clesUtilisees();
  const sans = [...prefixes.keys()].filter((p) => !Object.keys(fr).some((k) => k.startsWith(p)));
  assert.deepEqual(sans, [], `préfixes sans clé fr : ${sans.join(', ')}`);
});

test('ar contient toutes les clés de fr (liste des manques)', async () => {
  const fr = await dicos('fr');
  const ar = await dicos('ar');
  const manquantes = Object.keys(fr).filter((k) => typeof ar[k] !== 'string');
  assert.deepEqual(manquantes, [], `${manquantes.length} clé(s) fr absentes de ar : ${manquantes.join(', ')}`);
});

test('ar n\'a pas de clé inconnue de fr, ni de valeur vide', async () => {
  const fr = await dicos('fr');
  const ar = await dicos('ar');
  const en_trop = Object.keys(ar).filter((k) => typeof fr[k] !== 'string');
  assert.deepEqual(en_trop, [], `clés ar absentes de fr : ${en_trop.join(', ')}`);
  const vides = Object.entries(ar).filter(([, v]) => typeof v !== 'string' || v.trim() === '').map(([k]) => k);
  assert.deepEqual(vides, []);
});

test('mêmes variables {x} en fr et en ar', async () => {
  const fr = await dicos('fr');
  const ar = await dicos('ar');
  const vars = (s) => [...s.matchAll(/\{([A-Za-z0-9_]+)\}/g)].map((m) => m[1]).sort().join(',');
  const diff = Object.keys(ar).filter((k) => typeof fr[k] === 'string' && vars(fr[k]) !== vars(ar[k]));
  assert.deepEqual(diff, [], `variables différentes : ${diff.join(', ')}`);
});
