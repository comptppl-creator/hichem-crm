// =============================================================================
// src/ui/clients-ouverts.js — « Clients › Ouverts » (D20) :
//   - sectionOuverts : sponsors ouverts vivants (actif, arrêté), un par ligne, lien vers l'écran du sponsor ;
//   - afficherConfirmer : #/clients?filtre=ouverts&vue=confirmer — jours encore « estimés » de tous les sponsors,
//     cases à cocher, « Tout sélectionner », « Confirmer la sélection » au montant prévu (data/sponsors-ouverts.confirmerLignes,
//     une transaction par sponsor). Pour un montant différent : écran du sponsor › « Confirmer ».
// =============================================================================
import * as C from './composants.js';
import { t, formatDate } from '../i18n/index.js';
import { entier, formatDzd, formatUsd } from '../core/money.js';
import { normaliser } from '../core/text.js';
import { indexComptesPub, textePubSponsor, texteRechercheSponsor } from '../core/campagne-nom.js';
import { libellesComptePub } from './campagne-nom.js';
import { budgetCourant } from '../core/sponsors-ouverts.js';
import { estJour, joursEntre } from '../core/dates.js';
import { etatSponsorOuvert } from '../core/etat-fin.js';
import { lienSponsorOuvert, modaleSaisie, saisieUsd } from './clients-commun.js';
import { carteResultat } from './carte-resultat.js';
import { listePaginee } from './pagination.js';
import { champClient } from './recherche-client.js';
import { filtrePage, textePageCarte } from './par-page.js';
import { predicatPage } from '../core/par-page.js';
import { feter } from './fete.js';

/**
 * Carte résultat d'un sponsor ouvert (lot 22) : état (En cours / N jours restants / Terminé), budget du jour,
 * jours de diffusion, jours à confirmer ; toute la carte mène à l'écran du sponsor. Fiche client et « Ouverts ».
 */
export function carteSponsorOuvert(x, { today, aConfirmer = 0, titre, sousTitre, id, indexPub = null, page = null, statut = null }) {
  const p = budgetCourant(x, today);
  const finVue = estJour(x.fin) && x.fin < today ? x.fin : today;
  const jours = estJour(x.debut) && estJour(today) && x.debut <= today ? joursEntre(x.debut, finVue) + 1 : 0;
  return carteResultat({
    id, lien: lienSponsorOuvert(x.id), etat: etatSponsorOuvert(x, today), titre,
    statut: statut ?? t(`so.statut.${x.statut}`), sousTitre: sousTitre ?? t('so.depuis', { date: formatDate(x.debut) }),
    // D44 : la colonne « Type » (Ouvert) est remplacée par « Compte pub » ; le type reste dans l'écran du sponsor
    comptePub: indexPub ? textePubSponsor(x, indexPub, libellesComptePub()) : null, campagne: x.campagne || null, page,
    chiffres: [
      { valeur: p ? C.isoler(formatUsd(p.budgetUsdCents)) : '—', libelle: t('fsec.par_jour') },
      { valeur: String(jours), libelle: t('fsec.jours_diffusion') },
      { valeur: String(aConfirmer), libelle: t('fsec.a_confirmer'), ton: aConfirmer ? 'alerte' : undefined },
    ],
    bandeau: aConfirmer ? { texte: t('so.n_a_confirmer', { n: aConfirmer }), ton: 'alerte' } : null,
  });
}

export const LIEN_CONFIRMER = '#/clients?filtre=ouverts&vue=confirmer';

/**
 * Carte « Sponsors ouverts » du filtre Ouverts. donnees = { sponsorsOuverts, lignesSo, clients }.
 * D47 : `filtre` = { clientId, page } (état gardé par l'écran) ; `surChoix()` redessine après un changement. Le filtre « Page »
 * n'apparaît que pour un client choisi qui a des pages (« sans page » et pages archivées comprises dans ses choix).
 */
export function sectionOuverts(ctx, donnees, { recherche = '', filtre = { clientId: '', page: '' }, surChoix = () => {} } = {}) {
  const clientsParId = new Map((donnees.clients ?? []).map((c) => [c.id, c]));
  const mots = recherche ? normaliser(recherche).split(' ').filter(Boolean) : [];
  const indexPub = indexComptesPub(donnees.comptesPub);          // UNE lecture des comptes pub pour tout l'écran
  const estimees = new Map();
  for (const l of donnees.lignesSo ?? []) if (l.statut === 'estime') estimees.set(l.sponsorId, (estimees.get(l.sponsorId) ?? 0) + 1);
  const nomDe = (s) => clientsParId.get(s.clientId)?.nom ?? s.clientNom ?? '';
  const clientChoisi = filtre.clientId ? clientsParId.get(filtre.clientId) ?? null : null;
  const surPage = clientChoisi && filtre.page ? predicatPage(clientChoisi, filtre.page) : null;
  const liste = (donnees.sponsorsOuverts ?? [])
    .filter((s) => !filtre.clientId || s.clientId === filtre.clientId)
    .filter((s) => !surPage || surPage(s))
    .filter((s) => { if (!mots.length) return true; const x = texteRechercheSponsor(s, clientsParId.get(s.clientId)); return mots.every((m) => x.includes(m)); })
    .sort((a, b) => String(nomDe(a)).localeCompare(String(nomDe(b))) || (a.debut < b.debut ? 1 : -1));
  const total = [...estimees.values()].reduce((a, b) => a + b, 0);
  const today = ctx.today();
  const rendre = (s) => carteSponsorOuvert(s, {
    today, aConfirmer: estimees.get(s.id) ?? 0, id: `ouvert-${s.id}`, indexPub, titre: nomDe(s) || t(`sponso.plateforme.${s.plateforme}`),
    sousTitre: [t(`sponso.plateforme.${s.plateforme}`), t('so.depuis', { date: formatDate(s.debut) })].join(' · '),
    page: clientsParId.get(s.clientId) ? textePageCarte(clientsParId.get(s.clientId), s.pageId) : null,
  });
  // Liste bornée (sponsors vivants, déjà en mémoire) : pages numérotées.
  const lp = listePaginee({ id: 'ouverts', items: liste, rendreLigne: rendre, etiquette: t('so.liste_titre', { n: liste.length }),
    vide: C.etatVide({ titre: t('so.liste_vide'), texte: t('so.liste_vide_texte'), icone: 'vide' }) });
  // D47 : champ « Client » (facultatif) puis, pour ce client, filtre « Page » ; sans client, une phrase explique pourquoi pas de filtre.
  const cClient = champClient({ nom: 'ouvertsClient', libelle: t('page.client'), clients: donnees.clients ?? [], requis: false, aide: t('page.client_aide'), valeur: filtre.clientId });
  cClient.input.addEventListener('change', () => { filtre.clientId = cClient.lire() ?? ''; filtre.page = ''; surChoix(); });
  const fPage = clientChoisi ? filtrePage({ client: clientChoisi, etat: filtre, id: 'ouverts-page', surChoix }) : null;
  return C.carte({
    id: 'sponsors-ouverts', titre: t('so.liste_titre', { n: liste.length }), sousTitre: t('so.liste_aide'),
    enfants: [
      cClient.el,
      clientChoisi ? fPage : C.el('p', { class: 'texte-discret', id: 'ouverts-page-d-abord', text: t('page.client_d_abord') }),
      total ? C.lienBouton({ libelle: t('so.confirmer_jours', { n: total }), lien: LIEN_CONFIRMER, variante: 'principal', plein: true, id: 'btn-vue-confirmer' }) : null,
      lp.el,
    ].filter(Boolean),
  });
}

/** Vue « Confirmer les jours » (plein écran). */
export async function afficherConfirmer(conteneur, ctx) {
  let actif = true;
  let sod = null;
  let d = null;
  const choisis = new Set();
  const entete = () => C.titreEcran(t('so.vue_confirmer'), { retour: '#/clients?filtre=ouverts', sousTitre: t('so.vue_confirmer_aide') });

  const charger = async () => {
    if (!actif) return;
    C.vider(conteneur).append(entete(), C.chargement());
    try {
      const [ch, s] = await Promise.all([import('../data/chargements.js'), import('../data/sponsors-ouverts.js')]);
      sod = s;
      d = await ch.chargerSponsorsOuverts();
      if (!actif) return;
      choisis.clear();
      monter();
    } catch (e) {
      if (actif) C.vider(conteneur).append(entete(), C.erreurLisible(e, { reessayer: charger }));
    }
  };

  function monter() {
    const clientsParId = new Map((d.clients ?? []).map((c) => [c.id, c]));
    const soParId = new Map((d.sponsorsOuverts ?? []).map((s) => [s.id, s]));
    const estimees = (d.lignesSo ?? []).filter((l) => l.statut === 'estime' && soParId.has(l.sponsorId));
    if (estimees.length === 0) {
      C.vider(conteneur).append(entete(), C.etatVide({ titre: t('so.rien_a_confirmer'), icone: 'check', action: { libelle: t('so.retour_liste'), lien: '#/clients?filtre=ouverts' } }));
      return;
    }
    const cases = [];
    const bouton = C.bouton({ libelle: '', variante: 'principal', plein: true, taille: 'geant', id: 'btn-confirmer-selection', onClick: confirmer });
    const majBouton = () => {
      bouton.textContent = t('so.confirmer_selection', { n: choisis.size });
      bouton.disabled = choisis.size === 0;
    };
    const parSponsor = new Map();
    for (const l of estimees) parSponsor.set(l.sponsorId, [...(parSponsor.get(l.sponsorId) ?? []), l]);
    const groupes = [...parSponsor.entries()].map(([sponsorId, lignes]) => {
      const s = soParId.get(sponsorId);
      const nom = clientsParId.get(s.clientId)?.nom ?? s.clientNom ?? '';
      const items = [...lignes].sort((a, b) => (a.jour < b.jour ? -1 : 1)).map((l) => {
        const id = `case-${l.id}`;
        const input = C.el('input', { type: 'checkbox', id, class: 'ver-case', data: { ligne: l.id } });
        input.addEventListener('change', () => { if (input.checked) choisis.add(l.id); else choisis.delete(l.id); majBouton(); });
        cases.push({ input, id: l.id });
        // Comme l'ancien CRM : la dépense réelle d'un jour se saisit aussi ici (« Autre montant »).
        return C.el('div', { class: 'pile', id: `confirmer-${l.id}` },
          C.el('label', { class: 'ver-select', attrs: { for: id } }, input,
            C.el('span', { text: `${formatDate(l.jour)} — ${t('so.ligne_prevu_court', { prevu: C.isoler(formatUsd(l.estimeUsdCents)), montant: C.isoler(formatDzd(entier(l.dzd))) })}` })),
          C.bouton({ libelle: t('so.autre_montant'), variante: 'secondaire', plein: true, onClick: () => autreMontant(l) }));
      });
      return C.carte({
        id: `groupe-${sponsorId}`, titre: [nom, t(`sponso.plateforme.${s.plateforme}`)].filter(Boolean).join(' — '),
        enfants: [C.el('div', { class: 'pile' }, items), C.lienBouton({ libelle: t('so.voir_sponsor'), lien: lienSponsorOuvert(sponsorId), variante: 'discret', plein: true })],
      });
    });
    const tout = C.bouton({ libelle: t('so.tout_selectionner'), variante: 'secondaire', plein: true, id: 'btn-tout-selectionner', onClick: () => {
      const tous = cases.every((c) => c.input.checked);
      for (const c of cases) { c.input.checked = !tous; if (!tous) choisis.add(c.id); else choisis.delete(c.id); }
      majBouton();
    } });
    majBouton();
    C.vider(conteneur).append(entete(),
      C.el('p', { class: 'texte-discret', id: 'resume-confirmer', text: t('so.resume_confirmer', { n: estimees.length }) }),
      tout, ...groupes, bouton);
  }

  async function autreMontant(l) {
    const champ = C.champ({ nom: 'usd', libelle: t('so.depense_reelle'), requis: true, inputmode: 'decimal',
      valeur: String(entier(l.usdCents) / 100).replace('.', ','), aide: t('so.depense_reelle_aide', { prevu: C.isoler(formatUsd(l.estimeUsdCents)) }) });
    const ok = await modaleSaisie({
      titre: t('so.confirmer_jour', { date: formatDate(l.jour) }), champs: [champ], ok: t('so.confirmer'),
      valider: (v) => (Number.isSafeInteger(saisieUsd(v.usd)) ? [] : [{ champ: 'usd', code: 'montant_invalide' }]),
      onValider: async (v) => {
        const c = saisieUsd(v.usd);
        if (c > 2 * entier(l.estimeUsdCents) && !(await ctx.confirmer(t('so.depense_double', { montant: C.isoler(formatUsd(c)), prevu: C.isoler(formatUsd(l.estimeUsdCents)) }), { ok: t('bouton.confirmer') }))) return false;
        await sod.confirmerLigne(l.id, c);
        return true;
      },
    });
    if (ok === true) { ctx.toast(t('so.confirme_ok'), 'succes'); feter(ctx, { type: 'tache', cle: `depense:${l.id}` }); await charger(); }
  }

  async function confirmer() {
    if (choisis.size === 0) return;
    const parId = new Map((d.lignesSo ?? []).map((l) => [l.id, l]));
    const liste = [...choisis].map((id) => parId.get(id)).filter(Boolean).map((l) => ({ ligneId: l.id, usdCents: entier(l.estimeUsdCents) }));
    if (!(await ctx.confirmer(t('so.tout_confirmer_texte', { n: liste.length }), { titre: t('so.vue_confirmer'), ok: t('so.confirmer') }))) return;
    try {
      const r = await sod.confirmerLignes(liste);
      if (r.confirmees) feter(ctx, { type: 'tache', cle: `depenses:${liste[0].ligneId}:${r.confirmees}` });
      ctx.toast(t('so.confirmes_ok', { n: r.confirmees }), 'succes');
    } catch (e) {
      ctx.toast(C.messageErreur(e), 'erreur');
    }
    await charger();
  }

  await charger();
  return () => { actif = false; };
}
