// Données RH (admin) : dossiersRh/{employeId} et conges/{id}. Les règles Firestore refusent tout non-admin.
// Rien n'est supprimé côté dossiers ; un congé peut être annulé. Écritures simples (pas d'argent ici).
import { creerRepo } from './repo.js';
import { nouvelId } from '../core/ids.js';
import { ErreurMetier } from '../core/erreurs.js';
import { copierConge, retirerConge } from './organisation.js';
import { validerDossier, validerConge, joursOuvres } from '../core/rh.js';

const dossiers = creerRepo('dossiersRh');
const conges = creerRepo('conges');
const absences = creerRepo('absences');

const premiereErreur = (r) => new ErreurMetier(r.erreurs[0].code, { champ: r.erreurs[0].champ, erreurs: r.erreurs });
const propre = (s) => (typeof s === 'string' ? s.trim() : s);

/** Titre de poste d'un employé (une seule lecture, admin) ; vide si absent ou illisible : n'empêche jamais d'imprimer. */
export async function lirePoste(employeId) {
  try { return String((await dossiers.get(employeId))?.poste ?? ''); } catch { return ''; }
}

/** Dossier RH + solde de congés de l'année d'un employé, pour la fiche de paie (admin) ; vides si illisible : n'empêche jamais d'imprimer. */
export async function lireDossierPourPaie(employeId) {
  try {
    const [dos, cg] = await Promise.all([dossiers.get(employeId), chargerCongesEmploye(employeId)]);
    return { dossier: dos ?? null, conges: cg };
  } catch { return { dossier: null, conges: [] }; }
}

/** Tous les dossiers (un par employé) sous forme { employeId: dossier }. */
export async function chargerDossiers() {
  const l = await dossiers.list({ limit: 200 });
  return Object.fromEntries(l.map((d) => [d.id, d]));
}

/** Congés dont le début est ≥ `depuis` (jour). Une seule borne : pas d'index composite. */
export function chargerConges({ depuis, limite = 500 } = {}) {
  return conges.list({ where: depuis ? [['du', '>=', depuis]] : [], limit: limite });
}

/** Congés d'un employé (tri du plus récent au plus ancien, côté client). */
export async function chargerCongesEmploye(employeId, limite = 200) {
  const l = await conges.list({ where: [['employeId', '==', employeId]], limit: limite });
  return l.sort((a, b) => String(b.du).localeCompare(String(a.du)));
}

/** Absences d'un salarié, toutes années (un seul filtre d'égalité : aucun index à déployer). */
export async function chargerAbsencesEmploye(employeId) {
  return absences.list({ where: [['employeId', '==', employeId]], limit: 500 });
}

/** Crée ou met à jour le dossier de l'employé. Champs vides = absents (null pour les dates). */
export async function enregistrerDossier(employeId, saisie) {
  const s = Object.fromEntries(Object.entries(saisie ?? {}).map(([k, v]) => [k, propre(v)]));
  const r = validerDossier(s);
  if (!r.ok) throw premiereErreur(r);
  const donnees = {
    poste: s.poste ?? '', contrat: s.contrat ?? '', telephone: s.telephone ?? '', urgence: s.urgence ?? '', notes: s.notes ?? '',
    dateEmbauche: s.dateEmbauche || null, finContrat: s.finContrat || null, finEssai: s.finEssai || null,
    droitAnnuel: s.droitAnnuel ?? null,
    matricule: s.matricule ?? '', numSs: s.numSs ?? '', declare: s.declare === true,
    brutDzd: s.brutDzd ?? null, cnasDzd: s.cnasDzd ?? null, irgDzd: s.irgDzd ?? null, netDeclareDzd: s.netDeclareDzd ?? null,
  };
  const existant = await dossiers.get(employeId);
  if (existant) await dossiers.update(employeId, donnees);
  else await dossiers.create(donnees, { id: employeId });
}

/** Enregistre un congé (jours ouvrés calculés ici). Le solde insuffisant est un avertissement géré par l'écran. */
export async function enregistrerConge(saisie) {
  const s = { ...saisie, note: propre(saisie?.note) ?? '' };
  const r = validerConge(s);
  if (!r.ok) throw premiereErreur(r);
  const jours = joursOuvres(s.du, s.au);
  const id = nouvelId('cge');
  const cree = await conges.create({ employeId: s.employeId, type: s.type, du: s.du, au: s.au, jours, note: s.note ?? '' }, { id });
  await copierConge({ id, employeId: s.employeId, du: s.du, au: s.au }); // visible au planning
  return cree;
}

export const annulerConge = async (id) => { await conges.remove(id); await retirerConge(id); };
