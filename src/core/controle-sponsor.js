// =============================================================================
// src/core/controle-sponsor.js — contrôle de 100 % des sponsors lancés (lot 7). Logique pure : ni DOM, ni réseau, ni horloge,
// ni nom (les personnes sont des uid) ; les arguments ne sont pas modifiés. Miroir du bloc `controlesSponsors` de firestore.rules.
//
// Collection controlesSponsors/{ctl_{sponsorId}} : une entrée par sponsor lancé, créée au lancement.
// États : en_attente → en_cours → conforme | anomalie → correction_demandee → a_reverifier → valide_apres_correction | anomalie.
// Le contrôleur n'est JAMAIS l'exécutant (y compris pour l'admin). Distinct de demandesVerification (D57), qui reste inchangé.
// =============================================================================
export const ETATS = ['en_attente', 'en_cours', 'conforme', 'anomalie', 'correction_demandee', 'a_reverifier', 'valide_apres_correction'];
export const ETATS_FINAUX = ['conforme', 'valide_apres_correction'];
export const POINTS = ['statut', 'budget', 'duree', 'ciblage', 'plateforme'];
export const TRANSITIONS = {
  en_attente: ['en_cours'],
  en_cours: ['en_attente', 'conforme', 'anomalie'],
  anomalie: ['correction_demandee'],
  correction_demandee: ['a_reverifier'],
  a_reverifier: ['valide_apres_correction', 'anomalie'],
  conforme: [],
  valide_apres_correction: [],
};
export const MAX_NOTE = 500;
export const MAX_NOM = 80;
export const MAX_HISTORIQUE = 30;

export const transitionPermise = (de, vers) => Array.isArray(TRANSITIONS[de]) && TRANSITIONS[de].includes(vers);
export const idControle = (sponsorId) => `ctl_${sponsorId}`;
const coupe = (s, n) => [...String(s ?? '').replace(/\s+/g, ' ').trim()].slice(0, n).join('');

/** uid au poste « controle » le `jour`, d'après le résultat de planningSemaine (core/planning.js) ; [] si inconnu. */
export function controleursDuJour(planning, jour) {
  const j = planning?.jours?.find((x) => x.jour === jour);
  return Object.entries(j?.affectations ?? {}).filter(([, a]) => a.poste === 'controle').map(([uid]) => uid);
}

/** Le premier contrôleur du jour qui n'est pas un exécutant, sinon l'assistante ; null si personne ne convient. */
export function choisirControleur({ executants = [], controleurs = [], assistanteUid = null }) {
  const libre = (u) => !!u && !executants.includes(u);
  return controleurs.find(libre) ?? (libre(assistanteUid) ? assistanteUid : null);
}

/**
 * Entrée à créer au lancement : { id, doc }. `sponsor` = l'opération ou le sponsor ouvert + `type`.
 * L'exécutant est double : le membre (`executePar`) et le compte qui a saisi (`enregistrePar`) ; aucun des deux ne contrôle.
 * `membreControleur` = `users/{controleurUid}.membre` (null pour l'assistante).
 */
export function creerControle({ sponsor, controleurUid, membreControleur = null, uid, now }) {
  if (!uid || !controleurUid || !sponsor?.enregistrePar || !sponsor.executePar) throw new Error('uid_obligatoire');
  if (controleurUid === sponsor.enregistrePar || membreControleur === sponsor.executePar) throw new Error('controleur_executant');
  const doc = {
    sponsorId: sponsor.id, type: sponsor.type, plateforme: sponsor.plateforme, clientId: sponsor.clientId,
    clientNom: coupe(sponsor.clientNom, MAX_NOM), executantUid: sponsor.enregistrePar, executantMembre: sponsor.executePar,
    controleurUid, etat: 'en_attente', points: null, note: '', creeLe: now, majLe: now, majPar: uid,
    historique: [{ etat: 'en_attente', uid, le: now }],
  };
  return { id: idControle(sponsor.id), doc };
}

/** Points pré-remplis d'après evaluerVerification (core/verification.js) ; statut et plateforme sont constatés par le contrôleur. */
export function pointsDepuisVerification(resultat, { statut, plateforme }) {
  const c = resultat.criteres;
  return { statut, budget: c.budget.ok, duree: c.dates.ok, ciblage: c.ciblage.ok, plateforme };
}

// action → états de départ et rôle requis
const ACTIONS = {
  prendre: { depuis: ['en_attente'], qui: 'controleur' },
  abandonner: { depuis: ['en_cours'], qui: 'controleur' },
  juger: { depuis: ['en_cours', 'a_reverifier'], qui: 'controleur' },
  demander_correction: { depuis: ['anomalie'], qui: 'controleur' },
  signaler_corrige: { depuis: ['correction_demandee'], qui: 'executant' },
  reaffecter: { depuis: ETATS.filter((e) => !ETATS_FINAUX.includes(e)), qui: 'admin' },
};

function autorise(doc, action, { uid, membre = null, estAdmin = false }) {
  const a = ACTIONS[action];
  if (!a || !a.depuis.includes(doc.etat)) return false;
  if (a.qui === 'admin') return estAdmin;
  if (a.qui === 'controleur') return uid === doc.controleurUid;
  return uid === doc.executantUid || (!!membre && membre === doc.executantMembre);
}

/** Actions proposées à ce compte (hors réaffectation, réservée à l'écran admin). */
export function actionsPossibles(doc, { uid, membre = null }) {
  return Object.keys(ACTIONS).filter((a) => a !== 'reaffecter' && autorise(doc, a, { uid, membre }));
}

function jugement(depuis, points, note) {
  const complet = !!points && Object.keys(points).length === POINTS.length && POINTS.every((p) => typeof points[p] === 'boolean');
  if (!complet) throw new Error('points_invalides');
  if (POINTS.every((p) => points[p])) return depuis === 'a_reverifier' ? 'valide_apres_correction' : 'conforme';
  if (!note) throw new Error('note_obligatoire');
  return 'anomalie';
}

/** Document après l'action ; lève si l'action n'est pas permise. */
export function appliquerAction(doc, { action, uid, now, points, note, controleurUid, membre = null, estAdmin = false }) {
  if (!autorise(doc, action, { uid, membre, estAdmin })) throw new Error('action_interdite');
  if (doc.historique.length >= MAX_HISTORIQUE) throw new Error('historique_plein');
  const texte = coupe(note, MAX_NOTE);
  const suite = { ...doc, majLe: now, majPar: uid };
  if (action === 'prendre') suite.etat = 'en_cours';
  else if (action === 'abandonner') suite.etat = 'en_attente';
  else if (action === 'juger') Object.assign(suite, { etat: jugement(doc.etat, points, texte), points: { ...points }, note: texte });
  else if (action === 'demander_correction') {
    if (!texte) throw new Error('note_obligatoire');
    Object.assign(suite, { etat: 'correction_demandee', note: texte });
  } else if (action === 'signaler_corrige') suite.etat = 'a_reverifier';
  else {
    if (!controleurUid || controleurUid === doc.executantUid) throw new Error('controleur_executant');
    // Le nouveau contrôleur repart de l'attente si l'ancien avait pris le contrôle.
    Object.assign(suite, { controleurUid, etat: doc.etat === 'en_cours' ? 'en_attente' : doc.etat });
  }
  suite.historique = [...doc.historique, { etat: suite.etat, uid, le: now }];
  return suite;
}

/** Contrôle de 100 % : sponsors lancés ({id}) qui n'ont pas encore d'entrée. */
export function sponsorsSansControle(lances, controles) {
  const couverts = new Set(controles.map((c) => c.sponsorId));
  return lances.filter((s) => !couverts.has(s.id));
}
