// Écrit dans assets/demarrage.js la liste des modules du démarrage à précharger. À relancer quand les
// imports changent :   npm run precharger   (tests/unit/precharger.test.js échoue si la liste est périmée)
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, posix } from 'node:path';

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const lire = (f) => readFileSync(join(RACINE, f), 'utf8');
/** Modules chargés avant le premier écran utile : connexion, ou accueil si déjà connecté. */
export const ENTREES = ['src/ui/app.js', 'src/ui/connexion.js', 'src/data/session.js', 'src/data/reglages.js', 'src/ui/aujourdhui.js'];
export const FICHIER = 'assets/demarrage.js';
export const DEBUT = '// liste : générée par `npm run precharger`';
export const FIN = '// fin liste';

/** Graphe des imports STATIQUES locaux (les import() à la demande restent à la demande). */
export function graphe(entrees = ENTREES) {
  const vus = new Set();
  const visiter = (f) => {
    if (vus.has(f)) return;
    vus.add(f);
    for (const m of lire(f).matchAll(/^\s*(?:import|export)\s+(?:[^'"();]*?\sfrom\s+)?['"](\.[^'"]+)['"]/gm)) {
      visiter(posix.join(posix.dirname(f), m[1]));
    }
  };
  entrees.forEach(visiter);
  return [...vus].filter((f) => f !== 'src/ui/app.js').sort();
}

export function bloc() {
  const version = lire('src/data/sdk.js').match(/VERSION = '([\d.]+)'/)[1];
  const urls = [...['app', 'auth', 'firestore'].map((n) => `https://www.gstatic.com/firebasejs/${version}/firebase-${n}.js`), ...graphe()];
  return [`  ${DEBUT}`, '  const MODULES = [', ...urls.map((u) => `    '${u}',`), '  ];', `  ${FIN}`].join('\n');
}

export function appliquer(source) {
  const debut = source.indexOf(`  ${DEBUT}`);
  const fin = source.indexOf(FIN);
  if (debut < 0 || fin < 0) throw new Error(`${FICHIER} : repères de préchargement introuvables`);
  return source.slice(0, debut) + bloc() + source.slice(fin + FIN.length);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const f = join(RACINE, FICHIER);
  writeFileSync(f, appliquer(readFileSync(f, 'utf8')));
  console.log(`${FICHIER} : ${graphe().length + 3} préchargements.`);
}
