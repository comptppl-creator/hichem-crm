// Listes fermées et réglages par défaut (docs/ARCHITECTURE.md §7.1).

export const EXECUTANTS = ['douaa', 'ryma', 'wissem', 'ali', 'dirigeant'];
export const LIBELLES_EXECUTANTS = { douaa: 'Douaa', ryma: 'Ryma', wissem: 'Wissem', ali: 'Ali', dirigeant: 'Dirigeant' };
export const STATUTS = ['en_attente', 'lance', 'verifie', 'probleme', 'termine'];
export const STATUTS_DETTE = ['en_attente', 'lance', 'verifie', 'termine'];      // comptent dans la dette
export const STATUTS_REALISES = ['lance', 'verifie', 'termine'];                  // CA, coût, stock USD, tâches
export const CAISSES = ['liquide', 'baridimob', 'usdt'];
export const CAISSES_DZD = ['liquide', 'baridimob'];
export const CATEGORIES = ['loyer', 'internet_telephone', 'transport', 'materiel', 'pub_interne',
                           'salaire', 'acompte', 'prime', 'avance_salaire', 'autre'];
export const CATEGORIES_PAIE = ['salaire', 'acompte', 'prime', 'avance_salaire'];
export const PLATEFORMES = ['meta', 'tiktok', 'autre'];
/** Lot 35 : plateforme d'achat de dollars (champ facultatif d'un achat USD) et forme d'une référence (id d'ordre, histo-AAAA-MM). */
export const PLATEFORMES_ACHAT = ['binance', 'bybit', 'autre'];
export const RE_REFERENCE_ACHAT = /^[A-Za-z0-9._-]{1,60}$/;
export const CIBLES_SIGNALEMENT = ['client', 'compte'];            // `reclamations.cible` (défaut : client)
export const TYPES_SIGNALEMENT = ['probleme', 'reclamation', 'sponsor']; // `reclamations.type` (facultatif)
export const TYPES_VENTE = ['studio', 'shooting', 'autre'];
export const ROLES = ['admin', 'equipe'];
// Rôles possibles d'un compte (users.role) : + 'assistant' (agent externe, lit/écrit seulement `alertes`, « Alertes et suivi »).
export const ROLES_COMPTES = [...ROLES, 'assistant', 'comptable'];   // LOT4 : comptable (lecture seule)
/** Comptes jamais liés à un membre de l'équipe. */
export const ROLES_SANS_MEMBRE = ['assistant', 'comptable'];
export const LANGUES = ['fr', 'ar'];
export const MODES_PRIMES = ['equipe', 'classique'];
export const POSTES_EVALUATION = ['gerante', 'media_buyer', 'aucun'];   // primesEvaluees.postes
export const CRITERES_EVALUATION = {                                     // critères notés par poste
  media_buyer: ['qualite', 'productivite', 'assiduite'],
  gerante: ['qualite', 'productivite', 'verifications', 'suivi', 'equipe', 'assiduite'],
};
// Sponsor ouvert (§3.21, D20) : statuts et paramètres. Chaque valeur peut être surchargée par la clé FACULTATIVE
// `settings.general.sponsorsOuverts` (core/sponsors-ouverts.parametres) ; aucune n'est obligatoire.
export const STATUTS_SPONSOR_OUVERT = ['actif', 'arrete', 'cloture', 'annule'];
export const VIVANTS_SPONSOR_OUVERT = ['actif', 'arrete'];
export const SPONSOR_OUVERT = {
  delaiClotureJours: 7,      // clôture automatique 7 jours après l'arrêt (firestore.rules impose 7 au minimum)
  plafondJoursBudget: 7,     // alerte « À décider » quand la dette du client ≥ 7 jours de budget (alerte seulement)
  rattrapageMaxJours: 60,    // début au plus tôt aujourd'hui − 60
  lotJours: 60,              // lignes créées par transaction (vérifié sur l'émulateur : 60 créations + client + journal)
  lotsParExecution: 6,       // au plus 6 lots par sponsor et par exécution (la suite au prochain déclencheur)
  longueDureeJours: 300,     // alerte « longue durée » (la clôture lit au plus maxJoursCloture lignes)
  maxJoursCloture: 366,
  tauxClientPlausible: { min: 300, max: 420 }, // taux client (DA/$) hors plage : confirmation demandée (Q10, à valider)
};
export const MAX_DZD = 1_000_000_000;      // plafond de saisie d'un montant DZD
export const MAX_USD_CENTS = 100_000_000;  // 1 000 000 $
export const TAUX_LIMITES = { min: 100, max: 1000 };       // hors limites : impossible
export const TAUX_PLAUSIBLE = { min: 240, max: 265 };      // plage habituelle (ancien CRM) du taux d'achat : hors plage = confirmation demandée
export const DEFAUTS_REGLAGES = {
  tauxAchat: 255, tauxUsdt: 250, tauxVente: 357, margeMinDzdParUsd: 40, seuilAlertePub: 0.8,
  relanceEcartJours: 3, doublonMinutes: 15,
  primes: {
    mode: 'equipe',                                   // 'equipe' | 'classique' (MODES_PRIMES)
    // Mode Équipe : barème en points (tâches de l'équipe), pourcentage des membres
    bareme: [ { min: 130, primeDzd: 5000 }, { min: 200, primeDzd: 8000 },
              { min: 300, primeDzd: 12000 }, { min: 400, primeDzd: 15000 } ], pctMin: 50, pctMax: 80,
    // Mode classique : gain = tâches × tarif, barème en DZD de gain, prime d'encadrement facultative
    classique: {
      tarifTacheDzd: 1700,
      bareme: [ { min: 150000, primeDzd: 5000 }, { min: 250000, primeDzd: 8000 }, { min: 350000, primeDzd: 12000 } ],
      encadrement: { actif: false, tarifTacheDzd: 0, bareme: [], objectifPrimeDzd: 0 },
    },
  },
  // Primes ÉVALUÉES (Équipe › Évaluation, §7.20) : système AJOUTÉ, n'agit sur la paie que si `utiliserPourPaie`.
  primesEvaluees: {
    pctBudget: 15,                                    // % du bénéfice réel du mois (jamais plus de 15)
    primeMinDzd: 2500, primeMaxDzd: 18000,
    // Exactement 4 paliers (libellés fixes) : score total minimal sur 100 → prime.
    paliers: [ { min: 50, primeDzd: 2500 }, { min: 65, primeDzd: 6000 },
               { min: 80, primeDzd: 12000 }, { min: 90, primeDzd: 18000 } ],
    postes: { wissem: 'gerante', douaa: 'media_buyer', ryma: 'media_buyer', ali: 'media_buyer' }, // 'aucun' = non évalué
    palierMax: { gerante: 4, media_buyer: 3 },        // seule la gérante peut atteindre le palier 4
    poids: {
      media_buyer: { qualite: 45, productivite: 40, assiduite: 15 },
      gerante: { qualite: 15, productivite: 15, verifications: 20, suivi: 15, equipe: 20, assiduite: 15 },
    },
    objectifs: { media_buyer: 0, gerante: 0 },        // tâches/mois si la fiche employé n'en a pas ; 0 = objectif relatif
    partObjectifGerante: 50,                          // objectif relatif de la gérante : % de la moyenne des media buyers
    tauxErreurBon: 2, tauxErreurMax: 20,              // % d'erreurs : ≤ bon → 100 points ; ≥ max → 0
    verifBas: 50, verifHaut: 95,                      // % de sponsorings vérifiés : ≤ bas → 0 ; ≥ haut → 100
    penaliteAbsence: 25, penaliteRetard: 5,           // points retirés par absence non justifiée / par retard
    joursOuvres: 26, ajustementMax: 5, arrondiDzd: 100,
    utiliserPourPaie: false,
  },
  passation: { debut: '16:00', fin: '16:30' },
  // D55 : heure de fermeture (rappel du comptage « fin » de la clôture de caisse, heure d'Alger).
  heureFermeture: '20:00',
  caisses: { depuis: null /* posé à l'installation */, liquideDzd: 0, baridimobDzd: 0, usdtCents: 0 },
  nomEntreprise: 'Hichem Sponsor',
  // Réglages ajoutés (Réglages › Paiements, Alertes, Relances) : facultatifs, vides = sans effet.
  paiements: { ccp: '', baridimob: '', redotpay: '', usdt: '', afficherSurDocuments: false },
  alertes: { clientInactifJours: 30, priseEnChargeH: 12, livraisonH: 48 },   // 0 = pas d'alerte
  messages: { relanceDouce: '', relanceFerme: '', relanceUrgente: '' },       // '' = message par défaut
  // Lot 36 : rappel du vendredi 20h (achats USDT → assistante). Lien https saisi par l'admin ('' = bouton absent, jamais codé en dur).
  lienAssistant: '',
  // D57 : délai annoncé après « Demander la vérification » ('' = texte par défaut), ≤ 200 caractères.
  delaiVerification: '',
  rappelVendredi: { semaine: '', faitLe: 0, reporteJusqua: 0 },
  // Pont du site de réservation du studio (§39) : valeurs PUBLIQUES de la console du projet du site, saisies par l'admin
  // (jamais codées en dur) ; vide = pont inactif. `caisseAcompte` : caisse où entre l'acompte du site ('liquide' | 'baridimob').
  siteStudio: { apiKey: '', authDomain: '', projectId: '', appId: '', caisseAcompte: 'baridimob', adresseEquipe: '' },
};

function estObjetSimple(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function cloner(v) {
  if (Array.isArray(v)) return v.map(cloner);
  if (estObjetSimple(v)) {
    const r = {};
    for (const k of Object.keys(v)) r[k] = cloner(v[k]);
    return r;
  }
  return v;
}

function fusion(base, doc) {
  const r = cloner(base);
  if (!estObjetSimple(doc)) return r;
  for (const k of Object.keys(doc)) {
    if (k === '__proto__') continue;
    const v = doc[k];
    if (v === undefined || v === null) continue;            // valeur absente : le défaut reste
    if (estObjetSimple(v) && estObjetSimple(r[k])) r[k] = fusion(r[k], v);
    else r[k] = cloner(v);                                  // tableaux : remplacés en entier
  }
  return r;
}

/**
 * Fusion profonde de DEFAUTS_REGLAGES et du document. Les valeurs du document l'emportent
 * (sauf `null`/`undefined`, ignorés) ; les tableaux (primes.bareme) sont remplacés en entier.
 * Ne modifie jamais ses arguments ni les défauts.
 */
export function fusionnerReglages(doc) {
  return fusion(DEFAUTS_REGLAGES, doc);
}
