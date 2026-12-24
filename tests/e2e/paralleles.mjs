// =============================================================================
// tests/e2e/paralleles.mjs — Suite e2e complète sur N jeux d'émulateurs en parallèle (local).
//
//   npm run test:e2e:rapide            (N = 3 par défaut)
//   E2E_JOBS=2 npm run test:e2e:rapide
//
// Chaque « ouvrier » a son propre réseau isolé (unshare --net), donc ses propres émulateurs sur les ports
// d'origine (8080 / 9099, les seuls autorisés par la CSP d'index.html) et ses propres données. Il prend
// le fichier suivant dans une file commune : un émulateur ne sert jamais deux fichiers à la fois.
// Demande Linux avec root (conteneurs de développement). Sinon : repli sur un seul ouvrier.
// Prérequis : émulateur Firestore déjà téléchargé (le réseau isolé n'a pas internet).
// Les journaux et captures vont dans <tmp>/hichem-e2e-XXXX/ (chemin affiché).
// Échec si un fichier échoue, n'est pas lancé, ou SAUTE des tests (ex. playwright introuvable).
// =============================================================================
import { readdirSync, readFileSync, writeFileSync, mkdirSync, mkdtempSync, statSync, openSync, closeSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import os from 'node:os';

const dossier = dirname(fileURLToPath(import.meta.url));
const RACINE = join(dossier, '..', '..');
const lire = (f) => { try { return readFileSync(f, 'utf8'); } catch { return ''; } };
// Les plus gros fichiers d'abord : les ouvriers finissent à peu près en même temps.
// E2E_FICHIERS="a.test.mjs,b.test.mjs" : seulement ceux-là (test:rapide).
const demandes = process.env.E2E_FICHIERS?.split(',').filter(Boolean);
const fichiers = readdirSync(dossier).filter((f) => f.endsWith('.test.mjs') && (!demandes || demandes.includes(f)))
  .sort((a, b) => statSync(join(dossier, b)).size - statSync(join(dossier, a)).size);

if (!fichiers.length || (demandes && fichiers.length !== demandes.length)) {
  console.error(`Fichiers e2e introuvables (E2E_FICHIERS=${process.env.E2E_FICHIERS ?? ''}).`);
  process.exit(1);
}

/** Mode ouvrier (lancé SOUS les émulateurs) : réserve un fichier (mkdir atomique) puis le lance. */
function ouvrier(sortie) {
  for (const f of fichiers) {
    try { mkdirSync(join(sortie, 'pris', f)); } catch { continue; }
    const fd = openSync(join(sortie, `${f}.log`), 'w');
    const debut = Date.now();
    const r = spawnSync(process.execPath, ['--test', '--test-reporter=tap', join('tests/e2e', f)], {
      cwd: RACINE, stdio: ['ignore', fd, fd],
    });
    closeSync(fd);
    writeFileSync(join(sortie, `${f}.fin`), JSON.stringify({ code: r.status ?? 1, s: Math.round((Date.now() - debut) / 1000) }));
    console.log(`[ouvrier ${process.env.E2E_OUVRIER}] ${r.status === 0 ? 'ok ' : 'KO '} ${f}`);
  }
}

/** Mode principal : un `emulators:exec` par ouvrier, puis bilan. */
async function principal() {
  const isole = spawnSync('unshare', ['--net', 'python3', '-I', join(dossier, 'reseau-isole.py'), 'true'], { stdio: 'ignore' }).status === 0;
  const jobs = isole ? Math.min(fichiers.length, Math.max(1, Number(process.env.E2E_JOBS) || 3)) : 1;
  if (!isole) console.warn('Réseau isolé impossible (il faut Linux et root) : un seul ouvrier, pas de parallélisme.');
  const sortie = mkdtempSync(join(os.tmpdir(), 'hichem-e2e-'));
  mkdirSync(join(sortie, 'pris'));
  if (spawnSync('firebase', ['setup:emulators:firestore'], { cwd: RACINE, stdio: 'ignore', shell: process.platform === 'win32' }).status !== 0) {
    console.warn('Téléchargement de l\'émulateur Firestore non confirmé.');
  }
  const env = { ...process.env, E2E_SORTIE: sortie };
  if (isole) for (const cle of Object.keys(env)) if (/^https?_proxy$/i.test(cle)) delete env[cle];
  const enfants = [];
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => { enfants.forEach((e) => e.kill('SIGINT')); setTimeout(() => process.exit(130), 5000); });
  }
  const debut = Date.now();
  console.log(`${fichiers.length} fichiers, ${jobs} ouvrier(s) — journaux : ${sortie}`);
  await Promise.all(Array.from({ length: jobs }, (_, i) => new Promise((fini) => {
    let commande = ['firebase', 'emulators:exec', '--only', 'firestore,auth', '--project', 'demo-crm',
      'node tests/e2e/paralleles.mjs --ouvrier'];
    if (isole) commande = ['unshare', '--net', 'python3', '-I', join(dossier, 'reseau-isole.py'), ...commande];
    const journal = openSync(join(sortie, `emulateurs-${i + 1}.log`), 'w');
    const enfant = spawn(commande[0], commande.slice(1), {
      cwd: RACINE, stdio: ['ignore', 'pipe', journal], shell: !isole && process.platform === 'win32',
      env: { ...env, E2E_OUVRIER: String(i + 1), CAPTURES_DIR: join(sortie, `captures-${i + 1}`) },
    });
    enfants.push(enfant);
    enfant.stdout.on('data', (d) => {
      writeFileSync(journal, d);
      for (const l of String(d).split('\n')) if (l.startsWith('[ouvrier ')) console.log(l);
    });
    enfant.on('error', (e) => { console.error(`ouvrier ${i + 1} : ${e.message}`); fini(); });
    enfant.on('close', (code) => {
      if (code) console.error(`ouvrier ${i + 1} : émulateurs arrêtés avec le code ${code} (voir emulateurs-${i + 1}.log)`);
      closeSync(journal); fini();
    });
  })));

  const total = { tests: 0, pass: 0, fail: 0, cancelled: 0, skipped: 0, todo: 0 };
  const echecs = [];
  for (const f of fichiers) {
    const journal = lire(join(sortie, `${f}.log`));
    const fin = lire(join(sortie, `${f}.fin`));
    for (const cle of Object.keys(total)) total[cle] += Number(journal.match(new RegExp(`^# ${cle} (\\d+)`, 'm'))?.[1] || 0);
    if (!fin) echecs.push(`${f} : non lancé ou interrompu`);
    else if (JSON.parse(fin).code !== 0) echecs.push(`${f} : ÉCHEC (${join(sortie, `${f}.log`)})`);
    else if (/# SKIP\b|^# skipped [1-9]/m.test(journal)) echecs.push(`${f} : des tests ont été SAUTÉS (${join(sortie, `${f}.log`)})`);
  }
  console.log(`\n# tests ${total.tests}\n# pass ${total.pass}\n# fail ${total.fail}\n# cancelled ${total.cancelled}\n# skipped ${total.skipped}\n# todo ${total.todo}`);
  console.log(`# durée ${Math.round((Date.now() - debut) / 1000)} s`);
  if (echecs.length) console.error(`\n${echecs.join('\n')}`);
  process.exit(echecs.length || total.fail || total.cancelled ? 1 : 0);
}

if (process.argv.includes('--ouvrier')) ouvrier(process.env.E2E_SORTIE);
else await principal();
