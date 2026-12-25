// =============================================================================
// src/ui/remboursement.js — « Rendre l'avance » (D51, §44, D61) : admin ET équipe créent ; l'ANNULATION reste admin seul.
//
//   rendreAvance(ctx, { client, apres })            fenêtre de saisie ; écrit via data/metier.enregistrerRemboursement
//                                                   (équipe : motif OBLIGATOIRE, et jamais le solde des caisses : comptage à l'aveugle)
//   annulerUnRemboursement(ctx, { remboursement, apres })   écriture inverse (motif obligatoire), ADMIN, rien n'est supprimé
//   soldesCaissesActuels(ctx)                       soldes théoriques des caisses (pour l'avertissement « caisse négative »)
//
// Le bouton n'est montré que pour un client en avance (solde < 0). Les règles Firestore refusent de toute façon l'assistante,
// l'annulation par l'équipe, un montant supérieur à l'avance et un remboursement d'équipe sans motif. Aucun innerHTML : champs et textes passent par composants.js / t().
// =============================================================================
import * as C from './composants.js';
import { t, formatDate } from '../i18n/index.js';
import { formatDzd } from '../core/money.js';
import { estJour } from '../core/dates.js';
import { lignesCaisse, ouvertureDepuisReglages, soldes as calculerSoldes } from '../core/ledger.js';
import {
  avanceDisponibleDzd, avanceFusionDzd, controleRemboursement, validerRemboursement, validerAnnulation, CAISSES_REMBOURSEMENT, MAX_MOTIF_REMBOURSEMENT,
} from '../core/remboursements.js';
import { modaleSaisie, saisieDzd } from './clients-commun.js';

const montant = (n) => C.isoler(formatDzd(n));

/** Soldes théoriques des caisses (null si illisibles : l'avertissement est alors simplement omis). */
export async function soldesCaissesActuels(ctx) {
  try {
    const chargements = await import('../data/chargements.js');
    const caisses = await chargements.chargerCaisses(ctx.reglages);
    const lignes = lignesCaisse(caisses, { depuis: ctx.reglages?.caisses?.depuis ?? null });
    return calculerSoldes(ouvertureDepuisReglages(ctx.reglages?.caisses), lignes);
  } catch {
    return null;
  }
}

/**
 * Fenêtre « Rendre l'avance ». `client` : fiche du client (solde en cache < 0). Renvoie true si une écriture a été faite
 * (puis appelle `apres(message)`).
 */
export async function rendreAvance(ctx, { client: clientFiche, apres, sources = [] }) {
  const equipe = !ctx.estAdmin;     // D61 : l'employé rend l'avance aussi, avec un motif obligatoire
  // D59 : fiche FUSIONNÉE → avance = somme des avances du principal et des absorbés (soldes propres) ; le montant est réparti
  // sur le(s) client(s) d'origine par data/metier (un remboursement par client, chacun ≤ son avance).
  const sourcesIds = (sources ?? []).map((x) => x.id);
  const composants = [{ id: clientFiche.id, nom: clientFiche.nom, soldeDzd: clientFiche.soldePropreDzd ?? clientFiche.soldeDzd }, ...(sources ?? [])];
  const avance = sourcesIds.length ? avanceFusionDzd(composants) : avanceDisponibleDzd(clientFiche);
  const client = sourcesIds.length ? { ...clientFiche, soldeDzd: -avance } : clientFiche;   // plafond de saisie = avance totale

  if (avance <= 0) { ctx.toast(t('rb.aucune_avance'), 'erreur'); return false; }
  const metier = await import('../data/metier.js');
  // Employé : on ne lit ni n'affiche les soldes des caisses (le théorique reste caché jusqu'au comptage à l'aveugle)
  const soldesCaisses = equipe ? null : await soldesCaissesActuels(ctx);
  const depuis = ctx.reglages?.caisses?.depuis ?? null;
  const champMontant = C.champ({ nom: 'montantDzd', libelle: t('rb.montant'), requis: true, inputmode: 'decimal', valeur: String(avance),
    placeholder: t('fiche.montant_exemple'), aide: t('rb.montant_aide', { montant: montant(avance) }) });
  const champCaisse = C.champ({ nom: 'caisse', libelle: t('rb.caisse'), type: 'select', requis: true, valeur: 'liquide',
    options: CAISSES_REMBOURSEMENT.map((c) => ({ valeur: c, libelle: t(`caisse.${c}`) })) });
  const champDate = C.champ({ nom: 'date', libelle: t('rb.date'), type: 'date', requis: true, valeur: ctx.today(), max: ctx.today(), aide: depuis ? t('rb.date_aide', { depuis: formatDate(depuis) }) : undefined });
  const champMotif = C.champ({ nom: 'motif', libelle: t(equipe ? 'rb.motif_equipe' : 'rb.motif'), requis: equipe, longueurMax: MAX_MOTIF_REMBOURSEMENT,
    aide: t(equipe ? 'rb.motif_equipe_aide' : 'rb.motif_aide') });
  const toutRendre = C.bouton({ libelle: t('rb.tout', { montant: montant(avance) }), variante: 'secondaire', plein: true, id: 'btn-rb-tout',
    onClick: () => { champMontant.ecrire(String(avance)); champMontant.erreur(null); } });
  const saisie = (v) => ({ clientId: client.id, date: v.date ?? '', caisse: v.caisse ?? '', montantDzd: saisieDzd(v.montantDzd), motif: v.motif ?? '', ...(sourcesIds.length ? { sourcesIds } : {}) });
  let resultat = null;
  const ok = await modaleSaisie({
    titre: t('rb.titre', { client: client.nom }), ok: t('rb.ok'), champs: [champMontant, champCaisse, champDate, champMotif],
    contenu: [C.el('p', { class: 'modale-texte', id: 'rb-avance', text: t('rb.avance_dispo', { montant: montant(avance) }) }), toutRendre],
    valider: (v) => {
      const res = validerRemboursement(saisie(v), { client, depuis, today: ctx.today(), motifRequis: equipe });
      return res.erreurs.map((e) => (e.champ === 'montantDzd' && e.code === 'trop_grand' && Number.isFinite(saisieDzd(v.montantDzd)) && saisieDzd(v.montantDzd) <= 1_000_000_000
        ? { ...e, message: t('rb.erreur_plafond', { montant: montant(avance) }) } : e));
    },
    onValider: async (v) => {
      const s = saisie(v);
      const ctrl = controleRemboursement({ client, montantDzd: s.montantDzd, caisse: s.caisse, soldesCaisses });
      if (ctrl.confirmations.includes('caisse_negative')
        && !(await ctx.confirmer(t('rb.confirm_caisse', { caisse: t(`caisse.${s.caisse}`), apres: montant(ctrl.caisseApresDzd) }),
          { titre: t('rb.confirm_titre'), ok: t('bouton.confirmer') }))) return false;
      await metier.enregistrerRemboursement(s);
      resultat = t('rb.ok_message', { montant: montant(s.montantDzd), caisse: t(`caisse.${s.caisse}`), reste: montant(ctrl.avanceApresDzd) });
      return true;
    },
  });
  if (ok !== true) return false;
  if (apres) await apres(resultat);
  return true;
}

/** Écriture inverse d'un remboursement (motif obligatoire). Rien n'est supprimé : l'écriture d'origine reste dans l'historique. */
export async function annulerUnRemboursement(ctx, { remboursement, apres }) {
  if (!ctx.estAdmin) return false;
  const metier = await import('../data/metier.js');
  const depuis = ctx.reglages?.caisses?.depuis ?? null;
  const champDate = C.champ({ nom: 'date', libelle: t('rb.date'), type: 'date', requis: true, valeur: ctx.today(), max: ctx.today() });
  const champMotif = C.champ({ nom: 'motif', libelle: t('rb.annuler_motif'), requis: true, longueurMax: MAX_MOTIF_REMBOURSEMENT, aide: t('rb.annuler_aide') });
  const ok = await modaleSaisie({
    titre: t('rb.annuler_titre'), ok: t('rb.annuler_ok_bouton'), danger: true, champs: [champDate, champMotif],
    contenu: [C.el('p', { class: 'modale-texte', text: t('rb.annuler_texte', { montant: montant(remboursement.montantDzd), caisse: t(`caisse.${remboursement.caisse}`) }) })],
    valider: (v) => {
      const e = validerAnnulation({ date: v.date ?? '', motif: v.motif ?? '' }, { original: remboursement, depuis, today: ctx.today() }).erreurs;
      if (v.date && !estJour(v.date)) return [{ champ: 'date', code: 'date_invalide' }];
      return e.filter((x) => x.champ === 'date' || x.champ === 'motif');
    },
    onValider: async (v) => { await metier.annulerRemboursement(remboursement.id, { date: v.date, motif: v.motif }); return true; },
  });
  if (ok !== true) return false;
  if (apres) await apres(t('rb.annuler_ok'));
  return true;
}
