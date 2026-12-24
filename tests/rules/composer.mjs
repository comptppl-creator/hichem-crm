// Compose firestore.rules (inchangé) avec les blocs proposés, au repère « Tout le reste est interdit ».
import { readFileSync } from 'node:fs';
const lire = (f) => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8');
export const REPERE = '    // Tout le reste est interdit.';

export function composerRegles() {
  const base = lire('firestore.rules');
  if (!base.includes(REPERE)) throw new Error('repère introuvable dans firestore.rules');
  return base.replace(REPERE, `${lire('docs/regles-lots-9-10-planning.rules')}\n${REPERE}`);
}
