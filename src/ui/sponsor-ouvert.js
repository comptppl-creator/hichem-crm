// =============================================================================
// src/ui/sponsor-ouvert.js — Écran d'un sponsor ouvert (#/sponsor-ouvert/{id}), menu actif « Clients » (D20, §10.2).
//
// À l'ouverture : rattrapage visible (data/sponsors-ouverts.genererLignes du sponsor, puis clôture si elle est due).
// De haut en bas : client — plateforme, pastilles (Ouvert + statut), « Depuis le … · 10 $/jour · taux 357 » →
// 3 chiffres (Total, À confirmer, Dette du client) + « Mis à jour jusqu'au … » → alerte plafond (Relancer WhatsApp) →
// actions (Changer le budget, Arrêter, Annuler | Annuler l'arrêt, Relancer) → jour par jour (Confirmer / Modifier,
// « Tout confirmer au montant prévu ») → historique des budgets → récapitulatif (clôturé).
// Écritures : data/sponsors-ouverts uniquement.
// =============================================================================
import * as C from './composants.js';
import { t, formatDate } from '../i18n/index.js';
import { entier, formatDzd, formatUsd, formatTaux, usdCentsVersDzd } from '../core/money.js';
import { ajouterJours, joursEntre, estJour, jourDe } from '../core/dates.js';
import { etatSponsor, estVivant, parametres, budgetCourant } from '../core/sponsors-ouverts.js';
import { validerChangementBudget } from '../core/validation.js';
import { modaleSaisie, saisieUsd, saisieTaux, lienFiche, lienNouveauOuvert, relancerClient } from './clients-commun.js';
import { sectionObservations } from './observations-pub.js';
import { envoyerResultats, telephoneValide } from './envoyer-resultats.js';
import { indexComptesPub, textePubSponsor } from '../core/campagne-nom.js';
import { libellesComptePub, modifierNomCampagne } from './campagne-nom.js';
import { nomPageAffiche, rattacherAUnePage } from './par-page.js';
import { pagesDe } from '../core/par-page.js';
import { ligneCiblage, modifierCiblage } from './ciblage.js';
import { ciblageRenseigne } from '../core/ciblage.js';
import { infoSponsorOuvert, chargerVerification, presentation, kvLignes, demanderUi } from './verification-sponsor.js';
import { feter } from './fete.js';

const TON_STATUT = { actif: 'bon', arrete: 'alerte', cloture: 'neutre', annule: 'neutre' };

export async function afficher(conteneur, ctx) {
  const id = ctx.route?.id;
  let actif = true;
  let d = null;
  let sod = null;
  let metier = null;
  let obsData = null;
  let ver = null; // D57 : demandes de vérification du sponsor (lues à chaque affichage)
  let pagObs = null; // historique des observations pub (lot 18) : lu une fois par visite de l'écran
  const montant = (n) => C.isoler(formatDzd(n));
  const usd = (c) => C.isoler(formatUsd(c));
  const entete = (sousTitre) => C.titreEcran(t('ecran.sponsor_ouvert'), { retour: d?.client ? lienFiche(d.client.id) : '#/clients?filtre=ouverts', sousTitre });

  const charger = async ({ rattraper = true } = {}) => {
    if (!actif) return;
    C.vider(conteneur).append(entete(), C.chargement());
    try {
      const [ch, s, m, o] = await Promise.all([import('../data/chargements.js'), import('../data/sponsors-ouverts.js'), import('../data/metier.js'),
        import('../data/observations-pub.js')]);
      sod = s; metier = m; obsData = o;
      if (rattraper) {
        // Rattrapage visible : jours terminés manquants, puis clôture si le délai est écoulé (jamais bloquant).
        await sod.genererLignes({ sponsorId: id }).catch(() => null);
        await sod.cloturerDus({ sponsorId: id }).catch(() => null);
      }
      d = await ch.chargerSponsorOuvert(id);
      ver = d.sponsor && infoSponsorOuvert(d.sponsor, budgetCourant(d.sponsor, ctx.today())) ? await chargerVerification(id) : null;
      if (!actif) return;
      monter();
    } catch (e) {
      if (!actif) return;
      C.vider(conteneur).append(entete(), C.erreurLisible(e, { reessayer: () => charger() }));
    }
  };
  const apres = async (message) => { if (message) ctx.toast(message, 'succes'); await charger({ rattraper: false }); };
  const erreur = (e) => ctx.toast(C.messageErreur(e), 'erreur');

  // ---------------------------------------------------------------------------
  // Actions
  // ---------------------------------------------------------------------------
  async function confirmerLigne(l) {
    const champ = C.champ({ nom: 'usd', libelle: t('so.depense_reelle'), requis: true, inputmode: 'decimal', valeur: String(entier(l.usdCents) / 100).replace('.', ','),
      aide: t('so.depense_reelle_aide', { prevu: usd(l.estimeUsdCents) }) });
    const ok = await modaleSaisie({
      titre: t('so.confirmer_jour', { date: formatDate(l.jour) }), champs: [champ], ok: t('so.confirmer'),
      valider: (v) => {
        const c = saisieUsd(v.usd);
        if (!Number.isSafeInteger(c)) return [{ champ: 'usd', code: 'montant_invalide' }];
        return [];
      },
      onValider: async (v) => {
        const c = saisieUsd(v.usd);
        if (c > 2 * entier(l.estimeUsdCents) && !(await ctx.confirmer(t('so.depense_double', { montant: usd(c), prevu: usd(l.estimeUsdCents) }), { ok: t('bouton.confirmer') }))) return false;
        await sod.confirmerLigne(l.id, c);
        return true;
      },
    });
    if (ok === true) { feter(ctx, { type: 'tache', cle: `depense:${l.id}` }); await apres(t('so.confirme_ok')); }
  }

  async function toutConfirmer(lignes) {
    if (!lignes.length) return;
    if (!(await ctx.confirmer(t('so.tout_confirmer_texte', { n: lignes.length }), { titre: t('so.tout_confirmer'), ok: t('so.confirmer') }))) return;
    try {
      const r = await sod.confirmerLignes(lignes.map((l) => ({ ligneId: l.id, usdCents: entier(l.estimeUsdCents) })));
      if (r.confirmees) feter(ctx, { type: 'tache', cle: `depenses:${lignes[0].id}:${r.confirmees}` });
      await apres(t('so.confirmes_ok', { n: r.confirmees }));
    } catch (e) { erreur(e); }
  }

  async function changerBudget() {
    const sp = d.sponsor;
    const courant = budgetCourant(sp, ctx.today());
    const budget = C.champ({ nom: 'budget', libelle: t('so.budget_jour'), requis: true, inputmode: 'decimal',
      valeur: courant ? String(courant.budgetUsdCents / 100).replace('.', ',') : '' });
    const demain = ajouterJours(ctx.today(), 1);
    const derniers = sp.paliers ?? [];
    const tauxDernier = derniers[derniers.length - 1]?.tauxVente ?? null;
    const taux = ctx.estAdmin ? C.champ({ nom: 'taux', libelle: t('so.taux_client'), requis: true, inputmode: 'decimal', valeur: formatTaux(tauxDernier), aide: t('so.taux_admin_aide') }) : null;
    const lire = (v) => ({ budgetUsdCents: saisieUsd(v.budget), du: demain, tauxVente: taux ? saisieTaux(v.taux) : null });
    const ok = await modaleSaisie({
      titre: t('so.changer_budget'), champs: [budget, taux].filter(Boolean), ok: t('bouton.enregistrer'),
      contenu: [C.el('p', { class: 'modale-texte', text: t('so.changer_budget_texte', { date: formatDate(demain) }) })],
      valider: (v) => {
        const res = validerChangementBudget(lire(v), { today: ctx.today(), sponsor: sp, estAdmin: ctx.estAdmin });
        const carte = { budgetUsdCents: 'budget', tauxVente: 'taux' };
        return res.erreurs.map((e) => ({ ...e, champ: carte[e.champ] ?? e.champ }));
      },
      onValider: async (v) => { await sod.changerBudget(sp.id, lire(v)); },
    });
    if (ok === true) await apres(t('so.budget_ok'));
  }

  async function changerTaux() {
    const sp = d.sponsor;
    const courant = budgetCourant(sp, ctx.today());
    const taux = C.champ({ nom: 'taux', libelle: t('so.taux_nouveau'), requis: true, inputmode: 'decimal', valeur: formatTaux(courant?.tauxVente ?? null) });
    const portee = C.champ({ nom: 'portee', libelle: t('so.taux_portee'), type: 'select', requis: true, valeur: 'tout',
      options: (sp.statut === 'actif' ? ['tout', 'avenir'] : ['tout']).map((v) => ({ valeur: v, libelle: t(`so.portee_${v}`) })) });
    const zone = C.el('div', { class: 'modale-texte', id: 'so-taux-apercu' });
    try { await sod.genererLignes({ sponsorId: sp.id }); } catch (e) { erreur(e); return; }
    let tour = 0;
    const apercu = async () => {
      const moi = ++tour;
      const tauxVente = saisieTaux(taux.lire());
      let lignes = [];
      try {
        if (tauxVente) {
          const p = await sod.apercuTaux(sp.id, { tauxVente, portee: portee.lire() });
          lignes = portee.lire() === 'tout'
            ? [t('so.tx_total', { avant: formatDzd(p.avantDzd), apres: formatDzd(p.apresDzd) }), t('so.tx_dette', { delta: formatDzd(p.delta) }),
              p.nbClos ? t('so.tx_clos', { n: p.nbClos }) : null]
            : [t('so.tx_jour', { avant: formatDzd(p.parJourAvant), apres: formatDzd(p.parJourApres) }), t('so.tx_avenir', { date: formatDate(p.du) })];
        }
      } catch { lignes = []; }
      if (moi === tour) C.vider(zone).append(...lignes.filter(Boolean).map((x) => C.el('p', { text: x })));
    };
    taux.input.addEventListener('input', apercu);
    portee.input.addEventListener('change', apercu);
    const lire = (v) => ({ tauxVente: saisieTaux(v.taux), portee: v.portee });
    const ok = await modaleSaisie({
      titre: t('so.changer_taux'), champs: [taux, portee], ok: t('bouton.enregistrer'),
      contenu: [C.el('p', { class: 'modale-texte', text: t('so.changer_taux_texte') }), zone],
      valider: (v) => (lire(v).tauxVente ? [] : [{ champ: 'taux', code: 'taux_invalide' }]),
      onValider: async (v) => { await sod.changerTaux(sp.id, lire(v)); },
    });
    if (ok === true) await apres(t('so.taux_ok'));
  }

  async function arreter() {
    const sp = d.sponsor;
    const derniere = d.lignes.reduce((m, l) => (l.jour > m ? l.jour : m), '');
    const fin = C.champ({ nom: 'fin', libelle: t('so.dernier_jour'), type: 'date', requis: true, valeur: ctx.today(),
      aide: t('so.dernier_jour_aide') });
    const delai = parametres(ctx.reglages).delaiClotureJours;
    const ok = await modaleSaisie({
      titre: t('so.arreter'), champs: [fin], ok: t('so.arreter'), danger: true,
      contenu: [C.el('p', { class: 'modale-texte', text: t('so.cloture_auto', { date: formatDate(ajouterJours(ctx.today(), delai)), n: delai }) })],
      valider: (v) => {
        if (!estJour(v.fin)) return [{ champ: 'fin', code: 'date_invalide' }];
        if (v.fin > ctx.today()) return [{ champ: 'fin', code: 'date_future' }];
        if (v.fin < sp.debut) return [{ champ: 'fin', code: 'date_invalide', message: t('so.arret_avant_debut', { date: formatDate(sp.debut) }) }];
        if (derniere && v.fin < derniere) return [{ champ: 'fin', code: 'date_invalide', message: t('so.arret_avant_ligne', { date: formatDate(derniere) }) }];
        return [];
      },
      onValider: async (v) => { await sod.arreter(sp.id, v.fin); },
    });
    if (ok === true) await apres(t('so.arrete_ok'));
  }

  async function reprendre() {
    const sp = d.sponsor;
    const hier = ajouterJours(ctx.today(), -1);
    const n = estJour(sp.fin) && sp.fin < hier ? joursEntre(sp.fin, hier) : 0;
    const p = budgetCourant(sp, ctx.today());
    const x = p ? n * usdCentsVersDzd(p.budgetUsdCents, p.tauxVente) : 0;
    if (!(await ctx.confirmer(t('so.annuler_arret_avert', { du: formatDate(estJour(sp.fin) ? ajouterJours(sp.fin, 1) : ctx.today()), n, montant: montant(x) }),
      { titre: t('so.annuler_arret'), ok: t('so.annuler_arret') }))) return;
    try { await sod.reprendre(sp.id); await apres(t('so.reprise_ok')); } catch (e) { erreur(e); }
  }

  /** D44 : nom de la campagne, modifiable à tout moment (même clôturé) ; n'écrit que ce champ, ne rouvre rien. */
  /** D45 : « Rattacher à une page » (n'écrit que pageId + journal ; le récapitulatif de clôture suit le sponsor). */
  async function rattacherPage() {
    const ok = await rattacherAUnePage({ client: d.client, actuel: d.sponsor.pageId ?? '', enregistrer: (p) => sod.rattacherPageSponsorOuvert(d.sponsor.id, p) });
    if (ok === true) await apres(t('page.rattacher_ok'));
  }

  /** D56 : ciblage attendu du sponsor ouvert (facultatif), modifiable à tout moment ; n'écrit que ce champ. */
  async function ciblerSponsor() {
    const ok = await modifierCiblage({ titre: t('ciblage.titre_modif'), init: d.sponsor.ciblageAttendu ?? d.client?.ciblageAttendu ?? null,
      enregistrer: (cb) => sod.cibler(d.sponsor.id, cb) });
    if (ok === true) await apres(t('ciblage.enregistre'));
  }

  /** D57 : « Demander la vérification » — l'employé demande, seule l'assistante répond. */
  async function demanderVerification() {
    const info = infoSponsorOuvert(d.sponsor, budgetCourant(d.sponsor, ctx.today()));
    if (!info) return;
    if (await demanderUi(ctx, { sponsor: info, client: d.client, ver, cibler: (cb) => sod.cibler(d.sponsor.id, cb) })) await apres();
  }

  async function nommerCampagne() {
    const ok = await modifierNomCampagne({ actuel: d.sponsor.campagne ?? '', enregistrer: (v) => sod.nommerCampagneSponsorOuvert(d.sponsor.id, v) });
    if (ok === true) await apres(t('cnom.ok'));
  }

  async function annuler() {
    if (!(await ctx.confirmer(t('so.annuler_texte'), { titre: t('so.annuler'), ok: t('so.annuler'), danger: true }))) return;
    try { await sod.annuler(d.sponsor.id); await apres(t('so.annule_ok')); } catch (e) { erreur(e); }
  }

  // ---------------------------------------------------------------------------
  // Affichage
  // ---------------------------------------------------------------------------
  function monter() {
    const { sponsor: sp, lignes, client } = d;
    if (!sp) {
      C.vider(conteneur).append(entete(), C.etatVide({ titre: t('so.introuvable'), icone: 'info', action: { libelle: t('so.retour_liste'), lien: '#/clients?filtre=ouverts' } }));
      return;
    }
    const today = ctx.today();
    const e = etatSponsor(sp, lignes, client, today, ctx.reglages);
    const vivant = estVivant(sp);
    const plateforme = t(`sponso.plateforme.${sp.plateforme}`);
    const courant = e.courant;
    const pastilles = C.el('p', { class: 'filtres-deux', id: 'so-pastilles' },
      C.badge(t('so.ouvert'), 'info'), C.badge(t(`so.statut.${sp.statut}`), TON_STATUT[sp.statut] ?? 'neutre'));
    // D44 : le type Ouvert reste en petit badge ici (pastilles) ; les listes montrent « Compte pub » à la place.
    const identite = C.el('div', { class: 'pile', id: 'so-identite' },
      C.el('dl', { class: 'kv-liste' },
        C.el('div', { class: 'kv' }, C.el('dt', { text: t('cnom.compte') }),
          C.el('dd', { id: 'so-compte-pub', text: textePubSponsor(sp, indexComptesPub(d.comptesPub), libellesComptePub()) })),
        C.el('div', { class: 'kv' }, C.el('dt', { text: t('cnom.label') }),
          C.el('dd', { id: 'so-campagne-nom', text: sp.campagne ? sp.campagne : t('cnom.aucune') }))),
      C.bouton({ libelle: t('cnom.modifier'), variante: 'secondaire', plein: true, id: 'btn-so-campagne', onClick: nommerCampagne }),
      pagesDe(client).length ? C.el('dl', { class: 'kv-liste' }, C.el('div', { class: 'kv' }, C.el('dt', { text: t('page.label') }),
        C.el('dd', { id: 'so-page', text: nomPageAffiche(client, sp.pageId) }))) : null,
      pagesDe(client).length ? C.bouton({ libelle: t('page.rattacher'), variante: 'secondaire', plein: true, id: 'btn-so-page', onClick: rattacherPage }) : null,
      // D56 : ciblage attendu en une ligne (sponsor, sinon fiche client) + modification
      C.el('dl', { class: 'kv-liste' }, C.el('div', { class: 'kv' }, C.el('dt', { text: t('ciblage.titre') }),
        C.el('dd', { id: 'so-ciblage', text: ligneCiblage(ciblageRenseigne(sp.ciblageAttendu) ? sp.ciblageAttendu : client?.ciblageAttendu) || t('ciblage.non_renseigne') }))),
      C.bouton({ libelle: t('ciblage.modifier'), variante: 'secondaire', plein: true, id: 'btn-so-ciblage', onClick: ciblerSponsor }));
    // D57 : vérification par l'assistante (badge, détail des écarts, bouton désactivé tant qu'une demande est active)
    const pres = infoSponsorOuvert(sp, courant) ? presentation(ctx, ver) : null;
    const blocVerif = pres ? C.carte({ id: 'so-verification', titre: t('ver.label'), ton: pres.etat === 'ecart' ? 'danger' : undefined, enfants: [
      C.el('p', { id: 'so-ver-badge' }, pres.badge),
      pres.lignes.length > 1 ? C.el('dl', { class: 'kv-liste' }, kvLignes(pres.lignes.slice(1))) : null,
      pres.message ? C.el('p', { class: 'texte-discret', id: 'so-ver-message', text: pres.message }) : null,
      C.bouton({ libelle: pres.libelleBouton, variante: 'principal', plein: true, id: 'btn-verification', desactive: !pres.peutDemander, onClick: demanderVerification }),
    ].filter(Boolean) }) : null;
    const resume = C.el('p', { class: 'texte-discret', id: 'so-resume', text: [
      t('so.depuis', { date: formatDate(sp.debut) }),
      courant ? t('so.par_jour', { budget: usd(courant.budgetUsdCents), taux: formatTaux(courant.tauxVente) }) : null,
      estJour(sp.fin) ? t('so.fin_le', { date: formatDate(sp.fin) }) : null,
      C.libelleExecutant(sp.executePar) ? t('fiche.h_par', { membre: C.libelleExecutant(sp.executePar) }) : null,
    ].filter(Boolean).join(' · ') });

    const chiffres = C.grilleChiffres([
      C.grosChiffre({ id: 'so-total', libelle: t('so.total'), valeur: formatUsd(e.totaux.usdCents), detail: montant(e.totaux.dzd), ton: 'info' }),
      C.grosChiffre({ id: 'so-a-confirmer', libelle: t('so.a_confirmer'), valeur: String(e.aConfirmer), ton: e.aConfirmer ? 'alerte' : 'neutre',
        detail: t('so.a_confirmer_detail') }),
      C.grosChiffre({ id: 'so-dette', libelle: t('so.dette_client'), valeur: formatDzd(entier(client?.soldeDzd)), ton: entier(client?.soldeDzd) > 0 ? 'alerte' : 'neutre',
        lien: client ? lienFiche(client.id) : undefined }),
    ]);
    const maj = C.el('p', { class: 'texte-discret', id: 'so-maj', text: e.misAJourJusquau
      ? t('so.mis_a_jour', { date: formatDate(e.misAJourJusquau) }) : t('so.pas_encore', { date: formatDate(ajouterJours(sp.debut, 1)) }) });

    const alertes = [];
    if (e.alertes.includes('plafond')) {
      alertes.push(C.carte({ id: 'so-plafond', ton: 'danger', titre: t('so.plafond'),
        enfants: [C.el('p', { text: t('so.plafond_texte', { dette: montant(e.plafond.detteDzd), limite: montant(e.plafond.limiteDzd), n: e.plafond.jours }) }),
          client ? C.bouton({ libelle: t('bouton.relancer'), variante: 'secondaire', plein: true, id: 'btn-so-relancer',
            onClick: async () => { if (await relancerClient(ctx, client, metier)) await apres(); } }) : null] }));
    }
    for (const a of ['client_archive', 'longue_duree', 'taux_absent']) {
      if (e.alertes.includes(a)) alertes.push(C.el('p', { class: 'carte ton-alerte', id: `so-alerte-${a}`, text: t(`so.alerte.${a}`) }));
    }
    if (ctx.estAdmin && e.alertes.includes('marge_faible')) alertes.push(C.el('p', { class: 'carte ton-alerte', id: 'so-alerte-marge', text: t('so.alerte.marge_faible') }));
    if (e.clotureLe) alertes.push(C.el('p', { class: 'carte ton-info', id: 'so-cloture-le', text: t('so.cloture_prevue', { date: formatDate(e.clotureLe) }) }));

    const aConfirmer = lignes.filter((l) => l.statut === 'estime');
    const actions = [];
    if (sp.statut === 'actif') {
      actions.push(C.bouton({ libelle: t('so.changer_budget'), variante: 'secondaire', plein: true, id: 'btn-so-budget', onClick: changerBudget }));
      if (ctx.estAdmin) actions.push(C.bouton({ libelle: t('so.changer_taux'), variante: 'secondaire', plein: true, id: 'btn-so-taux', onClick: changerTaux }));
      actions.push(C.bouton({ libelle: t('so.arreter'), variante: 'danger', plein: true, id: 'btn-so-arreter', onClick: arreter }));
      if (lignes.length === 0) actions.push(C.bouton({ libelle: t('so.annuler'), variante: 'discret', plein: true, id: 'btn-so-annuler', onClick: annuler }));
    } else if (sp.statut === 'arrete') {
      actions.push(C.bouton({ libelle: t('so.annuler_arret'), variante: 'secondaire', plein: true, id: 'btn-so-reprendre', onClick: reprendre }));
    }
    if (client) {
      const ok = telephoneValide(client);
      actions.push(C.bouton({ libelle: t('res.bouton'), variante: 'secondaire', plein: true, id: 'btn-so-resultats', desactive: !ok,
        titre: ok ? undefined : t('res.sans_numero'), onClick: () => envoyerResultats(ctx, { client, sponsorId: sp.id, fin: sp.fin ?? null }) }));
      if (!ok) actions.push(C.el('p', { class: 'texte-discret', id: 'so-resultats-indispo', text: t('res.sans_numero') }));
    }
    if (sp.statut !== 'actif' && client && !client.archive) {
      actions.push(C.lienBouton({ libelle: t('so.relancer'), lien: `${lienNouveauOuvert(client.id)}&relancer=${encodeURIComponent(sp.id)}`,
        variante: 'secondaire', plein: true, id: 'btn-so-relancer-sponsor' }));
    }

    // -- Jour par jour (plus récent en haut) ---------------------------------
    const parJour = lignes.map((l) => {
      const confirme = l.statut === 'confirme';
      return C.ligneCliquable({
        id: `so-ligne-${l.jour}`, ton: confirme ? 'bon' : 'alerte',
        titre: t('so.ligne_titre', { date: formatDate(l.jour), montant: usd(l.usdCents) }),
        detail: [t('so.ligne_prevu', { prevu: usd(l.estimeUsdCents), taux: formatTaux(l.tauxVente) }),
          confirme ? t('so.ligne_confirmee', { date: l.confirmeLe ? formatDate(jourDe(l.confirmeLe)) : '—' }) : t('so.ligne_estimee')].join(' · '),
        badge: C.badge(montant(l.dzd), confirme ? 'bon' : 'alerte'),
        action: vivant ? { libelle: confirme ? t('so.modifier') : t('so.confirmer'), variante: confirme ? 'secondaire' : 'principal', onClick: () => confirmerLigne(l) } : undefined,
      });
    });
    const blocJours = C.carte({
      id: 'so-jours', titre: t('so.jour_par_jour'), sousTitre: vivant ? t('so.jour_par_jour_aide') : undefined,
      enfants: [
        vivant && aConfirmer.length ? C.bouton({ libelle: t('so.tout_confirmer_n', { n: aConfirmer.length }), variante: 'principal', plein: true, id: 'btn-so-tout-confirmer',
          onClick: () => toutConfirmer(aConfirmer) }) : null,
        C.liste(parJour, { etiquette: t('so.jour_par_jour'), vide: C.el('p', { class: 'texte-discret', text: t('so.aucune_ligne') }) }),
      ].filter(Boolean),
    });

    // -- Historique des budgets ----------------------------------------------
    const paliers = (sp.paliers ?? []).map((p, i, tous) => ({ p, avant: i > 0 ? tous[i - 1] : null })).reverse();
    const blocBudgets = C.blocDetails(t('so.historique_budgets'), [C.liste(paliers.map(({ p, avant }) => C.ligneCliquable({
      titre: t('so.palier_titre', { date: formatDate(p.du), budget: usd(p.budgetUsdCents), taux: formatTaux(p.tauxVente) }),
      detail: avant ? t('so.palier_avant', { budget: usd(avant.budgetUsdCents), le: formatDate(jourDe(p.le)) }) : t('so.palier_initial'),
    })), { etiquette: t('so.historique_budgets') })]);

    // -- Récapitulatif (clôturé) ------------------------------------------------
    const recap = sp.statut === 'cloture' && sp.recap ? C.carte({ id: 'so-recap', titre: t('so.recap'), enfants: [
      C.el('dl', { class: 'kv-liste' },
        ...[
          [t('so.recap_periode'), t('so.recap_periode_v', { du: formatDate(sp.recap.du), au: formatDate(sp.recap.au) })],
          [t('so.recap_jours'), String(entier(sp.recap.nbJours))],
          [t('so.recap_estimes'), String(entier(sp.recap.nbEstimes))],
          [t('so.recap_total_usd'), usd(sp.recap.totalUsdCents)],
          [t('so.recap_total_dzd'), montant(sp.recap.totalDzd)],
          sp.recap.nbJours && sp.recap.totalUsdCents ? [t('so.recap_taux'), formatTaux(Math.round(sp.recap.totalDzd / (sp.recap.totalUsdCents / 100) * 100) / 100)] : null,
          sp.clotureLe ? [t('so.recap_cloture_le'), formatDate(jourDe(sp.clotureLe))] : null,
        ].filter(Boolean).map(([k, v]) => C.el('div', { class: 'kv' }, C.el('dt', { text: k }), C.el('dd', { text: v })))),
      C.el('p', { class: 'texte-discret', text: sp.recapOperationId ? t('so.recap_operation') : t('so.recap_sans_operation') }),
      client ? C.lienBouton({ libelle: t('so.voir_fiche'), lien: lienFiche(client.id), variante: 'secondaire', plein: true, id: 'btn-so-fiche' }) : null,
    ].filter(Boolean) }) : null;

    C.vider(conteneur).append(...[
      entete([client?.nom ?? sp.clientNom, plateforme].filter(Boolean).join(' — ')),
      pastilles, identite, resume, chiffres, maj, ...alertes,
      actions.length ? C.el('div', { class: 'actions-grille', id: 'so-actions' }, actions) : null,
      recap, blocVerif, blocObservations(sp, lignes), blocJours, blocBudgets,
    ].filter(Boolean));
  }

  // -- Dernière observation Meta / TikTok (lot 18, lecture seule) -------------
  function blocObservations(sp, lignes) {
    if (!obsData) return null;
    if (!pagObs) pagObs = obsData.paginateurObservations(sp.id);
    return sectionObservations(ctx, { sponsor: sp, sponsorType: 'ouvert', lignes, paginateur: pagObs });
  }

  await charger();
  return () => { actif = false; };
}

export const rendre = afficher;
