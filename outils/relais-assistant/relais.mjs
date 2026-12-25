// Point d'entrée : `node relais.mjs` (ou double-clic sur demarrer.bat). Voir README.md.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { initializeApp } from 'firebase/app';
import { getAuth, connectAuthEmulator, signInWithEmailAndPassword } from 'firebase/auth';
import { initializeFirestore, connectFirestoreEmulator } from 'firebase/firestore';
import { firebaseConfig } from '../../config/firebase-config.js';
import { decoderTexte, lireEnv, chargerConfig } from './lib/config.mjs';
import { prendreVerrou, trouverClaude, claudeRepond, erreurDefinitive, expliquer } from './lib/demarrage.mjs';
import { creerJournal } from './lib/journal.mjs';
import { demarrerRelais } from './lib/relais.mjs';
import { demarrerDiscussion } from './lib/discussion.mjs';

// Code 2 = réglage à corriger (demarrer.bat s'arrête) ; code 1 = panne passagère (demarrer.bat relance).
const ARRET_DEFINITIF = 2;
const ici = dirname(fileURLToPath(import.meta.url));
const dossier = join(ici, 'journal');
const journal = creerJournal(dossier);
async function principal() {
  let config;
  try {
    config = chargerConfig(lireEnv(decoderTexte(readFileSync(join(ici, '.env')))));
  } catch (e) {
    journal(e.code === 'ENOENT' ? 'Fichier .env absent (attention : pas « .env.txt ») : voir README.md, étape 5.' : e.message);
    process.exit(ARRET_DEFINITIF);
  }
  if (!await prendreVerrou(dossier)) { journal('Le relais est déjà lancé sur cet ordinateur : garde l\'autre fenêtre.'); process.exit(ARRET_DEFINITIF); }
  config.claude = trouverClaude(config.claude);
  if (!await claudeRepond(config.claude)) {
    journal('Claude Code ne se lance pas : installe-le (README, étape 1) ou écris le chemin de claude.exe dans RELAIS_CLAUDE (fichier .env).');
    process.exit(ARRET_DEFINITIF);
  }

  // Émulateur seulement si les variables de test sont posées.
  const emu = process.env.FIRESTORE_EMULATOR_HOST;
  const app = initializeApp(emu ? { apiKey: 'demo', projectId: process.env.GCLOUD_PROJECT ?? 'demo-crm' } : firebaseConfig);
  const auth = getAuth(app);
  const db = initializeFirestore(app, {});
  if (emu) {
    connectAuthEmulator(auth, `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}`, { disableWarnings: true });
    const [h, p] = emu.split(':');
    connectFirestoreEmulator(db, h, Number(p));
  }

  const { user } = await signInWithEmailAndPassword(auth, config.email, config.motDePasse);
  const relais = await demarrerRelais({ db, uid: user.uid, config, journal, dossier, surPanne: () => process.exit(1) });
  // Discussion : file à part. Elle ne doit jamais empêcher la vérification des sponsors de tourner.
  let discussion = null;
  try { discussion = demarrerDiscussion({ db, config, journal, dossier }); } catch (e) { journal(`discussion non démarrée : ${e.message}`); }
  const fermer = async () => { journal('arrêt demandé'); await Promise.allSettled([relais.arreter(), discussion?.arreter()]); process.exit(0); };
  process.once('SIGINT', fermer);
  process.once('SIGTERM', fermer);
}

principal().catch((e) => {
  const code = String(e?.code ?? '');
  journal(`démarrage impossible : ${expliquer(code || e.message)}${code ? ` (${code})` : ''}`);
  process.exit(erreurDefinitive(e) ? ARRET_DEFINITIF : 1);
});
