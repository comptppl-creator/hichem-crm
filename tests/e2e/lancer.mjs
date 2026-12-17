// Lance TOUS les tests/e2e/*.test.mjs, un fichier après l'autre (ils vident tous les données de
// l'émulateur : exécution séquentielle obligatoire). À lancer sous les émulateurs firestore + auth :
//   firebase emulators:exec --only firestore,auth --project demo-crm "node tests/e2e/lancer.mjs"
import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const dossier = dirname(fileURLToPath(import.meta.url));
const fichiers = readdirSync(dossier).filter((f) => f.endsWith('.test.mjs')).sort().map((f) => join('tests/e2e', f));
if (!fichiers.length) { console.error('Aucun test e2e trouvé.'); process.exit(1); }
const r = spawnSync(process.execPath, ['--test', '--test-concurrency=1', ...fichiers], {
  stdio: 'inherit', cwd: join(dossier, '..', '..'),
});
process.exit(r.status ?? 1);
