// Point d'entrée de `node --test tests/rules/` : Node 22 ne parcourt pas un dossier passé
// en argument, il le résout comme un module (ce fichier). On charge donc ici tous les
// tests/rules/*.test.mjs, dans un seul processus (un seul environnement de test).
// Chaque fichier reste lançable seul : `node --test tests/rules/operations.test.mjs`.
import { readdirSync } from 'node:fs';

const dossier = new URL('./', import.meta.url);
for (const f of readdirSync(dossier).filter((n) => n.endsWith('.test.mjs')).sort()) {
  await import(new URL(f, dossier).href);
}
