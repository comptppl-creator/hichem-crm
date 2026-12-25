import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { decoderTexte, lireEnv } from '../lib/config.mjs';
import { prendreVerrou, trouverClaude, claudeRepond, erreurDefinitive, expliquer } from '../lib/demarrage.mjs';
import { envClaude } from '../lib/claude.mjs';

test('.env enregistré par Windows : UTF-8 avec ou sans BOM, UTF-16, ANSI', () => {
  const texte = 'RELAIS_MOT_DE_PASSE=été2026\r\n';
  const cas = [
    Buffer.from(texte, 'utf8'),
    Buffer.from(`\uFEFF${texte}`, 'utf8'),
    Buffer.from(`\uFEFF${texte}`, 'utf16le'),
    Buffer.from(`\uFEFF${texte}`, 'utf16le').swap16(),
    Buffer.from(texte, 'latin1'),
  ];
  for (const b of cas) assert.equal(lireEnv(decoderTexte(b)).RELAIS_MOT_DE_PASSE, 'été2026');
});
test('clé API : retirée quelle que soit la casse (Windows ignore la casse)', () => {
  assert.deepEqual(envClaude({ Path: 'p', Anthropic_Api_Key: 'k', relais_mot_de_passe: 'x' }), { Path: 'p', CLAUDE_CODE_DISABLE_ATTACHMENTS: '1' });
});
test('un seul relais à la fois, et le verrou disparaît avec le programme (même tué)', async () => {
  const dossier = mkdtempSync(join(tmpdir(), 'verrou é '));
  const code = `import { prendreVerrou } from ${JSON.stringify(new URL('../lib/demarrage.mjs', import.meta.url).href)};
    await prendreVerrou(${JSON.stringify(dossier)}); console.log('pris'); setInterval(() => {}, 1000);`;
  const autre = spawn(process.execPath, ['--input-type=module', '-e', code], { stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((f) => autre.stdout.once('data', f));
  assert.equal(await prendreVerrou(dossier), null);
  const fini = new Promise((f) => autre.once('exit', f));
  autre.kill('SIGKILL');
  await fini;
  const verrou = await prendreVerrou(dossier);
  assert.ok(verrou);
  verrou.close();
});
test('claude.exe est trouvé dans le dossier d\'installation même absent du PATH', () => {
  const chez = join('C:', 'Users', 'Élodie B', '.local', 'bin', 'claude.exe');
  const o = { platform: 'win32', home: join('C:', 'Users', 'Élodie B'), existe: (p) => p === chez };
  assert.equal(trouverClaude('claude', o), chez);
  assert.equal(trouverClaude('D:\\outils\\claude.exe', o), 'D:\\outils\\claude.exe');
  assert.equal(trouverClaude('claude', { ...o, existe: () => false }), 'claude');
});
test('claude introuvable détecté au démarrage', async () => {
  assert.equal(await claudeRepond(process.execPath), true);
  assert.equal(await claudeRepond(join(tmpdir(), 'pas-de-claude.exe')), false);
});
test('erreurs de démarrage : seul un réglage faux arrête le relais, le reste est réessayé', () => {
  for (const code of ['auth/invalid-credential', 'auth/invalid-email', 'auth/user-disabled', 'auth/wrong-password']) assert.equal(erreurDefinitive({ code }), true, code);
  for (const code of ['auth/network-request-failed', 'auth/too-many-requests', 'auth/internal-error', 'unavailable']) assert.equal(erreurDefinitive({ code }), false, code);
  assert.equal(erreurDefinitive(new Error('Ce compte n\'est pas un compte assistant actif.')), true);
});
test('les codes du journal sont expliqués en français', () => {
  assert.match(expliquer('auth/invalid-credential'), /mot de passe/);
  assert.match(expliquer('claude_erreur'), /Claude/);
  assert.equal(expliquer('inconnu_total'), 'inconnu_total');
});
