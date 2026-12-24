// Lot 5 — journal des modifications : « qui a changé quoi et quand » sur les montants et les statuts. Fonctions pures
// (aucun accès Firestore) : relevé des écritures d'une transaction, différences avant / après, entrée de la collection
// `journal` existante (ajout seul, imposé par les règles) et écriture qui ne bloque JAMAIS l'enregistrement métier.

export const ACTION_VALEURS = 'valeurs';
export const MAX_CHANGEMENTS = 30;          // même borne dans firestore.rules
export const DELAI_MS = 4000;
const HORS_JOURNAL = new Set(['journal', 'auditAssistant', 'compteursAssistant']);

const MONTANT = /(Dzd|Usd|Cents)$|^(montant|solde|prix|taux|budget|total|salaire|prime|seuil|objectif|reste|net|ecart)/i;
const STATUT = /^(statut[A-Za-z]*|actif|archive|justifiee|ecartTraite|role)$/;
const HORODATAGE = /(Le|At)$/;

/** 'montant' | 'statut' | null, d'après le nom du champ (dernier segment qui n'est pas un rang de liste). */
export function natureDe(champ) {
  const nom = String(champ).split('.').filter((s) => !/^\d+$/.test(s)).pop() ?? '';
  if (HORODATAGE.test(nom)) return null;
  if (STATUT.test(nom)) return 'statut';
  return MONTANT.test(nom) ? 'montant' : null;
}

const objetSimple = (v) => v !== null && typeof v === 'object' && [Object.prototype, null].includes(Object.getPrototypeOf(v));

/** Aplatit un document : { 'caisses.liquideDzd': 0, 'paliers.0.budgetUsdCents': 500 } ; les valeurs spéciales sont ignorées. */
function aplatir(v, chemin, sortie, profondeur = 0) {
  if (Array.isArray(v) || objetSimple(v)) {
    if (profondeur < 4) for (const [k, x] of Object.entries(v)) aplatir(x, chemin ? `${chemin}.${k}` : k, sortie, profondeur + 1);
    return sortie;
  }
  const nature = natureDe(chemin);
  if (!nature || (nature === 'montant' && typeof v === 'boolean')) return sortie;     // « stockUsd : oui » n'est pas un montant
  if (v === null || typeof v === 'number' || typeof v === 'boolean') sortie[chemin] = v;
  else if (typeof v === 'string') sortie[chemin] = v.slice(0, 80);
  return sortie;
}

export function changementsDe(avant, apres) {
  const a = aplatir(avant ?? {}, '', {});
  const b = aplatir(apres ?? {}, '', {});
  const sortie = [];
  for (const champ of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
    const x = a[champ] ?? null;
    const y = b[champ] ?? null;
    // Création / suppression : une valeur nulle, 0 ou « faux » n'apprend rien.
    if (x !== y && !((!avant || !apres) && !x && !y)) sortie.push({ champ, avant: x, apres: y });
  }
  return sortie.slice(0, MAX_CHANGEMENTS);
}

/** Une note {col, id, avant, apres, inconnu?} → entrée de `journal`, ou null s'il n'y a rien à consigner. */
export function entreeJournal({ col, id, avant, apres, inconnu = false }, { uid, ts }) {
  if (HORS_JOURNAL.has(col)) return null;
  const changements = changementsDe(avant, apres);
  if (!changements.length) return null;
  const op = apres === null ? 'suppression' : (avant === null && !inconnu ? 'creation' : 'modification');
  const nom = [apres, avant].map((d) => d?.clientNom ?? d?.nom ?? d?.libelle).find((x) => typeof x === 'string' && x);
  return {
    ts, uid, action: ACTION_VALEURS, col, refId: id,
    details: { op, ...(nom ? { nom: nom.slice(0, 80) } : {}) },
    changements,
  };
}

/** Applique une mise à jour Firestore (clés à points comprises) sur une copie du document. */
export function appliquerPatch(doc, patch) {
  const sortie = { ...(doc ?? {}) };
  for (const [cle, v] of Object.entries(patch ?? {})) {
    const segments = cle.split('.');
    const dernier = segments.pop();
    let o = sortie;
    for (const s of segments) { o[s] = { ...(o[s] ?? {}) }; o = o[s]; }
    o[dernier] = v;
  }
  return sortie;
}

/**
 * Transaction observée : mêmes appels, mêmes écritures ; `notes` (Map vidée par l'appelant à chaque rejeu) retient
 * l'avant (lu dans la transaction) et l'après de chaque document écrit. Le relevé ne peut pas faire échouer une écriture.
 */
export function observer(tx, notes) {
  const lus = new Map();
  const relever = (ref, calcul) => {
    try {
      const [col, id] = ref.path.split('/');
      const connu = notes.get(ref.path);
      const base = connu ? connu.apres : (lus.has(ref.path) ? lus.get(ref.path) : undefined);
      const apres = calcul(base);
      if (connu) connu.apres = apres;
      else notes.set(ref.path, { col, id, avant: base ?? null, apres, inconnu: base === undefined && apres !== null });
    } catch { /* le journal ne bloque jamais */ }
  };
  return {
    async get(ref) {
      const snap = await tx.get(ref);
      try { lus.set(ref.path, snap.exists() ? snap.data() : null); } catch { /* idem */ }
      return snap;
    },
    set(ref, data, ...options) {
      relever(ref, (base) => (options[0]?.merge ? appliquerPatch(base, data) : data));
      return tx.set(ref, data, ...options);
    },
    update(ref, data, ...reste) {
      relever(ref, (base) => appliquerPatch(base, data));
      return tx.update(ref, data, ...reste);
    },
    delete(ref) {
      relever(ref, () => null);
      return tx.delete(ref);
    },
  };
}

/** Écrit les entrées des notes. Ne lève jamais et n'attend jamais plus de `delai` ms. */
export async function consigner(notes, meta, ecrire, delai = DELAI_MS) {
  let minuterie;
  try {
    const ecritures = [...notes].map((n) => entreeJournal(n, meta)).filter(Boolean)
      .map(async (e) => ecrire(e));
    if (!ecritures.length) return;
    await Promise.race([
      Promise.allSettled(ecritures),
      new Promise((r) => { minuterie = setTimeout(r, delai); }),
    ]);
  } catch { /* le journal ne bloque jamais */ } finally { clearTimeout(minuterie); }
}

/** Filtres de l'écran (mémoire) : auteur, collection, nature (montant | statut), texte (nom, identifiant). */
export function filtrerEntrees(entrees, { uid = '', col = '', nature = '', recherche = '' } = {}) {
  const net = (s) => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
  const q = net(recherche);
  return entrees.filter((e) => (!uid || e.uid === uid) && (!col || e.col === col)
    && (!nature || (e.changements ?? []).some((c) => natureDe(c.champ) === nature))
    && (!q || net(`${e.details?.nom ?? ''} ${e.refId}`).includes(q)));
}
