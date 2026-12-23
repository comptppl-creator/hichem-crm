// =============================================================================
// src/core/mon-tableau.js — « Mon tableau du jour » (lot 27, docs/ARCHITECTURE.md §24, décision D30).
// Logique pure : à partir des données DÉJÀ lues par l'accueil (opérations actives, clients) et des alertes actives
// déjà bornées, liste ce que l'employé connecté doit regarder aujourd'hui. Aucun accès réseau, aucune écriture,
// aucune donnée de paie ou de RH.
//
// tableauDuJour({today, membre, uid, estAdmin, operations, clients, alertes, reglages})
//   → { groupes: Array<{type, total, lignes}>, total }
//   Groupes (ordre fixe, un groupe vide est omis) :
//     'fins'     sponsors lancés/vérifiés dont le dernier jour est aujourd'hui ou dans ≤ JOURS_AVANT_FIN jours ;
//     'relances' clients à relancer (core/debts.clientsARelancer) — visibles de tous, dette la plus lourde d'abord ;
//     'liens'    sponsors actifs Meta/TikTok dont le lien de campagne n'est pas « confirme » ;
//     'rappels'  alertes actives de catégorie « rappel » qui visent l'employé (lien employé) ou qu'il a créées.
//   Ligne : { id, type, ref:{col,id}, vars, lien (#/…), client? (groupe 'relances'), niveau? }.
//   Un employé ne voit que les sponsors dont executePar = son membre (sans membre lié : aucun) ; l'admin voit tout.
// =============================================================================
import { DEFAUTS_REGLAGES } from './constants.js';
import { ajouterJours } from './dates.js';
import { campagne } from './operations.js';
import { clientsARelancer } from './debts.js';
import { estActive, statutNormalise } from './alertes.js';

export const TAILLE_LISTE = 7;
export const JOURS_AVANT_FIN = 2;
const STATUTS_EN_COURS = ['lance', 'verifie'];
const STATUTS_ACTIFS_OP = ['en_attente', 'lance', 'verifie'];
const PLATEFORMES_LIEN = ['meta', 'tiktok'];
const RANG_NIVEAU = { urgent: 0, attention: 1, info: 2 };

const liste = (v) => (Array.isArray(v) ? v.filter(Boolean) : []);
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const lienClient = (id) => (id ? `#/clients/${encodeURIComponent(id)}` : null);

export function tableauDuJour({ today, membre = null, uid = null, estAdmin = false, operations, clients, alertes, reglages } = {}) {
  const ecart = Number.isFinite(reglages?.relanceEcartJours) ? reglages.relanceEcartJours : DEFAUTS_REGLAGES.relanceEcartJours;
  const mesOps = liste(operations).filter((o) => estAdmin || (membre && o.executePar === membre));
  const groupes = [];
  const ajouter = (type, lignes) => { if (lignes.length > 0) groupes.push({ type, total: lignes.length, lignes }); };
  const ligneOp = (type, o, vars = {}) => ({
    id: `${type}:${o.id}`, type, ref: { col: 'operations', id: o.id },
    vars: { client: o.clientNom ?? '', libelle: o.libelle ?? '', ...vars }, lien: lienClient(o.clientId),
  });

  // 1 — sponsors qui se terminent
  const limite = typeof today === 'string' ? ajouterJours(today, JOURS_AVANT_FIN) : null;
  const fins = [];
  for (const o of mesOps) {
    if (!STATUTS_EN_COURS.includes(o.statut) || !limite) continue;
    const c = campagne(o, today);
    if (!c || c.etat !== 'en_cours' || c.dernierJour > limite) continue;
    fins.push({ o, c });
  }
  fins.sort((a, b) => cmp(a.c.dernierJour, b.c.dernierJour) || cmp(String(a.o.id), String(b.o.id)));
  ajouter('fins', fins.map(({ o, c }) => ligneOp('fins', o, { dernierJour: c.dernierJour, joursRestants: c.joursRestants })));

  // 2 — clients à relancer (tout le monde : ce sont des clients, pas des données personnelles)
  ajouter('relances', clientsARelancer(liste(clients), today, ecart).map((x) => ({
    id: `relances:${x.client.id}`, type: 'relances', ref: { col: 'clients', id: x.client.id }, client: x.client,
    vars: { client: x.client.nom ?? '', soldeDzd: x.soldeDzd, jours: x.jours ?? 0 }, lien: lienClient(x.client.id),
  })));

  // 3 — liens de campagne à confirmer
  const liens = mesOps.filter((o) => STATUTS_ACTIFS_OP.includes(o.statut)
    && (PLATEFORMES_LIEN.includes(o.plateforme) || PLATEFORMES_LIEN.includes(o.lienPlateforme)) && o.statutLien !== 'confirme')
    .sort((a, b) => cmp(String(a.date ?? ''), String(b.date ?? '')) || cmp(String(a.id), String(b.id)));
  ajouter('liens', liens.map((o) => ligneOp('liens', o, { plateforme: PLATEFORMES_LIEN.includes(o.plateforme) ? o.plateforme : o.lienPlateforme })));

  // 4 — rappels actifs qui me concernent
  const rappels = liste(alertes).filter((a) => a.categorie === 'rappel' && estActive(a)
    && (estAdmin || a.visibilite !== 'admin')
    && (estAdmin || (membre && a.lien?.type === 'employe' && a.lien.id === membre) || (uid && a.createdBy === uid)))
    .sort((a, b) => (RANG_NIVEAU[a.niveau] ?? 3) - (RANG_NIVEAU[b.niveau] ?? 3) || cmp(String(a.date ?? ''), String(b.date ?? '')) || cmp(String(a.id), String(b.id)));
  ajouter('rappels', rappels.map((a) => ({
    id: `rappels:${a.id}`, type: 'rappels', ref: { col: 'alertes', id: a.id }, niveau: a.niveau ?? 'info',
    vars: { titre: a.titre ?? '', statut: statutNormalise(a.statut) },
    lien: a.lien?.type === 'client' ? lienClient(a.lien.id) : '#/alertes',
  })));

  return { groupes, total: groupes.reduce((n, g) => n + g.total, 0) };
}
