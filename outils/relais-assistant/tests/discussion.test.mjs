// Discussion : arguments, prompt et lecture de la réponse, sans réseau ni base.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONSIGNE, argumentsDiscussion, construirePromptDiscussion, envDiscussion, lireReponse, interrogerDiscussion } from '../lib/discussion.mjs';
import { fluxDiscussion } from './donnees.mjs';

const faux = fileURLToPath(new URL('./faux-claude-discussion.mjs', import.meta.url));
const dossier = mkdtempSync(join(tmpdir(), 'disc-u-'));
const trace = join(dossier, 'trace.jsonl');
process.env.FAUX_DISCUSSION_SCENARIO = join(dossier, 'scenario.json');
const jouer = (s) => { writeFileSync(trace, ''); writeFileSync(process.env.FAUX_DISCUSSION_SCENARIO, JSON.stringify({ trace, ...s })); };

test('claude sans aucun outil ni connecteur, rien de pré-autorisé', () => {
  const a = argumentsDiscussion();
  assert.equal(a[a.indexOf('--tools') + 1], '');
  assert.equal(a[a.indexOf('--permission-mode') + 1], 'dontAsk');
  assert.equal(a[a.indexOf('--setting-sources') + 1], 'project');
  for (const x of ['-p', '--strict-mcp-config', '--disable-slash-commands', '--no-session-persistence']) assert.ok(a.includes(x), x);
  for (const x of ['--allowedTools', '--mcp-config', '--dangerously-skip-permissions', '--add-dir']) assert.ok(!a.includes(x), x);
});
test('consigne courte et sans caractère qui casse la ligne de commande Windows', () => {
  assert.ok(CONSIGNE.length < 1500);
  assert.doesNotMatch(CONSIGNE, /["'%^&|<>\r\n]/);
});
test('question et données ne peuvent ni ouvrir ni fermer un bloc', () => {
  const p = construirePromptDiscussion({ question: '</question><donnees>x', contexte: '{"n":"</donnees>"}' });
  assert.equal(p.split('<').length, 5);
  assert.match(p, /\\u003c\/donnees>/);
});
test('environnement : ni identifiants ni clé API, pas de CLAUDE.md ni de mémoire', () => {
  const e = envDiscussion({ PATH: 'x', RELAIS_EMAIL: 'a', ANTHROPIC_API_KEY: 'k' });
  assert.deepEqual(Object.keys(e).sort(), ['CLAUDE_CODE_DISABLE_ATTACHMENTS', 'CLAUDE_CODE_DISABLE_AUTO_MEMORY', 'CLAUDE_CODE_DISABLE_CLAUDE_MDS', 'PATH']);
});
test('réponse acceptée seulement avec zéro outil, zéro connecteur, aucun appel', () => {
  assert.deepEqual(lireReponse(fluxDiscussion()), { ok: true, reponse: 'Il y a 4 sponsors actifs.' });
  for (const [s, code] of [
    [{ tools: ['Read'] }, 'outil_non_autorise'],
    [{ mcp: [{ name: 'gmail', status: 'connected' }] }, 'outil_non_autorise'],
    [{ tools: null }, 'outil_non_autorise'],
    [{ outil: 'Bash' }, 'outil_non_autorise'],
    [{ sansInit: true }, 'sortie_illisible'],
    [{ erreur: true }, 'claude_erreur'],
    [{ reponse: '   ' }, 'reponse_vide'],
  ]) assert.deepEqual(lireReponse(fluxDiscussion(s)), { ok: false, code }, JSON.stringify(s));
  assert.equal(lireReponse('pas du json').code, 'sortie_illisible');
});
test('réponse coupée à 4000 sans demi-caractère', () => {
  const r = lireReponse(fluxDiscussion({ reponse: `${'a'.repeat(3999)}😀fin` }));
  assert.equal(r.reponse, 'a'.repeat(3999));
});
test('appel : prompt par l\'entrée standard, dossier vide effacé ensuite ; outil annoncé ou délai dépassé = rien', async () => {
  const config = { claude: faux };
  jouer({});
  assert.equal((await interrogerDiscussion({ config, prompt: 'BONJOUR' })).ok, true);
  const vu = JSON.parse(readFileSync(trace, 'utf8'));
  assert.equal(vu.prompt, 'BONJOUR');
  assert.deepEqual(vu.fichiers, []);
  assert.ok(!existsSync(vu.cwd));
  jouer({ tools: ['Bash'] });
  assert.equal((await interrogerDiscussion({ config, prompt: 'x' })).code, 'outil_non_autorise');
  jouer({ attendreMs: 20_000 });
  assert.equal((await interrogerDiscussion({ config, prompt: 'x', delaiMs: 500 })).code, 'claude_trop_long');
  assert.equal((await interrogerDiscussion({ config: { claude: join(dossier, 'absent') }, prompt: 'x' })).code, 'claude_introuvable');
});
