// Le script de suppression du workflow « Remise à zéro », exécuté tel quel sur l'ÉMULATEUR (projet demo-, jamais la vraie base).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PROJET = 'demo-crm';
const FS = process.env.FIRESTORE_EMULATOR_HOST;
const base = () => `http://${FS}/v1/projects/${PROJET}/databases/(default)/documents`;
const OWNER = { 'content-type': 'application/json', authorization: 'Bearer owner' };

test('remise à zéro : vide les collections de la liste, garde les autres', async () => {
  assert.match(FS ?? '', /^(127\.0\.0\.1|localhost):\d+$/, 'émulateur obligatoire');
  const yml = readFileSync(new URL('../../.github/workflows/remise-a-zero.yml', import.meta.url), 'utf8');
  const videes = /COLLECTIONS: >-\n([\s\S]*?)\n    steps:/.exec(yml)[1].split(/\s+/).filter(Boolean);
  const script = /- name: Vider les collections de la liste blanche\n\s+run: \|\n([\s\S]*?)\n      - name:/.exec(yml)[1]
    .replace(/\$\{\{[^}]*\}\}/g, 'test').replace(/^\s*export GOOGLE_APPLICATION_CREDENTIALS=.*$/m, '');
  const gardees = ['users', 'settings', 'studioReglages', 'offres', 'comptesPub', 'employes'];
  for (const col of [...videes, ...gardees]) {
    const r = await fetch(`${base()}/${col}/doc_raz`, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields: {} }) });
    assert.ok(r.ok, col);
  }
  const dossier = mkdtempSync(join(tmpdir(), 'raz-'));
  const env = { ...process.env, PROJET, COLLECTIONS: videes.join(' '), GITHUB_STEP_SUMMARY: join(dossier, 'resume.md') };
  delete env.GOOGLE_APPLICATION_CREDENTIALS;
  // La CLI firebase exige une connexion même sur l'émulateur : doublure de `npx`, qui n'accepte que la commande attendue
  // et ne supprime que le document témoin, sur l'émulateur. Le test porte sur la boucle et la liste, pas sur la CLI.
  const doublure = `npx() {
  [ "$1 $2 $4 $5 $6 $7 $8" = "firebase firestore:delete --recursive --force --project ${PROJET} --non-interactive" ] || return 1
  curl -sf -o /dev/null --noproxy '*' -X DELETE -H 'Authorization: Bearer owner' "${base()}/$3/doc_raz"
}
`;
  const r = spawnSync('bash', ['-c', doublure + script], { encoding: 'utf8', env });
  rmSync(dossier, { recursive: true, force: true });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const reste = [];
  for (const col of [...videes, ...gardees]) {
    if ((await fetch(`${base()}/${col}/doc_raz`, { headers: OWNER })).ok) reste.push(col);
  }
  assert.deepEqual(reste.sort(), [...gardees].sort());
  for (const col of ['remboursements', 'comptagesCaisse', 'demandesVerification', 'objectifsSemaine']) assert.ok(videes.includes(col), col);
});
