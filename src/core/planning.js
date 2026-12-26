// Planning de l'équipe de jour (lot de janvier). Logique pure : aucun DOM, aucun réseau, aucune horloge, aucun nom
// (les personnes sont des uid passés en paramètre) ; les arguments ne sont pas modifiés. Aucun pointage.
//
//  - Semaine du dimanche au samedi.
//  - Rotation sur 3 semaines entre 3 personnes : chaque semaine, une au contrôle et deux en relation client ; premier
//    cycle le dimanche 03/01/2027 (rotation[0] au contrôle, puis rotation[1], puis rotation[2]). La 4e est en production.
//  - Repos hebdomadaire (équipe de jour seulement, l'équipe du soir travaille 7 j/7) : le vendredi et un samedi sur deux
//    (dont le 26/12/2026).
//  - Du soir ET en rotation ou en production est permis : le poste reste, le repos suit l'horaire du soir.
//  - Réglages par personne (planningHoraires, dirigeant) : horaire, vendredi, samedi. Sans réglage : règles ci-dessus.
//  - Une semaine non enregistrée reprend la dernière équipe enregistrée (sans les réaffectations).
//  - Jours fériés saisis par l'admin (vide par défaut) : repos des deux équipes, sauf celle notée `travaille` ce jour-là.
//  - Absence : réaffectation manuelle par l'admin, aucun rééquilibrage automatique.
//  - Réaffectation ponctuelle {jour, uid, poste} : elle l'emporte sur la rotation et sur le repos.
import { ajouterJours, bornesSemaine, estJour, joursEntre } from './dates.js';
import { ErreurMetier } from './erreurs.js';

export const POSTES = Object.freeze(['relation_client', 'controle', 'production', 'repos']);
export const PREMIER_CYCLE = '2027-01-03';
export const SAMEDI_DE_REPOS = '2026-12-26';
export const EQUIPES = Object.freeze(['jour', 'soir']);

const VENDREDI = 5;
const SAMEDI = 6;
const TAILLE_ROTATION = 3;

function exigerJour(jour) {
  if (!estJour(jour)) throw new ErreurMetier('date_invalide', { jour });
}

const jourSemaine = (jour) => joursEntre(bornesSemaine(jour).du, jour); // 0 = dimanche

function exigerEquipeConnue(equipe) {
  if (!EQUIPES.includes(equipe)) throw new ErreurMetier('valeur_inconnue', { champ: 'equipe' });
}

/** `feries` = ['AAAA-MM-JJ' | {jour, travaille: ['jour' | 'soir']}] → Map jour → équipes qui travaillent quand même. */
function indexerFeries(feries) {
  return new Map(feries.map((f) => {
    const { jour, travaille = [] } = typeof f === 'string' ? { jour: f } : f ?? {};
    exigerJour(jour);
    travaille.forEach(exigerEquipeConnue);
    return [jour, travaille];
  }));
}

/** null (jour travaillé) | 'ferie' | 'vendredi' | 'samedi', pour l'équipe 'jour' (défaut) ou 'soir'. */
export function motifRepos(jour, feries = [], equipe = 'jour') {
  exigerJour(jour);
  exigerEquipeConnue(equipe);
  const travaille = indexerFeries(feries).get(jour);
  if (travaille) return travaille.includes(equipe) ? null : 'ferie';
  if (equipe !== 'jour') return null;
  const n = jourSemaine(jour);
  if (n === VENDREDI) return 'vendredi';
  if (n === SAMEDI && joursEntre(SAMEDI_DE_REPOS, jour) % 14 === 0) return 'samedi';
  return null;
}

/** uid au contrôle la semaine du `jour`, ou null avant le premier cycle. */
export function controleurSemaine(rotation, jour) {
  exigerJour(jour);
  const semaines = joursEntre(PREMIER_CYCLE, bornesSemaine(jour).du) / 7;
  return semaines < 0 ? null : rotation[semaines % TAILLE_ROTATION];
}

function exigerEquipe(rotation, production) {
  const uidValide = (u) => typeof u === 'string' && u !== '';
  if (!Array.isArray(rotation) || rotation.length !== TAILLE_ROTATION || !rotation.every(uidValide)) {
    throw new ErreurMetier('requis', { champ: 'rotation' });
  }
  if (!uidValide(production)) throw new ErreurMetier('requis', { champ: 'production' });
  const equipe = [...rotation, production];
  if (new Set(equipe).size !== equipe.length) throw new ErreurMetier('doublon', { champ: 'uid' });
  return equipe;
}

/** Map « jour|uid » → poste. */
function indexerReaffectations(reaffectations, equipe) {
  const index = new Map();
  for (const { jour, uid, poste } of reaffectations) {
    exigerJour(jour);
    if (!equipe.includes(uid)) throw new ErreurMetier('valeur_inconnue', { champ: 'uid' });
    if (!POSTES.includes(poste)) throw new ErreurMetier('valeur_inconnue', { champ: 'poste' });
    const cle = `${jour}|${uid}`;
    if (index.has(cle)) throw new ErreurMetier('doublon', { champ: 'reaffectation', jour });
    index.set(cle, poste);
  }
  return index;
}

/**
 * Semaine qui contient `jour`. `rotation` = 3 uid dans l'ordre du contrôle, `production` = le 4e uid,
 * `feries` comme motifRepos (le planning est celui de l'équipe de jour), `reaffectations` = [{jour, uid, poste}].
 * → { du, au, jours: [{ jour, repos, affectations: { uid: { poste, reaffecte } } }] } (poste null = pas encore planifié).
 */
export function planningSemaine({ jour, rotation, production, feries = [], reaffectations = [] } = {}) {
  exigerJour(jour);
  const equipe = exigerEquipe(rotation, production);
  const changements = indexerReaffectations(reaffectations, equipe);
  const { du, au } = bornesSemaine(jour);
  const controleur = controleurSemaine(rotation, du);

  const posteHabituel = (uid, repos) => {
    if (repos) return 'repos';
    if (uid === production) return 'production';
    if (controleur === null) return null;
    return uid === controleur ? 'controle' : 'relation_client';
  };

  const jours = Array.from({ length: 7 }, (_, i) => {
    const d = ajouterJours(du, i);
    const repos = motifRepos(d, feries);
    const affectations = Object.fromEntries(equipe.map((uid) => {
      const change = changements.get(`${d}|${uid}`);
      return [uid, { poste: change ?? posteHabituel(uid, repos), reaffecte: change !== undefined }];
    }));
    return { jour: d, repos, affectations };
  });
  return { du, au, jours };
}

// -- Affectation stockée (planningSemaines/{dimanche}) : partagée avec le lot 7 ---------------------------------------
/** `doc.reaffectations` = {"AAAA-MM-JJ_uid": poste} → [{jour, uid, poste}]. */
export function reaffectationsDe(doc) {
  return Object.entries(doc?.reaffectations ?? {}).map(([cle, poste]) => ({ jour: cle.slice(0, 10), uid: cle.slice(11), poste }));
}

export const SAMEDIS = Object.freeze(['jamais', 'alterne', 'toujours']);

/** Repos d'une personne réglée : férié selon son horaire, sinon SES jours. `regle` absente = règles de l'équipe. */
function reposPersonne(jour, feries, equipe, regle) {
  if (!regle) return motifRepos(jour, feries, equipe);
  const travaille = indexerFeries(feries).get(jour);
  if (travaille) return travaille.includes(equipe) ? null : 'ferie';
  const n = jourSemaine(jour);
  if (n === VENDREDI) return regle.vendredi ? 'vendredi' : null;
  if (n !== SAMEDI) return null;
  if (regle.samedi === 'toujours') return 'samedi';
  return regle.samedi === 'alterne' && estJour(regle.samediRef) && joursEntre(regle.samediRef, jour) % 14 === 0 ? 'samedi' : null;
}

/** Le document le plus récent dont la semaine commence au plus tard à `du`. */
const dernierAvant = (docs, du) => (docs ?? []).filter((d) => d.du <= du).sort((a, b) => b.du.localeCompare(a.du))[0] ?? null;

/** Semaine enregistrée, sinon la dernière équipe reprise (`heritee` = sa semaine d'origine), sinon null. */
export function semaineEffective(docs, du) {
  const d = dernierAvant(docs, du);
  if (!d || d.du === du) return d;
  return { du, rotation: d.rotation, production: d.production, soir: d.soir ?? [], reaffectations: {},
    controleurUid: controleurSemaine(d.rotation, du), heritee: d.du };
}

/** Réglages par personne en vigueur la semaine `du`. */
export const horairesEffectifs = (docs, du) => dernierAvant(docs, du)?.personnes ?? {};

/** Les réaffectations des seules personnes encore dans l'équipe (`uids`) : retirer quelqu'un abandonne les siennes. */
export const reaffectationsDeLEquipe = (reaffectations, uids) =>
  Object.fromEntries(Object.entries(reaffectations ?? {}).filter(([cle]) => uids.includes(cle.slice(11))));

/** {equipe, poste, repos} d'une personne un jour, ou null si elle n'est pas dans le planning de la semaine. */
export function posteDe(doc, feries, jour, uid, horaires = {}) {
  if (!doc) return null;
  const enRotation = doc.rotation.includes(uid);
  const production = doc.production === uid;
  if (!enRotation && !production && !(doc.soir ?? []).includes(uid)) return null;
  const regle = horaires[uid] ?? null;
  const equipe = regle?.horaire ?? ((doc.soir ?? []).includes(uid) ? 'soir' : 'jour');
  const repos = reposPersonne(jour, feries, equipe, regle);
  let habituel = production ? 'production' : null;
  if (enRotation) {
    const controleur = controleurSemaine(doc.rotation, jour);
    if (controleur !== null) habituel = uid === controleur ? 'controle' : 'relation_client';
  }
  return { equipe, poste: doc.reaffectations?.[`${jour}_${uid}`] ?? (repos ? 'repos' : habituel), repos };
}

/** Document d'une semaine prêt à stocker (sans majLe / majPar), validé. */
export function documentSemaine({ jour, rotation, production, soir = [], reaffectations = {} } = {}) {
  exigerJour(jour);
  const equipe = exigerEquipe(rotation, production);
  if (new Set(soir).size !== soir.length) throw new ErreurMetier('doublon', { champ: 'soir' });
  const { du, au } = bornesSemaine(jour);
  const doc = { du, rotation: [...rotation], production, soir: [...soir], reaffectations: { ...reaffectations }, controleurUid: controleurSemaine(rotation, du) };
  for (const r of reaffectationsDe(doc)) {
    exigerJour(r.jour);
    if (r.jour < du || r.jour > au || ![...equipe, ...soir].includes(r.uid)) throw new ErreurMetier('valeur_inconnue', { champ: 'reaffectation' });
    if (!POSTES.includes(r.poste)) throw new ErreurMetier('valeur_inconnue', { champ: 'poste' });
  }
  return doc;
}

/** Document planningHoraires/{dimanche} (sans majLe / majPar), validé : en vigueur à partir de cette semaine. */
export function documentHoraires(jour, personnes) {
  exigerJour(jour);
  const propres = Object.fromEntries(Object.entries(personnes ?? {}).map(([uid, r]) => {
    exigerEquipeConnue(r.horaire);
    if (!SAMEDIS.includes(r.samedi)) throw new ErreurMetier('valeur_inconnue', { champ: 'samedi' });
    const alterne = r.samedi === 'alterne';
    if (alterne && !(estJour(r.samediRef) && jourSemaine(r.samediRef) === SAMEDI)) throw new ErreurMetier('samedi_attendu', { champ: 'samediRef' });
    return [uid, { horaire: r.horaire, vendredi: r.vendredi === true, samedi: r.samedi, samediRef: alterne ? r.samediRef : '' }];
  }));
  return { du: bornesSemaine(jour).du, personnes: propres };
}

/** Prochain samedi de repos « un sur deux » à partir de `du`, pour proposer une valeur dans le formulaire. */
export function prochainSamediRepos(du, ref = SAMEDI_DE_REPOS) {
  const samedi = bornesSemaine(du).au;
  return joursEntre(ref, samedi) % 14 === 0 ? samedi : ajouterJours(samedi, 7);
}

// -- Congés au planning ----------------------------------------------------------------------------------------------
/** Ids des employés en congé ce jour-là (bornes comprises). */
export const absentsDuJour = (conges, jour) => [...new Set((conges ?? []).filter((c) => c.du <= jour && c.au >= jour).map((c) => c.employeId))];

/** Copie lisible par l'équipe (planningConges) : employé et dates seulement. → ce qu'il faut écrire et retirer. */
export function ecartsConges(conges, copies) {
  const actuelles = new Map(copies.map((c) => [c.id, c]));
  const ids = new Set(conges.map((c) => c.id));
  return {
    aEcrire: conges.filter((c) => { const x = actuelles.get(c.id); return !x || x.employeId !== c.employeId || x.du !== c.du || x.au !== c.au; })
      .map(({ id, employeId, du, au }) => ({ id, employeId, du, au })),
    aSupprimer: copies.filter((c) => !ids.has(c.id)).map((c) => c.id),
  };
}
