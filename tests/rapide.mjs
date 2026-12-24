// npm run test:rapide — unitaires, puis seulement les e2e (et les règles) touchés par vos modifications.
//   npm run test:rapide -- --liste        montre le choix sans rien lancer
//   npm run test:rapide -- --base=<réf>   comparer à une autre référence que origin/main
// C'est un contrôle de travail : la suite complète (CI « Tests » ou test:all) reste obligatoire avant de publier.
import { readdirSync, readFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join, basename } from 'node:path';
import { choisir } from './selection.mjs';

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const git = (...a) => execFileSync('git', a, { cwd: RACINE, encoding: 'utf8' }).split('\n').filter(Boolean);
const base = process.argv.find((a) => a.startsWith('--base='))?.slice(7) || 'origin/main';

const sources = {};
for (const dossier of ['src/core', 'src/data', 'src/ui', 'src/i18n', 'src/import', 'tests/e2e']) {
  for (const f of readdirSync(join(RACINE, dossier))) if (/\.m?js$/.test(f)) sources[`${dossier}/${f}`] = readFileSync(join(RACINE, dossier, f), 'utf8');
}
let choix;
try {
  const depuis = git('merge-base', base, 'HEAD')[0];
  // committé depuis la base + non committé + nouveaux fichiers
  const modifies = [...new Set([...git('diff', '--name-only', '--no-renames', depuis), ...git('ls-files', '--others', '--exclude-standard')])];
  choix = choisir(modifies, sources);
  console.log(`${modifies.length} fichier(s) modifié(s) depuis ${base}.`);
} catch (e) {
  console.warn(`Comparaison avec ${base} impossible (${e.message.split('\n')[0]}) : tout sera lancé.`);
  choix = { regles: true, e2e: 'tous', raisons: [] };
}
choix.raisons.forEach((r) => console.log(`  ${r}`));
const liste = choix.e2e === 'tous' ? 'tous' : choix.e2e.map((f) => basename(f));
console.log(`Unitaires : oui. Règles : ${choix.regles ? 'oui' : 'non'}. e2e : ${liste === 'tous' ? 'tous' : liste.join(', ') || 'aucun'}.`);
if (process.argv.includes('--liste')) process.exit(0);

const lancer = (args, env = {}) => {
  const r = spawnSync('npm', args, { cwd: RACINE, stdio: 'inherit', env: { ...process.env, ...env }, shell: process.platform === 'win32' });
  if (r.status !== 0) process.exit(r.status ?? 1);
};
lancer(['test']);
if (choix.regles) lancer(['run', 'test:rules']);
if (liste === 'tous') lancer(['run', 'test:e2e:rapide']);
else if (liste.length) lancer(['run', 'test:e2e:rapide'], { E2E_FICHIERS: liste.join(',') });
