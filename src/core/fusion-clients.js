// =============================================================================
// src/core/fusion-clients.js — « Fusion de doublons clients » NON DESTRUCTIVE (D59). Logique pure, sans réseau.
//
// Principe : fusionner A dans B ne supprime ni ne réécrit RIEN. Le client A est ARCHIVÉ avec `fusionneDans: idB` et `fusionneLe`
// (champs facultatifs de clients/{id}) ; ses opérations, encaissements, ventes, relances gardent `clientId: idA`. Le solde et
// l'historique de B affichent ceux de A grâce au RÉSOLVEUR D'ALIAS (`resoudreClientId`, chaînes A→B→C suivies, cycles ignorés).
// Les caches `soldeDzd` stockés ne changent jamais : seul l'AFFICHAGE (appliquerFusions) additionne ; la somme des soldes de tous
// les clients reste identique à l'unité près (invariant testé). « Défusionner » retire l'alias (A redevient actif, rien à recalculer).
// Argent : entiers (DA). Aucun montant USD.
// =============================================================================
import { creerFlux, enchainerFlux, fusionnerFlux } from './pagination-curseur.js';
import { normaliser, telKey } from './text.js';
import { entier } from './money.js';
import { estJour } from './dates.js';
import { soldesClients } from './debts.js';

export const MAX_CHAINE = 10;
export const CHAMPS_FUSION = ['archive', 'fusionneDans', 'fusionneLe'];

const liste = (v) => (Array.isArray(v) ? v : []);
const idValide = (v) => typeof v === 'string' && v.length > 0 && v.length <= 128;

// -- Résolveur d'alias --------------------------------------------------------------------------------------------------
/**
 * Table alias : Map idSource → idFinal (suit les chaînes A→B→C jusqu'à MAX_CHAINE). Un cycle (A→B→A), une auto-référence ou une
 * chaîne trop longue n'ajoute AUCUN alias pour les clients concernés (ils restent des clients ordinaires : rien ne disparaît).
 */
export function construireAliases(clients) {
  const direct = new Map();
  for (const c of liste(clients)) {
    if (c && idValide(c.id) && idValide(c.fusionneDans) && c.fusionneDans !== c.id) direct.set(c.id, c.fusionneDans);
  }
  const alias = new Map();
  for (const [id] of direct) {
    const vus = new Set([id]);
    let cur = direct.get(id);
    let ok = false;
    for (let n = 0; n < MAX_CHAINE; n += 1) {
      if (vus.has(cur)) break;                              // cycle
      vus.add(cur);
      if (!direct.has(cur)) { ok = true; break; }           // `cur` n'est pas fusionné : c'est la cible finale
      cur = direct.get(cur);
    }
    if (ok) alias.set(id, cur);
  }
  return alias;
}
const enAliases = (x) => (x instanceof Map ? x : construireAliases(x));

/** Identifiant « réel » d'un client : la cible finale s'il a été fusionné, sinon lui-même. `aliases` = Map ou liste de clients. */
export function resoudreClientId(id, aliases) {
  if (!idValide(id)) return id;
  return enAliases(aliases).get(id) ?? id;
}

/** Identifiants fusionnés (directement ou en chaîne) dans `id`, ordre stable. */
export function sourcesDe(id, aliases) {
  const r = [];
  for (const [src, cible] of enAliases(aliases)) if (cible === id) r.push(src);
  return r.sort();
}

/** Copie des lignes (opérations, encaissements, relances…) avec `clientId` résolu ; `clientIdOrigine` garde l'ancien si changé. */
export function rattacher(lignes, aliases) {
  const a = enAliases(aliases);
  return liste(lignes).map((l) => {
    if (!l || !a.has(l.clientId)) return l;
    return { ...l, clientId: a.get(l.clientId), clientIdOrigine: l.clientId };
  });
}

/**
 * Données complètes de la fiche PRINCIPALE (reçu, relevé) : ses documents et ceux de ses clients fusionnés, rattachés à elle
 * (`clientId` réécrit en mémoire seulement), ouvertures additionnées. `fiches` = [fiche de la cible, …fiches des sources] ;
 * `remboursements` = ceux de la cible et des sources.
 */
export function ficheUnifiee(client, sources, fiches, remboursements = []) {
  const alias = new Map(liste(sources).map((c) => [c.id, client.id]));
  const reunir = (col) => rattacher(liste(fiches).flatMap((f) => liste(f?.[col])), alias);
  return {
    client: { ...client, soldeOuvertureDzd: [client, ...liste(sources)].reduce((t, c) => t + entier(c.soldeOuvertureDzd), 0) },
    operations: reunir('operations'), ventes: reunir('ventes'), encaissements: reunir('encaissements'),
    lignesOuvertes: reunir('lignesOuvertes'), remboursements: rattacher(remboursements, alias),
    sponsorsOuverts: reunir('sponsorsOuverts'), lignesSo: reunir('lignesSo'),        // onglet « Par page »
  };
}

/**
 * La fiche FINALE d'un client et toutes les fiches fusionnées en elle, lues à la demande (jamais toute la base) :
 * `lire(id)` → fiche ou null ; `lireSources(ids)` → fiches dont `fusionneDans` est l'un de ces ids. Mêmes règles que
 * construireAliases (chaînes jusqu'à MAX_CHAINE ; cycle, cible absente : le client reste ordinaire).
 * → {cible, sources} ; appliquerFusions([cible, ...sources]) donne le solde affiché.
 */
export async function familleFusion(client, lire, lireSources) {
  const chaine = new Map([[client.id, client]]);
  let cur = client;
  for (let n = 0; n < MAX_CHAINE && idValide(cur.fusionneDans) && !chaine.has(cur.fusionneDans); n += 1) {
    const suivant = await lire(cur.fusionneDans);
    if (!suivant) break;
    chaine.set(suivant.id, suivant);
    cur = suivant;
  }
  const cible = chaine.get(resoudreClientId(client.id, [...chaine.values()])) ?? client;
  const lus = new Map([[cible.id, cible]]);
  let niveau = [cible.id];
  for (let n = 0; n < MAX_CHAINE && niveau.length; n += 1) {
    const nouveaux = (await lireSources(niveau)).filter((c) => c && !lus.has(c.id));
    for (const c of nouveaux) lus.set(c.id, c);
    niveau = nouveaux.map((c) => c.id);
  }
  const alias = construireAliases([...lus.values()]);
  return { cible, sources: [...lus.values()].filter((c) => alias.get(c.id) === cible.id) };
}

// -- Soldes -------------------------------------------------------------------------------------------------------------
/**
 * Soldes AVEC fusion : Map idClient → solde (entier). Calcul brut par `soldesClients` (comme avant), puis le solde de chaque client
 * fusionné est ajouté à sa cible FINALE et mis à 0 chez lui. Σ des soldes = Σ du calcul brut, exactement.
 * Un alias dont la cible est absente de `clients` est ignoré (le solde reste chez la source : rien ne se perd).
 */
export function soldesAvecFusion(clients, operations, ventes, encaissements, lignesOuvertes = [], remboursements = []) {
  const brut = soldesClients(clients, operations, ventes, encaissements, lignesOuvertes, remboursements);
  return replierSoldes(brut, clients);
}

/** Replie une Map de soldes bruts selon les fusions (voir soldesAvecFusion). */
export function replierSoldes(brut, clients) {
  const presents = new Set(liste(clients).filter(Boolean).map((c) => c.id));
  const alias = construireAliases(clients);
  const sortie = new Map(brut);
  for (const [src, cible] of alias) {
    if (!presents.has(cible) || !sortie.has(src)) continue;
    sortie.set(cible, (sortie.get(cible) ?? 0) + (sortie.get(src) ?? 0));
    sortie.set(src, 0);
  }
  return sortie;
}

/** Somme (entier) des valeurs d'une Map de soldes. */
export const sommeSoldes = (m) => { let s = 0; for (const v of (m instanceof Map ? m.values() : [])) s += entier(v); return s; };

/**
 * Clients prêts à afficher (listes, dettes, relances, accueil) : le solde `soldeDzd` d'une CIBLE inclut celui de ses sources ;
 * une SOURCE affiche 0 (et `fusionneDansResolu`). Les caches stockés ne sont pas touchés (copies). Champs ajoutés :
 *  - cible : `soldePropreDzd`, `fusionnes` (ids), `autresNoms` (noms des sources, pour la recherche) ;
 *  - source : `soldePropreDzd`, `fusionneDansResolu`.
 * `detteDepuis` de la cible = la plus ancienne date de dette parmi les clients à solde > 0 (null si le solde cumulé est ≤ 0).
 * Une source dont la cible n'est pas dans la liste reste inchangée (la somme des soldes est conservée).
 */
export function appliquerFusions(clients) {
  const tous = liste(clients);
  const parId = new Map(tous.filter(Boolean).map((c) => [c.id, c]));
  const alias = construireAliases(tous);
  const sources = new Map();
  for (const [src, cible] of alias) {
    if (!parId.has(cible)) continue;
    sources.set(cible, [...(sources.get(cible) ?? []), parId.get(src)].filter(Boolean));
  }
  return tous.map((c) => {
    if (!c) return c;
    const cible = alias.get(c.id);
    if (cible !== undefined && parId.has(cible)) {
      return { ...c, soldeDzd: 0, detteDepuis: null, soldePropreDzd: entier(c.soldeDzd), fusionneDansResolu: cible };
    }
    const liees = sources.get(c.id);
    if (!liees) return c;
    const composants = [c, ...liees];
    const total = composants.reduce((s, x) => s + entier(x.soldeDzd), 0);
    const dates = composants.filter((x) => entier(x.soldeDzd) > 0 && estJour(x.detteDepuis)).map((x) => x.detteDepuis).sort();
    return {
      ...c, soldeDzd: total, detteDepuis: total > 0 ? (dates[0] ?? null) : null, soldePropreDzd: entier(c.soldeDzd),
      fusionnes: liees.map((x) => x.id).sort(), autresNoms: liees.map((x) => x.nom).filter((n) => typeof n === 'string' && n),
    };
  });
}

// -- Détection des doublons ---------------------------------------------------------------------------------------------
/** Nom comparable : sans accents, sans casse, sans espaces ni ponctuation (lettres et chiffres seulement). '' si vide. */
export const cleNom = (nom) => normaliser(nom).replace(/[^\p{L}\p{N}]/gu, '');
/** Téléphone comparable : les 9 chiffres nationaux (core/text.telKey), '' si invalide. */
export const clePhone = (c) => telKey(c?.telephone ?? '') || (/^\d{9}$/.test(String(c?.telKey ?? '')) ? String(c.telKey) : '');

/**
 * Groupes de doublons PROBABLES parmi les clients actifs (non archivés, non fusionnés) : même nom normalisé OU même téléphone
 * (liaison transitive). Chaque groupe : { ids, clients (triés : le plus ancien d'abord), raisons: ['nom'|'telephone'], propose }
 * où `propose` = id de la cible suggérée (le plus ancien `createdAt`, puis le nom, puis l'id). Aucune écriture, aucune décision.
 */
export function detecterDoublons(clients) {
  const actifs = liste(clients).filter((c) => c && idValide(c.id) && c.archive !== true && !idValide(c.fusionneDans));
  const parent = new Map(actifs.map((c) => [c.id, c.id]));
  const racine = (x) => { let r = x; while (parent.get(r) !== r) r = parent.get(r); let y = x; while (parent.get(y) !== r) { const n = parent.get(y); parent.set(y, r); y = n; } return r; };
  const union = (a, b) => { const ra = racine(a); const rb = racine(b); if (ra !== rb) parent.set(rb, ra); };
  const raisons = new Map();
  const noter = (id, r) => raisons.set(id, new Set([...(raisons.get(id) ?? []), r]));
  for (const [cle, type] of [[(c) => cleNom(c.nom), 'nom'], [clePhone, 'telephone']]) {
    const index = new Map();
    for (const c of actifs) {
      const k = cle(c);
      if (!k) continue;
      if (index.has(k)) { union(index.get(k), c.id); noter(c.id, type); noter(index.get(k), type); } else index.set(k, c.id);
    }
  }
  const groupes = new Map();
  for (const c of actifs) { const r = racine(c.id); groupes.set(r, [...(groupes.get(r) ?? []), c]); }
  const ordre = (a, b) => (entier(a.createdAt) - entier(b.createdAt)) || String(a.nom ?? '').localeCompare(String(b.nom ?? ''), 'fr') || String(a.id).localeCompare(String(b.id));
  const sortie = [];
  for (const membres of groupes.values()) {
    if (membres.length < 2) continue;
    const tries = [...membres].sort(ordre);
    const r = new Set();
    for (const c of tries) for (const x of raisons.get(c.id) ?? []) r.add(x);
    sortie.push({ ids: tries.map((c) => c.id), clients: tries, raisons: [...r].sort(), propose: tries[0].id });
  }
  return sortie.sort((a, b) => String(a.clients[0].nom ?? '').localeCompare(String(b.clients[0].nom ?? ''), 'fr') || a.ids[0].localeCompare(b.ids[0]));
}

// -- Fusionner / défusionner ----------------------------------------------------------------------------------------------
/**
 * Contrôle d'une fusion « A dans B » → { ok, code }. Codes : 'identique', 'client_introuvable', 'deja_fusionne' (A l'est déjà),
 * 'cible_fusionnee' (B est lui-même fusionné : fusionner dans sa cible finale), 'cycle' (B finit par pointer sur A).
 */
export function validerFusion(a, b, clients) {
  if (!a || !b || !idValide(a.id) || !idValide(b.id)) return { ok: false, code: 'client_introuvable' };
  if (a.id === b.id) return { ok: false, code: 'identique' };
  const alias = construireAliases(clients);
  if (idValide(a.fusionneDans)) return { ok: false, code: 'deja_fusionne' };
  if (alias.has(b.id) || idValide(b.fusionneDans)) return { ok: false, code: alias.get(b.id) === a.id ? 'cycle' : 'cible_fusionnee' };
  return { ok: true, code: null };
}

/** Modification à écrire sur A (et seulement A) : archivé + alias. Lève si la fusion est refusée. */
export function patchFusion(a, b, clients, { now }) {
  const v = validerFusion(a, b, clients);
  if (!v.ok) throw new Error(v.code);
  if (!Number.isSafeInteger(now)) throw new Error('now_invalide');
  return { archive: true, fusionneDans: b.id, fusionneLe: now };
}
/** Modification qui retire l'alias : A redevient un client actif (la fusion n'avait réécrit aucune donnée). */
export function patchDefusion(a) {
  if (!a || !idValide(a.fusionneDans)) throw new Error('non_fusionne');
  return { archive: false, fusionneDans: null, fusionneLe: null };
}

/** Clients fusionnés (pour l'écran « Fusions faites »), plus récents d'abord. */
export const fusionsFaites = (clients) => liste(clients).filter((c) => c && idValide(c.fusionneDans))
  .sort((a, b) => entier(b.fusionneLe) - entier(a.fusionneLe) || String(a.id).localeCompare(String(b.id)));

/**
 * Tri « par solde » lu page par page : un client qui a absorbé des doublons est affiché avec le solde ADDITIONNÉ, il doit donc être
 * rangé selon ce solde (et non le sien seul). `flux` : clients triés par soldeDzd ↓ ; `lire(id)` : une cible (quelques fiches au plus).
 */
export function fluxSoldeAvecFusions(flux, absorbes, lire, garder = () => true) {
  if (!absorbes?.size) return flux;
  const total = (c) => entier(c.soldeDzd) + (absorbes.get(c.id) ?? []).reduce((s, x) => s + entier(x.soldeDzd), 0);
  const cibles = creerFlux(async () => {
    const lus = (await Promise.all([...absorbes.keys()].map((id) => lire(id)))).filter((c) => c && !c.fusionneDans && garder(c));
    return { docs: lus.sort((a, b) => total(b) - total(a)), fin: true };
  }, { lot: Number.MAX_SAFE_INTEGER });
  const autres = {
    async tete() {
      let x = await flux.tete();
      while (x && absorbes.has(x.id)) { flux.prendre(); x = await flux.tete(); }
      return x;
    },
    prendre: () => flux.prendre(),
    get fini() { return flux.fini; },
    get lus() { return flux.lus; },
  };
  return fusionnerFlux([cibles, autres], (a, b) => total(b) - total(a));
}

/**
 * Tri « par ancienneté » lu page par page : même règle que l'affichage (cible + fiches absorbées). D'abord ceux qui doivent,
 * dette la plus ancienne en premier, puis les autres par nom. `dettes` : clients en dette par detteDepuis ↑ ; `autres` : les
 * autres par nom ; les cibles de fusion sont retirées des deux et replacées selon leur fiche cumulée (`lire(id)`).
 */
export function fluxAncienneteAvecFusions(dettes, autres, absorbes, lire, garder = () => true) {
  if (!absorbes?.size) return enchainerFlux([dettes, autres]);
  let lecture = null;
  const lireCibles = () => (lecture ??= Promise.all([...absorbes.keys()].map((id) => lire(id)))
    .then((l) => l.filter((c) => c && !c.fusionneDans && garder(c))));
  const vue = (c) => (absorbes.has(c.id) ? appliquerFusions([c, ...absorbes.get(c.id)])[0] : c);
  const doit = (c) => { const v = vue(c); return entier(v.soldeDzd) > 0 && !!v.detteDepuis; };
  const comparer = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  const parDette = (a, b) => comparer(vue(a).detteDepuis, vue(b).detteDepuis);
  const parNom = (a, b) => comparer(String(a.nomRecherche ?? ''), String(b.nomRecherche ?? ''));
  const cibles = (retenir, ordre) => creerFlux(async () => ({ docs: (await lireCibles()).filter(retenir).sort(ordre), fin: true }),
    { lot: Number.MAX_SAFE_INTEGER });
  const sansCibles = (flux) => ({
    async tete() {
      let x = await flux.tete();
      while (x && absorbes.has(x.id)) { flux.prendre(); x = await flux.tete(); }
      return x;
    },
    prendre: () => flux.prendre(),
    get fini() { return flux.fini; },
    get lus() { return flux.lus; },
  });
  return enchainerFlux([
    fusionnerFlux([cibles(doit, parDette), sansCibles(dettes)], parDette),
    fusionnerFlux([cibles((c) => !doit(c), parNom), sansCibles(autres)], parNom),
  ]);
}
