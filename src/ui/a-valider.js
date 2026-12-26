// =============================================================================
// src/ui/a-valider.js — « À valider par moi » (admin, sous-écran d'Alertes : #/alertes/a-valider ; lot 24, D27).
// Saisies du compte assistant (frais, encaissements, nouveaux sponsors, lignes de paie) : RIEN ne compte avant le clic
// « Valider ». Valider = la vraie écriture par la logique existante (même id, traçable) ; Refuser = motif obligatoire.
// Jamais de suppression. Liste paginée (pages numérotées), filtres état / type, boutons ≥ 48 px, fr + ar.
// =============================================================================
import * as C from './composants.js';
import { t, formatDate, formatHeure } from '../i18n/index.js';
import { listePaginee } from './pagination.js';
import { jourDe } from '../core/dates.js';
import { formatDzd, formatUsd, formatTaux } from '../core/money.js';
import { CAISSES_DZD } from '../core/constants.js';
import { controleTaux } from '../core/usd-purchases.js';
import {
  TYPES_PROPOSITION, MAX_ATTENTE, filtrerPropositions, compterParStatut, resumeProposition, clientAChoisir, msDe, motifRefusValide,
  planifierLotAchats,
} from '../core/propositions.js';
import { planifierLotPages } from '../core/client-pages.js';
import { feter } from './fete.js';

const TON_STATUT = { a_valider: 'alerte', validee: 'bon', refusee: 'neutre' };
const dateHeure = (ms) => (ms ? `${formatDate(jourDe(ms))} ${formatHeure(ms)}` : '—');
const iso = C.isoler;

// Noms des clients des propositions `client_pages` (lus à l'ouverture de l'écran : seulement ceux des propositions en attente).
let nomsClients = new Map();
const nomClient = (id) => nomsClients.get(id) ?? t('avalider.pages.client_inconnu', { id: id ?? '' });

function lignesResume(p) {
  const r = resumeProposition(p);
  const morceaux = [];
  if (p.type !== 'client_pages') morceaux.push(`${t('avalider.montant')} : ${iso(formatDzd(r.montantDzd))}`);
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
    if (typeof p.payload?.campagne === 'string' && p.payload.campagne.trim()) morceaux.push(`${t('cnom.label')} : ${iso(p.payload.campagne.trim())}`);   // D44
    if (typeof p.payload?.pageId === 'string' && p.payload.pageId.trim()) morceaux.push(`${t('page.label')} : ${iso(p.payload.pageId.trim())}`);   // D45
  }
  if (p.type === 'achat_usd') {
    morceaux.push(`${t('avalider.usd')} : ${iso(formatUsd(r.montantUsdCents))}`);
    if (r.taux) morceaux.push(`${t('avalider.taux')} : ${formatTaux(r.taux)}`);
    morceaux.push(`${t('avalider.plateforme')} : ${t(`avalider.plateforme_achat.${r.plateforme}`)}`);
    morceaux.push(`${t('avalider.reference')} : ${iso(r.reference ?? '')}`);
  }
  if (p.type === 'client_pages') {
    const pg = r.page ?? {};
    morceaux.push(`${t('avalider.pages.client')} : ${iso(nomClient(r.clientId))}`);
    morceaux.push(`${t('avalider.pages.action')} : ${t(`avalider.pages.action.${r.action}`)}`);
    morceaux.push(`${t('avalider.pages.plateforme')} : ${t(`pages.plateforme.${pg.plateforme}`)}`);
    morceaux.push(`${t('avalider.pages.identifiant')} : ${iso(pg.pageId ?? '')}`);
    morceaux.push(`${t('avalider.pages.nom')} : ${iso(pg.nom ?? '')}`);
    if (pg.lien) morceaux.push(`${t('avalider.pages.lien')} : ${iso(pg.lien)}`);
    if (pg.principale) morceaux.push(`${t('avalider.pages.principale')} : ${t('pages.oui')}`);
  }
  if (p.type === 'paie') morceaux.push(`${t('avalider.employe')} : ${iso(r.employeId ?? '')} · ${t('avalider.periode')} : ${r.periode ?? ''}`);
  if (r.clientNom) morceaux.push(`${t('avalider.client')} : ${iso(r.clientNom)}`);
  return morceaux;
}

function titreDe(p) {
  const r = resumeProposition(p);
  if (p.type === 'client_pages') return r.page?.nom || t('avalider.type.client_pages');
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

  const zoneLot = C.el('div', { id: 'avalider-lot-zone' });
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
  // `garder` : rechargement après une validation / un refus → même page ; changement de filtre → page 1.
  const appliquer = ({ garder = false } = {}) => {
    filtres.statut = cStatut.input.value || 'a_valider';
    filtres.type = cType.input.value || 'tous';
    const l = filtrerPropositions(toutes, filtres);
    if (garder) liste.majDonnees(l); else liste.definir(l);
    const n = compterParStatut(toutes);
    resume.textContent = t('avalider.resume', { n: n.a_valider, max: MAX_ATTENTE, validees: n.validee, refusees: n.refusee });
    afficherLot();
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

  // ---------------------------------------------------------------------------
  // Lot 35 (D35) : achats USD (ligne par ligne ou en lot). Verrou de date et doublon de référence : dits clairement,
  // jamais contournés ; la proposition reste « à valider » (l'admin refuse ou décide du verrou).
  // ---------------------------------------------------------------------------
  const lireVerrou = async () => {
    try { return (await (await import('../data/reglages.js')).lireReglages())?.caisses?.depuis ?? null; } catch { return null; }
  };

  function messageEchecAchat(e, p) {
    const date = p?.payload?.date ? formatDate(p.payload.date) : '';
    if (e?.code === 'date_verrouillee') return t('avalider.achat.verrou_court', { date, depuis: e.details?.depuis ? formatDate(e.details.depuis) : '' });
    if (e?.code === 'doublon' && e.details?.champ === 'reference') return t('avalider.achat.doublon', { ref: p?.payload?.reference ?? '' });
    return C.messageErreur(e);
  }

  /** Fenêtre « caisse payeuse » : résumé, liste des lignes bloquées, choix de la caisse. → caisse ou null (annulé). */
  async function demanderCaisseAchats({ plan, depuis }) {
    const { aValider, bloquees } = plan;
    const usd = aValider.reduce((a, p) => a + p.payload.usdCents, 0);
    const dzd = aValider.reduce((a, p) => a + p.payload.dzd, 0);
    const inhabituels = aValider.filter((p) => controleTaux(resumeProposition(p).taux) !== 'ok').length;
    const champ = C.champ({ nom: 'caisseDzd', libelle: t('avalider.achat.caisse'), type: 'select', requis: true, valeur: 'baridimob', aide: t('avalider.achat.caisse_aide'),
      options: CAISSES_DZD.map((c) => ({ valeur: c, libelle: t(`caisse.${c}`) })) });
    champ.input.removeChild(champ.input.firstElementChild);
    champ.input.value = 'baridimob';
    champ.input.id = 'avalider-achat-caisse';
    const contenu = C.el('div', { class: 'formulaire', id: 'avalider-achat-modale' },
      aValider.length ? C.el('p', { id: 'avalider-achat-resume', text: t('avalider.achat.resume', { n: aValider.length, usd: iso(formatUsd(usd)), dzd: iso(formatDzd(dzd)) }) }) : null,
      inhabituels ? C.el('p', { class: 'texte-discret', text: t('avalider.achat.taux_inhabituel', { n: inhabituels }) }) : null,
      bloquees.length ? C.el('div', { id: 'avalider-achat-bloquees' },
        C.el('p', { text: t('avalider.achat.bloquees', { n: bloquees.length }) }),
        C.el('ul', { class: 'liste-compteurs' }, ...bloquees.map((b) => C.el('li', { text: t(`avalider.achat.raison.${b.raison}`, {
          ref: iso(b.prop.payload?.reference ?? ''), date: b.prop.payload?.date ? formatDate(b.prop.payload.date) : '', depuis: depuis ? formatDate(depuis) : '' }) })))) : null,
      aValider.length ? champ.el : null);
    const boutons = aValider.length
      ? [{ libelle: t('avalider.achat.valider_n', { n: aValider.length }), valeur: 'ok', variante: 'principal' }, { libelle: t('bouton.annuler'), valeur: null, variante: 'discret' }]
      : [{ libelle: t('avalider.achat.compris'), valeur: null, variante: 'principal' }];
    const res = await C.ouvrirModale({ titre: aValider.length > 1 ? t('avalider.achat.titre_lot') : t('avalider.achat.titre'), contenu, boutons });
    return res === 'ok' ? champ.input.value : null;
  }

  /** Valide une ou plusieurs propositions d'achat USD : une seule fenêtre, puis une validation après l'autre. */
  async function validerAchat(props) {
    const depuis = await lireVerrou();
    let achatsUsd = [];
    try { achatsUsd = await api.lireReferencesAchats(); } catch { achatsUsd = []; }
    const plan = planifierLotAchats(props, { depuis, achatsUsd });
    const caisseDzd = await demanderCaisseAchats({ plan, depuis });
    if (!caisseDzd) return;
    let ok = 0;
    const echecs = [];
    for (const p of plan.aValider) {
      try { await api.validerPropositionAssistant(p, { caisseDzd }); ok += 1; } catch (e) {
        console.error(e);
        echecs.push({ prop: p, message: messageEchecAchat(e, p) });
      }
    }
    if (ok) ctx.toast(t(ok > 1 ? 'avalider.achat.ok_n' : 'avalider.validee_ok', { n: ok }), 'succes');
    if (ok) feter(ctx, { type: 'tache', cle: `valider:${plan.aValider[0].id}` });
    if (echecs.length) {
      await C.ouvrirModale({ titre: t('avalider.achat.echecs_titre'), contenu: C.el('div', { class: 'formulaire', id: 'avalider-achat-echecs' },
        C.el('p', { text: t('avalider.achat.echecs', { n: echecs.length }) }),
        C.el('ul', { class: 'liste-compteurs' }, ...echecs.map((x) => C.el('li', { text: `${x.prop.payload?.reference ?? ''} — ${x.message}` })))),
      boutons: [{ libelle: t('avalider.achat.compris'), valeur: null, variante: 'principal' }] });
    }
    await charger();
  }

  // ---------------------------------------------------------------------------
  // D38 : pages des clients (ligne par ligne ou en lot). Une seule fenêtre : résumé, lignes bloquées avec la raison, bouton
  // « Valider les n pages ». Rien n'est contourné ; chaque page est ensuite enregistrée UNE PAR UNE (transaction : page dans le
  // client + proposition validée + audit). Une ligne bloquée reste « à valider » (l'admin la refuse avec un motif).
  // ---------------------------------------------------------------------------
  async function validerPages(props) {
    const lus = await api.lireClientsDesPages(props.map((p) => p.payload?.clientId));
    for (const c of lus) nomsClients.set(c.id, c.nom);
    const plan = planifierLotPages(props, lus);
    const clientsDuLot = new Set(plan.aValider.map((p) => p.payload.clientId)).size;
    const contenu = C.el('div', { class: 'formulaire', id: 'avalider-pages-modale' },
      plan.aValider.length ? C.el('p', { id: 'avalider-pages-resume', text: t('avalider.pages.resume', { n: plan.aValider.length, c: clientsDuLot }) }) : null,
      plan.aValider.length ? C.el('ul', { class: 'liste-compteurs', id: 'avalider-pages-lignes' }, ...plan.aValider.map((p) => C.el('li', { text:
        `${iso(nomClient(p.payload.clientId))} — ${t(`avalider.pages.action.${p.payload.action}`)} : ${iso(p.payload.page.nom)} (${t(`pages.plateforme.${p.payload.page.plateforme}`)})` }))) : null,
      plan.bloquees.length ? C.el('div', { id: 'avalider-pages-bloquees' },
        C.el('p', { text: t('avalider.pages.bloquees', { n: plan.bloquees.length }) }),
        C.el('ul', { class: 'liste-compteurs' }, ...plan.bloquees.map((b) => C.el('li', { text: t(`avalider.pages.raison.${b.raison}`, {
          client: iso(nomClient(b.prop.payload?.clientId)), nom: iso(b.prop.payload?.page?.nom ?? '') }) })))) : null);
    const boutons = plan.aValider.length
      ? [{ libelle: t('avalider.pages.valider_n', { n: plan.aValider.length }), valeur: 'ok', variante: 'principal' }, { libelle: t('bouton.annuler'), valeur: null, variante: 'discret' }]
      : [{ libelle: t('avalider.pages.compris'), valeur: null, variante: 'principal' }];
    const res = await C.ouvrirModale({ titre: props.length > 1 ? t('avalider.pages.titre_lot') : t('avalider.pages.titre'), contenu, boutons });
    if (res !== 'ok') return;
    let ok = 0;
    const echecs = [];
    for (const p of plan.aValider) {
      try { await api.validerPropositionAssistant(p); ok += 1; } catch (e) {
        console.error(e);
        echecs.push({ prop: p, message: C.messageErreur(e) });
      }
    }
    if (ok) ctx.toast(t(ok > 1 ? 'avalider.pages.ok_n' : 'avalider.validee_ok', { n: ok }), 'succes');
    if (ok) feter(ctx, { type: 'tache', cle: `valider-pages:${Date.now()}` });
    if (echecs.length) {
      await C.ouvrirModale({ titre: t('avalider.pages.echecs_titre'), contenu: C.el('div', { class: 'formulaire', id: 'avalider-pages-echecs' },
        C.el('p', { text: t('avalider.pages.echecs', { n: echecs.length }) }),
        C.el('ul', { class: 'liste-compteurs' }, ...echecs.map((x) => C.el('li', { text: `${x.prop.payload?.page?.nom ?? ''} — ${x.message}` })))),
      boutons: [{ libelle: t('avalider.pages.compris'), valeur: null, variante: 'principal' }] });
    }
    await charger();
  }

  /** Bouton « Valider tous les achats USD affichés » : seulement avec les filtres « À valider » + « Achat de dollars ». */
  function afficherLot() {
    C.vider(zoneLot);
    if (filtres.statut === 'a_valider' && filtres.type === 'client_pages') {
      const lotP = filtrerPropositions(toutes, { statut: 'a_valider', type: 'client_pages' });
      if (!lotP.length) return;
      zoneLot.append(C.carte({ id: 'avalider-lot-pages', titre: t('avalider.pages.lot_titre'), enfants: [
        C.el('p', { class: 'texte-discret', text: t('avalider.pages.lot_aide', { n: lotP.length }) }),
        C.bouton({ libelle: t('avalider.pages.lot_bouton', { n: lotP.length }), variante: 'principal', icone: 'check', plein: true, id: 'avalider-lot-pages-btn',
          onClick: async () => { try { await validerPages(lotP); } catch (e) { console.error(e); ctx.toast(C.messageErreur(e), 'erreur'); } } }),
      ] }));
      return;
    }
    if (filtres.statut !== 'a_valider' || filtres.type !== 'achat_usd') return;
    const lot = filtrerPropositions(toutes, { statut: 'a_valider', type: 'achat_usd' });
    if (!lot.length) return;
    zoneLot.append(C.carte({ id: 'avalider-lot', titre: t('avalider.achat.lot_titre'), enfants: [
      C.el('p', { class: 'texte-discret', text: t('avalider.achat.lot_aide', { n: lot.length }) }),
      C.bouton({ libelle: t('avalider.achat.lot_bouton', { n: lot.length }), variante: 'principal', icone: 'check', plein: true, id: 'avalider-lot-btn',
        onClick: async () => { try { await validerAchat(lot); } catch (e) { console.error(e); ctx.toast(C.messageErreur(e), 'erreur'); } } }),
    ] }));
  }

  async function valider(p) {
    try {
      if (p.type === 'achat_usd') return await validerAchat([p]);
      if (p.type === 'client_pages') return await validerPages([p]);
      let clientId = null;
      if (['encaissement', 'sponsor'].includes(p.type)) {
        clientId = await choisirClient(p);
        if (!clientId) return;
      }
      const texte = t('avalider.confirmer', { type: t(`avalider.type.${p.type}`), titre: iso(titreDe(p)), montant: iso(formatDzd(resumeProposition(p).montantDzd)) });
      if (!(await ctx.confirmer(texte, { titre: t('avalider.valider'), ok: t('avalider.valider') }))) return;
      await api.validerPropositionAssistant(p, { clientId });
      ctx.toast(t('avalider.validee_ok'), 'succes');
      feter(ctx, { type: 'tache', cle: `valider:${p.id}` });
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
    C.actualiser(conteneur, () => [entete(), C.chargement()]);
    try {
      api = await import('../data/propositions.js');
      const d = await api.chargerPropositions();
      if (!actif) return;
      toutes = d.propositions;
      // Noms des clients des pages en attente (une lecture par client concerné, jamais toute la liste des clients)
      const idsPages = toutes.filter((p) => p.type === 'client_pages' && p.statut === 'a_valider').map((p) => p.payload?.clientId);
      nomsClients = new Map();
      if (idsPages.length) { try { for (const c of await api.lireClientsDesPages(idsPages)) nomsClients.set(c.id, c.nom); } catch { /* noms indisponibles : l'identifiant s'affiche */ } }
      // Compteur du plafond recalé sur le nombre réel (si une décision a été interrompue, ou concurrence de l'assistant).
      if (d.compteur !== d.nbAttente) { try { await api.recalerCompteur(d.nbAttente); } catch { /* sans gravité */ } }
      C.vider(conteneur).append(entete(),
        C.el('div', { class: 'pile' },
          C.carte({ enfants: [C.el('p', { text: t('avalider.explication') }), resume] }),
          C.carte({ enfants: [cStatut.el, cType.el] }),
          zoneLot,
          liste.el));
      appliquer({ garder: true });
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
