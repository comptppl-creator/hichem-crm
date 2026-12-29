// Sauvegarde de contrôle complète (lot 3, docs/sauvegarde-restauration.md). Pur.

/** Jamais sauvegardées : `badges` n'est lisible que par son titulaire (§58), l'admin ne peut pas la lire. */
export const COLLECTIONS_HORS_SAUVEGARDE = ['badges', 'siteMasquees', 'siteRembourses'];

/** TOUTES les autres collections de firestore.rules (un test unitaire vérifie la concordance). */
export const COLLECTIONS_SAUVEGARDE = [
  'users', 'settings', 'clients', 'offres', 'operations', 'encaissements', 'ventes', 'depenses', 'achatsUsd',
  'mouvementsCaisse', 'remboursements', 'chargesFixes', 'comptesPub', 'pubPaiements', 'pixels', 'services',
  'reclamations', 'employes', 'contratsPaie', 'avancesSalaire', 'absences', 'tachesPerf', 'paieMois',
  'evaluationsPrimes', 'sponsorsOuverts', 'lignesSponsorOuvert', 'journal', 'imports',
  'dossiersRh', 'conges', 'alertes', 'observationsPub', 'campagnesPub',
  'rdvStudio', 'rdvStudioJours', 'shootingsStudio', 'studioReglages', 'trackingPublic', 'trackingLiens',
  'demandesActualisation', 'demandesVerification', 'bilansJour', 'objectifsSemaine', 'comptagesCaisse', 'relances',
  'propositionsAssistant', 'compteursAssistant', 'auditAssistant', 'paieAssistant',
  'activiteJour', 'anomalies', 'paieEmploye', 'cachets',
  'cloturesMois', 'cloturesMoisPrive',
  'planningSemaines', 'planningHoraires', 'planningConges', 'planningFeries', 'problemes', 'rapportsMidi', 'passationsSoir', 'fichesJour',   // lots 9, 10 et planning
  'discussions',
];

// Valeur Firestore → valeur JSON. Les Timestamps deviennent des millisecondes ; leur valeur exacte est notée dans `ts`.
function encoder(v, chemin, ts, ou) {
  if (v === null || typeof v === 'string' || typeof v === 'boolean') return v;
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v?.toMillis === 'function') {
    ts.push([chemin, v.seconds, v.nanoseconds]);
    return v.toMillis();
  }
  if (Array.isArray(v)) return v.map((x, i) => encoder(x, [...chemin, i], ts, ou));
  if (typeof v === 'object' && [Object.prototype, null].includes(Object.getPrototypeOf(v))) {
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, encoder(x, [...chemin, k], ts, ou)]));
  }
  throw new Error(`Sauvegarde impossible : valeur non prise en charge dans ${ou} (champ ${chemin.join('.')}).`);
}

/**
 * @param {Record<string, Array<{id: string, data: object}>>} lus  documents lus, par collection
 * @param {number} exporteLe  instant de l'export (ms)
 */
export function construireSauvegarde(lus, exporteLe) {
  const collections = {};
  const horodatages = {};
  const parCollection = {};
  let total = 0;
  for (const [nom, docs] of Object.entries(lus)) {
    collections[nom] = docs.map(({ id, data }) => {
      const ts = [];
      const champs = encoder(data, [], ts, `${nom}/${id}`);
      if (ts.length) horodatages[`${nom}/${id}`] = ts;
      return { ...champs, id };
    });
    parCollection[nom] = docs.length;
    total += docs.length;
  }
  return { format: 'hichem-crm', version: 1, exporteLe, collections, horodatages, controle: { total, parCollection } };
}
