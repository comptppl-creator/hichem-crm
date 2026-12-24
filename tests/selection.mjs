// Choix des tests à lancer d'après les fichiers modifiés (npm run test:rapide). Fonction pure.
// Principe : AU MOINDRE DOUTE, TOUT LANCER. Les tests unitaires tournent toujours (voir rapide.mjs).
import { posix } from 'node:path';

const PARTAGE_AU_DELA = 3; // fichier de src/ importé par plus de 3 autres = partagé → tous les e2e

/**
 * @param {string[]} modifies chemins relatifs au dépôt
 * @param {Record<string,string>} sources contenu des fichiers src/**.js et tests/e2e/*.mjs
 * @returns {{ regles: boolean, e2e: string[] | 'tous', raisons: string[] }}
 */
export function choisir(modifies, sources) {
  const e2e = Object.keys(sources).filter((f) => f.startsWith('tests/e2e/') && f.endsWith('.test.mjs'));
  const choisis = new Set();
  const raisons = [];
  let regles = false;
  let tous = false;
  const tout = (f, pourquoi) => { tous = true; raisons.push(`${f} : ${pourquoi} → tous les e2e`); };

  /** Fichiers (de la liste) qui importent `cible` par un chemin relatif. */
  const importateurs = (cible, liste) => liste.filter((f) => [...sources[f].matchAll(/(?:from\s+|import\s*\(\s*|import\s+)['"](\.[^'"]+)['"]/g)]
    .some((m) => posix.join(posix.dirname(f), m[1]) === cible));
  const fichiersSrc = Object.keys(sources).filter((f) => f.startsWith('src/'));

  for (const f of modifies) {
    if (f.endsWith('.md') || f.startsWith('docs/') || f.startsWith('.github/') || f.startsWith('tests/unit/') || f === '.gitignore') continue;
    if (f === 'firestore.rules') { regles = true; tout(f, 'règles modifiées'); continue; }
    if (f.startsWith('tests/rules/')) { regles = true; continue; }
    if (e2e.includes(f)) { choisis.add(f); continue; }
    if (f.startsWith('tests/e2e/')) {
      const utilisateurs = importateurs(f, e2e);
      if (utilisateurs.length) utilisateurs.forEach((t) => choisis.add(t)); else tout(f, 'outil des tests e2e');
      continue;
    }
    const m = f.match(/^src\/(ui|core|data|i18n)\/(?:(?:fr|ar)\.)?([a-z0-9-]+)\.js$/);
    if (!m || !(f in sources)) { tout(f, 'fichier général, supprimé ou inconnu'); continue; }
    const [, dossier, nom] = m;
    if (['app', 'fr', 'ar'].includes(nom) || importateurs(f, fichiersSrc).length > PARTAGE_AU_DELA) { tout(f, 'fichier partagé'); continue; }
    const ids = dossier === 'ui' ? [...sources[f].matchAll(/\bid: '([a-z][a-z0-9-]{4,})'/g)].map((x) => new RegExp(`#${x[1]}(?![a-z0-9-])`)) : [];
    const directs = importateurs(f, e2e);
    const trouves = e2e.filter((t) => directs.includes(t) || posix.basename(t).includes(nom) || ids.some((re) => re.test(sources[t])));
    if (trouves.length) trouves.forEach((t) => choisis.add(t)); else tout(f, 'aucun e2e identifié');
  }
  return { regles, e2e: tous ? 'tous' : [...choisis].sort(), raisons };
}
