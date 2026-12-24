// Faux claude : aucune connexion à Meta/TikTok. Répond selon le scénario écrit par le test et note ce qu'il a reçu.
import { readFileSync, appendFileSync } from 'node:fs';
import { flux } from './donnees.mjs';

const scenario = JSON.parse(readFileSync(process.env.FAUX_CLAUDE_SCENARIO, 'utf8'));
let prompt = '';
for await (const morceau of process.stdin) prompt += morceau;
const args = process.argv.slice(2);
appendFileSync(scenario.trace, `${JSON.stringify({ args, prompt, env: Object.keys(process.env).filter((k) => /^(RELAIS_|ANTHROPIC_)/.test(k)) })}\n`);
if (scenario.attendreMs) await new Promise((r) => setTimeout(r, scenario.attendreMs));
if (scenario.plante) process.exit(1);
const outil = args[args.indexOf('--allowedTools') + 1].split(',')[1];
process.stdout.write(flux({ outil, sortie: scenario.sortie }));
