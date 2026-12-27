// =============================================================================
// src/ui/cloture-caisse.js — « Clôture de caisse » sur Aujourd'hui (ARCHITECTURE §48, D55).
//
// preparerCloture(ctx, {today, now})            → modèle | null (lu À L'OUVERTURE de l'accueil ; jamais bloquant)
// sectionCloture(ctx, modele, {recharger})      → bandeau non bloquant (employé et admin) : rappel doux à partir de 16 h puis à la
//                                                 fermeture ; comptage À L'AVEUGLE (le théorique n'est calculé et montré qu'APRÈS la saisie)
// carteEcartsCaisse(ctx, modele)                → admin : écarts des 7 derniers jours + historique filtrable
// Seule la caisse LIQUIDE est lue et montrée (BaridiMob et USDT jamais). Aucune écriture d'argent, aucun solde touché.
// =============================================================================
import * as C from './composants.js';
import { t, formatDate, formatHeure } from '../i18n/index.js';
import { formatDzd } from '../core/money.js';
import { estJour, ajouterJours } from '../core/dates.js';
import { listePaginee } from './pagination.js';
import {
  etatCreneaux, heureFermeture, peutCorriger, validerSaisie, lignesEcarts, filtrerHistorique, statsHistorique, JOURS_ALERTE, NOTE_MAX,
} from '../core/cloture-caisse.js';
import { feter } from './fete.js';

const dzd = (n) => C.isoler(formatDzd(n));
const ecartTexte = (n) => (n === 0 ? dzd(0) : `${n > 0 ? '+' : '−'}${C.isoler(formatDzd(Math.abs(n)))}`);
const libCreneau = (c) => t(`cloture.creneau.${c}`);

export async function preparerCloture(ctx, { today, now } = {}) {
  try {
    const depuis = ctx.reglages?.caisses?.depuis ?? null;
    if (!estJour(depuis) || today < depuis) return null;                      // avant `caisses.depuis` : pas de comptage
    const D = await import('../data/comptages-caisse.js');
    const [comptages, recents] = await Promise.all([
      D.lireComptagesDuJour(today),
      ctx.estAdmin ? D.chargerComptages({ du: ajouterJours(today, -(JOURS_ALERTE - 1)), au: today }) : Promise.resolve([]),
    ]);
    const fermeture = heureFermeture(ctx.reglages);
    return { today, now, fermeture, creneaux: etatCreneaux({ now, heureFermeture: fermeture, comptages }), recents };
  } catch { return null; }
}

function detailChiffres(c) {
  if (c.theoriqueDzd == null) return t('cloture.compte_seul', { compte: dzd(c.montantDzd) });
  return t('cloture.chiffres', { compte: dzd(c.montantDzd), theorique: dzd(c.theoriqueDzd), ecart: ecartTexte(c.ecartDzd) });
}

function ligneCreneau(ctx, e, modele, recharger) {
  const nom = libCreneau(e.creneau);
  const id = `cloture-${e.creneau}`;
  const c = e.comptage;
  if (!e.ouvert) {
    return C.el('p', { class: 'texte-discret', id, text: t('cloture.bientot', { creneau: nom, heure: e.creneau === '16h' ? '16:00' : modele.fermeture }) });
  }
  if (c?.autre) return C.el('p', { class: 'texte-discret', id, text: t('cloture.fait_autre', { creneau: nom }) });
  if (c) {
    const moi = c.uid === ctx.session?.uid;
    const texte = moi || ctx.estAdmin
      ? `${t(moi ? 'cloture.fait_moi' : 'cloture.fait_par', { creneau: nom, nom: c.nom ?? '' })} ${detailChiffres(c)}${c.corrige ? ` · ${t('cloture.corrige', { initial: dzd(c.montantInitialDzd) })}` : ''}`
      : t('cloture.fait_autre', { creneau: nom });
    const corriger = moi && peutCorriger(c, { uid: ctx.session?.uid, now: ctx.now() });
    return C.el('div', { class: 'pile', id },
      C.el('p', { class: 'texte-discret', id: `${id}-fait`, text: texte }),
      corriger ? C.bouton({ libelle: t('cloture.bouton.corriger'), variante: 'discret', plein: true, id: `${id}-corriger`,
        onClick: async () => { if (await saisir(ctx, e, modele, { corrige: c })) await recharger?.(); } }) : null);
  }
  return C.el('div', { class: 'pile', id },
    C.el('p', { text: t('cloture.a_faire', { creneau: nom }) }),
    C.bouton({ libelle: t('cloture.bouton.compter'), variante: 'principal', plein: true, id: `${id}-compter`,
      onClick: async () => { if (await saisir(ctx, e, modele, {})) await recharger?.(); } }));
}

export function sectionCloture(ctx, modele, { recharger } = {}) {
  if (!modele) return null;
  const ouverts = modele.creneaux.filter((e) => e.ouvert);
  if (ouverts.length === 0) return null;                                       // avant 16:00 : rien
  const enAttente = ouverts.some((e) => !e.fait);
  return C.carte({
    id: 'cloture-caisse', titre: t('cloture.titre'), ton: enAttente ? 'alerte' : undefined,
    sousTitre: t('cloture.sous_titre', { heure: formatHeure(modele.now) }),
    enfants: modele.creneaux.map((e) => ligneCreneau(ctx, e, modele, recharger)),
  });
}

/** Fenêtre de saisie À L'AVEUGLE (le théorique n'apparaît qu'après l'enregistrement) ; `corrige` = comptage à corriger. */
async function saisir(ctx, e, modele, { corrige = null } = {}) {
  const nom = libCreneau(e.creneau);
  const montant = C.champ({ nom: 'montant', libelle: t('cloture.champ.montant'), requis: true, inputmode: 'numeric', valeur: corrige ? String(corrige.montantDzd) : '',
    aide: corrige ? t('cloture.corriger.aide') : t('cloture.modale.aide') });
  const note = C.champ({ nom: 'note', libelle: t('cloture.champ.note', { max: NOTE_MAX }), type: 'textarea', lignes: 2, longueurMax: NOTE_MAX, valeur: corrige?.note ?? '' });
  const msg = C.el('p', { class: 'champ-erreur', id: 'cloture-msg', attrs: { role: 'alert' } });
  let ecrit = null;
  const ok = await C.ouvrirModale({
    titre: t('cloture.modale.titre', { creneau: nom }),
    contenu: [montant.el, note.el, msg],
    boutons: [
      { libelle: t('bouton.enregistrer'), variante: 'principal', valeur: true, id: 'cloture-enregistrer',
        avant: async () => {
          msg.textContent = '';
          const v = validerSaisie({ montant: montant.input.value, note: note.input.value });
          if (!v.ok) { msg.textContent = C.messageErreur({ code: v.erreurs[0].code }); return false; }
          try {
            const D = await import('../data/comptages-caisse.js');
            ecrit = corrige
              ? { ...corrige, ...(await D.corrigerComptage({ comptage: corrige, montant: montant.input.value, note: note.input.value, now: ctx.now() })) }
              : await D.enregistrerComptage({ jour: e.jour, creneau: e.creneau, montant: montant.input.value, note: note.input.value, reglages: ctx.reglages, now: ctx.now() });
            return true;
          } catch (err) {
            const raison = err?.details?.raison;
            msg.textContent = raison === 'creneau_pas_ouvert' || raison === 'avant_depuis' || raison === 'correction_impossible' || raison === 'lecture_caisses'
              ? t(`cloture.erreur.${raison}`) : C.messageErreur(err);
            return false;
          }
        } },
      { libelle: t('bouton.annuler'), variante: 'discret', valeur: false },
    ],
  });
  if (ok !== true || !ecrit) return false;
  // Seulement MAINTENANT le théorique est montré (comptage à l'aveugle).
  await C.ouvrirModale({
    titre: t('cloture.resultat.titre'),
    contenu: [C.el('p', { id: 'cloture-resultat', text: ecrit.theoriqueDzd == null
      ? t('cloture.resultat.aveugle', { compte: dzd(ecrit.montantDzd) })
      : ecrit.ecartDzd === 0
      ? t('cloture.resultat.ok', { compte: dzd(ecrit.montantDzd), theorique: dzd(ecrit.theoriqueDzd) })
      : t('cloture.resultat.ecart', { compte: dzd(ecrit.montantDzd), theorique: dzd(ecrit.theoriqueDzd), ecart: ecartTexte(ecrit.ecartDzd),
        sens: t(ecrit.ecartDzd > 0 ? 'cloture.sens.plus' : 'cloture.sens.moins') }) })],
    boutons: [{ libelle: t('bouton.fermer'), variante: 'principal', valeur: true, id: 'cloture-resultat-ok' }],
  });
  ctx.toast(t('cloture.enregistre'), ecrit.ecartDzd ? 'info' : 'succes');
  feter(ctx, { type: 'tache', cle: `cloture:${Date.now()}` });
  return true;
}

// -----------------------------------------------------------------------------
// Admin : écarts + historique filtrable
// -----------------------------------------------------------------------------
function ligneComptage(c, prefixe) {
  const corrige = c.corrige ? ` · ${t('cloture.corrige', { initial: dzd(c.montantInitialDzd) })}` : '';
  const note = c.note ? ` · « ${c.note} »` : '';
  return C.ligneCliquable({
    id: `${prefixe}-${c.id}`, ton: c.ecartDzd === 0 ? 'bon' : 'alerte',
    titre: t('cloture.admin.ligne', { date: formatDate(c.date), creneau: libCreneau(c.creneau), nom: c.nom ?? '' }),
    detail: `${detailChiffres(c)}${corrige}${note}`,
    badge: c.ecartDzd === 0 ? C.badge(t('cloture.juste'), 'succes') : C.badge(ecartTexte(c.ecartDzd), 'alerte'),
  });
}

export function carteEcartsCaisse(ctx, modele) {
  if (!ctx.estAdmin || !modele) return null;
  const ecarts = lignesEcarts(modele.recents, { today: modele.today });
  const enfants = [
    ecarts.length === 0
      ? C.el('p', { class: 'texte-discret', id: 'ecarts-vide', text: t('cloture.admin.aucun') })
      : listePaginee({ id: 'ecarts-caisse', items: ecarts, rendreLigne: (c) => ligneComptage(c, 'ecart'), etiquette: t('cloture.admin.titre') }).el,
    historique(ctx, modele),
  ];
  return C.carte({ id: 'ecarts-caisse-carte', titre: t('cloture.admin.titre'), sousTitre: t('cloture.admin.aide', { n: JOURS_ALERTE }), ton: ecarts.length ? 'alerte' : undefined, enfants });
}

/** Historique replié derrière un bouton ; lu seulement à l'ouverture (jusqu'à 90 jours, 400 comptages), filtres appliqués en mémoire. */
function historique(ctx, modele) {
  const zone = C.el('div', { class: 'pile', id: 'hist-comptages', hidden: true });
  let charge = false;
  const bouton = C.bouton({ libelle: t('cloture.hist.titre'), variante: 'secondaire', plein: true, id: 'hist-ouvrir',
    onClick: async () => {
      zone.hidden = !zone.hidden;
      bouton.setAttribute('aria-expanded', String(!zone.hidden));
      if (zone.hidden || charge) return;
      charge = true;
      C.vider(zone).append(C.chargement());
      const D = await import('../data/comptages-caisse.js');
      const tous = await D.chargerComptages({ du: ajouterJours(modele.today, -89), au: modele.today });
      dessiner(zone, tous, modele);
    } });
  bouton.setAttribute('aria-expanded', 'false');
  bouton.setAttribute('aria-controls', 'hist-comptages');
  return C.el('div', { class: 'pile' }, bouton, zone);
}

function dessiner(zone, tous, modele) {
  const periode = C.champ({ nom: 'periode', libelle: t('cloture.hist.periode'), type: 'select', valeur: '30',
    options: ['7', '30', '90'].map((n) => ({ valeur: n, libelle: t('cloture.hist.jours', { n }) })) });
  const creneau = C.champ({ nom: 'creneau', libelle: t('cloture.hist.creneau'), type: 'select', valeur: 'tous',
    options: [{ valeur: 'tous', libelle: t('cloture.hist.tous_creneaux') }, { valeur: '16h', libelle: libCreneau('16h') }, { valeur: 'fin', libelle: libCreneau('fin') }] });
  const noms = [...new Map(tous.map((c) => [c.uid, c.nom || c.uid])).entries()].sort((a, b) => String(a[1]).localeCompare(String(b[1])));
  const employe = C.champ({ nom: 'employe', libelle: t('cloture.hist.employe'), type: 'select', valeur: 'tous',
    options: [{ valeur: 'tous', libelle: t('cloture.hist.tous_employes') }, ...noms.map(([uid, nom]) => ({ valeur: uid, libelle: nom }))] });
  const affichage = C.champ({ nom: 'affichage', libelle: t('cloture.hist.affichage'), type: 'select', valeur: 'ecarts',
    options: [{ valeur: 'ecarts', libelle: t('cloture.hist.ecarts') }, { valeur: 'tous', libelle: t('cloture.hist.tous') }] });
  const stats = C.el('p', { class: 'texte-discret', id: 'hist-stats', attrs: { role: 'status' } });
  const conteneurListe = C.el('div', { id: 'hist-liste-zone' });
  const filtres = () => filtrerHistorique(tous, { du: ajouterJours(modele.today, -(Number(periode.input.value) - 1)), au: modele.today,
    creneau: creneau.input.value === 'tous' ? '' : creneau.input.value, uid: employe.input.value === 'tous' ? '' : employe.input.value, seulementEcarts: affichage.input.value === 'ecarts' });
  const maj = () => {
    const l = filtres();
    const s = statsHistorique(l);
    stats.textContent = t('cloture.hist.stats', { nb: s.nb, ecarts: s.nbEcarts, cumul: ecartTexte(s.cumulDzd) });
    C.vider(conteneurListe).append(l.length === 0
      ? C.el('p', { class: 'texte-discret', id: 'hist-vide', text: t('cloture.hist.aucun') })
      : listePaginee({ id: 'hist-comptages-liste', items: l, rendreLigne: (c) => ligneComptage(c, 'hist'), etiquette: t('cloture.hist.titre') }).el);
  };
  for (const c of [periode, creneau, employe, affichage]) c.input.addEventListener('change', maj);
  C.vider(zone).append(periode.el, creneau.el, employe.el, affichage.el, stats, conteneurListe);
  maj();
}
