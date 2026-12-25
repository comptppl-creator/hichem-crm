// Faux claude de la discussion : note ce qu'il a reçu et répond selon le scénario écrit par le test.
import { readFileSync, appendFileSync, readdirSync } from 'node:fs';
import { fluxDiscussion } from './donnees.mjs';

const scenario = JSON.parse(readFileSync(process.env.FAUX_DISCUSSION_SCENARIO, 'utf8'));
let prompt = '';
for await (const morceau of process.stdin) prompt += morceau;
appendFileSync(scenario.trace, `${JSON.stringify({
  args: process.argv.slice(2), prompt, cwd: process.cwd(), fichiers: readdirSync('.'),
  env: Object.keys(process.env).filter((k) => /^(RELAIS_|ANTHROPIC_)/.test(k)),
})}\n`);
if (scenario.attendreMs) await new Promise((r) => setTimeout(r, scenario.attendreMs));
if (scenario.plante) process.exit(1);
process.stdout.write(fluxDiscussion(scenario));
