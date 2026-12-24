// Fin de service et passation 16h-16h30 (docs/ARCHITECTURE.md §7.13).
import { DEFAUTS_REGLAGES } from './constants.js';
import { entier } from './money.js';
import { heureDe } from './dates.js';
import { ecartComptage } from './ledger.js';

/** 'faite' si le rapport existe ; sinon selon l'heure d'Alger par rapport à la fenêtre [debut, fin[. */
export function etatPassation(now, fenetre, aRapport) {
  if (aRapport) return 'faite';
  const debut = fenetre?.debut ?? DEFAUTS_REGLAGES.passation.debut;
  const fin = fenetre?.fin ?? DEFAUTS_REGLAGES.passation.fin;
  const h = heureDe(now);
  if (h < debut) return 'avant';
  if (h < fin) return 'maintenant';
  return 'en_retard';
}

export function idService(jour, membre) {
  return `${jour}_${membre}`;
}

const compte = (v) => (Number.isSafeInteger(v) ? v : null);
const texte = (v) => (typeof v === 'string' ? v : '');
const heureOuNull = (v) => (typeof v === 'string' && v !== '' ? v : null);

/** Construit le document `services/{jour}_{membre}` (sans id). */
export function preparerRapport({ jour, membre, uid, now, operations = [], soldesTheoriques, caisseComptee,
  compteRendu, problemes, passation, debut = null, fin = null, rendusClients = null } = {}) {
  const ops = (operations ?? []).filter(Boolean);
  const nbLances = ops.filter((o) => o.executePar === membre && o.jourExecution === jour
    && o.statut !== 'en_attente').length;
  const enAttenteFin = ops.filter((o) => o.statut === 'en_attente' && typeof o.id === 'string')
    .map((o) => o.id).sort();

  // à l'aveugle : sans soldes fournis, ni théorique ni écart ne sont enregistrés
  const theorique = {
    liquideDzd: soldesTheoriques ? entier(soldesTheoriques.liquide) : null,
    baridimobDzd: soldesTheoriques ? entier(soldesTheoriques.baridimob) : null,
  };
  const comptee = {
    liquideDzd: compte(caisseComptee?.liquideDzd),
    baridimobDzd: compte(caisseComptee?.baridimobDzd),
  };
  const ecart = {
    liquideDzd: soldesTheoriques ? ecartComptage(theorique.liquideDzd, comptee.liquideDzd).ecart : null,
    baridimobDzd: soldesTheoriques ? ecartComptage(theorique.baridimobDzd, comptee.baridimobDzd).ecart : null,
  };
  const versMembre = passation?.versMembre ?? null;
  return {
    jour,
    membre,
    uid,
    debut: heureOuNull(debut),
    fin: heureOuNull(fin),
    compteRendu: texte(compteRendu),
    nbLances,
    enAttenteFin,
    nbEnAttenteFin: enAttenteFin.length,
    problemes: texte(problemes),
    caisseComptee: comptee,
    caisseTheorique: theorique,
    ecart,
    ecartTraite: false,
    compteLe: now,
    // D61 : argent rendu aux clients par CE compte ce jour-là (déjà déduit du théorique des caisses) ; champ facultatif
    ...(rendusClients && rendusClients.nb > 0 ? { rendusClients: {
      nb: entier(rendusClients.nb), totalDzd: entier(rendusClients.totalDzd),
      liquideDzd: entier(rendusClients.liquideDzd), baridimobDzd: entier(rendusClients.baridimobDzd) } } : {}),
    passation: {
      versMembre,
      faiteLe: Number.isSafeInteger(passation?.faiteLe) ? passation.faiteLe : (versMembre ? now : null),
      notes: texte(passation?.notes),
      confirmeeLe: null,
      confirmeeParUid: null,
    },
    source: 'app',
    createdAt: now,
    createdBy: uid,
    updatedAt: now,
    updatedBy: uid,
  };
}
