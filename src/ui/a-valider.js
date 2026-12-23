// =============================================================================
// src/ui/a-valider.js — « À valider par moi » (admin, sous-écran d'Alertes : #/alertes/a-valider ; lot 24, D27).
// Saisies du compte assistant (frais, encaissements, nouveaux sponsors, lignes de paie) : RIEN ne compte avant le clic
// « Valider ». Valider = la vraie écriture par la logique existante (même id, traçable) ; Refuser = motif obligatoire.
// Jamais de suppression. Liste 7 par 7, filtres état / type, boutons ≥ 48 px, fr + ar.
// =============================================================================
import * as C from './composants.js';
import { t, formatDate, formatHeure } from '../i18n/index.js';
import { listePaginee } from './pagination.js';
import { jourDe } from '../core/dates.js';
import { formatDzd, formatUsd } from '../core/money.js';
import {
  TYPES_PROPOSITION, MAX_ATTENTE, filtrerPropositions, compterParStatut, resumeProposition, clientAChoisir, msDe, motifRefusValide,
} from '../core/propositions.js';

const TON_STATUT = { a_valider: 'alerte', validee: 'bon', refusee: 'neutre' };
const dateHeure = (ms) => (ms ? `${formatDate(jourDe(ms))} ${formatHeure(ms)}` : '—');
const iso = C.isoler;

function lignesResume(p) {
  const r = resumeProposition(p);
  const morceaux = [];
  morceaux.push(`${t('avalider.montant')} : ${iso(formatDzd(r.montantDzd))}`);
  if (r.caisse === 'usdt' || (p.type === 'sponsor' && r.montantUsdCents)) {
    morceaux.push(`${t(p.type === 'sponsor' ? 'avalider.budget' : 'avalider.usd')} : ${iso(formatUsd(r.montantUsdCents))}`);
  }
  if (r.date) morceaux.push(`${t('avalider.date')} : ${formatDate(r.date)}`);
  if (r.caisse) morceaux.push(`${t('avalider.caisse')} : ${t(`caisse.${r.caisse}`)}`);
  if (r.categorie) morceaux.push(`${t('avalider.categorie')} : ${t(`categorie.${r.categorie}`)}`);
  if (p.type === 'sponsor') {
    morceaux.push(`${t('avalider.plateforme')} : ${t(`plateforme.${p.payload?.plateforme}`)}`);
    morceaux.push(`${t('avalider.duree')} : ${t('avalider.jours', { n: p.payload?.dureeJours ?? 0 })}`);
    morceaux.push(`${t('avalider.executant')} : ${C.libelleExecutant(p.payload?.executePar)}`);
  }
  if (p.type === 'paie') morceaux.push(`${t('avalider.employe')} : ${iso(r.employeId ?? '')} · ${t('avalider.periode')} : ${r.periode ?? ''}`);
  if (r.clientNom) morceaux.push(`${t('avalider.client')} : ${iso(r.clientNom)}`);
  return morceaux;
}

function titreDe(p) {
  const r = resumeProposition(p);
  return r.libelle || r.clientNom || t(`avalider.type.${p.type}`);
}

export async function afficher(conteneur, ctx) {
  let actif = true;
  let api = null;
  let toutes = [];
  let clients = null;
  const filtres = { statut: 'a_valider', type: 'tous' };

  const entete = () => C.titreEcran(t('avalider.titre'), { sousTitre: t('avalider.sous_titre'), retour: '#/alertes',
    actions: [C.bouton({ libelle: t('bouton.actualiser'), variante: 'discret', icone: 'rafraichir', onClick: () => charger(), id: 'btn-actualiser-avalider' })] });

  const resume = C.el('p', { class: 'texte-discret', id: 'avalider-resume', attrs: { role: 'status' }, aria: { live: 'polite' } });
  const liste = listePaginee({ id: 'avalider', etiquette: t('avalider.liste'), rendreLigne: (p) => carteProposition(p),
    vide: C.etatVide({ titre: t('avalider.vide'), texte: t('avalider.vide_detail'), icone: 'check' }) });

  const cStatut = C.champ({ nom: 'statut', libelle: t('avalider.filtre_etat'), type: 'select', valeur: filtres.statut,
    options: [...['a_valider', 'validee', 'refusee'].map((s) => ({ valeur: s, libelle: t(`avalider.statut.${s}`) })), { valeur: 'tous', libelle: t('avalider.tous') }] });
  cStatut.input.removeChild(cStatut.input.firstElementChild);
  cStatut.input.value = filtres.statut;
  cStatut.input.id = 'avalider-filtre-etat';
  const cType = C.champ({ nom: 'type', libelle: t('avalider.filtre_type'), type: 'select', valeur: filtres.type,
    options: [{ valeur: 'tous', libelle: t('avalider.tous') }, ...TYPES_PROPOSITION.map((x) => ({ valeur: x, libelle: t(`avalider.type.${x}`) }))] });
  cType.input.removeChild(cType.input.firstElementChild);
  cType.input.value = filtres.type;
  cType.input.id = 'avalider-filtre-type';
  const appliquer = () => {
    filtres.statut = cStatut.input.value || 'a_valider';
    filtres.type = cType.input.value || 'tous';
    liste.definir(filtrerPropositions(toutes, filtres));
    const n = compterParStatut(toutes);
    resume.textContent = t('avalider.resume', { n: n.a_valider, max: MAX_ATTENTE, validees: n.validee, refusees: n.refusee });
  };
  cStatut.input.addEventListener('change', appliquer);
  cType.input.addEventListener('change', appliquer);

  function carteProposition(p) {
    const enfants = [
      C.el('p', {}, C.badge(t(`avalider.type.${p.type}`), 'info'), ' ', C.badge(t(`avalider.statut.${p.statut}`), TON_STATUT[p.statut] ?? 'neutre')),
      C.el('ul', { class: 'liste-compteurs' }, ...lignesResume(p).map((x) => C.el('li', { text: x }))),
      p.payload?.note ? C.el('p', { class: 'texte-discret', text: `${t('avalider.note')} : ${p.payload.note}` }) : null,
      p.motif ? C.el('p', { class: 'texte-discret', text: `${t('avalider.motif_assistant')} : ${p.motif}` }) : null,
      C.el('p', { class: 'texte-discret', text: t('avalider.propose_le', { date: dateHeure(msDe(p.creeLe)) }) }),
    ];
    if (p.statut === 'a_valider') {
      enfants.push(C.el('div', { class: 'actions-grille' },
        C.bouton({ libelle: t('avalider.valider'), variante: 'principal', icone: 'check', id: `avalider-ok-${p.id}`, onClick: () => valider(p) }),
        C.bouton({ libelle: t('avalider.refuser'), variante: 'secondaire', icone: 'croix', id: `avalider-ko-${p.id}`, onClick: () => refuser(p) })));
    } else if (p.statut === 'validee') {
      enfants.push(C.el('p', { class: 'texte-discret', id: `avalider-trace-${p.id}`,
        text: t('avalider.validee_le', { date: dateHeure(msDe(p.valideeLe)), ref: p.refId ?? '' }) }));
    } else if (p.statut === 'refusee') {
      enfants.push(C.el('p', { class: 'texte-discret', id: `avalider-trace-${p.id}`,
        text: t('avalider.refusee_le', { date: dateHeure(msDe(p.refuseeLe)), motif: p.motifRefus ?? '' }) }));
    }
    return C.carte({ id: `avalider-${p.id}`, titre: titreDe(p), ton: p.statut === 'a_valider' ? 'alerte' : undefined, enfants });
  }

  async function choisirClient(p) {
    if (!clients) clients = (await (await import('../data/chargements.js')).chargerClients()).clients.filter((c) => !c.archive);
    if (!clientAChoisir(p, new Set(clients.map((c) => c.id)))) return p.payload.clientId;
    const { champClient } = await import('./recherche-client.js');
    const champ = champClient({ nom: 'clientId', clients, requis: true, aide: t('avalider.client_aide', { nom: p.payload?.clientNom ?? '' }) });
    const res = await C.ouvrirModale({ titre: t('avalider.choisir_client'), contenu: C.el('div', { class: 'formulaire' }, champ.el),
      boutons: [{ libelle: t('avalider.valider'), valeur: 'ok', variante: 'principal', avant: () => {
        if (!champ.lire()) { champ.erreur(t('erreur.requis')); return false; }
        return true;
      } }, { libelle: t('bouton.annuler'), valeur: null, variante: 'discret' }] });
    return res === 'ok' ? champ.lire() : null;
  }

  async function valider(p) {
    try {
      let clientId = null;
      if (['encaissement', 'sponsor'].includes(p.type)) {
        clientId = await choisirClient(p);
        if (!clientId) return;
      }
      const texte = t('avalider.confirmer', { type: t(`avalider.type.${p.type}`), titre: iso(titreDe(p)), montant: iso(formatDzd(resumeProposition(p).montantDzd)) });
      if (!(await ctx.confirmer(texte, { titre: t('avalider.valider'), ok: t('avalider.valider') }))) return;
      await api.validerPropositionAssistant(p, { clientId });
      ctx.toast(t('avalider.validee_ok'), 'succes');
      await charger();
    } catch (e) { console.error(e); ctx.toast(C.messageErreur(e), 'erreur'); }
  }

  async function refuser(p) {
    const champ = C.champ({ nom: 'motif', libelle: t('avalider.motif_refus'), type: 'textarea', requis: true, longueurMax: 300, aide: t('avalider.motif_aide') });
    const res = await C.ouvrirModale({ titre: t('avalider.refuser'), contenu: C.el('div', { class: 'formulaire' }, champ.el),
      boutons: [{ libelle: t('avalider.refuser'), valeur: 'ok', variante: 'danger', avant: async () => {
        const m = motifRefusValide(champ.input.value);
        if (!m) { champ.erreur(t('erreur.requis')); return false; }
        try { await api.refuserPropositionAssistant(p, m); return true; } catch (e) {
          champ.erreur(e?.details?.raison === 'deja_enregistree' ? t('avalider.deja_enregistree') : C.messageErreur(e));
          return false;
        }
      } }, { libelle: t('bouton.annuler'), valeur: null, variante: 'discret' }] });
    if (res === 'ok') { ctx.toast(t('avalider.refusee_ok'), 'succes'); await charger(); }
  }

  async function charger() {
    if (!actif) return;
    C.vider(conteneur).append(entete(), C.chargement());
    try {
      api = await import('../data/propositions.js');
      const d = await api.chargerPropositions();
      if (!actif) return;
      toutes = d.propositions;
      // Compteur du plafond recalé sur le nombre réel (si une décision a été interrompue, ou concurrence de l'assistant).
      if (d.compteur !== d.nbAttente) { try { await api.recalerCompteur(d.nbAttente); } catch { /* sans gravité */ } }
      C.vider(conteneur).append(entete(),
        C.el('div', { class: 'pile' },
          C.carte({ enfants: [C.el('p', { text: t('avalider.explication') }), resume] }),
          C.carte({ enfants: [cStatut.el, cType.el] }),
          liste.el));
      appliquer();
    } catch (e) {
      if (!actif) return;
      console.error(e);
      C.vider(conteneur).append(entete(), C.erreurLisible(e, { reessayer: charger }));
    }
  }

  await charger();
  return () => { actif = false; };
}

export const rendre = afficher;
