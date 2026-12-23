// Modèles de messages WhatsApp (lot 26, décision D28) : fonctions pures, sans DOM ni réseau.
// Les textes par défaut vivent dans l'i18n ; l'admin peut les remplacer (réglages.modelesWhatsApp, facultatif).
// Variables : {client} {montant} {date} (+ {jours} {agence} pour la relance).
import { remplir, lienWhatsApp } from './text.js';
import { entier, formatDzd } from './money.js';

export const MODELES_WA = ['rappel', 'finSponsor', 'bienvenue', 'renouvellement'];
export const LONGUEUR_MAX_MODELE = 500;
export const LONGUEUR_MAX_MESSAGE = 1500;

const net = (v) => (typeof v === 'string' ? v.trim() : '');

/** Gabarits : le texte non vide du dirigeant remplace celui par défaut, modèle par modèle. */
export function gabaritsModeles(reglages, defauts) {
  const m = reglages !== null && typeof reglages === 'object' && reglages.modelesWhatsApp !== null
    && typeof reglages.modelesWhatsApp === 'object' && !Array.isArray(reglages.modelesWhatsApp) ? reglages.modelesWhatsApp : {};
  const r = {};
  for (const cle of MODELES_WA) r[cle] = net(m[cle]) || net(defauts?.[cle]);
  return r;
}

/** Message d'un modèle : montant entier en DA (jamais négatif), date telle que fournie. */
export function messageModele(gabarit, { client, montant, date, jours, agence } = {}) {
  return remplir(gabarit, {
    client: client ?? '',
    montant: formatDzd(Math.max(0, entier(montant))),
    date: date ?? '',
    jours: jours === undefined || jours === null ? '' : String(entier(jours)),
    agence: agence ?? '',
  });
}

/**
 * Bouton WhatsApp : { valide, lien }. Numéro algérien non lisible → valide=false, lien=null (bouton désactivé).
 * Le message (modifié par l'employé) est nettoyé puis encodé par lienWhatsApp (encodeURIComponent).
 */
export function preparerWhatsApp(telephone, message) {
  const texte = String(message ?? '').replace(/\r\n/g, '\n').trim().slice(0, LONGUEUR_MAX_MESSAGE);
  const lien = lienWhatsApp(telephone ?? '', texte);
  return { valide: lien !== null, lien, message: texte };
}
