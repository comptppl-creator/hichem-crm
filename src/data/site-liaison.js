// =============================================================================
// src/data/site-liaison.js — Ce que le pont du site écrit DANS LE CRM (ARCHITECTURE §39). Jamais rien vers le site.
//
//   • acompte  → un encaissement `site_{commande}` (caisse réglable) ; le client est retrouvé par téléphone, sinon proposé ;
//   • vente    → une vente `site_{commande}` (type studio, prix total) quand la prestation est rendue (D20) ;
//   • reste    → des encaissements `site_{commande}_r_…` (bouton « Encaisser le reste »).
// Tout passe par les fonctions existantes de metier.js (mêmes contrôles, même cache de solde, même journal). Les ids sont
// déterministes : refaire la même écriture ne crée rien de plus (« jamais deux fois »). Aucune suppression, aucune correction
// automatique d'un montant déjà enregistré (l'écart est seulement signalé). Un acompte ou une vente annulés à la main
// (settings/general.siteAnnules) ne sont pas recréés ; les dates respectent la clôture mensuelle.
// =============================================================================
import { creerRepo } from './repo.js';
import * as M from './metier.js';
import * as S from './sdk.js';
import { db } from './firebase.js';
import { ErreurMetier } from '../core/erreurs.js';
import { nouvelId } from '../core/ids.js';
import { jourDe } from '../core/dates.js';
import { erreurVersement } from '../core/studio.js';
import {
  idEncaissementAcompte, idVente, prefixeReste, etatLiaison, clientsParTelephone, jourAcompte, jourVente, jourOuvert,
  libelleVenteSite, noteAcompte, noteReste, resteSite, commandeRecente,
} from '../core/pont-site.js';
import { depuisEcriture } from '../core/cloture-mois.js';

const repoClients = creerRepo('clients');
const PAQUET = 30;                      // limite de Firestore pour « in »

const paquets = (l) => { const r = []; for (let i = 0; i < l.length; i += PAQUET) r.push(l.slice(i, i + PAQUET)); return r; };

/** Commandes dont le CRM peut déjà avoir enregistré quelque chose (acompte reçu, récentes). */
export function candidates(commandes, now) {
  return (commandes ?? []).filter((c) => c.acompteDzd > 0 && commandeRecente(c, now));
}

/**
 * État de chaque commande dans le CRM : Map orderId → {clientId, acompteDzd, venteDzd, restesDzd, nbRestes}.
 * Lecture par `siteOrderId in [30 ids]` sur encaissements et ventes : une requête par paquet, pas d'index composé.
 */
export async function lireLiaisons(commandes, now) {
  const ids = candidates(commandes, now).map((c) => c.id);
  const liaisons = new Map();
  const fiche = (id) => { if (!liaisons.has(id)) liaisons.set(id, { clientId: null, acompteDzd: null, venteDzd: null, restesDzd: 0, nbRestes: 0 }); return liaisons.get(id); };
  const lire = async (col) => {
    const sortie = [];
    for (const p of paquets(ids)) {
      const snap = await S.getDocs(S.query(S.collection(db, col), S.where('siteOrderId', 'in', p)));
      for (const d of snap.docs) sortie.push({ id: d.id, ...d.data() });
    }
    return sortie;
  };
  if (!ids.length) return liaisons;
  const [encs, ventes, reglages] = await Promise.all([lire('encaissements'), lire('ventes'), lireReglagesDocument()]);
  for (const e of encs) {
    const l = fiche(e.siteOrderId);
    if (e.id === idEncaissementAcompte(e.siteOrderId)) { l.acompteDzd = e.montantDzd; l.clientId = e.clientId; }
    else { l.restesDzd += e.montantDzd; l.nbRestes += 1; l.clientId ??= e.clientId; }
  }
  for (const v of ventes) {
    const l = fiche(v.siteOrderId);
    if (v.id === idVente(v.siteOrderId)) { l.venteDzd = v.prixDzd; l.clientId ??= v.clientId; }
  }
  // Annulations faites à la main : valables pour le client concerné (relier un AUTRE client reste possible).
  for (const id of ids) {
    const a = reglages?.siteAnnules?.[id];
    if (!a) continue;
    const l = fiche(id);
    const concerne = (cid) => !!cid && (!l.clientId || l.clientId === cid);
    if (l.acompteDzd === null && concerne(a.acompte)) l.acompteAnnule = a.acompte;
    if (l.venteDzd === null && concerne(a.vente)) l.venteAnnulee = a.vente;
  }
  return liaisons;
}

async function lireReglagesDocument() {
  const snap = await S.getDoc(S.doc(db, 'settings', 'general'));
  return snap.exists() ? snap.data() : null;
}

/** Ce que le CRM sait de l'acompte d'UNE commande, même ancienne : encaissement, annulation à la main, départ des caisses. */
export async function lireAcompte(c) {
  const [snap, reglages] = await Promise.all([S.getDoc(S.doc(db, 'encaissements', idEncaissementAcompte(c.id))), lireReglagesDocument()]);
  return { acompte: snap.exists() ? snap.data() : null, annule: reglages?.siteAnnules?.[c.id]?.acompte ?? null,
    departCaisses: reglages?.caisses?.depuis ?? null, ouvert: depuisEcriture(reglages) };
}

/** Enregistre l'acompte d'une commande annulée, juste avant de le rembourser (id déterministe : jamais deux fois). */
export async function enregistrerAcompte(c, clientId, { caisse, now }) {
  const ouvert = depuisEcriture(await lireReglagesDocument());
  await ecrireAcompte(c, clientId, { caisse, ouvert, now });
}

/** Clients du CRM dont le téléphone correspond (lecture par `telKey ==`, un seul index automatique). */
export async function clientsDuTelephone(commande) {
  const k = commande.client.cle;
  if (!k) return [];
  const l = await repoClients.list({ where: [['telKey', '==', k]], limit: 10 });
  return clientsParTelephone(l, commande.client.telephone);
}

// ---------------------------------------------------------------------------
// Écritures (toutes idempotentes)
// ---------------------------------------------------------------------------
async function ecrireAcompte(c, clientId, { caisse, ouvert, now }) {
  await M.enregistrerEncaissement({
    id: idEncaissementAcompte(c.id), clientId, caisse, montantDzd: c.acompteDzd, montantUsdCents: 0,
    date: jourOuvert(jourAcompte(c, now), ouvert), note: noteAcompte(c), siteOrderId: c.id,
  });
}
async function ecrireVente(c, clientId, { ouvert, today }) {
  await M.enregistrerVente({
    id: idVente(c.id), clientId, type: 'studio', libelle: libelleVenteSite(c), prixDzd: c.totalDzd,
    date: jourOuvert(jourVente(c, today), ouvert), note: '', siteOrderId: c.id,
  });
}

/**
 * Fait avancer UNE commande dans le CRM autant que possible (acompte, puis vente si la prestation est rendue).
 * `clientId` : client choisi / créé ; sinon celui déjà lié ; sinon recherche par téléphone — un seul résultat = on l'utilise,
 * plusieurs ou aucun = rien n'est écrit (la commande reste « à relier »). Renvoie la liaison à jour et ce qui a été écrit.
 */
export async function avancer(c, liaison, { clientId = null, caisse, depuis, now }) {
  const l = { clientId: null, acompteDzd: null, venteDzd: null, restesDzd: 0, nbRestes: 0, ...(liaison ?? {}) };
  const today = jourDe(now);
  let cid = clientId ?? l.clientId;
  const fait = [];
  let e = etatLiaison(c, l, { depuis, now });
  if (e.etat === 'client_a_relier' && !cid) {
    const trouves = await clientsDuTelephone(c);
    if (trouves.length === 1) cid = trouves[0].id;
  }
  if (!cid || !['acompte', 'vente', 'client_a_relier'].includes(e.etat)) return { liaison: l, fait, etat: e.etat };
  // Annulé à la main pour ce client : jamais refait tout seul (un choix explicite à l'écran le refait).
  if (!clientId && l.acompteDzd === null && l.acompteAnnule === cid) return { liaison: l, fait, etat: e.etat };
  if (clientId || l.venteAnnulee !== cid) delete l.venteAnnulee;
  delete l.acompteAnnule;
  l.clientId = cid;
  e = etatLiaison(c, l, { depuis, now });
  // Premier jour encore ouvert (départ des caisses ou clôture mensuelle), lu à l'instant.
  const ouvert = depuisEcriture(await lireReglagesDocument());
  if (e.etape === 'acompte') { await ecrireAcompte(c, cid, { caisse, ouvert, now }); l.acompteDzd = c.acompteDzd; fait.push('acompte'); e = etatLiaison(c, l, { depuis, now }); }
  if (e.etape === 'vente') { await ecrireVente(c, cid, { ouvert, today }); l.venteDzd = c.totalDzd; fait.push('vente'); e = etatLiaison(c, l, { depuis, now }); }
  return { liaison: l, fait, etat: e.etat };
}

/** Crée la fiche client du site (id déterministe par téléphone : deux commandes du même numéro = une seule fiche). */
export async function creerClientDuSite(c) {
  const id = `cli_site_${c.client.cle || c.id}`.slice(0, 120);
  return M.creerClient({ id, nom: c.client.nom || 'Client du site', telephone: c.client.telephone, studio: true, notes: '' });
}

/** « Encaisser le reste » : un encaissement ordinaire du client, relié à la commande. Montant ≤ reste. */
export async function encaisserReste(c, liaison, { caisse, montantDzd, montantUsdCents = 0, now }) {
  if (!liaison?.clientId || liaison.acompteDzd === null) throw new ErreurMetier('refuse', { raison: 'client_non_lie' });
  const reste = resteSite(c, liaison);
  if (reste === null) throw new ErreurMetier('refuse', { raison: 'prix_sur_devis' });
  const code = erreurVersement({ prixDzd: c.totalDzd, versements: [{ montantDzd: c.acompteDzd + liaison.restesDzd }] }, montantDzd);
  if (code) throw new ErreurMetier(code, { champ: 'montantDzd' });
  return M.enregistrerEncaissement({
    id: nouvelId(prefixeReste(c.id)), clientId: liaison.clientId, caisse, montantDzd, montantUsdCents,
    date: jourDe(now), note: noteReste(c), siteOrderId: c.id,
  });
}
