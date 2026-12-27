// =============================================================================
// src/ui/clients-commun.js — Aides partagées par clients.js, client-fiche.js, operation-form.js
// et clients-offres.js (lot UI-B). Briques : src/ui/composants.js uniquement. Textes : t().
//
//   saisieDzd / saisieUsd / saisieTaux / saisieEntier(texte) → null (vide) | NaN (illisible) | nombre
//   modaleSaisie({titre, champs, ok?, contenu?, valider?, onValider}) → Promise<bool|null>
//   groupePaiement({nom, libelleMontant, valeurMontant, tauxUsdt, requis}) → {champs, montant, caisse, usdt, lire(), erreurs(res), maj()}
//   badgeSolde(client) / presentationSolde(client, today)
//   libelleTranche(tr) / tonTranche(tr)
//   relancerClient(ctx, client, metier) → Promise<bool>   (message WhatsApp + « noté relancé » + trace de la relance, D43)
//   lienFiche(id) / lienSponsoring(id) / lienRenouveler(clientId, operationId)
// =============================================================================
import * as C from './composants.js';
import { t, formatDate } from '../i18n/index.js';
import { CAISSES } from '../core/constants.js';
import { entier, formatDzd, lireDzd, lireUsdCents, lireTaux, usdCentsVersDzd } from '../core/money.js';
import { MODELES_WA, gabaritsModeles, messageModele, preparerWhatsApp } from '../core/modeles-wa.js';
import { ancienneteJours, tranche, messageRelance } from '../core/debts.js';
import { gabaritsRelance } from '../core/reglages-sections.js';
import { tracerSansBloquer } from './relances-trace.js';
import { feter } from './fete.js';

export const lienFiche = (id) => `#/clients/${encodeURIComponent(id)}`;
export const lienSponsoring = (id) => `#/nouveau-sponsoring?client=${encodeURIComponent(id)}`;
export const lienSponsorOuvert = (id) => `#/sponsor-ouvert/${encodeURIComponent(id)}`;
export const lienNouveauOuvert = (clientId) => `#/nouveau-sponsoring?type=ouvert${clientId ? `&client=${encodeURIComponent(clientId)}` : ''}`;
/** « Nouveau sponsoring » pré-rempli avec les conditions d'un sponsoring précédent (renouvellement). */
export const lienRenouveler = (clientId, operationId) => `${lienSponsoring(clientId)}&renouveler=${encodeURIComponent(operationId)}`;

// -----------------------------------------------------------------------------
// Lecture des saisies : vide → null ; illisible → NaN (la validation du core le refuse)
// -----------------------------------------------------------------------------
const vide = (v) => v === null || v === undefined || String(v).trim() === '';
export function saisieDzd(texte) {
  if (vide(texte)) return null;
  const v = lireDzd(String(texte));
  return v === null ? NaN : v;
}
export function saisieUsd(texte) {
  if (vide(texte)) return null;
  const v = lireUsdCents(String(texte));
  return v === null ? NaN : v;
}
export function saisieTaux(texte) {
  if (vide(texte)) return null;
  const v = lireTaux(String(texte));
  return v === null ? NaN : v;
}
export function saisieEntier(texte) {
  if (vide(texte)) return null;
  const s = String(texte).replace(/[\s\u00A0]/g, '');
  return /^\d{1,9}$/.test(s) ? Number(s) : NaN;
}

// -----------------------------------------------------------------------------
// Fenêtre de saisie : champs + validation visible, la fenêtre reste ouverte tant que ça échoue
// -----------------------------------------------------------------------------
export function modaleSaisie({ titre, champs, ok = t('bouton.enregistrer'), contenu = [], valider, onValider, danger = false }) {
  const resume = C.el('div', { class: 'form-resume', hidden: true, tabIndex: -1, attrs: { role: 'alert' } });
  const valeurs = () => Object.fromEntries(champs.map((c) => [c.nom, c.lire()]));
  return C.ouvrirModale({
    titre,
    contenu: [resume, ...contenu, ...champs.map((c) => c.el)],
    boutons: [
      {
        libelle: ok, variante: danger ? 'danger' : 'principal', valeur: true,
        avant: async () => {
          const v = valeurs();
          const manquants = champs
            .filter((c) => c.requis && !c.el.hidden && (v[c.nom] === null || v[c.nom] === '' || v[c.nom] === false))
            .map((c) => ({ champ: c.nom, code: c.nom === 'executePar' ? 'executant_requis' : 'requis' }));
          const deja = new Set(manquants.map((e) => e.champ));
          const erreurs = [...manquants];
          if (valider) for (const e of valider(v) ?? []) if (!deja.has(e.champ)) erreurs.push(e);
          if (C.afficherErreurs(champs, erreurs, resume)) return false;
          try {
            // onValider peut renvoyer false (« l'utilisateur a renoncé ») : la fenêtre reste ouverte.
            return (await onValider(v)) !== false;
          } catch (e) {
            C.afficherErreurs(champs, [{ champ: e?.details?.champ ?? '_', code: e?.code ?? 'inconnue', message: C.messageErreur(e) }], resume);
            return false;
          }
        },
      },
      { libelle: t('bouton.annuler'), variante: 'discret', valeur: false },
    ],
  });
}

// -----------------------------------------------------------------------------
// Paiement : montant + caisse (+ montant en USDT si la caisse est USDT)
// -----------------------------------------------------------------------------
export function groupePaiement({ nom = 'paiement', libelleMontant = t('fiche.montant'), aideMontant, valeurMontant = '',
  tauxUsdt = 250, requis = true } = {}) {
  const montant = C.champ({ nom: `${nom}Montant`, libelle: libelleMontant, inputmode: 'decimal', valeur: valeurMontant,
    requis, placeholder: t('fiche.montant_exemple'), aide: aideMontant });
  const caisse = C.champ({ nom: `${nom}Caisse`, libelle: t('fiche.caisse'), type: 'select', valeur: 'liquide', requis,
    options: CAISSES.map((c) => ({ valeur: c, libelle: t(`caisse.${c}`) })) });
  const usdt = C.champ({ nom: `${nom}Usdt`, libelle: t('fiche.montant_usdt'), inputmode: 'decimal', aide: t('fiche.montant_usdt_aide'), requis: false });
  let visible = true;
  const maj = () => { usdt.el.hidden = !visible || caisse.lire() !== 'usdt'; };
  maj();
  caisse.input.addEventListener('change', maj);
  usdt.input.addEventListener('input', () => {
    const cents = saisieUsd(usdt.lire());
    if (Number.isSafeInteger(cents) && cents > 0) { try { montant.ecrire(String(usdCentsVersDzd(cents, tauxUsdt))); } catch { /* taux illisible */ } }
  });
  const champs = [montant, caisse, usdt];
  return {
    champs, montant, caisse, usdt, maj,
    /** Montre ou cache tout le groupe (ex. « pas de paiement maintenant »). */
    montrer(oui) { visible = !!oui; montant.el.hidden = !oui; caisse.el.hidden = !oui; montant.requis = !!oui && requis; caisse.requis = !!oui && requis; maj(); },
    /** {caisse, montantDzd, montantUsdCents} typé (NaN si illisible). */
    lire() {
      const c = caisse.lire();
      return { caisse: c, montantDzd: saisieDzd(montant.lire()), montantUsdCents: c === 'usdt' ? saisieUsd(usdt.lire()) : 0 };
    },
    /** Résultat d'un valider…() du core → erreurs rattachées aux champs de ce groupe. */
    erreurs(res, prefixe = '') {
      const carte = { [`${prefixe}montantDzd`]: montant.nom, [`${prefixe}caisse`]: caisse.nom, [`${prefixe}montantUsdCents`]: usdt.nom };
      return (res?.erreurs ?? []).filter((e) => e.champ in carte).map((e) => ({ ...e, champ: carte[e.champ] }));
    },
  };
}

// -----------------------------------------------------------------------------
// Solde
// -----------------------------------------------------------------------------
export function badgeSolde(client) {
  const s = entier(client?.soldeDzd);
  if (s > 0) return C.badge(t('clients.doit', { montant: C.isoler(formatDzd(s)) }), 'danger');
  if (s < 0) return C.badge(t('clients.avance', { montant: C.isoler(formatDzd(-s)) }), 'bon');
  return C.badge(t('clients.a_jour'), 'neutre');
}

export function libelleTranche(tr) { return t(`clients.tranche.${tr}`); }
export function tonTranche(tr) { return tr === 'urgente' ? 'danger' : tr === 'ferme' ? 'alerte' : 'info'; }

// -----------------------------------------------------------------------------
// Relance WhatsApp
// -----------------------------------------------------------------------------
function gabarits(reglages) {
  // t() remplace les {variables} absentes par '' : on les repasse telles quelles pour garder le gabarit.
  const garder = { client: '{client}', montant: '{montant}', jours: '{jours}', agence: '{agence}' };
  return gabaritsRelance(reglages, {
    douce: t('clients.relance.douce', garder),
    ferme: t('clients.relance.ferme', garder),
    urgente: t('clients.relance.urgente', garder),
  });
}

/**
 * Fenêtre WhatsApp (lot 26, D28) : le message est AFFICHÉ et MODIFIABLE ; WhatsApp ne s'ouvre qu'au clic de l'employé
 * (wa.me, aucun appel externe, aucun envoi automatique). Le modèle « rappel de paiement » note la relance
 * (derniereRelance = aujourd'hui) pour ne pas relancer deux fois de suite ; les autres modèles ne notent rien.
 * Renvoie true si la relance a été notée.
 */
export async function relancerClient(ctx, client, metier, { modele = 'rappel' } = {}) {
  const today = ctx.today();
  const agence = ctx.reglages?.nomEntreprise ?? t('app.nom');
  const jours = ancienneteJours(client, today);
  const tr = tranche(jours ?? 0);
  const garder = { client: '{client}', montant: '{montant}', date: '{date}', jours: '{jours}', agence: '{agence}' };
  const perso = gabaritsModeles(ctx.reglages, Object.fromEntries(MODELES_WA.map((k) => [k, k === 'rappel' ? '' : t(`wa.texte.${k}`, garder)])));
  const texteDe = (cle) => (cle === 'rappel' && !perso.rappel
    ? messageRelance(client, { today, nomEntreprise: agence, gabarits: gabarits(ctx.reglages) })
    : messageModele(cle === 'rappel' ? perso.rappel : perso[cle], { client: client.nom, montant: client.soldeDzd, date: formatDate(today), jours: jours ?? 0, agence }));
  const modeleActif = MODELES_WA.includes(modele) ? modele : 'rappel';
  const choix = C.champ({
    nom: 'modeleWa', libelle: t('wa.modele_label'), type: 'select', valeur: modeleActif,
    options: MODELES_WA.map((k) => ({ valeur: k, libelle: t(`wa.modele.${k}`) })),
  });
  const zone = C.champ({ nom: 'messageWa', libelle: t('wa.message_label'), type: 'textarea', lignes: 6, longueurMax: 1500, valeur: texteDe(modeleActif) });
  zone.input.id = 'message-whatsapp';
  choix.input.addEventListener('change', () => { if (MODELES_WA.includes(choix.input.value)) zone.ecrire(texteDe(choix.input.value)); });
  const lecture = () => preparerWhatsApp(client.telephone, zone.input.value);
  const valide = lecture().valide;
  const noter = () => metier.noterRelance(client.id, today);
  const boutons = [{
    libelle: t('clients.relance_whatsapp'), variante: 'principal', valeur: 'wa', desactive: !valide, id: 'btn-relance-whatsapp',
    avant: async () => {
      const w = lecture();
      if (!w.valide) return false;
      if (!w.message) { ctx.toast(t('wa.vide'), 'erreur'); return false; }
      window.open(w.lien, '_blank', 'noopener');
      if (choix.input.value !== 'rappel') return true;
      // D43 : trace « relance de paiement » (best-effort : n'empêche ni WhatsApp ni la note « relancé » ; avertissement discret si elle échoue).
      const trace = tracerSansBloquer(ctx, { type: 'paiement', client });
      try { await noter(); } catch (e) { ctx.toast(C.messageErreur(e), 'erreur'); await trace; return false; }
      await trace;
      return true;
    },
  }, {
    libelle: t('clients.relance_noter'), variante: valide ? 'secondaire' : 'principal', valeur: 'noter',
    avant: async () => { try { await noter(); return true; } catch (e) { ctx.toast(C.messageErreur(e), 'erreur'); return false; } },
  }, { libelle: t('bouton.annuler'), variante: 'discret', valeur: null }];
  const r = await C.ouvrirModale({
    titre: t('clients.relance_titre', { client: client.nom }),
    contenu: [
      C.el('p', { class: 'modale-texte' }, C.badge(libelleTranche(tr), tonTranche(tr)),
        ' ', t('clients.relance_dette', { montant: C.isoler(formatDzd(entier(client.soldeDzd))), jours: jours ?? 0 })),
      choix.el, zone.el,
      C.el('p', { class: 'texte-discret', text: t('wa.aide') }),
      valide ? null : C.el('p', { class: 'champ-erreur', id: 'relance-sans-numero', attrs: { role: 'alert' }, text: t('clients.relance_sans_numero') }),
    ],
    boutons,
  });
  if (r === 'wa' || r === 'noter') {
    ctx.toast(r === 'wa' && choix.input.value !== 'rappel' ? t('wa.ouvert') : t('clients.relance_ok'), 'succes');
    const notee = r === 'noter' || choix.input.value === 'rappel';
    if (notee) feter(ctx, { type: 'tache', cle: `relances:${client.id}`, genre: 'relance' });
    return notee;
  }
  return false;
}
