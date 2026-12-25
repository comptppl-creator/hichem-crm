// =============================================================================
// src/core/fete.js — Gamification : QUOI fêter et quels badges (logique pure : ni DOM, ni réseau, ni horloge).
//
// L'état est celui d'UNE personne sur UN appareil (gardé par ui/fete.js dans localStorage) : aucune lecture ni
// écriture Firestore, aucun score montré, aucun classement, aucun montant.
//
//   noter(etat, evenement, jour) → { etat, niveau: null|'tache'|'jour'|'semaine', badges: [ids nouveaux], objectifs: [types] }
//     evenements : {type:'tache', cle, genre?: 'lancer'|'verifier'|'relance'}
//                  {type:'journee'}                       toutes les tâches du tableau sont faites
//                  {type:'tableau', total}                tableau vu à l'ouverture de l'accueil
//                  {type:'objectifs', semaine, atteints}  objectifs de la semaine atteints
//   Une même tâche (cle) n'est fêtée qu'une fois par jour ; la journée une fois ; chaque objectif une fois par semaine.
// =============================================================================
export const BADGES = Object.freeze(['premiere-tache', 'cinq-du-jour', 'journee-bouclee', 'semaine-reussie', 'lanceur', 'verificateur', 'relanceur']);
export const SEUIL_SERIE = 5;
const BADGE_GENRE = { lancer: 'lanceur', verifier: 'verificateur', relance: 'relanceur' };
const MAX_CLES = 200;
const MAX_SEMAINES = 40;

/** Premier mot du nom du compte (« Sara Benali » → « Sara ») ; '' si absent. */
export function prenom(nom) {
  return typeof nom === 'string' ? (nom.trim().split(/\s+/)[0] ?? '') : '';
}

const objet = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const textes = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);

/** Copie saine d'un état lu (absent ou abîmé → état neuf) ; les compteurs du jour repartent à zéro le lendemain. */
export function etatDuJour(brut, jour) {
  const e = objet(brut);
  const meme = e.jour === jour;
  return {
    jour,
    faits: meme ? textes(e.faits) : [],
    vues: meme && Number.isInteger(e.vues) ? e.vues : 0,
    jourFete: meme && e.jourFete === true,
    badges: { ...objet(e.badges) },
    semaines: textes(e.semaines),
  };
}

export function noter(brut, evenement, jour) {
  const etat = etatDuJour(brut, jour);
  const sortie = { etat, niveau: null, badges: [], objectifs: [] };
  const gagner = (id) => { if (!etat.badges[id]) { etat.badges[id] = jour; sortie.badges.push(id); } };
  const boucler = () => {
    if (etat.jourFete) return;
    etat.jourFete = true;
    sortie.niveau = 'jour';
    gagner('journee-bouclee');
  };

  if (evenement?.type === 'tache' && typeof evenement.cle === 'string' && evenement.cle) {
    if (etat.faits.includes(evenement.cle)) return sortie;
    etat.faits = [...etat.faits, evenement.cle].slice(-MAX_CLES);
    sortie.niveau = 'tache';
    gagner('premiere-tache');
    if (BADGE_GENRE[evenement.genre]) gagner(BADGE_GENRE[evenement.genre]);
    if (etat.faits.length >= SEUIL_SERIE) gagner('cinq-du-jour');
  } else if (evenement?.type === 'journee') {
    if (etat.faits.length > 0) boucler();
  } else if (evenement?.type === 'tableau' && Number.isInteger(evenement.total)) {
    if (evenement.total > 0) etat.vues = Math.max(etat.vues, evenement.total);
    // Tableau vidé après y avoir travaillé aujourd'hui : la journée est bouclée.
    else if (etat.vues > 0 && etat.faits.length > 0) boucler();
  } else if (evenement?.type === 'objectifs' && evenement.semaine) {
    for (const type of textes(evenement.atteints)) {
      const cle = `${evenement.semaine}:${type}`;
      if (etat.semaines.includes(cle)) continue;
      etat.semaines = [...etat.semaines, cle].slice(-MAX_SEMAINES);
      sortie.objectifs.push(type);
    }
    if (sortie.objectifs.length > 0) { sortie.niveau = 'semaine'; gagner('semaine-reussie'); }
  }
  return sortie;
}

/** Vrai si chaque tâche du tableau est marquée « fait ». */
export function toutFait(taches, marques) {
  return Array.isArray(taches) && taches.length > 0 && taches.every((x) => marques?.[x.cle]?.etat === 'fait');
}
