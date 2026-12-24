// Outils communs aux tests des règles Firestore (émulateur, projet demo-crm).
// Les fichiers *.test.mjs tournent en parallèle sur le même émulateur : on n'efface
// jamais la base ; chaque fichier utilise ses propres identifiants (préfixe) et les
// documents partagés (profils, settings/general) sont écrits de façon idempotente.
import { readFileSync } from 'node:fs';
import { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, setDoc, getDoc, updateDoc, deleteDoc, collection, getDocs, query, where, deleteField }
  from 'firebase/firestore';
import { setLogLevel } from 'firebase/app';

export { assertSucceeds, assertFails, doc, setDoc, getDoc, updateDoc, deleteDoc, collection, getDocs, query, where, deleteField };

setLogLevel('silent');

const RULES = fileURLToPath(new URL('../../firestore.rules', import.meta.url));
export const DEPUIS = '2026-01-01';
export const NOW = Date.now();
export const jourDe = (ms) => new Date(ms + 3_600_000).toISOString().slice(0, 10);
export const TODAY = jourDe(NOW);
export const AVANT_VERROU = '2025-12-31';
export const MS_AVANT_VERROU = Date.UTC(2025, 11, 30, 10, 0, 0);

// Profils de test
export const U = {
  admin: 'u_admin', douaa: 'u_douaa', ryma: 'u_ryma', partage: 'u_partage',
  inactif: 'u_inactif', adminInactif: 'u_admin_inactif', sansProfil: 'u_sans_profil',
  assistant: 'u_assistant', assistantInactif: 'u_assistant_inactif',
};
export const PROFILS = {
  [U.admin]: { nom: 'Dirigeant', role: 'admin', membre: 'dirigeant', actif: true },
  [U.douaa]: { nom: 'Douaa', role: 'equipe', membre: 'douaa', actif: true },
  [U.ryma]: { nom: 'Ryma', role: 'equipe', membre: 'ryma', actif: true },
  [U.partage]: { nom: 'Partage', role: 'equipe', membre: null, actif: true },
  [U.inactif]: { role: 'equipe', membre: 'wissem', actif: false },
  [U.adminInactif]: { role: 'admin', membre: null, actif: false },
  // Compte « assistant » (agent externe, « Alertes et suivi ») : lit et écrit UNIQUEMENT `alertes`
  [U.assistant]: { role: 'assistant', membre: null, actif: true },
  [U.assistantInactif]: { role: 'assistant', membre: null, actif: false },
};
export const profil = (uid, over = {}) => ({
  nom: uid, email: `${uid}@test.local`, langue: 'fr', ...PROFILS[uid],
  createdAt: NOW, createdBy: 'console', updatedAt: NOW, updatedBy: 'console', ...over,
});

export const SETTINGS = {
  tauxAchat: 255, tauxUsdt: 250, tauxVente: 357, margeMinDzdParUsd: 40, seuilAlertePub: 0.8,
  relanceEcartJours: 3, doublonMinutes: 15,
  primes: { bareme: [{ min: 130, primeDzd: 5000 }], pctMin: 10, pctMax: 30 },
  passation: { debut: '16:00', fin: '16:30' },
  caisses: { depuis: DEPUIS, liquideDzd: 0, baridimobDzd: 0, usdtCents: 0 },
  nomEntreprise: 'Hichem Sponsor', updatedAt: NOW, updatedBy: U.admin,
};

let envPromise = null;
export function env() {
  if (!envPromise) {
    envPromise = (async () => {
      const e = await initializeTestEnvironment({
        projectId: 'demo-crm',
        firestore: { rules: readFileSync(RULES, 'utf8') },
      });
      await e.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        for (const uid of Object.keys(PROFILS)) await setDoc(doc(db, 'users', uid), profil(uid));
        await setDoc(doc(db, 'settings', 'general'), SETTINGS);
      });
      return e;
    })();
    // Ferme les connexions à la fin, sinon le processus ne se termine pas.
    after(async () => { await (await envPromise).cleanup(); });
  }
  return envPromise;
}

// Rôles testés systématiquement
export const ROLES = ['anonyme', 'sansProfil', 'inactif', 'adminInactif', 'equipe', 'admin', 'assistant'];
export const ROLE_UID = {
  anonyme: 'anonyme', sansProfil: U.sansProfil, inactif: U.inactif, adminInactif: U.adminInactif,
  equipe: U.douaa, admin: U.admin, assistant: U.assistant,
};

/** Firestore vu par un utilisateur (uid), ou anonyme si uid == null / 'anonyme'. */
export async function db(uid) {
  const e = await env();
  if (!uid || uid === 'anonyme') return e.unauthenticatedContext().firestore();
  return e.authenticatedContext(uid).firestore();
}
export async function dbRole(role) { return db(ROLE_UID[role]); }

/** Écrit sans règles (préparation). */
export async function seed(path, data) {
  const e = await env();
  await e.withSecurityRulesDisabled(async (ctx) => { await setDoc(doc(ctx.firestore(), path), data); });
}
export async function lireSansRegles(path) {
  const e = await env();
  let r;
  await e.withSecurityRulesDisabled(async (ctx) => { r = (await getDoc(doc(ctx.firestore(), path))).data(); });
  return r;
}

let n = 0;
export const nid = (p) => `${p}_${process.pid}_${++n}_${Math.random().toString(16).slice(2, 8)}`;

export const meta = (uid, over = {}) => ({ createdAt: NOW, createdBy: uid, updatedAt: NOW, updatedBy: uid, ...over });
export const maj = (uid) => ({ updatedAt: Date.now(), updatedBy: uid });
export const sans = (obj, ...cles) => { const o = { ...obj }; for (const k of cles) delete o[k]; return o; };

// Raccourcis d'assertion
export const ok = (p) => assertSucceeds(p);
export const ko = (p) => assertFails(p);

export async function creer(uid, path, data) { return setDoc(doc(await db(uid), path), data); }
export async function modifier(uid, path, patch) { return updateDoc(doc(await db(uid), path), patch); }
export async function lire(uid, path) { return getDoc(doc(await db(uid), path)); }
export async function supprimer(uid, path) { return deleteDoc(doc(await db(uid), path)); }
