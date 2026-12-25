// Discussion avec l'assistante (CRM ↔ relais PC ↔ Claude). Logique pure, partagée par l'écran et le relais.
// SÉCURITÉ : le modèle ne reçoit QUE le contexte construit ici, par liste blanche champ par champ. Le navigateur lit avec
// les droits du compte (règles Firestore), le relais re-filtre selon le rôle. Jamais de coût, de marge, de taux d'achat,
// de paie, de performance ni d'écart de caisse : ces champs ne sont dans aucune liste, même pour l'admin.
import { jourDe } from './dates.js';

export const COLLECTION = 'discussions';
export const MAX_QUESTIONS_JOUR = 20;
export const MAX_QUESTION = 500;
export const MAX_CONTEXTE = 20_000;
export const MAX_REPONSE = 4000;
export const ATTENTE_PC_MS = 60_000;          // sans prise en charge après ce délai : « le PC semble éteint »
export const ATTENTE_REPONSE_MS = 5 * 60_000; // pris en charge mais pas de réponse : « plus long que prévu »
export const ROLES_DISCUSSION = ['admin', 'equipe'];

const MAX_CLIENTS = 3;
const MAX_SPONSORS = 10;
const MAX_PAIEMENTS = 10;
const MAX_PAGES = 20;
const MAX_DEBITEURS = 20;

export const idDiscussion = (uid, jour, n) => `${uid}_${jour}_${n}`;

/** Numéro de la prochaine question du jour (1 à 20), ou null si la limite est atteinte. */
export function prochainNumero(discussionsDuJour) {
  const n = Math.max(0, ...(discussionsDuJour ?? []).map((d) => Number(String(d?.id ?? '').split('_').pop()) || 0)) + 1;
  return n <= MAX_QUESTIONS_JOUR ? n : null;
}

const texte = (v, max = 120) => (typeof v === 'string' && v ? v.slice(0, max) : null);
const entier = (v) => (Number.isSafeInteger(v) ? v : null);
const liste = (v, max) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object').slice(0, max) : []);
/** Enlève les champs vides : moins de texte envoyé, rien d'inventé. */
const sansVide = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined && !(Array.isArray(v) && !v.length)));
const jour = (v) => (typeof v === 'string' ? texte(v, 10) : Number.isSafeInteger(v) ? jourDe(v) : null);

// `pageId` = le « numéro » de la page (identité TikTok), visible sur la fiche par l'équipe.
const page = (p) => sansVide({
  plateforme: texte(p.plateforme, 20), nom: texte(p.nom), pageId: texte(p.pageId, 64),
  principale: p.principale === true ? true : null,
});
const paiement = (e) => sansVide({ date: jour(e.date), montantDzd: entier(e.montantDzd), caisse: texte(e.caisse, 20), client: texte(e.clientNom ?? e.client) });
const sponsor = (o) => sansVide({
  libelle: texte(o.libelle), plateforme: texte(o.plateforme, 20), statut: texte(o.statut, 30), date: jour(o.date),
  dureeJours: entier(o.dureeJours), prixDzd: entier(o.prixDzd), campagne: texte(o.campagne),
});
const promesse = (p) => (p && typeof p === 'object' ? sansVide({ date: jour(p.date), montantDzd: entier(p.montantDzd) }) : null);
const client = (c) => sansVide({
  nom: texte(c.nom), telephone: texte(c.telephone, 30), soldeDzd: entier(c.soldeDzd), detteDepuis: jour(c.detteDepuis), promesse: promesse(c.promesse),
  siteWeb: texte(c.siteWeb, 300),
  pages: liste(c.pages, MAX_PAGES).filter((p) => !p.archivee).map(page),
  paiements: liste(c.paiements, MAX_PAIEMENTS).map(paiement),
  sponsors: liste(c.sponsors, MAX_SPONSORS).map(sponsor),
});
const debiteur = (d) => sansVide({ nom: texte(d.nom), soldeDzd: entier(d.soldeDzd), detteDepuis: jour(d.detteDepuis) });

/**
 * Liste blanche. `brut` : {aujourdhui, clients:[{nom, telephone, soldeDzd, detteDepuis, promesse, siteWeb, pages, paiements, sponsors}],
 * clientsPossibles:[noms], compteurs:{sponsorsActifs, sponsorsOuvertsActifs}, mesPaiements:[…], societe:{…}}.
 * `societe` (totaux de l'entreprise) n'est gardé que pour l'admin. Idempotent : filtrer deux fois donne le même résultat.
 */
export function filtrerContexte(brut, role) {
  if (!ROLES_DISCUSSION.includes(role)) return {};
  const b = brut && typeof brut === 'object' ? brut : {};
  const k = b.compteurs ?? {};
  const s = role === 'admin' && b.societe && typeof b.societe === 'object' ? b.societe : null;
  return sansVide({
    aujourdhui: jour(b.aujourdhui),
    clients: liste(b.clients, MAX_CLIENTS).map(client),
    clientsPossibles: (Array.isArray(b.clientsPossibles) ? b.clientsPossibles : []).slice(0, 10).map((n) => texte(n)).filter(Boolean),
    compteurs: sansVide({ sponsorsActifs: entier(k.sponsorsActifs), sponsorsOuvertsActifs: entier(k.sponsorsOuvertsActifs) }),
    mesPaiements: liste(b.mesPaiements, MAX_PAIEMENTS).map(paiement),
    // « Mes paiements » sont cherchés parmi les derniers de la société : la liste peut être incomplète, et c'est dit.
    mesPaiementsPartiels: b.mesPaiementsPartiels === true ? true : null,
    societe: s && sansVide({
      nbClientsEnDette: entier(s.nbClientsEnDette), totalDettesDzd: entier(s.totalDettesDzd),
      plusGrosDebiteurs: liste(s.plusGrosDebiteurs, MAX_DEBITEURS).map(debiteur),
      derniersPaiements: liste(s.derniersPaiements, MAX_PAIEMENTS).map(paiement),
    }),
  });
}

/** Contexte filtré en texte, toujours ≤ MAX_CONTEXTE (les listes les plus longues sont raccourcies, et c'est dit). */
export function serialiserContexte(brut, role) {
  const ctx = filtrerContexte(brut, role);
  let json = JSON.stringify(ctx);
  const listes = () => [
    ...(ctx.clients ?? []).flatMap((c) => [c.paiements, c.sponsors, c.pages]),
    ctx.societe?.plusGrosDebiteurs, ctx.societe?.derniersPaiements, ctx.mesPaiements, ctx.clientsPossibles, ctx.clients,
  ].filter((l) => l?.length);
  while (json.length > MAX_CONTEXTE) {
    const restantes = listes();
    if (!restantes.length) return '{}';
    restantes.reduce((a, l) => (JSON.stringify(l).length > JSON.stringify(a).length ? l : a)).pop();
    ctx.listesRaccourcies = true;
    json = JSON.stringify(ctx);
  }
  return json;
}

/** Ce que l'écran montre pour une question : 'envoyee' | 'pc_eteint' | 'reflexion' | 'lente' | 'repondu' | 'erreur'. */
export function etatAffichage(d, maintenant) {
  if (d.etat === 'repondu' || d.etat === 'erreur') return d.etat;
  if (d.etat === 'en_cours') return maintenant - (d.priseLe ?? d.creeLe) > ATTENTE_REPONSE_MS ? 'lente' : 'reflexion';
  return maintenant - d.creeLe > ATTENTE_PC_MS ? 'pc_eteint' : 'envoyee';
}
