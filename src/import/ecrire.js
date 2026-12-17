// Import de l'ancien CRM — écriture dans Firestore (docs/ARCHITECTURE.md §10.7).
// Seul fichier impur de src/import. Lots `writeBatch` de 400 documents, `set` complet :
// relancer l'import réécrit les mêmes ids (idempotent). Ordre : settings, collections (§10.7),
// imports/{id} (rapport tronqué), puis metier.recalculerSoldesClients().
// Les dépendances (src/data) sont chargées à l'appel ; les tests passent un objet `deps` factice.
import { fusionnerReglages } from '../core/constants.js';
import { estJour } from '../core/dates.js';
import { ErreurMetier, estErreurMetier } from '../core/erreurs.js';
import { ORDRE_COLLECTIONS } from './index.js';

export const TAILLE_LOT = 400;
export const MAX_LISTE_RAPPORT = 200;

/** Rapport réduit pour imports/{id} : listes tronquées à 200 éléments, nombres totaux conservés. */
export function rapportTronque(rapport) {
  const r = { ...(rapport ?? {}) };
  const totaux = {};
  for (const cle of ['ignores', 'avertissements', 'doublonsClients', 'ecartsAnciens']) {
    const l = Array.isArray(r[cle]) ? r[cle] : [];
    totaux[cle] = l.length;
    r[cle] = l.slice(0, MAX_LISTE_RAPPORT).map((x) => JSON.parse(JSON.stringify(x ?? null, (k, v) => (typeof v === 'string' ? v.slice(0, 200) : v))));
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
  let metier = null;
  try { metier = await import('../data/metier.js'); } catch { metier = null; }
  const ref = (col, id) => S.doc(fb.db, col, id);
  return {
    uid: () => session.sessionRequise().uid,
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
    async ecrireLot(col, docs) {
      try {
        const b = S.writeBatch(fb.db);
        for (const d of docs) {
          const { id, ...champs } = d;
          b.set(ref(col, id), outils.versFirestore(champs));
        }
        await b.commit();
      } catch (e) { throw outils.traduireErreur(e); }
    },
    creerImport: (data, id) => repo.repos.imports.create(data, { id }),
    majImport: (id, patch) => repo.repos.imports.update(id, patch),
    recalculerSoldesClients: metier && typeof metier.recalculerSoldesClients === 'function'
      ? () => metier.recalculerSoldesClients() : null,
  };
}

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

  const noms = [...ORDRE_COLLECTIONS.filter((n) => plan.collections[n]?.length),
    ...Object.keys(plan.collections).filter((n) => !ORDRE_COLLECTIONS.includes(n) && plan.collections[n]?.length)];
  const total = 1 + noms.reduce((s, n) => s + plan.collections[n].length, 0);
  let fait = 0;
  const progression = () => { if (typeof onProgression === 'function') { try { onProgression(fait, total); } catch { /* affichage */ } } };

  const idImport = d.nouvelId('imp');
  const rapport = rapportTronque(plan.rapport);
  await d.creerImport({
    ts: now, uid, fichier: String(plan.rapport?.fichier ?? '').slice(0, 200), format: plan.format,
    partiel: !!plan.partiel, rapport, etat: 'apercu', remplacerCaisses: remplacer,
  }, idImport);

  try {
    const existant = await d.lireReglages();
    await d.ecrireReglages(reglagesAEcrire(existant, plan, remplacer, { uid, now }));
    fait += 1;
    progression();
    for (const nom of noms) {
      const docs = plan.collections[nom];
      for (let i = 0; i < docs.length; i += TAILLE_LOT) {
        const lot = docs.slice(i, i + TAILLE_LOT);
        await d.ecrireLot(nom, lot);
        fait += lot.length;
        progression();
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
  await d.majImport(idImport, { etat: 'termine', ecrits: fait, recalcul: recalcul ?? null });
  return { idImport, ecrits: fait, recalcul, avertissement };
}
