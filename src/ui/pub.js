// =============================================================================
// src/ui/pub.js — Écran 4 « Pub » : comptes pub, solde à payer, seuil, alerte, pixels.
//
// - Une carte par compte : solde à payer en gros, seuil, barre de progression, état
//   (ok / proche = alerte dès 80 % / à payer = 100 % ou plus / seuil absent), « J'ai payé »,
//   « Mettre à jour le solde ». L'admin ajoute, modifie et désactive les comptes.
// - Alerte en tête : comptes à 80 % ou plus (core/ad-accounts.comptesEnAlerte, seuil des réglages).
// - Pixels : liste avec copie, ajout d'un pixel, coller une liste (core/ad-accounts.lirePixels).
// - « Détails » replié : derniers paiements de factures pub.
// Rôles : l'équipe met à jour les soldes, trace les paiements et gère les pixels ; l'admin crée/modifie
// les comptes (docs §4.2). Le paiement d'une facture pub n'a aucun effet sur les caisses (§3.13).
//
// Données : src/data/chargements.chargerPub ; écritures : src/data/metier (majSoldePub, payerComptePub).
// Exceptions documentées (pas de fonction dédiée dans metier.js, aucun mouvement d'argent) :
// comptes pub (création/modification/désactivation) et pixels passent par src/data/repo.js.
// Textes : src/i18n/fr.pub.js / ar.pub.js (clés « pub. »).
// =============================================================================
import * as C from './composants.js';
import { t, formatDate, formatHeure } from '../i18n/index.js';
import { formatUsd, lireUsdCents } from '../core/money.js';
import { MAX_USD_CENTS } from '../core/constants.js';
import { etatCompte, ratioSeuil, pourcentAffiche, comptesEnAlerte, lirePixels } from '../core/ad-accounts.js';
import { estJour, jourDe } from '../core/dates.js';
import { nouvelId } from '../core/ids.js';
import { feter } from './fete.js';

const iso = C.isoler;
const vide = (v) => v === null || v === undefined || String(v).trim() === '';
const PLATEFORMES = ['meta', 'tiktok'];
const libPlateforme = (p) => (PLATEFORMES.includes(p) ? t(`pub.plateforme.${p}`) : (p || t('pub.plateforme.autre')));
const optionsPlateformes = () => PLATEFORMES.map((p) => ({ valeur: p, libelle: libPlateforme(p) }));
const RE_PIXEL = /^[A-Za-z0-9]{8,32}$/;

/** Montant en dollars saisi (centimes). `zero` : 0 accepté (solde dû nul). */
function lectureUsd(txt, { zero = false } = {}) {
  if (vide(txt)) return { code: 'requis' };
  const s = String(txt).trim();
  const v = lireUsdCents(s);
  if (v === null) return { code: /^-/.test(s) ? (zero ? 'montant_invalide' : 'positif_attendu') : 'montant_invalide' };
  if (v === 0 && !zero) return { code: 'positif_attendu' };
  if (v > MAX_USD_CENTS) return { code: 'trop_grand' };
  return { v };
}

function pousser(erreurs, champ, r) {
  if (r.code) erreurs.push({ champ, code: r.code });
  return r.v;
}

const champUsd = (nom, libelle, o = {}) => C.champ({
  nom, libelle, inputmode: 'decimal', autocomplete: 'off', requis: !!o.requis, aide: o.aide, placeholder: o.placeholder, valeur: o.valeur ?? '',
});

/** Bouton + zone repliable. */
function panneau({ libelle, id, enfants, variante = 'secondaire', icone = null, geant = false }) {
  const zone = C.el('div', { class: 'pile', hidden: true, id: id ? `${id}-zone` : null }, enfants);
  const b = C.bouton({ libelle, icone, variante, taille: geant ? 'geant' : 'normal', plein: true, id,
    onClick: () => {
      zone.hidden = !zone.hidden;
      if (!zone.hidden) zone.querySelector('input:not([type="hidden"]), select, textarea')?.focus();
    } });
  return { el: C.el('div', { class: 'pile' }, b, zone), fermer: () => { zone.hidden = true; } };
}

// -----------------------------------------------------------------------------
// Écran
// -----------------------------------------------------------------------------
export async function afficher(conteneur, ctx) {
  let actif = true;
  let modules = null;
  const entete = (recharger) => C.titreEcran(t('menu.pub'), {
    sousTitre: t('pub.question'),
    actions: [C.bouton({ libelle: t('bouton.actualiser'), variante: 'discret', icone: 'rafraichir', onClick: recharger, id: 'btn-actualiser' })],
  });

  const charger = async () => {
    if (!actif) return;
    C.actualiser(conteneur, () => [entete(charger), C.chargement()]);
    try {
      if (!modules) {
        const [chargements, metier, repo] = await Promise.all([import('../data/chargements.js'), import('../data/metier.js'), import('../data/repo.js')]);
        modules = { chargerPub: chargements.chargerPub, metier, repos: repo.repos };
      }
      const d = await modules.chargerPub();
      if (!actif) return;
      const R = { ctx, admin: !!ctx.estAdmin, d, m: modules.metier, repos: modules.repos, recharger: charger,
        seuil: ctx.reglages?.seuilAlertePub ?? 0.8 };
      C.vider(conteneur).append(...[
        entete(charger),
        carteAlertes(R),
        sectionComptes(R),
        R.admin ? carteAjoutCompte(R) : null,
        cartePixels(R),
        detailsPaiements(R),
      ].filter(Boolean));
    } catch (e) {
      if (!actif) return;
      C.vider(conteneur).append(entete(charger), C.erreurLisible(e, { reessayer: charger }));
    }
  };
  await charger();
  return () => { actif = false; };
}

export const rendre = afficher;

// -----------------------------------------------------------------------------
// Alertes (≥ 80 %)
// -----------------------------------------------------------------------------
function carteAlertes(R) {
  const alertes = comptesEnAlerte(R.d.comptesPub ?? [], R.seuil);
  if (!alertes.length) return null;
  const critique = alertes.some((a) => a.etat === 'a_payer');
  return C.carte({
    id: 'pub-alertes', titre: t('pub.alertes.titre', { n: alertes.length }), ton: critique ? 'danger' : 'alerte',
    enfants: [C.liste(alertes.map((a) => C.ligneCliquable({
      id: `alerte-${a.compte.id}`,
      titre: t(a.etat === 'a_payer' ? 'pub.alertes.a_payer' : 'pub.alertes.proche', { nom: a.compte.nom, pct: pourcentAffiche(a.ratio) }),
      detail: t('pub.alertes.detail', { du: iso(formatUsd(a.compte.soldeDuUsdCents)), seuil: iso(formatUsd(a.compte.seuilUsdCents)) }),
      ton: a.etat === 'a_payer' ? 'danger' : 'alerte',
      badge: C.badge(`${pourcentAffiche(a.ratio)} %`, a.etat === 'a_payer' ? 'danger' : 'alerte'),
    })), { etiquette: t('pub.alertes.titre', { n: alertes.length }) })],
  });
}

// -----------------------------------------------------------------------------
// Comptes
// -----------------------------------------------------------------------------
function sectionComptes(R) {
  const comptes = (R.d.comptesPub ?? []).slice().sort((a, b) => (b.actif === true) - (a.actif === true)
    || (ratioSeuil(b) ?? -1) - (ratioSeuil(a) ?? -1) || String(a.nom ?? '').localeCompare(String(b.nom ?? '')));
  return C.el('section', { class: 'pile', id: 'pub-comptes', aria: { label: t('pub.comptes.titre') } },
    C.el('h2', { class: 'carte-titre', text: t('pub.comptes.titre') }),
    comptes.length ? comptes.map((c) => carteCompte(R, c))
      : C.etatVide({ titre: t('pub.comptes.vide'), texte: R.admin ? t('pub.comptes.vide_admin') : t('pub.comptes.vide_equipe'), icone: 'pub' }));
}

const TONS = { ok: 'bon', proche: 'alerte', a_payer: 'danger', seuil_absent: 'info' };
const COULEURS = { ok: 'var(--bon)', proche: 'var(--accent)', a_payer: 'var(--danger)', seuil_absent: 'var(--bord-fort)' };

function carteCompte(R, c) {
  const etat = c.actif === true ? etatCompte(c, R.seuil) : 'inactif';
  const ratio = ratioSeuil(c);
  const pct = ratio === null ? null : pourcentAffiche(ratio);
  const tonEtat = TONS[etat] ?? 'neutre';
  const aucunSolde = !Number.isFinite(c.soldeDuUsdCents);
  const seuilOk = Number.isFinite(c.seuilUsdCents) && c.seuilUsdCents > 0;

  const message = {
    ok: t('pub.etat.ok'),
    proche: t('pub.etat.proche', { pct }),
    a_payer: t('pub.etat.a_payer', { pct }),
    seuil_absent: t('pub.etat.seuil_absent'),
    inactif: t('pub.etat.inactif'),
  }[etat];

  const jauge = pct === null ? null : C.el('div', { class: 'pile', attrs: { style: 'gap:4px' } },
    C.el('progress', { class: 'pub-jauge', max: 100, value: Math.min(100, pct), id: `jauge-${c.id}`,
      aria: { label: t('pub.jauge', { nom: c.nom, pct }) }, attrs: { style: `width:100%;height:18px;accent-color:${COULEURS[etat] ?? COULEURS.ok}` } }),
    C.el('span', { class: 'texte-discret', text: t('pub.jauge_texte', { pct }) }));

  const maj = Number.isFinite(c.soldeMisAJourLe)
    ? t('pub.solde_maj', { date: formatDate(jourDe(c.soldeMisAJourLe)), heure: formatHeure(c.soldeMisAJourLe) }) : t('pub.solde_jamais');

  const formPaiement = formulairePaiement(R, c);
  const formSolde = formulaireSolde(R, c);
  const panPaiement = panneau({ libelle: t('pub.payer.bouton'), id: `btn-payer-${c.id}`, enfants: [formPaiement.el],
    variante: etat === 'a_payer' || etat === 'proche' ? 'principal' : 'secondaire' });
  const panSolde = panneau({ libelle: t('pub.solde.bouton'), id: `btn-solde-${c.id}`, enfants: [formSolde.el] });
  formPaiement.lierPanneau(panPaiement);
  formSolde.lierPanneau(panSolde);

  const enfants = [
    C.grosChiffre({ id: `du-${c.id}`, libelle: t('pub.du'), valeur: aucunSolde ? t('pub.du_inconnu') : formatUsd(c.soldeDuUsdCents), large: true, ton: tonEtat === 'info' ? 'neutre' : tonEtat,
      detail: seuilOk ? t('pub.seuil', { seuil: iso(formatUsd(c.seuilUsdCents)) }) : t('pub.seuil_absent') }),
    jauge,
    C.el('p', { class: ['etat-msg'], id: `etat-${c.id}`, attrs: { role: etat === 'a_payer' || etat === 'proche' ? 'alert' : null }, text: message }),
    C.el('p', { class: 'texte-discret', text: maj }),
    panPaiement.el,
    panSolde.el,
  ];
  if (R.admin) enfants.push(adminCompte(R, c));
  const carte = C.carte({
    id: `compte-${c.id}`, titre: c.nom, sousTitre: [libPlateforme(c.plateforme), c.idExterne || null].filter(Boolean).join(' · '),
    ton: etat === 'a_payer' ? 'danger' : (etat === 'proche' ? 'alerte' : undefined), enfants,
  });
  carte.dataset.etat = etat;
  carte.dataset.pct = pct === null ? '' : String(pct);
  const entete = carte.querySelector('.carte-titre');
  if (entete && etat !== 'ok') entete.append(' ', C.badge(t(`pub.badge.${etat}`), tonEtat === 'info' ? 'info' : tonEtat));
  return carte;
}

function formulairePaiement(R, c) {
  const { ctx, m } = R;
  const idDoc = nouvelId('pp');
  const cUsd = champUsd('usd', t('pub.payer.montant'), { requis: true, placeholder: '85',
    valeur: Number.isFinite(c.soldeDuUsdCents) && c.soldeDuUsdCents > 0 ? (c.soldeDuUsdCents / 100).toFixed(2) : '' });
  const cDate = C.champ({ nom: 'date', libelle: t('pub.payer.date'), type: 'date', requis: true, valeur: ctx.today(), max: ctx.today() });
  const cNote = C.champ({ nom: 'note', libelle: t('pub.payer.note'), longueurMax: 300 });
  let lu = null;
  let pan = null;
  const f = C.formulaire({
    id: `form-payer-${c.id}`,
    champs: [cUsd, cDate, cNote],
    libelleEnvoyer: t('pub.payer.enregistrer'),
    annuler: () => pan?.fermer(),
    valider: (v) => {
      const e = [];
      const usd = pousser(e, 'usd', lectureUsd(v.usd));
      if (vide(v.date)) e.push({ champ: 'date', code: 'requis' });
      else if (!estJour(v.date)) e.push({ champ: 'date', code: 'date_invalide' });
      else if (v.date > ctx.today()) e.push({ champ: 'date', code: 'date_future' });
      lu = { usd };
      return e;
    },
    onEnvoyer: async (v) => {
      if (Number.isFinite(c.soldeDuUsdCents) && lu.usd > c.soldeDuUsdCents) {
        const ok = await ctx.confirmer(t('pub.payer.trop', { montant: iso(formatUsd(lu.usd)), du: iso(formatUsd(c.soldeDuUsdCents)) }),
          { titre: t('pub.payer.bouton'), ok: t('pub.payer.enregistrer') });
        if (!ok) return;
      }
      await m.payerComptePub(c.id, { id: idDoc, date: v.date, usdCents: lu.usd, note: v.note ?? '' });
      ctx.toast(t('pub.payer.ok', { nom: c.nom }), 'succes');
      feter(ctx, { type: 'tache', cle: `pub:${idDoc}` });
      await R.recharger();
    },
  });
  return { el: f.el, lierPanneau: (p) => { pan = p; } };
}

function formulaireSolde(R, c) {
  const { ctx, m } = R;
  const cUsd = champUsd('solde', t('pub.solde.montant'), { requis: true, aide: t('pub.solde.aide'), placeholder: '85',
    valeur: Number.isFinite(c.soldeDuUsdCents) ? (c.soldeDuUsdCents / 100).toFixed(2) : '' });
  let lu = null;
  let pan = null;
  const f = C.formulaire({
    id: `form-solde-${c.id}`,
    champs: [cUsd],
    libelleEnvoyer: t('pub.solde.enregistrer'),
    annuler: () => pan?.fermer(),
    valider: (v) => {
      const e = [];
      lu = { solde: pousser(e, 'solde', lectureUsd(v.solde, { zero: true })) };
      return e;
    },
    onEnvoyer: async () => {
      await m.majSoldePub(c.id, lu.solde);
      ctx.toast(t('pub.solde.ok', { nom: c.nom }), 'succes');
      await R.recharger();
    },
  });
  return { el: f.el, lierPanneau: (p) => { pan = p; } };
}

/** Admin : modifier le compte, le désactiver / le réactiver. */
function adminCompte(R, c) {
  const { ctx, repos } = R;
  const f = formulaireCompte(R, c);
  const pan = panneau({ libelle: t('pub.compte.modifier'), id: `btn-modifier-${c.id}`, enfants: [f.el], variante: 'discret' });
  f.lierPanneau(pan);
  const bascule = C.bouton({ id: `btn-actif-${c.id}`, libelle: c.actif === true ? t('pub.compte.desactiver') : t('pub.compte.reactiver'), variante: 'discret', plein: true,
    onClick: async () => {
      if (c.actif === true && !(await ctx.confirmer(t('pub.compte.desactiver_confirmer', { nom: c.nom }), { titre: t('pub.compte.desactiver'), ok: t('pub.compte.desactiver'), danger: true }))) return;
      try { await repos.comptesPub.update(c.id, { actif: c.actif !== true }); } catch (e) { ctx.toast(C.messageErreur(e), 'erreur'); return; }
      await R.recharger();
    } });
  return C.el('div', { class: 'pile' }, pan.el, bascule);
}

function formulaireCompte(R, c = null) {
  const { ctx, repos } = R;
  const cNom = C.champ({ nom: 'nom', libelle: t('pub.compte.nom'), requis: true, longueurMax: 80, valeur: c?.nom ?? '' });
  const cPlat = C.champ({ nom: 'plateforme', libelle: t('pub.compte.plateforme'), type: 'select', requis: true, options: optionsPlateformes(), valeur: c?.plateforme ?? '' });
  const cId = C.champ({ nom: 'idExterne', libelle: t('pub.compte.id_externe'), aide: t('pub.compte.id_externe_aide'), longueurMax: 40, valeur: c?.idExterne ?? '' });
  const cSeuil = champUsd('seuil', t('pub.compte.seuil'), { aide: t('pub.compte.seuil_aide'), placeholder: '100',
    valeur: Number.isFinite(c?.seuilUsdCents) && c.seuilUsdCents > 0 ? (c.seuilUsdCents / 100).toFixed(2) : '' });
  const champs = [cNom, cPlat, cId, cSeuil];
  const cSolde = c ? null : champUsd('solde', t('pub.compte.solde_depart'), { placeholder: '0' });
  if (cSolde) champs.push(cSolde);
  let lu = null;
  let pan = null;
  const f = C.formulaire({
    id: c ? `form-compte-${c.id}` : 'form-compte-nouveau',
    champs,
    libelleEnvoyer: c ? t('pub.compte.enregistrer') : t('pub.compte.creer'),
    annuler: () => pan?.fermer(),
    valider: (v) => {
      const e = [];
      const seuil = vide(v.seuil) ? null : pousser(e, 'seuil', lectureUsd(v.seuil, { zero: true }));
      const solde = cSolde && !vide(v.solde) ? pousser(e, 'solde', lectureUsd(v.solde, { zero: true })) : null;
      lu = { seuil, solde };
      return e;
    },
    onEnvoyer: async (v) => {
      if (c) {
        await repos.comptesPub.update(c.id, { nom: v.nom, plateforme: v.plateforme, idExterne: v.idExterne ?? '', seuilUsdCents: lu.seuil });
        ctx.toast(t('pub.compte.modifie_ok'), 'succes');
      } else {
        await repos.comptesPub.create({ nom: v.nom, plateforme: v.plateforme, idExterne: v.idExterne ?? '', seuilUsdCents: lu.seuil,
          soldeDuUsdCents: lu.solde, soldeMisAJourLe: lu.solde === null ? null : ctx.now(), actif: true });
        ctx.toast(t('pub.compte.cree_ok'), 'succes');
      }
      await R.recharger();
    },
  });
  return { el: f.el, lierPanneau: (p) => { pan = p; } };
}

function carteAjoutCompte(R) {
  const f = formulaireCompte(R, null);
  const pan = panneau({ libelle: t('pub.compte.ajouter'), id: 'btn-compte-ajouter', enfants: [f.el], icone: 'plus' });
  f.lierPanneau(pan);
  return C.el('section', { class: 'section' }, pan.el);
}

// -----------------------------------------------------------------------------
// Pixels
// -----------------------------------------------------------------------------
const idPixelDoc = (plateforme, idPixel) => `pix_${plateforme}_${idPixel}`;

function cartePixels(R) {
  const { ctx, repos } = R;
  const pixels = (R.d.pixels ?? []).slice().sort((a, b) => String(a.nom ?? '').localeCompare(String(b.nom ?? '')));
  const existants = new Set(pixels.map((p) => `${p.plateforme}:${p.idPixel}`));

  const lignes = pixels.map((p) => C.ligneCliquable({
    id: `pixel-${p.id}`,
    titre: p.nom || p.idPixel,
    detail: `${libPlateforme(p.plateforme)} · ${p.idPixel}`,
    action: { libelle: t('pub.pixels.copier'), variante: 'secondaire', icone: null,
      onClick: async () => {
        try { await navigator.clipboard.writeText(String(p.idPixel)); ctx.toast(t('pub.pixels.copie'), 'succes'); }
        catch { ctx.toast(t('pub.pixels.copie_impossible', { id: p.idPixel }), 'alerte'); }
      } },
  }));

  // Ajout d'un pixel
  const cNom = C.champ({ nom: 'nom', libelle: t('pub.pixels.nom'), requis: true, longueurMax: 80 });
  const cId = C.champ({ nom: 'idPixel', libelle: t('pub.pixels.id'), requis: true, aide: t('pub.pixels.id_aide'), longueurMax: 32, autocomplete: 'off' });
  const cPlat = C.champ({ nom: 'plateforme', libelle: t('pub.compte.plateforme'), type: 'select', requis: true, options: optionsPlateformes() });
  let panUn = null;
  const fUn = C.formulaire({
    id: 'form-pixel',
    champs: [cNom, cId, cPlat],
    libelleEnvoyer: t('pub.pixels.enregistrer'),
    annuler: () => panUn?.fermer(),
    valider: (v) => (RE_PIXEL.test(String(v.idPixel ?? '')) || vide(v.idPixel) ? [] : [{ champ: 'idPixel', code: 'valeur_inconnue', message: t('pub.pixels.id_invalide') }]),
    onEnvoyer: async (v) => {
      if (existants.has(`${v.plateforme}:${v.idPixel}`)) {
        throw Object.assign(new Error('doublon'), { code: 'doublon', details: { champ: 'idPixel' } });
      }
      await repos.pixels.create({ nom: v.nom, idPixel: v.idPixel, plateforme: v.plateforme }, { id: idPixelDoc(v.plateforme, v.idPixel) });
      ctx.toast(t('pub.pixels.ok'), 'succes');
      await R.recharger();
    },
  });
  panUn = panneau({ libelle: t('pub.pixels.ajouter'), id: 'btn-pixel-ajouter', enfants: [fUn.el], icone: 'plus' });

  // Coller une liste
  const cListe = C.champ({ nom: 'liste', libelle: t('pub.pixels.liste'), type: 'textarea', requis: true, lignes: 5, aide: t('pub.pixels.liste_aide'),
    placeholder: t('pub.pixels.liste_exemple') });
  let panListe = null;
  let analyse = null;
  const fListe = C.formulaire({
    id: 'form-pixels-liste',
    champs: [cListe],
    libelleEnvoyer: t('pub.pixels.importer'),
    annuler: () => panListe?.fermer(),
    valider: (v) => {
      analyse = lirePixels(v.liste ?? '');
      if (analyse.erreurs.length) {
        return [{ champ: 'liste', code: 'valeur_inconnue', message: t('pub.pixels.liste_erreurs', { lignes: analyse.erreurs.map((x) => x.ligne).join(', ') }) }];
      }
      if (!analyse.pixels.length) return [{ champ: 'liste', code: 'requis' }];
      return [];
    },
    onEnvoyer: async () => {
      const nouveaux = analyse.pixels.filter((p) => !existants.has(`${p.plateforme}:${p.idPixel}`));
      for (const p of nouveaux) await repos.pixels.create({ nom: p.nom, idPixel: p.idPixel, plateforme: p.plateforme }, { id: idPixelDoc(p.plateforme, p.idPixel) });
      ctx.toast(t('pub.pixels.liste_ok', { n: nouveaux.length, deja: analyse.pixels.length - nouveaux.length }), 'succes');
      await R.recharger();
    },
  });
  panListe = panneau({ libelle: t('pub.pixels.coller'), id: 'btn-pixels-coller', enfants: [fListe.el] });

  return C.carte({ id: 'pub-pixels', titre: t('pub.pixels.titre'), sousTitre: t('pub.pixels.aide'), enfants: [
    C.liste(lignes, { etiquette: t('pub.pixels.titre'), vide: C.etatVide({ titre: t('pub.pixels.vide'), texte: t('pub.pixels.vide_texte'), icone: 'vide' }) }),
    panUn.el, panListe.el,
  ] });
}

// -----------------------------------------------------------------------------
// Détails : derniers paiements
// -----------------------------------------------------------------------------
function detailsPaiements(R) {
  const noms = new Map((R.d.comptesPub ?? []).map((c) => [c.id, c.nom]));
  const lignes = (R.d.pubPaiements ?? []).map((p) => C.ligneCliquable({
    titre: noms.get(p.comptePubId) ?? t('pub.paiements.inconnu'),
    detail: [formatDate(p.date), p.note || null].filter(Boolean).join(' · '),
    badge: C.badge(formatUsd(p.usdCents), 'info'),
  }));
  return C.blocDetails(t('commun.details'), [
    C.carte({ id: 'pub-paiements', titre: t('pub.paiements.titre'), sousTitre: t('pub.paiements.aide'), enfants: [
      C.liste(lignes, { etiquette: t('pub.paiements.titre'), vide: C.etatVide({ titre: t('pub.paiements.vide'), icone: 'vide' }) })] }),
  ]);
}
