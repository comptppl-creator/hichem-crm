// Import de l'ancien CRM — point d'entrée pur (docs/ARCHITECTURE.md §10).
// preparerImport() enchaîne : lecture JSON → détection → nettoyage → ancien calcul → conversion → plan.
// Rien n'est écrit ici (voir ecrire.js). Rien n'est journalisé (aucun console.*).
// Erreur bloquante : ErreurMetier('import_format_inconnu' | 'import_vide' | 'requis' | 'inconnue') avec
// `details.message` en français (messageErreurImport() le rend lisible).
import { ErreurMetier, estErreurMetier } from '../core/erreurs.js';
import { jourDe, estJour } from '../core/dates.js';
import { arrondi } from '../core/money.js';
import { idSur } from '../core/ids.js';
import { soldesClients } from '../core/debts.js';
import { lignesCaisse, soldes as soldesCaisses, ouvertureDepuisReglages } from '../core/ledger.js';
import { detecterFormat, LIBELLES_FORMATS } from './detecter.js';
import { nettoyer, estObjet, msValide, sansSensibles } from './nettoyer.js';
import { anciennesCaisses, ouvertureDepuisAnciennes } from './ancien-calcul.js';
import { convertir, CREE_LE_INCONNU } from './convertir.js';
import { evaluerStudio, texteStudio } from './studio.js';
import { COLLECTIONS_RESTAURABLES } from '../core/restauration-lots.js';
import {
  apparier, idsExclus, preparerBaseAncienne, filtrerOriginauxN, appliquerSoldes, totauxSoldes, rapportCorrections, detailsLocaux,
} from './corrections.js';

/** Taille maximale acceptée (caractères) : au-delà, le navigateur risque de geler. */
export const TAILLE_MAX = 300 * 1024 * 1024;

/** Ordre d'écriture (§10.7) — sert aussi à l'ordre de l'aperçu. */
export const ORDRE_COLLECTIONS = [
  'employes', 'contratsPaie', 'clients', 'offres', 'comptesPub', 'pixels', 'operations', 'encaissements',
  'ventes', 'depenses', 'achatsUsd', 'chargesFixes', 'absences', 'avancesSalaire', 'tachesPerf',
  // studio (§41, D48) : après l'argent dont ils citent les ids ; écrits SANS écrasement (voir ecrire.js)
  'studioReglages', 'rdvStudio', 'shootingsStudio', 'rdvStudioJours',
];

// Format N : collections restaurées (les autres sont seulement comptées).
const COLLECTIONS_N = [
  'clients', 'offres', 'operations', 'encaissements', 'ventes', 'depenses', 'achatsUsd', 'mouvementsCaisse',
  'chargesFixes', 'comptesPub', 'pubPaiements', 'pixels', 'reclamations', 'employes', 'contratsPaie',
  'avancesSalaire', 'absences', 'tachesPerf', 'paieMois',
];
const SANS_SOURCE_N = new Set(['paieMois']);

// ---------------------------------------------------------------------------
// Libellés (français, pour l'aperçu et le rapport)
// ---------------------------------------------------------------------------

export const LIBELLES_COLLECTIONS = {
  clients: ['client', 'clients'], offres: ['offre', 'offres'], operations: ['sponsoring', 'sponsorings'],
  encaissements: ['paiement reçu', 'paiements reçus'], ventes: ['vente studio / shooting', 'ventes studio / shooting'],
  depenses: ['dépense', 'dépenses'], achatsUsd: ['achat de dollars', 'achats de dollars'],
  mouvementsCaisse: ['mouvement de caisse', 'mouvements de caisse'], chargesFixes: ['charge fixe', 'charges fixes'],
  comptesPub: ['compte pub', 'comptes pub'], pubPaiements: ['paiement pub', 'paiements pub'], pixels: ['pixel', 'pixels'],
  reclamations: ['réclamation', 'réclamations'], employes: ['salarié', 'salariés'],
  contratsPaie: ['contrat de paie', 'contrats de paie'], avancesSalaire: ['avance sur salaire', 'avances sur salaire'],
  absences: ['absence', 'absences'], tachesPerf: ['tâche manuelle', 'tâches manuelles'], paieMois: ['paie figée', 'paies figées'],
  rdvStudio: ['rendez-vous studio', 'rendez-vous studio'], shootingsStudio: ['shooting produit', 'shootings produits'],
  studioReglages: ['réglage du studio', 'réglages du studio'], rdvStudioJours: ['jour d\'index du studio', 'jours d\'index du studio'],
};

export const LIBELLES_RAISONS = {
  supprime: 'supprimé dans l\'ancien CRM',
  demo: 'donnée de démonstration',
  id_dangereux: 'identifiant dangereux',
  suppression_en_attente: 'suppression en attente dans l\'ancien CRM',
  sans_id: 'document sans identifiant',
  todo_validee: 'to-do déjà validée (la vente est déjà présente)',
  doublon_id: 'doublon (même identifiant, le plus récent est gardé)',
  exclu_correction: 'exclu par correction (fichier de corrections)',
  paie_planifiee: 'paie planifiée mais non payée',
  montant_invalide: 'montant invalide (nul, négatif ou trop grand)',
  frais_paie_lie: 'frais lié à un salaire (repris depuis la paie)',
  illisible: 'document illisible',
  date_invalide: 'rendez-vous : date illisible',
  heure_invalide: 'rendez-vous : heure illisible',
  produit_manquant: 'shooting : produit manquant',
  date_remise_manquante: 'shooting : date de remise manquante',
};

export const LIBELLES_AVERTISSEMENTS = {
  client_cree: 'client retrouvé par son nom ou créé',
  executant_inconnu: 'exécutant inconnu',
  achat_total_corrige: 'total d\'achat de dollars recalculé',
  taux_impossible: 'taux de change impossible',
  frais_usdt_converti: 'frais USDT repris en liquide',
  solde_interne_ignore: 'solde interne de compte pub non repris',
  date_invalide_corrigee: 'date illisible remplacée',
  montant_arrondi: 'écart d\'arrondi',
  montant_invalide: 'montant invalide remplacé par 0',
  client_ecarte_avec_solde: 'client écarté alors qu\'il avait un solde (à ressaisir à la main)',
  collection_illisible: 'liste illisible ignorée',
  studio_horaires_defaut: 'horaires du studio illisibles : valeurs par défaut',
  studio_statut_inconnu: 'statut studio inconnu : repris comme confirmé / à faire',
  studio_duree_corrigee: 'durée de rendez-vous corrigée',
  studio_dates_inversees: 'shooting : date de shooting après la remise (ignorée)',
  studio_chevauchement: 'rendez-vous qui se chevauchent dans l\'ancien CRM (importés quand même, marqués)',
};

export const LIBELLES_ACTIONS_CORRECTION = {
  dette_zero: 'dette à zéro', exclure: 'client exclu', solde_final: 'solde final imposé', garder: 'gardé tel quel (confirmé)',
};
export const LIBELLES_RAISONS_CORRECTION = {
  introuvable: 'correction non appliquée : client introuvable',
  ambigue: 'correction non appliquée : plusieurs clients portent ce nom (ambigu)',
  invalide: 'correction non appliquée : entrée invalide',
  deja_corrige: 'correction non appliquée : ce client a déjà une correction plus haut dans le fichier',
};

const NBSP = '\u00A0';
function nombreFr(n) {
  const s = String(Math.abs(Math.trunc(n)));
  return (n < 0 ? '-' : '') + s.replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);
}
function dzdFr(n) { return `${nombreFr(n)}${NBSP}DA`; }
function usdFr(cents) {
  const neg = cents < 0;
  const a = Math.abs(Math.trunc(cents));
  return `${neg ? '-' : ''}${nombreFr(Math.trunc(a / 100))},${String(a % 100).padStart(2, '0')}${NBSP}$`;
}

// ---------------------------------------------------------------------------
// Lecture du texte
// ---------------------------------------------------------------------------

function lireTexte(texte) {
  let t = texte;
  if (t instanceof Uint8Array || t instanceof ArrayBuffer) {
    try { t = new TextDecoder('utf-8').decode(t); } catch {
      throw new ErreurMetier('import_format_inconnu', { message: 'Le fichier n\'est pas un texte lisible (encodage inconnu).' });
    }
  }
  if (typeof t !== 'string') {
    throw new ErreurMetier('import_vide', { message: 'Aucun fichier n\'a été lu.' });
  }
  if (t.length > TAILLE_MAX) {
    throw new ErreurMetier('import_format_inconnu', {
      message: `Le fichier est trop gros (${nombreFr(Math.round(t.length / 1048576))} Mo, maximum ${nombreFr(TAILLE_MAX / 1048576)} Mo).`,
    });
  }
  if (t.charCodeAt(0) === 0xfeff) t = t.slice(1);
  if (t.trim() === '') throw new ErreurMetier('import_vide', { message: 'Le fichier est vide.' });
  try {
    return { texte: t, obj: JSON.parse(t) };
  } catch (e) {
    const brut = String(e?.message ?? '');
    const tronque = /end of (json )?input|unterminated|Unexpected end/i.test(brut);
    const pos = /position (\d+)/.exec(brut);
    throw new ErreurMetier('import_format_inconnu', {
      message: tronque
        ? 'Le fichier est incomplet (coupé avant la fin) : refaites la sauvegarde dans l\'ancien CRM et réessayez.'
        : `Le fichier est abîmé : ce n'est pas un JSON valide${pos ? ` (vers le caractère ${nombreFr(Number(pos[1]))})` : ''}.`,
    });
  }
}

/** Remplace undefined → null et les nombres non finis → 0 (Firestore refuse undefined et NaN). */
function assainir(v, profondeur = 0) {
  if (profondeur > 20) return null;
  if (v === undefined) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  if (Array.isArray(v)) return v.map((x) => assainir(x, profondeur + 1));
  if (estObjet(v)) {
    const s = {};
    for (const [k, x] of Object.entries(v)) if (typeof x !== 'function') s[k] = assainir(x, profondeur + 1);
    return s;
  }
  return v;
}

// ---------------------------------------------------------------------------
// Format N (notre propre sauvegarde)
// ---------------------------------------------------------------------------

function preparerN(donnees, { now, uid, corrections = null }) {
  const ignores = [];
  const avertissements = [];
  const lu = {};
  const nonRepris = {};
  const collections = {};
  const originaux = {};
  const lots = {}; // planning, problèmes, rapports, passations, fiches : recopiés tels quels (restaurerLots)
  let reglagesDoc = null;

  for (const [nom, liste] of Object.entries(donnees)) {
    const n = Array.isArray(liste) ? liste.length : 0;
    lu[nom] = n;
    if (nom === 'settings') {
      const g = Array.isArray(liste) ? liste.find((d) => estObjet(d) && d.id === 'general') : null;
      if (g) reglagesDoc = g;
      continue;
    }
    if (COLLECTIONS_RESTAURABLES.includes(nom)) { if (Array.isArray(liste) && n) lots[nom] = liste; continue; }
    if (!COLLECTIONS_N.includes(nom)) { if (n) nonRepris[nom] = n; continue; }
    if (!Array.isArray(liste)) {
      avertissements.push({ code: 'collection_illisible', collection: nom, id: '', details: {} });
      continue;
    }
    const parId = new Map();
    for (const d of liste) {
      if (!estObjet(d) || d.id === undefined || d.id === null || d.id === '') { ignores.push({ collection: nom, id: '', raison: 'sans_id' }); continue; }
      const id = typeof d.id === 'number' ? String(d.id) : d.id;
      if (!idSur(id)) { ignores.push({ collection: nom, id: String(id).slice(0, 120).replace(/[^\x20-\x7E]/g, '?'), raison: 'id_dangereux' }); continue; }
      if (nom === 'reclamations' && d.statut !== 'ouverte') { nonRepris.reclamations_resolues = (nonRepris.reclamations_resolues ?? 0) + 1; continue; }
      const deja = parId.get(id);
      const date = (x) => msValide(x.updatedAt) ?? msValide(x.createdAt) ?? 0;
      if (deja) {
        ignores.push({ collection: nom, id, raison: 'doublon_id' });
        if (date(d) < date(deja)) continue;
      }
      parId.set(id, { ...sansSensibles(d), id });
    }
    originaux[nom] = [...parId.values()];
  }

  // Corrections par client (§42) : exclusion avant tout calcul (caisses incluses), soldes plus bas.
  const ouvertureDe = (orig) => {
    const today0 = jourDe(now);
    const caissesSauvees = estObjet(reglagesDoc?.caisses) ? reglagesDoc.caisses : {};
    const depuisSauve = estJour(caissesSauvees.depuis) ? caissesSauvees.depuis : null;
    const lignes = lignesCaisse({
      encaissements: orig.encaissements ?? [], depenses: orig.depenses ?? [], achatsUsd: orig.achatsUsd ?? [],
      operations: orig.operations ?? [], mouvementsCaisse: orig.mouvementsCaisse ?? [],
    }, { depuis: depuisSauve });
    const sd = soldesCaisses(ouvertureDepuisReglages({
      liquideDzd: Number.isSafeInteger(caissesSauvees.liquideDzd) ? caissesSauvees.liquideDzd : 0,
      baridimobDzd: Number.isSafeInteger(caissesSauvees.baridimobDzd) ? caissesSauvees.baridimobDzd : 0,
      usdtCents: Number.isSafeInteger(caissesSauvees.usdtCents) ? caissesSauvees.usdtCents : 0,
    }), lignes);
    return { depuis: today0, liquideDzd: sd.liquide, baridimobDzd: sd.baridimob, usdtCents: sd.usdt };
  };
  const today = jourDe(now);
  const avantCorr = { caisses: ouvertureDe(originaux), soldes: soldesClients(originaux.clients ?? [], originaux.operations ?? [], originaux.ventes ?? [], originaux.encaissements ?? []) };
  let corr = null;
  if (Array.isArray(corrections) && corrections.length) {
    const lignes = apparier(corrections, (originaux.clients ?? []).map((c) => ({ id: c.id, nom: String(c.nom ?? '') })));
    const f = filtrerOriginauxN(originaux, idsExclus(lignes));
    for (const [nom, l] of Object.entries(f.originaux)) originaux[nom] = l;
    ignores.push(...f.ignores);
    corr = { lignes, exclus: f.exclus };
  }
  const ouvertureCaisses = ouvertureDe(originaux);

  // Documents restaurés : marqués « import » (hors caisses, déjà comprises dans l'ouverture) et
  // réattribués au compte qui restaure (les règles l'exigent).
  for (const [nom, docs] of Object.entries(originaux)) {
    collections[nom] = docs.map((d) => {
      const c = { ...d };
      const createdAt = msValide(d.createdAt) ?? CREE_LE_INCONNU;
      Object.assign(c, { createdAt, createdBy: uid, updatedAt: now, updatedBy: uid });
      if (!SANS_SOURCE_N.has(nom)) c.source = 'import';
      if (nom === 'operations') {
        // caisses : seuls les sponsorings pas encore faits sortiront des dollars après la restauration
        const { aConsommer: _a, ...origine } = estObjet(d.ancien) ? d.ancien : {};
        const aFaire = d.statut === 'en_attente' || d.statut === 'probleme';
        if (aFaire || estObjet(d.ancien)) c.ancien = aFaire ? { ...origine, aConsommer: true } : origine;
        // Les règles imposent enregistrePar == compte qui restaure : on garde l'auteur d'origine
        // (et la source d'origine) dans `ancien` pour ne pas perdre la traçabilité.
        const anc = estObjet(c.ancien) ? c.ancien : {};
        if (typeof d.enregistrePar === 'string' && d.enregistrePar !== uid) {
          c.ancien = { ...anc, enregistrePar: anc.enregistrePar ?? d.enregistrePar, source: anc.source ?? d.source ?? null };
        }
        c.enregistrePar = uid;
      }
      return assainir(c);
    });
  }

  let reglages = {};
  if (reglagesDoc) {
    const { id: _i, updatedAt: _u, updatedBy: _b, createdAt: _c, createdBy: _cb, caisses: _ca, ...reste } = reglagesDoc;
    reglages = assainir(reste);
  }

  // Contrôle du cache de solde (information) : écart entre soldeDzd sauvé et recalcul.
  const clients = collections.clients ?? [];
  const recalc = soldesClients(clients, collections.operations ?? [], collections.ventes ?? [], collections.encaissements ?? []);
  if (corr) {
    const totauxAvant = totauxSoldes([...avantCorr.soldes.values()]);
    appliquerSoldes(corr.lignes, {
      docs: new Map(clients.map((c) => [c.id, c])),
      soldeAvant: (id) => avantCorr.soldes.get(id) ?? 0,
      soldeActuel: (id) => recalc.get(id) ?? 0,
      aujourdhui: today,
    });
    for (const l of corr.lignes) if (l.statut === 'appliquee' && l.action !== 'exclure') recalc.set(l.clientId, l.soldeImposeDzd);
    corr.totauxAvant = totauxAvant;
    corr.caissesAvant = { liquideDzd: avantCorr.caisses.liquideDzd, baridimobDzd: avantCorr.caisses.baridimobDzd, usdtCents: avantCorr.caisses.usdtCents };
    corr.caissesApres = { liquideDzd: ouvertureCaisses.liquideDzd, baridimobDzd: ouvertureCaisses.baridimobDzd, usdtCents: ouvertureCaisses.usdtCents };
  }
  const ecartsAnciens = [];
  const totaux = { detteTotaleDzd: 0, avancesTotalesDzd: 0, nbClientsEnDette: 0 };
  for (const c of clients) {
    const r = recalc.get(c.id) ?? 0;
    const stocke = Number.isSafeInteger(c.soldeDzd) ? c.soldeDzd : 0;
    if (Math.abs(stocke - r) > 1) ecartsAnciens.push({ clientId: c.id, nom: String(c.nom ?? ''), unpaid: stocke, recalcule: r });
    if (r > 0) { totaux.detteTotaleDzd += r; totaux.nbClientsEnDette += 1; } else totaux.avancesTotalesDzd += -r;
  }
  if (corr) corr.totauxApres = { ...totaux };
  const aImporter = {};
  for (const [nom, l] of Object.entries(collections)) aImporter[nom] = l.length;
  return {
    collections, reglages, ouvertureCaisses, corr, lots,
    rapport: { lu, aImporter, ignores, avertissements, doublonsClients: [], ecartsAnciens, nonRepris, totaux },
  };
}

// ---------------------------------------------------------------------------
// Point d'entrée
// ---------------------------------------------------------------------------

/**
 * @param {string|Uint8Array} texte  contenu du fichier
 * @param {{nomFichier?: string, now: number, uid: string, importExistant?: boolean, depuis?: string, detteStudio?: boolean}} opts
 *   depuis : départ comptable des caisses (défaut 2027-01-01) ; detteStudio : dette des terminés non soldés antérieurs (défaut non)
 *   corrections : liste lue par corrections.lireCorrections (facultatif, §42) ; nomFichierCorrections : nom affiché
 * @returns {PlanImport}
 */
export function preparerImport(texte, { nomFichier = '', now, uid, importExistant = false, depuis = null, detteStudio = false, corrections = null, nomFichierCorrections = '' } = {}) {
  if (!Number.isSafeInteger(now) || now <= 0) throw new ErreurMetier('requis', { champ: 'now', message: 'Heure de l\'import manquante.' });
  if (typeof uid !== 'string' || uid === '') throw new ErreurMetier('requis', { champ: 'uid', message: 'Compte connecté manquant.' });
  try {
    const { texte: t, obj } = lireTexte(texte);
    const { format, partiel, donnees } = detecterFormat(obj, { texte: t, nomFichier });

    let collections;
    let reglages;
    let ouvertureCaisses;
    let rapportPartiel;
    let studio = null;
    let corr = null;
    let lots = {};

    if (format === 'N') {
      ({ collections, reglages, ouvertureCaisses, rapport: rapportPartiel, corr, lots } = preparerN(donnees, { now, uid, corrections }));
    } else {
      const n = nettoyer(donnees, format);
      let baseUtile = n.base;
      let ignoresCorr = [];
      if (Array.isArray(corrections) && corrections.length) {
        const f = preparerBaseAncienne(n.base, corrections);
        const { lignes, ids } = f;
        baseUtile = f.base;
        ignoresCorr = f.ignores;
        corr = { lignes, exclus: f.exclus, ids, baseAvant: n.base };
      }
      const anciennes = anciennesCaisses(baseUtile);
      ouvertureCaisses = ouvertureDepuisAnciennes(anciennes, now);
      const c = convertir(baseUtile, { now, uid, depuis, detteStudio });
      studio = c.studio;
      collections = {};
      if (corr) {
        // « avant » : même conversion SANS exclusion (seulement si un client est exclu ; sinon les soldes d'avant sont ceux d'ici)
        const c0 = corr.ids.size ? convertir(corr.baseAvant, { now, uid, depuis, detteStudio }) : c;
        const soldes0 = new Map(c0.collections.clients.map((cl) => [cl.id, cl.soldeDzd]));
        corr.totauxAvant = totauxSoldes([...soldes0.values()]);
        const ouv0 = corr.ids.size ? ouvertureDepuisAnciennes(anciennesCaisses(corr.baseAvant), now) : ouvertureCaisses;
        corr.caissesAvant = { liquideDzd: ouv0.liquideDzd, baridimobDzd: ouv0.baridimobDzd, usdtCents: ouv0.usdtCents };
        corr.caissesApres = { liquideDzd: ouvertureCaisses.liquideDzd, baridimobDzd: ouvertureCaisses.baridimobDzd, usdtCents: ouvertureCaisses.usdtCents };
        appliquerSoldes(corr.lignes, {
          docs: new Map(c.collections.clients.map((cl) => [cl.id, cl])),
          soldeAvant: (id) => soldes0.get(id) ?? 0,
          soldeActuel: (id) => c.collections.clients.find((cl) => cl.id === id)?.soldeDzd ?? 0,
          aujourdhui: jourDe(now),
        });
        c.rapport.totaux = totauxSoldes(c.collections.clients.map((cl) => cl.soldeDzd));
        corr.totauxApres = { ...c.rapport.totaux };
      }
      for (const [nom, docs] of Object.entries(c.collections)) collections[nom] = docs.map((d) => assainir(d));
      reglages = assainir(c.reglages);
      rapportPartiel = {
        ...c.rapport,
        lu: n.lu,
        ignores: [...n.ignores, ...ignoresCorr, ...c.rapport.ignores],
        avertissements: [...n.avertissements, ...c.rapport.avertissements],
        nonRepris: n.base.nonRepris,
        anciennesCaisses: { liquideDzd: arrondi(anciennes.liquide) + 0, baridimobDzd: arrondi(anciennes.baridimob) + 0, usdtCents: arrondi(anciennes.usdt * 100) + 0 },
      };
    }

    // la fiche « Dirigeant » créée d'office ne compte pas comme une donnée lue
    const auto = (collections.employes ?? []).some((e) => e.id === 'dirigeant' && e.createdAt === CREE_LE_INCONNU && e.nom === 'Dirigeant') ? 1 : 0;
    const total = [...Object.values(collections), ...Object.values(lots)].reduce((s, l) => s + l.length, 0) - auto;
    if (total === 0) {
      throw new ErreurMetier('import_vide', {
        message: rapportPartiel.ignores.length
          ? `Rien à importer : les ${nombreFr(rapportPartiel.ignores.length)} documents lus ont tous été écartés.`
          : 'Le fichier ne contient aucune donnée à importer.',
      });
    }

    const rapport = {
      format, partiel, fichier: String(nomFichier ?? '').slice(0, 200),
      lu: rapportPartiel.lu,
      aImporter: rapportPartiel.aImporter,
      ignores: rapportPartiel.ignores,
      avertissements: rapportPartiel.avertissements,
      doublonsClients: rapportPartiel.doublonsClients,
      ecartsAnciens: rapportPartiel.ecartsAnciens,
      caisses: { liquideDzd: ouvertureCaisses.liquideDzd, baridimobDzd: ouvertureCaisses.baridimobDzd, usdtCents: ouvertureCaisses.usdtCents },
      nonRepris: rapportPartiel.nonRepris,
      totaux: rapportPartiel.totaux,
    };
    if (rapportPartiel.anciennesCaisses) rapport.anciennesCaisses = rapportPartiel.anciennesCaisses;
    if (rapportPartiel.commandesEnAttente?.nb) rapport.commandesEnAttente = rapportPartiel.commandesEnAttente;
    if (rapportPartiel.studio) rapport.studio = rapportPartiel.studio;
    if (corr) rapport.corrections = rapportCorrections({ ...corr, fichier: nomFichierCorrections });

    return {
      format, partiel, collections, reglages, ouvertureCaisses, rapport, studio, lots,
      // noms et notes saisis dans le fichier de corrections : LOCAUX, jamais dans le rapport enregistré (§42)
      detailsCorrections: corr ? detailsLocaux(corrections) : null,
      // Extension : choix par défaut de « remplacer les caisses » (§10.5) et contexte d'écriture.
      remplacerCaissesParDefaut: !partiel && !importExistant,
      uid, now,
    };
  } catch (e) {
    if (estErreurMetier(e)) throw e;
    throw new ErreurMetier('inconnue', {
      message: 'Erreur inattendue pendant la lecture du fichier. Rien n\'a été importé.',
      cause: String(e?.message ?? e).slice(0, 200),
    });
  }
}

/**
 * Comme preparerImport, mais ne lève jamais : {ok: true, plan} ou {ok: false, erreur: {code, message}}.
 */
export function essayerImport(texte, opts) {
  try {
    return { ok: true, plan: preparerImport(texte, opts) };
  } catch (e) {
    return { ok: false, erreur: { code: estErreurMetier(e) ? e.code : 'inconnue', message: messageErreurImport(e) } };
  }
}

/** Message français lisible pour une erreur de préparation d'import. */
export function messageErreurImport(e) {
  if (estErreurMetier(e) && typeof e.details?.message === 'string') return e.details.message;
  if (estErreurMetier(e)) {
    if (e.code === 'import_format_inconnu') return 'Format de fichier non reconnu.';
    if (e.code === 'import_vide') return 'Le fichier ne contient aucune donnée à importer.';
    if (e.code === 'refuse') return 'Écriture refusée : seul un administrateur peut importer.';
    if (e.code === 'hors_ligne') return 'Pas de connexion : l\'import s\'est arrêté. Relancer l\'import est sans risque.';
  }
  return 'Erreur inattendue. Rien n\'a été importé.';
}

/**
 * Lignes lisibles de l'écran d'aperçu : « 412 clients », « 3 120 sponsorings »…
 * @returns {Array<{cle: string, nombre: number, libelle: string}>}
 */
export function apercu(plan) {
  const l = [];
  const r = plan?.rapport ?? {};
  const noms = [...ORDRE_COLLECTIONS, ...Object.keys(plan?.collections ?? {}).filter((n) => !ORDRE_COLLECTIONS.includes(n))];
  for (const nom of noms) {
    const n = plan?.collections?.[nom]?.length ?? 0;
    if (!n) continue;
    const [s, p] = LIBELLES_COLLECTIONS[nom] ?? [nom, nom];
    l.push({ cle: nom, nombre: n, libelle: `${nombreFr(n)} ${n > 1 ? p : s}` });
  }
  if (plan?.partiel) l.push({ cle: 'partiel', nombre: 0, libelle: 'Fichier partiel : il ne remplace pas une sauvegarde complète' });
  const ign = r.ignores?.length ?? 0;
  if (ign) l.push({ cle: 'ignores', nombre: ign, libelle: `${nombreFr(ign)} élément${ign > 1 ? 's' : ''} écarté${ign > 1 ? 's' : ''}` });
  const av = r.avertissements?.length ?? 0;
  if (av) l.push({ cle: 'avertissements', nombre: av, libelle: `${nombreFr(av)} avertissement${av > 1 ? 's' : ''}` });
  const ec = r.ecartsAnciens?.length ?? 0;
  if (ec) l.push({ cle: 'ecartsAnciens', nombre: ec, libelle: `${nombreFr(ec)} client${ec > 1 ? 's' : ''} avec un écart de dette dans l'ancien CRM (le solde affiché est gardé)` });
  const dc = r.doublonsClients?.length ?? 0;
  if (dc) l.push({ cle: 'doublonsClients', nombre: dc, libelle: `${nombreFr(dc)} doublon${dc > 1 ? 's' : ''} de clients possible${dc > 1 ? 's' : ''} (à vérifier, jamais fusionnés)` });
  if (r.totaux) {
    l.push({ cle: 'detteTotale', nombre: r.totaux.detteTotaleDzd, libelle: `Reste à encaisser : ${dzdFr(r.totaux.detteTotaleDzd)} (${nombreFr(r.totaux.nbClientsEnDette)} clients)` });
    if (r.totaux.avancesTotalesDzd) l.push({ cle: 'avancesTotales', nombre: r.totaux.avancesTotalesDzd, libelle: `Avances clients : ${dzdFr(r.totaux.avancesTotalesDzd)}` });
  }
  if (r.commandesEnAttente) {
    const { nb, dzd } = r.commandesEnAttente;
    l.push({ cle: 'commandesEnAttente', nombre: nb, libelle: `${nombreFr(nb)} commande${nb > 1 ? 's' : ''} « à faire » impayée${nb > 1 ? 's' : ''}, facturée${nb > 1 ? 's' : ''} au lancement (hors dette) : ${dzdFr(dzd)}` });
  }
  if (r.corrections) {
    const nbOk = r.corrections.lignes.filter((x) => x.statut !== 'non_appliquee').length;
    l.push({ cle: 'corrections', nombre: r.corrections.lignes.length, libelle: `${nombreFr(nbOk)} correction${nbOk > 1 ? 's' : ''} appliquée${nbOk > 1 ? 's' : ''} sur ${nombreFr(r.corrections.lignes.length)} (fichier local)` });
  }
  if (r.caisses) {
    l.push({ cle: 'caisses', nombre: 0, libelle: `Caisses : liquide ${dzdFr(r.caisses.liquideDzd)}, BaridiMob ${dzdFr(r.caisses.baridimobDzd)}, USDT ${usdFr(r.caisses.usdtCents)}` });
  }
  return l;
}

function compterPar(liste, cle) {
  const m = new Map();
  for (const x of liste ?? []) m.set(x[cle], (m.get(x[cle]) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
}

const ETAT_CORRECTION = { appliquee: 'appliquée', confirmee: 'confirmée', non_appliquee: 'NON appliquée' };

/**
 * Section « Corrections » du rapport (§42). Par défaut « client n°k » (aucun nom) ; `inclureNoms` ajoute le nom saisi et la
 * note du fichier de corrections (LOCAL : ne jamais publier ce texte).
 */
export function texteCorrections(plan, { inclureNoms = false } = {}) {
  const c = plan?.rapport?.corrections;
  if (!c) return [];
  const det = plan.detailsCorrections ?? [];
  const nb = (st) => c.lignes.filter((l) => l.statut === st).length;
  const out = [`Corrections (fichier local${c.fichier ? ` : ${c.fichier}` : ''}) : ${nombreFr(nb('appliquee'))} appliquée(s), ${nombreFr(nb('confirmee'))} confirmée(s), ${nombreFr(nb('non_appliquee'))} non appliquée(s)`];
  for (const l of c.lignes) {
    const qui = `client n°${l.n}${inclureNoms && det[l.n - 1]?.nom ? ` (${det[l.n - 1].nom})` : ''}`;
    let corps;
    if (l.statut === 'non_appliquee') corps = LIBELLES_RAISONS_CORRECTION[l.raison] ?? l.raison;
    else if (l.action === 'exclure') corps = `ancien solde ${dzdFr(l.ancienSoldeDzd)} → exclu (écart ${dzdFr(l.ecartDzd)})`;
    else corps = `ancien solde ${dzdFr(l.ancienSoldeDzd)} → solde imposé ${dzdFr(l.soldeImposeDzd)} (écart ${dzdFr(l.ecartDzd)})`;
    const note = inclureNoms && det[l.n - 1]?.note ? ` — note : ${det[l.n - 1].note}` : '';
    out.push(`  • ${qui} — ${LIBELLES_ACTIONS_CORRECTION[l.action] ?? l.action} : ${corps} — ${ETAT_CORRECTION[l.statut]}${note}`);
  }
  const e = c.exclus;
  if (e.clients) {
    out.push(`  Exclus par correction : ${nombreFr(e.clients)} client(s), ${nombreFr(e.sponsorings)} sponsoring(s), ${nombreFr(e.paiements)} paiement(s), ${nombreFr(e.ventes)} vente(s), ${nombreFr(e.studio)} rendez-vous / shooting(s) studio, ${nombreFr(e.reclamations)} réclamation(s)`);
  }
  const ta = c.totaux.avant;
  const tp = c.totaux.apres;
  out.push(`  Reste à encaisser : avant ${dzdFr(ta.detteTotaleDzd)} (${nombreFr(ta.nbClientsEnDette)} clients) → après ${dzdFr(tp.detteTotaleDzd)} (${nombreFr(tp.nbClientsEnDette)} clients)`,
    `  Avances clients : avant ${dzdFr(ta.avancesTotalesDzd)} → après ${dzdFr(tp.avancesTotalesDzd)}`);
  const k = c.caisses;
  out.push(`  Caisses reprises : avant liquide ${dzdFr(k.avant.liquideDzd)}, BaridiMob ${dzdFr(k.avant.baridimobDzd)}, USDT ${usdFr(k.avant.usdtCents)} → après liquide ${dzdFr(k.apres.liquideDzd)}, BaridiMob ${dzdFr(k.apres.baridimobDzd)}, USDT ${usdFr(k.apres.usdtCents)}`);
  if (k.ecart.liquideDzd || k.ecart.baridimobDzd || k.ecart.usdtCents) {
    out.push(`  Effet sur les caisses (argent encaissé des clients exclus retiré, pour ne pas le compter) : liquide ${dzdFr(k.ecart.liquideDzd)}, BaridiMob ${dzdFr(k.ecart.baridimobDzd)}, USDT ${usdFr(k.ecart.usdtCents)}`);
  } else out.push('  Aucun effet sur les caisses.');
  return out;
}

/** Rapport complet en texte français (outil de contrôle, écran de rapport). Aucune donnée sensible. */
export function texteRapport(plan, { maxLignes = 20, existantsStudio = {}, inclureNoms = false } = {}) {
  const r = plan.rapport;
  const out = [];
  out.push(`Format : ${r.format} — ${LIBELLES_FORMATS[r.format] ?? ''}${r.partiel ? ' (PARTIEL)' : ''}`);
  if (r.fichier) out.push(`Fichier : ${r.fichier}`);
  out.push('', 'À importer :');
  for (const a of apercu(plan)) out.push(`  • ${a.libelle}`);
  for (const [nom, l] of Object.entries(plan.lots ?? {})) out.push(`  • ${nom} : ${nombreFr(l.length)} (recopiés tels quels)`);
  if (r.ignores?.length) {
    out.push('', 'Écartés (par raison) :');
    for (const [raison, n] of compterPar(r.ignores, 'raison')) out.push(`  • ${nombreFr(n)} — ${LIBELLES_RAISONS[raison] ?? raison}`);
  }
  if (r.avertissements?.length) {
    out.push('', 'Avertissements (par type) :');
    for (const [code, n] of compterPar(r.avertissements, 'code')) out.push(`  • ${nombreFr(n)} — ${LIBELLES_AVERTISSEMENTS[code] ?? code}`);
  }
  if (r.ecartsAnciens?.length) {
    out.push('', `Écarts de dette dans l'ancien CRM (${nombreFr(r.ecartsAnciens.length)}, les plus gros d'abord) :`);
    for (const e of r.ecartsAnciens.slice(0, maxLignes)) {
      out.push(`  • ${e.nom} : affiché ${dzdFr(arrondi(e.unpaid))}, recalculé ${dzdFr(arrondi(e.recalcule))} (écart ${dzdFr(arrondi(e.unpaid - e.recalcule))})`);
    }
  }
  if (r.corrections) out.push('', ...texteCorrections(plan, { inclureNoms }));
  if (r.studio) {
    out.push('', ...texteStudio(plan, evaluerStudio(plan, existantsStudio).categories));
  }
  if (r.nonRepris && Object.keys(r.nonRepris).length) {
    out.push('', 'Non repris (seulement comptés) :');
    // Les demandes de sponsoring en ligne (clientRequests) sont abandonnées : comptées, jamais affichées.
    for (const [k, n] of Object.entries(r.nonRepris)) if (k !== 'clientRequests') out.push(`  • ${k} : ${nombreFr(n)}`);
  }
  return out.join('\n');
}

export { detecterFormat } from './detecter.js';
export { nettoyer, caisseDepuisMoyen } from './nettoyer.js';
export { anciennesCaisses } from './ancien-calcul.js';
export { convertir } from './convertir.js';
export { evaluerStudio, texteStudio, idsALire, DEPART_COMPTABLE_DEFAUT } from './studio.js';
