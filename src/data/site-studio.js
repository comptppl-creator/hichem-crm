// =============================================================================
// src/data/site-studio.js — Pont du site de réservation du studio : état partagé par les écrans (ARCHITECTURE §39).
//
// Un seul pont par navigateur. `configurer(reglages)` le démarre quand Réglages › Studio › « Site de réservation » est complet
// (sinon il s'arrête : état « inactif »). Il garde en mémoire les commandes du site (lecture seule), leur état dans le CRM
// (`liaisons`) et prévient les écrans (`surChangement`). À chaque nouvelle liste de commandes, il fait avancer — en arrière-plan
// et sans jamais bloquer — ce qui peut l'être sans choix humain : acompte, puis vente quand la prestation est rendue.
//
// Interface injectable (tests : Firebase est inaccessible) : avant le démarrage de l'application,
//   globalThis.__HICHEM_SITE__ = { creer(config) → fournisseur }   (voir site-firebase.js pour l'interface du fournisseur).
// =============================================================================
import {
  reglagesSite, configFirebaseSite, commandeDepuis, alertesSite, resteSite, alerteArgentAnnulation, remboursementDejaSaisi,
  idRemboursementSite, jourOuvert, jourAcompte,
} from '../core/pont-site.js';
import { jourDe } from '../core/dates.js';
import * as R from './site-rembourses.js';
import * as Me from './metier.js';
import { chargerRdv } from './studio.js';
import { creerFournisseurFirebase } from './site-firebase.js';
import * as L from './site-liaison.js';
import * as M from './site-masquees.js';
import { sessionCourante } from './session.js';

const abonnes = new Set();
let fournisseur = null;
let arret = null;
let signature = '';
let cfg = reglagesSite(null);
let depuis = null;
let etat = { etat: 'inactif', email: '', erreur: '', commandes: [], liaisons: new Map(), ecriture: '' };
let enCours = null;
let encore = false;
// Annulations supprimées par CE compte : null tant que la liste n'est pas lue.
let masquees = null;
let arretMasquees = null;
// Rendez-vous du CRM aux jours des commandes à venir (pour signaler un créneau pris deux fois).
let rdvCrm = [];
let reglagesCrm = null;
// Alertes d'argent fermées par « Remboursé » (pour tout le monde).
let rembourses = new Map();
let arretRembourses = null;

const maintenant = () => Date.now();
const emettre = (patch = {}) => {
  etat = { ...etat, ...patch };
  for (const cb of [...abonnes]) { try { cb(etat); } catch { /* abonné fautif ignoré */ } }
};

/** Copie de l'état courant (lecture synchrone pour les écrans). */
export function instantane() { return { ...etat, masquees, rembourses, config: { ...cfg } }; }
export function surChangement(cb) { abonnes.add(cb); return () => abonnes.delete(cb); }
export const estConfigure = () => cfg.complete;

function creerFournisseur(config) {
  const injecte = globalThis.__HICHEM_SITE__;
  return injecte && typeof injecte.creer === 'function' ? injecte.creer(config) : creerFournisseurFirebase(config);
}

/** Alertes automatiques du site (clés stables) à partir de l'état courant. */
export function alertesDuSite({ now, today, estAdmin }) {
  return alertesSite({ commandes: etat.commandes, liaisons: etat.liaisons, etat: etat.etat, now, today, estAdmin, depuis, rdvCrm, reglages: reglagesCrm })
    // « Supprimer l'alerte » (par compte) ne masque jamais l'argent ; « Remboursé » (pour tous) ferme l'alerte d'argent.
    .filter((a) => !(a.type === 'site_annulee' && masquees?.has(a.refId))
      && !(rembourses.has(a.refId) && remboursable(a.type, a.refId)));
}

/** Cette alerte porte-t-elle le bouton « Remboursé » ? */
export function remboursable(type, orderId) {
  return alerteArgentAnnulation(type, commande(orderId), etat.liaisons.get(orderId) ?? null);
}

/** Démarre, redémarre ou arrête le pont selon les réglages (idempotent : même configuration = rien ne change). */
export async function configurer(reglages) {
  const nouveau = reglagesSite(reglages);
  const sig = nouveau.complete ? JSON.stringify([configFirebaseSite(nouveau), globalThis.__HICHEM_SITE__ ? 'injecte' : 'firebase']) : '';
  cfg = nouveau;
  depuis = reglages?.caisses?.depuis ?? null;
  reglagesCrm = reglages ?? null;
  if (sig === signature) { if (sig) emettre({}); return; }
  await arreter();
  signature = sig;
  if (!sig) { emettre({ etat: 'inactif', email: '', erreur: '', commandes: [], liaisons: new Map() }); return; }
  emettre({ etat: 'chargement', email: '', erreur: '', commandes: [], liaisons: new Map() });
  const uid = sessionCourante()?.uid;
  if (uid) arretMasquees = M.ecouter(uid, (ids) => { masquees = ids; emettre({}); });
  arretRembourses = R.ecouter((m) => { rembourses = m; emettre({}); });
  fournisseur = creerFournisseur(configFirebaseSite(nouveau));
  arret = fournisseur.ecouter((s) => surFournisseur(s));
}

export async function arreter() {
  const f = fournisseur; const a = arret;
  fournisseur = null; arret = null; signature = '';
  arretMasquees?.(); arretMasquees = null; masquees = null;
  arretRembourses?.(); arretRembourses = null; rembourses = new Map();
  if (typeof a === 'function') { try { a(); } catch { /* ignoré */ } }
  if (f && typeof f.arreter === 'function') { try { await f.arreter(); } catch { /* ignoré */ } }
  emettre({ etat: 'inactif', email: '', erreur: '', commandes: [], liaisons: new Map() });
}

function surFournisseur(s) {
  const commandes = s.commandes ? s.commandes.map((x) => commandeDepuis(x.id, x.donnees)).filter(Boolean) : [];
  const etatPont = { non_relie: 'non_relie', chargement: 'chargement', actif: 'actif', refuse: 'refuse', erreur: 'erreur' }[s.etat] ?? 'erreur';
  emettre({ etat: etatPont, email: s.email ?? '', erreur: s.erreur ?? '', commandes, ...(etatPont === 'actif' ? {} : { liaisons: new Map() }) });
  if (etatPont === 'actif') reconcilier();
}

export async function connecter() {
  if (!fournisseur) return { ok: false, code: 'inactif' };
  return fournisseur.connecter();
}
export async function deconnecter() { if (fournisseur) await fournisseur.deconnecter(); }

// ---------------------------------------------------------------------------
// Liaison avec le CRM
// ---------------------------------------------------------------------------
/** Relit l'état des commandes dans le CRM (lectures bornées) et fait avancer ce qui n'attend aucun choix. Jamais d'exception. */
export function reconcilier() {
  if (enCours) { encore = true; return enCours; }
  enCours = (async () => {
    try {
      const now = maintenant();
      let liaisons = await L.lireLiaisons(etat.commandes, now);
      let ecrit = false;
      for (const c of [...etat.commandes].sort((a, b) => a.acompteLe - b.acompteLe)) {
        try {
          const r = await L.avancer(c, liaisons.get(c.id) ?? null, { caisse: cfg.caisseAcompte, depuis, now });
          if (r.fait.length) { liaisons.set(c.id, r.liaison); ecrit = true; }
        } catch { /* une commande en échec ne bloque pas les autres : elle sera retentée à la prochaine liste */ }
      }
      if (ecrit) liaisons = await L.lireLiaisons(etat.commandes, maintenant());
      await lireRdvCrm(now);
      emettre({ liaisons, ecriture: '' });
    } catch { /* lecture refusée (règles non publiées) ou hors ligne : le planning reste lisible */ }
  })().finally(() => { enCours = null; if (encore) { encore = false; reconcilier(); } });
  return enCours;
}

async function lireRdvCrm(now) {
  const today = jourDe(now);
  const jours = etat.commandes.filter((c) => c.statut === 'confirmed')
    .flatMap((c) => c.lignes.map((l) => l.rdv?.date)).filter((d) => d && d >= today).sort();
  try { rdvCrm = jours.length ? await chargerRdv({ du: jours[0], au: jours[jours.length - 1] }) : []; } catch { rdvCrm = []; }
}

/** « Supprimer l'alerte » : masque une annulation pour ce compte seulement. */
export async function masquerAnnulation(orderId) {
  const uid = sessionCourante()?.uid;
  if (uid) await M.masquer(uid, orderId);
}

const commande = (id) => etat.commandes.find((c) => c.id === id) ?? null;

/**
 * « Remboursé » : ce qu'il faut demander avant de confirmer (rien n'est écrit ici). `cas` :
 *  'ferme' (déjà fait par un compte) · 'deja' (remboursement déjà saisi) · 'choisir_client' · 'rembourser' · 'rien'.
 */
export async function preparerRemboursement(orderId, { clientId = null } = {}) {
  const c = commande(orderId);
  if (!c || c.statut !== 'cancelled') return null;
  if (await R.lire(orderId)) return { cas: 'ferme' };
  const now = maintenant();
  const lu = await L.lireAcompte(c);
  let cid = lu.acompte?.clientId ?? clientId;
  if (!lu.acompte) {
    if (lu.annule) return { cas: 'rien', raison: 'acompte_annule', commande: c };
    if (lu.departCaisses && jourAcompte(c, now) < lu.departCaisses) return { cas: 'rien', raison: 'ancienne', commande: c };
    if (c.acompteDzd <= 0) return { cas: 'rien', raison: 'sans_acompte', commande: c };
    if (!cid) {
      const trouves = await L.clientsDuTelephone(c);
      if (trouves.length === 1) cid = trouves[0].id;
      else return { cas: 'choisir_client', commande: c, possibles: trouves };
    }
  }
  const s = await Me.soldeRecalcule(cid);
  if (!s) return { cas: 'choisir_client', commande: c, possibles: await L.clientsDuTelephone(c) };
  const pris = await R.remboursementsPris();
  const acompte = lu.acompte?.montantDzd ?? c.acompteDzd;
  const fait = remboursementDejaSaisi(s.remboursements, { ...c, acompteDzd: acompte }, { pris });
  // Avance après enregistrement de l'acompte, s'il manque encore.
  const avance = Math.max(0, -(s.solde - (lu.acompte ? 0 : c.acompteDzd)));
  const montantMax = Math.min(avance, acompte);
  const base = { commande: c, client: s.client, montantMax, caisse: cfg.caisseAcompte,
    dateAcompte: lu.acompte ? null : jourOuvert(jourAcompte(c, now), lu.ouvert) };
  if (fait) return { ...base, cas: 'deja', remboursement: fait };
  if (montantMax < 1) return { ...base, cas: 'rien', raison: 'sans_avance' };
  return { ...base, cas: 'rembourser' };
}

/** Confirmation : enregistre l'acompte s'il manque, puis « Rendre l'avance » + fermeture, en une transaction. */
export async function rembourser(orderId, { clientId, montantDzd, caisse, motif }) {
  const c = commande(orderId);
  if (!c) return null;
  if (await R.lire(orderId)) return { fait: false };
  const now = maintenant();
  const lu = await L.lireAcompte(c);
  if (!lu.acompte) await L.enregistrerAcompte(c, clientId, { caisse: cfg.caisseAcompte, now });
  const id = idRemboursementSite(orderId);
  await Me.enregistrerRemboursement({ id, clientId: lu.acompte?.clientId ?? clientId, caisse, montantDzd, date: jourDe(now), motif, siteCommande: orderId });
  const fiche = await R.lire(orderId);
  await reconcilier();
  return { fait: !!fiche && fiche.remboursementId === id && fiche.montantDzd === montantDzd && fiche.caisse === caisse, fiche };
}

/** Ferme l'alerte sans écriture de caisse (`remboursement` : celui déjà saisi, sinon rien n'est à écrire). */
export async function fermerSansEcriture(orderId, { remboursement = null, clientId = null } = {}) {
  return Me.fermerAlerteSite(remboursement
    ? { commande: orderId, mode: 'deja', montantDzd: remboursement.montantDzd, caisse: remboursement.caisse, clientId: remboursement.clientId, remboursementId: remboursement.id }
    : { commande: orderId, mode: 'sans_ecriture', clientId });
}

/** Choix « créer la fiche » depuis la fenêtre « Remboursé ». */
export const creerClient = (orderId) => L.creerClientDuSite(commande(orderId));

/** Clients du CRM correspondant au téléphone de la commande (choix humain si 0 ou plusieurs). */
export async function clientsPossibles(orderId) {
  const c = commande(orderId);
  return c ? L.clientsDuTelephone(c) : [];
}

/** Relie la commande à un client existant (écrit l'acompte, puis la vente si la prestation est rendue). */
export async function lier(orderId, clientId) {
  const c = commande(orderId);
  if (!c) return null;
  const r = await L.avancer(c, etat.liaisons.get(orderId) ?? null, { clientId, caisse: cfg.caisseAcompte, depuis, now: maintenant() });
  await reconcilier();
  return r;
}

/** Crée la fiche client (après confirmation de l'utilisateur) puis relie. */
export async function creerEtLier(orderId) {
  const c = commande(orderId);
  if (!c) return null;
  const id = await L.creerClientDuSite(c);
  return lier(orderId, id);
}

export async function encaisserReste(orderId, saisie) {
  const c = commande(orderId);
  if (!c) return null;
  // Relecture juste avant d'écrire : le reste a pu être encaissé sur un autre appareil depuis la dernière liste du site.
  const liaisons = await L.lireLiaisons([c], maintenant());
  const id = await L.encaisserReste(c, liaisons.get(orderId) ?? null, { ...saisie, now: maintenant() });
  await reconcilier();
  return id;
}

export const resteDe = (orderId) => { const c = commande(orderId); return c ? resteSite(c, etat.liaisons.get(orderId) ?? null) : null; };

/** Tests : remet le module à zéro. */
export async function _reinitialiser() { await arreter(); etat = { etat: 'inactif', email: '', erreur: '', commandes: [], liaisons: new Map(), ecriture: '' }; abonnes.clear(); cfg = reglagesSite(null); depuis = null; }
