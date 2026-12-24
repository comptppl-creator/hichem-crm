// Relance / import delta (pur) : ce qui a été saisi ou modifié dans le CRM n'est JAMAIS touché.
//  - « intact » = le document porte encore le `updatedAt` posé par un import (imports/{id}.horodatage) : lui seul est réécrit ;
//  - un id déjà passé par un import (imports/{id} de type 'ids') et absent de la base a été supprimé : il ne revient pas ;
//  - on ne recrée pas non plus l'argent qui doublerait une saisie du CRM, ni les lignes d'un client supprimé.
import { PREFIXE_RDV, PREFIXE_SHOOTING } from './studio.js';

const STUDIO = ['rdvStudio', 'shootingsStudio', 'studioReglages', 'rdvStudioJours'];

/** Ce que les imports précédents ont laissé comme traces (tous les documents de la collection imports). */
export function lireTraces(imports) {
  const horodatages = new Set();
  const dejaImportes = {};
  let coupure = null; // import terminé par l'ancienne version (sans trace) : voir `ancienAbsent`
  for (const i of imports ?? []) {
    if (i.type === 'ids') {
      const s = (dejaImportes[i.col] ??= new Set());
      for (const id of i.ids ?? []) s.add(id);
    } else if (Number.isSafeInteger(i.horodatage)) horodatages.add(i.horodatage);
    else if (i.etat === 'termine' && Number.isSafeInteger(i.ts)) coupure = Math.max(coupure ?? 0, i.ts);
  }
  return { horodatages, dejaImportes, coupure, relance: horodatages.size > 0 || coupure !== null };
}

/** Parent studio d'une vente / d'un versement (`ven_<id>_…`, `enc_<id>_…`) présent dans le plan. */
function parentsStudio(collections) {
  const m = new Map();
  for (const [col, prefixe] of [['rdvStudio', PREFIXE_RDV], ['shootingsStudio', PREFIXE_SHOOTING]]) {
    for (const d of collections[col] ?? []) {
      const source = d.id.slice(prefixe.length);
      const ventes = (d.versements ?? []).map((v) => v.encaissementId);
      for (const id of [...ventes, d.venteId]) if (id) m.set(id, { col, id: d.id, source });
      m.set(`ven_${source}_reste`, { col, id: d.id, source });
    }
  }
  return m;
}

/**
 * @param {object} collections  documents du plan
 * @param {object} aEcrire      ce que l'import écrirait (studio déjà filtré : jamais d'écrasement)
 * @param {{[col: string]: Map<string, object>}} existants  documents présents dans le CRM
 * @param {ReturnType<typeof lireTraces>} traces
 * @param {object[]} paiements  encaissements du CRM rattachés aux opérations du plan
 * @returns {{aEcrire: object, conserves: object, retenus: object}}
 *   conserves : modifiés ou supprimés dans le CRM ; retenus : nouveaux, mais liés à une saisie du CRM (à vérifier à la main).
 */
export function filtrerRelance({ collections, aEcrire, existants, traces, paiements = [] }) {
  const { horodatages, dejaImportes, coupure } = traces;
  const ex = (col, id) => existants[col]?.get(id) ?? null;
  const intact = (d) => horodatages.has(d.updatedAt);
  const ancienAbsent = (d) => coupure !== null && d.createdAt <= coupure;
  const supprime = (col, d) => !ex(col, d.id) && (!!dejaImportes[col]?.has(d.id) || ancienAbsent(d));

  const conserves = {};
  const retenus = {};
  const noter = (liste, col, id) => (liste[col] ??= []).push(id);
  const clientsSupprimes = new Set((collections.clients ?? []).filter((d) => supprime('clients', d)).map((d) => d.id));
  const opsAbsentes = new Set();
  const parents = parentsStudio(collections);
  const paiementsOp = new Map();
  for (const p of paiements) paiementsOp.set(p.operationId, [...(paiementsOp.get(p.operationId) ?? []), p.id]);

  const doublerait = (col, d) => {
    if (col !== 'clients' && clientsSupprimes.has(d.clientId)) return true;
    if (col === 'encaissements' && d.operationId) {
      if (opsAbsentes.has(d.operationId)) return true;
      if ((paiementsOp.get(d.operationId) ?? []).some((id) => id !== d.id)) return true;
    }
    const p = col === 'ventes' || col === 'encaissements' ? parents.get(d.id) : null;
    if (!p) return false;
    const fiche = ex(p.col, p.id);
    if (!fiche) return supprime(p.col, { ...d, id: p.id });
    if (intact(fiche)) return false;
    // la fiche modifiée dans le CRM porte-t-elle déjà un versement / une vente saisis là-bas ?
    if (col === 'encaissements') return (fiche.versements ?? []).some((v) => !String(v.encaissementId).startsWith(`enc_${p.source}_`));
    return !!fiche.venteId && !fiche.venteId.startsWith(`ven_${p.source}_`);
  };

  const sortie = {};
  for (const [col, docs] of Object.entries(aEcrire)) {
    if (col === 'rdvStudioJours') continue;
    sortie[col] = [];
    for (const d of docs) {
      const e = ex(col, d.id);
      if (e && !STUDIO.includes(col)) {
        if (intact(e)) sortie[col].push({ ...d, createdAt: e.createdAt ?? d.createdAt, createdBy: e.createdBy ?? d.createdBy });
        else noter(conserves, col, d.id);
      } else if (supprime(col, d)) {
        noter(conserves, col, d.id);
        if (col === 'operations') opsAbsentes.add(d.id);
      } else if (doublerait(col, d)) {
        noter(retenus, col, d.id);
        if (col === 'operations') opsAbsentes.add(d.id);
      } else sortie[col].push(d);
    }
  }
  // Index des jours : seulement les créneaux des rendez-vous créés maintenant ou restés intacts.
  if (aEcrire.rdvStudioJours) {
    const permis = new Set((sortie.rdvStudio ?? []).map((d) => d.id));
    for (const [id, e] of existants.rdvStudio ?? []) if (intact(e)) permis.add(id);
    sortie.rdvStudioJours = [];
    for (const d of aEcrire.rdvStudioJours) {
      const deja = ex('rdvStudioJours', d.id)?.creneaux ?? {};
      const creneaux = Object.fromEntries(Object.entries(d.creneaux).filter(([id]) => id in deja || permis.has(id)));
      if (Object.keys(creneaux).some((id) => !(id in deja))) sortie.rdvStudioJours.push({ ...d, creneaux });
    }
  }
  return { aEcrire: sortie, conserves, retenus };
}
