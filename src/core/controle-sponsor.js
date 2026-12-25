// =============================================================================
// src/core/controle-sponsor.js — contrôle de 100 % des sponsors lancés (lot 7). Logique pure : ni DOM, ni réseau, ni horloge,
// ni nom (les personnes sont des uid). Miroir de la fonction `ctlMaj` de firestore.rules.
//
// Le contrôle porte sur les demandesVerification (D57) qui ont un champ `controleur` ('assistant' ou uid humain) et un champ
// `executant` ; les demandes sans `controleur` gardent le comportement D57.
// Libellés : verifie = conforme ; ecart = anomalie détectée.
// =============================================================================
export const ETATS = ['en_attente', 'en_cours', 'verifie', 'ecart', 'correction_demandee', 'a_reverifier', 'valide_apres_correction'];
export const ETATS_FINAUX = ['verifie', 'valide_apres_correction'];
export const POINTS = ['statut', 'budget', 'dates', 'ciblage', 'plateforme']; // « durée » = dates
export const MAX_NOTE = 500;

const coupe = (s) => [...String(s ?? '').replace(/\s+/g, ' ').trim()].slice(0, MAX_NOTE).join('');

/** Valeur du champ `controleur` à la création : le premier contrôleur du jour qui n'est pas l'exécutant, sinon 'assistant'. */
export function controleurPourCreation({ executant, controleurs = [] }) {
  return controleurs.find((u) => u && u !== executant) ?? 'assistant';
}

const estControleur = (d, uid, role) => (d.controleur === 'assistant'
  ? role === 'assistant'
  : d.controleur === uid && uid !== d.executant && uid !== d.demandePar);
const estExecutant = (d, uid) => uid === d.executant || uid === d.demandePar;

// Le compte assistant n'ouvre pas le CRM : sur ses entrées, l'admin demande la correction et revérifie (jamais la sienne).
const adminRelais = (d, role) => d.controleur === 'assistant' && role === 'admin';

const ACTIONS = {
  prendre: { depuis: ['en_attente'], qui: estControleur },
  abandonner: { depuis: ['en_cours'], qui: estControleur },
  juger: { depuis: ['en_attente', 'en_cours', 'a_reverifier'],
    qui: (d, uid, role) => estControleur(d, uid, role) || (d.etat === 'a_reverifier' && adminRelais(d, role) && !estExecutant(d, uid)) },
  demander_correction: { depuis: ['ecart'], qui: (d, uid, role) => estControleur(d, uid, role) || adminRelais(d, role) },
  signaler_corrige: { depuis: ['correction_demandee'], qui: estExecutant },
};

export function actionsPossibles(d, { uid, role = 'equipe' }) {
  if (!d?.controleur) return [];
  return Object.keys(ACTIONS).filter((a) => ACTIONS[a].depuis.includes(d.etat) && ACTIONS[a].qui(d, uid, role));
}

/** Champs à écrire pour cette action ; lève si elle n'est pas permise. `criteres` = { point: { ok, ... } }. */
export function preparerAction(d, { action, uid, role = 'equipe', now, criteres, note }) {
  if (!actionsPossibles(d, { uid, role }).includes(action)) throw new Error('action_interdite');
  const texte = coupe(note);
  if (action === 'prendre') return { etat: 'en_cours', priseEnChargeLe: now };
  if (action === 'abandonner') return { etat: 'en_attente' };
  if (action === 'signaler_corrige') return { etat: 'a_reverifier', corrigeLe: now };
  if (action === 'demander_correction') {
    if (!texte) throw new Error('note_obligatoire');
    return { etat: 'correction_demandee', consigne: texte, correctionDemandeeLe: now };
  }
  if (!criteres || !POINTS.every((p) => typeof criteres[p]?.ok === 'boolean') || Object.keys(criteres).length !== POINTS.length) {
    throw new Error('points_invalides');
  }
  const ok = POINTS.every((p) => criteres[p].ok);
  if (!ok && !texte) throw new Error('note_obligatoire');
  const conforme = d.etat === 'a_reverifier' ? 'valide_apres_correction' : 'verifie';
  const patch = { etat: ok ? conforme : 'ecart', verdict: ok ? 'ok' : 'a_corriger', criteres, note: texte, verifieLe: now, verifiePar: uid };
  // La revérification écrase note et critères : l'anomalie d'origine reste dans `anomalie`.
  if (d.etat === 'a_reverifier') patch.anomalie = d.anomalie ?? { note: d.note ?? '', criteres: d.criteres, verifiePar: d.verifiePar, verifieLe: d.verifieLe };
  return patch;
}
