// Planning, registre des problèmes, rapport de mi-journée, passation du soir et fiche du jour (lots 9, 10, planning).
// Règles : bloc « lots 9, 10 et planning » de firestore.rules. La validation est dans core/ ; ici seulement lire et écrire.
import * as S from './sdk.js';
import { db } from './firebase.js';
import { sessionRequise } from './session.js';
import { traduireErreur } from './outils.js';
import { repos } from './repo.js';
import { bornesSemaine } from '../core/dates.js';
import { documentSemaine, documentHoraires, posteDe, semaineEffective, horairesEffectifs, ecartsConges } from '../core/planning.js';
import { creerProbleme, changerEtat, trierRegistre, resumeRegistre } from '../core/problemes.js';
import { preparerRapportMidi, preparerPassationSoir, confirmerPassationSoir } from '../core/passation-soir.js';

export const MAX_PROBLEMES = 200;

async function essayer(fn) {
  try { return await fn(); } catch (e) { throw traduireErreur(e); }
}
const ref = (col, id) => S.doc(db, col, id);
const lireUn = (col, id) => essayer(async () => {
  const s = await S.getDoc(ref(col, id));
  return s.exists() ? { id: s.id, ...s.data() } : null;
});
const lireRequete = (q) => essayer(async () => (await S.getDocs(q)).docs.map((d) => ({ id: d.id, ...d.data() })));
const parJour = (col, jour) => lireRequete(S.query(S.collection(db, col), S.where('jour', '==', jour), S.limit(100)));

/** Comptes actifs de l'équipe (pour les listes de choix et l'affichage des noms). */
export const listerEquipe = () => essayer(async () => (await repos.users.list()).filter((u) => u.actif && u.role !== 'assistant'));

// -- Planning --------------------------------------------------------------
const dernier = (col, du) => lireRequete(S.query(S.collection(db, col), S.where('du', '<=', du), S.orderBy('du', 'desc'), S.limit(1)));
/** Semaine enregistrée, sinon la dernière équipe reprise (core/planning.semaineEffective). */
export const lireSemaine = async (jour) => { const { du } = bornesSemaine(jour); return semaineEffective(await dernier('planningSemaines', du), du); };
/** Réglages par personne (horaire, repos) en vigueur la semaine du `jour`. */
export const lireHoraires = async (jour) => { const { du } = bornesSemaine(jour); return horairesEffectifs(await dernier('planningHoraires', du), du); };

export async function enregistrerHoraires(jour, personnes) {
  const s = sessionRequise();
  const d = documentHoraires(jour, personnes);
  await essayer(() => S.setDoc(ref('planningHoraires', d.du), { ...d, majLe: S.serverTimestamp(), majPar: s.uid }));
}
export const lireFeries = () => lireRequete(S.query(S.collection(db, 'planningFeries'), S.limit(100)));

export async function enregistrerSemaine(saisie) {
  const s = sessionRequise();
  const d = documentSemaine(saisie);
  await essayer(() => S.setDoc(ref('planningSemaines', d.du), { ...d, majLe: S.serverTimestamp(), majPar: s.uid }));
  return d;
}

export async function enregistrerFerie(jour, travaille = []) {
  const s = sessionRequise();
  await essayer(() => S.setDoc(ref('planningFeries', jour), { jour, travaille, majLe: S.serverTimestamp(), majPar: s.uid }));
}
export const supprimerFerie = (jour) => essayer(() => S.deleteDoc(ref('planningFeries', jour)));

/** Congés (employé + dates, sans type ni note) finissant à partir du `du`. */
export const lireConges = (du) => lireRequete(S.query(S.collection(db, 'planningConges'), S.where('au', '>=', du), S.limit(300)));
export const listerEmployes = () => essayer(() => repos.employes.list({ limit: 200 }));

export async function copierConge({ id, employeId, du, au }) {
  const s = sessionRequise();
  await essayer(() => S.setDoc(ref('planningConges', id), { employeId, du, au, majLe: S.serverTimestamp(), majPar: s.uid }));
}
export const retirerConge = (id) => essayer(() => S.deleteDoc(ref('planningConges', id)));

/** Dirigeant : remet la copie d'accord avec les congés (ceux saisis avant cet affichage compris). */
export async function synchroniserConges(du) {
  const [conges, copies] = await Promise.all([lireRequete(S.query(S.collection(db, 'conges'), S.where('au', '>=', du), S.limit(300))), lireConges(du)]);
  const { aEcrire, aSupprimer } = ecartsConges(conges, copies);
  await Promise.all([...aEcrire.map(copierConge), ...aSupprimer.map(retirerConge)]);
}

/** Poste du jour du compte connecté, ou null s'il n'est pas dans le planning. */
export async function monPoste(today) {
  const [semaine, feries, horaires] = await Promise.all([lireSemaine(today), lireFeries(), lireHoraires(today)]);
  return posteDe(semaine, feries, today, sessionRequise().uid, horaires);
}

// -- Registre des problèmes ------------------------------------------------
export async function chargerRegistre(now) {
  const liste = await lireRequete(S.query(S.collection(db, 'problemes'), S.orderBy('creeLe', 'desc'), S.limit(MAX_PROBLEMES)));
  return { problemes: trierRegistre(liste, now), resume: resumeRegistre(liste, now) };
}

export async function signalerProbleme({ titre, detail, urgence, now }) {
  const p = creerProbleme({ titre, detail, urgence, now, uid: sessionRequise().uid });
  await essayer(() => S.setDoc(S.doc(S.collection(db, 'problemes')), p));
  return p;
}

export async function suivreProbleme(probleme, { etat, note, now }) {
  const p = changerEtat(probleme, { etat, note, now, uid: sessionRequise().uid });
  const { responsableUid, resoluLe, historique } = p;
  await essayer(() => S.updateDoc(ref('problemes', probleme.id), { etat, responsableUid, resoluLe, historique }));
  return p;
}

// -- Mi-journée et passation -----------------------------------------------
export const lireMonRapport = (today) => lireUn('rapportsMidi', `${today}_${sessionRequise().uid}`);
export const rapportsDuJour = (jour) => parJour('rapportsMidi', jour);

export async function envoyerRapport({ now, fait, reste }) {
  const { problemes } = await chargerRegistre(now);
  const r = preparerRapportMidi({ uid: sessionRequise().uid, now, fait, reste, problemes });
  await essayer(() => S.setDoc(ref('rapportsMidi', `${r.jour}_${r.uid}`), r));
  return r;
}

export const passationsDuJour = (jour) => parJour('passationsSoir', jour);
export const fichesDuJour = (jour) => parJour('fichesJour', jour);

export async function envoyerPassation({ versUid, notes, now }) {
  const { problemes } = await chargerRegistre(now);
  const p = preparerPassationSoir({ deUid: sessionRequise().uid, versUid, now, notes, problemes });
  await essayer(() => S.setDoc(ref('passationsSoir', `${p.jour}_${p.deUid}`), p));
  return p;
}

export async function confirmerPassation(passation, now) {
  const p = confirmerPassationSoir(passation, { uid: sessionRequise().uid, now });
  await essayer(() => S.updateDoc(ref('passationsSoir', passation.id), { confirmeeLe: p.confirmeeLe }));
}

// -- Fiche du jour ---------------------------------------------------------
export const lireFiche = (today, uid = sessionRequise().uid) => lireUn('fichesJour', `${today}_${uid}`);

export async function enregistrerFiche({ today, faits, note = '' }) {
  const { uid } = sessionRequise();
  await essayer(() => S.setDoc(ref('fichesJour', `${today}_${uid}`), { jour: today, uid, faits, note, majLe: S.serverTimestamp() }));
}
