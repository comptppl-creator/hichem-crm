// =============================================================================
// src/ui/reglages-sections.js — Sous-écrans de Réglages ajoutés (admin) :
//   legal      informations légales de l'entreprise (activité, e-mail, NIF/RC/NIS/AI, mention) pour les documents
//   paiements  coordonnées CCP / BaridiMob / RedotPay / USDT, affichées sur reçus et relevés si on le choisit
//   relances   messages de relance personnalisés (vide = message par défaut)
//   alertes    seuils : client inactif (jours), prise en charge et livraison (heures) ; 0 = pas d'alerte
// Chaque écran = une seule petite carte de champs. Branché par reglages.js (ECRANS_SECTIONS).
// =============================================================================
import * as C from './composants.js';
import { t } from '../i18n/index.js';
import { validerReglages } from '../core/validation.js';
import { MODELES_WA } from '../core/modeles-wa.js';
import { MODELE_RESULTATS } from '../core/message-resultats.js';

const GARDER = { client: '{client}', montant: '{montant}', jours: '{jours}', agence: '{agence}' };
const entierTexte = (v) => (/^\d{1,4}$/.test(String(v ?? '').trim()) ? Number(String(v).trim()) : null);

async function monter(conteneur, ctx, { titre, sousTitre, construire }) {
  C.vider(conteneur).append(C.titreEcran(titre, { sousTitre, retour: '#/reglages' }), C.el('div', { class: 'pile' }, C.chargement()));
  const corps = conteneur.querySelector('.pile');
  try {
    const d = await import('../data/reglages.js');
    const enregistrer = async (patch) => {
      await d.ecrireReglages(patch);
      ctx.reglages = (await ctx.rafraichirReglages()) ?? ctx.reglages;
      ctx.toast(t('reglages.enregistre'), 'succes');
    };
    C.vider(corps).append(C.carte({ enfants: [construire(enregistrer).el] }));
  } catch (e) {
    console.error(e);
    C.vider(corps).append(C.erreurLisible(e));
  }
  return undefined;
}

/** Erreurs de validerReglages rattachées aux champs (nom du champ = dernière partie du chemin). */
const erreursChamps = (res) => res.erreurs.map((e) => ({ ...e, champ: e.champ.split('.').pop() }));

async function ecranLegal(conteneur, ctx) {
  const e = ctx.reglages.entreprise ?? {};
  const f = (nom, max, extra = {}) => C.champ({ nom, libelle: t(`reglages.legal.${nom}`), longueurMax: max, valeur: e[nom] ?? '', ...extra });
  const champs = [f('activite', 80), f('email', 120, { type: 'email', inputmode: 'email' }), f('adresse2', 120),
    f('nif', 30), f('rc', 30), f('nis', 30), f('ai', 30), f('cnas', 30), f('mentionLegale', 200, { aide: t('reglages.legal.mentionLegale_aide') })];
  const lire = (v) => ({ entreprise: Object.fromEntries(champs.map((c) => [c.nom, String(v[c.nom] ?? '').trim()])) });
  const r = await monter(conteneur, ctx, {
    titre: t('reglages.legal.titre'), sousTitre: t('reglages.legal.sous_titre'),
    construire: (enregistrer) => C.formulaire({
      id: 'form-legal', champs,
      valider: (v) => erreursChamps(validerReglages(lire(v))),
      onEnvoyer: async (v) => enregistrer(lire(v)),
    }),
  });
  // Cachet : photo importée par l'admin (stockée dans la base, jamais dans le dépôt).
  const pile = conteneur.querySelector('.pile');
  if (pile && ctx.estAdmin) pile.append((await import('./cachet.js')).carteCachet(ctx));
  return r;
}

async function ecranPaiements(conteneur, ctx) {
  const p = ctx.reglages.paiements ?? {};
  const f = (nom) => C.champ({ nom, libelle: t(`reglages.paiements.${nom}`), longueurMax: 80, valeur: p[nom] ?? '', placeholder: t(`reglages.paiements.${nom}_ex`) });
  const cAfficher = C.champ({
    nom: 'afficherSurDocuments', libelle: t('reglages.paiements.afficher'), aide: t('reglages.paiements.afficher_aide'),
    type: 'select', options: [{ valeur: 'non', libelle: t('bouton.non') }, { valeur: 'oui', libelle: t('bouton.oui') }],
    valeur: p.afficherSurDocuments === true ? 'oui' : 'non',
  });
  const champs = [f('ccp'), f('baridimob'), f('redotpay'), f('usdt'), cAfficher];
  const lire = (v) => ({ paiements: {
    ccp: String(v.ccp ?? '').trim(), baridimob: String(v.baridimob ?? '').trim(), redotpay: String(v.redotpay ?? '').trim(),
    usdt: String(v.usdt ?? '').trim(), afficherSurDocuments: v.afficherSurDocuments === 'oui',
  } });
  return monter(conteneur, ctx, {
    titre: t('reglages.paiements.titre'), sousTitre: t('reglages.paiements.sous_titre'),
    construire: (enregistrer) => C.formulaire({
      id: 'form-paiements', champs,
      valider: (v) => erreursChamps(validerReglages(lire(v))),
      onEnvoyer: async (v) => enregistrer(lire(v)),
    }),
  });
}

async function ecranRelances(conteneur, ctx) {
  const m = ctx.reglages.messages ?? {};
  const f = (nom, cleDefaut) => C.champ({
    nom, libelle: t(`reglages.relances.${nom}`), type: 'textarea', lignes: 4, longueurMax: 500,
    valeur: m[nom] ?? '', placeholder: t(cleDefaut, GARDER),
  });
  const champs = [f('relanceDouce', 'clients.relance.douce'), f('relanceFerme', 'clients.relance.ferme'), f('relanceUrgente', 'clients.relance.urgente')];
  const lire = (v) => ({ messages: Object.fromEntries(champs.map((c) => [c.nom, String(v[c.nom] ?? '').trim()])) });
  return monter(conteneur, ctx, {
    titre: t('reglages.relances.titre'), sousTitre: t('reglages.relances.sous_titre'),
    construire: (enregistrer) => {
      const form = C.formulaire({
        id: 'form-relances', champs,
        valider: (v) => erreursChamps(validerReglages(lire(v))),
        onEnvoyer: async (v) => enregistrer(lire(v)),
      });
      form.el.prepend(C.el('p', { class: 'texte-discret', text: t('reglages.relances.aide') }));
      return form;
    },
  });
}

async function ecranModelesWa(conteneur, ctx) {
  const m = ctx.reglages.modelesWhatsApp ?? {};
  const garder = { client: '{client}', montant: '{montant}', date: '{date}', jours: '{jours}', agence: '{agence}' };
  const champs = [...MODELES_WA, MODELE_RESULTATS].map((nom) => C.champ({
    nom, libelle: t(`wa.modele.${nom}`), type: 'textarea', lignes: 4, longueurMax: 500, valeur: m[nom] ?? '',
    placeholder: nom === 'rappel' ? t('clients.relance.douce', garder)
      : nom === MODELE_RESULTATS ? t('reglages.modeles_wa.resultats_exemple', { client: '{client}', resultats: '{resultats}', fin: '{fin}' }) : t(`wa.texte.${nom}`, garder),
    aide: nom === MODELE_RESULTATS ? t('reglages.modeles_wa.resultats_aide', { client: '{client}', resultats: '{resultats}', fin: '{fin}', agence: '{agence}' }) : undefined,
  }));
  const lire = (v) => ({ modelesWhatsApp: Object.fromEntries(champs.map((c) => [c.nom, String(v[c.nom] ?? '').trim()])) });
  return monter(conteneur, ctx, {
    titre: t('reglages.modeles_wa.titre'), sousTitre: t('reglages.modeles_wa.sous_titre'),
    construire: (enregistrer) => {
      const form = C.formulaire({
        id: 'form-modeles-wa', champs,
        valider: (v) => erreursChamps(validerReglages(lire(v))),
        onEnvoyer: async (v) => enregistrer(lire(v)),
      });
      form.el.prepend(C.el('p', { class: 'texte-discret', text: t('reglages.modeles_wa.aide') }));
      return form;
    },
  });
}

async function ecranAssistant(conteneur, ctx) {
  const champ = C.champ({
    nom: 'lienAssistant', libelle: t('reglages.assistant.lien'), aide: t('reglages.assistant.lien_aide'),
    inputmode: 'url', autocomplete: 'off', longueurMax: 300, valeur: ctx.reglages.lienAssistant ?? '', placeholder: t('reglages.assistant.lien_ex'),
  });
  const delai = C.champ({
    nom: 'delaiVerification', libelle: t('reglages.assistant.delai'), aide: t('reglages.assistant.delai_aide'),
    longueurMax: 200, valeur: ctx.reglages.delaiVerification ?? '', placeholder: t('ver.delai_defaut'),
  });
  const lire = (v) => ({ lienAssistant: String(v.lienAssistant ?? '').trim(), delaiVerification: String(v.delaiVerification ?? '').trim() });
  return monter(conteneur, ctx, {
    titre: t('reglages.assistant.titre'), sousTitre: t('reglages.assistant.sous_titre'),
    construire: (enregistrer) => C.formulaire({
      id: 'form-assistant', champs: [champ, delai],
      valider: (v) => erreursChamps(validerReglages(lire(v))),
      onEnvoyer: async (v) => enregistrer(lire(v)),
    }),
  });
}

async function ecranAlertes(conteneur, ctx) {
  const a = ctx.reglages.alertes ?? {};
  const f = (nom) => C.champ({ nom, libelle: t(`reglages.alertes.${nom}`), aide: t(`reglages.alertes.${nom}_aide`), inputmode: 'numeric', requis: true, valeur: String(a[nom] ?? '') });
  const champs = [f('clientInactifJours'), f('priseEnChargeH'), f('livraisonH')];
  const lire = (v) => {
    const erreurs = [];
    const alertes = {};
    for (const c of champs) { const n = entierTexte(v[c.nom]); if (n === null) erreurs.push({ champ: c.nom, code: 'entier_attendu' }); else alertes[c.nom] = n; }
    return { patch: { alertes }, erreurs };
  };
  return monter(conteneur, ctx, {
    titre: t('reglages.alertes.titre'), sousTitre: t('reglages.alertes.sous_titre'),
    construire: (enregistrer) => C.formulaire({
      id: 'form-alertes', champs,
      valider: (v) => { const { patch, erreurs } = lire(v); return erreurs.length ? erreurs : erreursChamps(validerReglages(patch)); },
      onEnvoyer: async (v) => enregistrer(lire(v).patch),
    }),
  });
}

// Pont du site de réservation du studio (§39) : valeurs PUBLIQUES de la console du projet du site ; vide = pont désactivé.
async function ecranSiteStudio(conteneur, ctx) {
  const x = ctx.reglages.siteStudio ?? {};
  const f = (nom, extra = {}) => C.champ({ nom, libelle: t(`reglages.site_studio.${nom}`), longueurMax: 150, valeur: x[nom] ?? '', autocomplete: 'off', ...extra });
  const champs = [f('apiKey'), f('authDomain'), f('projectId'), f('appId'),
    C.champ({ nom: 'caisseAcompte', libelle: t('reglages.site_studio.caisse'), aide: t('reglages.site_studio.caisse_aide'), type: 'select', requis: true,
      valeur: x.caisseAcompte ?? 'baridimob', options: ['baridimob', 'liquide'].map((k) => ({ valeur: k, libelle: t(`caisse.${k}`) })) }),
    f('adresseEquipe', { longueurMax: 300, inputmode: 'url', aide: t('reglages.site_studio.equipe_aide') })];
  const lire = (v) => ({ siteStudio: Object.fromEntries(champs.map((c) => [c.nom, String(v[c.nom] ?? '').trim()])) });
  const etatTexte = C.el('p', { class: 'texte-discret', id: 'site-reglages-etat' });
  return monter(conteneur, ctx, {
    titre: t('reglages.site_studio.titre'), sousTitre: t('reglages.site_studio.sous_titre'),
    construire: (enregistrer) => {
      const form = C.formulaire({
        id: 'form-site-studio', champs,
        valider: (v) => {
          const { siteStudio } = lire(v);
          const quatre = ['apiKey', 'authDomain', 'projectId', 'appId'];
          const remplis = quatre.filter((k) => siteStudio[k] !== '');
          const manque = remplis.length > 0 && remplis.length < 4 ? quatre.filter((k) => siteStudio[k] === '').map((k) => ({ champ: k, code: 'requis', message: t('reglages.site_studio.incomplet') })) : [];
          return manque.length ? manque : erreursChamps(validerReglages({ siteStudio }));
        },
        onEnvoyer: async (v) => {
          await enregistrer(lire(v));
          const site = await import('../data/site-studio.js');
          await site.configurer(ctx.reglages);
          majEtat(site);
        },
      });
      const majEtat = (site) => { etatTexte.textContent = `${t('reglages.site_studio.etat')} : ${t(`site.etat.${site.instantane().etat}`)}`; };
      import('../data/site-studio.js').then(async (site) => { await site.configurer(ctx.reglages); majEtat(site); site.surChangement(() => majEtat(site)); }).catch(() => {});
      return { el: C.el('div', { class: 'pile' }, etatTexte, C.el('p', { class: 'texte-discret', text: t('reglages.site_studio.aide_domaine') }), form.el) };
    },
  });
}

export const ECRANS_SECTIONS = { legal: ecranLegal, paiements: ecranPaiements, relances: ecranRelances, modeles_wa: ecranModelesWa, assistant: ecranAssistant, alertes: ecranAlertes, site_studio: ecranSiteStudio };
