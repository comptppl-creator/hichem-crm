// Repérer le(s) client(s) nommé(s) dans une question (FR / AR), sans lire la base entière. Logique pure.
// Le CRM stocke `nomRecherche` = normaliser(nom) : on cherche par PRÉFIXE les mots de la question, puis on vérifie ici.
import { normaliser } from './text.js';

export const MAX_PREFIXES = 10;
const MAX_POSSIBLES = 10;

// Mots courants des questions : jamais cherchés seuls (seulement suivis du mot d'après : « la perle »).
const VIDES = new Set(`a au aux avec bon bonjour ce ces cette client clients combien comment compte dans de depuis dernier
derniere derniers des dette dettes dis dit donne du elle en encaisse est et fait faut il ils je la le les leur lui ma mais
me mes mois moi mon montant nom nos notre on ont ou page pages paie paiement paiements pas payer paye pour pourquoi
quand que quel quelle quels quelles qui quoi reste sa salut se ses solde son sont sponsor sponsors sur svp ta te tes toi
ton tu un une va vos votre vous actif actifs aujourd hui hier semaine total
ما ماذا هل كم من في على عن إلى الى مع هو هي هذا هذه ذلك التي الذي ديون دين الدين رصيد اخر آخر دفعة دفع الدفعات دفعاتي
الزبون زبون الزبائن العميل اسم صفحة صفحته صفحتها الصفحة عنده عندها عندي لديه لديها اليوم أمس امس الشهر الأسبوع
سبونسور السبونسور الإعلان الإعلانات النشطة نشط أعطني اعطني قل لي و يا من فضلك`.split(/\s+/).map(normaliser));

/** Texte comparable : normalisé, ponctuation remplacée par des espaces. */
const propre = (s) => normaliser(s).replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();

// Particules arabes collées au mot (« لأمين », « ومطعم », « للمطعم »).
function sansParticule(mot) {
  if (mot.startsWith('لل') && mot.length > 3) return `ال${mot.slice(2)}`;
  return /^[وبلف]/.test(mot) && mot.length > 3 ? mot.slice(1) : null;
}

const utile = (m) => m.length >= 2 && !VIDES.has(m) && !/^\d+$/.test(m);

/**
 * « L'Olivier » : `nomRecherche` garde l'apostrophe, droite ou typographique selon la saisie. On cherche les deux formes,
 * et le mot sans son article (« le solde d'Amine » → « amine »).
 */
function prefixesElides(question) {
  const jetons = normaliser(question).replace(/[\u2018\u2019\u02bc\u00b4`]/g, "'").split(/[^\p{L}\p{M}\p{N}']+/u);
  return jetons.flatMap((j) => {
    const parties = j.split("'").filter(Boolean);
    const reste = parties[1];
    if (parties.length < 2 || parties[0].length > 2 || !utile(reste)) return [];
    const forme = j.replace(/^'+|'+$/g, '');
    return [forme, forme.replaceAll("'", '\u2019'), reste].map((prefixe) => ({ prefixe, affiner: null }));
  });
}

/** Préfixes à chercher : [{prefixe, affiner}] ; `affiner` (deux mots) sert quand le premier mot est trop courant. */
export function prefixesClients(question, max = MAX_PREFIXES) {
  const mots = propre(question).split(' ').filter(Boolean);
  const directs = [];
  const autres = [];
  mots.forEach((m, i) => {
    const suite = mots[i + 1];
    const base = sansParticule(m);
    if (utile(m)) directs.push({ prefixe: m, affiner: suite ? `${m} ${suite}` : null });
    else if (suite && utile(suite) && VIDES.has(m) && m.length >= 2) autres.push({ prefixe: `${m} ${suite}`, affiner: null });
    if (base && utile(base) && !VIDES.has(m)) autres.push({ prefixe: base, affiner: suite ? `${base} ${suite}` : null });
  });
  const vus = new Set();
  return [...prefixesElides(question), ...directs, ...autres].filter((p) => !vus.has(p.prefixe) && vus.add(p.prefixe)).slice(0, max);
}

/**
 * Parmi les fiches lues : {clients, possibles}. `clients` = noms entiers présents dans la question (ou, à défaut, l'unique
 * fiche dont le premier mot y est) ; `possibles` = noms proposés quand on ne sait pas trancher.
 */
export function trouverClients(question, candidats, max = 3) {
  const q = propre(question);
  const sans = q.split(' ').map((m) => sansParticule(m) ?? m).join(' ');
  const dans = (t) => ` ${q} `.includes(` ${t} `) || ` ${sans} `.includes(` ${t} `);
  // Une fiche archivée ne compte que si elle a été fusionnée (son nom mène alors à la fiche gardée).
  const fiches = (candidats ?? []).filter((c) => c && (!c.archive || c.fusionneDans))
    .map((c) => ({ c, nom: propre(c.nomRecherche ?? c.nom) })).filter((x) => x.nom);
  const entiers = fiches.filter((x) => dans(x.nom)).sort((a, b) => b.nom.length - a.nom.length);
  // « Amine » ne s'ajoute pas quand « Amine Pizza » est nommé.
  const retenus = entiers.filter((x, i) => !entiers.slice(0, i).some((y) => y.nom !== x.nom && ` ${y.nom} `.includes(` ${x.nom} `)));
  if (retenus.length) return { clients: retenus.slice(0, max).map((x) => x.c), possibles: [] };
  const partiels = fiches.filter((x) => {
    const [a, b] = x.nom.split(' ');
    // « L'Olivier Vert » : le premier mot seul (« l ») ne dit rien, on prend les deux.
    return a.length === 1 && b ? utile(b) && dans(`${a} ${b}`) : utile(a) && dans(a);
  });
  if (partiels.length === 1) return { clients: [partiels[0].c], possibles: [] };
  return { clients: [], possibles: partiels.slice(0, MAX_POSSIBLES).map((x) => x.c.nom) };
}
