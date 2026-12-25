// Démarre le VRAI relais de discussion (lib/discussion.mjs) sur les émulateurs, avec le compte assistant, pour
// tests/e2e/ui-discussion-relais.test.mjs. Ce fichier vit ici pour que « firebase » soit celui du relais (même copie que
// lib/discussion.mjs). Aucun test : node --test ne lance que *.test.mjs.
import { initializeApp, deleteApp } from 'firebase/app';
import { getAuth, connectAuthEmulator, signInWithEmailAndPassword } from 'firebase/auth';
import { initializeFirestore, connectFirestoreEmulator, terminate } from 'firebase/firestore';
import { demarrerDiscussion } from '../lib/discussion.mjs';

export async function lancerRelaisE2E({ projet, email, motDePasse, dossier, config, journal }) {
  const app = initializeApp({ apiKey: 'demo', projectId: projet }, 'relais-e2e');
  const auth = getAuth(app);
  connectAuthEmulator(auth, `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}`, { disableWarnings: true });
  await signInWithEmailAndPassword(auth, email, motDePasse);
  const db = initializeFirestore(app, {});
  const [h, p] = process.env.FIRESTORE_EMULATOR_HOST.split(':');
  connectFirestoreEmulator(db, h, Number(p));
  const discussion = demarrerDiscussion({ db, config, journal, dossier, pauseMs: 50 });
  return {
    async arreter() {
      await discussion.arreter();
      await terminate(db);
      await deleteApp(app);
    },
  };
}
