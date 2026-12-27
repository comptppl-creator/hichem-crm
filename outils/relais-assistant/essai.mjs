// Essai sans le CRM : `npm run essai` (ou `npm run essai -- "ma question"`). Données inventées, aucun outil.
import { readFileSync } from 'node:fs';
import { decoderTexte, lireEnv } from './lib/config.mjs';
import { trouverClaude, expliquer } from './lib/demarrage.mjs';
import { construirePromptDiscussion, interrogerDiscussion } from './lib/discussion.mjs';

let env = {};
try { env = lireEnv(decoderTexte(readFileSync(new URL('./.env', import.meta.url)))); } catch { /* pas de .env : inutile ici */ }
const question = process.argv.slice(2).join(' ') || 'combien de sponsors actifs ?';
const contexte = JSON.stringify({
  compteurs: { sponsorsActifs: 4 },
  clients: [{
    nom: 'Boutique Essai', telephone: '0550 00 00 00', soldeDzd: 12000,
    pages: [{ plateforme: 'facebook', nom: 'Boutique Essai DZ', pageId: '100000000000001', principale: true }],
    paiements: [{ date: '2026-12-20', montantDzd: 5000, caisse: 'especes' }],
  }],
});
const prompt = construirePromptDiscussion({ question, contexte });
console.log(`Question : ${question}\nDonnées inventées : 4 sponsors actifs ; « Boutique Essai » doit 12 000 DA. Réponse en cours…`);
const r = await interrogerDiscussion({ config: { claude: trouverClaude(env.RELAIS_CLAUDE || 'claude') }, prompt });
console.log(r.ok ? `Réponse : ${r.reponse}` : `Échec : ${r.code} — ${expliquer(r.code)}`);
process.exitCode = r.ok ? 0 : 1;
