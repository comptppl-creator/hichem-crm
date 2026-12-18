// Réglages « sections » (Réglages › Entreprise, Paiements, Relances, Alertes) : aides pures, sans DOM.
// Les clés vivent dans settings/general (DEFAUTS_REGLAGES) ; tout est facultatif et sans effet tant qu'il est vide.

export const MOYENS_PAIEMENT = ['ccp', 'baridimob', 'redotpay', 'usdt'];
export const CHAMPS_LEGAUX = ['nif', 'rc', 'nis', 'ai'];
export const MESSAGES_RELANCE = { relanceDouce: 'douce', relanceFerme: 'ferme', relanceUrgente: 'urgente' };

const net = (v) => (typeof v === 'string' ? v.trim() : '');
const objet = (v) => (v !== null && typeof v === 'object' && !Array.isArray(v) ? v : {});

/** Lignes supplémentaires de l'en-tête des documents (activité, e-mail, 2e adresse, NIF/RC/NIS/AI) et mention légale. */
export function enteteEtendue(reglages) {
  const e = objet(objet(reglages).entreprise);
  const lignes = [net(e.activite), net(e.email), net(e.adresse2)];
  for (const k of CHAMPS_LEGAUX) lignes.push(net(e[k]) ? `${k.toUpperCase()} ${net(e[k])}` : '');
  return { lignes: lignes.filter(Boolean), mention: net(e.mentionLegale) };
}

/** Moyens de paiement à imprimer sur les documents : vide si la case « afficher » n'est pas cochée. */
export function moyensPaiement(reglages) {
  const p = objet(objet(reglages).paiements);
  if (p.afficherSurDocuments !== true) return [];
  return MOYENS_PAIEMENT.map((cle) => ({ cle, valeur: net(p[cle]) })).filter((m) => m.valeur);
}

/** Gabarits de relance : le texte du dirigeant (non vide) remplace celui par défaut, tranche par tranche. */
export function gabaritsRelance(reglages, defauts) {
  const m = objet(objet(reglages).messages);
  const r = { ...defauts };
  for (const [cle, tranche] of Object.entries(MESSAGES_RELANCE)) if (net(m[cle])) r[tranche] = net(m[cle]);
  return r;
}
