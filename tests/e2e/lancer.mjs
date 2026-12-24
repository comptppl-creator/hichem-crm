// Lance TOUS les tests/e2e/*.test.mjs, un fichier après l'autre (ils vident tous les données de
// l'émulateur : exécution séquentielle obligatoire SUR UN MÊME ÉMULATEUR). À lancer sous les émulateurs :
//   firebase emulators:exec --only firestore,auth --project demo-crm "node tests/e2e/lancer.mjs"
// Variable facultative E2E_SHARD="i/n" : ne lance que la part i sur n (utilisée par .github/workflows/tests.yml).
// Plus rapide en local (plusieurs émulateurs en parallèle) : npm run test:e2e:rapide (paralleles.mjs).
import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const dossier = dirname(fileURLToPath(import.meta.url));
const fichiers = readdirSync(dossier).filter((f) => f.endsWith('.test.mjs')).sort().map((f) => join('tests/e2e', f));
if (!fichiers.length) { console.error('Aucun test e2e trouvé.'); process.exit(1); }
const part = process.env.E2E_SHARD ? [`--test-shard=${process.env.E2E_SHARD}`] : [];
const r = spawnSync(process.execPath, ['--test', '--test-concurrency=1', ...part, ...fichiers], {
  stdio: 'inherit', cwd: join(dossier, '..', '..'),
});
process.exit(r.status ?? 1);
