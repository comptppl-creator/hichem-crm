// Sponsor ouvert : sponsoring sans date de fin, facturé par jour (docs/ARCHITECTURE.md §3.21, §7.21, D20).
// Logique pure : aucune horloge, aucun DOM, aucun Firebase. Les arguments ne sont jamais modifiés.
//
// Rappels :
//  - Une ligne `lignesSponsorOuvert/{sponsorId}_{jour}` par jour TERMINÉ (jamais aujourd'hui), au budget et au taux client
//    du palier en vigueur ce jour-là (figés dans la ligne). dzd = usdCentsVersDzd(usdCents, tauxVente), arrondi ligne par ligne.
//  - Une ligne compte dans la dette tant que son sponsor n'est pas `cloture` (ni `annule`) : voir lignesEnDette.
//  - Clôture : UNE opération récapitulative `ope_{sponsorId}` dont le prix = Σ dzd des lignes (au dinar près).
import { SPONSOR_OUVERT, STATUTS_SPONSOR_OUVERT, VIVANTS_SPONSOR_OUVERT, DEFAUTS_REGLAGES, MAX_USD_CENTS } from './constants.js';
import { ErreurMetier } from './erreurs.js';
import { entier, usdCentsVersDzd } from './money.js';
import { estJour, ajouterJours, joursEntre, msDe } from './dates.js';
import { champCampagne } from './campagne-nom.js';
import { champPageId } from './par-page.js';
import { compteDansDette } from './debts.js';

export const STATUTS = STATUTS_SPONSOR_OUVERT;
export const VIVANTS = VIVANTS_SPONSOR_OUVERT;

const liste = (v) => (Array.isArray(v) ? v.filter(Boolean) : []);
const estMs = (v) => Number.isSafeInteger(v);
const tauxOk = (v) => typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 1000;
// Taux client 0 : réservé à un palier marqué `nous` (compte à nous, jamais facturé) ; sinon le taux est > 0.
const tauxPalierOk = (p) => tauxOk(p?.tauxVente) || (p?.tauxVente === 0 && p?.nous === true);
const versDzd = (cents, taux) => (taux === 0 ? 0 : usdCentsVersDzd(cents, taux));
const budgetOk = (v) => Number.isSafeInteger(v) && v > 0 && v <= MAX_USD_CENTS;

/**
 * Paramètres du sponsor ouvert : constantes (core/constants SPONSOR_OUVERT) surchargées par la clé FACULTATIVE
 * `settings.general.sponsorsOuverts` (aucune n'est obligatoire). Le délai de clôture ne descend jamais sous 7 jours :
 * firestore.rules l'impose aussi (une valeur plus basse serait refusée par le serveur).
 */
export function parametres(reglages) {
  const r = reglages?.sponsorsOuverts && typeof reglages.sponsorsOuverts === 'object' ? reglages.sponsorsOuverts : {};
  const p = { ...SPONSOR_OUVERT, tauxClientPlausible: { ...SPONSOR_OUVERT.tauxClientPlausible } };
  for (const k of ['delaiClotureJours', 'plafondJoursBudget', 'rattrapageMaxJours', 'lotJours', 'lotsParExecution', 'longueDureeJours']) {
    if (Number.isSafeInteger(r[k]) && r[k] > 0) p[k] = r[k];
  }
  if (r.tauxClientPlausible && Number.isFinite(r.tauxClientPlausible.min) && Number.isFinite(r.tauxClientPlausible.max)) {
    p.tauxClientPlausible = { min: r.tauxClientPlausible.min, max: r.tauxClientPlausible.max };
  }
  p.delaiClotureJours = Math.max(SPONSOR_OUVERT.delaiClotureJours, p.delaiClotureJours);
  p.lotJours = Math.min(p.lotJours, SPONSOR_OUVERT.lotJours);
  return p;
}

export const estVivant = (s) => !!s && VIVANTS.includes(s.statut);

function palierValide(p) {
  return !!p && estJour(p.du) && budgetOk(p.budgetUsdCents) && tauxPalierOk(p);
}

/**
 * Dernier taux de vente utilisé sur un sponsor ouvert d'un client (fiches fusionnées comprises : `clientIds` = le client et
 * ses sources). Sponsors annulés ignorés. Le plus récent = dernier palier valide (`du`, puis `le`). Ne modifie rien.
 * @returns {{tauxVente: number, du: string, sponsorId: string}|null}
 */
export function dernierTauxClient(sponsors, clientIds) {
  const ids = new Set(liste(clientIds));
  let best = null;
  for (const s of liste(sponsors)) {
    if (!s || !ids.has(s.clientId) || s.statut === 'annule') continue;
    for (const p of liste(s.paliers)) {
      if (!palierValide(p)) continue;
      if (best === null || p.du > best.du || (p.du === best.du && entier(p.le) > entier(best.le))) best = { tauxVente: p.tauxVente, du: p.du, le: p.le, sponsorId: s.id };
    }
  }
  return best ? { tauxVente: best.tauxVente, du: best.du, sponsorId: best.sponsorId } : null;
}

/** Palier en vigueur le jour `jour` : plus grand `du ≤ jour`, à `du` égal le plus grand `le`. À défaut : paliers[0] s'il est valide. */
export function palierAu(sponsor, jour) {
  const ps = liste(sponsor?.paliers).filter(palierValide);
  if (ps.length === 0) return null;
  let best = null;
  for (const p of ps) {
    if (!estJour(jour) || p.du > jour) continue;
    if (best === null || p.du > best.du || (p.du === best.du && entier(p.le) > entier(best.le))) best = p;
  }
  if (best === null) {
    const p0 = liste(sponsor?.paliers)[0];
    best = palierValide(p0) ? p0 : null;
  }
  return best ? { du: best.du, budgetUsdCents: best.budgetUsdCents, tauxVente: best.tauxVente, ...(best.nous ? { nous: true } : {}) } : null;
}

/** Budget « courant » : celui de demain s'il est déjà programmé, sinon celui d'aujourd'hui. */
export function budgetCourant(sponsor, today) {
  if (!estJour(today)) return null;
  const demain = ajouterJours(today, 1);
  // Arrêté : un palier posé après la date de fin ne sera jamais appliqué.
  const jour = estJour(sponsor?.fin) && sponsor.fin < demain ? sponsor.fin : demain;
  return palierAu(sponsor, jour) ?? palierAu(sponsor, today);
}

/** Dernier jour facturable : min(fin ?? hier, hier) ; null si avant le début ou si le sponsor est figé. */
export function dernierFacturable(sponsor, today) {
  if (!estVivant(sponsor) || !estJour(today) || !estJour(sponsor.debut)) return null;
  const hier = ajouterJours(today, -1);
  const d = estJour(sponsor.fin) && sponsor.fin < hier ? sponsor.fin : hier;
  return d < sponsor.debut ? null : d;
}

/** Jours manquants (croissants), ≥ depuis, ≤ dernierFacturable, au plus `max`. */
export function joursAFacturer(sponsor, joursExistants, today, { max = SPONSOR_OUVERT.lotJours, depuis = null } = {}) {
  const fin = dernierFacturable(sponsor, today);
  if (fin === null) return [];
  const existants = joursExistants instanceof Set ? joursExistants : new Set(liste(joursExistants));
  let j = estJour(depuis) && depuis > sponsor.debut ? depuis : sponsor.debut;
  const r = [];
  const limite = Number.isSafeInteger(max) && max >= 0 ? max : SPONSOR_OUVERT.lotJours;
  while (j <= fin && r.length < limite) {
    if (!existants.has(j)) r.push(j);
    j = ajouterJours(j, 1);
  }
  return r;
}

export function idLigne(sponsorId, jour) {
  return `${sponsorId}_${jour}`;
}

/** Document d'une ligne quotidienne (sans id). Lève taux_invalide / montant_invalide si le palier est inutilisable. */
export function ligneQuotidienne(sponsor, jour, { uid, now } = {}) {
  if (!estJour(jour)) throw new ErreurMetier('date_invalide', { champ: 'jour', jour });
  if (typeof uid !== 'string' || uid === '') throw new ErreurMetier('requis', { champ: 'uid' });
  if (!estMs(now)) throw new ErreurMetier('requis', { champ: 'now' });
  const brut = liste(sponsor?.paliers);
  const p = palierAu(sponsor, jour);
  if (!p) {
    const tauxFaux = brut.some((x) => x && !tauxPalierOk(x));
    throw new ErreurMetier(tauxFaux || brut.length === 0 ? 'taux_invalide' : 'montant_invalide', { champ: 'paliers', sponsor: sponsor?.id ?? null });
  }
  const dzd = versDzd(p.budgetUsdCents, p.tauxVente);
  return {
    sponsorId: sponsor.id, clientId: sponsor.clientId, jour,
    estimeUsdCents: p.budgetUsdCents, tauxVente: p.tauxVente, usdCents: p.budgetUsdCents, dzd,
    statut: 'estime', confirmeParUid: null, confirmeLe: null,
    source: 'app', createdAt: now, createdBy: uid, updatedAt: now, updatedBy: uid,
  };
}

/** Confirmation de la dépense réelle d'une ligne : patch + variation de la dette. */
export function confirmationLigne(ligne, usdCents, { uid, now } = {}) {
  if (!Number.isSafeInteger(usdCents)) throw new ErreurMetier('montant_invalide', { champ: 'usdCents' });
  if (usdCents < 0) throw new ErreurMetier('positif_attendu', { champ: 'usdCents' });
  if (usdCents > MAX_USD_CENTS) throw new ErreurMetier('trop_grand', { champ: 'usdCents' });
  if (!tauxOk(ligne?.tauxVente) && !(ligne?.tauxVente === 0 && ligne?.dzd === 0)) throw new ErreurMetier('taux_invalide', { champ: 'tauxVente' });
  const dzd = versDzd(usdCents, ligne.tauxVente);
  return {
    patch: { usdCents, dzd, statut: 'confirme', confirmeParUid: uid, confirmeLe: now, updatedAt: now, updatedBy: uid },
    deltaDzd: dzd - entier(ligne.dzd),
  };
}

/** Totaux d'une liste de lignes (un seul sponsor). */
export function totauxSponsor(lignes) {
  const r = { usdCents: 0, dzd: 0, n: 0, nbEstimes: 0, premierJour: null, dernierJour: null };
  for (const l of liste(lignes)) {
    r.usdCents += entier(l.usdCents);
    r.dzd += entier(l.dzd);
    r.n += 1;
    if (l.statut === 'estime') r.nbEstimes += 1;
    if (estJour(l.jour)) {
      if (r.premierJour === null || l.jour < r.premierJour) r.premierJour = l.jour;
      if (r.dernierJour === null || l.jour > r.dernierJour) r.dernierJour = l.jour;
    }
  }
  return r;
}

/**
 * Lignes qui comptent dans la dette : celles dont le sponsor n'est PAS connu comme clôturé (ou annulé).
 * Un sponsor inconnu (non chargé, lecture refusée) → la ligne COMPTE : on préfère une dette trop haute à une dette effacée.
 */
export function lignesEnDette(lignes, sponsors) {
  const statut = new Map(liste(sponsors).map((s) => [s.id, s.statut]));
  return liste(lignes).filter((l) => {
    const st = statut.get(l.sponsorId);
    return st !== 'cloture' && st !== 'annule';
  });
}

const PLATEFORME_TEXTE = { meta: 'Meta', tiktok: 'TikTok', autre: 'Autre' };
const jjmm = (j) => (estJour(j) ? `${j.slice(8, 10)}/${j.slice(5, 7)}` : '');

/** Libellé (stocké, en français comme toutes les données) de l'opération récapitulative, ≤ 80 caractères. */
export function libelleRecap(sponsor, recap) {
  const p = PLATEFORME_TEXTE[sponsor?.plateforme] ?? '';
  return `Sponsor ouvert ${p} ${jjmm(recap?.du)}→${jjmm(recap?.au)} (${entier(recap?.nbJours)} j)`.replace(/\s+/g, ' ').slice(0, 80);
}

/**
 * Récapitulatif de clôture. Tous les jours debut…fin doivent avoir leur ligne, sauf ceux d'avant `depuis` (verrou de caisse :
 * jamais facturables). `recap.totalDzd` = Σ dzd des lignes (la dette ne bouge pas d'un dinar à la clôture).
 * `saisieOperation` : saisie prête pour core/operations.nouvelleOperation (null si total 0 $ et 0 DA : clôture sans opération).
 */
export function recapCloture(sponsor, lignes, { depuis = null, verrou = null, today, now, maxJours = SPONSOR_OUVERT.maxJoursCloture } = {}) {
  const s = sponsor ?? {};
  if (!estJour(s.debut) || !estJour(s.fin) || s.fin < s.debut) throw new ErreurMetier('date_invalide', { champ: 'fin' });
  if (!estJour(today)) throw new ErreurMetier('date_invalide', { champ: 'today' });
  if (!estMs(now)) throw new ErreurMetier('requis', { champ: 'now' });
  if (joursEntre(s.debut, s.fin) + 1 > maxJours) throw new ErreurMetier('trop_grand', { champ: 'fin', maxJours });
  const parJour = new Map(liste(lignes).filter((l) => l.sponsorId === s.id).map((l) => [l.jour, l]));
  const manquants = [];
  const retenues = [];
  for (let j = s.debut; j <= s.fin; j = ajouterJours(j, 1)) {
    const l = parJour.get(j);
    if (l) retenues.push(l);
    else if (!estJour(depuis) || j >= depuis) manquants.push(j);
  }
  if (manquants.length) throw new ErreurMetier('requis', { champ: 'lignes', jours: manquants.slice(0, 10).join(','), n: manquants.length });
  const tot = totauxSponsor(retenues);
  // LOT4 : fin dans un mois clos → le récapitulatif est daté d'aujourd'hui (les lignes restent toutes exigées).
  const jourRecap = (estJour(depuis) && s.fin < depuis) || (estJour(verrou) && s.fin < verrou) ? today : s.fin;
  const recap = {
    du: s.debut, au: s.fin, nbJours: tot.n, nbEstimes: tot.nbEstimes,
    totalUsdCents: tot.usdCents, totalDzd: tot.dzd, jourRecap,
  };
  if (tot.usdCents === 0 && tot.dzd === 0) return { recap, saisieOperation: null };
  const dateExecution = Math.min(msDe(jourRecap, '12:00'), now);
  return {
    recap,
    saisieOperation: {
      id: idOperationRecap(s.id),
      clientId: s.clientId, clientNom: s.clientNom ?? null, offreId: null,
      libelle: libelleRecap(s, recap),
      plateforme: s.plateforme, comptePubId: s.comptePubId ?? null,
      prixDzd: tot.dzd, budgetUsdCents: tot.usdCents, tauxAchat: s.tauxAchat, dureeJours: 1,
      executePar: s.executePar, lanceMaintenant: true, dateExecution, commandeLe: dateExecution,
      note: `Sponsor ouvert ${s.id} · ${tot.nbEstimes} jour(s) estimé(s)`.slice(0, 500),
      ...champCampagne(s.campagne),      // D44 : le récapitulatif garde le nom de la campagne (recherche, Historique)
      ...champPageId(s.pageId),          // D45 : et la page du sponsor
    },
  };
}

export const idOperationRecap = (sponsorId) => `ope_${sponsorId}`;

/**
 * Mouvements de DETTE postérieurs à `au` (créances à la fin d'une période passée). Le récapitulatif d'un sponsor ouvert est daté du
 * jour de sa clôture (souvent le mois suivant), mais sa dette est née jour par jour : on le remplace par les lignes du sponsor, datées
 * par leur `jour`. Sans les lignes (`lignesSo` absent), il compte à `jourExecution` (fin du sponsor).
 */
export function dettesApres(operations, lignesSo, lignesOuvertes, au) {
  const apres = (j) => estJour(j) && j > au;
  const avecLignes = Array.isArray(lignesSo);
  const ops = [];
  const lignes = liste(lignesOuvertes).filter((l) => apres(l.jour));
  for (const o of liste(operations)) {
    if (!estRecapSponsorOuvert(o)) { if (apres(o.date)) ops.push(o); continue; }
    if (!avecLignes) { if (apres(o.jourExecution ?? o.date)) ops.push(o); continue; }
    if (!compteDansDette(o)) continue;
    const id = o.id.slice('ope_'.length);
    const siennes = liste(lignesSo).filter((l) => l.sponsorId === id && apres(l.jour));
    if (siennes.reduce((s, l) => s + entier(l.dzd), 0) <= entier(o.prixDzd)) lignes.push(...siennes);
    else lignes.push({ ...siennes[0], dzd: entier(o.prixDzd) });   // prix corrigé à la baisse par l'admin
  }
  return { operations: ops, lignes };
}

/** L'opération est-elle le récapitulatif d'un sponsor ouvert ? (id déterministe `ope_so_…`) */
export function estRecapSponsorOuvert(op) {
  return typeof op?.id === 'string' && /^ope_so_/.test(op.id);
}

/** Jour de clôture automatique (arreteJour + délai) ; null si le sponsor n'est pas arrêté. */
export function jourCloture(sponsor, reglages) {
  if (sponsor?.statut !== 'arrete' || !estJour(sponsor.arreteJour)) return null;
  return ajouterJours(sponsor.arreteJour, parametres(reglages).delaiClotureJours);
}

/** Plafond : dette du client ≥ plafondJoursBudget × budget courant (au taux courant). */
export function plafondSponsor(sponsor, client, today, reglages) {
  const p = budgetCourant(sponsor, today);
  const jours = parametres(reglages).plafondJoursBudget;
  const limiteDzd = p ? usdCentsVersDzd(p.budgetUsdCents * jours, p.tauxVente) : 0;
  const detteDzd = entier(client?.soldeDzd);
  return { limiteDzd, detteDzd, jours, atteint: sponsor?.statut === 'actif' && limiteDzd > 0 && detteDzd >= limiteDzd };
}

/** État d'un sponsor pour l'écran : jours manquants, à confirmer, clôture, plafond, alertes. */
export function etatSponsor(sponsor, lignes, client, today, reglages) {
  const prm = parametres(reglages);
  const depuis = reglages?.caisses?.depuis ?? null;
  const siennes = liste(lignes).filter((l) => l.sponsorId === sponsor?.id);
  const existants = new Set(siennes.map((l) => l.jour));
  const dernier = dernierFacturable(sponsor, today);
  const manquants = estVivant(sponsor) ? joursAFacturer(sponsor, existants, today, { max: 100_000, depuis }).length : 0;
  const totaux = totauxSponsor(siennes);
  const clotureLe = jourCloture(sponsor, reglages);
  const plafond = plafondSponsor(sponsor, client, today, reglages);
  const courant = budgetCourant(sponsor, today);
  const margeMin = Number.isFinite(reglages?.margeMinDzdParUsd) ? reglages.margeMinDzdParUsd : DEFAUTS_REGLAGES.margeMinDzdParUsd;
  const alertes = [];
  if (plafond.atteint) alertes.push('plafond');
  if (client?.archive === true && estVivant(sponsor)) alertes.push('client_archive');
  if (estVivant(sponsor) && estJour(sponsor.debut) && estJour(today)
    && joursEntre(sponsor.debut, estJour(sponsor.fin) ? sponsor.fin : today) + 1 >= prm.longueDureeJours) alertes.push('longue_duree');
  if (courant && tauxOk(sponsor?.tauxAchat) && courant.tauxVente - sponsor.tauxAchat < margeMin) alertes.push('marge_faible');
  if (!courant) alertes.push('taux_absent');
  return {
    dernierFacturable: dernier, manquants, aConfirmer: totaux.nbEstimes, totaux, courant,
    misAJourJusquau: totaux.dernierJour,
    clotureLe, clotureDue: clotureLe !== null && estJour(today) && today >= clotureLe,
    plafond, alertes,
  };
}

/** Avertissements (à confirmer à l'écran, jamais bloquants) avant de créer un sponsor ouvert. */
export function avertissementsSponsorOuvert(saisie, { sponsors = [], client = null, reglages = null, today } = {}) {
  const s = saisie ?? {};
  const prm = parametres(reglages);
  const r = [];
  const margeMin = Number.isFinite(reglages?.margeMinDzdParUsd) ? reglages.margeMinDzdParUsd : DEFAUTS_REGLAGES.margeMinDzdParUsd;
  if (tauxOk(s.tauxVente) && tauxOk(s.tauxAchat) && s.tauxVente - s.tauxAchat < margeMin) {
    r.push({ code: 'marge_faible', vars: { marge: Math.round((s.tauxVente - s.tauxAchat) * 100) / 100, min: margeMin } });
  }
  if (tauxOk(s.tauxVente) && (s.tauxVente < prm.tauxClientPlausible.min || s.tauxVente > prm.tauxClientPlausible.max)) {
    r.push({ code: 'taux_inhabituel', vars: { taux: s.tauxVente, min: prm.tauxClientPlausible.min, max: prm.tauxClientPlausible.max } });
  }
  const parJour = budgetOk(s.budgetUsdCents) && tauxOk(s.tauxVente) ? usdCentsVersDzd(s.budgetUsdCents, s.tauxVente) : 0;
  if (estJour(s.debut) && estJour(today) && s.debut < today) {
    const depuis = reglages?.caisses?.depuis ?? null;
    const de = estJour(depuis) && depuis > s.debut ? depuis : s.debut;
    const n = Math.max(0, joursEntre(de, today));
    if (n > 0) r.push({ code: 'rattrapage', vars: { n, dzd: n * parJour } });
  }
  const doublons = liste(sponsors).filter((x) => estVivant(x) && x.clientId === s.clientId && x.plateforme === s.plateforme);
  if (s.clientId && doublons.length) r.push({ code: 'doublon', vars: { n: doublons.length } });
  if (client && parJour > 0) {
    const limite = parJour * prm.plafondJoursBudget;
    if (entier(client.soldeDzd) >= limite) r.push({ code: 'plafond_depasse', vars: { detteDzd: entier(client.soldeDzd), limiteDzd: limite } });
  }
  return r;
}

/** Pour « À faire » : lignes encore estimées des sponsors vivants. */
export function sponsorsAConfirmer(sponsors, lignes) {
  const vivants = new Set(liste(sponsors).filter(estVivant).map((s) => s.id));
  const aConf = liste(lignes).filter((l) => l.statut === 'estime' && vivants.has(l.sponsorId));
  let plusAncien = null;
  for (const l of aConf) if (estJour(l.jour) && (plusAncien === null || l.jour < plusAncien)) plusAncien = l.jour;
  return { nbLignes: aConf.length, nbSponsors: new Set(aConf.map((l) => l.sponsorId)).size, plusAncien };
}

/** Lignes d'historique du client : UNE ligne regroupée par sponsor ouvert (lignes déjà filtrées par lignesEnDette). */
export function regrouperParSponsor(lignes, clientId) {
  const m = new Map();
  for (const l of liste(lignes)) {
    if (clientId !== undefined && l.clientId !== clientId) continue;
    const x = m.get(l.sponsorId) ?? [];
    x.push(l);
    m.set(l.sponsorId, x);
  }
  return [...m.entries()].map(([sponsorId, ls]) => ({ sponsorId, ...totauxSponsor(ls) }));
}

/**
 * Changement du taux client (DA/$) d'un sponsor ouvert, dirigeant ou équipe. `portee` :
 *  - 'avenir' : un palier à partir de demain (budget en vigueur) ; aucun jour facturé ne change.
 *  - 'tout'   : tous les paliers et les lignes des mois ouverts au nouveau taux ; les mois clos gardent l'ancien.
 * → {lignes: [{id, tauxVente, dzd}], paliers, avantDzd, apresDzd, delta, nbClos, du, ancienTaux, parJourAvant, parJourApres}
 */
export function planTaux(sponsor, lignes, { tauxVente, portee, today, depuis = null, verrou = null, uid, now } = {}) {
  if (!tauxOk(tauxVente) || tauxVente < 100) throw new ErreurMetier('taux_invalide', { champ: 'taux' });
  if (!estVivant(sponsor) || (portee === 'avenir' && sponsor.statut !== 'actif')) {
    throw new ErreurMetier('transition_interdite', { champ: 'statut', statut: sponsor?.statut ?? null });
  }
  const courant = budgetCourant(sponsor, today);
  if (!courant) throw new ErreurMetier('taux_invalide', { champ: 'paliers' });
  const siennes = liste(lignes).filter((l) => l.sponsorId === sponsor.id);
  const ouverte = (j) => !(estJour(depuis) && j < depuis) && !(estJour(verrou) && j < verrou);
  const tout = portee === 'tout';
  const changees = tout
    ? siennes.filter((l) => ouverte(l.jour) && l.tauxVente !== tauxVente).map((l) => ({ id: l.id, tauxVente, dzd: usdCentsVersDzd(l.usdCents, tauxVente) }))
    : [];
  const du = tout ? null : ajouterJours(today, 1);
  const paliers = tout
    ? sponsor.paliers.map((p) => ({ ...p, tauxVente }))
    : [...sponsor.paliers, { du, budgetUsdCents: courant.budgetUsdCents, tauxVente, parUid: uid, le: now }];
  const identique = tout ? changees.length === 0 && sponsor.paliers.every((p) => p.tauxVente === tauxVente) : courant.tauxVente === tauxVente;
  if (identique) throw new ErreurMetier('taux_identique', { champ: 'taux' });
  if (paliers.length > 100) throw new ErreurMetier('trop_grand', { champ: 'paliers' });
  const avantDzd = siennes.reduce((s, l) => s + entier(l.dzd), 0);
  const delta = changees.reduce((s, c) => s + c.dzd - entier(siennes.find((l) => l.id === c.id).dzd), 0);
  return {
    lignes: changees, paliers, avantDzd, apresDzd: avantDzd + delta, delta, du, ancienTaux: courant.tauxVente,
    nbClos: tout ? siennes.filter((l) => !ouverte(l.jour)).length : 0,
    parJourAvant: usdCentsVersDzd(courant.budgetUsdCents, courant.tauxVente), parJourApres: usdCentsVersDzd(courant.budgetUsdCents, tauxVente),
  };
}
