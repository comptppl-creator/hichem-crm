import { serverTimestamp } from 'firebase/firestore';
// Documents valides par collection (schéma ARCHITECTURE.md §3), construits pour un uid.
import { NOW, TODAY, jourDe, meta } from './helpers.mjs';

export const MS_LANCE = NOW - 10 * 60_000;

export const client = (uid, over = {}) => ({
  nom: 'Client Test', nomRecherche: 'client test', telephone: '0555123456', telKey: '555123456',
  instagram: 'client', notes: '', studio: false, archive: false,
  soldeOuvertureDzd: 0, soldeDzd: 0, detteDepuis: null, creditMaxDzd: null,
  derniereRelance: null, promesse: null, source: 'app', ...meta(uid), ...over,
});

export const offre = (uid, over = {}) => ({
  nom: 'Pack 7 jours', prixDzd: 20000, budgetUsdCents: 5000, dureeJours: 7, actif: true,
  source: 'app', ...meta(uid), ...over,
});

export const operation = (uid, over = {}) => ({
  clientId: 'cli_1', clientNom: 'Client Test', offreId: null, libelle: 'Pack 7 jours',
  plateforme: 'meta', comptePubId: null, prixDzd: 20000, budgetUsdCents: 5000, tauxAchat: 255,
  dureeJours: 7, date: TODAY, commandeLe: NOW, statut: 'en_attente', executePar: 'douaa',
  enregistrePar: uid, dateExecution: null, jourExecution: null, verifiePar: null,
  verifieParUid: null, verifieLe: null, erreur: null, nbErreurs: 0, termineLe: null,
  stockUsd: true, note: '', source: 'app', ...meta(uid), ...over,
});
export const operationLancee = (uid, over = {}) => operation(uid, {
  statut: 'lance', dateExecution: MS_LANCE, jourExecution: jourDe(MS_LANCE), ...over,
});

export const encaissement = (uid, over = {}) => ({
  clientId: 'cli_1', clientNom: 'Client Test', date: TODAY, caisse: 'liquide', montantDzd: 10000,
  montantUsdCents: 0, operationId: null, note: '', source: 'app', ...meta(uid), ...over,
});

export const vente = (uid, over = {}) => ({
  clientId: 'cli_1', clientNom: 'Client Test', date: TODAY, type: 'studio', libelle: 'Séance',
  prixDzd: 5000, note: '', source: 'app', ...meta(uid), ...over,
});

export const depense = (uid, over = {}) => ({
  date: TODAY, categorie: 'transport', libelle: 'Taxi', caisse: 'liquide', montantDzd: 800,
  montantUsdCents: 0, employeId: null, periode: null, chargeFixeId: null, avanceId: null,
  note: '', source: 'app', ...meta(uid), ...over,
});

export const achatUsd = (uid, over = {}) => ({
  date: TODAY, usdCents: 100000, taux: 255, totalDzd: 255000, caisseDzd: 'liquide',
  fournisseur: 'Fournisseur', source: 'app', ...meta(uid), ...over,
});

export const ajustement = (uid, over = {}) => ({
  type: 'ajustement', date: TODAY, caisse: 'liquide', montant: -500, motif: 'Erreur de comptage',
  source: 'app', ...meta(uid), ...over,
});
export const transfert = (uid, over = {}) => ({
  type: 'transfert', date: TODAY, de: 'liquide', vers: 'baridimob', montant: 10000, motif: 'Dépôt CCP',
  source: 'app', ...meta(uid), ...over,
});

export const chargeFixe = (uid, over = {}) => ({
  libelle: 'Loyer', categorie: 'loyer', caisse: 'liquide', montantDzd: 30000, jour: 5, actif: true,
  ...meta(uid), ...over,
});

export const comptePub = (uid, over = {}) => ({
  nom: 'Compte Meta 1', plateforme: 'meta', idExterne: 'act_123', seuilUsdCents: 50000,
  soldeDuUsdCents: 1000, soldeMisAJourLe: NOW, actif: true, ...meta(uid), ...over,
});

export const pubPaiement = (uid, over = {}) => ({
  comptePubId: 'pub_1', date: TODAY, usdCents: 1006, note: '', ...meta(uid), ...over,
});

export const pixel = (uid, over = {}) => ({
  nom: 'Pixel boutique', idPixel: 'ABC12345678', plateforme: 'meta', ...meta(uid), ...over,
});

export const service = (uid, membre, over = {}) => ({
  jour: TODAY, membre, uid, debut: '09:00', fin: '16:00', compteRendu: 'RAS', nbLances: 2,
  enAttenteFin: [], nbEnAttenteFin: 0, problemes: '',
  caisseComptee: { liquideDzd: 1000, baridimobDzd: null },
  caisseTheorique: { liquideDzd: null, baridimobDzd: null },   // à l'aveugle : l'équipe n'écrit ni théorique ni écart
  ecart: { liquideDzd: null, baridimobDzd: null }, ecartTraite: false,
  passation: { versMembre: 'ryma', faiteLe: NOW, notes: 'À relancer : X', confirmeeLe: null, confirmeeParUid: null },
  ...meta(uid), ...over,
});

export const reclamation = (uid, over = {}) => ({
  clientId: 'cli_1', date: TODAY, operationId: null, executePar: 'douaa', motif: 'Pub non diffusée',
  statut: 'ouverte', resolution: '', resolueLe: null, resolueParUid: null, ...meta(uid), ...over,
});

export const employe = (uid, over = {}) => ({
  nom: 'Douaa', actif: true, chefId: null, objectifMensuel: 130, sansPrime: false, ...meta(uid), ...over,
});
export const tachePerf = (uid, over = {}) => ({ employeId: 'douaa', date: TODAY, nombre: 3, note: '', ...meta(uid), ...over });
export const absence = (uid, over = {}) => ({ employeId: 'douaa', date: TODAY, justifiee: false, motif: '', ...meta(uid), ...over });
export const contratPaie = (uid, over = {}) => ({ salaireBaseDzd: 40000, ...meta(uid), ...over });
export const avanceSalaire = (uid, over = {}) => ({
  employeId: 'douaa', montantDzd: 10000, mois: 3, debut: TODAY.slice(0, 7), actif: true, ...meta(uid), ...over,
});
export const paieMois = (uid, over = {}) => ({ figeLe: NOW, figePar: uid, lignes: {}, ...over });

export const journal = (uid, over = {}) => ({
  ts: NOW, uid, action: 'operation.creer', col: 'operations', refId: 'ope_1', details: {}, recuLe: serverTimestamp(), ...over,
});

export const importRapport = (uid, over = {}) => ({
  ts: NOW, uid, fichier: 'sauvegarde.json', format: 'B', partiel: false, rapport: {}, etat: 'apercu', ...over,
});

export const userDoc = (uid, over = {}) => ({
  nom: 'Nouveau', email: 'nouveau@test.local', role: 'equipe', membre: 'wissem', actif: true,
  langue: 'fr', ...meta(uid), ...over,
});

// alertes/{id} (« Alertes et suivi ») : note de l'équipe (id libre) ou alerte de l'assistant (id = 'cle_' + cle).
export const alerte = (uid, over = {}) => ({
  titre: 'Rappel', texte: 'Appeler le fournisseur', source: 'equipe', niveau: 'info', categorie: 'rappel',
  lien: null, cle: null, statut: 'nouvelle', visibilite: 'equipe', date: TODAY, resoluPar: null, resoluLe: null, auteurNom: 'Test',
  ...meta(uid), ...over,
});
let nCle = 0;
export const alerteAssistant = (uid, over = {}) => alerte(uid, {
  source: 'assistant', cle: `test:${process.pid}:${++nCle}:${Math.random().toString(16).slice(2, 8)}`,
  titre: 'Compte proche du seuil', texte: 'Meta 1 à 85 %', niveau: 'attention', categorie: 'pub', auteurNom: null, ...over,
});

// observationsPub/{sponsorId}_{AAAAMMJJHH} (lot 18) : observation Meta/TikTok écrite par l'assistant (ou l'admin).
// Créneau = heure d'Alger en cours (la collecte doit tomber dans les 2 h du créneau, jamais dans le futur).
export const creneauAlger = (ms = Date.now()) => {
  const iso = new Date(ms + 3_600_000).toISOString();
  return iso.slice(0, 4) + iso.slice(5, 7) + iso.slice(8, 10) + iso.slice(11, 13);
};
let nObs = 0;
export const observationPub = (uid, over = {}) => {
  const now = Date.now();
  const creneau = creneauAlger(now);
  const jour = `${creneau.slice(0, 4)}-${creneau.slice(4, 6)}-${creneau.slice(6, 8)}`;
  return {
    sponsorId: `so_obs${process.pid}x${++nObs}x${Math.random().toString(16).slice(2, 8)}`, sponsorType: 'ouvert', plateforme: 'meta',
    comptePubId: 'pub_1', compteExterne: 'act_123', campagneId: '1202', annonceId: null, statutPlateforme: 'actif',
    budgetType: 'quotidien', budgetCents: 1000, devise: 'USD', depenseCents: 850, resultats: 12,
    periodeDu: jour, periodeAu: jour, collecteLe: now, creneau, qualite: 'complete',
    source: uid === 'u_admin' ? 'admin' : 'assistant', createdAt: now, createdBy: uid, ...over,
  };
};
export const idObs = (d) => `${d.sponsorId}_${d.creneau}`;

// campagnesPub/{plateforme}_{compteId} (lot 23) : liste des campagnes d'un compte pub, écrite par l'assistant (ou l'admin).
export const idCampagnesPub = (d, plateforme = 'meta') => `${plateforme}_${d.compteId ?? 'act_1'}`;
export const campagnesPub = (uid, over = {}) => ({
  compteNom: 'Compte Test', maj: new Date(),
  campagnes: [{ id: '120001', nom: 'Promo Ramadan', statut: 'ACTIVE' }, { id: '120002', nom: 'Soldes', statut: 'PAUSED' }], ...over,
});
