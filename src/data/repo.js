// Dépôt générique par collection (§8.4).
// ATTENTION : ne sert pas à écrire de l'argent (operations, encaissements, ventes,
// depenses, achatsUsd, mouvementsCaisse, clients.soldeDzd) : tout cela passe par metier.js.
import { db } from './firebase.js';
import * as S from './sdk.js';
import { nouvelId } from '../core/ids.js';
import { sessionRequise, sessionCourante } from './session.js';
import { CATEGORIES, CATEGORIES_PAIE } from '../core/constants.js';
import { traduireErreur, versDoc, versFirestore } from './outils.js';
// >>> LOT 5 : journal des modifications
import { ecritureSuivie } from './journal-modifs.js';
// <<< LOT 5

export const PREFIXES = {
  clients: 'cli', offres: 'off', operations: 'ope', encaissements: 'enc', ventes: 'ven',
  depenses: 'dep', achatsUsd: 'ach', mouvementsCaisse: 'mvt', remboursements: 'rmb', chargesFixes: 'cf',
  comptesPub: 'pub', pubPaiements: 'pp', pixels: 'pix', reclamations: 'rcl',
  employes: 'emp', avancesSalaire: 'av', tachesPerf: 'tp', journal: 'jrn', imports: 'imp',
  // ids déterministes ou fournis : users (uid), settings, services, contratsPaie, absences, paieMois
  users: 'usr', settings: 'set', services: 'svc', contratsPaie: 'ctr', absences: 'abs', paieMois: 'pay',
  evaluationsPrimes: 'evp', // id = mois 'AAAA-MM'
  sponsorsOuverts: 'so', lignesSponsorOuvert: 'lso', // lignes : id déterministe {sponsorId}_{AAAA-MM-JJ} (D20)
};

// Collections dont les règles interdisent un champ `source`.
const SANS_SOURCE = new Set(['users', 'settings', 'paieMois', 'evaluationsPrimes', 'journal']);

function contraintes(opts = {}) {
  const c = [];
  for (const [champ, op, val] of opts.where ?? []) c.push(S.where(champ, op, val));
  for (const [champ, sens] of opts.orderBy ?? []) c.push(S.orderBy(champ, sens ?? 'asc'));
  if (opts.limit) c.push(S.limit(opts.limit));
  return c;
}

export function creerRepo(nomCollection) {
  const col = () => S.collection(db, nomCollection);
  const ref = (id) => S.doc(db, nomCollection, id);
  // Paie privée : l'équipe ne peut lire que les dépenses hors paie, et la requête doit le dire (exigé par les règles).
  const horsPaie = (opts = {}) => (nomCollection === 'depenses' && sessionCourante()?.role === 'equipe'
    && !(opts.where ?? []).some(([c, op, v]) => c === 'categorie' && op === '==' && !CATEGORIES_PAIE.includes(v))
    ? { ...opts, where: [...(opts.where ?? []), ['categorie', 'in', CATEGORIES.filter((c) => !CATEGORIES_PAIE.includes(c))]] }
    : opts);
  const requete = (opts) => S.query(col(), ...contraintes(horsPaie(opts)));

  return {
    nom: nomCollection,
    async get(id) {
      try {
        const snap = await S.getDoc(ref(id));
        return snap.exists() ? versDoc(snap) : null;
      } catch (e) { throw traduireErreur(e); }
    },
    async list(opts = {}) {
      try {
        const snap = await S.getDocs(requete(opts));
        return snap.docs.map(versDoc);
      } catch (e) { throw traduireErreur(e); }
    },
    watch(opts, cb, onError) {
      return S.onSnapshot(requete(opts ?? {}), (snap) => cb(snap.docs.map(versDoc)),
        (e) => { if (onError) onError(traduireErreur(e)); });
    },
    async create(data, { id } = {}) {
      const s = sessionRequise();
      const now = Date.now();
      const nid = id ?? nouvelId(PREFIXES[nomCollection] ?? 'doc');
      const { id: _ignore, ...champs } = data ?? {};
      const meta = { createdAt: now, createdBy: s.uid, updatedAt: now, updatedBy: s.uid };
      if (!SANS_SOURCE.has(nomCollection)) meta.source = champs.source ?? 'app';
      try {
        await ecritureSuivie(nomCollection, nid, champs, () => S.setDoc(ref(nid), versFirestore({ ...champs, ...meta })), { creation: true });   // LOT 5
      } catch (e) { throw traduireErreur(e); }
      return nid;
    },
    async update(id, patch) {
      const s = sessionRequise();
      const { id: _ignore, ...champs } = patch ?? {};
      try {
        await ecritureSuivie(nomCollection, id, champs, () => S.updateDoc(ref(id), versFirestore({ ...champs, updatedAt: Date.now(), updatedBy: s.uid })));   // LOT 5
      } catch (e) { throw traduireErreur(e); }
    },
    async remove(id) {
      try { await ecritureSuivie(nomCollection, id, null, () => S.deleteDoc(ref(id))); } catch (e) { throw traduireErreur(e); }
    },
  };
}

const NOMS = ['users', 'settings', 'clients', 'offres', 'operations', 'encaissements', 'ventes', 'depenses',
  'achatsUsd', 'mouvementsCaisse', 'remboursements', 'chargesFixes', 'comptesPub', 'pubPaiements', 'pixels', 'services',
  'reclamations', 'employes', 'contratsPaie', 'avancesSalaire', 'absences', 'tachesPerf', 'paieMois',
  'evaluationsPrimes', 'sponsorsOuverts', 'lignesSponsorOuvert', 'journal', 'imports',
  'cloturesMois', 'cloturesMoisPrive'];   // LOT4

export const repos = Object.fromEntries(NOMS.map((n) => [n, creerRepo(n)]));
export const NOMS_COLLECTIONS = NOMS;
