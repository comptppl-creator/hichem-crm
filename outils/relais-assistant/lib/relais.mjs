// Le relais : écoute les demandes « en_attente », les prend (en_cours), interroge claude, écrit verifie | ecart.
// Toute impossibilité = retour en « en_attente » : jamais de verdict au hasard.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { collection, query, where, onSnapshot, getDocs, getDoc, doc, runTransaction } from 'firebase/firestore';
import { validerReponse } from '../../../src/core/verification.js';
import { construireVerdict } from './extraction.mjs';
import { construirePrompt, interroger as interrogerClaude } from './claude.mjs';
import { outilsAutorises } from './outils.mjs';
import { expliquer } from './demarrage.mjs';

const COL = 'demandesVerification';
const MAX_ESSAIS = 3;
const PRISE_ABANDONNEE_MS = 30 * 60_000;
const NOTE = 'Vérifié automatiquement par le relais.';
// D58 : une demande confiée à un contrôleur humain reste à cette personne.
const pourLeRelais = (d) => (d.controleur ?? 'assistant') === 'assistant';
const code = (e) => String(e?.code ?? e?.message ?? 'erreur').slice(0, 80);

export async function demarrerRelais({ db, uid, config, journal, dossier, pauseMs = 30 * 60_000, repriseMs = 5 * 60_000, surPanne = () => {}, interroger = interrogerClaude }) {
  const profil = (await getDoc(doc(db, 'users', uid))).data();
  if (profil?.role !== 'assistant' || profil.actif !== true) throw new Error('Ce compte n\'est pas un compte assistant actif.');

  const fichierPrises = join(dossier, 'en-cours.json');
  const lirePrises = () => { try { return JSON.parse(readFileSync(fichierPrises, 'utf8')); } catch { return []; } };
  const noter = (id, prise) => writeFileSync(fichierPrises, JSON.stringify([...lirePrises().filter((x) => x !== id), ...(prise ? [id] : [])]));
  const ref = (id) => doc(db, COL, id);

  /** en_cours → en_attente. `prise` : seulement si c'est toujours notre prise en charge. */
  async function rendre(id, prise = null) {
    await runTransaction(db, async (tx) => {
      const d = (await tx.get(ref(id))).data();
      if (d?.etat === 'en_cours' && (prise === null || d.priseEnChargeLe === prise)) tx.update(ref(id), { etat: 'en_attente' });
    });
    noter(id, false);
  }

  let actif = null;                 // la demande en cours de vérification
  const nonRendues = new Set();     // le retour « en attente » a échoué (coupure réseau)

  /** Nos demandes interrompues, et les « en cours » abandonnées depuis plus de 30 minutes. */
  async function reprendre() {
    const miennes = lirePrises();
    for (const s of (await getDocs(query(collection(db, COL), where('etat', '==', 'en_cours')))).docs) {
      if (s.id === actif) continue;
      const abandonnee = pourLeRelais(s.data()) && (s.data().priseEnChargeLe ?? 0) < Date.now() - PRISE_ABANDONNEE_MS;
      if (miennes.includes(s.id) || nonRendues.has(s.id) || abandonnee) {
        await rendre(s.id);
        nonRendues.delete(s.id);
        journal(`${s.id} reprise après arrêt ou coupure`);
      }
    }
  }
  await reprendre();

  async function prendre(id) {
    const priseEnChargeLe = Date.now();
    noter(id, true);
    const demande = await runTransaction(db, async (tx) => {
      const d = (await tx.get(ref(id))).data();
      if (d?.etat !== 'en_attente' || !pourLeRelais(d)) return null;
      tx.update(ref(id), { etat: 'en_cours', priseEnChargeLe });
      return { ...d, etat: 'en_cours', priseEnChargeLe };
    });
    if (!demande) noter(id, false);
    return demande;
  }

  /** Nom de campagne, campagnes confirmées et compte pub enregistrés dans le CRM. */
  async function contexte(demande) {
    const col = demande.type === 'operation' ? 'operations' : 'sponsorsOuverts';
    const s = (await getDoc(doc(db, col, demande.sponsorId))).data() ?? {};
    const confirme = s.statutLien === 'confirme' && s.lienPlateforme === demande.plateforme;
    const sponsor = { campagne: s.campagne || null, campagnesLiees: confirme ? s.campagnesLiees ?? [] : [] };
    const idCompte = (confirme && s.compteId) || demande.compteId;
    let compte = null;
    if (idCompte && !String(idCompte).includes('/')) {
      const c = (await getDoc(doc(db, 'comptesPub', String(idCompte)))).data();
      compte = c ? { id: c.idExterne || null, nom: c.nom ?? null } : { id: idCompte };
    }
    return { demande, sponsor, compte };
  }

  const arret = new AbortController();

  async function verifier(demande) {
    const ctx = await contexte(demande);
    const r = await interroger({ config, outils: outilsAutorises(demande.plateforme, config), prompt: construirePrompt(ctx), dossier, signal: arret.signal });
    if (!r.ok) return r;
    return construireVerdict(demande, r.extraction, { liees: ctx.sponsor.campagnesLiees });
  }

  async function ecrire(id, prise, reponse) {
    return runTransaction(db, async (tx) => {
      const ancien = (await tx.get(ref(id))).data();
      if (ancien?.etat !== 'en_cours' || ancien.priseEnChargeLe !== prise) return false;
      const champs = { ...reponse, verifieLe: Date.now(), verifiePar: uid, note: NOTE };
      const v = validerReponse(ancien, { ...ancien, ...champs }, { uidAssistant: uid });
      if (!v.ok) throw new Error(`reponse_invalide_${v.erreurs[0].champ}`);
      tx.update(ref(id), champs);
      return true;
    });
  }

  const file = new Set();
  const suivi = new Map();          // id → { essais, apres }
  const minuteries = new Set();
  let travail = Promise.resolve();

  async function traiter(id) {
    file.delete(id);
    if (arret.signal.aborted) return;
    actif = id;
    let demande = null;
    try {
      demande = await prendre(id);
      if (!demande) return;
      journal(`${id} prise en charge`);
      const r = await verifier(demande);
      if (r.ok) {
        const ecrit = await ecrire(id, demande.priseEnChargeLe, r.reponse);
        noter(id, false);
        suivi.delete(id);
        journal(`${id} ${ecrit ? r.reponse.etat : 'déjà traitée ailleurs'}`);
        return;
      }
      await echec(id, demande, r.code);
    } catch (e) {
      await echec(id, demande, code(e));
    } finally {
      actif = null;
    }
  }

  async function echec(id, demande, raison) {
    try {
      if (demande) await rendre(id, demande.priseEnChargeLe);
    } catch (e) {
      nonRendues.add(id);
      journal(`${id} impossible de rendre la demande pour l'instant : ${expliquer(code(e))}`);
    }
    if (arret.signal.aborted) { journal(`${id} interrompue`); return; }
    const essais = (suivi.get(id)?.essais ?? 0) + 1;
    suivi.set(id, { essais, apres: Date.now() + pauseMs });
    const clair = expliquer(raison);
    journal(`${id} sans verdict : ${raison}${clair === raison ? '' : ` — ${clair}`} (essai ${essais}/${MAX_ESSAIS})`);
    if (essais >= MAX_ESSAIS) { journal(`${id} laissée en attente : à vérifier à la main`); return; }
    const m = setTimeout(() => { minuteries.delete(m); ajouter(id); }, pauseMs);
    minuteries.add(m);
  }

  function ajouter(id) {
    const s = suivi.get(id);
    if (arret.signal.aborted || file.has(id) || (s && (s.essais >= MAX_ESSAIS || Date.now() < s.apres - 50))) return;
    file.add(id);
    // Une seule vérification à la fois ; une erreur imprévue (disque plein…) ne doit pas bloquer les suivantes.
    travail = travail.then(() => traiter(id)).catch((e) => journal(`${id} erreur : ${code(e)}`));
  }

  const stop = onSnapshot(query(collection(db, COL), where('etat', '==', 'en_attente')), (snap) => {
    for (const d of snap.docs.filter((x) => pourLeRelais(x.data())).sort((a, b) => (a.data().demandeLe ?? 0) - (b.data().demandeLe ?? 0))) ajouter(d.id);
  }, (e) => { journal(`écoute interrompue : ${expliquer(code(e))}`); surPanne(e); });
  const reprise = setInterval(() => { reprendre().catch((e) => journal(`reprise remise à plus tard : ${expliquer(code(e))}`)); }, repriseMs);
  journal('relais prêt');

  return {
    async arreter() {
      arret.abort();
      stop();
      clearInterval(reprise);
      for (const m of minuteries) clearTimeout(m);
      await travail;
    },
  };
}
