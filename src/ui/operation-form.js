// =============================================================================
// src/ui/operation-form.js — « Nouveau sponsoring » (#/nouveau-sponsoring?client={id}).
//
// Champs : client, offre (ou personnalisée), plateforme, prix (DA), budget pub ($), taux, durée (jours),
// paiement immédiat facultatif (rien / tout / une partie + caisse), « Exécuté par » (OBLIGATOIRE,
// AUCUNE présélection : selecteurExecutant), « Enregistré par » (automatique, lecture seule), note.
//
// Renouvellement : `#/nouveau-sponsoring?client={id}&renouveler={idSponsoring}` pré-remplit offre, plateforme,
// compte pub, prix, budget et durée d'après le sponsoring précédent (le taux reste le taux du jour ;
// « Exécuté par » reste vide : il faut toujours le choisir).
//
// En haut : deux boutons « Date fixe » | « Ouvert (budget / jour) » (sponsor ouvert : sponsor-ouvert-form.js, D20).
//
// Saisie en 3 clics (lot 25, D29) : dès qu'un client existant est choisi, offre / prix / budget / durée / plateforme /
// compte pub sont repris de SON dernier sponsor (une lecture limit 1, aucune écriture) ; badge « Repris du dernier sponsor » ;
// ce que l'employé a déjà saisi n'est jamais écrasé. Inactif en renouvellement (le sponsoring précédent fait foi).
//
// Avant d'enregistrer : core/operations.avertissementsOperation (doublon, marge faible, vente à perte,
// plafond de dette) + taux inhabituel sont listés dans une fenêtre de confirmation ; le sponsoring
// n'est créé que si la personne confirme. Écriture : data/metier.enregistrerOperation (une transaction :
// opération + encaissement éventuel + solde du client + journal).
// =============================================================================
import * as C from './composants.js';
import { champClient } from './recherche-client.js';
import { t, formatDate } from '../i18n/index.js';
import { formatDzd, formatTaux, margeParDollar } from '../core/money.js';
import { ErreurMetier } from '../core/erreurs.js';
import { avertissementsOperation } from '../core/operations.js';
import { tauxActuel, controleTaux } from '../core/usd-purchases.js';
import { PLATEFORMES } from '../core/constants.js';
import { validerOperation } from '../core/validation.js';
import { MAX_CAMPAGNE, normaliserCampagne } from '../core/campagne-nom.js';
import { ouvrirLienCampagne } from './campagne-lien.js';
import { blocCiblageForm } from './ciblage.js';
import { champPageSponsor } from './par-page.js';
import { reprendreDernier, reprisesAEcrire } from '../core/saisie-rapide.js';
import { blocSaisiePhrase } from './saisie-phrase.js';
import { blocAntiFautes } from './anti-fautes.js';
import { groupePaiement, saisieDzd, saisieUsd, saisieTaux, saisieEntier, lienFiche } from './clients-commun.js';
import { feter } from './fete.js';

export async function afficher(conteneur, ctx) {
  // « Ouvert (budget / jour) » : module séparé (sponsor-ouvert-form.js), ce formulaire n'est pas modifié (D20).
  if (ctx.route?.params?.type === 'ouvert') {
    const m = await import('./sponsor-ouvert-form.js');
    return m.afficher(conteneur, ctx);
  }
  const { choixType } = await import('./sponsor-ouvert-form.js');
  let actif = true;
  const idClient = ctx.route?.params?.client ?? null;
  const idProlonger = ctx.route?.params?.prolonger ?? null;             // lot 11 : ligne ajoutée au même sponsor
  const idRenouveler = idProlonger ?? ctx.route?.params?.renouveler ?? null;
  const retour = idClient ? lienFiche(idClient) : '#/aujourdhui';
  const entete = () => C.titreEcran(t(idProlonger ? 'prolonger.titre' : 'ecran.nouveau_sponsoring'), { retour });

  C.vider(conteneur).append(entete(), C.chargement());
  let donnees;
  try {
    const [{ chargerClients, chargerFicheClient, chargerDernierSponsor }, { repos }, metier] = await Promise.all([
      import('../data/chargements.js'), import('../data/repo.js'), import('../data/metier.js')]);
    const [{ clients }, offres, achats, comptesPub, precedent] = await Promise.all([
      chargerClients(), repos.offres.list(), repos.achatsUsd.list({ orderBy: [['date', 'desc']], limit: 5 }),
      repos.comptesPub.list().catch(() => []),
      idRenouveler ? repos.operations.get(idRenouveler).catch(() => null) : null]);
    donnees = { clients, offres, achats, comptesPub, chargerFicheClient, chargerDernierSponsor, metier, precedent };
  } catch (e) {
    if (actif) C.vider(conteneur).append(entete(), C.erreurLisible(e, { reessayer: () => ctx.aller(`#/nouveau-sponsoring${idClient ? `?client=${encodeURIComponent(idClient)}` : ''}`) }));
    return () => { actif = false; };
  }
  if (!actif) return () => {};
  const { clients, achats, chargerFicheClient, chargerDernierSponsor, metier } = donnees;
  const comptes = (donnees.comptesPub ?? []).filter((c) => c.actif !== false)
    .sort((a, b) => String(a.nom).localeCompare(String(b.nom), 'fr'));
  const offres = donnees.offres.filter((o) => o.actif !== false).sort((a, b) => String(a.nom).localeCompare(String(b.nom), 'fr'));
  const clientsOk = clients.filter((c) => !c.archive || c.id === idClient)
    .sort((a, b) => String(a.nomRecherche ?? a.nom).localeCompare(String(b.nomRecherche ?? b.nom)));

  if (clientsOk.length === 0) {
    C.vider(conteneur).append(entete(), C.etatVide({ titre: t('sponso.aucun_client'), texte: t('sponso.aucun_client_texte'), icone: 'clients',
      action: { libelle: t('sponso.aller_clients'), lien: '#/clients' } }));
    return () => { actif = false; };
  }

  // -- Champs -----------------------------------------------------------------
  const montant = (n) => C.isoler(formatDzd(n));
  const client = champClient({ nom: 'client', libelle: t('sponso.client'), requis: true, valeur: clientsOk.some((c) => c.id === idClient) ? idClient : '',
    clients: clientsOk });
  // Page du client (D45) : liste obligatoire dès 2 pages, automatique à 1, rien à 0 ; suit le client choisi.
  const clientDe = (id) => clientsOk.find((c) => c.id === id) ?? null;
  const page = champPageSponsor({ client: clientDe(client.lire()) });
  const offre = C.champ({ nom: 'offre', libelle: t('sponso.offre'), type: 'select', requis: true, valeur: '', aide: offres.length ? undefined : t('sponso.offre_aucune'),
    options: [...offres.map((o) => ({ valeur: o.id, libelle: `${o.nom} — ${formatDzd(o.prixDzd)}` })), { valeur: 'perso', libelle: t('sponso.offre_perso') }] });
  const libelle = C.champ({ nom: 'libelle', libelle: t('sponso.libelle'), longueurMax: 80, placeholder: t('sponso.libelle_exemple') });
  libelle.el.hidden = true;
  const plateforme = C.champ({ nom: 'plateforme', libelle: t('sponso.plateforme'), type: 'select', requis: true, valeur: 'meta',
    options: PLATEFORMES.map((p) => ({ valeur: p, libelle: t(`sponso.plateforme.${p}`) })) });
  // Compte pub utilisé (facultatif : vide = organique / inconnu) — rentabilité par compte, suivi du seuil.
  const comptePub = comptes.length ? C.champ({ nom: 'comptePub', libelle: t('sponso.compte_pub'), type: 'select', valeur: '',
    aide: t('sponso.compte_pub_aide'), options: comptes.map((c) => ({ valeur: c.id, libelle: `${c.nom} (${t(`sponso.plateforme.${c.plateforme}`)})` })) }) : null;
  // Nom de la campagne (D44) : facultatif, jamais obligatoire ; modifiable plus tard depuis la fiche du sponsor.
  const campagne = C.champ({ nom: 'campagne', libelle: t('cnom.label'), longueurMax: MAX_CAMPAGNE, aide: t('cnom.aide'), placeholder: t('cnom.exemple') });
  campagne.input.id = 'champ-campagne-nom';
  // « Confirmer le lien de la campagne » (lot 23) : facultatif ; le lien est posé APRÈS l'enregistrement (modification).
  let lienChoisi = null;
  const lienResume = C.el('p', { class: 'texte-discret', id: 'lien-campagne-resume', text: t('campagnes.resume_aucun'), attrs: { role: 'status' } });
  const lienBouton = C.bouton({
    libelle: t('campagnes.bouton'), variante: 'secondaire', plein: true, id: 'btn-lien-campagne',
    onClick: async () => {
      const cl = clientsOk.find((x) => x.id === client.lire());
      const lien = await ouvrirLienCampagne({
        clientNom: cl?.nom ?? '', aliases: cl?.aliasCampagnes ?? [], lienActuel: lienChoisi,
        sponsor: [cl?.nom, offres.find((o) => o.id === offre.lire())?.nom ?? libelle.lire()].filter(Boolean).join(' — '),
      });
      if (!lien) return;
      const { resume, ...champsLien } = lien;
      lienChoisi = champsLien;
      lienResume.textContent = t('campagnes.resume', { texte: resume, statut: t('campagnes.statut.confirme') });
    },
  });
  const blocLien = { el: C.el('div', { class: 'lien-camp-resume', id: 'bloc-lien-campagne' }, lienBouton, lienResume,
    C.el('p', { class: 'texte-discret', text: t('campagnes.client_d_abord') })), nom: '_lien', lire: () => null, erreur() {}, focus() {} };
  const prix = C.champ({ nom: 'prix', libelle: t('sponso.prix'), requis: true, inputmode: 'decimal', placeholder: t('fiche.montant_exemple') });
  const budget = C.champ({ nom: 'budget', libelle: t('sponso.budget'), requis: true, inputmode: 'decimal', aide: t('sponso.budget_aide'), placeholder: t('sponso.budget_exemple') });
  const taux = C.champ({ nom: 'taux', libelle: t('sponso.taux'), requis: true, inputmode: 'decimal', aide: t('sponso.taux_aide'),
    valeur: formatTaux(tauxActuel(achats, ctx.reglages?.tauxAchat ?? 255)) });
  // Taux d'achat et marge : réservés au responsable. L'équipe enregistre avec le taux proposé, sans le voir.
  if (!ctx.estAdmin) taux.el.hidden = true;
  const duree = C.champ({ nom: 'duree', libelle: t('sponso.duree'), requis: true, inputmode: 'numeric', valeur: '7', aide: t('sponso.duree_aide') });
  const apercu = C.el('p', { class: 'texte-discret', id: 'apercu-marge', attrs: { role: 'status' } });
  const mode = C.champ({ nom: 'mode', libelle: t('sponso.paiement'), type: 'select', valeur: 'aucun',
    options: [{ valeur: 'aucun', libelle: t('fiche.paiement_aucun') }, { valeur: 'total', libelle: t('fiche.paiement_total') }, { valeur: 'partiel', libelle: t('fiche.paiement_partiel') }] });
  const g = groupePaiement({ nom: 'paiement', libelleMontant: t('fiche.paiement_montant'), tauxUsdt: ctx.reglages?.tauxUsdt ?? 250 });
  g.montrer(false);
  const executePar = C.selecteurExecutant();
  const enregistrePar = C.champ({ nom: 'enregistrePar', libelle: t('sponso.enregistre_par'), valeur: ctx.session?.nom || ctx.session?.email || '', aide: t('sponso.enregistre_par_aide') });
  enregistrePar.input.disabled = true;
  enregistrePar.input.id = 'enregistre-par';
  const note = C.champ({ nom: 'note', libelle: t('fiche.note'), type: 'textarea', lignes: 2, longueurMax: 500 });

  // Lot 11 — prolongation : client, plateforme et compte sont ceux du sponsor ; pas de nouvelle campagne, lien ni ciblage.
  const prolonge = idProlonger && donnees.precedent?.clientId === idClient ? donnees.precedent : null;

  // -- Renouvellement : conditions du sponsoring précédent (même client uniquement) ------------------
  const precedent = donnees.precedent && donnees.precedent.clientId === idClient ? donnees.precedent : null;
  if (precedent) {
    page.maj(clientDe(idClient), precedent.pageId ?? '');
    if (precedent.offreId && offres.some((o) => o.id === precedent.offreId)) offre.ecrire(precedent.offreId);
    else { offre.ecrire('perso'); libelle.ecrire(precedent.libelle ?? ''); libelle.el.hidden = false; }
    if (PLATEFORMES.includes(precedent.plateforme)) plateforme.ecrire(precedent.plateforme);
    if (comptePub && comptes.some((c) => c.id === precedent.comptePubId)) comptePub.ecrire(precedent.comptePubId);
    if (Number.isSafeInteger(precedent.prixDzd)) prix.ecrire(String(precedent.prixDzd));
    if (Number.isSafeInteger(precedent.budgetUsdCents)) budget.ecrire(String(precedent.budgetUsdCents / 100).replace('.', ','));
    if (Number.isSafeInteger(precedent.dureeJours) && precedent.dureeJours > 0) duree.ecrire(String(precedent.dureeJours));
  }

  const badgeRepris = C.badge(t('sponso.repris'), 'info');
  badgeRepris.id = 'badge-repris';
  const reprisDetail = C.el('p', { class: 'texte-discret', id: 'repris-detail', attrs: { role: 'status' } });
  const blocRepris = C.el('div', { class: 'repris-bloc', hidden: true }, badgeRepris, reprisDetail);
  // D56 : ciblage attendu — suggestion (sponsoring précédent, sinon fiche du client), modifiable ; posé après la création.
  const ciblage = blocCiblageForm({ client: clientDe(client.lire()), precedent });
  if (prolonge) for (const c of [client, plateforme, comptePub].filter(Boolean)) (c.input ?? c.el).disabled = true;
  const champs = [client, page, { el: blocRepris, nom: '_repris', lire: () => null, erreur() {}, focus() {} }, offre, libelle, plateforme, comptePub, ...(prolonge ? [] : [campagne, blocLien, ciblage.champ]), prix, budget, taux, duree, apercu && { el: apercu, nom: '_apercu', lire: () => null, erreur() {}, focus() {} },
    mode, ...g.champs, executePar, enregistrePar, note].filter(Boolean);

  // -- Comportements ----------------------------------------------------------
  const majApercu = () => {
    const m = margeParDollar(saisieDzd(prix.lire()), saisieUsd(budget.lire()), saisieTaux(taux.lire()));
    apercu.textContent = ctx.estAdmin && Number.isFinite(m) ? t('sponso.apercu_marge', { marge: formatTaux(m) }) : '';
    antiFautes?.maj();
  };
  // Anti-fautes (lot 28, D33) : ligne « total ÷ jours » + avertissements non bloquants ; ne bloque jamais l'enregistrement.
  let antiFautes = null;
  const appliquerOffre = (o) => {
    if (offre.lire() !== 'perso' && offres.some((x) => x.id === o.id)) offre.ecrire(o.id);
    libelle.el.hidden = offre.lire() !== 'perso';
    prix.ecrire(String(o.prixDzd)); budget.ecrire(String(o.budgetUsdCents / 100).replace('.', ',')); duree.ecrire(String(o.dureeJours));
    for (const c of [prix, budget, duree]) c.erreur(null);
    for (const k of ['offre', 'prix', 'budget', 'duree']) { touches.add(k); phraseEcrits.delete(k); }
    majPaiement(); majApercu();
  };
  const majPaiement = () => {
    const m = mode.lire() ?? 'aucun';
    g.montrer(m !== 'aucun');
    if (m === 'total') { const p = saisieDzd(prix.lire()); g.montant.ecrire(Number.isSafeInteger(p) ? String(p) : ''); }
  };
  offre.input.addEventListener('change', () => {
    const v = offre.lire();
    libelle.el.hidden = v !== 'perso';
    const o = offres.find((x) => x.id === v);
    if (o) {
      prix.ecrire(String(o.prixDzd));
      budget.ecrire(String(o.budgetUsdCents / 100).replace('.', ','));
      duree.ecrire(String(o.dureeJours));
      for (const c of [prix, budget, duree]) c.erreur(null);
    }
    majPaiement(); majApercu();
  });
  mode.input.addEventListener('change', majPaiement);
  for (const c of [prix, budget, taux]) c.input.addEventListener('input', () => { majApercu(); if (c === prix && mode.lire() === 'total') majPaiement(); });
  antiFautes = blocAntiFautes({
    offres, appliquer: appliquerOffre, estAdmin: ctx.estAdmin, tolerancePct: ctx.reglages?.antiFautes?.tolerancePct,
    lire: () => ({ prixDzd: saisieDzd(prix.lire()), budgetUsdCents: saisieUsd(budget.lire()), dureeJours: saisieEntier(duree.lire()), taux: saisieTaux(taux.lire()) }),
  });
  champs.splice(champs.indexOf(duree) + 1, 0, { el: antiFautes.el, nom: '_anti_fautes', lire: () => null, erreur() {}, focus() {} });
  duree.input.addEventListener('input', () => majApercu());
  majApercu();

  // -- Saisie en 3 clics : reprise du dernier sponsor du client choisi ----------------------------------
  const touches = new Set();          // champs que l'employé a lui-même modifiés (ou que la saisie rapide a posés)
  const phraseEcrits = new Set();     // champs posés par la saisie rapide (réécrivables par elle, tant que l'employé n'y touche pas)
  const reprisPose = new Set();       // champs écrits par la reprise (à vider si on change de client)
  const ordre = { offre, plateforme, comptePub, prix, budget, duree };
  for (const [nom, c] of Object.entries(ordre)) {
    if (!c) continue;
    const marquer = () => {
      touches.add(nom); phraseEcrits.delete(nom);
      // Prix, budget et durée d'une offre choisie à la main viennent de ce choix : on ne les remplace pas non plus.
      if (nom === 'offre') for (const x of ['prix', 'budget', 'duree']) touches.add(x);
    };
    c.input.addEventListener('input', marquer);
    c.input.addEventListener('change', marquer);
  }
  const defauts = { offre: '', plateforme: 'meta', comptePub: '', prix: '', budget: '', duree: '7' };
  const cacheDernier = new Map();     // clientId → opération | null (une lecture par client et par ouverture)
  let jetonReprise = 0;
  function viderReprise() {
    for (const nom of reprisPose) { if (!touches.has(nom) && ordre[nom]) ordre[nom].ecrire(defauts[nom]); }
    if (reprisPose.has('offre') && !touches.has('offre')) { libelle.ecrire(''); libelle.el.hidden = true; }
    reprisPose.clear();
    blocRepris.hidden = true;
  }
  async function reprendreSurClient() {
    const id = client.lire();
    const mon = ++jetonReprise;
    viderReprise();
    if (!id || precedent) return;
    let op;
    if (cacheDernier.has(id)) op = cacheDernier.get(id);
    else {
      try { op = await chargerDernierSponsor(id); } catch { op = null; }   // la saisie reste possible sans pré-remplissage
      cacheDernier.set(id, op);
    }
    if (!actif || mon !== jetonReprise || client.lire() !== id) return;     // le client a changé entre-temps
    const reprise = reprendreDernier(op, { offres, comptes, plateformes: PLATEFORMES });
    const aEcrire = reprisesAEcrire(reprise, touches);
    const noms = Object.keys(aEcrire).filter((k) => k !== 'libelle');
    if (!noms.length) return;
    for (const k of noms) { ordre[k]?.ecrire(aEcrire[k]); reprisPose.add(k); }
    if (aEcrire.offre === 'perso') { libelle.ecrire(aEcrire.libelle ?? ''); libelle.el.hidden = false; } else if (aEcrire.offre) libelle.el.hidden = true;
    for (const c of [prix, budget, duree]) c.erreur(null);
    reprisDetail.textContent = t('sponso.repris_detail', { libelle: op.libelle ?? '', date: formatDate(op.date) });
    blocRepris.hidden = false;
    majApercu(); majPaiement();
  }

  client.input.addEventListener('change', () => phraseEcrits.delete('client'));
  // Compte à nous : jamais facturé — pas de prix à saisir.
  const majCompteNous = () => {
    const c = clientDe(client.lire());
    const nous = c?.compteNous === true;
    prix.el.hidden = nous;
    offre.el.hidden = nous;
    mode.el.hidden = nous;
    if (!nous) return;
    prix.ecrire('0'); mode.ecrire('aucun'); offre.ecrire('perso');
    libelle.ecrire(c.nom); libelle.el.hidden = true;
  };
  client.input.addEventListener('change', majCompteNous);
  client.input.addEventListener('change', () => page.maj(clientDe(client.lire())));
  client.input.addEventListener('change', reprendreSurClient);
  client.input.addEventListener('change', () => ciblage.maj(clientDe(client.lire())));
  if (client.lire()) { reprendreSurClient().then(majCompteNous); majCompteNous(); }

  // -- Saisie rapide par phrase (lot 30, D32) : pré-remplit, n'enregistre jamais, ne touche pas à ce que l'employé a saisi ----
  async function appliquerPhrase(v) {
    const touchesEmploye = new Set([...touches].filter((k) => !phraseEcrits.has(k)));
    const { client: idClient2, ...autres } = v;
    const ecrire = reprisesAEcrire(autres, touchesEmploye);
    const ignores = Object.keys(autres).filter((k) => !(k in ecrire) && !(k === 'offre' && ('offre' in ecrire)));
    for (const [k, val] of Object.entries(ecrire)) {
      ordre[k]?.ecrire(val);
      touches.add(k); phraseEcrits.add(k);
      if (k === 'offre') { libelle.el.hidden = true; for (const x of ['prix', 'budget', 'duree']) { touches.add(x); phraseEcrits.add(x); } }
    }
    for (const c of [prix, budget, duree]) c.erreur(null);
    if (idClient2) {
      const actuel = client.lire();
      // Un client posé par une phrase précédente reste réécrivable ; `ecrire` n'émet pas « change » : page et ciblage à la main.
      if (!actuel || phraseEcrits.has('client')) {
        if (actuel !== idClient2) { client.ecrire(idClient2); page.maj(clientDe(idClient2)); ciblage.maj(clientDe(idClient2)); await reprendreSurClient(); }
        phraseEcrits.add('client');
      } else if (actuel !== idClient2) ignores.push('client');
    }
    majApercu(); majPaiement();
    return ignores;
  }
  const phrase = blocSaisiePhrase({ clients: clientsOk, offres, appliquer: appliquerPhrase });

  /** Saisie typée (NaN quand illisible) prête pour core/validation et core/operations. */
  const saisie = (v, nomClient = null) => {
    const perso = v.offre === 'perso';
    const o = offres.find((x) => x.id === v.offre);
    const m = v.mode ?? 'aucun';
    return {
      clientId: v.client, clientNom: nomClient ?? clientsOk.find((c) => c.id === v.client)?.nom ?? null,
      offreId: perso ? null : (o?.id ?? v.offre),
      libelle: perso ? v.libelle : (o?.nom ?? null),
      plateforme: v.plateforme, comptePubId: comptes.some((c) => c.id === v.comptePub) ? v.comptePub : null,
      prixDzd: saisieDzd(v.prix), budgetUsdCents: saisieUsd(v.budget), tauxAchat: saisieTaux(v.taux), dureeJours: saisieEntier(v.duree),
      executePar: v.executePar, note: v.note ?? '', lanceMaintenant: false,
      ...(prolonge ? { prolongeDe: idProlonger, lanceMaintenant: true, dateExecution: ctx.now() } : {}),
      campagne: normaliserCampagne(v.campagne),
      pageId: v.page ?? '',
      paiement: m === 'aucun' ? undefined : g.lire(),
    };
  };

  const valider = (v) => {
    const s = saisie(v);
    const res = validerOperation(s, { today: ctx.today(), now: ctx.now(), depuis: ctx.reglages?.caisses?.depuis ?? null });
    const carte = { clientId: 'client', libelle: v.offre === 'perso' ? 'libelle' : 'offre', prixDzd: 'prix', budgetUsdCents: 'budget', tauxAchat: 'taux', dureeJours: 'duree' };
    const erreurs = res.erreurs.filter((e) => !e.champ.startsWith('paiement.')).map((e) => ({ ...e, champ: carte[e.champ] ?? e.champ,
      ...(e.champ === 'dureeJours' && e.code === 'trop_grand' ? { message: t('sponso.duree_max') } : {}) }));
    erreurs.push(...g.erreurs(res, 'paiement.'));
    erreurs.push(...page.erreurs());                                     // D45 : page obligatoire dès 2 pages
    if (s.paiement && Number.isSafeInteger(s.paiement.montantDzd) && Number.isSafeInteger(s.prixDzd) && s.paiement.montantDzd > s.prixDzd
      && !erreurs.some((e) => e.champ === g.montant.nom)) {
      erreurs.push({ champ: g.montant.nom, code: 'trop_grand', message: t('sponso.paiement_trop', { prix: montant(s.prixDzd) }) });
    }
    return erreurs;
  };

  // -- Avertissements ---------------------------------------------------------
  function textesAvertissements(liste) {
    // Équipe : ni marge, ni coût, ni taux d'achat — « marge faible » et « vente à perte » deviennent « prix bas ».
    const visibles = ctx.estAdmin ? liste : liste.filter((a) => a.code !== 'taux_inhabituel'
      && !(a.code === 'marge_faible' && liste.some((x) => x.code === 'vente_a_perte')));
    return visibles.map((a) => {
      if (!ctx.estAdmin && (a.code === 'marge_faible' || a.code === 'vente_a_perte')) return t('sponso.avert.prix_bas');
      const v = a.vars ?? {};
      switch (a.code) {
        case 'doublon': return t('sponso.avert.doublon', { minutes: v.minutes ?? 0 });
        case 'marge_faible': return t('sponso.avert.marge_faible', { marge: formatTaux(v.margeParDollar), min: formatTaux(v.min) });
        case 'vente_a_perte': return t('sponso.avert.vente_a_perte', { prix: montant(v.prixDzd), cout: montant(v.coutDzd) });
        case 'plafond_depasse': return t('sponso.avert.plafond_depasse', { solde: montant(v.soldeApresDzd), plafond: montant(v.creditMaxDzd) });
        case 'taux_inhabituel': return t('sponso.avert.taux_inhabituel', { taux: formatTaux(v.taux) });
        default: return t('sponso.avert.autre');
      }
    });
  }

  async function confirmerAvertissements(textes, s) {
    const contenu = [
      C.el('p', { class: 'modale-texte', text: t('sponso.confirmer_resume', { client: s.clientNom, libelle: s.libelle, prix: montant(s.prixDzd) }) }),
      C.el('ul', { class: 'liste avertissements', id: 'liste-avertissements' }, textes.map((x) => C.el('li', { class: 'avertissement' }, C.icone('alerte', { taille: 22 }), C.el('span', { text: x })))),
    ];
    const r = await C.ouvrirModale({
      titre: t('sponso.confirmer_titre'), contenu,
      boutons: [
        { libelle: t('sponso.confirmer_quand_meme'), variante: 'principal', valeur: true },
        { libelle: t('sponso.confirmer_revenir'), variante: 'discret', valeur: false },
      ],
    });
    return r === true;
  }

  // -- Envoi ------------------------------------------------------------------
  const form = C.formulaire({
    champs, libelleEnvoyer: t('sponso.enregistrer'), id: 'form-sponsoring',
    valider,
    annuler: () => ctx.aller(retour),
    onEnvoyer: async (v) => {
      // Données fraîches : solde et sponsorings récents du client (doublons, plafond).
      const fiche = await chargerFicheClient(v.client);
      if (!fiche.client) throw new ErreurMetier('client_introuvable', { champ: 'client' });
      const s = saisie(v, fiche.client.nom);
      const avert = avertissementsOperation(s, { operations: fiche.operations, client: fiche.client, reglages: ctx.reglages, now: ctx.now() });
      if (controleTaux(s.tauxAchat) === 'inhabituel') avert.push({ code: 'taux_inhabituel', vars: { taux: s.tauxAchat } });
      if (avert.length && clientDe(s.clientId)?.compteNous !== true && !(await confirmerAvertissements(textesAvertissements(avert), s))) return;
      const { paiement, lanceMaintenant, ...op } = s;
      const id = await metier.enregistrerOperation({ ...op, lanceMaintenant: !!prolonge }, { paiement: paiement ?? null });
      ctx.toast(t(prolonge ? 'prolonger.ok' : 'sponso.ok', { client: fiche.client.nom }), 'succes');
      feter(ctx, { type: 'tache', cle: `sponsor:${id}`, genre: prolonge ? 'lancer' : undefined });
      if (!prolonge && ciblage.valeur()) {
        // Même principe que le lien : posé APRÈS la création (chemin léger des règles) ; un échec n'annule jamais le sponsoring.
        try { await metier.ciblerOperation(id, ciblage.valeur()); } catch { ctx.toast(t('ciblage.echec'), 'alerte'); }
      }
      if (lienChoisi) {
        // Second temps : le sponsoring existe déjà ; un échec du lien ne l'annule jamais (à refaire depuis la fiche).
        try { await metier.lierCampagneOperation(id, lienChoisi); } catch { ctx.toast(t('campagnes.lie_echec'), 'alerte'); }
      }
      ctx.aller(lienFiche(fiche.client.id));
      return id;
    },
  });

  C.vider(conteneur).append(
    entete(),
    ...(precedent ? [] : [choixType('fixe', idClient)]),
    C.el('p', { class: 'texte-discret', text: t('sponso.intro') }),
    ...(precedent ? [] : [phrase.el]),
    ...(precedent ? [C.el('p', { class: 'carte ton-info', id: 'renouvellement-info', text: t(prolonge ? 'prolonger.info' : 'sponso.renouveler_info', { libelle: precedent.libelle ?? '' }) })] : []),
    form.el);
  return () => { actif = false; };
}

export const rendre = afficher;
