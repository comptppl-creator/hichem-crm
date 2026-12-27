// Historique des sponsorings : tri, filtres et totaux (logique pure, lecture seule).
// Le « payé » n'existe pas par sponsoring (la dette est un solde par client, D9) : on montre le reste dû du client
// et, en total, l'argent encaissé sur la période par les clients de la liste.
import { entier } from './money.js';
import { ajouterJours, moisDe } from './dates.js';
import { normaliser } from './text.js';
import { texteRechercheSponsor } from './campagne-nom.js';
import { predicatPage } from './par-page.js';

export const PERIODES_HISTORIQUE = Object.freeze(['mois', '30j', '90j', 'tout']);
/** Garde-fou de lecture : jamais plus de ce nombre de sponsorings lus d'un coup. */
export const LIMITE_LECTURE = 500;

/** Premier jour inclus de la période ('AAAA-MM-JJ'), null pour « tout ». Inconnu → mois en cours. */
export function debutPeriode(periode, aujourdhui) {
  if (periode === 'tout') return null;
  if (periode === '30j') return ajouterJours(aujourdhui, -30);
  if (periode === '90j') return ajouterJours(aujourdhui, -90);
  return `${moisDe(aujourdhui)}-01`;
}

export function trierHistorique(operations) {
  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  return [...(operations ?? [])].filter(Boolean).sort((a, b) =>
    cmp(String(b.date ?? ''), String(a.date ?? '')) || entier(b.createdAt) - entier(a.createdAt) || cmp(String(b.id ?? ''), String(a.id ?? '')));
}

/**
 * Filtres (tous facultatifs) : recherche (nom du client ou de la campagne), statut, plateforme, executant, dette ('avec' | 'sans' :
 * le client doit / ne doit rien aujourd'hui), du/au ('AAAA-MM-JJ'). D47 : `clientId` (un seul client) et `page` (clé de page,
 * « sans page » ou « pages archivées » du client choisi ; sans effet si aucun client n'est choisi). Résultat trié du plus récent
 * au plus ancien.
 */
export function filtrerHistorique(operations, clients, { recherche = '', statut = '', plateforme = '', executant = '', dette = '', du = null, au = null, clientId = '', page = '' } = {}) {
  const parId = new Map((clients ?? []).filter(Boolean).map((c) => [c.id, c]));
  const choisi = clientId ? parId.get(clientId) ?? { id: clientId } : null;
  const surPage = choisi && page ? predicatPage(choisi, page) : null;
  const mots = normaliser(recherche).split(' ').filter(Boolean);
  const l = trierHistorique(operations).filter((o) => {
    const c = parId.get(o.clientId);
    if (clientId && o.clientId !== clientId) return false;
    if (surPage && !surPage(o)) return false;
    if (mots.length) {
      const nom = texteRechercheSponsor(o, c);        // client + nom enregistré + nom de la campagne (D44)
      if (!mots.every((m) => nom.includes(m))) return false;
    }
    if (statut && o.statut !== statut) return false;
    if (plateforme && o.plateforme !== plateforme) return false;
    if (executant && o.executePar !== executant) return false;
    if (dette) {
      const doit = entier(c?.soldeDzd) > 0;
      if (dette === 'avec' ? !doit : doit) return false;
    }
    if (du && String(o.date ?? '') < du) return false;
    if (au && String(o.date ?? '') > au) return false;
    return true;
  });
  return l;
}

/**
 * Sponsors OUVERTS à montrer dans l'historique (lecture seule) : vivants seulement (un clôturé y figure déjà par son
 * opération récapitulative). Période : encore en cours à un moment de la période, même lancé avant. Mêmes filtres que les
 * sponsorings ; statut : en cours = « lancé », arrêté = « terminé ». Ils n'entrent jamais dans les totaux.
 */
export function lignesOuvertes(sponsors, clients, filtres = {}) {
  const lignes = (sponsors ?? []).filter((s) => s && (s.statut === 'actif' || s.statut === 'arrete'))
    .filter((s) => !filtres.du || !s.fin || String(s.fin) >= filtres.du)
    .map((s) => ({ ...s, type: 'ouvert', so: s, date: s.debut, statut: s.statut === 'actif' ? 'lance' : 'termine' }));
  return filtrerHistorique(lignes, clients, { ...filtres, du: null, au: null });
}

/** Totaux de l'ensemble filtré (pas seulement des lignes visibles). Les sponsorings en problème ne comptent pas dans le CA. */
export function totauxHistorique(operations, encaissements = []) {
  const ops = (operations ?? []).filter(Boolean);
  const clientsListe = new Set(ops.map((o) => o.clientId));
  let caDzd = 0; let problemes = 0;
  for (const o of ops) { if (o.statut === 'probleme') problemes += 1; else caDzd += entier(o.prixDzd); }
  let encaisseDzd = 0;
  for (const e of encaissements ?? []) if (e && clientsListe.has(e.clientId)) encaisseDzd += entier(e.montantDzd);
  return { nombre: ops.length, caDzd, problemes, encaisseDzd };
}

/**
 * Clients retenus par les filtres « recherche » (nom) et « dette » ('avec' | 'sans'), pour filtrer la requête
 * (`clientId in …`). null quand aucun de ces deux filtres n'est actif (tous les clients).
 */
export function clientsFiltres(clients, { recherche = '', dette = '', clientId = '' } = {}) {
  if (clientId) return [clientId];                  // D47 : un client choisi = ce client seulement
  const mots = normaliser(recherche).split(' ').filter(Boolean);
  if (!mots.length && !dette) return null;
  return (clients ?? []).filter(Boolean).filter((c) => {
    if (mots.length) {
      const nom = normaliser(`${c.nomRecherche ?? ''} ${c.nom ?? ''}`);
      if (!mots.every((m) => nom.includes(m))) return false;
    }
    if (dette) {
      const doit = entier(c.soldeDzd) > 0;
      if (dette === 'avec' ? !doit : doit) return false;
    }
    return true;
  }).map((c) => c.id);
}
