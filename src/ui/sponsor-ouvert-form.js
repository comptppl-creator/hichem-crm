// =============================================================================
// src/ui/sponsor-ouvert-form.js — « Nouveau sponsoring › Ouvert (budget / jour) »
// (#/nouveau-sponsoring?type=ouvert[&client={id}][&relancer={sponsorId}]) — ARCHITECTURE §10.1, D20.
//
// Module séparé du formulaire « Date fixe » (operation-form.js) : celui-ci n'est touché que par l'ajout des deux
// boutons de choix. Champs : Client (recherche, champClient) · Début (défaut aujourd'hui) · Plateforme · Compte pub ·
// Budget par jour ($) · Taux client (DA/$, prérempli réglages.tauxVente ; modifiable par l'admin seulement) ·
// Exécuté par (OBLIGATOIRE, aucune présélection) · Note. Aperçu : « Soit X DA par jour ajoutés à la dette… ».
// Avertissements (core/sponsors-ouverts.avertissementsSponsorOuvert) confirmés dans une fenêtre, puis
// data/sponsors-ouverts.creerSponsorOuvert (création + génération des jours déjà terminés) → écran du sponsor.
// =============================================================================
import * as C from './composants.js';
import { champClient } from './recherche-client.js';
import { t, formatDate } from '../i18n/index.js';
import { formatDzd, formatTaux, formatUsd, usdCentsVersDzd } from '../core/money.js';
import { PLATEFORMES } from '../core/constants.js';
import { validerSponsorOuvert } from '../core/validation.js';
import { MAX_CAMPAGNE, normaliserCampagne } from '../core/campagne-nom.js';
import { blocCiblageForm } from './ciblage.js';
import { avertissementsSponsorOuvert, parametres, dernierTauxClient } from '../core/sponsors-ouverts.js';
import { sourcesDe } from '../core/fusion-clients.js';
import { joursEntre } from '../core/dates.js';
import { champPageSponsor } from './par-page.js';
import { saisieUsd, saisieTaux, lienFiche, lienSponsoring, lienSponsorOuvert } from './clients-commun.js';
import { feter } from './fete.js';

/** Les deux gros boutons « Date fixe » | « Ouvert (budget / jour) » en haut de « Nouveau sponsoring ». */
export function choixType(type, idClient) {
  const lien = (ouvert) => (ouvert
    ? `#/nouveau-sponsoring?type=ouvert${idClient ? `&client=${encodeURIComponent(idClient)}` : ''}`
    : (idClient ? lienSponsoring(idClient) : '#/nouveau-sponsoring'));
  const b = (ouvert) => {
    const a = C.lienBouton({ libelle: ouvert ? t('so.type_ouvert') : t('so.type_fixe'), lien: lien(ouvert), plein: true,
      variante: (type === 'ouvert') === ouvert ? 'principal' : 'secondaire', id: ouvert ? 'btn-type-ouvert' : 'btn-type-fixe' });
    a.setAttribute('aria-current', (type === 'ouvert') === ouvert ? 'true' : 'false');
    return a;
  };
  return C.el('div', { class: 'filtres', id: 'choix-type-sponsoring', attrs: { role: 'group', 'aria-label': t('so.type_titre') } }, b(false), b(true));
}

export async function afficher(conteneur, ctx) {
  let actif = true;
  const idClient = ctx.route?.params?.client ?? null;
  const idRelancer = ctx.route?.params?.relancer ?? null;
  const retour = idClient ? lienFiche(idClient) : '#/aujourdhui';
  const entete = () => C.titreEcran(t('ecran.nouveau_sponsoring'), { retour });

  C.vider(conteneur).append(entete(), choixType('ouvert', idClient), C.chargement());
  let donnees;
  try {
    const [{ chargerClients, chargerFicheClient, chargerSponsorsOuverts }, { repos }, sod] = await Promise.all([
      import('../data/chargements.js'), import('../data/repo.js'), import('../data/sponsors-ouverts.js')]);
    const [{ clients }, comptesPub, precedent] = await Promise.all([
      chargerClients(), repos.comptesPub.list().catch(() => []),
      idRelancer ? repos.sponsorsOuverts.get(idRelancer).catch(() => null) : null]);
    donnees = { clients, comptesPub, precedent, chargerFicheClient, chargerSponsorsOuverts, sod };
  } catch (e) {
    if (actif) C.vider(conteneur).append(entete(), choixType('ouvert', idClient), C.erreurLisible(e, { reessayer: () => ctx.aller(ctx.route?.chemin ? `#/${ctx.route.chemin}?type=ouvert` : '#/nouveau-sponsoring?type=ouvert') }));
    return () => { actif = false; };
  }
  if (!actif) return () => {};
  const { clients, chargerFicheClient, chargerSponsorsOuverts, sod } = donnees;
  const comptes = (donnees.comptesPub ?? []).filter((c) => c.actif !== false).sort((a, b) => String(a.nom).localeCompare(String(b.nom), 'fr'));
  // Un client archivé ne reçoit pas de sponsor ouvert (le désarchiver d'abord, fiche › Détails).
  const clientsOk = clients.filter((c) => !c.archive).sort((a, b) => String(a.nomRecherche ?? a.nom).localeCompare(String(b.nomRecherche ?? b.nom)));
  if (clientsOk.length === 0) {
    C.vider(conteneur).append(entete(), choixType('ouvert', idClient), C.etatVide({ titre: t('sponso.aucun_client'), texte: t('sponso.aucun_client_texte'), icone: 'clients',
      action: { libelle: t('sponso.aller_clients'), lien: '#/clients' } }));
    return () => { actif = false; };
  }
  const prm = parametres(ctx.reglages);
  const montant = (n) => C.isoler(formatDzd(n));
  const tauxDefaut = ctx.reglages?.tauxVente ?? 357;
  const precedent = donnees.precedent && clientsOk.some((c) => c.id === donnees.precedent.clientId) ? donnees.precedent : null;
  const dernierPalier = precedent?.paliers?.[precedent.paliers.length - 1] ?? null;
  const choisi = precedent?.clientId ?? (clientsOk.some((c) => c.id === idClient) ? idClient : '');

  // -- Champs -----------------------------------------------------------------
  const client = champClient({ nom: 'client', libelle: t('sponso.client'), requis: true, valeur: choisi, clients: clientsOk });
  // Page du client (D45) : obligatoire dès 2 pages, automatique à 1 ; suit le client choisi.
  const clientDe = (id) => clientsOk.find((c) => c.id === id) ?? null;
  const page = champPageSponsor({ client: clientDe(choisi), valeur: precedent?.pageId ?? '' });
  client.input.addEventListener('change', () => page.maj(clientDe(client.lire())));
  const debut = C.champ({ nom: 'debut', libelle: t('so.debut'), type: 'date', requis: true, valeur: ctx.today(), aide: t('so.debut_aide', { n: prm.rattrapageMaxJours }) });
  const plateforme = C.champ({ nom: 'plateforme', libelle: t('sponso.plateforme'), type: 'select', requis: true, valeur: precedent?.plateforme ?? 'meta',
    options: PLATEFORMES.map((p) => ({ valeur: p, libelle: t(`sponso.plateforme.${p}`) })) });
  const comptePub = comptes.length ? C.champ({ nom: 'comptePub', libelle: t('sponso.compte_pub'), type: 'select', valeur: precedent?.comptePubId ?? '',
    aide: t('sponso.compte_pub_aide'), options: comptes.map((c) => ({ valeur: c.id, libelle: `${c.nom} (${t(`sponso.plateforme.${c.plateforme}`)})` })) }) : null;
  // Nom de la campagne (D44) : facultatif, jamais obligatoire ; modifiable plus tard depuis l'écran du sponsor.
  const campagne = C.champ({ nom: 'campagne', libelle: t('cnom.label'), longueurMax: MAX_CAMPAGNE, aide: t('cnom.aide'), placeholder: t('cnom.exemple') });
  campagne.input.id = 'champ-campagne-nom';
  const budget = C.champ({ nom: 'budget', libelle: t('so.budget_jour'), requis: true, inputmode: 'decimal', placeholder: t('sponso.budget_exemple'),
    valeur: dernierPalier ? String(dernierPalier.budgetUsdCents / 100).replace('.', ',') : '', aide: t('so.budget_jour_aide') });
  const taux = C.champ({ nom: 'taux', libelle: t('so.taux_client'), requis: true, inputmode: 'decimal',
    valeur: formatTaux(dernierPalier?.tauxVente ?? tauxDefaut), aide: ctx.estAdmin ? t('so.taux_client_aide_admin') : t('so.taux_client_aide') });
  let tauxPropose = dernierPalier?.tauxVente ?? tauxDefaut;   // valeur proposée (trace si l'équipe la change)
  // Taux proposé = dernier taux de vente d'un sponsor ouvert de CE client (fiches fusionnées comprises), modifiable (admin) ;
  // sans historique : comportement habituel (réglage). Ne recalcule aucun sponsor existant.
  const aideTaux = taux.el?.querySelector?.('.champ-aide') ?? null;
  const aideBase = aideTaux?.textContent ?? '';
  let tauxTouche = false;
  taux.input.addEventListener('input', () => { tauxTouche = true; });
  let numeroTaux = 0;
  const proposerTaux = async (idClientChoisi) => {
    const n = ++numeroTaux;
    if (aideTaux) aideTaux.textContent = aideBase;
    if (!idClientChoisi || precedent) return;
    try {
      const ids = [idClientChoisi, ...sourcesDe(idClientChoisi, clients)];
      const { repos } = await import('../data/repo.js');
      const sponsors = await repos.sponsorsOuverts.list({ where: [['clientId', 'in', ids.slice(0, 30)]] });
      const d = dernierTauxClient(sponsors, ids);
      if (n !== numeroTaux || !d) return;
      tauxPropose = d.tauxVente;
      if (!tauxTouche) { taux.input.value = formatTaux(d.tauxVente); taux.input.dispatchEvent(new Event('input')); tauxTouche = false; }
      if (aideTaux) aideTaux.textContent = `${aideBase} ${t('so.taux_dernier', { date: d.du.split('-').reverse().join('/') })}`.trim();
    } catch { /* jamais bloquant : le taux du réglage reste proposé */ }
  };
  const apercu = C.el('p', { class: 'carte ton-info', id: 'apercu-ouvert', attrs: { role: 'status' } });
  const executePar = C.selecteurExecutant();
  const note = C.champ({ nom: 'note', libelle: t('fiche.note'), type: 'textarea', lignes: 2, longueurMax: 500 });
  const ciblage = blocCiblageForm({ client: clientDe(client.lire()), precedent });   // D56 : suggestion modifiable, posée après la création
  client.input.addEventListener('change', () => ciblage.maj(clientDe(client.lire())));
  const estNous = () => clientDe(client.lire())?.compteNous === true;   // compte à nous : jamais facturé, pas de taux client
  const majNous = () => { taux.el.hidden = estNous(); apercu.hidden = estNous(); };
  client.input.addEventListener('change', majNous);
  majNous();
  client.input.addEventListener('change', () => proposerTaux(client.lire()));
  proposerTaux(client.lire());
  const champs = [client, page, debut, plateforme, comptePub, campagne, ciblage.champ, budget, taux,
    { el: apercu, nom: '_apercu', lire: () => null, erreur() {}, focus() {} }, executePar, note].filter(Boolean);

  const saisie = (v) => ({
    clientId: v.client, plateforme: v.plateforme, comptePubId: comptes.some((c) => c.id === v.comptePub) ? v.comptePub : null,
    executePar: v.executePar, debut: v.debut, budgetUsdCents: saisieUsd(v.budget), tauxVente: saisieTaux(v.taux), tauxPropose, note: v.note ?? '',
    campagne: normaliserCampagne(v.campagne),
    pageId: v.page ?? '',
  });

  const majApercu = () => {
    const s = saisie(Object.fromEntries(champs.map((c) => [c.nom, c.lire()])));
    if (!Number.isSafeInteger(s.budgetUsdCents) || s.budgetUsdCents <= 0 || !Number.isFinite(s.tauxVente) || s.tauxVente <= 0) {
      apercu.textContent = t('so.apercu_vide');
      return;
    }
    const parJour = usdCentsVersDzd(s.budgetUsdCents, s.tauxVente);
    const lignes = [t('so.apercu_jour', { montant: montant(parJour) })];
    const n = typeof s.debut === 'string' && s.debut < ctx.today() ? Math.max(0, joursEntre(s.debut, ctx.today())) : 0;
    if (n > 0) lignes.push(t('so.apercu_rattrapage', { n, montant: montant(n * parJour) }));
    apercu.textContent = lignes.join(' ');
  };
  for (const c of [budget, taux, debut]) c.input.addEventListener('input', majApercu);
  debut.input.addEventListener('change', majApercu);
  majApercu();

  const valider = (v) => {
    const s = saisie(v);
    if (estNous()) s.tauxVente = 0;
    const res = validerSponsorOuvert(s, { nous: estNous(), today: ctx.today(), depuis: ctx.reglages?.caisses?.depuis ?? null, rattrapageMaxJours: prm.rattrapageMaxJours });
    const carte = { clientId: 'client', budgetUsdCents: 'budget', tauxVente: 'taux', comptePubId: 'comptePub' };
    return [...res.erreurs.map((e) => ({ ...e, champ: carte[e.champ] ?? e.champ })), ...page.erreurs()];     // D45 : page obligatoire dès 2 pages
  };

  function texteAvertissement(a) {
    const v = a.vars ?? {};
    switch (a.code) {
      case 'marge_faible': return !ctx.estAdmin ? t('sponso.avert.prix_bas') : t('so.avert.marge_faible', { marge: formatTaux(v.marge), min: formatTaux(v.min) });
      case 'taux_inhabituel': return t('so.avert.taux_inhabituel', { taux: formatTaux(v.taux), min: v.min, max: v.max });
      case 'rattrapage': return t('so.avert.rattrapage', { n: v.n, montant: montant(v.dzd) });
      case 'doublon': return t('so.avert.doublon', { n: v.n });
      case 'plafond_depasse': return t('so.avert.plafond', { dette: montant(v.detteDzd), limite: montant(v.limiteDzd) });
      default: return t('sponso.avert.autre');
    }
  }

  const form = C.formulaire({
    champs, libelleEnvoyer: t('so.creer'), id: 'form-sponsor-ouvert', valider,
    annuler: () => ctx.aller(retour),
    onEnvoyer: async (v) => {
      const s = saisie(v);
      if (estNous()) { s.tauxVente = 0; delete s.tauxPropose; }
      const [fiche, vivants] = await Promise.all([chargerFicheClient(s.clientId), chargerSponsorsOuverts().catch(() => ({ sponsorsOuverts: [] }))]);
      const tauxAchat = ctx.reglages?.tauxAchat ?? 255;
      const avert = avertissementsSponsorOuvert({ ...s, tauxAchat }, { sponsors: vivants.sponsorsOuverts, client: fiche.client, reglages: ctx.reglages, today: ctx.today() });
      if (avert.length && !estNous()) {
        const r = await C.ouvrirModale({
          titre: t('so.confirmer_titre'),
          contenu: [
            C.el('p', { class: 'modale-texte', text: t('so.confirmer_resume', { client: fiche.client?.nom ?? '', budget: C.isoler(formatUsd(s.budgetUsdCents)), date: formatDate(s.debut) }) }),
            C.el('ul', { class: 'liste avertissements', id: 'liste-avertissements' }, avert.map((a) => C.el('li', { class: 'avertissement' }, C.icone('alerte', { taille: 22 }), C.el('span', { text: texteAvertissement(a) })))),
          ],
          boutons: [{ libelle: t('sponso.confirmer_quand_meme'), variante: 'principal', valeur: true }, { libelle: t('sponso.confirmer_revenir'), variante: 'discret', valeur: false }],
        });
        if (r !== true) return;
      }
      const id = await sod.creerSponsorOuvert(s);
      if (ciblage.valeur()) { try { await sod.cibler(id, ciblage.valeur()); } catch { ctx.toast(t('ciblage.echec'), 'alerte'); } }
      ctx.toast(t('so.cree_ok', { client: fiche.client?.nom ?? '' }), 'succes');
      feter(ctx, { type: 'tache', cle: `so:${id}` });
      ctx.aller(lienSponsorOuvert(id));
      return id;
    },
  });

  C.vider(conteneur).append(
    entete(), choixType('ouvert', idClient),
    C.el('p', { class: 'texte-discret', text: t('so.intro') }),
    ...(precedent ? [C.el('p', { class: 'carte ton-info', id: 'relance-info', text: t('so.relancer_info') })] : []),
    form.el);
  return () => { actif = false; };
}

export const rendre = afficher;
