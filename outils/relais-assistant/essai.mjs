// Essai sans le CRM : `npm run essai` (ou `npm run essai -- "ma question"`). Données inventées, aucun outil.
import { readFileSync } from 'node:fs';
import { decoderTexte, lireEnv } from './lib/config.mjs';
import { trouverClaude, expliquer } from './lib/demarrage.mjs';
import { construirePromptDiscussion, interrogerDiscussion } from './lib/discussion.mjs';

let env = {};
try { env = lireEnv(decoderTexte(readFileSync(new URL('./.env', import.meta.url)))); } catch { /* pas de .env : inutile ici */ }
const question = process.argv.slice(2).join(' ') || 'combien de sponsors actifs ?';
const prompt = construirePromptDiscussion({ question, contexte: JSON.stringify({ compteurs: { sponsorsActifs: 4 } }) });
console.log(`Question : ${question}\nDonnées inventées : 4 sponsors actifs. Réponse en cours…`);
const r = await interrogerDiscussion({ config: { claude: trouverClaude(env.RELAIS_CLAUDE || 'claude') }, prompt });
console.log(r.ok ? `Réponse : ${r.reponse}` : `Échec : ${r.code} — ${expliquer(r.code)}`);
process.exitCode = r.ok ? 0 : 1;
