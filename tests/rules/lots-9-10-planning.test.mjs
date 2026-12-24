// Règles des lots 9, 10 et du planning (bloc délimité de firestore.rules).
import { describe, it, before, after } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertSucceeds as oui, assertFails as non } from '@firebase/rules-unit-testing';
import { doc, setDoc, getDoc, updateDoc, serverTimestamp } from 'firebase/firestore';
import { U, PROFILS, profil, TODAY, jourDe } from './helpers.mjs';
import { creerProbleme, changerEtat } from '../../src/core/problemes.js';
import { documentSemaine } from '../../src/core/planning.js';

let env;
const caches = new Map();
const db = (uid) => caches.get(uid) ?? caches.set(uid, env.authenticatedContext(uid).firestore()).get(uid);
const ref = (uid, ...p) => doc(db(uid), ...p);

before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-crm-lot910', firestore: { rules: readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8'), host: '127.0.0.1', port: Number(process.env.PORT_FS ?? 8080) } });
  await env.withSecurityRulesDisabled(async (c) => {
    const base = c.firestore();
    for (const uid of Object.keys(PROFILS)) await setDoc(doc(base, 'users', uid), profil(uid));
  });
});
after(() => env.cleanup());

describe('planning', () => {
  const semaine = () => ({ ...documentSemaine({ jour: '2027-01-13', rotation: ['a', 'b', 'c'], production: 'd', soir: ['e'] }), majLe: serverTimestamp(), majPar: U.admin });
  it('l\'admin écrit, l\'équipe lit, l\'équipe n\'écrit pas', async () => {
    await oui(setDoc(ref(U.admin, 'planningSemaines', '2027-01-10'), semaine()));
    await oui(getDoc(ref(U.douaa, 'planningSemaines', '2027-01-10')));
    await non(getDoc(ref(U.inactif, 'planningSemaines', '2027-01-10')));
    await non(setDoc(ref(U.douaa, 'planningSemaines', '2027-01-10'), { ...semaine(), majPar: U.douaa }));
    await non(setDoc(ref(U.admin, 'planningSemaines', '2027-01-17'), semaine()));
    await oui(setDoc(ref(U.admin, 'planningFeries', '2027-01-12'), { jour: '2027-01-12', travaille: ['soir'], majLe: serverTimestamp(), majPar: U.admin }));
    await non(setDoc(ref(U.douaa, 'planningFeries', '2027-01-13'), { jour: '2027-01-13', travaille: [], majLe: serverTimestamp(), majPar: U.douaa }));
  });
});

describe('registre des problèmes', () => {
  const nouveau = (uid, over = {}) => ({ ...creerProbleme({ titre: 'Panne', urgence: 'urgent', uid, now: Date.now() }), ...over });
  it('création : à son nom, à l\'heure, à l\'état « nouveau »', async () => {
    await oui(setDoc(ref(U.douaa, 'problemes', 'p1'), nouveau(U.douaa)));
    await non(setDoc(ref(U.douaa, 'problemes', 'p2'), nouveau(U.ryma)));
    await non(setDoc(ref(U.douaa, 'problemes', 'p3'), nouveau(U.douaa, { creeLe: Date.now() - 86_400_000 })));
    await non(setDoc(ref(U.douaa, 'problemes', 'p4'), nouveau(U.douaa, { etat: 'resolu' })));
  });
  it('suivi : historique ajouté seulement, signé, et « résolu » est définitif', async () => {
    const p = nouveau(U.douaa);
    await oui(setDoc(ref(U.douaa, 'problemes', 's1'), p));
    const pris = changerEtat(p, { etat: 'en_cours', uid: U.ryma, now: Date.now() });
    await non(updateDoc(ref(U.douaa, 'problemes', 's1'), pris));                                    // signé par une autre
    await non(updateDoc(ref(U.ryma, 'problemes', 's1'), { ...pris, historique: pris.historique.slice(1) }));  // historique effacé
    await non(updateDoc(ref(U.ryma, 'problemes', 's1'), { ...pris, titre: 'autre' }));
    await oui(updateDoc(ref(U.ryma, 'problemes', 's1'), pris));
    const fini = changerEtat(pris, { etat: 'resolu', uid: U.douaa, now: Date.now(), note: 'réglé' });
    await oui(updateDoc(ref(U.douaa, 'problemes', 's1'), fini));
    await non(updateDoc(ref(U.douaa, 'problemes', 's1'), { etat: 'en_cours', responsableUid: U.douaa, resoluLe: null, historique: [...fini.historique, { etat: 'en_cours', uid: U.douaa, le: Date.now(), note: '' }] }));
  });
});

describe('rapport de mi-journée, passation, fiche', () => {
  const rapport = (uid) => ({ jour: TODAY, uid, fait: 'ok', reste: '', registre: { ouverts: 0, urgents: 0, enRetard: 0 }, creeLe: Date.now() });
  it('rapport : le sien, du jour, une seule fois', async () => {
    await oui(setDoc(ref(U.douaa, 'rapportsMidi', `${TODAY}_${U.douaa}`), rapport(U.douaa)));
    await non(setDoc(ref(U.douaa, 'rapportsMidi', `${TODAY}_${U.douaa}`), rapport(U.douaa)));
    await non(setDoc(ref(U.douaa, 'rapportsMidi', `${TODAY}_${U.ryma}`), rapport(U.ryma)));
  });
  it('passation : confirmée par le destinataire seul, une fois', async () => {
    const p = { jour: TODAY, deUid: U.douaa, versUid: U.ryma, notes: 'à suivre', problemeIds: [], creeLe: Date.now(), confirmeeLe: null };
    const id = `${TODAY}_${U.douaa}`;
    await non(setDoc(ref(U.douaa, 'passationsSoir', id), { ...p, versUid: U.douaa }));
    await oui(setDoc(ref(U.douaa, 'passationsSoir', id), p));
    await non(updateDoc(ref(U.douaa, 'passationsSoir', id), { confirmeeLe: Date.now() }));
    await non(updateDoc(ref(U.ryma, 'passationsSoir', id), { confirmeeLe: Date.now(), notes: 'x' }));
    await oui(updateDoc(ref(U.ryma, 'passationsSoir', id), { confirmeeLe: Date.now() }));
    await non(updateDoc(ref(U.ryma, 'passationsSoir', id), { confirmeeLe: Date.now() }));
  });
  it('fiche : seulement la sienne, du jour, avec des lignes connues', async () => {
    const id = `${TODAY}_${U.douaa}`;
    const f = (over = {}) => ({ jour: TODAY, uid: U.douaa, faits: { messages: Date.now() }, note: 'moi', majLe: serverTimestamp(), ...over });
    await oui(getDoc(ref(U.douaa, 'fichesJour', id)));
    await oui(setDoc(ref(U.douaa, 'fichesJour', id), f()));
    await non(setDoc(ref(U.douaa, 'fichesJour', id), f({ faits: { prime: 1 } })));
    await non(setDoc(ref(U.ryma, 'fichesJour', id), f()));
    await non(getDoc(ref(U.ryma, 'fichesJour', id)));
    const hier = jourDe(Date.now() - 86_400_000);
    await non(setDoc(ref(U.douaa, 'fichesJour', `${hier}_${U.douaa}`), f({ jour: hier })));
    await oui(getDoc(ref(U.admin, 'fichesJour', id)));
  });
});

describe('restauration (admin)', () => {
  it('l\'admin recrée un ancien problème, rapport, passation et fiche ; l\'équipe ne peut pas', async () => {
    const vieux = Date.UTC(2026, 0, 5, 10);
    const docs = [
      ['problemes', 'r1', { ...creerProbleme({ titre: 'ancien', urgence: 'normal', uid: U.douaa, now: vieux }), etat: 'resolu', resoluLe: vieux }],
      ['rapportsMidi', `2026-01-05_${U.douaa}`, { jour: '2026-01-05', uid: U.douaa, fait: 'ok', reste: '', registre: { ouverts: 0, urgents: 0, enRetard: 0 }, creeLe: vieux }],
      ['passationsSoir', `2026-01-05_${U.douaa}`, { jour: '2026-01-05', deUid: U.douaa, versUid: U.ryma, notes: '', problemeIds: [], creeLe: vieux, confirmeeLe: vieux }],
      ['fichesJour', `2026-01-05_${U.douaa}`, { jour: '2026-01-05', uid: U.douaa, faits: { messages: vieux }, note: '', majLe: serverTimestamp() }],
    ];
    for (const [col, id, data] of docs) {
      await non(setDoc(ref(U.ryma, col, id), data));
      await oui(setDoc(ref(U.admin, col, id), data));
      await non(setDoc(ref(U.admin, col, id), { ...data, autre: 1 }));
    }
  });
  it('rapport de 15:00 : les compteurs sont des nombres', async () => {
    const r = { jour: TODAY, uid: U.ryma, fait: 'ok', reste: '', registre: { ouverts: 'x'.repeat(100), urgents: 0, enRetard: 0 }, creeLe: Date.now() };
    await non(setDoc(ref(U.ryma, 'rapportsMidi', `${TODAY}_${U.ryma}`), r));
  });
});
