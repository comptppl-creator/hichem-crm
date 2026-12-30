// =============================================================================
// src/ui/reglages.js — Écran 6 « Réglages » (ARCHITECTURE §9, §8.6 à §8.9, §10).
//
// Sous-écrans (ctx.route.sous), tous réservés à l'admin ; l'équipe ne voit que son compte :
//   taux          taux de change, marge, seuil d'alerte pub, relances, doublons, nom
//   passation     fenêtre de passation (16:00-16:30 par défaut)
//   caisses       nouveau départ des caisses (verrou de date)
//   primes        mode Équipe / classique, barèmes
//   utilisateurs  comptes, rôles admin/équipe, liaison à un membre, création de compte
//   membres       salariés : responsable, objectif, sans prime, salaire de base
//   entreprise    en-tête des reçus et relevés imprimés (nom, téléphone, adresse : facultatifs)
//   budgets       plafond mensuel facultatif par catégorie de dépense (barre et alerte à 80 % dans Argent › Dépensé)
//   sauvegarde    export JSON complet + exports CSV pour Excel (clients, encaissements, dépenses, sponsorings)
//   import        « Importer mes anciennes données » : fichier → aperçu → confirmation → écriture → rapport
//   controle      contrôles d'intégrité : écarts de soldes clients + réparation
//
// afficher(conteneur, ctx) → () => void ; `rendre` est un alias.
// Briques : composants.js seulement (DOM sans innerHTML). Textes : t('reglages.*') et t('import.*').
// La garde d'app.js (SOUS_ROUTES_ADMIN) ne liste pas toutes ces sous-routes : elle est donc refaite ici.
// =============================================================================
import { tl } from './organisation-textes.js'; // lots 9, 10, planning
import * as C from './composants.js';
import { t, aCle, formatDate } from '../i18n/index.js';
import { EXECUTANTS, TAUX_PLAUSIBLE, CATEGORIES, CATEGORIES_PAIE, ROLES_COMPTES, ROLES_SANS_MEMBRE } from '../core/constants.js';
import { csvClients, csvEncaissements, csvDepenses, csvOperations } from '../core/csv.js';
import { formatDzd, formatUsd, formatTaux, lireDzd, lireTaux, lireUsdCents } from '../core/money.js';
import { estJour } from '../core/dates.js';
import { ecartsSoldes, soldesClients } from '../core/debts.js';
import { alertesCaisses, lignesCaisse, ouvertureDepuisReglages, soldes as soldesCaisses } from '../core/ledger.js';
import { validerReglages, validerUtilisateur } from '../core/validation.js';
import { cleMessage, bloquer } from './mot-de-passe-oublie.js';
import { nouvelId } from '../core/ids.js';
import { ECRANS_SECTIONS } from './reglages-sections.js';
// >>> LOT 5 : journal des modifications
import { ecranJournal } from './journal-modifs.js';
// <<< LOT 5

const ADMIN_SOUS = new Set(['taux', 'entreprise', 'budgets', 'passation', 'caisses', 'primes', 'utilisateurs', 'membres', 'sauvegarde', 'import', 'controle', 'journal' /* LOT 5 */, ...Object.keys(ECRANS_SECTIONS)]);

// -----------------------------------------------------------------------------
// Aides
// -----------------------------------------------------------------------------
let modulesData = null;
function donnees() {
  modulesData ??= Promise.all([
    import('../data/repo.js'), import('../data/metier.js'), import('../data/reglages.js'),
    import('../data/utilisateurs.js'), import('../data/sauvegarde.js'), import('../data/chargements.js'), import('../data/mot-de-passe.js'),
  ]).then(([r, metier, reglages, utilisateurs, sauvegarde, chargements, mdp]) => ({ repos: r.repos, metier, reglages, utilisateurs, sauvegarde, chargements, mdp }))
    .catch((e) => { modulesData = null; throw e; });
  return modulesData;
}

const kv = (libelle, valeur, id) => C.el('div', { class: 'kv', id }, C.el('dt', { text: libelle }), ' ', C.el('dd', { text: valeur }));
const liste_kv = (...lignes) => C.el('dl', { class: 'kv-liste' }, lignes.flat().filter(Boolean));
const dzd = (n) => C.isoler(formatDzd(n));
const nombre = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00A0');
const optionsOuiNon = () => [{ valeur: 'non', libelle: t('bouton.non') }, { valeur: 'oui', libelle: t('bouton.oui') }];

/** Champ « intitulé » : sépare des groupes de champs dans un formulaire. */
function intitule(texte, nom) {
  return { nom, el: C.el('h2', { class: 'carte-titre', text: texte }), lire: () => null, ecrire() {}, erreur() {}, focus() {} };
}

/** Écran simple : titre, contenu construit par `rendre(d)`, rechargeable. */
async function monter(conteneur, ctx, { titre, sousTitre, retour = '#/reglages', actions, charger, rendre }) {
  const vie = { actif: true };
  const corps = C.el('div', { class: 'pile' });
  C.vider(conteneur).append(C.titreEcran(titre, { sousTitre, retour, actions: actions?.(() => lancer()) }), corps);
  async function lancer() {
    C.vider(corps).append(C.chargement());
    try {
      const d = await donnees();
      const data = charger ? await charger(d) : null;
      if (!vie.actif) return;
      C.vider(corps).append(...[].concat(rendre(data, d, lancer)).flat().filter(Boolean));
    } catch (e) {
      if (!vie.actif) return;
      console.error(e);
      C.vider(corps).append(C.erreurLisible(e, { reessayer: lancer }));
    }
  }
  await lancer();
  return () => { vie.actif = false; };
}

function modaleFormulaire({ titre, champs, ok, intro, enregistrer, valider }) {
  const resume = C.el('div', { class: 'form-resume', hidden: true, tabIndex: -1, attrs: { role: 'alert' } });
  const contenu = C.el('div', { class: 'formulaire' }, intro ? C.el('p', { class: 'modale-texte', text: intro }) : null, resume, champs.map((c) => c.el));
  return C.ouvrirModale({
    titre, contenu,
    boutons: [
      { libelle: ok, valeur: 'ok', variante: 'principal',
        avant: async () => {
          const v = Object.fromEntries(champs.map((c) => [c.nom, c.lire()]));
          const manquants = champs.filter((c) => c.requis && (v[c.nom] === null || v[c.nom] === '')).map((c) => ({ champ: c.nom, code: 'requis' }));
          const erreurs = manquants.length ? manquants : (valider?.(v) ?? []);
          if (C.afficherErreurs(champs, erreurs, resume)) return false;
          try { await enregistrer(v); return true; } catch (e) {
            const champ = champs.find((c) => c.nom === e?.details?.champ);
            if (champ) { champ.erreur(C.messageErreur(e)); champ.focus(); } else {
              C.vider(resume).append(C.el('strong', { text: C.messageErreur(e) }));
              resume.hidden = false; resume.focus();
            }
            return false;
          }
        } },
      { libelle: t('bouton.annuler'), valeur: null, variante: 'discret' },
    ],
  }).then((v) => v === 'ok');
}

/** Déclenche le téléchargement d'un fichier texte construit en mémoire. */
function telecharger(nom, contenu, type) {
  const blob = new Blob([contenu], { type: `${type};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = C.el('a', { download: nom, class: 'visuellement-cache' });
  a.href = url;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

// =============================================================================
// Point d'entrée
// =============================================================================
const ECRANS = {
  taux: ecranTaux, entreprise: ecranEntreprise, budgets: ecranBudgets, passation: ecranPassation, caisses: ecranCaisses, primes: ecranPrimes,
  utilisateurs: ecranUtilisateurs, membres: ecranMembres, sauvegarde: ecranSauvegarde, import: ecranImport, controle: ecranControle,
  ...ECRANS_SECTIONS,
  journal: ecranJournal,   // LOT 5
};

export async function afficher(conteneur, ctx) {
  const sous = ctx.route?.sous ?? null;
  if (!sous) return ecranAccueil(conteneur, ctx);
  if (!ECRANS[sous]) {
    conteneur.append(C.titreEcran(t('commun.introuvable_titre'), { retour: '#/reglages' }),
      C.etatVide({ titre: t('commun.introuvable_texte'), icone: 'info', action: { libelle: t('bouton.accueil'), lien: '#/aujourdhui' } }));
    return undefined;
  }
  if (ADMIN_SOUS.has(sous) && !ctx.estAdmin) {
    conteneur.append(C.titreEcran(t('menu.reglages'), { retour: '#/reglages' }),
      C.etatVide({ titre: t('commun.reserve_titre'), texte: t('commun.reserve_texte'), icone: 'cadenas', action: { libelle: t('bouton.accueil'), lien: '#/aujourdhui' } }));
    return undefined;
  }
  return ECRANS[sous](conteneur, ctx);
}
export const rendre = afficher;

// =============================================================================
// Accueil des réglages
// =============================================================================
async function ecranAccueil(conteneur, ctx) {
  const s = ctx.session ?? {};
  const compte = C.carte({
    id: 'reglages-compte', titre: t('reglages.compte'),
    enfants: [liste_kv(
      kv(t('reglages.compte.nom'), s.nom || '—', 'compte-nom'),
      kv(t('reglages.compte.email'), s.email || '—'),
      kv(t('reglages.compte.role'), t(`reglages.role.${s.role === 'admin' ? 'admin' : 'equipe'}`), 'compte-role'),
      kv(t('reglages.compte.membre'), s.membre ? C.libelleExecutant(s.membre) : t('reglages.aucun'), 'compte-membre')),
    C.el('p', { class: 'texte-discret', text: t('reglages.compte.langue_aide') })],
  });
  // Groupes courts (7 lignes au plus chacun) : l'accueil ne devient jamais une longue liste.
  const groupes = [
    ['entreprise', [['entreprise', 'reglages.entreprise'], ['legal', 'reglages.legal'], ['paiements', 'reglages.paiements']]],
    ['argent', [['taux', 'reglages.taux'], ['budgets', 'reglages.budgets'], ['caisses', 'reglages.caisses']]],
    ['clients', [['relances', 'reglages.relances'], ['modeles_wa', 'reglages.modeles_wa'], ['assistant', 'reglages.assistant'], ['alertes', 'reglages.alertes'], ['site_studio', 'reglages.site_studio']]],
    ['equipe', [['passation', 'reglages.passation'], ['primes', 'reglages.primes'], ['utilisateurs', 'reglages.users'], ['membres', 'reglages.membres']]],
    ['donnees', [['sauvegarde', 'reglages.sauvegarde'], ['import', 'import'], ['controle', 'reglages.controle'], ['journal', 'reglages.journal'] /* LOT 5 */]],
  ];
  C.vider(conteneur).append(
    C.titreEcran(t('menu.reglages'), { sousTitre: ctx.estAdmin ? t('reglages.sous_titre') : t('reglages.sous_titre_equipe') }),
    C.el('div', { class: 'pile' },
      compte,
      ...(ctx.estAdmin ? groupes.map(([g, lignes]) => C.carte({
        id: `reglages-groupe-${g}`, titre: t(`reglages.groupe.${g}`),
        enfants: [C.liste(lignes.map(([cle, base]) => C.ligneCliquable({
          titre: t(`${base}.titre`), detail: t(`${base}.resume`), lien: `#/reglages/${cle}`, id: `reglages-lien-${cle}` })),
        { etiquette: t(`reglages.groupe.${g}`) })],
      })) : [])));
  return undefined;
}

// =============================================================================
// Taux et seuils
// =============================================================================
async function ecranTaux(conteneur, ctx) {
  const r = ctx.reglages;
  const cAchat = C.champ({ nom: 'tauxAchat', libelle: t('reglages.taux.achat'), aide: t('reglages.taux.achat_aide'), requis: true, inputmode: 'decimal', valeur: formatTaux(r.tauxAchat) });
  const cUsdt = C.champ({ nom: 'tauxUsdt', libelle: t('reglages.taux.usdt'), aide: t('reglages.taux.usdt_aide'), requis: true, inputmode: 'decimal', valeur: formatTaux(r.tauxUsdt) });
  const cVente = C.champ({ nom: 'tauxVente', libelle: t('reglages.taux.vente'), aide: t('reglages.taux.vente_aide'), requis: true, inputmode: 'decimal', valeur: formatTaux(r.tauxVente) });
  const cMarge = C.champ({ nom: 'margeMinDzdParUsd', libelle: t('reglages.taux.marge'), aide: t('reglages.taux.marge_aide'), requis: true, inputmode: 'numeric', valeur: String(r.margeMinDzdParUsd) });
  const cSeuil = C.champ({ nom: 'seuilAlertePub', libelle: t('reglages.taux.seuil'), aide: t('reglages.taux.seuil_aide'), requis: true, inputmode: 'numeric', valeur: String(Math.round(r.seuilAlertePub * 100)) });
  const cRelance = C.champ({ nom: 'relanceEcartJours', libelle: t('reglages.taux.relance'), aide: t('reglages.taux.relance_aide'), requis: true, inputmode: 'numeric', valeur: String(r.relanceEcartJours) });
  const cDoublon = C.champ({ nom: 'doublonMinutes', libelle: t('reglages.taux.doublon'), aide: t('reglages.taux.doublon_aide'), requis: true, inputmode: 'numeric', valeur: String(r.doublonMinutes) });
  const cNom = C.champ({ nom: 'nomEntreprise', libelle: t('reglages.taux.nom'), aide: t('reglages.taux.nom_aide'), requis: true, longueurMax: 60, valeur: r.nomEntreprise });

  const lire = (v) => {
    const erreurs = [];
    const patch = {};
    for (const [k, code] of [['tauxAchat', 'taux_invalide'], ['tauxUsdt', 'taux_invalide'], ['tauxVente', 'taux_invalide']]) {
      const x = lireTaux(String(v[k] ?? '')); if (x === null) erreurs.push({ champ: k, code }); else patch[k] = x;
    }
    const m = lireDzd(String(v.margeMinDzdParUsd ?? '')); if (m === null) erreurs.push({ champ: 'margeMinDzdParUsd', code: 'montant_invalide' }); else patch.margeMinDzdParUsd = m;
    const s = /^\d{1,3}$/.test(String(v.seuilAlertePub ?? '')) ? Number(v.seuilAlertePub) : NaN;
    if (!(s >= 1 && s <= 100)) erreurs.push({ champ: 'seuilAlertePub', code: 'valeur_inconnue' }); else patch.seuilAlertePub = s / 100;
    for (const k of ['relanceEcartJours', 'doublonMinutes']) {
      if (!/^\d{1,4}$/.test(String(v[k] ?? ''))) erreurs.push({ champ: k, code: 'entier_attendu' }); else patch[k] = Number(v[k]);
    }
    patch.nomEntreprise = String(v.nomEntreprise ?? '').trim();
    return { patch, erreurs };
  };
  return monter(conteneur, ctx, {
    titre: t('reglages.taux.titre'), sousTitre: t('reglages.taux.sous_titre'),
    rendre: (_, d) => {
      const form = C.formulaire({
        id: 'form-taux', champs: [cAchat, cUsdt, cVente, cMarge, cSeuil, cRelance, cDoublon, cNom],
        valider: (v) => { const { patch, erreurs } = lire(v); return erreurs.length ? erreurs : validerReglages(patch).erreurs; },
        onEnvoyer: async (v) => {
          const { patch } = lire(v);
          const hors = ['tauxAchat', 'tauxUsdt'].filter((k) => patch[k] < TAUX_PLAUSIBLE.min || patch[k] > TAUX_PLAUSIBLE.max);
          if (hors.length && !(await ctx.confirmer(t('reglages.taux.invraisemblable', { min: TAUX_PLAUSIBLE.min, max: TAUX_PLAUSIBLE.max }), { ok: t('bouton.confirmer') }))) return;
          await d.reglages.ecrireReglages(patch);
          ctx.reglages = (await ctx.rafraichirReglages()) ?? ctx.reglages;
          ctx.toast(t('reglages.enregistre'), 'succes');
        },
      });
      return C.carte({ enfants: [form.el] });
    },
  });
}

// =============================================================================
// Entreprise : en-tête des documents imprimés
// =============================================================================
async function ecranEntreprise(conteneur, ctx) {
  const e = ctx.reglages.entreprise ?? {};
  const cNom = C.champ({ nom: 'nom', libelle: t('reglages.entreprise.nom'), aide: t('reglages.entreprise.nom_aide'), longueurMax: 60, valeur: e.nom ?? '' });
  const cTel = C.champ({ nom: 'telephone', libelle: t('reglages.entreprise.tel'), type: 'tel', inputmode: 'tel', longueurMax: 30, valeur: e.telephone ?? '' });
  const cAdresse = C.champ({ nom: 'adresse', libelle: t('reglages.entreprise.adresse'), longueurMax: 120, valeur: e.adresse ?? '' });
  return monter(conteneur, ctx, {
    titre: t('reglages.entreprise.titre'), sousTitre: t('reglages.entreprise.sous_titre'),
    rendre: (_, d) => {
      const lire = (v) => ({ entreprise: { nom: v.nom ?? '', telephone: v.telephone ?? '', adresse: v.adresse ?? '' } });
      const form = C.formulaire({
        id: 'form-entreprise', champs: [cNom, cTel, cAdresse],
        valider: (v) => validerReglages(lire(v)).erreurs,
        onEnvoyer: async (v) => {
          await d.reglages.ecrireReglages(lire(v));
          ctx.reglages = (await ctx.rafraichirReglages()) ?? ctx.reglages;
          ctx.toast(t('reglages.enregistre'), 'succes');
        },
      });
      return C.carte({ enfants: [form.el] });
    },
  });
}

// =============================================================================
// Budgets : plafond mensuel facultatif par catégorie de dépense
// =============================================================================
async function ecranBudgets(conteneur, ctx) {
  const categories = CATEGORIES.filter((c) => !CATEGORIES_PAIE.includes(c));
  const actuels = ctx.reglages.budgetsDepenses ?? {};
  const champs = categories.map((c) => C.champ({
    nom: c, libelle: aCle(`categorie.${c}`) ? t(`categorie.${c}`) : c, inputmode: 'decimal', autocomplete: 'off',
    valeur: Number.isSafeInteger(actuels[c]) && actuels[c] > 0 ? String(actuels[c]) : '', placeholder: t('reglages.budgets.aucun'),
  }));
  return monter(conteneur, ctx, {
    titre: t('reglages.budgets.titre'), sousTitre: t('reglages.budgets.sous_titre'),
    rendre: (_, d) => {
      const lire = (v) => {
        const erreurs = [];
        const budgetsDepenses = {};
        for (const c of categories) {
          const txt = v[c];
          if (txt === null || txt === undefined || String(txt).trim() === '') { budgetsDepenses[c] = 0; continue; }
          const x = lireDzd(String(txt));
          if (x === null) { erreurs.push({ champ: c, code: 'montant_invalide' }); continue; }
          budgetsDepenses[c] = x;
        }
        return { patch: { budgetsDepenses }, erreurs };
      };
      const form = C.formulaire({
        id: 'form-budgets', champs,
        valider: (v) => { const { patch, erreurs } = lire(v); return erreurs.length ? erreurs : validerReglages(patch).erreurs.map((e) => ({ ...e, champ: e.champ.replace('budgetsDepenses.', '') })); },
        onEnvoyer: async (v) => {
          await d.reglages.ecrireReglages(lire(v).patch);
          ctx.reglages = (await ctx.rafraichirReglages()) ?? ctx.reglages;
          ctx.toast(t('reglages.enregistre'), 'succes');
        },
      });
      return C.carte({ enfants: [C.el('p', { class: 'texte-discret', text: t('reglages.budgets.aide') }), form.el] });
    },
  });
}

// =============================================================================
// Passation
// =============================================================================
async function ecranPassation(conteneur, ctx) {
  const p = ctx.reglages.passation;
  const cDebut = C.champ({ nom: 'debut', libelle: t('reglages.passation.debut'), type: 'time', requis: true, valeur: p.debut });
  const cFin = C.champ({ nom: 'fin', libelle: t('reglages.passation.fin'), type: 'time', requis: true, valeur: p.fin });
  // D55 : heure de fermeture (rappel du comptage « fin » de la clôture de caisse)
  const cFermeture = C.champ({ nom: 'heureFermeture', libelle: t('cloture.reglage.libelle'), aide: t('cloture.reglage.aide'), type: 'time', requis: true, valeur: ctx.reglages.heureFermeture ?? '20:00' });
  return monter(conteneur, ctx, {
    titre: t('reglages.passation.titre'), sousTitre: t('reglages.passation.sous_titre'),
    rendre: (_, d) => {
      const form = C.formulaire({
        id: 'form-passation', champs: [cDebut, cFin, cFermeture],
        valider: (v) => validerReglages({ passation: { debut: v.debut, fin: v.fin }, heureFermeture: v.heureFermeture }).erreurs
          .map((e) => ({ champ: e.champ.replace('passation.', ''), code: e.code })),
        onEnvoyer: async (v) => {
          await d.reglages.ecrireReglages({ passation: { debut: v.debut, fin: v.fin }, heureFermeture: v.heureFermeture });
          ctx.reglages = (await ctx.rafraichirReglages()) ?? ctx.reglages;
          ctx.toast(t('reglages.enregistre'), 'succes');
        },
      });
      return C.carte({ enfants: [C.el('p', { class: 'texte-discret', text: t('reglages.passation.aide') }), form.el] });
    },
  });
}

// =============================================================================
// Caisses : nouveau départ
// =============================================================================
async function ecranCaisses(conteneur, ctx) {
  const k = ctx.reglages.caisses; // valeurs de départ des champs ; la carte « actuel » relit ctx.reglages
  const cDepuis = C.champ({ nom: 'depuis', libelle: t('reglages.caisses.depuis'), aide: t('reglages.caisses.depuis_aide'), type: 'date', requis: true, valeur: k.depuis ?? ctx.today() });
  const cLiquide = C.champ({ nom: 'liquideDzd', libelle: t('reglages.caisses.liquide'), requis: true, inputmode: 'numeric', valeur: String(k.liquideDzd) });
  const cBaridi = C.champ({ nom: 'baridimobDzd', libelle: t('reglages.caisses.baridimob'), requis: true, inputmode: 'numeric', valeur: String(k.baridimobDzd) });
  const cUsdt = C.champ({ nom: 'usdtCents', libelle: t('reglages.caisses.usdt'), aide: t('reglages.caisses.usdt_aide'), requis: true, inputmode: 'decimal', valeur: String(k.usdtCents / 100).replace('.', ',') });
  const lire = (v) => {
    const erreurs = [];
    const liquideDzd = lireDzd(String(v.liquideDzd ?? ''), { negatif: true });
    const baridimobDzd = lireDzd(String(v.baridimobDzd ?? ''), { negatif: true });
    const usdtCents = lireUsdCents(String(v.usdtCents ?? ''));
    if (!estJour(v.depuis)) erreurs.push({ champ: 'depuis', code: 'date_invalide' });
    else if (v.depuis > ctx.today()) erreurs.push({ champ: 'depuis', code: 'date_future' });
    if (liquideDzd === null) erreurs.push({ champ: 'liquideDzd', code: 'montant_invalide' });
    if (baridimobDzd === null) erreurs.push({ champ: 'baridimobDzd', code: 'montant_invalide' });
    if (usdtCents === null) erreurs.push({ champ: 'usdtCents', code: 'montant_invalide' });
    return { erreurs, saisie: { depuis: v.depuis, liquideDzd, baridimobDzd, usdtCents } };
  };
  return monter(conteneur, ctx, {
    titre: t('reglages.caisses.titre'), sousTitre: t('reglages.caisses.sous_titre'),
    rendre: (_, d, recharger) => {
      const k = ctx.reglages.caisses;
      const form = C.formulaire({
        id: 'form-caisses', champs: [cDepuis, cLiquide, cBaridi, cUsdt], libelleEnvoyer: t('reglages.caisses.valider'),
        valider: (v) => lire(v).erreurs,
        onEnvoyer: async (v) => {
          // Sponsors ouverts (D20) : générer d'abord les jours terminés (sinon ceux d'avant la nouvelle date ne le seront plus).
          let avertSo = null;
          try {
            const sod = await import('../data/sponsors-ouverts.js');
            await sod.executerSponsorsOuverts();
            const { sponsorsOuverts } = await d.chargements.chargerSponsorsOuverts();
            if (sponsorsOuverts.length) avertSo = t('so.nouveau_depart_avert', { n: sponsorsOuverts.length });
          } catch { /* sans effet sur le nouveau départ */ }
          const texte = [t('reglages.caisses.confirmer', { depuis: formatDate(v.depuis) }), avertSo].filter(Boolean).join(' ');
          if (!(await ctx.confirmer(texte, { danger: true, ok: t('reglages.caisses.valider') }))) return;
          await d.metier.nouveauDepartCaisses(lire(v).saisie);
          ctx.reglages = (await ctx.rafraichirReglages()) ?? ctx.reglages;
          ctx.toast(t('reglages.enregistre'), 'succes');
          await recharger();
        },
      });
      return [
        C.carte({ id: 'caisses-actuel', titre: t('reglages.caisses.actuel'), enfants: [liste_kv(
          kv(t('reglages.caisses.depuis'), formatDate(k.depuis)), kv(t('caisse.liquide'), dzd(k.liquideDzd)),
          kv(t('caisse.baridimob'), dzd(k.baridimobDzd)), kv(t('caisse.usdt'), C.isoler(formatUsd(k.usdtCents))))] }),
        C.carte({ ton: 'alerte', titre: t('reglages.caisses.nouveau'), sousTitre: t('reglages.caisses.avertissement'), enfants: [form.el] }),
      ];
    },
  });
}

// =============================================================================
// Primes
// =============================================================================
const NB_PALIERS = 4;
function champsBareme(prefixe, bareme, unite) {
  const champs = [];
  for (let i = 0; i < NB_PALIERS; i += 1) {
    const p = bareme?.[i];
    champs.push(C.champ({ nom: `${prefixe}${i}min`, libelle: t('reglages.primes.palier_min', { n: i + 1, unite }), inputmode: 'numeric', valeur: p ? String(p.min) : '' }));
    champs.push(C.champ({ nom: `${prefixe}${i}prime`, libelle: t('reglages.primes.palier_prime', { n: i + 1 }), inputmode: 'numeric', valeur: p ? String(p.primeDzd) : '' }));
  }
  return champs;
}
function lireBareme(prefixe, v, erreurs) {
  const lignes = [];
  for (let i = 0; i < NB_PALIERS; i += 1) {
    const a = v[`${prefixe}${i}min`]; const b = v[`${prefixe}${i}prime`];
    if (a === null && b === null) continue;
    const min = a === null ? null : lireDzd(String(a)); const prime = b === null ? null : lireDzd(String(b));
    if (min === null) erreurs.push({ champ: `${prefixe}${i}min`, code: a === null ? 'requis' : 'montant_invalide' });
    if (prime === null) erreurs.push({ champ: `${prefixe}${i}prime`, code: b === null ? 'requis' : 'montant_invalide' });
    if (min !== null && prime !== null) lignes.push({ min, primeDzd: prime });
  }
  return lignes.sort((x, y) => x.min - y.min);
}
function versChampPrimes(champ) {
  const m = /^primes\.(bareme|classique\.bareme|classique\.encadrement\.bareme)\[(\d)\]\.(min|primeDzd)$/.exec(champ);
  if (m) return `${{ bareme: 'eq', 'classique.bareme': 'cl', 'classique.encadrement.bareme': 'en' }[m[1]]}${m[2]}${m[3] === 'min' ? 'min' : 'prime'}`;
  return { 'primes.mode': 'mode', 'primes.pctMin': 'pctMin', 'primes.pctMax': 'pctMax', 'primes.classique.tarifTacheDzd': 'clTarif',
    'primes.classique.encadrement.actif': 'enActif', 'primes.classique.encadrement.tarifTacheDzd': 'enTarif',
    'primes.classique.encadrement.objectifPrimeDzd': 'enObjectif', 'primes.bareme': 'eq0min', 'primes.classique.bareme': 'cl0min' }[champ] ?? champ;
}

async function ecranPrimes(conteneur, ctx) {
  const p = ctx.reglages.primes;
  const k = p.classique;
  const e = k.encadrement;
  const cMode = C.champ({ nom: 'mode', libelle: t('reglages.primes.mode'), aide: t('reglages.primes.mode_aide'), type: 'select', requis: true, valeur: p.mode,
    options: ['equipe', 'classique'].map((m) => ({ valeur: m, libelle: t(`equipe.primes.mode.${m}`) })) });
  const cPctMin = C.champ({ nom: 'pctMin', libelle: t('reglages.primes.pct_min'), inputmode: 'decimal', requis: true, valeur: String(p.pctMin) });
  const cPctMax = C.champ({ nom: 'pctMax', libelle: t('reglages.primes.pct_max'), inputmode: 'decimal', requis: true, valeur: String(p.pctMax) });
  const cTarif = C.champ({ nom: 'clTarif', libelle: t('reglages.primes.tarif'), inputmode: 'numeric', requis: true, valeur: String(k.tarifTacheDzd) });
  const cEnActif = C.champ({ nom: 'enActif', libelle: t('reglages.primes.enc_actif'), type: 'select', requis: true, valeur: e.actif ? 'oui' : 'non', options: optionsOuiNon() });
  const cEnTarif = C.champ({ nom: 'enTarif', libelle: t('reglages.primes.enc_tarif'), inputmode: 'numeric', requis: true, valeur: String(e.tarifTacheDzd) });
  const cEnObj = C.champ({ nom: 'enObjectif', libelle: t('reglages.primes.enc_objectif'), inputmode: 'numeric', requis: true, valeur: String(e.objectifPrimeDzd) });
  const champs = [
    cMode,
    intitule(t('reglages.primes.groupe_equipe'), 'g1'), cPctMin, cPctMax, ...champsBareme('eq', p.bareme, t('reglages.primes.unite_points')),
    intitule(t('reglages.primes.groupe_classique'), 'g2'), cTarif, ...champsBareme('cl', k.bareme, t('reglages.primes.unite_gain')),
    intitule(t('reglages.primes.groupe_encadrement'), 'g3'), cEnActif, cEnTarif, cEnObj, ...champsBareme('en', e.bareme, t('reglages.primes.unite_taches')),
  ];
  const lire = (v) => {
    const erreurs = [];
    const dec = (x, champ) => { const n = x === null ? NaN : Number(String(x).replace(',', '.')); if (!Number.isFinite(n)) { erreurs.push({ champ, code: 'montant_invalide' }); return null; } return n; };
    const ent = (x, champ) => { const n = x === null ? null : lireDzd(String(x)); if (n === null) erreurs.push({ champ, code: 'montant_invalide' }); return n; };
    const primes = {
      mode: v.mode, pctMin: dec(v.pctMin, 'pctMin'), pctMax: dec(v.pctMax, 'pctMax'), bareme: lireBareme('eq', v, erreurs),
      classique: {
        tarifTacheDzd: ent(v.clTarif, 'clTarif'), bareme: lireBareme('cl', v, erreurs),
        encadrement: { actif: v.enActif === 'oui', tarifTacheDzd: ent(v.enTarif, 'enTarif'), bareme: lireBareme('en', v, erreurs), objectifPrimeDzd: ent(v.enObjectif, 'enObjectif') },
      },
    };
    return { primes, erreurs };
  };
  return monter(conteneur, ctx, {
    titre: t('reglages.primes.titre'), sousTitre: t('reglages.primes.sous_titre'),
    rendre: (_, d) => {
      const form = C.formulaire({
        id: 'form-primes', champs,
        valider: (v) => {
          const { primes, erreurs } = lire(v);
          if (erreurs.length) return erreurs;
          return validerReglages({ primes }).erreurs.map((x) => ({ champ: versChampPrimes(x.champ), code: x.code }));
        },
        onEnvoyer: async (v) => {
          await d.reglages.ecrireReglages({ primes: lire(v).primes });
          ctx.reglages = (await ctx.rafraichirReglages()) ?? ctx.reglages;
          ctx.toast(t('reglages.enregistre'), 'succes');
        },
      });
      return C.carte({ enfants: [C.el('p', { class: 'texte-discret', text: t('reglages.primes.aide') }), form.el] });
    },
  });
}

// =============================================================================
// Utilisateurs et rôles
// =============================================================================
const optionsMembres = () => EXECUTANTS.map((m) => ({ valeur: m, libelle: C.libelleExecutant(m) }));
const optionsRoles = () => ROLES_COMPTES.map((r) => ({ valeur: r, libelle: t(`reglages.role.${r}`) }));
const optionsLangues = () => [{ valeur: 'fr', libelle: t('reglages.langue.fr') }, { valeur: 'ar', libelle: t('reglages.langue.ar') }];
function champMembre(valeur) {
  const c = C.champ({ nom: 'membre', libelle: t('reglages.users.membre'), aide: t('reglages.users.membre_aide'), type: 'select', valeur: valeur ?? '', options: optionsMembres() });
  c.input.firstElementChild.textContent = t('reglages.aucun');
  return c;
}

async function ecranUtilisateurs(conteneur, ctx) {
  return monter(conteneur, ctx, {
    titre: t('reglages.users.titre'), sousTitre: t('reglages.users.sous_titre'),
    charger: (d) => d.utilisateurs.listerUtilisateurs(),
    rendre: (users, d, recharger) => {
      const tri = users.slice().sort((a, b) => String(a.nom).localeCompare(String(b.nom)));
      const lignes = tri.map((u) => C.ligneCliquable({
        id: `user-${u.id}`, titre: `${u.nom}${u.id === ctx.session.uid ? ` (${t('reglages.users.moi')})` : ''}`,
        detail: [u.email, u.membre ? t('reglages.users.lie', { membre: C.libelleExecutant(u.membre) }) : t('reglages.users.partage')].join(' — '),
        ton: u.actif ? (u.role === 'admin' ? 'info' : 'neutre') : 'danger',
        badge: C.badge(u.actif ? t(`reglages.role.${u.role}`) : t('reglages.users.desactive'), u.actif ? (u.role === 'admin' ? 'info' : 'neutre') : 'danger'),
        onClick: () => modifier(u, d, ctx, recharger),
      }));
      // Lot 11bis (D37) : un lien de réinitialisation par compte ; l'admin ne voit ni ne choisit jamais de mot de passe.
      const avecReinit = tri.map((u, i) => {
        if (!u.email) return lignes[i];
        const b = C.bouton({ libelle: t('reglages.users.reinit'), variante: 'secondaire', plein: true, id: `btn-reinit-${u.id}`,
          onClick: async () => {
            const etat = await d.mdp.envoyerLienReinitialisation(u.email);
            if (etat === 'envoye') ctx.toast(t('reglages.users.reinit_ok', { email: u.email }), 'succes');
            else ctx.toast(t(cleMessage(etat)), etat === 'patience' ? 'info' : 'erreur');
            if (etat === 'envoye' || etat === 'trop_de_demandes' || etat === 'reseau') bloquer(b, t('reglages.users.reinit'), 30_000, t);
          } });
        return C.el('div', { class: 'pile' }, lignes[i], b);
      });
      // ----- Création -----
      const cNom = C.champ({ nom: 'nom', libelle: t('reglages.users.nom'), requis: true, longueurMax: 60, autocomplete: 'off' });
      const cEmail = C.champ({ nom: 'email', libelle: t('reglages.users.email'), type: 'email', requis: true, inputmode: 'email', autocomplete: 'off' });
      const cMdp = C.champ({ nom: 'motDePasse', libelle: t('reglages.users.mdp'), aide: t('reglages.users.mdp_aide'), type: 'password', requis: true, autocomplete: 'new-password' });
      const cRole = C.champ({ nom: 'role', libelle: t('reglages.users.role'), aide: `${t('reglages.users.role_aide')} ${t('reglages.users.role_aide_assistant')}`, type: 'select', requis: true, options: optionsRoles() });
      const cMembre = champMembre('');
      const cLangue = C.champ({ nom: 'langue', libelle: t('reglages.users.langue'), type: 'select', valeur: 'fr', options: optionsLangues() });
      const cDeja = C.champ({ nom: 'deja', libelle: t('reglages.users.deja'), aide: t('reglages.users.deja_aide'), type: 'select', valeur: 'non', options: [{ valeur: 'non', libelle: t('reglages.users.deja_non') }, { valeur: 'oui', libelle: t('reglages.users.deja_oui') }] });
      const form = C.formulaire({
        id: 'form-utilisateur', champs: [cNom, cEmail, cMdp, cRole, cMembre, cLangue, cDeja], libelleEnvoyer: t('reglages.users.creer'),
        valider: (v) => validerUtilisateur({ ...v, membre: ROLES_SANS_MEMBRE.includes(v.role) ? null : (v.membre ?? null), langue: v.langue ?? 'fr' }, { creation: true }).erreurs
          // « Choix non reconnu » ne dit rien d'un mot de passe trop court : on donne la règle.
          .map((e) => (e.champ === 'motDePasse' && e.code === 'valeur_inconnue' ? { ...e, message: t('reglages.users.mdp_aide') } : e))
          .map((e) => (e.champ === 'email' && e.code === 'valeur_inconnue' ? { ...e, message: t('reglages.users.email_invalide') } : e)),
        onEnvoyer: async (v) => {
          // Compte assistant (« Alertes et suivi ») : jamais lié à un membre
          try { await d.utilisateurs.creerUtilisateur({ email: v.email, motDePasse: v.motDePasse, nom: v.nom, role: v.role, membre: ROLES_SANS_MEMBRE.includes(v.role) ? null : (v.membre ?? null), langue: v.langue ?? 'fr', rattacher: v.deja === 'oui' }); } catch (e) {
            if (e?.code !== 'doublon' || e.details?.champ !== 'email') throw e;
            form.afficherErreurs([{ champ: 'email', code: 'doublon', message: t('reglages.users.email_pris') }]);
            return;
          }
          ctx.toast(t('reglages.users.cree', { nom: v.nom }), 'succes');
          await recharger();
        },
      });
      return [
        C.carte({ id: 'users-liste', titre: t('reglages.users.liste'), sousTitre: t('reglages.users.liste_aide'), enfants: [C.liste(avecReinit, { vide: t('reglages.users.vide'), etiquette: t('reglages.users.liste') })] }),
        C.blocDetails(t('reglages.users.nouveau'), [C.el('p', { id: 'avertissement-email', class: 'texte-discret', attrs: { role: 'note' }, text: t('reglages.users.email_avertissement') }), C.el('p', { class: 'texte-discret', text: t('reglages.users.nouveau_aide') }), form.el]),
        C.blocDetails(t('reglages.users.perte_titre'), [C.el('p', { id: 'aide-perte-acces', text: t('reglages.users.perte_texte') })]),
      ];
    },
  });
}

async function modifier(u, d, ctx, recharger) {
  const moi = u.id === ctx.session.uid;
  const cNom = C.champ({ nom: 'nom', libelle: t('reglages.users.nom'), requis: true, longueurMax: 60, valeur: u.nom });
  const cRole = C.champ({ nom: 'role', libelle: t('reglages.users.role'), type: 'select', requis: true, valeur: u.role, options: optionsRoles() });
  const cMembre = champMembre(u.membre);
  const cActif = C.champ({ nom: 'actif', libelle: t('reglages.users.actif'), type: 'select', requis: true, valeur: u.actif ? 'oui' : 'non', options: optionsOuiNon() });
  const cLangue = C.champ({ nom: 'langue', libelle: t('reglages.users.langue'), type: 'select', valeur: u.langue ?? 'fr', options: optionsLangues() });
  const champs = moi ? [cNom, cMembre, cLangue] : [cNom, cRole, cMembre, cActif, cLangue];
  const ok = await modaleFormulaire({
    titre: t('reglages.users.modifier', { nom: u.nom }), champs, ok: t('bouton.enregistrer'),
    intro: moi ? t('reglages.users.moi_aide') : u.email,
    valider: (v) => validerUtilisateur({ ...u, ...v, role: v.role ?? u.role, membre: ROLES_SANS_MEMBRE.includes(v.role ?? u.role) ? null : (v.membre ?? null), langue: v.langue ?? 'fr' }, { creation: false }).erreurs,
    enregistrer: (v) => d.utilisateurs.modifierUtilisateur(u.id, moi
      ? { nom: v.nom, membre: v.membre ?? null, langue: v.langue ?? 'fr' }
      : { nom: v.nom, role: v.role, membre: ROLES_SANS_MEMBRE.includes(v.role) ? null : (v.membre ?? null), actif: v.actif === 'oui', langue: v.langue ?? 'fr' }),
  });
  if (ok) { ctx.toast(t('reglages.enregistre'), 'succes'); await recharger(); }
}

// =============================================================================
// Membres de l'équipe (salariés)
// =============================================================================
async function ecranMembres(conteneur, ctx) {
  return monter(conteneur, ctx, {
    titre: t('reglages.membres.titre'), sousTitre: t('reglages.membres.sous_titre'),
    charger: async (d) => {
      const [employes, contrats] = await Promise.all([d.repos.employes.list(), d.repos.contratsPaie.list()]);
      return { employes, contrats };
    },
    rendre: ({ employes, contrats }, d, recharger) => {
      const manquants = EXECUTANTS.filter((m) => !employes.some((e) => e.id === m));
      const salaire = (id) => contrats.find((c) => c.id === id)?.salaireBaseDzd ?? 0;
      const nomDe = (id) => employes.find((e) => e.id === id)?.nom ?? id;
      const lignes = employes.slice().sort((a, b) => String(a.nom).localeCompare(String(b.nom))).map((e) => C.ligneCliquable({
        id: `membre-${e.id}`, titre: e.nom,
        detail: [e.chefId ? t('reglages.membres.chef_detail', { chef: nomDe(e.chefId) }) : null,
          t('reglages.membres.objectif_detail', { n: e.objectifMensuel ?? 0 }), e.sansPrime ? t('reglages.membres.sans_prime') : null,
          t('reglages.membres.salaire_detail', { montant: dzd(salaire(e.id)) })].filter(Boolean).join(' — '),
        ton: e.actif === false ? 'danger' : 'neutre', badge: e.actif === false ? C.badge(t('reglages.membres.inactif'), 'danger') : null,
        onClick: () => modifierMembre(e, employes, salaire(e.id), contrats.some((c) => c.id === e.id), d, ctx, recharger, contrats.find((c) => c.id === e.id) ?? null),
      }));
      const ajouts = manquants.map((m) => C.bouton({
        libelle: t('reglages.membres.ajouter_executant', { nom: C.libelleExecutant(m) }), variante: 'secondaire', id: `btn-ajouter-${m}`,
        onClick: async () => {
          try {
            await d.repos.employes.create({ nom: C.libelleExecutant(m), actif: true, chefId: null, objectifMensuel: 0, sansPrime: m === 'dirigeant' }, { id: m });
            ctx.toast(t('reglages.membres.ajoute'), 'succes'); await recharger();
          } catch (e) { ctx.toast(C.messageErreur(e), 'erreur'); }
        },
      }));
      const cNom = C.champ({ nom: 'nom', libelle: t('reglages.membres.nom'), requis: true, longueurMax: 60 });
      const form = C.formulaire({
        id: 'form-salarie', champs: [cNom], libelleEnvoyer: t('reglages.membres.ajouter_salarie'),
        onEnvoyer: async (v) => {
          await d.repos.employes.create({ nom: v.nom, actif: true, chefId: null, objectifMensuel: 0, sansPrime: false }, { id: nouvelId('emp') });
          ctx.toast(t('reglages.membres.ajoute'), 'succes'); await recharger();
        },
      });
      return [
        C.carte({ id: 'membres-liste', titre: t('reglages.membres.liste'), sousTitre: t('reglages.membres.liste_aide'),
          enfants: [C.liste(lignes, { vide: t('reglages.membres.vide'), etiquette: t('reglages.membres.liste') }), manquants.length ? C.el('div', { class: 'pile' }, ajouts) : null] }),
        C.blocDetails(t('reglages.membres.ajouter_salarie'), [form.el]),
      ];
    },
  });
}

async function modifierMembre(e, employes, salaireActuel, aContrat, d, ctx, recharger, contrat = null) {
  const cNom = C.champ({ nom: 'nom', libelle: t('reglages.membres.nom'), requis: true, longueurMax: 60, valeur: e.nom });
  const cActif = C.champ({ nom: 'actif', libelle: t('reglages.membres.actif'), aide: t('reglages.membres.actif_aide'), type: 'select', requis: true, valeur: e.actif === false ? 'non' : 'oui', options: optionsOuiNon() });
  const cChef = C.champ({ nom: 'chefId', libelle: t('reglages.membres.chef'), aide: t('reglages.membres.chef_aide'), type: 'select', valeur: e.chefId ?? '',
    options: employes.filter((x) => x.id !== e.id).map((x) => ({ valeur: x.id, libelle: x.nom })) });
  cChef.input.firstElementChild.textContent = t('reglages.aucun');
  const cObjectif = C.champ({ nom: 'objectifMensuel', libelle: t('reglages.membres.objectif'), aide: t('reglages.membres.objectif_aide'), requis: true, inputmode: 'numeric', valeur: String(e.objectifMensuel ?? 0) });
  const cSans = C.champ({ nom: 'sansPrime', libelle: t('reglages.membres.sans_prime_label'), aide: t('reglages.membres.sans_prime_aide'), type: 'select', requis: true, valeur: e.sansPrime ? 'oui' : 'non', options: optionsOuiNon() });
  const cSalaire = C.champ({ nom: 'salaireBaseDzd', libelle: t('reglages.membres.salaire'), aide: t('reglages.membres.salaire_aide'), requis: true, inputmode: 'numeric', valeur: String(salaireActuel) });
  // Indemnités mensuelles de panier et de transport : hors CNAS, imposables à l'IRG. Vide = 0. Aucune valeur proposée :
  // elles doivent correspondre aux vrais frais (à valider par le comptable).
  const indem = (nom, v) => C.champ({ nom, libelle: t(`reglages.membres.${nom}`), aide: t('reglages.membres.indemnite_aide'), inputmode: 'numeric', valeur: v ? String(v) : '' });
  const cPanier = indem('indemnitePanierDzd', contrat?.indemnitePanierDzd);
  const cTransport = indem('indemniteTransportDzd', contrat?.indemniteTransportDzd);
  const lireIndem = (x) => (String(x ?? '').trim() === '' ? 0 : lireDzd(String(x)));
  const ok = await modaleFormulaire({
    titre: t('reglages.membres.modifier', { nom: e.nom }), champs: [cNom, cActif, cChef, cObjectif, cSans, cSalaire, cPanier, cTransport], ok: t('bouton.enregistrer'),
    valider: (v) => {
      const err = [];
      if (!/^\d{1,5}$/.test(String(v.objectifMensuel ?? ''))) err.push({ champ: 'objectifMensuel', code: 'entier_attendu' });
      if (lireDzd(String(v.salaireBaseDzd ?? '')) === null) err.push({ champ: 'salaireBaseDzd', code: 'montant_invalide' });
      for (const k of ['indemnitePanierDzd', 'indemniteTransportDzd']) if (lireIndem(v[k]) === null) err.push({ champ: k, code: 'montant_invalide' });
      return err;
    },
    enregistrer: async (v) => {
      await d.repos.employes.update(e.id, { nom: v.nom, actif: v.actif === 'oui', chefId: v.chefId ?? null, objectifMensuel: Number(v.objectifMensuel), sansPrime: v.sansPrime === 'oui' });
      const salaireBaseDzd = lireDzd(String(v.salaireBaseDzd));
      const indemnites = { indemnitePanierDzd: lireIndem(v.indemnitePanierDzd), indemniteTransportDzd: lireIndem(v.indemniteTransportDzd) };
      if (aContrat) await d.repos.contratsPaie.update(e.id, { salaireBaseDzd, ...indemnites });
      else await d.repos.contratsPaie.create({ employeId: e.id, salaireBaseDzd, ...indemnites }, { id: e.id });
    },
  });
  if (ok) { ctx.toast(t('reglages.enregistre'), 'succes'); await recharger(); }
}

// Lots 9, 10 et planning : leurs libellés sont dans organisation-textes.js.
const COLLECTIONS_LOTS = ['planningSemaines', 'planningHoraires', 'planningConges', 'planningFeries', 'problemes', 'rapportsMidi', 'passationsSoir', 'fichesJour'];
const libelleCollection = (n) => (COLLECTIONS_LOTS.includes(n) ? tl(`coll.${n}`) : t(`import.coll.${n}`));

// =============================================================================
// Sauvegarde (export JSON)
// =============================================================================
async function ecranSauvegarde(conteneur, ctx) {
  return monter(conteneur, ctx, {
    titre: t('reglages.sauvegarde.titre'), sousTitre: t('reglages.sauvegarde.sous_titre'),
    rendre: (_, d) => {
      const zone = C.el('div', { class: 'pile', id: 'sauvegarde-resultat', attrs: { role: 'status' }, aria: { live: 'polite' } });
      const b = C.bouton({
        libelle: t('reglages.sauvegarde.telecharger'), taille: 'geant', icone: 'rafraichir', plein: true, id: 'btn-sauvegarde',
        onClick: async () => {
          try {
            const tout = await d.sauvegarde.exporterTout();
            const nom = `hichem-crm-sauvegarde-${ctx.today()}.json`;
            telecharger(nom, JSON.stringify(tout, null, 1), 'application/json');
            const lignes = Object.entries(tout.collections).filter(([, l]) => l.length).map(([n, l]) => kv(libelleCollection(n), String(l.length)));
            C.vider(zone).append(C.carte({ ton: tout.nonLues.length ? 'alerte' : undefined, titre: t('reglages.sauvegarde.fait', { nom }), enfants: [liste_kv(...lignes),
              tout.nonLues.length ? C.el('p', { id: 'sauvegarde-non-lues', text: tl('sauvegarde.non_lues', { liste: tout.nonLues.map(libelleCollection).join(', ') }) }) : null] }));
          } catch (e) { ctx.toast(C.messageErreur(e), 'erreur'); }
        },
      });
      const exportCsv = (id, cle, collection, fabrique) => C.bouton({
        libelle: t(`reglages.export.${cle}`), variante: 'secondaire', plein: true, id,
        onClick: async () => {
          try {
            const lignes = await d.repos[collection].list();
            telecharger(`hichem-${cle}-${ctx.today()}.csv`, fabrique(lignes), 'text/csv');
            ctx.toast(t('reglages.export.fait', { n: lignes.length }), 'succes');
          } catch (e) { ctx.toast(C.messageErreur(e), 'erreur'); }
        },
      });
      const excel = C.carte({
        id: 'carte-export-csv', titre: t('reglages.export.titre'), sousTitre: t('reglages.export.aide'),
        enfants: [
          exportCsv('btn-export-clients', 'clients', 'clients', csvClients),
          exportCsv('btn-export-encaissements', 'encaissements', 'encaissements', csvEncaissements),
          exportCsv('btn-export-depenses', 'depenses', 'depenses', csvDepenses),
          exportCsv('btn-export-operations', 'operations', 'operations', csvOperations),
        ],
      });
      return [C.carte({ enfants: [C.el('p', { text: t('reglages.sauvegarde.texte') }), C.el('p', { class: 'texte-discret', text: t('reglages.sauvegarde.restaurer') }), b] }), zone, excel];
    },
  });
}

// =============================================================================
// Importer mes anciennes données
// =============================================================================
const COLLECTIONS_IMPORT = ['employes', 'contratsPaie', 'clients', 'offres', 'comptesPub', 'pixels', 'operations', 'encaissements', 'ventes',
  'depenses', 'achatsUsd', 'chargesFixes', 'absences', 'avancesSalaire', 'tachesPerf', 'studioReglages', 'rdvStudio', 'shootingsStudio', 'rdvStudioJours',
  'mouvementsCaisse', 'pubPaiements', 'reclamations', 'paieMois'];
const CATEGORIES_STUDIO = ['rdv', 'jours', 'shootings', 'reglages', 'versements', 'ventes'];

/** Une ligne de compteurs « lus · créés · ignorés · conflits · refusés » (import studio, D48). */
const ligneCompteurs = (k) => t('import.studio.ligne', { lus: nombre(k.lus), crees: nombre(k.crees), ignores: nombre(k.ignores), conflits: nombre(k.conflits), refuses: nombre(k.refuses) });
const detailRefuses = (k) => Object.entries(k.raisonsRefus ?? {}).map(([r, n]) => `${libelleSi(`import.raison.${r}`, r)} : ${n}`).join(' ; ');
const etatArgent = (l) => (l.ecart === 0 ? t('import.studio.argent.identique') : l.explique ? t('import.studio.argent.explique') : t('import.studio.argent.ecart'));

/** Lignes de texte du rapport studio (sans aucun nom de client) : compteurs, chevauchements, argent avant / après. */
function lignesRapportStudio(plan, cats) {
  const s = plan.rapport?.studio;
  if (!s) return [];
  const l = ['', `${t('import.rapport.studio')} — ${t('import.studio.depuis')} : ${formatDate(s.depuis)}`];
  for (const c of CATEGORIES_STUDIO) {
    const k = cats?.[c];
    if (!k) continue;
    l.push(`  - ${t(`import.studio.cat.${c}`)} : ${ligneCompteurs(k)}`);
    if (k.refuses) l.push(`      ${t('import.studio.refuses', { detail: detailRefuses(k) })}`);
    if (k.conflitsIds?.length) l.push(`      ${t('import.studio.conflits', { ids: k.conflitsIds.slice(0, 50).join(', ') })}`);
  }
  l.push(`  - ${t('import.studio.chevauchements', { n: s.chevauchements.length })}`,
    `  - ${t('import.studio.non_soldes', { n: s.terminesNonSoldes.nb, reste: formatDzd(s.terminesNonSoldes.resteDzd), dette: formatDzd(s.detteCreeeDzd) })}`,
    `  - ${t('import.studio.historique', { rdv: s.historique.rdv, sht: s.historique.shootings })}`, `  ${t('import.studio.argent')}`);
  for (const x of s.comparaison ?? []) l.push(`    - ${t(`import.studio.argent.${x.cle}`)} : ${t('import.studio.argent.ligne', { ancien: formatDzd(x.ancien), nouveau: formatDzd(x.nouveau), etat: etatArgent(x) })}`);
  l.push(`  ${t('import.studio.hors_sauvegarde')}`);
  return l;
}

const libelleSi = (cle, repli) => (aCle(cle) ? t(cle) : repli);

function groupes(liste, champ) {
  const m = new Map();
  for (const x of liste ?? []) m.set(x[champ], (m.get(x[champ]) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
}

function texteErreurImport(e) {
  const base = C.messageErreur(e);
  const detail = typeof e?.details?.message === 'string' ? e.details.message : null;
  return detail && detail !== base ? `${base} ${detail}` : base;
}

/**
 * Textes de la section « Corrections » (D49) : une ligne par correction (« client n°k » ; le nom et la note du fichier LOCAL
 * seulement si `inclureNoms`), puis exclus, totaux avant/après et effet sur les caisses. Rien n'est écrit : affichage seul.
 * @returns {{resume: string, lignes: string[], autres: string[]}|null}
 */
function textesCorrections(plan, inclureNoms, fd, fu) {
  const c = plan?.rapport?.corrections;
  if (!c) return null;
  const det = plan.detailsCorrections ?? [];
  const nb = (st) => c.lignes.filter((l) => l.statut === st).length;
  const lignes = c.lignes.map((l) => {
    const d = det[l.n - 1] ?? {};
    let corps;
    if (l.statut === 'non_appliquee') corps = t(`import.corrections.raison.${l.raison}`);
    else if (l.action === 'exclure') corps = t('import.corrections.corps_exclu', { ancien: fd(l.ancienSoldeDzd), ecart: fd(l.ecartDzd) });
    else corps = t('import.corrections.corps_solde', { ancien: fd(l.ancienSoldeDzd), impose: fd(l.soldeImposeDzd), ecart: fd(l.ecartDzd) });
    return t('import.corrections.ligne', {
      n: l.n, nom: inclureNoms && d.nom ? ` (${d.nom})` : '', action: libelleSi(`import.corrections.action.${l.action}`, l.action), corps, etat: t(`import.corrections.etat.${l.statut}`),
    }) + (inclureNoms && d.note ? t('import.corrections.note', { note: d.note }) : '');
  });
  const e = c.exclus;
  const autres = [];
  if (e.clients) autres.push(t('import.corrections.exclus', { clients: e.clients, sponsorings: e.sponsorings, paiements: e.paiements, ventes: e.ventes, studio: e.studio, reclamations: e.reclamations }));
  const ta = c.totaux.avant;
  const tp = c.totaux.apres;
  autres.push(t('import.corrections.dette', { avant: fd(ta.detteTotaleDzd), nbAvant: ta.nbClientsEnDette, apres: fd(tp.detteTotaleDzd), nbApres: tp.nbClientsEnDette }),
    t('import.corrections.avances', { avant: fd(ta.avancesTotalesDzd), apres: fd(tp.avancesTotalesDzd) }));
  const k = c.caisses;
  const ligneCaisses = (x) => `${t('caisse.liquide')} ${fd(x.liquideDzd)} · ${t('caisse.baridimob')} ${fd(x.baridimobDzd)} · ${t('caisse.usdt')} ${fu(x.usdtCents)}`;
  autres.push(t('import.corrections.caisses', { avant: ligneCaisses(k.avant), apres: ligneCaisses(k.apres) }));
  autres.push(k.ecart.liquideDzd || k.ecart.baridimobDzd || k.ecart.usdtCents
    ? t('import.corrections.caisses_effet', { effet: ligneCaisses(k.ecart) }) : t('import.corrections.caisses_aucun'));
  return { resume: t('import.corrections.resume', { ok: nb('appliquee'), conf: nb('confirmee'), non: nb('non_appliquee') }), lignes, autres };
}

/** « Effacées dans l'ancien CRM, encore ici » (import delta) : liste, puis suppression confirmée. Remplie après lecture. */
function carteRestes(plan, ctx) {
  const hote = C.el('div', { id: 'import-restes-hote' });
  const ligne = (r) => [libelleSi(`import.coll.${r.col}`, r.col), r.doc.clientNom ?? r.doc.libelle, r.doc.date ? formatDate(r.doc.date) : null,
    formatDzd(r.doc.montantDzd ?? r.doc.prixDzd ?? r.doc.totalDzd ?? 0), r.intact ? null : t('import.restes.modifiee')].filter(Boolean).join(' · ');
  const remplir = async () => {
    const { listerRestes, supprimerRestes } = await import('../data/import-restes.js');
    const restes = await listerRestes(plan);
    C.vider(hote);
    if (!restes.length) return;
    const n = restes.filter((r) => r.intact).length;
    hote.append(C.carte({ id: 'import-restes', ton: 'alerte', titre: t('import.restes.titre', { n: restes.length }), sousTitre: t('import.restes.aide'), enfants: [
      C.el('ul', { class: 'liste' }, restes.slice(0, 200).map((r) => C.el('li', { text: ligne(r) }))),
      n ? C.bouton({ libelle: t('import.restes.supprimer', { n }), variante: 'secondaire', plein: true, id: 'btn-supprimer-restes', onClick: async () => {
        if (!(await ctx.confirmer(t('import.restes.confirmer', { n }), { titre: t('import.restes.titre', { n: restes.length }), ok: t('import.restes.supprimer', { n }) }))) return;
        const res = await supprimerRestes(restes);
        await remplir();
        hote.prepend(C.el('p', { id: 'import-restes-fait', attrs: { role: 'status' }, text: t('import.restes.fait', { n: res.supprimes, refuses: res.refuses.length }) }));
      } }) : null] }));
  };
  remplir().catch((e) => { console.error(e); C.vider(hote).append(C.el('p', { class: 'champ-erreur', text: t('import.restes.erreur') })); });
  return hote;
}

/** « Non importés, à vérifier » : une ligne lisible par document (quoi, client, date, montant), pas seulement leur nombre. */
function lignesNonImportees(plan, retenus) {
  return Object.entries(retenus ?? {}).flatMap(([col, ids]) => {
    const docs = new Map((plan.collections[col] ?? []).map((d) => [d.id, d]));
    return ids.map((id) => {
      const d = docs.get(id) ?? {};
      const montant = d.montantDzd ?? d.prixDzd;
      return [libelleSi(`import.coll.${col}`, col), d.clientNom ?? d.nom, d.date ? formatDate(d.date) : null,
        Number.isFinite(montant) ? formatDzd(montant) : null].filter(Boolean).join(' · ');
    });
  });
}

/** Rapport texte (téléchargeable) : en-tête, comptes, écarts, avertissements, résultat. */
function rapportTexte(plan, resultat, ctx, catsStudio = null, inclureNoms = false) {
  const r = plan.rapport;
  const l = [];
  l.push(t('import.rapport.titre'), `${t('import.rapport.date')} : ${formatDate(ctx.today())}`, `${t('import.rapport.fichier')} : ${r.fichier}`,
    `${t('import.rapport.format')} : ${plan.format}${plan.partiel ? ` (${t('import.apercu.partiel_court')})` : ''}`, '');
  l.push(`${t('import.rapport.resultat')} : ${resultat.ok ? t('import.rapport.ok', { n: resultat.ecrits }) : t('import.rapport.echec', { erreur: texteErreurImport(resultat.erreur) })}`);
  if (resultat.ok && resultat.avertissement) l.push(`${t('import.rapport.avertissement_recalcul')}`);
  const nonImportees = resultat.ok ? lignesNonImportees(plan, resultat.retenus) : [];
  if (nonImportees.length) l.push('', `${t('import.rapport.retenus')} (${nonImportees.length})`, ...nonImportees.map((x) => `  - ${x}`));
  l.push('', t('import.rapport.a_importer'));
  for (const n of COLLECTIONS_IMPORT) { const c = plan.collections[n]?.length ?? 0; if (c) l.push(`  - ${t(`import.coll.${n}`)} : ${c}`); }
  for (const [n, liste] of Object.entries(plan.lots ?? {})) l.push(`  - ${libelleCollection(n)} : ${liste.length}`);
  if (resultat.ok && resultat.lots?.refuses.length) l.push('', tl('import.lots_refuses', { liste: resultat.lots.refuses.join(', ') }));
  l.push('', `${t('import.apercu.reste')} : ${formatDzd(r.totaux?.detteTotaleDzd ?? 0)} (${r.totaux?.nbClientsEnDette ?? 0})`,
    `${t('caisse.liquide')} : ${formatDzd(r.caisses.liquideDzd)} / ${t('caisse.baridimob')} : ${formatDzd(r.caisses.baridimobDzd)} / ${t('caisse.usdt')} : ${formatUsd(r.caisses.usdtCents)}`);
  const corrTxt = textesCorrections(plan, inclureNoms, formatDzd, formatUsd);
  if (corrTxt) l.push('', `${t('import.corrections.titre')} (${r.corrections.fichier || '—'}) : ${corrTxt.resume}`, ...corrTxt.lignes.map((x) => `  - ${x}`), ...corrTxt.autres.map((x) => `  ${x}`));
  if (r.ignores?.length) {
    l.push('', t('import.rapport.ignores', { n: r.ignores.length }));
    for (const [raison, n] of groupes(r.ignores, 'raison')) l.push(`  - ${libelleSi(`import.raison.${raison}`, raison)} : ${n}`);
    for (const x of r.ignores.slice(0, 100)) l.push(`    ${x.collection}/${x.id} : ${libelleSi(`import.raison.${x.raison}`, x.raison)}`);
  }
  if (r.avertissements?.length) {
    l.push('', t('import.rapport.avertissements', { n: r.avertissements.length }));
    for (const [code, n] of groupes(r.avertissements, 'code')) l.push(`  - ${libelleSi(`import.avert.${code}`, code)} : ${n}`);
    for (const x of r.avertissements.slice(0, 100)) l.push(`    ${x.collection}/${x.id} : ${libelleSi(`import.avert.${x.code}`, x.code)}`);
  }
  if (r.ecartsAnciens?.length) {
    l.push('', t('import.rapport.ecarts', { n: r.ecartsAnciens.length }));
    for (const x of r.ecartsAnciens.slice(0, 100)) l.push(`  - ${x.nom} : ${t('import.apercu.ecart_ligne', { affiche: formatDzd(Math.round(x.unpaid)), recalcule: formatDzd(Math.round(x.recalcule)) })}`);
  }
  if (r.doublonsClients?.length) {
    l.push('', t('import.rapport.doublons', { n: r.doublonsClients.length }));
    for (const x of r.doublonsClients.slice(0, 100)) l.push(`  - ${x.ids.join(' / ')} : ${t(`import.doublon.${x.raison}`)}`);
  }
  l.push(...lignesRapportStudio(plan, resultat.ok && resultat.categoriesStudio ? resultat.categoriesStudio : catsStudio));
  return `\uFEFF${l.join('\n')}\n`;
}

async function ecranImport(conteneur, ctx) {
  const vie = { actif: true };
  const zone = C.el('div', { class: 'pile', id: 'import-zone' });
  C.vider(conteneur).append(C.titreEcran(t('import.titre'), { sousTitre: t('import.sous_titre'), retour: '#/reglages' }), zone);
  const optionsStudio = { depuis: '2027-01-01', detteStudio: false };
  let plan = null;
  let catsStudio = null; // compteurs studio à blanc (comparés aux documents déjà présents)
  let dernier = null; // dernier résultat {ok, ecrits?, erreur?, ...}
  let corr = null; // fichier de corrections choisi (D49) : {nom, liste} ou {nom, code} si refusé — lu ici, jamais envoyé
  let inclureNoms = false; // « inclure les noms (local seulement) » dans la section Corrections

  const montrer = (...noeuds) => { if (vie.actif) C.vider(zone).append(...noeuds.flat().filter(Boolean)); };

  // ----- 1. Choix du fichier -----
  function vueChoix(erreur) {
    plan = null; dernier = null; catsStudio = null;
    const cDepuis = C.champ({ nom: 'depuis-studio', libelle: t('import.studio.depuis'), aide: t('import.studio.depuis_aide'), type: 'date', requis: true, valeur: optionsStudio.depuis });
    const cDette = C.champ({ nom: 'dette-studio', libelle: t('import.studio.dette'), aide: t('import.studio.dette_aide'), type: 'select', requis: true,
      valeur: optionsStudio.detteStudio ? 'oui' : 'non', options: optionsOuiNon() });
    const cFichier = C.champ({ nom: 'fichier', libelle: t('import.fichier'), aide: t('import.fichier_aide'), type: 'file' });
    cFichier.input.accept = '.json,application/json';
    const cCorr = C.champ({ nom: 'fichier-corrections', libelle: t('import.corrections.champ'), aide: t('import.corrections.aide'), type: 'file' });
    cCorr.input.accept = '.json,application/json';
    const etatCorr = C.el('p', { id: 'import-corrections-etat', class: 'texte-discret', attrs: { role: 'status' } });
    const afficherEtatCorr = () => {
      etatCorr.textContent = !corr ? '' : corr.liste
        ? t('import.corrections.charge', { n: corr.liste.length, nom: corr.nom })
        : t('import.corrections.erreur', { raison: libelleSi(`import.corrections.err.${corr.code}`, corr.code) });
      etatCorr.classList.toggle('champ-erreur', !!corr && !corr.liste);
    };
    afficherEtatCorr();
    cCorr.input.addEventListener('change', async () => {
      const f = cCorr.input.files?.[0];
      if (!f) { corr = null; afficherEtatCorr(); return; }
      const { lireCorrections, TAILLE_MAX_CORRECTIONS } = await import('../import/corrections.js');
      if (f.size > TAILLE_MAX_CORRECTIONS) { corr = { nom: f.name, code: 'trop_gros' }; afficherEtatCorr(); return; }
      const lu = lireCorrections(await f.text());
      corr = lu.ok ? { nom: f.name, liste: lu.corrections } : { nom: f.name, code: lu.code };
      afficherEtatCorr();
    });
    cFichier.input.addEventListener('change', async () => {
      const f = cFichier.input.files?.[0];
      if (!f) return;
      const jour = cDepuis.lire();
      if (estJour(jour)) optionsStudio.depuis = jour;
      optionsStudio.detteStudio = cDette.lire() === 'oui';
      await lireFichier(f);
    });
    montrer(
      erreur ? C.carte({ id: 'import-erreur', ton: 'danger', titre: t('import.lecture_erreur'), enfants: [
        C.el('p', { id: 'import-erreur-texte', text: erreur }), C.el('p', { class: 'texte-discret', text: t('import.rien_importe') })] }) : null,
      C.carte({ id: 'import-choix', titre: t('import.etape1'), enfants: [
        C.el('p', { text: t('import.intro') }),
        C.el('ul', { class: 'liste' }, ['import.intro_1', 'import.intro_2', 'import.intro_3'].map((k) => C.el('li', { text: t(k) }))),
        C.el('h3', { text: t('import.studio.options') }), cDepuis.el, cDette.el,
        cCorr.el, etatCorr,
        cFichier.el] }));
  }

  async function lireFichier(fichier) {
    montrer(C.chargement(t('import.lecture')));
    try {
      const [{ essayerImport, TAILLE_MAX }, d] = await Promise.all([import('../import/index.js'), donnees()]);
      if (fichier.size > TAILLE_MAX) { vueChoix(t('import.trop_gros')); return; }
      const texte = await fichier.text();
      let existant = false;
      try { existant = (await d.repos.imports.list({ where: [['etat', '==', 'termine']], limit: 1 })).length > 0; } catch { existant = false; }
      if (corr && !corr.liste) { vueChoix(t('import.corrections.erreur', { raison: libelleSi(`import.corrections.err.${corr.code}`, corr.code) })); return; }
      const res = essayerImport(texte, { nomFichier: fichier.name, now: ctx.now(), uid: ctx.session.uid, importExistant: existant,
        depuis: optionsStudio.depuis, detteStudio: optionsStudio.detteStudio,
        corrections: corr?.liste ?? null, nomFichierCorrections: corr?.nom ?? '' });
      if (!res.ok) {
        const e = { code: res.erreur.code, details: { message: res.erreur.message } };
        vueChoix(texteErreurImport(e));
        return;
      }
      plan = res.plan;
      // Studio : compteurs « à blanc » face aux documents déjà présents (lecture seule, aucun écrasement ensuite).
      catsStudio = null;
      if (plan.rapport.studio) {
        try {
          const [{ lireExistantsReels }, { evaluerStudio }] = await Promise.all([import('../import/ecrire.js'), import('../import/studio.js')]);
          catsStudio = evaluerStudio(plan, await lireExistantsReels(plan)).categories;
        } catch (e) { console.error(e); catsStudio = null; }
      }
      vueApercu();
    } catch (e) {
      console.error(e);
      vueChoix(texteErreurImport(e));
    }
  }

  /** Carte « Studio » de l'aperçu : compteurs par catégorie, chevauchements, argent ancien / nouveau. */
  function carteStudioApercu() {
    const s = plan.rapport.studio;
    if (!s) return null;
    const lignes = [];
    for (const c of CATEGORIES_STUDIO) {
      const k = catsStudio?.[c];
      if (!k) continue;
      lignes.push(kv(t(`import.studio.cat.${c}`), ligneCompteurs(k), `import-studio-${c}`));
      if (k.refuses) lignes.push(kv('', t('import.studio.refuses', { detail: detailRefuses(k) }), `import-studio-${c}-refuses`));
      if (k.conflitsIds?.length) lignes.push(kv('', t('import.studio.conflits', { ids: k.conflitsIds.slice(0, 5).join(', ') }), `import-studio-${c}-conflits`));
    }
    const argent = (s.comparaison ?? []).map((x) => kv(t(`import.studio.argent.${x.cle}`),
      t('import.studio.argent.ligne', { ancien: formatDzd(x.ancien), nouveau: formatDzd(x.nouveau), etat: etatArgent(x) }), `import-studio-argent-${x.cle}`));
    return C.carte({ id: 'import-studio', titre: t('import.studio.carte'), sousTitre: t('import.studio.carte_aide'), enfants: [
      liste_kv(...lignes),
      s.chevauchements.length ? C.el('p', { class: 'champ-erreur', id: 'import-studio-chevauchements', text: t('import.studio.chevauchements', { n: s.chevauchements.length }) }) : null,
      C.el('p', { id: 'import-studio-non-soldes', text: t('import.studio.non_soldes', { n: s.terminesNonSoldes.nb, reste: formatDzd(s.terminesNonSoldes.resteDzd), dette: formatDzd(s.detteCreeeDzd) }) }),
      C.el('p', { class: 'texte-discret', id: 'import-studio-historique', text: t('import.studio.historique', { rdv: s.historique.rdv, sht: s.historique.shootings }) }),
      C.el('h3', { text: t('import.studio.argent') }), liste_kv(...argent),
      C.el('p', { class: 'texte-discret', text: t('import.studio.hors_sauvegarde') })] });
  }

  /** Carte « Corrections par client » (D49) : lignes masquées par défaut, case « inclure les noms (local seulement) ». */
  function carteCorrections() {
    if (!plan.rapport.corrections) return null;
    const liste = C.el('ul', { class: 'liste', id: 'import-corrections-lignes' });
    const resume = C.el('p', { id: 'import-corrections-resume', class: 'texte-discret' });
    const autres = C.el('ul', { class: 'liste', id: 'import-corrections-totaux' });
    const remplir = () => {
      const x = textesCorrections(plan, inclureNoms, (n) => C.isoler(formatDzd(n)), (n) => C.isoler(formatUsd(n)));
      resume.textContent = x.resume;
      C.vider(liste).append(...x.lignes.map((tx) => C.el('li', { text: tx })));
      C.vider(autres).append(...x.autres.map((tx) => C.el('li', { text: tx })));
    };
    const cNoms = C.champ({ nom: 'noms-corrections', libelle: t('import.corrections.noms'), aide: t('import.corrections.noms_aide'), type: 'select', requis: true,
      valeur: inclureNoms ? 'oui' : 'non', options: optionsOuiNon() });
    cNoms.input.addEventListener('change', () => { inclureNoms = cNoms.lire() === 'oui'; remplir(); });
    remplir();
    return C.carte({ id: 'import-corrections', titre: t('import.corrections.titre'), sousTitre: t('import.corrections.aide_apercu'),
      enfants: [resume, liste, autres, cNoms.el] });
  }

  // ----- 2. Aperçu -----
  function vueApercu() {
    const r = plan.rapport;
    const cCaisses = C.champ({ nom: 'remplacer', libelle: t('import.caisses.remplacer'), aide: t('import.caisses.remplacer_aide'), type: 'select', requis: true,
      valeur: plan.remplacerCaissesParDefaut ? 'oui' : 'non', options: optionsOuiNon() });
    const clients = new Map((plan.collections.clients ?? []).map((c) => [c.id, c.nom]));
    const comptes = COLLECTIONS_IMPORT.filter((n) => plan.collections[n]?.length)
      .map((n) => kv(t(`import.coll.${n}`), nombre(plan.collections[n].length), `import-n-${n}`));
    const ignores = groupes(r.ignores, 'raison');
    const avert = groupes(r.avertissements, 'code');
    const ecarts = (r.ecartsAnciens ?? []);
    const doublons = (r.doublonsClients ?? []);
    const comptesLots = Object.entries(plan.lots ?? {}).map(([n, l]) => kv(libelleCollection(n), nombre(l.length), `import-n-${n}`));
    const nonRepris = Object.entries(r.nonRepris ?? {}).filter(([k, n]) => k !== 'clientRequests' && n > 0);
    montrer(
      C.carte({ id: 'import-fichier-carte', titre: t('import.apercu.titre'), sousTitre: t('import.apercu.sous_titre'), enfants: [
        liste_kv(kv(t('import.rapport.fichier'), r.fichier, 'import-nom'), kv(t('import.rapport.format'), `${plan.format} — ${t(`import.format.${plan.format}`)}`, 'import-format')),
        plan.partiel ? C.el('p', { class: 'champ-erreur', id: 'import-partiel', text: t('import.apercu.partiel') }) : null] }),
      C.carte({ id: 'import-comptes', titre: t('import.apercu.comptes'), enfants: [liste_kv(...comptes, ...comptesLots)] }),
      C.carte({ id: 'import-totaux', titre: t('import.apercu.totaux'), enfants: [liste_kv(
        kv(t('import.apercu.reste'), `${dzd(r.totaux?.detteTotaleDzd ?? 0)} (${t('import.apercu.clients_dette', { n: r.totaux?.nbClientsEnDette ?? 0 })})`, 'import-reste'),
        r.totaux?.avancesTotalesDzd ? kv(t('import.apercu.avances'), dzd(r.totaux.avancesTotalesDzd)) : null,
        kv(t('caisse.liquide'), dzd(r.caisses.liquideDzd)), kv(t('caisse.baridimob'), dzd(r.caisses.baridimobDzd)), kv(t('caisse.usdt'), C.isoler(formatUsd(r.caisses.usdtCents))))] }),
      carteCorrections(),
      carteStudioApercu(),
      ecarts.length ? C.carte({ id: 'import-ecarts', ton: 'alerte', titre: t('import.apercu.ecarts', { n: ecarts.length }), sousTitre: t('import.apercu.ecarts_aide'),
        enfants: [C.liste(ecarts.slice(0, 10).map((x) => C.ligneCliquable({ titre: x.nom, detail: t('import.apercu.ecart_ligne', { affiche: dzd(Math.round(x.unpaid)), recalcule: dzd(Math.round(x.recalcule)) }) })))] }) : null,
      doublons.length ? C.carte({ id: 'import-doublons', ton: 'alerte', titre: t('import.apercu.doublons', { n: doublons.length }), sousTitre: t('import.apercu.doublons_aide'),
        enfants: [C.liste(doublons.slice(0, 10).map((x) => C.ligneCliquable({ titre: x.ids.map((i) => clients.get(i) ?? i).join(' / '), detail: t(`import.doublon.${x.raison}`) })))] }) : null,
      avert.length ? C.blocDetails(t('import.apercu.avertissements', { n: r.avertissements.length }), [liste_kv(...avert.map(([code, n]) => kv(libelleSi(`import.avert.${code}`, code), String(n))))]) : null,
      ignores.length ? C.blocDetails(t('import.apercu.ignores', { n: r.ignores.length }), [liste_kv(...ignores.map(([raison, n]) => kv(libelleSi(`import.raison.${raison}`, raison), String(n))))]) : null,
      nonRepris.length ? C.blocDetails(t('import.apercu.non_repris'), [C.el('p', { class: 'texte-discret', text: t('import.apercu.non_repris_aide') }),
        liste_kv(...nonRepris.map(([k, n]) => kv(libelleSi(`import.non_repris.${k}`, k), String(n))))]) : null,
      C.carte({ id: 'import-options', enfants: [cCaisses.el] }),
      C.bouton({ libelle: t('import.importer'), taille: 'geant', plein: true, id: 'btn-importer', icone: 'check',
        onClick: async () => {
          const n = [...Object.values(plan.collections), ...Object.values(plan.lots ?? {})].reduce((s, l) => s + l.length, 0);
          if (!(await ctx.confirmer(t('import.confirmer', { n: nombre(n) }), { titre: t('import.importer'), ok: t('import.importer') }))) return;
          await ecrire(cCaisses.lire() === 'oui');
        } }),
      C.bouton({ libelle: t('bouton.annuler'), variante: 'discret', plein: true, id: 'btn-annuler-import', onClick: () => vueChoix() }));
  }

  // ----- 3. Écriture -----
  async function ecrire(remplacerCaisses) {
    const barre = C.el('progress', { id: 'import-progression', max: 1, value: 0, aria: { label: t('import.progression') } });
    barre.style.width = '100%';
    const texte = C.el('p', { id: 'import-progression-texte', text: t('import.ecriture_debut'), attrs: { role: 'status' } });
    montrer(C.carte({ id: 'import-ecriture', titre: t('import.ecriture'), enfants: [C.el('p', { class: 'texte-discret', text: t('import.ecriture_aide') }), barre, texte] }));
    try {
      const { ecrireImport } = await import('../import/ecrire.js');
      const res = await ecrireImport(plan, {
        remplacerCaisses,
        onProgression: (fait, total) => { barre.max = total; barre.value = fait; texte.textContent = t('import.progression_texte', { fait: nombre(fait), total: nombre(total) }); },
      });
      dernier = { ok: true, ecrits: res.ecrits, avertissement: res.avertissement, recalcul: res.recalcul, laisses: res.laisses, retenus: res.retenus, lots: res.lots, remplacerCaisses, categoriesStudio: res.categoriesStudio };
      if (res.categoriesStudio) catsStudio = res.categoriesStudio;
    } catch (e) {
      dernier = { ok: false, erreur: e, remplacerCaisses };
    }
    try { ctx.reglages = (await ctx.rafraichirReglages()) ?? ctx.reglages; } catch { /* l'écran suivant relira */ }
    vueRapport();
  }

  // ----- 4. Rapport -----
  function vueRapport() {
    const res = dernier;
    const telechargerRapport = () => telecharger(`rapport-import-${ctx.today()}.txt`, rapportTexte(plan, res, ctx, catsStudio, inclureNoms), 'text/plain');
    const relancer = C.bouton({ libelle: t('import.relancer'), variante: 'secondaire', plein: true, id: 'btn-relancer-import',
      onClick: () => ecrire(res.ok ? false : res.remplacerCaisses) });
    if (res.ok) {
      const recalcul = res.recalcul && typeof res.recalcul.corriges === 'number' ? res.recalcul.corriges : null;
      const nonImportees = lignesNonImportees(plan, res.retenus);
      montrer(
        C.carte({ id: 'import-succes', ton: undefined, titre: t('import.succes'), enfants: [
          C.el('p', { id: 'import-succes-texte', text: t('import.succes_texte', { n: nombre(res.ecrits) }) }),
          res.lots?.refuses.length ? C.el('p', { class: 'champ-erreur', id: 'import-lots-refuses', text: tl('import.lots_refuses', { liste: res.lots.refuses.join(', ') }) }) : null,
          liste_kv(kv(t('import.rapport.ecrits'), nombre(res.ecrits), 'import-ecrits'), recalcul === null ? null : kv(t('import.rapport.soldes_corriges'), String(recalcul)),
            res.laisses?.conserves ? kv(t('import.rapport.conserves'), nombre(res.laisses.conserves), 'import-conserves') : null,
            res.laisses?.retenus ? kv(t('import.rapport.retenus'), nombre(res.laisses.retenus), 'import-retenus') : null),
          res.avertissement ? C.el('p', { class: 'champ-erreur', id: 'import-avertissement', text: t('import.rapport.avertissement_recalcul') }) : null] }),
        nonImportees.length ? C.carte({ id: 'import-non-importes', ton: 'alerte', titre: t('import.rapport.retenus'), enfants: [
          C.el('ul', { class: 'liste' }, nonImportees.slice(0, 200).map((x) => C.el('li', { text: x })))] }) : null,
        carteRestes(plan, ctx),
        carteCorrections(),
        carteStudioApercu(),
        C.lienBouton({ libelle: t('import.controler'), lien: '#/reglages/controle', plein: true, id: 'lien-controle' }),
        C.bouton({ libelle: t('import.telecharger_rapport'), variante: 'secondaire', plein: true, id: 'btn-rapport', onClick: telechargerRapport }),
        relancer,
        C.lienBouton({ libelle: t('import.terminer'), lien: '#/reglages', variante: 'discret', plein: true, id: 'lien-terminer' }),
        C.el('p', { class: 'texte-discret', text: t('import.relancer_aide') }));
    } else {
      montrer(
        C.carte({ id: 'import-echec', ton: 'danger', titre: t('import.echec'), enfants: [
          C.el('p', { id: 'import-echec-texte', text: texteErreurImport(res.erreur) }),
          C.el('p', { text: t('import.echec_aide') })] }),
        C.bouton({ libelle: t('import.telecharger_erreurs'), variante: 'secondaire', plein: true, id: 'btn-rapport', onClick: telechargerRapport }),
        relancer,
        C.bouton({ libelle: t('import.autre_fichier'), variante: 'discret', plein: true, id: 'btn-autre-fichier', onClick: () => vueChoix() }));
    }
  }

  vueChoix();
  return () => { vie.actif = false; };
}

// =============================================================================
// Contrôle d'intégrité
// =============================================================================
async function ecranControle(conteneur, ctx) {
  return monter(conteneur, ctx, {
    titre: t('reglages.controle.titre'), sousTitre: t('reglages.controle.sous_titre'),
    actions: (recharger) => [C.bouton({ libelle: t('reglages.controle.relancer'), variante: 'discret', icone: 'rafraichir', id: 'btn-relancer-controle', onClick: recharger })],
    charger: async (d) => {
      const [clients, operations, ventes, encaissements, caisses, ouverts, remboursements] = await Promise.all([
        d.repos.clients.list(), d.repos.operations.list(), d.repos.ventes.list(), d.repos.encaissements.list(), d.chargements.chargerCaisses(ctx.reglages),
        d.chargements.chargerLignesOuvertes(), d.repos.remboursements.list(),
      ]);
      return { clients, operations, ventes, encaissements, caisses, lignesOuvertes: ouverts.lignesOuvertes, remboursements };
    },
    rendre: ({ clients, operations, ventes, encaissements, caisses, lignesOuvertes, remboursements }, d, recharger) => {
      // Même formule que metier.recalculerSoldesClients : lignes des sponsors ouverts non clôturés comprises (D20),
      // et avances rendues (D51).
      const soldes = soldesClients(clients, operations, ventes, encaissements, lignesOuvertes, remboursements);
      const ecarts = ecartsSoldes(clients, soldes);
      const noms = new Map(clients.map((c) => [c.id, c.nom]));
      const inconnus = operations.filter((o) => o.executePar === 'inconnu').length;
      const lignesC = lignesCaisse(caisses, { depuis: ctx.reglages.caisses.depuis });
      const sc = soldesCaisses(ouvertureDepuisReglages(ctx.reglages.caisses), lignesC);
      const negatives = alertesCaisses(sc);
      const cartes = [];
      // 1. Soldes des clients
      cartes.push(C.carte({
        id: 'controle-soldes', titre: t('reglages.controle.soldes'), ton: ecarts.length ? 'alerte' : undefined,
        enfants: ecarts.length ? [
          C.el('p', { id: 'controle-soldes-etat' }, C.badge(t('reglages.controle.soldes_ecarts', { n: ecarts.length }), 'alerte')),
          C.el('p', { class: 'texte-discret', text: t('reglages.controle.soldes_aide') }),
          C.liste(ecarts.slice(0, 50).map((x) => C.ligneCliquable({
            id: `ecart-${x.clientId}`, titre: noms.get(x.clientId) ?? x.clientId, lien: `#/clients/${encodeURIComponent(x.clientId)}`, ton: 'alerte',
            detail: t('reglages.controle.ecart_ligne', { stocke: dzd(x.stocke), recalcule: dzd(x.recalcule), ecart: dzd(x.ecart) }),
          }))),
          ecarts.length > 50 ? C.el('p', { class: 'texte-discret', text: t('reglages.controle.et_autres', { n: ecarts.length - 50 }) }) : null,
          C.bouton({ libelle: t('reglages.controle.reparer'), taille: 'geant', plein: true, id: 'btn-reparer', icone: 'check',
            onClick: async () => {
              if (!(await ctx.confirmer(t('reglages.controle.reparer_confirmer', { n: ecarts.length }), { ok: t('reglages.controle.reparer') }))) return;
              try {
                const r = await d.metier.recalculerSoldesClients();
                ctx.toast(t('reglages.controle.repare', { n: r.corriges }), 'succes');
                await recharger();
              } catch (e) { ctx.toast(C.messageErreur(e), 'erreur'); }
            } })]
          : [C.el('p', { id: 'controle-soldes-etat' }, C.badge(t('reglages.controle.soldes_ok', { n: clients.length }), 'bon'))],
      }));
      // 2. Exécutants inconnus
      cartes.push(C.carte({
        id: 'controle-inconnus', titre: t('reglages.controle.inconnus'),
        enfants: [C.el('p', { id: 'controle-inconnus-etat' }, C.badge(inconnus ? t('reglages.controle.inconnus_n', { n: inconnus }) : t('reglages.controle.inconnus_ok'), inconnus ? 'info' : 'bon')),
          inconnus ? C.el('p', { class: 'texte-discret', text: t('reglages.controle.inconnus_aide') }) : null],
      }));
      // 3. Caisses
      cartes.push(C.carte({
        id: 'controle-caisses', titre: t('reglages.controle.caisses'), ton: negatives.length ? 'alerte' : undefined,
        enfants: negatives.length
          ? [C.el('p', { id: 'controle-caisses-etat' }, C.badge(t('reglages.controle.caisses_negatives', { n: negatives.length }), 'alerte')),
            liste_kv(...negatives.map((a) => kv(t(`caisse.${a.caisse}`), a.caisse === 'usdt' ? C.isoler(formatUsd(sc.usdt)) : dzd(sc[a.caisse])))),
            C.el('p', { class: 'texte-discret', text: t('reglages.controle.caisses_aide') })]
          : [C.el('p', { id: 'controle-caisses-etat' }, C.badge(t('reglages.controle.caisses_ok'), 'bon'))],
      }));
      return cartes;
    },
  });
}
