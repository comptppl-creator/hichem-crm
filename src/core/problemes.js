// Registre commun des problèmes (lot 9). Logique pure : uid seulement, l'heure est passée en paramètre, rien n'est modifié.
//  - Urgence « urgent » ou « normal » ; état « nouveau » → « en_cours » / « en_attente » → « resolu » (définitif).
//  - En retard tant que non résolu : plus d'1 h (urgent) ou de 24 h (normal) après la création.
import { ErreurMetier } from './erreurs.js';

export const URGENCES = Object.freeze(['urgent', 'normal']);
export const ETATS_PROBLEME = Object.freeze(['nouveau', 'en_cours', 'en_attente', 'resolu']);
export const DELAIS_MS = Object.freeze({ urgent: 3_600_000, normal: 24 * 3_600_000 });
export const TITRE_MAX = 120;
export const TEXTE_MAX = 500;

/** Texte nettoyé (espaces) ; refuse le vide si `requis`, et ce qui dépasse `max`. */
export function texteBorne(valeur, max, champ, { requis = false } = {}) {
  const s = typeof valeur === 'string' ? valeur.replace(/\s+/g, ' ').trim() : '';
  if (requis && s === '') throw new ErreurMetier('requis', { champ });
  if (s.length > max) throw new ErreurMetier('trop_long', { champ });
  return s;
}

export function exigerUid(uid, champ = 'uid') {
  if (typeof uid !== 'string' || uid === '') throw new ErreurMetier('requis', { champ });
}

export function creerProbleme({ titre, detail = '', urgence, uid, now } = {}) {
  exigerUid(uid);
  if (!URGENCES.includes(urgence)) throw new ErreurMetier('valeur_inconnue', { champ: 'urgence' });
  return {
    titre: texteBorne(titre, TITRE_MAX, 'titre', { requis: true }),
    detail: texteBorne(detail, TEXTE_MAX, 'detail'),
    urgence, etat: 'nouveau', responsableUid: null, creeParUid: uid, creeLe: now, resoluLe: null,
    historique: [{ etat: 'nouveau', uid, le: now, note: '' }],
  };
}

/** Nouveau problème avec l'état changé ; « en_cours » désigne le responsable. */
export function changerEtat(probleme, { etat, uid, now, note = '' } = {}) {
  exigerUid(uid);
  if (!ETATS_PROBLEME.includes(etat)) throw new ErreurMetier('valeur_inconnue', { champ: 'etat' });
  if (probleme.etat === 'resolu' || etat === 'nouveau' || etat === probleme.etat) {
    throw new ErreurMetier('transition_interdite', { de: probleme.etat, vers: etat });
  }
  return {
    ...probleme,
    etat,
    responsableUid: etat === 'en_cours' ? uid : probleme.responsableUid,
    resoluLe: etat === 'resolu' ? now : null,
    historique: [...probleme.historique, { etat, uid, le: now, note: texteBorne(note, TEXTE_MAX, 'note') }],
  };
}

export const estOuvert = (p) => p.etat !== 'resolu';
export const enRetard = (p, now) => estOuvert(p) && now - p.creeLe > DELAIS_MS[p.urgence];

/** Copie triée : ouverts d'abord, puis en retard, puis urgents, puis les plus anciens. */
export function trierRegistre(problemes, now) {
  const rang = (p) => [estOuvert(p) ? 0 : 1, enRetard(p, now) ? 0 : 1, p.urgence === 'urgent' ? 0 : 1, p.creeLe];
  return [...problemes].sort((a, b) => {
    const [x, y] = [rang(a), rang(b)];
    const i = x.findIndex((v, k) => v !== y[k]);
    return i < 0 ? 0 : x[i] - y[i];
  });
}

export function resumeRegistre(problemes, now) {
  const ouverts = problemes.filter(estOuvert);
  return {
    ouverts: ouverts.length,
    urgents: ouverts.filter((p) => p.urgence === 'urgent').length,
    enRetard: ouverts.filter((p) => enRetard(p, now)).length,
  };
}
