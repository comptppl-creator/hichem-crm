// =============================================================================
// src/i18n/index.js — Traductions (docs/ARCHITECTURE.md §9).
//
// API (stable, utilisée par tout src/ui) :
//   t(cle, vars?)        → string   Texte traduit. Repli : arabe → français → la clé elle-même.
//                                   Variables : « {nom} » est remplacé par vars.nom (absent → '').
//   aCle(cle)            → bool     La clé existe-t-elle (dans la langue courante ou en français) ?
//   langue()             → 'fr'|'ar'
//   definirLangue(l)     → void     Pose <html lang> et <html dir> ('rtl' pour l'arabe),
//                                   mémorise le choix (localStorage, facultatif) et prévient
//                                   les abonnés de surLangue().
//   langueMemorisee()    → 'fr'|'ar'|null   Choix fait avant la connexion (écran de connexion).
//   surLangue(cb)        → () => void       Abonnement aux changements de langue.
//   sens()               → 'ltr'|'rtl'
//   formatDate(jour)     → 'JJ/MM/AAAA' ('' si la valeur n'est pas un jour 'AAAA-MM-JJ').
//   formatHeure(ms)      → 'HH:MM' (heure d'Alger, UTC+1 fixe, sans Intl).
//
// Règles pour les autres développeurs :
//   - Aucun texte visible en dur dans src/ui : tout passe par t().
//   - Ajoutez vos clés dans fr.js (référence, complet) dans UN BLOC préfixé par votre écran
//     (clients., fiche., sponso., argent., pub., equipe., reglages.…). ar.js peut rester partiel.
//   - Ce module n'importe rien hors de src/i18n.
// =============================================================================
import frBase from './fr.js';
import arBase from './ar.js';
import frClients from './fr.clients.js';
import frArgent from './fr.argent.js';
import frPub from './fr.pub.js';
import frEquipe from './fr.equipe.js';
import frReglages from './fr.reglages.js';
import frSuivi from './fr.suivi.js';
import frRentables from './fr.clients-rentables.js';
import frRh from './fr.rh.js';
import frSections from './fr.sections.js';
import arClients from './ar.clients.js';
import arArgent from './ar.argent.js';
import arPub from './ar.pub.js';
import arEquipe from './ar.equipe.js';
import arReglages from './ar.reglages.js';
import arSuivi from './ar.suivi.js';
import frHistorique from './fr.historique.js';
import arHistorique from './ar.historique.js';
import arRentables from './ar.clients-rentables.js';
import arRh from './ar.rh.js';
import frAlertes from './fr.alertes.js';
import frSupervision from './fr.supervision.js';
import arAlertes from './ar.alertes.js';
import arSupervision from './ar.supervision.js';
import arSections from './ar.sections.js';
import frStudio from './fr.studio.js';
import arStudio from './ar.studio.js';
import frCartes from './fr.cartes.js';
import arCartes from './ar.cartes.js';
import frCampagnes from './fr.campagnes.js';
import arCampagnes from './ar.campagnes.js';
import frAValider from './fr.avalider.js';
import arAValider from './ar.avalider.js';
import frPages from './fr.pages.js';
import arPages from './ar.pages.js';
import frTuto from './fr.tuto.js';
import arTuto from './ar.tuto.js';
import frFin from './fr.fin.js';
import arFin from './ar.fin.js';
import frRelances from './fr.relances.js';
import arRelances from './ar.relances.js';
import frParPage from './fr.parpage.js';
import arParPage from './ar.parpage.js';
import frObjectifs from './fr.objectifs.js';
import arObjectifs from './ar.objectifs.js';
import frCloture from './fr.cloture.js';
import arCloture from './ar.cloture.js';
import frRembours from './fr.rembours.js';
import arRembours from './ar.rembours.js';
import frVerif from './fr.verif.js';
import arVerif from './ar.verif.js';
import frControle from './fr.controle.js';
import arControle from './ar.controle.js';
import frFusion from './fr.fusion.js';
import arFusion from './ar.fusion.js';
import frProlonger from './fr.prolonger.js';
import arProlonger from './ar.prolonger.js';
import frTableau from './fr.tableau.js';
import arTableau from './ar.tableau.js';
// >>> LOT 5 : journal des modifications
import frJournal from './fr.journal.js';
import arJournal from './ar.journal.js';
// <<< LOT 5

import frDiscussion from './fr.discussion.js';
import arDiscussion from './ar.discussion.js';
import frCompta from './fr.compta.js';   // LOT4
import arCompta from './ar.compta.js';   // LOT4
import frFete from './fr.fete.js';   // gamification
import arFete from './ar.fete.js';

// Un fichier de textes par écran (évite les conflits d'édition) : tous fusionnés ici.
const fr = { ...frBase, ...frClients, ...frArgent, ...frPub, ...frEquipe, ...frReglages, ...frSuivi, ...frHistorique, ...frRentables, ...frRh, ...frAlertes, ...frSections, ...frStudio, ...frCartes, ...frSupervision, ...frCampagnes, ...frAValider, ...frPages, ...frFin, ...frRelances, ...frParPage, ...frTuto, ...frObjectifs, ...frCloture, ...frRembours, ...frVerif, ...frFusion, ...frJournal /* LOT 5 */, ...frControle, ...frTableau, ...frCompta /* LOT4 */, ...frCompta, ...frProlonger, ...frFete, ...frDiscussion };
const ar = { ...arBase, ...arClients, ...arArgent, ...arPub, ...arEquipe, ...arReglages, ...arSuivi, ...arHistorique, ...arRentables, ...arRh, ...arAlertes, ...arSections, ...arStudio, ...arCartes, ...arSupervision, ...arCampagnes, ...arAValider, ...arPages, ...arFin, ...arRelances, ...arParPage, ...arTuto, ...arObjectifs, ...arCloture, ...arRembours, ...arVerif, ...arFusion, ...arJournal /* LOT 5 */, ...arControle, ...arTableau, ...arCompta /* LOT4 */, ...arCompta, ...arProlonger, ...arFete, ...arDiscussion };

const DICOS = { fr, ar };
const CLE_STOCKAGE = 'hichem.langue';
let courante = 'fr';
const abonnes = new Set();

function remplacer(texte, vars) {
  if (!vars) return texte;
  return texte.replace(/\{([A-Za-z0-9_]+)\}/g, (_, k) => {
    const v = vars[k];
    return v === null || v === undefined ? '' : String(v);
  });
}

export function t(cle, vars) {
  const dico = DICOS[courante] ?? fr;
  let texte = dico[cle];
  if (typeof texte !== 'string') texte = fr[cle];
  if (typeof texte !== 'string') return String(cle);
  const rendu = remplacer(texte, vars);
  return courante === 'ar' ? joursArabes(rendu) : rendu;
}

/** Accord arabe du jour après un nombre : « أيام » de 3 à 10 seulement ; 11 à 99 « يوما » ; 100, 101, 102… « يوم ». */
export const joursArabes = (texte) => texte.replace(/(\d+)(\u2069?) أيام/g, (tout, n, iso) => {
  const r = Number(n) % 100;
  if (r >= 11) return `${n}${iso} يوما`;
  return r <= 2 && Number(n) >= 100 ? `${n}${iso} يوم` : tout;
});

export function aCle(cle) {
  return typeof (DICOS[courante] ?? fr)[cle] === 'string' || typeof fr[cle] === 'string';
}

export function langue() {
  return courante;
}

export function sens() {
  return courante === 'ar' ? 'rtl' : 'ltr';
}

export function langueMemorisee() {
  try {
    const l = globalThis.localStorage?.getItem(CLE_STOCKAGE);
    return l === 'fr' || l === 'ar' ? l : null;
  } catch {
    return null;
  }
}

export function definirLangue(l) {
  const nouvelle = l === 'ar' ? 'ar' : 'fr';
  const change = nouvelle !== courante;
  courante = nouvelle;
  if (typeof document !== 'undefined') {
    document.documentElement.lang = courante;
    document.documentElement.dir = sens();
  }
  try { globalThis.localStorage?.setItem(CLE_STOCKAGE, courante); } catch { /* stockage indisponible */ }
  if (change) for (const cb of abonnes) { try { cb(courante); } catch { /* abonné fautif ignoré */ } }
}

export function surLangue(cb) {
  abonnes.add(cb);
  return () => abonnes.delete(cb);
}

export function formatDate(jour) {
  if (typeof jour !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(jour)) return '';
  const [a, m, j] = jour.split('-');
  return `${j}/${m}/${a}`;
}

export function formatHeure(ms) {
  if (!Number.isFinite(ms)) return '';
  return new Date(ms + 3_600_000).toISOString().slice(11, 16);
}
