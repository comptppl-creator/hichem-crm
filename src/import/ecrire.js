// Import de l'ancien CRM — écriture dans Firestore (docs/ARCHITECTURE.md §10.7).
// Seul fichier impur de src/import. Lots `writeBatch` de 400 documents, `set` complet :
// relancer l'import garde les mêmes ids (idempotent) et ne touche jamais ce qui a été saisi, modifié ou
// supprimé dans le CRM (relance.js). Ordre : settings, collections (§10.7),
// imports/{id} (rapport tronqué), puis metier.recalculerSoldesClients().
// Les dépendances (src/data) sont chargées à l'appel ; les tests passent un objet `deps` factice.
import { fusionnerReglages } from '../core/constants.js';
import { estJour } from '../core/dates.js';
import { ErreurMetier, estErreurMetier } from '../core/erreurs.js';
import { ORDRE_COLLECTIONS } from './index.js';
import { COLLECTIONS_STUDIO, evaluerStudio, idsALire } from './studio.js';
import { filtrerRelance, lireTraces } from './relance.js';

export const TAILLE_LOT = 400;
export const MAX_LISTE_RAPPORT = 200;
const SEUIL_LECTURE_ENTIERE = 90;

/** Rapport réduit pour imports/{id} : listes tronquées à 200 éléments, nombres totaux conservés. */
export function rapportTronque(rapport) {
  const r = { ...(rapport ?? {}) };
  const totaux = {};
  for (const cle of ['ignores', 'avertissements', 'doublonsClients', 'ecartsAnciens']) {
    const l = Array.isArray(r[cle]) ? r[cle] : [];
    totaux[cle] = l.length;
    r[cle] = l.slice(0, MAX_LISTE_RAPPORT).map((x) => JSON.parse(JSON.stringify(x ?? null, (k, v) => (typeof v === 'string' ? v.slice(0, 200) : v))));
  }
  if (r.studio && Array.isArray(r.studio.chevauchements)) {
    totaux.chevauchements = r.studio.chevauchements.length;
    r.studio = { ...r.studio, chevauchements: r.studio.chevauchements.slice(0, MAX_LISTE_RAPPORT) };
  }
  if (r.corrections && Array.isArray(r.corrections.lignes)) {
    totaux.corrections = r.corrections.lignes.length;
    r.corrections = { ...r.corrections, lignes: r.corrections.lignes.slice(0, MAX_LISTE_RAPPORT) };
  }
  r.totauxListes = totaux;
  return r;
}

/** Document settings/general complet à écrire (les règles exigent taux et caisses). */
export function reglagesAEcrire(existant, plan, remplacerCaisses, { uid, now }) {
  const base = fusionnerReglages(existant ?? {});
  const patch = plan.reglages ?? {};
  const fusion = fusionnerReglages({ ...base, ...patch, primes: patch.primes ?? base.primes });
  const caissesExistantes = existant && existant.caisses && estJour(existant.caisses.depuis) ? existant.caisses : null;
  fusion.caisses = remplacerCaisses || !caissesExistantes ? { ...plan.ouvertureCaisses } : { ...caissesExistantes };
  delete fusion.id;
  delete fusion.createdAt;
  delete fusion.createdBy;
  fusion.updatedAt = now;
  fusion.updatedBy = uid;
  return fusion;
}

async function depsParDefaut() {
  const [S, fb, repo, outils, ids, session] = await Promise.all([
    import('../data/sdk.js'), import('../data/firebase.js'), import('../data/repo.js'),
    import('../data/outils.js'), import('../core/ids.js'), import('../data/session.js'),
  ]);
  const { restaurerLots } = await import('../data/restauration-lots.js');
  let metier = null;
  try { metier = await import('../data/metier.js'); } catch { metier = null; }
  const ref = (col, id) => S.doc(fb.db, col, id);
  return {
    uid: () => session.sessionRequise().uid,
    restaurerLots,
    now: () => Date.now(),
    nouvelId: ids.nouvelId,
    async lireReglages() {
      try {
        const s = await S.getDoc(ref('settings', 'general'));
        return s.exists() ? outils.depuisFirestore(s.data()) : null;
      } catch (e) { throw outils.traduireErreur(e); }
    },
    async ecrireReglages(doc) {
      try { await S.setDoc(ref('settings', 'general'), outils.versFirestore(doc)); } catch (e) { throw outils.traduireErreur(e); }
    },
    async ecrireLot(col, docs, trace = null) {
      try {
        const b = S.writeBatch(fb.db);
        for (const d of docs) {
          const { id, ...champs } = d;
          b.set(ref(col, id), outils.versFirestore(champs));
        }
        if (trace) b.set(ref('imports', trace.id), trace.data);
        await b.commit();
      } catch (e) { throw outils.traduireErreur(e); }
    },
    /**
     * Documents existants d'une collection : Map id → données. Au-delà de quelques lots de 30 ids, la collection est lue
     * en UNE requête (des centaines de requêtes `in` à la suite rendaient un gros import bien trop lent).
     */
    async lireDocs(col, ids) {
      const m = new Map();
      try {
        if (ids.length > SEUIL_LECTURE_ENTIERE) {
          const voulus = new Set(ids);
          const snap = await S.getDocs(S.collection(fb.db, col));
          snap.forEach((x) => { if (voulus.has(x.id)) m.set(x.id, outils.depuisFirestore(x.data())); });
          return m;
        }
        for (let i = 0; i < ids.length; i += 30) {
          const snap = await S.getDocs(S.query(S.collection(fb.db, col), S.where(S.documentId(), 'in', ids.slice(i, i + 30))));
          snap.forEach((x) => m.set(x.id, outils.depuisFirestore(x.data())));
        }
      } catch (e) { throw outils.traduireErreur(e); }
      return m;
    },
    lireImports: () => repo.repos.imports.list(),
    async lirePaiementsOperations(ids) {
      const l = [];
      try {
        if (ids.length > SEUIL_LECTURE_ENTIERE) {
          const voulus = new Set(ids);
          const snap = await S.getDocs(S.collection(fb.db, 'encaissements'));
          snap.forEach((x) => { if (voulus.has(x.data().operationId)) l.push(outils.versDoc(x)); });
          return l;
        }
        for (let i = 0; i < ids.length; i += 30) {
          const snap = await S.getDocs(S.query(S.collection(fb.db, 'encaissements'), S.where('operationId', 'in', ids.slice(i, i + 30))));
          snap.forEach((x) => l.push(outils.versDoc(x)));
        }
      } catch (e) { throw outils.traduireErreur(e); }
      return l;
    },
    creerImport: (data, id) => repo.repos.imports.create(data, { id }),
    majImport: (id, patch) => repo.repos.imports.update(id, patch),
    recalculerSoldesClients: metier && typeof metier.recalculerSoldesClients === 'function'
      ? () => metier.recalculerSoldesClients() : null,
  };
}

/**
 * Lit les documents studio DÉJÀ présents (aucun écrasement : voir studio.evaluerStudio). Sans `lireDocs` (tests
 * anciens), on suppose rien d'existant.
 * @returns {Promise<{[col: string]: Map<string, object>}>}
 */
export async function lireExistantsStudio(plan, d) {
  const out = {};
  if (typeof d.lireDocs !== 'function') return out;
  for (const [col, ids] of Object.entries(idsALire(plan))) if (ids.length) out[col] = await d.lireDocs(col, ids);
  return out;
}

/** Lit l'existant studio avec les dépendances réelles (écran Réglages : aperçu à blanc, lecture seule). */
export async function lireExistantsReels(plan) {
  return lireExistantsStudio(plan, await depsParDefaut());
}

/** Version compacte des compteurs studio, rangée dans imports/{id} (ids de conflit : 50 au plus). */
export function categoriesCompactes(categories) {
  return Object.fromEntries(Object.entries(categories ?? {}).map(([k, c]) => [k, { ...c, conflitsIds: (c.conflitsIds ?? []).slice(0, 50) }]));
}

/** Champ daté que les règles refusent dans un mois clos, par collection. */
const DATE_COMPTABLE = { encaissements: 'date', ventes: 'date', depenses: 'date', achatsUsd: 'date', mouvementsCaisse: 'date', remboursements: 'date', operations: 'jourExecution' };

/**
 * @param {PlanImport} plan  sortie de preparerImport
 * @param {{onProgression?: (fait: number, total: number) => void, remplacerCaisses?: boolean}} [opts]
 * @param {object} [deps]  dépendances (tests) ; par défaut src/data
 * @returns {Promise<{idImport: string, ecrits: number, recalcul: object|null, avertissement: string|null}>}
 */
export async function ecrireImport(plan, { onProgression, remplacerCaisses } = {}, deps = null) {
  if (!plan || typeof plan !== 'object' || !plan.collections || !plan.ouvertureCaisses) {
    throw new ErreurMetier('import_vide', { message: 'Aucun aperçu préparé : relisez le fichier avant d\'importer.' });
  }
  const d = deps ?? await depsParDefaut();
  const uid = typeof d.uid === 'function' ? d.uid() : (plan.uid ?? '');
  const now = typeof d.now === 'function' ? d.now() : Date.now();
  const remplacer = typeof remplacerCaisses === 'boolean' ? remplacerCaisses : (plan.remplacerCaissesParDefaut ?? true);

  // Tout est lu AVANT d'écrire : ce que les imports précédents ont posé, et ce que contient le CRM.
  const traces = lireTraces(typeof d.lireImports === 'function' ? await d.lireImports() : []);
  const existants = {};
  if (typeof d.lireDocs === 'function') {
    const studioIds = idsALire(plan);
    for (const [nom, docs] of Object.entries(plan.collections)) {
      const ids = [...new Set([...docs.map((x) => x.id), ...(studioIds[nom] ?? [])])];
      if (ids.length) existants[nom] = await d.lireDocs(nom, ids);
    }
  }
  // Studio : AUCUN écrasement, on n'écrit que ce qui est absent (index des jours complété).
  const evalStudio = evaluerStudio(plan, existants);
  const aPrevoir = {};
  for (const nom of Object.keys(plan.collections)) {
    if (COLLECTIONS_STUDIO.includes(nom)) aPrevoir[nom] = evalStudio.aEcrire[nom] ?? [];
    else if (nom === 'ventes' || nom === 'encaissements') aPrevoir[nom] = plan.collections[nom].filter((x) => !evalStudio.ignorer[nom].has(x.id));
    else aPrevoir[nom] = plan.collections[nom];
  }
  const opIds = traces.relance ? [...new Set((aPrevoir.encaissements ?? []).filter((x) => x.operationId && !existants.encaissements?.has(x.id)).map((x) => x.operationId))] : [];
  const paiements = opIds.length && typeof d.lirePaiementsOperations === 'function' ? await d.lirePaiementsOperations(opIds) : [];
  const { aEcrire, conserves, retenus } = filtrerRelance({ collections: plan.collections, aEcrire: aPrevoir, existants, traces, paiements });
  const horodatage = plan.now ?? now;
  const noms = [...ORDRE_COLLECTIONS.filter((n) => aEcrire[n]?.length),
    ...Object.keys(aEcrire).filter((n) => !ORDRE_COLLECTIONS.includes(n) && aEcrire[n]?.length)];
  const nLots = Object.values(plan.lots ?? {}).reduce((s, l) => s + l.length, 0);
  const total = 1 + noms.reduce((s, n) => s + aEcrire[n].length, 0) + nLots;
  let fait = 0;
  const progression = () => { if (typeof onProgression === 'function') { try { onProgression(fait, total); } catch { /* affichage */ } } };

  // Mois clos : les règles refuseraient ces écritures APRÈS les clients (dettes sans aucune ligne). On refuse avant tout.
  const verrou = typeof d.lireReglages === 'function' ? String((await d.lireReglages())?.verrouCompta ?? '') : '';
  if (verrou) {
    const closes = Object.entries(DATE_COMPTABLE).reduce((n, [col, champ]) => n + (aEcrire[col] ?? []).filter((x) => typeof x[champ] === 'string' && x[champ] < verrou).length, 0);
    if (closes) {
      throw new ErreurMetier('refuse', { message: `Import impossible : ${closes} écriture(s) du fichier datent d'un mois déjà clôturé (avant le ${verrou.split('-').reverse().join('/')}). Rien n'a été écrit.` });
    }
  }

  const idImport = d.nouvelId('imp');
  const rapport = rapportTronque(plan.rapport);
  await d.creerImport({
    ts: now, uid, fichier: String(plan.rapport?.fichier ?? '').slice(0, 200), format: plan.format,
    partiel: !!plan.partiel, rapport, etat: 'apercu', remplacerCaisses: remplacer, horodatage,
  }, idImport);
  let nTraces = 0;
  let lots = null;
  const trace = (col, ids) => ({ id: `${idImport}_${++nTraces}`, data: { type: 'ids', importId: idImport, col, ids } });

  try {
    const existant = await d.lireReglages();
    // Réglages modifiés dans le CRM : gardés (seules les caisses, si on a demandé à les remplacer).
    const modifies = traces.relance && !!existant && !traces.horodatages.has(existant.updatedAt);
    if (!modifies || remplacer) {
      const doc = reglagesAEcrire(existant, modifies ? { ...plan, reglages: {} } : plan, remplacer, { uid, now: horodatage });
      // des caisses seules remplacées dans des réglages modifiés ne rendent pas le reste « intact »
      if (modifies) doc.updatedAt = now;
      await d.ecrireReglages(doc);
    }
    fait += 1;
    progression();
    for (const nom of noms) {
      const docs = aEcrire[nom];
      for (let i = 0; i < docs.length; i += TAILLE_LOT) {
        const lot = docs.slice(i, i + TAILLE_LOT);
        await d.ecrireLot(nom, lot, nom === 'rdvStudioJours' ? null : trace(nom, lot.map((x) => x.id)));
        fait += lot.length;
        progression();
      }
    }
    // Planning, problèmes, rapports, passations, fiches : créés seulement s'ils sont absents (jamais écrasés).
    if (nLots) {
      lots = await d.restaurerLots({ format: 'hichem-crm', collections: plan.lots });
      fait += nLots;
      progression();
    }
    // Documents laissés tels quels mais présents : notés aussi, pour ne pas les recréer s'ils sont supprimés ensuite.
    for (const [nom, presents] of Object.entries(existants)) {
      if (nom === 'rdvStudioJours') continue;
      const ecrits = new Set((aEcrire[nom] ?? []).map((x) => x.id));
      const ids = [...presents.keys()].filter((id) => !ecrits.has(id) && !traces.dejaImportes[nom]?.has(id));
      for (let i = 0; i < ids.length; i += TAILLE_LOT) {
        const t = trace(nom, ids.slice(i, i + TAILLE_LOT));
        await d.creerImport(t.data, t.id);
      }
    }
  } catch (e) {
    const code = estErreurMetier(e) ? e.code : 'inconnue';
    try { await d.majImport(idImport, { etat: 'erreur', erreur: { code, ecrits: fait, total } }); } catch { /* déjà en erreur */ }
    throw estErreurMetier(e) ? e : new ErreurMetier('inconnue', { message: 'L\'écriture s\'est arrêtée. Relancer l\'import est sans risque.' });
  }

  let recalcul = null;
  let avertissement = null;
  if (typeof d.recalculerSoldesClients === 'function') {
    try { recalcul = await d.recalculerSoldesClients(); } catch (e) {
      avertissement = 'Les données sont importées, mais le recalcul des soldes clients a échoué : lancez-le depuis Réglages.';
      recalcul = { erreur: estErreurMetier(e) ? e.code : 'inconnue' };
    }
  } else {
    avertissement = 'Recalcul des soldes clients indisponible : lancez-le depuis Réglages.';
  }
  const studio = plan.rapport?.studio ? categoriesCompactes(evalStudio.categories) : null;
  const nombre = (o) => Object.values(o).reduce((s, l) => s + l.length, 0);
  const laisses = { conserves: nombre(conserves), retenus: nombre(retenus) };
  const listes = (o) => Object.fromEntries(Object.entries(o).map(([k, l]) => [k, l.slice(0, MAX_LISTE_RAPPORT)]));
  if (lots) fait -= lots.presents + lots.refuses.length; // « écrits » : seulement ce qui a vraiment été créé
  await d.majImport(idImport, { etat: 'termine', ecrits: fait, ...(lots ? { lots: { ...lots, refuses: lots.refuses.slice(0, MAX_LISTE_RAPPORT) } } : {}), recalcul: recalcul ?? null, ...(studio ? { studio } : {}),
    laisses: { ...laisses, idsConserves: listes(conserves), idsRetenus: listes(retenus) } });
  return { idImport, ecrits: fait, lots, recalcul, avertissement, studio, categoriesStudio: evalStudio.categories, conserves, retenus, laisses };
}
