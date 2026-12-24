// Point d'entrée : `node relais.mjs` (ou double-clic sur demarrer.bat). Voir README.md.
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { initializeApp } from 'firebase/app';
import { getAuth, connectAuthEmulator, signInWithEmailAndPassword } from 'firebase/auth';
import { initializeFirestore, connectFirestoreEmulator } from 'firebase/firestore';
import { firebaseConfig } from '../../config/firebase-config.js';
import { lireEnv, chargerConfig } from './lib/config.mjs';
import { creerJournal } from './lib/journal.mjs';
import { demarrerRelais } from './lib/relais.mjs';

// Code 2 = réglage à corriger (demarrer.bat s'arrête) ; code 1 = panne passagère (demarrer.bat relance).
const ARRET_DEFINITIF = 2;
const ici = dirname(fileURLToPath(import.meta.url));
const dossier = join(ici, 'journal');
const journal = creerJournal(dossier);
const verrou = join(dossier, 'relais.pid');

function dejaLance() {
  try { process.kill(Number(readFileSync(verrou, 'utf8')), 0); return true; } catch { return false; }
}

async function principal() {
  let config;
  try {
    config = chargerConfig({ ...lireEnv(readFileSync(join(ici, '.env'), 'utf8')) });
  } catch (e) {
    journal(e.code === 'ENOENT' ? 'Fichier .env absent : voir README.md.' : e.message);
    process.exit(ARRET_DEFINITIF);
  }
  if (dejaLance()) { journal('Le relais est déjà lancé sur cet ordinateur.'); process.exit(ARRET_DEFINITIF); }
  writeFileSync(verrou, String(process.pid));
  process.on('exit', () => { try { unlinkSync(verrou); } catch { /* déjà parti */ } });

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
  const fermer = async () => { journal('arrêt demandé'); await relais.arreter(); process.exit(0); };
  process.once('SIGINT', fermer);
  process.once('SIGTERM', fermer);
}

principal().catch((e) => {
  const code = String(e?.code ?? '');
  journal(`démarrage impossible : ${code || e.message}`);
  const definitif = /^auth\/(?!network)/.test(code) || /assistant/.test(e.message ?? '');
  process.exit(definitif ? ARRET_DEFINITIF : 1);
});
