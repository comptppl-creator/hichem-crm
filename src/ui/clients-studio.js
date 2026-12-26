// =============================================================================
// src/ui/clients-studio.js — Sous-écran « Studio » de Clients (#/clients?vue=studio&onglet=rdv|shooting).
//
// Deux onglets :
//  - Rendez-vous : réserver un créneau (date, heure, durée), créneaux libres proposés, chevauchement refusé,
//    versement (acompte / payé en totalité), Terminé (crée la vente), Annuler / Réactiver, Modifier, Supprimer (admin).
//  - Shooting : une fiche par produit (contact, date de remise du fichier final, versements, statut).
// Listes à pages numérotées (listePaginee) ; filtres période / statut / client ; totaux sur toute la liste filtrée.
// Données : src/data/studio.js. Les versements sont des encaissements ordinaires du client (Argent › Reçu).
// =============================================================================
import * as C from './composants.js';
import { t, formatDate } from '../i18n/index.js';
import { formatDzd } from '../core/money.js';
import { lienWhatsApp } from '../core/text.js';
import { ajouterJours } from '../core/dates.js';
import {
  etatPaiement, etatRemise, filtrerRdv, trierRdv, resumeRdv, filtrerShootings, trierShootings, resumeShootings,
  periodeStudio, creneauxLibres, heureDeMinutes, conflitRdv, validerRdv, validerShooting, erreurVersement,
  PERIODES_STUDIO, FILTRES_STATUT_RDV, FILTRES_SHOOTING, STATUTS_SHOOTING, transitionRdvPermise, transitionShootingPermise,
} from '../core/studio.js';
import { listePaginee } from './pagination.js';
import { champClient } from './recherche-client.js';
import { blocNouveauClient } from './client-inline.js';
import { modaleSaisie, groupePaiement, saisieDzd, lienFiche } from './clients-commun.js';
import { reglagesSite } from '../core/pont-site.js';
import { creerPontUi } from './site-studio.js';
import { feter } from './fete.js';

const ONGLETS = ['rdv', 'shooting'];
const lienOnglet = (o) => `#/clients?vue=studio&onglet=${o}`;

/** « 1,5 » (heures) → 90 (minutes) ; illisible → NaN. */
function dureeEnMinutes(texte) {
  const n = Number(String(texte ?? '').replace(',', '.').trim());
  return Number.isFinite(n) && n > 0 ? Math.round(n * 60) : NaN;
}
const dureeEnHeures = (min) => String(Math.round((min / 60) * 100) / 100).replace('.', ',');

export async function afficher(conteneur, ctx) {
  let actif = true;
  const onglet = ONGLETS.includes(ctx.route?.params?.onglet) ? ctx.route.params.onglet : 'rdv';
  const today = ctx.today();
  const etat = {
    M: null, clients: [], reglages: null, rdvs: [], shootings: [],
    rdv: { periode: 'semaine', jour: today, statut: 'tous', clientId: '' },
    sht: { filtre: 'en_cours', periode: 'tout', clientId: '' },
  };
  // Pont du site de réservation (§39) : seulement si Réglages › Site de réservation est complet ; lecture seule.
  let pont = null;
  let desabonner = null;
  let delaiSite = null;

  const entete = () => C.titreEcran(t('studio.titre'), {
    sousTitre: t('studio.question'), retour: '#/clients',
    actions: [C.bouton({ libelle: t('bouton.actualiser'), variante: 'discret', icone: 'rafraichir', onClick: () => charger(), id: 'btn-actualiser' })],
  });
  const navOnglets = () => C.el('nav', { class: 'section filtres', aria: { label: t('studio.onglets') } },
    ONGLETS.map((o) => {
      const a = C.lienBouton({ libelle: t(`studio.onglet.${o}`), lien: lienOnglet(o), variante: o === onglet ? 'principal' : 'secondaire', plein: true, id: `onglet-studio-${o}` });
      if (o === onglet) a.setAttribute('aria-current', 'page');
      return a;
    }));

  const zone = C.el('div', { class: 'pile' });
  const zoneSite = C.el('div', { class: 'pile', id: 'zone-site' });
  const zoneAutres = C.el('div', { class: 'pile', id: 'zone-site-autres' });

  async function brancherSite() {
    const site = await import('../data/site-studio.js');
    await site.configurer(ctx.reglages);
    pont = creerPontUi({ ctx, site, clients: () => etat.clients, recharger: () => majSite() });
    desabonner = site.surChangement(() => { clearTimeout(delaiSite); delaiSite = setTimeout(majSite, 120); });
  }
  /** Le site a changé (commandes, état, liaisons) : bandeau, planning et carte « autres services » sont redessinés. */
  function majSite() {
    if (!actif || !pont || onglet !== 'rdv' || !pageRdv) return;
    C.vider(zoneSite).append(...[pont.banniere()].filter(Boolean));
    C.vider(zoneAutres).append(...[pont.carteAutres()].filter(Boolean));
    rendreRdv({ garderPage: true }); // mise à jour de fond : on reste sur sa page
  }

  // Seule la DERNIÈRE lecture demandée compte : une réponse plus ancienne arrivée après est ignorée (elle afficherait une autre période).
  let tourLecture = 0;
  async function lireDonnees() {
    const M = etat.M;
    const tour = ++tourLecture;
    if (onglet === 'rdv') {
      const p = periodeStudio(etat.rdv.periode, etat.rdv.jour);
      const lus = await M.chargerRdv(p);
      if (tour !== tourLecture) return false;
      etat.rdvs = lus;
    } else {
      const lus = await M.chargerShootings(periodeStudio('mois', today));
      if (tour !== tourLecture) return false;
      etat.shootings = lus;
    }
    return true;
  }

  async function charger() {
    if (!actif) return;
    C.vider(conteneur).append(entete(), navOnglets(), C.chargement());
    try {
      if (!etat.M) {
        const [M, { chargerClients }] = await Promise.all([import('../data/studio.js'), import('../data/chargements.js')]);
        etat.M = M;
        const [cl, reg] = await Promise.all([chargerClients(), M.lireReglagesStudio()]);
        etat.clients = cl.clients.filter((c) => !c.archive);
        etat.reglages = reg;
        if (onglet === 'rdv' && reglagesSite(ctx.reglages).complete) await brancherSite();
      }
      await lireDonnees();
      if (!actif) return;
      C.vider(conteneur).append(entete(), navOnglets(), zone);
      if (onglet === 'rdv') monterRdv(); else monterShooting();
    } catch (e) {
      if (!actif) return;
      C.vider(conteneur).append(entete(), navOnglets(), C.erreurLisible(e, { reessayer: charger }));
    }
  }

  async function agir(fn, messageOk) {
    try {
      await fn();
      if (messageOk) ctx.toast(messageOk, 'succes');
      await lireDonnees();
      if (!actif) return;
      if (onglet === 'rdv') rendreRdv(); else rendreShooting();
    } catch (e) {
      ctx.toast(e?.details?.raison === 'reactivation_rembourse' ? t('studio.reactivation_rembourse') : C.messageErreur(e), 'erreur');
    }
  }

  const optionsClients = () => [{ valeur: '', libelle: t('studio.tous_clients') }, ...etat.clients.map((c) => ({ valeur: c.id, libelle: c.nom }))];
  const contact = (r) => {
    const wa = lienWhatsApp(r.telephone ?? '', '');
    return wa ? C.el('a', { class: 'btn btn-secondaire btn-plein', href: wa, attrs: { target: '_blank', rel: 'noopener' } },
      C.el('span', { class: 'btn-libelle', text: t('studio.whatsapp') })) : null;
  };
  const textePaiement = (r) => {
    const p = etatPaiement(r);
    return [t(`studio.paiement.${p.etat}`), t('studio.prix_verse', { prix: C.isoler(formatDzd(r.prixDzd ?? 0)), verse: C.isoler(formatDzd(p.payeDzd)) }),
      p.resteDzd > 0 ? t('studio.reste', { montant: C.isoler(formatDzd(p.resteDzd)) }) : null].filter(Boolean).join(' · ');
  };

  // -- Versement (commun) -----------------------------------------------------
  async function verser(genre, r) {
    const p = etatPaiement(r);
    const g = groupePaiement({ nom: 'versement', libelleMontant: t('studio.versement_montant'),
      aideMontant: p.resteDzd > 0 ? t('studio.reste', { montant: formatDzd(p.resteDzd) }) : undefined,
      valeurMontant: p.resteDzd > 0 ? String(p.resteDzd) : '', tauxUsdt: ctx.reglages?.tauxUsdt ?? 250 });
    const ok = await modaleSaisie({
      titre: t('studio.verser_titre'), champs: g.champs, ok: t('studio.verser'),
      valider: () => {
        const code = erreurVersement(r, g.lire().montantDzd);
        return code ? [{ champ: g.montant.nom, code, message: code === 'trop_grand' && (r.prixDzd ?? 0) > 0 ? t('studio.versement_trop', { montant: formatDzd(p.resteDzd) }) : undefined }] : [];
      },
      onValider: async () => { await etat.M.verserStudio(genre, r.id, g.lire()); },
    });
    if (ok === true) { feter(ctx, { type: 'tache', cle: `encaissement:${r.id}:${Date.now()}` }); await agir(async () => {}, t('studio.versement_ok')); }
  }

  // ==========================================================================
  // Rendez-vous
  // ==========================================================================
  let pageRdv;
  const resumeRdvEl = C.el('p', { class: 'texte-discret', id: 'resume-rdv' });

  function monterRdv() {
    const f = etat.rdv;
    const periode = C.champ({ nom: 'periode', libelle: t('studio.periode'), type: 'select', valeur: f.periode,
      options: PERIODES_STUDIO.map((p) => ({ valeur: p, libelle: t(`studio.periode.${p}`) })) });
    const jour = C.champ({ nom: 'jour', libelle: t('studio.jour_reference'), type: 'date', valeur: f.jour });
    const statut = C.champ({ nom: 'statut', libelle: t('studio.statut'), type: 'select', valeur: f.statut,
      options: FILTRES_STATUT_RDV.map((s) => ({ valeur: s, libelle: t(`studio.filtre_rdv.${s}`) })) });
    const client = C.champ({ nom: 'filtreClient', libelle: t('clients.champ_client'), type: 'select', valeur: f.clientId, options: optionsClients() });
    periode.input.id = 'rdv-periode'; jour.input.id = 'rdv-jour'; statut.input.id = 'rdv-statut'; client.input.id = 'rdv-client';
    const relire = async () => {
      f.periode = periode.input.value || 'semaine';
      f.jour = jour.input.value || today;
      pageRdv.reinitialiser(); // filtre changé : retour page 1 tout de suite, pas quand la lecture revient
      try { if (!(await lireDonnees())) return; } catch (e) { ctx.toast(C.messageErreur(e), 'erreur'); }
      if (actif) rendreRdv({ garderPage: true });
    };
    periode.input.addEventListener('change', relire);
    jour.input.addEventListener('change', relire);
    statut.input.addEventListener('change', () => { f.statut = statut.input.value || 'tous'; rendreRdv(); });
    client.input.addEventListener('change', () => { f.clientId = client.input.value; rendreRdv(); });
    pageRdv = listePaginee({ items: [], rendreLigne: ligneRdv, id: 'rdv', etiquette: t('studio.onglet.rdv'),
      vide: C.etatVide({ titre: t('studio.rdv_vide'), icone: 'vide' }) });
    C.vider(zone).append(...[
      zoneSite,
      C.bouton({ libelle: t('studio.rdv_nouveau'), icone: 'plus', taille: 'geant', plein: true, id: 'btn-rdv-nouveau', onClick: () => formulaireRdv(null) }),
      C.el('div', { class: 'filtres-deux' }, periode.el, jour.el),
      C.el('div', { class: 'filtres-deux' }, statut.el, client.el),
      resumeRdvEl, pageRdv.el, zoneAutres,
      ctx.estAdmin ? blocReglages() : null,
    ].filter(Boolean));
    majSite();
    rendreRdv();
  }

  function rendreRdv({ garderPage = false } = {}) {
    const f = etat.rdv;
    const p = periodeStudio(f.periode, f.jour);
    const l = trierRdv(filtrerRdv([...etat.rdvs, ...(pont ? [...pont.lignes(), ...pont.annulees()] : [])], { ...p, statut: f.statut, clientId: f.clientId || null }));
    const r = resumeRdv(l, today);
    resumeRdvEl.textContent = t('studio.rdv_resume', { n: r.nb, jour: r.aujourdhui, montant: C.isoler(formatDzd(r.resteDzd)) });
    if (garderPage) pageRdv.majDonnees(l); else pageRdv.definir(l);
  }

  function ligneRdv(r) {
    if (r.site) return pont.ligneSite(r);
    const fin = heureDeMinutes(r.fin ?? 0);
    const tons = { confirme: 'info', termine: 'bon', annule: 'neutre' };
    const passe = r.statut === 'confirme' && r.date < today;
    return C.ligneCliquable({
      id: `rdv-${r.id}`,
      titre: `${formatDate(r.date)} · ${C.isoler(`${r.heure}–${fin}`)} · ${r.clientNom}`,
      detail: [r.type || null, r.statut === 'annule' ? null : textePaiement(r)].filter(Boolean).join(' · '),
      ton: r.statut === 'annule' ? undefined : etatPaiement(r).resteDzd > 0 ? 'alerte' : undefined,
      badge: C.badge(passe ? t('studio.a_cloturer') : t(`studio.statut_rdv.${r.statut}`), passe ? 'alerte' : tons[r.statut]),
      onClick: () => actionsRdv(r),
    });
  }

  async function actionsRdv(r) {
    const boutons = [];
    if (transitionRdvPermise(r.statut, 'termine')) boutons.push({ libelle: t('studio.terminer'), valeur: 'termine', variante: 'principal' });
    if (r.statut !== 'annule' && etatPaiement(r).etat !== 'total') boutons.push({ libelle: t('studio.verser'), valeur: 'verser' });
    if (r.statut !== 'termine' || (ctx.estAdmin && !r.venteId)) boutons.push({ libelle: t('studio.modifier'), valeur: 'modifier' });
    if (transitionRdvPermise(r.statut, 'annule')) boutons.push({ libelle: t('studio.annuler_rdv'), valeur: 'annule', variante: 'danger' });
    if (transitionRdvPermise(r.statut, 'confirme')) boutons.push({ libelle: t('studio.reactiver'), valeur: 'confirme' });
    if (ctx.estAdmin && !(r.versements ?? []).length && !r.venteId) boutons.push({ libelle: t('studio.supprimer'), valeur: 'supprimer', variante: 'danger' });
    boutons.push({ libelle: t('bouton.fermer'), valeur: null, variante: 'discret' });
    const choix = await C.ouvrirModale({
      titre: `${formatDate(r.date)} · ${r.heure} · ${r.clientNom}`,
      contenu: [C.el('p', { class: 'modale-texte', text: textePaiement(r) }),
        r.note ? C.el('p', { class: 'modale-texte', text: r.note }) : null,
        contact(r), C.lienBouton({ libelle: t('studio.voir_fiche'), lien: lienFiche(r.clientId), variante: 'discret', plein: true })].filter(Boolean),
      boutons,
    });
    const M = etat.M;
    if (choix === 'termine') {
      const avecVente = (r.prixDzd ?? 0) > 0;
      if (!(await ctx.confirmer(avecVente ? t('studio.terminer_confirmer', { montant: formatDzd(r.prixDzd) }) : t('studio.terminer_confirmer_sans_prix'), { titre: t('studio.terminer'), ok: t('studio.terminer') }))) return;
      await agir(async () => { await M.changerStatutRdv(r.id, 'termine'); feter(ctx, { type: 'tache', cle: `studio:${r.id}` }); }, t('studio.termine_ok'));
    } else if (choix === 'annule') {
      if (!(await ctx.confirmer(t('studio.annuler_confirmer'), { titre: t('studio.annuler_rdv'), ok: t('studio.annuler_rdv'), danger: true }))) return;
      await agir(() => M.changerStatutRdv(r.id, 'annule'), t('studio.annule_ok'));
    } else if (choix === 'confirme') {
      const cs = pont?.conflit({ date: r.date, heure: r.heure, dureeMin: r.dureeMin }, etat.reglages);
      if (cs) {
        ctx.toast(t('site.conflit', { client: cs.clientNom ?? '', debut: heureDeMinutes(cs.debut ?? 0), fin: heureDeMinutes(cs.fin ?? 0), code: cs.code ?? '' }), 'erreur');
        return;
      }
      await agir(() => M.changerStatutRdv(r.id, 'confirme'), t('studio.reactive_ok'));
    } else if (choix === 'verser') await verser('rdv', r);
    else if (choix === 'modifier') await formulaireRdv(r);
    else if (choix === 'supprimer') {
      if (!(await ctx.confirmer(t('studio.supprimer_confirmer'), { titre: t('studio.supprimer'), ok: t('studio.supprimer'), danger: true }))) return;
      await agir(() => M.supprimerRdv(r.id), t('studio.supprime_ok'));
    }
  }

  async function formulaireRdv(r) {
    const cfg = etat.reglages;
    const client = champClient({ nom: 'clientId', clients: etat.clients, valeur: r?.clientId ?? '' });
    const tel = C.champ({ nom: 'telephone', libelle: t('clients.champ_tel'), type: 'tel', inputmode: 'tel', valeur: r?.telephone ?? '', longueurMax: 30, aide: t('studio.tel_aide') });
    client.el.prepend(blocNouveauClient({ ctx, champ: client, clients: etat.clients, telephone: tel }));        // D60 : « Nouveau client » en ligne
    const type = C.champ({ nom: 'type', libelle: t('studio.type_seance'), valeur: r?.type ?? '', placeholder: t('studio.type_exemple'), longueurMax: 60 });
    const date = C.champ({ nom: 'date', libelle: t('studio.date'), type: 'date', requis: true, valeur: r?.date ?? etat.rdv.jour ?? today });
    const heure = C.champ({ nom: 'heure', libelle: t('studio.heure'), type: 'time', requis: true, valeur: r?.heure ?? '' });
    const duree = C.champ({ nom: 'duree', libelle: t('studio.duree'), inputmode: 'decimal', requis: true, aide: t('studio.duree_aide'),
      valeur: dureeEnHeures(r?.dureeMin ?? cfg.dureeDefautMin) });
    const prixVerrou = !!r?.venteId;
    const prix = C.champ({ nom: 'prix', libelle: t('studio.prix'), inputmode: 'numeric', valeur: r ? String(r.prixDzd ?? 0) : '', placeholder: '0', aide: t('studio.prix_aide') });
    prix.input.disabled = prixVerrou;
    const note = C.champ({ nom: 'note', libelle: t('studio.note'), type: 'textarea', valeur: r?.note ?? '', longueurMax: 300 });
    const g = r ? null : groupePaiement({ nom: 'verse', libelleMontant: t('studio.verse_maintenant'), aideMontant: t('studio.verse_aide'), requis: false, tauxUsdt: ctx.reglages?.tauxUsdt ?? 250 });
    const indice = C.el('div', { class: 'pile', id: 'rdv-creneaux', attrs: { role: 'status' }, aria: { live: 'polite' } });

    // Créneaux libres du jour choisi (lus à la demande : le jour peut sortir de la période affichée).
    let duJour = [];
    let tour = 0;
    const majIndice = async () => {
      const d = date.lire();
      const moi = ++tour;
      C.vider(indice);
      if (!d) return;
      let lus = [];
      try { lus = await etat.M.chargerRdv({ du: d, au: d }); } catch { lus = []; }
      if (moi !== tour) return;                       // une lecture plus récente est en cours
      duJour = lus;
      const min = dureeEnMinutes(duree.lire());
      const duSite = pont ? pont.lignes().filter((x) => x.date === d) : [];
      const libres = creneauxLibres(d, Number.isFinite(min) ? min : cfg.dureeDefautMin, [...duJour, ...duSite], cfg, { ignorer: r?.id ?? null });
      if (pont?.nonVerifie()) indice.append(C.el('p', { class: 'texte-discret', id: 'rdv-site-non-verifie', text: t('site.non_verifie') }));
      indice.append(C.el('p', { class: 'texte-discret', text: libres.length ? t('studio.creneaux_libres', { date: formatDate(d) }) : t('studio.aucun_creneau') }));
      if (libres.length) {
        indice.append(C.el('div', { class: 'filtres' }, libres.map((h) => C.bouton({ libelle: h, variante: 'secondaire',
          onClick: () => { heure.ecrire(h); heure.erreur(null); } }))));
      }
    };
    date.input.addEventListener('change', majIndice);
    duree.input.addEventListener('change', majIndice);
    majIndice();

    const lireSaisie = () => ({
      clientId: client.lire(), telephone: tel.lire() ?? (etat.clients.find((c) => c.id === client.lire())?.telephone ?? ''),
      type: type.lire() ?? '', date: date.lire(), heure: heure.lire(), dureeMin: dureeEnMinutes(duree.lire()),
      prixDzd: saisieDzd(prix.lire()) ?? 0, note: note.lire() ?? '',
    });
    const versement = () => {
      const v = g?.lire();
      // NaN = montant illisible : il doit être refusé à la validation, jamais pris pour « rien versé ».
      return v && v.montantDzd !== null && v.montantDzd !== 0 ? v : null;
    };
    const champs = [client, tel, type, date, heure, duree, prix, ...(g ? g.champs : []), note];
    const ok = await modaleSaisie({
      titre: r ? t('studio.rdv_modifier') : t('studio.rdv_nouveau'), champs, ok: r ? t('bouton.enregistrer') : t('studio.reserver'),
      contenu: [indice],
      valider: () => {
        const s = { ...lireSaisie(), premierVersementDzd: versement()?.montantDzd ?? null };
        const carte = { clientId: 'clientId', date: 'date', heure: 'heure', dureeMin: 'duree', prixDzd: 'prix', type: 'type', telephone: 'telephone', note: 'note', premierVersementDzd: g?.montant.nom };
        const erreurs = validerRdv(s).erreurs.map((e) => ({ ...e, champ: carte[e.champ] ?? e.champ }));
        if (!erreurs.length) {
          const c = conflitRdv({ id: r?.id ?? null, ...s }, duJour, cfg);
          if (c) erreurs.push({ champ: 'heure', code: 'doublon', message: creneauPris(c, duJour) });
          // Une commande du site occupe un créneau comme un rendez-vous du CRM (bloquant, même règle ; annulés exclus).
          const cs = !c && pont && r?.statut !== 'annule' ? pont.conflit({ date: s.date, heure: s.heure, dureeMin: s.dureeMin }, cfg) : null;
          if (cs) {
            erreurs.push({ champ: 'heure', code: 'doublon', message: cfgUnParJour() ? t('studio.un_par_jour_pris', { client: cs.clientNom ?? '' })
              : t('site.conflit', { client: cs.clientNom ?? '', debut: heureDeMinutes(cs.debut ?? 0), fin: heureDeMinutes(cs.fin ?? 0), code: cs.code ?? '' }) });
          }
        }
        return erreurs;
      },
      onValider: async () => {
        const s = lireSaisie();
        try {
          if (r) await etat.M.modifierRdv(r.id, prixVerrou ? { ...s, prixDzd: r.prixDzd } : s);
          else await etat.M.creerRdv(s, { versement: versement() });
        } catch (e) {
          if (e?.code === 'doublon') { heure.erreur(t('studio.creneau_pris_court')); await majIndice(); return false; }
          throw e;
        }
        etat.rdv.jour = s.date;
        return true;
      },
    });
    if (ok === true) {
      await agir(async () => {}, r ? t('studio.rdv_modifie_ok') : t('studio.rdv_ok'));
      const jour = document.getElementById('rdv-jour');
      if (jour) jour.value = etat.rdv.jour;
    }
  }

  function creneauPris(c, duJour) {
    const autre = duJour.find((x) => x.id === c.id) ?? c;
    return cfgUnParJour() ? t('studio.un_par_jour_pris', { client: autre.clientNom ?? '' })
      : t('studio.creneau_pris', { client: autre.clientNom ?? '', debut: heureDeMinutes(autre.debut ?? 0), fin: heureDeMinutes(autre.fin ?? 0) });
  }
  const cfgUnParJour = () => etat.reglages?.unParJour === true;

  function blocReglages() {
    const cfg = etat.reglages;
    const ouv = C.champ({ nom: 'ouverture', libelle: t('studio.ouverture'), type: 'time', requis: true, valeur: cfg.ouverture });
    const fer = C.champ({ nom: 'fermeture', libelle: t('studio.fermeture'), type: 'time', requis: true, valeur: cfg.fermeture });
    const dur = C.champ({ nom: 'dureeDefaut', libelle: t('studio.duree_defaut'), inputmode: 'decimal', requis: true, valeur: dureeEnHeures(cfg.dureeDefautMin) });
    const un = C.champ({ nom: 'unParJour', libelle: t('studio.un_par_jour'), type: 'select', valeur: cfg.unParJour ? 'oui' : 'non',
      options: [{ valeur: 'non', libelle: t('studio.un_par_jour_non') }, { valeur: 'oui', libelle: t('studio.un_par_jour_oui') }] });
    const form = C.formulaire({ id: 'form-studio-reglages', champs: [ouv, fer, dur, un],
      onEnvoyer: async (v) => {
        const r = { ouverture: v.ouverture, fermeture: v.fermeture, dureeDefautMin: dureeEnMinutes(v.dureeDefaut), unParJour: v.unParJour === 'oui' };
        try {
          await etat.M.enregistrerReglagesStudio(r);
          etat.reglages = await etat.M.lireReglagesStudio();
          ctx.toast(t('studio.reglages_ok'), 'succes');
        } catch (e) { ctx.toast(C.messageErreur(e), 'erreur'); }
      } });
    return C.blocDetails(t('studio.reglages'), [C.el('p', { class: 'texte-discret', text: t('studio.reglages_aide') }), form.el]);
  }

  // ==========================================================================
  // Shooting produits
  // ==========================================================================
  let pageSht;
  const resumeShtEl = C.el('p', { class: 'texte-discret', id: 'resume-shooting' });
  const zoneFiltresSht = C.el('div', { class: 'filtres', attrs: { role: 'group', 'aria-label': t('studio.filtres') } });

  function monterShooting() {
    const f = etat.sht;
    const periode = C.champ({ nom: 'periodeRemise', libelle: t('studio.periode_remise'), type: 'select', valeur: f.periode,
      options: ['tout', ...PERIODES_STUDIO].map((p) => ({ valeur: p, libelle: t(`studio.periode.${p}`) })) });
    const client = C.champ({ nom: 'filtreClient', libelle: t('clients.champ_client'), type: 'select', valeur: f.clientId, options: optionsClients() });
    periode.input.id = 'sht-periode'; client.input.id = 'sht-client';
    periode.input.addEventListener('change', () => { f.periode = periode.input.value || 'tout'; rendreShooting(); });
    client.input.addEventListener('change', () => { f.clientId = client.input.value; rendreShooting(); });
    pageSht = listePaginee({ items: [], rendreLigne: ligneShooting, id: 'sht', etiquette: t('studio.onglet.shooting'),
      vide: C.etatVide({ titre: t('studio.shooting_vide'), icone: 'vide' }) });
    C.vider(zone).append(
      C.bouton({ libelle: t('studio.shooting_nouveau'), icone: 'plus', taille: 'geant', plein: true, id: 'btn-shooting-nouveau', onClick: () => formulaireShooting(null) }),
      zoneFiltresSht, C.el('div', { class: 'filtres-deux' }, periode.el, client.el), resumeShtEl, pageSht.el);
    rendreShooting();
  }

  function rendreShooting() {
    const f = etat.sht;
    C.vider(zoneFiltresSht).append(...FILTRES_SHOOTING.map((x) => {
      const b = C.bouton({ libelle: t(`studio.filtre_sht.${x}`), variante: f.filtre === x ? 'principal' : 'secondaire', plein: true, id: `filtre-sht-${x}`,
        onClick: () => { f.filtre = x; rendreShooting(); } });
      b.setAttribute('aria-pressed', String(f.filtre === x));
      return b;
    }));
    const p = f.periode === 'tout' ? {} : periodeStudio(f.periode, today);
    const l = trierShootings(filtrerShootings(etat.shootings, { filtre: f.filtre, ...p, clientId: f.clientId || null }));
    const r = resumeShootings(l, today);
    resumeShtEl.textContent = t('studio.shooting_resume', { n: r.nb, retard: r.enRetard, bientot: r.bientot, montant: C.isoler(formatDzd(r.resteDzd)) });
    pageSht.definir(l);
  }

  function texteRemise(s) {
    const e = etatRemise(s, today);
    if (e.etat === 'annule') return { texte: t('studio.remise.annule'), ton: 'neutre' };
    if (e.etat === 'livre') return { texte: t('studio.remise.livre', { date: formatDate(s.livreLe ?? '') }), ton: 'bon' };
    const ton = { retard: 'danger', aujourdhui: 'danger', bientot: 'alerte', plus_tard: 'neutre' }[e.etat];
    return { texte: t(`studio.remise.${e.etat}`, { n: e.jours ?? 0 }), ton };
  }

  function ligneShooting(s) {
    const rem = texteRemise(s);
    return C.ligneCliquable({
      id: `sht-${s.id}`,
      titre: `${s.produit} · ${s.clientNom}`,
      detail: [t('studio.remise_le', { date: formatDate(s.dateRemise) }), t(`studio.statut_sht.${s.statut}`), s.statut === 'annule' ? null : textePaiement(s)].filter(Boolean).join(' · '),
      ton: s.statut === 'annule' ? undefined : rem.ton === 'danger' ? 'danger' : etatPaiement(s).resteDzd > 0 ? 'alerte' : undefined,
      badge: C.badge(rem.texte, rem.ton),
      onClick: () => actionsShooting(s),
    });
  }

  async function actionsShooting(s) {
    const annule = s.statut === 'annule';
    const boutons = annule ? [{ libelle: t('studio.reactiver'), valeur: 'statut:a_faire' }] : STATUTS_SHOOTING.filter((x) => x !== s.statut)
      .map((x) => ({ libelle: t('studio.passer_a', { statut: t(`studio.statut_sht.${x}`) }), valeur: `statut:${x}`, variante: x === 'livre' ? 'principal' : 'secondaire' }));
    if (!annule && etatPaiement(s).etat !== 'total') boutons.push({ libelle: t('studio.verser'), valeur: 'verser' });
    boutons.push({ libelle: t('studio.modifier'), valeur: 'modifier' });
    if (transitionShootingPermise(s, 'annule')) boutons.push({ libelle: t('studio.annuler_sht'), valeur: 'annuler', variante: 'danger' });
    if (ctx.estAdmin && !(s.versements ?? []).length && !s.venteId) boutons.push({ libelle: t('studio.supprimer'), valeur: 'supprimer', variante: 'danger' });
    boutons.push({ libelle: t('bouton.fermer'), valeur: null, variante: 'discret' });
    const choix = await C.ouvrirModale({
      titre: `${s.produit} · ${s.clientNom}`,
      contenu: [C.el('p', { class: 'modale-texte', text: [s.dateShooting ? t('studio.shooting_le', { date: formatDate(s.dateShooting) }) : null,
        t('studio.remise_le', { date: formatDate(s.dateRemise) })].filter(Boolean).join(' · ') }),
      C.el('p', { class: 'modale-texte', text: textePaiement(s) }), s.note ? C.el('p', { class: 'modale-texte', text: s.note }) : null,
      contact(s), C.lienBouton({ libelle: t('studio.voir_fiche'), lien: lienFiche(s.clientId), variante: 'discret', plein: true })].filter(Boolean),
      boutons,
    });
    const M = etat.M;
    if (typeof choix === 'string' && choix.startsWith('statut:')) {
      const vers = choix.slice(7);
      if (vers === 'livre' && (s.prixDzd ?? 0) > 0 && !s.venteId
        && !(await ctx.confirmer(t('studio.livrer_confirmer', { montant: formatDzd(s.prixDzd) }), { titre: t('studio.statut_sht.livre'), ok: t('studio.statut_sht.livre') }))) return;
      await agir(async () => { await M.changerStatutShooting(s.id, vers); if (vers !== 'a_faire') feter(ctx, { type: 'tache', cle: `shooting:${s.id}:${vers}` }); }, t('studio.statut_ok'));
    } else if (choix === 'annuler') {
      const texteConfirmer = t((s.versements ?? []).length ? 'studio.annuler_sht_argent' : 'studio.annuler_sht_confirmer');
      if (!(await ctx.confirmer(texteConfirmer, { titre: t('studio.annuler_sht'), ok: t('studio.annuler_sht'), danger: true }))) return;
      await agir(() => M.changerStatutShooting(s.id, 'annule'), t('studio.annule_sht_ok'));
    } else if (choix === 'verser') await verser('shooting', s);
    else if (choix === 'modifier') await formulaireShooting(s);
    else if (choix === 'supprimer') {
      if (!(await ctx.confirmer(t('studio.supprimer_confirmer'), { titre: t('studio.supprimer'), ok: t('studio.supprimer'), danger: true }))) return;
      await agir(() => M.supprimerShooting(s.id), t('studio.supprime_ok'));
    }
  }

  async function formulaireShooting(s) {
    const produit = C.champ({ nom: 'produit', libelle: t('studio.produit'), requis: true, valeur: s?.produit ?? '', placeholder: t('studio.produit_exemple'), longueurMax: 80 });
    const client = champClient({ nom: 'clientId', clients: etat.clients, valeur: s?.clientId ?? '' });
    const tel = C.champ({ nom: 'telephone', libelle: t('studio.contact'), type: 'tel', inputmode: 'tel', valeur: s?.telephone ?? '', longueurMax: 30, aide: t('studio.tel_aide') });
    client.el.prepend(blocNouveauClient({ ctx, champ: client, clients: etat.clients, telephone: tel }));        // D60 : « Nouveau client » en ligne
    const dateShooting = C.champ({ nom: 'dateShooting', libelle: t('studio.date_shooting'), type: 'date', valeur: s?.dateShooting ?? '' });
    const dateRemise = C.champ({ nom: 'dateRemise', libelle: t('studio.date_remise'), type: 'date', requis: true, valeur: s?.dateRemise ?? ajouterJours(today, 3) });
    const prixVerrou = !!s?.venteId;
    const prix = C.champ({ nom: 'prix', libelle: t('studio.prix'), inputmode: 'numeric', valeur: s ? String(s.prixDzd ?? 0) : '', placeholder: '0', aide: t('studio.prix_aide_shooting') });
    prix.input.disabled = prixVerrou;
    const note = C.champ({ nom: 'note', libelle: t('studio.note'), type: 'textarea', valeur: s?.note ?? '', placeholder: t('studio.note_shooting'), longueurMax: 300 });
    const g = s ? null : groupePaiement({ nom: 'verse', libelleMontant: t('studio.verse_maintenant'), aideMontant: t('studio.verse_aide'), requis: false, tauxUsdt: ctx.reglages?.tauxUsdt ?? 250 });
    const lireSaisie = () => ({
      produit: produit.lire(), clientId: client.lire(),
      telephone: tel.lire() ?? (etat.clients.find((c) => c.id === client.lire())?.telephone ?? ''),
      dateShooting: dateShooting.lire(), dateRemise: dateRemise.lire(), prixDzd: saisieDzd(prix.lire()) ?? 0, note: note.lire() ?? '',
    });
    const versement = () => { const v = g?.lire(); return v && v.montantDzd !== null && v.montantDzd !== 0 ? v : null; };
    const ok = await modaleSaisie({
      titre: s ? t('studio.shooting_modifier') : t('studio.shooting_nouveau'),
      champs: [produit, client, tel, dateShooting, dateRemise, prix, ...(g ? g.champs : []), note],
      ok: s ? t('bouton.enregistrer') : t('studio.creer_fiche'),
      valider: () => {
        const carte = { prixDzd: 'prix', premierVersementDzd: g?.montant.nom };
        return validerShooting({ ...lireSaisie(), premierVersementDzd: versement()?.montantDzd ?? null }).erreurs
          .map((e) => ({ ...e, champ: carte[e.champ] ?? e.champ, message: e.champ === 'dateRemise' && e.code === 'date_invalide' ? t('studio.remise_avant_shooting') : undefined }));
      },
      onValider: async () => {
        const v = lireSaisie();
        if (s) await etat.M.modifierShooting(s.id, prixVerrou ? { ...v, prixDzd: s.prixDzd } : v);
        else await etat.M.creerShooting(v, { versement: versement() });
      },
    });
    if (ok === true) await agir(async () => {}, s ? t('studio.shooting_modifie_ok') : t('studio.shooting_ok'));
  }

  await charger();
  return () => { actif = false; clearTimeout(delaiSite); if (typeof desabonner === 'function') desabonner(); };
}

export const rendre = afficher;
