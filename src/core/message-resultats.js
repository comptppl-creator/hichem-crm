// =============================================================================
// src/core/message-resultats.js — « Envoyer les résultats » (lot 31, décision D34). Logique pure : ni DOM, ni réseau.
//
// Construit UNE phrase simple pour le client à partir de la dernière observation pub d'un sponsor
// (observationsPub : resultats + typeResultat). Le message est ensuite affiché, modifiable, et ouvert dans WhatsApp
// par l'employé (wa.me) : rien n'est envoyé automatiquement.
//
// RÈGLE ABSOLUE : le texte destiné au client ne contient JAMAIS de dollars / USD, de budget publicitaire, de marge,
// ni de dette d'autres clients. Seuls entrent dans le texte : prénom/nom du client, un nombre de résultats (entier),
// son libellé traduit, la couverture (un nombre de personnes) et la date de fin. `contientMontantInterdit` le vérifie
// et l'écran bloque l'ouverture de WhatsApp si le texte (modifié à la main) en contient.
// La langue du message est celle du CLIENT (fr par défaut, ar si connue), pas celle de l'écran : les libellés vivent ici.
// =============================================================================
import { remplir } from './text.js';
import { TYPES_RESULTAT, trierObservations, MAX_RESULTATS_OBS } from './observations-pub.js';

export const LANGUES_MESSAGE = Object.freeze(['fr', 'ar']);
export const LANGUE_DEFAUT = 'fr';
/** Clé du modèle facultatif dans settings/general.modelesWhatsApp (vide ou absent = texte du code). */
export const MODELE_RESULTATS = 'resultats';
/** Variables du modèle personnalisé : {client} {resultats} {fin} {agence}. */
export const VARIABLES_RESULTATS = Object.freeze(['client', 'resultats', 'fin', 'agence']);

// Libellés [singulier, pluriel] (fr) et libellé unique (ar) : traduits ici car la langue est celle du client.
const LIBELLES = {
  fr: {
    messages: ['message', 'messages'], clics: ['clic', 'clics'], prospects: ['prospect', 'prospects'], achats: ['achat', 'achats'],
    vues: ['vue', 'vues'], interactions: ['interaction', 'interactions'], abonnes: ['nouvel abonné', 'nouveaux abonnés'],
    couverture: ['personne atteinte', 'personnes atteintes'], impressions: ['impression', 'impressions'],
    installations: ['installation', 'installations'], autre: ['résultat', 'résultats'],
  },
  ar: {
    messages: 'الرسائل', clics: 'النقرات', prospects: 'العملاء المحتملين', achats: 'المشتريات', vues: 'المشاهدات',
    interactions: 'التفاعلات', abonnes: 'المشتركين الجدد', couverture: 'الوصول', impressions: 'مرات الظهور',
    installations: 'التثبيتات', autre: 'النتائج',
  },
};

const TEXTES = {
  fr: {
    salut: (client) => (client ? `Bonjour ${client}, ` : 'Bonjour, '),
    genere: (res) => `votre campagne a généré ${res}`,
    couverture: (c) => ` (couverture ${c})`,
    fin_futur: (d) => ` et se termine le ${d}.`,
    fin_passe: (d) => ` et s’est terminée le ${d}.`,
    fin_aucune: () => '.',
    bientot: (client) => `Bonjour${client ? ` ${client}` : ''}, les résultats de votre campagne arrivent bientôt. Merci de votre confiance !`,
  },
  ar: {
    salut: (client) => (client ? `مرحبا ${client}، ` : 'مرحبا، '),
    genere: (res) => `حققت حملتك الإعلانية ${res}`,
    couverture: (c) => ` (الوصول: ${c})`,
    fin_futur: (d) => ` وتنتهي بتاريخ ${d}.`,
    fin_passe: (d) => ` وانتهت بتاريخ ${d}.`,
    fin_aucune: () => '.',
    bientot: (client) => `مرحبا${client ? ` ${client}` : ''}، نتائج حملتك الإعلانية ستصلك قريبا. شكرا على ثقتك!`,
  },
};

/** 'fr' | 'ar' : la langue connue du client, sinon français. */
export const langueMessage = (langue) => (LANGUES_MESSAGE.includes(langue) ? langue : LANGUE_DEFAUT);

/** 12 345 → « 12 345 » (espace fine insécable : une seule espace, jamais de séparateur décimal). */
export function formaterNombre(n) {
  const v = Number.isSafeInteger(n) && n >= 0 ? n : 0;
  return String(v).replace(/\B(?=(\d{3})+(?!\d))/g, '\u202F');
}

/** 'AAAA-MM-JJ' → 'JJ/MM/AAAA' ; '' si illisible. */
export function dateCourte(jour) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof jour === 'string' ? jour : '');
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}

/** « 12 messages » / « 1 message » (fr) ; « النتائج: 12 » (ar). Type inconnu → « résultats ». */
export function libelleResultat(type, n, langue = LANGUE_DEFAUT) {
  const l = langueMessage(langue);
  const cle = TYPES_RESULTAT.includes(type) ? type : 'autre';
  const nombre = formaterNombre(n);
  if (l === 'ar') return `${LIBELLES.ar[cle]}: ${nombre}`;
  const [un, plusieurs] = LIBELLES.fr[cle];
  return `${nombre} ${Number.isSafeInteger(n) && n >= 0 && n <= 1 ? un : plusieurs}`;
}

// -----------------------------------------------------------------------------
// Garde-fou : jamais de dollars, de budget ni de marge dans un texte client
// -----------------------------------------------------------------------------
const INTERDITS = /\$|usd|dollar|budget|marge|margin|دولار|ميزانية|هامش|ربح/i;

/** true si le texte contient '$', USD, dollar, budget, marge (ou équivalent arabe). `ignorer` : texte à écarter (ex. nom du client). */
export function contientMontantInterdit(texte, { ignorer = [] } = {}) {
  let s = String(texte ?? '');
  for (const x of ignorer) if (typeof x === 'string' && x.trim()) s = s.split(x).join(' ');
  return INTERDITS.test(s);
}

// -----------------------------------------------------------------------------
// Observation utile
// -----------------------------------------------------------------------------
const estUtile = (o) => o && typeof o === 'object' && o.qualite !== 'erreur' && Number.isSafeInteger(o.resultats)
  && o.resultats >= 0 && o.resultats <= MAX_RESULTATS_OBS && TYPES_RESULTAT.includes(o.typeResultat);

/**
 * Dernière observation lisible d'un sponsor : { principale, couverture }.
 * principale : la plus récente avec un nombre de résultats et un type ; couverture : le nombre de personnes atteintes
 * (dernière observation de type « couverture », seulement si la principale n'en est pas une). null si absent.
 */
export function observationsUtiles(observations, sponsorId = null) {
  const siennes = trierObservations(observations).filter((o) => sponsorId === null || o.sponsorId === sponsorId).filter(estUtile);
  const principale = siennes[0] ?? null;
  const c = principale && principale.typeResultat !== 'couverture' ? siennes.find((o) => o.typeResultat === 'couverture') : null;
  return { principale, couverture: c ? c.resultats : null };
}

/**
 * Gabarit personnalisé accepté seulement s'il est non vide et sans terme interdit ; sinon null (texte du code).
 */
export function gabaritResultats(reglages) {
  const m = reglages?.modelesWhatsApp;
  const g = m && typeof m === 'object' && !Array.isArray(m) && typeof m[MODELE_RESULTATS] === 'string' ? m[MODELE_RESULTATS].trim() : '';
  return g && !contientMontantInterdit(g) ? g : null;
}

/**
 * Message « résultats » : { texte, sansResultats, langue }.
 *   client : nom ; observations : liste d'observationsPub du sponsor ; fin : 'AAAA-MM-JJ' (facultatif) ; today : 'AAAA-MM-JJ' ;
 *   langue : 'fr' | 'ar' (défaut fr) ; gabarit : modèle personnalisé (voir gabaritResultats) ; agence : nom de l'agence.
 * Sans observation lisible : message neutre « les résultats arrivent bientôt ».
 */
export function messageResultats({ client, observations = [], sponsorId = null, fin = null, today = null, langue = LANGUE_DEFAUT, gabarit = null, agence = '' } = {}) {
  const l = langueMessage(langue);
  const T = TEXTES[l];
  const nom = typeof client === 'string' ? client.trim() : '';
  const { principale, couverture } = observationsUtiles(observations, sponsorId);
  if (!principale) return { texte: T.bientot(nom), sansResultats: true, langue: l };
  const date = dateCourte(fin);
  const passe = date !== '' && typeof today === 'string' && fin < today;
  let resultats = libelleResultat(principale.typeResultat, principale.resultats, l);
  if (couverture !== null) resultats += T.couverture(formaterNombre(couverture));
  const clause = date === '' ? '' : (passe ? T.fin_passe(date) : T.fin_futur(date));
  let texte;
  if (typeof gabarit === 'string' && gabarit.trim() && !contientMontantInterdit(gabarit)) {
    texte = remplir(gabarit, { client: nom, resultats, fin: date, agence });
  } else {
    texte = T.salut(nom) + T.genere(resultats) + (clause || T.fin_aucune());
  }
  return { texte: texte.trim(), sansResultats: false, langue: l };
}
