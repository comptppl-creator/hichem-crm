// =============================================================================
// src/data/studio.js — Section Studio : lectures et écritures transactionnelles (ARCHITECTURE §14).
//
// Collections : rdvStudio, rdvStudioJours/{jour} (index des créneaux, anti-chevauchement), shootingsStudio,
// studioReglages/general. Argent : collections EXISTANTES, mêmes validateurs et même cache de solde que metier.js :
//   - un versement = un document `encaissements` (diminue la dette du client) + sa trace dans `versements` ;
//   - la vente (`ventes`, type studio / shooting : dette + CA) est créée quand la prestation est rendue
//     (rendez-vous « terminé », shooting « livré ») si le prix est fixé (décision D20).
// Chaque écriture se fait dans UNE transaction (avec la ligne de journal) : pas de demi-écriture.
// =============================================================================
import { db } from './firebase.js';
import * as S from './sdk.js';
import { sessionRequise } from './session.js';
import { creerRepo } from './repo.js';
import { journaliser } from './metier.js';
import { depuisFirestore, traduireErreur, versDoc, versFirestore } from './outils.js';
import { fusionnerReglages } from '../core/constants.js';
import { ErreurMetier } from '../core/erreurs.js';
import { nouvelId, idSur } from '../core/ids.js';
import { jourDe, ajouterJours } from '../core/dates.js';
import { validerEncaissement, validerVente } from '../core/validation.js';
import { nouveauSolde } from '../core/debts.js';
import {
  reglagesStudio, minutesDe, conflitRdv, creneauxVersListe, indexApres, validerRdv, validerShooting, erreurVersement,
  transitionRdvPermise, venteNecessaire, libelleVente, STATUTS_SHOOTING, STATUTS_SHOOTING_OUVERTS, STATUT_SHOOTING_ANNULE, transitionShootingPermise, rembourseDepuisVersement,
} from '../core/studio.js';

// >>> LOT 5 : journal des modifications
import { transactionSuivie } from './journal-modifs.js';
// <<< LOT 5
const ref = (col, id) => S.doc(db, col, id);
const rdvRepo = creerRepo('rdvStudio');
const shootRepo = creerRepo('shootingsStudio');

function contexte() {
  const s = sessionRequise();
  const now = Date.now();
  return { s, uid: s.uid, now, today: jourDe(now) };
}
async function transaction(corps) {
  try { return await transactionSuivie(corps, { maxAttempts: 30 }); } catch (e) { throw traduireErreur(e); }
}
function exiger(res) {
  if (!res.ok) { const e = res.erreurs[0]; throw new ErreurMetier(e.code, { champ: e.champ, erreurs: res.erreurs }); }
}
function idChoisi(id, prefixe) {
  if (id === undefined || id === null) return nouvelId(prefixe);
  if (typeof id !== 'string' || !idSur(id)) throw new ErreurMetier('valeur_inconnue', { champ: 'id' });
  return id;
}
async function lireDoc(tx, col, id, erreur) {
  const snap = await tx.get(ref(col, id));
  if (!snap.exists()) throw erreur ?? new ErreurMetier('inconnue', { col, id });
  return versDoc(snap);
}
const lireClient = (tx, id) => lireDoc(tx, 'clients', id, new ErreurMetier('client_introuvable', { id }));
async function lireDepuis(tx) {
  const snap = await tx.get(ref('settings', 'general'));
  return fusionnerReglages(snap.exists() ? depuisFirestore(snap.data()) : null)?.caisses?.depuis ?? null;
}
async function lireReglagesStudioTx(tx) {
  const snap = await tx.get(ref('studioReglages', 'general'));
  return reglagesStudio(snap.exists() ? snap.data() : null);
}
async function lireIndex(tx, jour) {
  const snap = await tx.get(ref('rdvStudioJours', jour));
  return snap.exists() ? (snap.data().creneaux ?? {}) : {};
}
const metaCreation = (ctx) => ({ source: 'app', createdAt: ctx.now, createdBy: ctx.uid, updatedAt: ctx.now, updatedBy: ctx.uid });
const metaMaj = (ctx) => ({ updatedAt: ctx.now, updatedBy: ctx.uid });
const ecrireIndex = (tx, ctx, jour, creneaux) => tx.set(ref('rdvStudioJours', jour), { creneaux, ...metaMaj(ctx) });

function appliquerSolde(tx, client, delta, ctx) {
  if (!delta) return;
  const n = nouveauSolde(client, delta, ctx.today);
  client.soldeDzd = n.soldeDzd;
  client.detteDepuis = n.detteDepuis;
  tx.update(ref('clients', client.id), { soldeDzd: n.soldeDzd, detteDepuis: n.detteDepuis, ...metaMaj(ctx) });
}

/** Écrit l'encaissement d'un versement (validé comme tout encaissement) ; renvoie la trace à ranger dans `versements`. */
function ecrireVersement(tx, ctx, { client, paiement, depuis, note }) {
  const e = { clientId: client.id, date: ctx.today, caisse: paiement.caisse, montantDzd: paiement.montantDzd,
    montantUsdCents: paiement.caisse === 'usdt' ? paiement.montantUsdCents : 0, note };
  exiger(validerEncaissement(e, { depuis }));
  const idEnc = nouvelId('enc');
  tx.set(ref('encaissements', idEnc), versFirestore({
    clientId: client.id, clientNom: client.nom, date: e.date, caisse: e.caisse, montantDzd: e.montantDzd,
    montantUsdCents: e.montantUsdCents, operationId: null, note: note.slice(0, 300), ...metaCreation(ctx),
  }));
  appliquerSolde(tx, client, -e.montantDzd, ctx);
  return { encaissementId: idEnc, montantDzd: e.montantDzd, date: e.date, caisse: e.caisse };
}

/** Crée la vente (type studio | shooting) de la prestation rendue ; renvoie son id. */
function ecrireVente(tx, ctx, { client, doc, genre, depuis }) {
  const v = { clientId: client.id, date: ctx.today, type: genre === 'rdv' ? 'studio' : 'shooting',
    libelle: libelleVente(genre, doc), prixDzd: doc.prixDzd, note: '' };
  exiger(validerVente(v, { depuis }));
  const idVente = nouvelId('ven');
  tx.set(ref('ventes', idVente), versFirestore({ ...v, clientNom: client.nom, ...metaCreation(ctx) }));
  appliquerSolde(tx, client, v.prixDzd, ctx);
  return idVente;
}

const montantOuZero = (v) => (v === null || v === undefined || v === '' ? 0 : v);
const champsRdv = (s, client) => {
  const debut = minutesDe(s.heure);
  return {
    clientId: client.id, clientNom: client.nom ?? '', telephone: s.telephone ?? client.telephone ?? '', date: s.date,
    heure: s.heure, dureeMin: s.dureeMin, debut, fin: debut + s.dureeMin, type: s.type ?? '',
    prixDzd: montantOuZero(s.prixDzd), note: s.note ?? '',
  };
};

// ---------------------------------------------------------------------------
// Réglages
// ---------------------------------------------------------------------------
export async function lireReglagesStudio() {
  try {
    const snap = await S.getDoc(ref('studioReglages', 'general'));
    return reglagesStudio(snap.exists() ? snap.data() : null);
  } catch (e) { throw traduireErreur(e); }
}
export async function enregistrerReglagesStudio(r) {
  const ctx = contexte();
  const propre = reglagesStudio(r);
  if (propre.ouverture !== r.ouverture || propre.fermeture !== r.fermeture) throw new ErreurMetier('heure_invalide', { champ: 'fermeture' });
  if (propre.dureeDefautMin !== r.dureeDefautMin) throw new ErreurMetier('valeur_inconnue', { champ: 'dureeDefautMin' });
  try { await S.setDoc(ref('studioReglages', 'general'), { ...propre, ...metaMaj(ctx) }); } catch (e) { throw traduireErreur(e); }
}

// ---------------------------------------------------------------------------
// Lectures (bornées : une période, ou les fiches encore ouvertes)
// ---------------------------------------------------------------------------
export async function chargerRdv({ du, au }) {
  return rdvRepo.list({ where: [['date', '>=', du], ['date', '<=', au]], orderBy: [['date', 'asc']], limit: 500 });
}
/** Fiches ouvertes (toutes) + fiches dont la remise tombe dans la période. */
export async function chargerShootings({ du, au }) {
  const [ouverts, periode] = await Promise.all([
    shootRepo.list({ where: [['statut', 'in', STATUTS_SHOOTING_OUVERTS]], limit: 500 }),
    shootRepo.list({ where: [['dateRemise', '>=', du], ['dateRemise', '<=', au]], limit: 500 }),
  ]);
  const m = new Map();
  for (const d of [...ouverts, ...periode]) m.set(d.id, d);
  return [...m.values()];
}
/** Données des alertes de l'accueil : rendez-vous d'aujourd'hui à J+2, shootings ouverts. */
export async function chargerAlertesStudio(today) {
  const [rdvs, shootings] = await Promise.all([
    rdvRepo.list({ where: [['date', '>=', today], ['date', '<=', ajouterJours(today, 2)]], limit: 200 }),
    shootRepo.list({ where: [['statut', 'in', STATUTS_SHOOTING_OUVERTS]], limit: 500 }),
  ]);
  return { rdvs, shootings };
}

// ---------------------------------------------------------------------------
// Rendez-vous studio
// ---------------------------------------------------------------------------
function erreurConflit(c) {
  return new ErreurMetier('doublon', { champ: 'heure', conflit: { id: c.id, debut: c.debut, fin: c.fin } });
}

/** Réserve un créneau. `versement` facultatif : {caisse, montantDzd, montantUsdCents}. Renvoie l'id. */
export async function creerRdv(saisie, { versement = null } = {}) {
  const ctx = contexte();
  const id = idChoisi(saisie?.id, 'rdv');
  return transaction(async (tx) => {
    if ((await tx.get(ref('rdvStudio', id))).exists()) return id;
    const client = await lireClient(tx, saisie?.clientId ?? '__absent__');
    const reglages = await lireReglagesStudioTx(tx);
    const s = { ...saisie, premierVersementDzd: versement?.montantDzd ?? null };
    exiger(validerRdv(s));
    const creneaux = await lireIndex(tx, s.date);
    const depuis = versement ? await lireDepuis(tx) : null;
    const c = conflitRdv({ id, date: s.date, heure: s.heure, dureeMin: s.dureeMin }, creneauxVersListe(creneaux, s.date), reglages);
    if (c) throw erreurConflit(c);
    const champs = champsRdv(s, client);
    const versements = versement ? [ecrireVersement(tx, ctx, { client, paiement: versement, depuis, note: '' })] : [];
    tx.set(ref('rdvStudio', id), versFirestore({ ...champs, versements, statut: 'confirme', venteId: null, ...metaCreation(ctx) }));
    ecrireIndex(tx, ctx, s.date, indexApres(creneaux, id, champs));
    journaliser(tx, 'studio.rdv.creer', 'rdvStudio', id, { client: client.id, date: s.date, heure: s.heure });
    return id;
  });
}

/** Modifie date / heure / durée / type / note / téléphone / prix (prix et client figés une fois la vente posée). */
export async function modifierRdv(id, patch) {
  const ctx = contexte();
  return transaction(async (tx) => {
    const r = await lireDoc(tx, 'rdvStudio', id);
    const clientId = patch.clientId ?? r.clientId;
    if (clientId !== r.clientId && (r.versements?.length || r.venteId)) throw new ErreurMetier('refuse', { champ: 'clientId' });
    if (patch.prixDzd !== undefined && patch.prixDzd !== r.prixDzd && r.venteId) throw new ErreurMetier('refuse', { champ: 'prixDzd' });
    const client = await lireClient(tx, clientId);
    const reglages = await lireReglagesStudioTx(tx);
    const s = { ...r, ...patch, clientId };
    exiger(validerRdv(s));
    const ancien = r.statut !== 'annule' ? await lireIndex(tx, r.date) : {};
    const nouveau = s.date === r.date ? ancien : await lireIndex(tx, s.date);
    const champs = champsRdv(s, client);
    if (r.statut !== 'annule') {
      const c = conflitRdv({ id, date: s.date, heure: s.heure, dureeMin: s.dureeMin }, creneauxVersListe(nouveau, s.date), reglages);
      if (c) throw erreurConflit(c);
    }
    if (champs.prixDzd > 0 && champs.prixDzd < (r.versements ?? []).reduce((x, v) => x + (v.montantDzd ?? 0), 0)) {
      throw new ErreurMetier('positif_attendu', { champ: 'prixDzd' });
    }
    // Terminé sans prix puis prix ajouté (admin) : la vente naît maintenant (D20), sinon l'acompte resterait en avance.
    const vente = venteNecessaire({ ...champs, venteId: r.venteId }, r.statut);
    const depuis = vente ? await lireDepuis(tx) : null;
    const venteId = vente ? ecrireVente(tx, ctx, { client, doc: champs, genre: 'rdv', depuis }) : null;
    tx.update(ref('rdvStudio', id), versFirestore({ ...champs, ...(venteId ? { venteId } : {}), ...metaMaj(ctx) }));
    if (r.statut !== 'annule') {
      if (s.date !== r.date) ecrireIndex(tx, ctx, r.date, indexApres(ancien, id, null));
      ecrireIndex(tx, ctx, s.date, indexApres(nouveau, id, champs));
    }
    journaliser(tx, 'studio.rdv.modifier', 'rdvStudio', id, { date: s.date, heure: s.heure });
  });
}

/** D2 : refuse de réactiver une fiche dont le client a été remboursé (lu avant la transaction : requête par client). */
async function refuserSiRembourse(col, id) {
  const snap = await S.getDoc(ref(col, id));
  if (!snap.exists()) return;
  const r = snap.data();
  if (r.statut !== 'annule') return;
  const rendus = await S.getDocs(S.query(S.collection(db, 'remboursements'), S.where('clientId', '==', r.clientId)));
  if (rembourseDepuisVersement(r, rendus.docs.map((d) => ({ id: d.id, ...d.data() })))) {
    throw new ErreurMetier('refuse', { raison: 'reactivation_rembourse' });
  }
}

/** confirme → termine (vente) | annule (créneau libéré) ; annule → confirme (si le créneau est encore libre). */
export async function changerStatutRdv(id, vers) {
  const ctx = contexte();
  if (vers === 'confirme') await refuserSiRembourse('rdvStudio', id);
  return transaction(async (tx) => {
    const r = await lireDoc(tx, 'rdvStudio', id);
    if (!transitionRdvPermise(r.statut, vers)) throw new ErreurMetier('transition_interdite', { de: r.statut, vers });
    const patch = { statut: vers, ...metaMaj(ctx) };
    const creneaux = await lireIndex(tx, r.date);
    const vente = venteNecessaire(r, vers);
    const client = vente ? await lireClient(tx, r.clientId) : null;
    const depuis = vente ? await lireDepuis(tx) : null;
    if (vers === 'confirme') {
      const reglages = await lireReglagesStudioTx(tx);
      const c = conflitRdv({ id, date: r.date, heure: r.heure, dureeMin: r.dureeMin }, creneauxVersListe(creneaux, r.date), reglages);
      if (c) throw erreurConflit(c);
      ecrireIndex(tx, ctx, r.date, indexApres(creneaux, id, { debut: r.debut, fin: r.fin }));
    }
    if (vers === 'annule') ecrireIndex(tx, ctx, r.date, indexApres(creneaux, id, null));
    if (vente) patch.venteId = ecrireVente(tx, ctx, { client, doc: r, genre: 'rdv', depuis });
    tx.update(ref('rdvStudio', id), patch);
    journaliser(tx, `studio.rdv.${vers}`, 'rdvStudio', id, { vente: patch.venteId ?? null });
  });
}

/** Suppression (admin) : seulement sans versement ni vente (sinon : annuler, l'argent reste compté). */
export async function supprimerRdv(id) {
  const ctx = contexte();
  if (!ctx.s.estAdmin) throw new ErreurMetier('refuse', { raison: 'admin_requis' });
  return transaction(async (tx) => {
    const r = await lireDoc(tx, 'rdvStudio', id);
    if ((r.versements ?? []).length || r.venteId) throw new ErreurMetier('refuse', { raison: 'argent_lie' });
    if (r.statut !== 'annule') ecrireIndex(tx, ctx, r.date, indexApres(await lireIndex(tx, r.date), id, null));
    tx.delete(ref('rdvStudio', id));
    journaliser(tx, 'studio.rdv.supprimer', 'rdvStudio', id, { date: r.date });
  });
}

// ---------------------------------------------------------------------------
// Versement (rendez-vous ou shooting)
// ---------------------------------------------------------------------------
const COL = { rdv: 'rdvStudio', shooting: 'shootingsStudio' };

/** Ajoute un versement : encaissement du client + trace sur la fiche, dans la même transaction. */
export async function verserStudio(genre, id, paiement) {
  const ctx = contexte();
  const col = COL[genre];
  if (!col) throw new ErreurMetier('valeur_inconnue', { champ: 'genre' });
  return transaction(async (tx) => {
    const r = await lireDoc(tx, col, id);
    if (r.statut === 'annule') throw new ErreurMetier('transition_interdite', { statut: r.statut });
    const code = erreurVersement(r, paiement?.montantDzd);
    if (code) throw new ErreurMetier(code, { champ: 'montantDzd' });
    const client = await lireClient(tx, r.clientId);
    const depuis = await lireDepuis(tx);
    const v = ecrireVersement(tx, ctx, { client, paiement, depuis, note: '' });
    tx.update(ref(col, id), { versements: [...(r.versements ?? []), v], ...metaMaj(ctx) });
    journaliser(tx, `studio.${genre}.verser`, col, id, { client: client.id, montant: v.montantDzd, caisse: v.caisse });
    return v.encaissementId;
  });
}

// ---------------------------------------------------------------------------
// Shooting produits
// ---------------------------------------------------------------------------
const champsShooting = (s, client) => ({
  clientId: client.id, clientNom: client.nom ?? '', telephone: s.telephone ?? client.telephone ?? '', produit: s.produit,
  dateShooting: s.dateShooting || null, dateRemise: s.dateRemise, prixDzd: montantOuZero(s.prixDzd), note: s.note ?? '',
});

export async function creerShooting(saisie, { versement = null } = {}) {
  const ctx = contexte();
  const id = idChoisi(saisie?.id, 'sht');
  return transaction(async (tx) => {
    if ((await tx.get(ref('shootingsStudio', id))).exists()) return id;
    const client = await lireClient(tx, saisie?.clientId ?? '__absent__');
    const s = { ...saisie, premierVersementDzd: versement?.montantDzd ?? null };
    exiger(validerShooting(s));
    const depuis = versement ? await lireDepuis(tx) : null;
    const versements = versement ? [ecrireVersement(tx, ctx, { client, paiement: versement, depuis, note: '' })] : [];
    tx.set(ref('shootingsStudio', id), versFirestore({
      ...champsShooting(s, client), versements, statut: 'a_faire', livreLe: null, venteId: null, ...metaCreation(ctx),
    }));
    journaliser(tx, 'studio.shooting.creer', 'shootingsStudio', id, { client: client.id, remise: s.dateRemise });
    return id;
  });
}

export async function modifierShooting(id, patch) {
  const ctx = contexte();
  return transaction(async (tx) => {
    const r = await lireDoc(tx, 'shootingsStudio', id);
    const clientId = patch.clientId ?? r.clientId;
    if (clientId !== r.clientId && (r.versements?.length || r.venteId)) throw new ErreurMetier('refuse', { champ: 'clientId' });
    if (patch.prixDzd !== undefined && patch.prixDzd !== r.prixDzd && r.venteId) throw new ErreurMetier('refuse', { champ: 'prixDzd' });
    const client = await lireClient(tx, clientId);
    const s = { ...r, ...patch, clientId };
    exiger(validerShooting(s));
    if (s.prixDzd > 0 && s.prixDzd < (r.versements ?? []).reduce((x, v) => x + (v.montantDzd ?? 0), 0)) {
      throw new ErreurMetier('positif_attendu', { champ: 'prixDzd' });   // comme les rendez-vous : jamais sous ce qui est versé
    }
    tx.update(ref('shootingsStudio', id), versFirestore({ ...champsShooting(s, client), ...metaMaj(ctx) }));
    journaliser(tx, 'studio.shooting.modifier', 'shootingsStudio', id, { remise: s.dateRemise });
  });
}

/** Change le statut ; « livré » crée la vente (une seule fois) et note la date de livraison. */
export async function changerStatutShooting(id, vers) {
  const ctx = contexte();
  if (!STATUTS_SHOOTING.includes(vers) && vers !== STATUT_SHOOTING_ANNULE) throw new ErreurMetier('valeur_inconnue', { champ: 'statut' });
  if (vers === 'a_faire') await refuserSiRembourse('shootingsStudio', id);
  return transaction(async (tx) => {
    const r = await lireDoc(tx, 'shootingsStudio', id);
    if (!transitionShootingPermise(r, vers)) throw new ErreurMetier('transition_interdite', { de: r.statut, vers });
    const patch = { statut: vers, livreLe: vers === 'livre' ? (r.livreLe ?? ctx.today) : null, ...metaMaj(ctx) };
    if (venteNecessaire(r, vers)) {
      const client = await lireClient(tx, r.clientId);
      const depuis = await lireDepuis(tx);
      patch.venteId = ecrireVente(tx, ctx, { client, doc: r, genre: 'shooting', depuis });
    }
    tx.update(ref('shootingsStudio', id), patch);
    journaliser(tx, `studio.shooting.${vers}`, 'shootingsStudio', id, { vente: patch.venteId ?? null });
  });
}

export async function supprimerShooting(id) {
  const ctx = contexte();
  if (!ctx.s.estAdmin) throw new ErreurMetier('refuse', { raison: 'admin_requis' });
  return transaction(async (tx) => {
    const r = await lireDoc(tx, 'shootingsStudio', id);
    if ((r.versements ?? []).length || r.venteId) throw new ErreurMetier('refuse', { raison: 'argent_lie' });
    tx.delete(ref('shootingsStudio', id));
    journaliser(tx, 'studio.shooting.supprimer', 'shootingsStudio', id, {});
  });
}
