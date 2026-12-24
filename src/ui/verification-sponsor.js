// =============================================================================
// src/ui/verification-sponsor.js — « Demander la vérification » d'un sponsor lancé (D57) : lecture de l'état, badges, détail par
// critère, bouton (désactivé tant qu'une demande est active), fenêtre de confirmation du ciblage. Utilisé par le détail d'un
// sponsoring (fiche client) et par l'écran d'un sponsor ouvert. L'employé DEMANDE ; seule l'assistante répond : aucun bouton ne
// permet de se déclarer « vérifié ». Écritures : data/verifications.js (création seule). textContent partout.
// =============================================================================
import { totauxSponsor } from '../core/prolongation.js';
import * as C from './composants.js';
import { t, formatDate } from '../i18n/index.js';
import { formatUsd } from '../core/money.js';
import { modaleSaisie } from './clients-commun.js';
import { champsCiblage } from './ciblage.js';
import { etatDemande, badgeDemande, detailEcarts, PLATEFORMES_VER } from '../core/verification.js';
import { ciblageRenseigne, normaliserCiblage, suggestionCiblage } from '../core/ciblage.js';

const OPS_LANCEES = ['lance', 'verifie', 'termine'];
const coupe = (s, n) => (String(s ?? '').length > n ? `${String(s).slice(0, n - 1)}…` : String(s ?? ''));

/** Infos « sponsor » d'un sponsoring à date fixe, prêtes pour core/verification (null si le bouton n'a pas lieu d'être). */
export function infoOperation(op, { dates, compteId = null } = {}) {
  if (!op || !OPS_LANCEES.includes(op.statut) || !PLATEFORMES_VER.includes(op.plateforme) || !dates) return null;
  return { id: op.id, type: 'operation', plateforme: op.plateforme, compteId: compteId ?? op.compteId ?? op.comptePubId ?? null, pageId: op.pageId || null,
    budgetCrmUsdCents: Number.isSafeInteger(op.budgetUsdCents) ? totauxSponsor(op).budgetUsdCents : null, dateDebut: dates.debut, dateFin: dates.dernierJour ?? null,
    ciblageAttendu: op.ciblageAttendu ?? null };
}
/** Infos d'un sponsor ouvert (budget = celui d'un jour, courant). */
export function infoSponsorOuvert(sp, courant) {
  if (!sp || !['actif', 'arrete'].includes(sp.statut) || !PLATEFORMES_VER.includes(sp.plateforme)) return null;
  return { id: sp.id, type: 'sponsorOuvert', plateforme: sp.plateforme, compteId: sp.comptePubId ?? null, pageId: sp.pageId || null,
    budgetCrmUsdCents: Number.isSafeInteger(courant?.budgetUsdCents) ? courant.budgetUsdCents : null, dateDebut: sp.debut, dateFin: sp.fin ?? null,
    ciblageAttendu: sp.ciblageAttendu ?? null };
}

/** Lit les demandes du sponsor ; jamais bloquant (null : le bouton reste utilisable, l'écriture sera refusée proprement si besoin). */
export async function chargerVerification(sponsorId) {
  try {
    const m = await import('../data/verifications.js');
    const demandes = await m.lireDemandesSponsor(sponsorId);
    return { demandes, etat: etatDemande(demandes, sponsorId) };
  } catch {
    return null;
  }
}

const delaiTexte = (ctx) => {
  const x = String(ctx.reglages?.delaiVerification ?? '').trim();
  return x || t('ver.delai_defaut');
};

function texteCritere(x) {
  if (x.critere === 'budget') {
    const crm = Number.isSafeInteger(x.crm) ? C.isoler(formatUsd(x.crm)) : '—';
    const pf = Number.isSafeInteger(x.plateforme) ? C.isoler(formatUsd(x.plateforme)) : '—';
    return t('ver.ecart.budget', { crm, plateforme: pf });
  }
  if (x.critere === 'dates') {
    const j = (p) => `${p?.debut ? formatDate(p.debut) : '—'} → ${p?.fin ? formatDate(p.fin) : '—'}`;
    return t('ver.ecart.dates', { crm: j(x.crm), plateforme: j(x.plateforme) });
  }
  if (x.critere === 'statut' || x.critere === 'plateforme') return t('ctl.faux');
  const ec = Array.isArray(x.ecarts) ? x.ecarts.filter((e) => typeof e === 'string').map((e) => coupe(e, 120)).join(' ; ') : '';
  return ec || t('ver.ecart.ciblage');
}

/**
 * Présentation de l'état : { badge (élément), lignes:[{id, libelle, valeur}], message|null, peutDemander, libelleBouton, etat }.
 * `ver` = résultat de chargerVerification (null = lecture impossible : on n'affiche que le bouton).
 */
export function presentation(ctx, ver) {
  const der = ver?.etat?.derniere ?? null;
  const b = badgeDemande(der);
  const lignes = [{ id: 'ver-etat', libelle: t('ver.label'), valeur: t(`ver.badge.${b.cle}`) }];
  if (der?.etat === 'ecart' || der?.etat === 'correction_demandee') {
    for (const x of detailEcarts(der).filter((y) => !y.ok)) lignes.push({ id: `ver-ecart-${x.critere}`, libelle: t(`ver.critere.${x.critere}`), valeur: texteCritere(x) });
    if (typeof der.note === 'string' && der.note) lignes.push({ id: 'ver-note', libelle: t('ver.note'), valeur: coupe(der.note, 500) });
  }
  if (der?.etat === 'verifie' && typeof der.note === 'string' && der.note) lignes.push({ id: 'ver-note', libelle: t('ver.note'), valeur: coupe(der.note, 500) });
  const peutDemander = ver ? ver.etat.peutDemander : true;
  const message = peutDemander ? null : der?.etat === 'ecart' ? t('ctl.anomalie_ouverte') : (der?.etat === 'en_cours' ? t('ver.en_cours_msg') : t('ver.deja', { delai: delaiTexte(ctx) }));
  return { badge: C.badge(t(`ver.badge.${b.cle}`), b.ton), lignes, message, peutDemander, etat: der?.etat ?? null,
    libelleBouton: der?.etat === 'ecart' ? t('ver.redemander') : t('ver.demander') };
}

/** Éléments `.kv` (libellé / valeur) pour une liste `dl.kv-liste`. */
export const kvLignes = (lignes) => lignes.map((l) => C.el('div', { class: 'kv', id: l.id }, C.el('dt', { text: l.libelle }), C.el('dd', { text: l.valeur })));

/**
 * Fenêtre « Demander la vérification » : l'employé confirme le ciblage attendu (pré-rempli : sponsor, sinon fiche client),
 * puis la demande est créée. → true si créée. Erreur « déjà demandée » : message clair, rien d'écrit.
 */
export async function demanderUi(ctx, { sponsor, client, ver, cibler }) {
  const init = suggestionCiblage({ precedent: sponsor, client });
  const { champs, lire, valider } = champsCiblage(init, { avecNote: false });
  let dejaFaite = false;
  const ok = await modaleSaisie({
    titre: t('ver.titre_demande'), champs, ok: t('ver.envoyer'),
    contenu: [C.el('p', { class: 'modale-texte', text: t('ver.intro', { client: C.isoler(client?.nom ?? ''), delai: delaiTexte(ctx) }) })],
    valider: (v) => {
      const e = valider(v);
      if (!e.length && !ciblageRenseigne(normaliserCiblage(lire(v), { avecNote: false }))) e.push({ champ: 'genre', code: 'ciblage_vide', message: t('ver.ciblage_requis') });
      return e;
    },
    onValider: async (v) => {
      const m = await import('../data/verifications.js');
      const ciblage = normaliserCiblage(lire(v), { avecNote: false });
      try {
        await m.demanderVerification({ sponsor, client, ciblage });
      } catch (e) {
        if (e?.code === 'doublon') { dejaFaite = true; return true; }     // un collègue vient de la demander : rien d'écrit
        throw e;
      }
      // Mémorise le ciblage sur le sponsor (facultatif, jamais bloquant).
      if (cibler) { try { await cibler(normaliserCiblage(lire(v))); } catch { /* le ciblage de la demande est déjà enregistré */ } }
    },
  });
  if (ok === true) ctx.toast(dejaFaite ? t('ver.deja_court') : t('ver.demandee_ok'), dejaFaite ? 'alerte' : 'succes');
  return ok === true;
}
