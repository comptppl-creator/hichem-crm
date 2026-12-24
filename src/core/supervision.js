// Supervision admin (lot 21, docs/ARCHITECTURE.md « Supervision admin ») : logique pure, aucune écriture.
//   - santeAlertes : comptes par état / niveau / origine + les plus anciennes alertes non traitées.
//   - fraicheurAssistant : date de la dernière alerte écrite par le compte assistant et état « à jour / en retard / jamais ».
//   - dernierControle : lecture du petit document facultatif settings/controle {dernierLe, nbConstats, nbErreurs}.
//   - matriceRoles : ce que chaque rôle voit et peut faire, déduit des constantes (rôles, menu, sous-routes admin).
import { STATUTS_ALERTE, NIVEAUX_ALERTE, SOURCES_ALERTE, STATUTS_ACTIFS, statutNormalise } from './alertes.js';

export const SEUIL_ASSISTANT_HEURES = 6;
export const SEUIL_MIN_HEURES = 1;
export const SEUIL_MAX_HEURES = 168;
export const MAX_PLUS_ANCIENNES = 21;                  // bornes de la liste (pages numérotées)

const MS_HEURE = 3_600_000;
const ms = (v) => (Number.isSafeInteger(v) && v > 0 ? v : null);

/** Seuil saisi (nombre entier d'heures 1..168) → entier, sinon null. */
export function validerSeuil(v) {
  if (v === null || v === undefined || (typeof v === 'string' && v.trim() === '')) return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isInteger(n) && n >= SEUIL_MIN_HEURES && n <= SEUIL_MAX_HEURES ? n : null;
}
/** Seuil configuré dans settings/controle, sinon 6 h. */
export function seuilAssistant(doc) {
  return validerSeuil(doc?.seuilAssistantHeures) ?? SEUIL_ASSISTANT_HEURES;
}

/**
 * Santé des alertes STOCKÉES (`nbAutos` : nombre d'alertes automatiques calculées, ajouté à l'origine « auto » seulement).
 * → { total, actives, parStatut, parNiveau, parOrigine, plusAnciennes } ; plusAnciennes = actives, date croissante, ≤ MAX_PLUS_ANCIENNES.
 */
export function santeAlertes(alertes, { nbAutos = 0 } = {}) {
  const liste = Array.isArray(alertes) ? alertes.filter(Boolean) : [];
  const parStatut = Object.fromEntries(STATUTS_ALERTE.map((s) => [s, 0]));
  const parNiveau = Object.fromEntries(NIVEAUX_ALERTE.map((n) => [n, 0]));
  const parOrigine = Object.fromEntries([...SOURCES_ALERTE, 'auto'].map((s) => [s, 0]));
  for (const a of liste) {
    parStatut[statutNormalise(a.statut)] += 1;
    if (a.niveau in parNiveau) parNiveau[a.niveau] += 1;
    if (a.source in parOrigine) parOrigine[a.source] += 1;
  }
  parOrigine.auto += Number.isSafeInteger(nbAutos) && nbAutos > 0 ? nbAutos : 0;
  const actives = liste.filter((a) => STATUTS_ACTIFS.includes(statutNormalise(a.statut)));
  const plusAnciennes = actives.filter((a) => typeof a.date === 'string' && a.date)
    .sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : String(x.id).localeCompare(String(y.id))))
    .slice(0, MAX_PLUS_ANCIENNES);
  return { total: liste.length, actives: actives.length, parStatut, parNiveau, parOrigine, plusAnciennes };
}

/**
 * Fraîcheur de l'assistant externe : dernière écriture (max de updatedAt/createdAt) parmi les alertes `source: 'assistant'`.
 * Aucune alerte datée → 'jamais' (rien n'est inventé). Pile au seuil = encore « à jour ».
 * → { etat: 'jamais'|'a_jour'|'en_retard', dernierLe: ms|null, ageHeures: entier|null, seuilHeures }
 */
export function fraicheurAssistant(alertes, { now, seuilHeures = SEUIL_ASSISTANT_HEURES } = {}) {
  const seuil = validerSeuil(seuilHeures) ?? SEUIL_ASSISTANT_HEURES;
  let dernier = null;
  for (const a of Array.isArray(alertes) ? alertes : []) {
    if (a?.source !== 'assistant') continue;
    const t = Math.max(ms(a.updatedAt) ?? 0, ms(a.createdAt) ?? 0);
    if (t > 0 && (dernier === null || t > dernier)) dernier = t;
  }
  if (dernier === null) return { etat: 'jamais', dernierLe: null, ageHeures: null, seuilHeures: seuil };
  const age = Math.max(0, (Number.isSafeInteger(now) ? now : dernier) - dernier);
  return { etat: age <= seuil * MS_HEURE ? 'a_jour' : 'en_retard', dernierLe: dernier, ageHeures: Math.floor(age / MS_HEURE), seuilHeures: seuil };
}

/** Document settings/controle (ou null) → { execute, dernierLe, nbConstats, nbErreurs } ; sans date : jamais exécuté. */
export function dernierControle(doc) {
  const dernierLe = ms(doc?.dernierLe);
  if (dernierLe === null) return { execute: false, dernierLe: null, nbConstats: null, nbErreurs: null };
  const n = (v) => (Number.isSafeInteger(v) && v >= 0 ? v : null);
  return { execute: true, dernierLe, nbConstats: n(doc.nbConstats), nbErreurs: n(doc.nbErreurs) };
}

/**
 * Matrice des rôles, calculée (rien de recopié) :
 *  - `roles` (ROLES_COMPTES), `menu` (clés du menu, MENU) et `sousRoutesAdmin` (SOUS_ROUTES_ADMIN) ;
 *  - 'admin' : tous les écrans + les écrans réservés ; 'equipe' : les écrans du menu, les réservés lui sont refusés ;
 *  - 'assistant' : aucun écran du CRM, il écrit seulement des alertes et des observations pub par l'API (`api: true`) ;
 *  - 'comptable' : aucun écran du CRM non plus, seulement sa page Comptabilité en lecture seule.
 * → [{ role, crm, api, ecrans, ecransAdmin, refuse }]
 */
export function matriceRoles({ roles = [], menu = [], sousRoutesAdmin = [] } = {}) {
  const reserves = [...sousRoutesAdmin];
  return roles.map((role) => {
    if (role === 'assistant') return { role, crm: false, api: true, ecrans: [], ecransAdmin: [], refuse: [] };
    if (role === 'comptable') return { role, crm: false, api: false, ecrans: [], ecransAdmin: [], refuse: [] };
    const admin = role === 'admin';
    return { role, crm: true, api: false, ecrans: [...menu], ecransAdmin: admin ? reserves : [], refuse: admin ? [] : reserves };
  });
}
