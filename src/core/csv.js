// Exports CSV pour Excel français (docs/ARCHITECTURE.md §7.18) : UTF-8 avec BOM, séparateur « ; », fin de ligne CRLF.
// Logique pure : aucun DOM, aucune horloge. Les arguments ne sont jamais modifiés.
//
// Sécurité : une cellule TEXTE qui commence par = + - @ (ou par une tabulation / un retour chariot) serait
// interprétée comme une formule par Excel : on la préfixe d'une apostrophe. Les nombres (type number) ne sont
// jamais préfixés : un montant négatif reste un nombre.
import { entier } from './money.js';

export const BOM = '\uFEFF';
export const SEPARATEUR = ';';
export const FIN_DE_LIGNE = '\r\n';

const DEBUT_FORMULE = /^[=+\-@\t\r]/;

/** Une valeur → texte de cellule, protégée contre l'injection de formule, SANS les guillemets de CSV. */
export function texteCellule(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v).replace('.', ',') : '';
  if (typeof v === 'boolean') return v ? 'oui' : 'non';
  const s = String(v);
  return DEBUT_FORMULE.test(s) ? `'${s}` : s;
}

/** Une cellule prête à écrire : texte protégé puis entouré de guillemets si besoin (« ; » « , » « " » ou retour ligne). */
export function echapperCellule(v) {
  const s = texteCellule(v);
  if (typeof v === 'number') return s; // « 255,5 » : la virgule décimale n'a pas besoin de guillemets avec « ; »
  if (/[;,"\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function ligneCsv(cellules) {
  return (Array.isArray(cellules) ? cellules : []).map(echapperCellule).join(SEPARATEUR);
}

/** Fichier complet : BOM + en-têtes + lignes, chaque ligne terminée par CRLF. */
export function genererCsv(entetes, lignes) {
  const toutes = [ligneCsv(entetes), ...(Array.isArray(lignes) ? lignes : []).map(ligneCsv)];
  return BOM + toutes.join(FIN_DE_LIGNE) + FIN_DE_LIGNE;
}

const liste = (v) => (Array.isArray(v) ? v : []);
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const texte = (v) => (typeof v === 'string' ? v : '');
const parDate = (a, b) => cmp(texte(a.date), texte(b.date)) || cmp(texte(a.id), texte(b.id));
const jourDeMs = (ms) => (Number.isSafeInteger(ms) ? new Date(ms + 3_600_000).toISOString().slice(0, 10) : '');

export const ENTETES = {
  clients: ['Nom', 'Téléphone', 'Instagram', 'Type', 'Solde (DA)', 'Dette depuis', 'Plafond (DA)', 'Archivé', 'Notes'],
  encaissements: ['Date', 'Client', 'Caisse', 'Montant (DA)', 'Montant (cents USD)', 'Note'],
  depenses: ['Date', 'Catégorie', 'Libellé', 'Caisse', 'Montant (DA)', 'Montant (cents USD)', 'Note'],
  operations: ['Date', 'Client', 'Offre', 'Plateforme', 'Prix (DA)', 'Budget (cents USD)', 'Taux', 'Durée (jours)',
    'Statut', 'Exécuté par', 'Jour d’exécution', 'Vérifié par', 'Note'],
};

export function lignesClients(clients) {
  return liste(clients).filter(Boolean).slice()
    .sort((a, b) => cmp(texte(a.nomRecherche || a.nom).toLowerCase(), texte(b.nomRecherche || b.nom).toLowerCase()))
    .map((c) => [c.nom, c.telephone, c.instagram, c.studio ? 'studio' : 'normal', entier(c.soldeDzd), c.detteDepuis,
      Number.isSafeInteger(c.creditMaxDzd) ? c.creditMaxDzd : '', c.archive ? 'oui' : 'non', c.notes]);
}

export function lignesEncaissements(encaissements) {
  return liste(encaissements).filter(Boolean).slice().sort(parDate)
    .map((e) => [e.date, e.clientNom, e.caisse, entier(e.montantDzd), entier(e.montantUsdCents), e.note]);
}

export function lignesDepenses(depenses) {
  return liste(depenses).filter(Boolean).slice().sort(parDate)
    .map((d) => [d.date, d.categorie, d.libelle, d.caisse, entier(d.montantDzd), entier(d.montantUsdCents), d.note]);
}

export function lignesOperations(operations) {
  return liste(operations).filter(Boolean).slice()
    .sort((a, b) => cmp(texte(a.date), texte(b.date)) || cmp(texte(a.id), texte(b.id)))
    .map((o) => [o.date, o.clientNom, o.libelle, o.plateforme, entier(o.prixDzd), entier(o.budgetUsdCents),
      typeof o.tauxAchat === 'number' ? o.tauxAchat : '', entier(o.dureeJours), o.statut, o.executePar,
      texte(o.jourExecution) || jourDeMs(o.dateExecution), o.verifiePar, o.note]);
}

/** Les quatre exports : { nom: 'clients', csv } à partir des listes déjà chargées. */
export function csvClients(clients) { return genererCsv(ENTETES.clients, lignesClients(clients)); }
export function csvEncaissements(l) { return genererCsv(ENTETES.encaissements, lignesEncaissements(l)); }
export function csvDepenses(l) { return genererCsv(ENTETES.depenses, lignesDepenses(l)); }
export function csvOperations(l) { return genererCsv(ENTETES.operations, lignesOperations(l)); }
