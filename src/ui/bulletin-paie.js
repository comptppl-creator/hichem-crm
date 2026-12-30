// =============================================================================
// src/ui/bulletin-paie.js — Bulletin de paie et reçu de paiement d'un salaire (D51, §44) : vues imprimables A4, ADMIN seul.
//
//   ouvrirBulletin(ctx, donnees)     donnees = core/bulletin-paie.donneesBulletin(…)   (chiffres DÉJÀ calculés par la paie)
//   ouvrirRecuPaie(ctx, donnees)     donnees = core/bulletin-paie.donneesRecuPaie(…)
//
// Même mécanique que les reçus clients (ui/documents.js) : feuille plein écran, boutons Imprimer / Enregistrer en PDF
// (window.print : le navigateur propose « Enregistrer en PDF »), feuille de style @media print (assets/app.css, A4).
// Aucune bibliothèque, aucun innerHTML. Données privées : si le compte n'est pas admin, RIEN ne s'ouvre.
// =============================================================================
import * as C from './composants.js';
import { t, formatDate, langue } from '../i18n/index.js';
import { formatDzd } from '../core/money.js';
import { montantEnLettres } from '../core/montant-lettres.js';
import { peutOuvrirBulletin, verifierBulletin } from '../core/bulletin-paie.js';
import { afficherDocument, enteteFeuille, tableau } from './documents.js';

const montant = (n) => C.isoler(formatDzd(n));
const libelleMois = (m) => `${t(`equipe.mois.${m.slice(5, 7)}`)} ${m.slice(0, 4)}`;

/** Peut-on ouvrir ces documents ? (admin seulement) — un refus ne montre rien. */
function autorise(ctx) {
  const ok = peutOuvrirBulletin(ctx?.session?.role) && ctx?.estAdmin === true;
  if (!ok) ctx?.toast?.(t('commun.reserve_texte'), 'erreur');
  return ok;
}

const signatures = (cachet = null) => C.el('div', { class: 'document-signature' },
  C.el('div', { text: t('bp.signature_employe') }),
  C.el('div', {}, C.el('span', { text: t('bp.signature_direction') }),
    cachet ? C.el('img', { class: 'document-cachet', id: 'document-cachet', attrs: { src: cachet, alt: t('cachet.alt') } }) : null));

/** Blocs « fiche de paie professionnelle » (employeur, salarié, congés) : seulement ce qui est rempli. Plus aucun « salaire déclaré » à part. */
function blocsPro(b) {
  const p = b.pro;
  if (!p) return { avant: [], apres: [] };
  const kv = (id, titre, lignes) => {
    const l = lignes.filter(([, v]) => v !== '' && v !== null && v !== undefined);
    return l.length ? C.el('div', { class: 'document-bloc', id },
      C.el('h2', { class: 'document-sous-titre', text: titre }),
      tableau([t('bp.pro.rubrique'), t('bp.pro.valeur')], l, { classeNum: [] })) : null;
  };
  const e = p.employeur;
  const s = p.salarie;
  return {
    avant: [
      kv('bulletin-employeur', t('bp.pro.employeur'), [
        [t('bp.pro.raison'), e.raisonSociale], [t('bp.pro.adresse'), e.adresse], [t('bp.pro.rc'), e.rc], [t('bp.pro.nif'), e.nif],
        [t('bp.pro.nis'), e.nis], [t('bp.pro.ai'), e.ai], [t('bp.pro.cnas_employeur'), e.cnas]]),
      kv('bulletin-salarie', t('bp.pro.salarie'), [
        [t('bp.pro.nom'), s.nom], [t('bp.pro.poste'), s.poste], [t('bp.pro.matricule'), s.matricule], [t('bp.pro.num_ss'), s.numSs],
        [t('bp.pro.contrat'), s.contrat], [t('bp.pro.entree'), s.dateEmbauche ? formatDate(s.dateEmbauche) : ''],
        [t('bp.cnas_situation'), t(b.declareCnas ? 'bp.cnas_oui' : 'bp.cnas_non')]]),
    ].filter(Boolean),
    apres: [
      p.conges ? kv('bulletin-conges', t('bp.pro.conges'), [
        [t('bp.pro.conges_droit'), String(p.conges.droit)], [t('bp.pro.conges_pris'), String(p.conges.pris)], [t('bp.pro.conges_solde'), String(p.conges.solde)]]) : null,
    ].filter(Boolean),
  };
}

/** Texte lisible d'un contrôle (erreur ou avertissement). */
function texteControle(c) {
  const v = c.valeurs ?? {};
  const fmt = (x) => (Number.isFinite(x) ? formatDzd(x) : String(x ?? ''));
  return t(`bp.ctrl.${c.code}`, { attendu: fmt(v.attendu), trouve: fmt(v.trouve), ancien: fmt(v.ancien), paie: fmt(v.paie), droit: v.droit ?? '', minimum: v.minimum ?? '' });
}

export function ouvrirBulletin(ctx, b) {
  if (!autorise(ctx) || !b) return null;
  const titre = t('bp.titre');
  const lettres = montantEnLettres(b.netDzd, langue());
  const controle = verifierBulletin(b);
  // Montant en lettres = même nombre que le net à payer (calculé ici, sur la même valeur) ; vide = bloqué.
  if (b.netDzd > 0 && !lettres) controle.erreurs.push({ code: 'lettres', valeurs: {} });
  const bloque = controle.erreurs.length > 0;
  // UN SEUL salaire : gains → brut → CNAS → imposable → IRG → salaire net → avances → net à payer.
  const gains = [
    [t('equipe.paie.base'), montant(b.baseDzd)],
    b.primeEquipeDzd ? [t('equipe.paie.prime_equipe'), montant(b.primeEquipeDzd)] : null,
    b.primesManuellesDzd ? [t('equipe.paie.primes_manuelles'), montant(b.primesManuellesDzd)] : null,
    b.indemnitePanierDzd ? [t('bp.panier'), montant(b.indemnitePanierDzd)] : null,
    b.indemniteTransportDzd ? [t('bp.transport'), montant(b.indemniteTransportDzd)] : null,
    b.joursAbsence ? [t('equipe.paie.absences', { n: b.joursAbsence }), `− ${montant(b.retenueAbsenceDzd)}`] : null,
  ].filter(Boolean);
  const retenues = [
    [t('bp.brut_soumis'), montant(b.soumisDzd)],
    [t('bp.cnas_salarie'), `− ${montant(b.cnasDzd)}`],
    b.indemnitePanierDzd + b.indemniteTransportDzd
      ? [t('bp.indemnites_imposables'), `+ ${montant(b.indemnitePanierDzd + b.indemniteTransportDzd)}`] : null,
    [t('bp.imposable'), montant(b.imposableDzd)],
    [t('bp.irg'), `− ${montant(b.irgDzd)}`],
    [t('bp.salaire_net'), montant(b.salaireNetDzd)],
    [t('bp.avances_deduites'), `− ${montant(b.retenueAvancesDzd)}`],
  ].filter(Boolean);
  const pro = blocsPro(b);
  const feuille = C.el('article', { class: 'document-feuille', id: 'document-feuille', data: { numero: b.numero, bloque: bloque ? 'oui' : 'non' } },
    enteteFeuille(b.entreprise, ctx.reglages),
    C.el('h1', { class: 'document-titre', text: titre }),
    bloque ? C.el('div', { class: 'document-bloc texte-alerte', id: 'bulletin-bloque', attrs: { role: 'alert' } },
      C.el('h2', { class: 'document-sous-titre', text: t('bp.bloque_titre') }),
      C.el('p', { text: t('bp.bloque_texte') }),
      C.el('ul', {}, controle.erreurs.map((c) => C.el('li', { text: texteControle(c) })))) : null,
    C.el('div', { class: 'document-meta' },
      C.el('span', { id: 'document-numero', text: t('doc.numero', { numero: b.numero }) }),
      C.el('span', { id: 'bulletin-mois', text: t('bp.mois', { mois: libelleMois(b.mois) }) })),
    C.el('div', { class: 'document-meta' }, C.el('span', { id: 'bulletin-employe', text: t('bp.employe', { nom: b.employe.nom }) }),
      b.employe.poste ? C.el('span', { id: 'bulletin-poste', text: t('bp.poste', { poste: b.employe.poste }) }) : null),
    ...pro.avant,
    C.el('div', { class: 'document-bloc', id: 'bulletin-gains' },
      C.el('h2', { class: 'document-sous-titre', text: t('bp.gains') }),
      tableau([t('doc.col_designation'), t('doc.col_montant')], gains, { classeNum: [1] })),
    C.el('div', { class: 'document-total', id: 'bulletin-brut' }, C.el('span', { text: t('bp.brut') }), C.el('span', { text: montant(b.brutDzd) })),
    C.el('div', { class: 'document-bloc', id: 'bulletin-retenues' },
      C.el('h2', { class: 'document-sous-titre', text: t('bp.retenues') }),
      tableau([t('doc.col_designation'), t('doc.col_montant')], retenues, { classeNum: [1] })),
    C.el('div', { class: 'document-total fort', id: 'bulletin-net' }, C.el('span', { text: t('equipe.paie.net') }), C.el('span', { text: montant(b.netDzd) })),
    lettres ? C.el('p', { class: 'document-lettres', id: 'bulletin-lettres', text: t('bp.lettres', { texte: lettres }) }) : null,
    C.el('div', { class: 'document-total', id: 'bulletin-paye' }, C.el('span', { text: t('equipe.paie.paye') }), C.el('span', { text: montant(b.payeDzd) })),
    C.el('div', { class: 'document-total', id: 'bulletin-reste' }, C.el('span', { text: t('equipe.paie.reste') }), C.el('span', { text: montant(b.resteDzd) })),
    b.paiements.length
      ? tableau([t('doc.col_date'), t('bp.paiement'), t('doc.col_montant')],
        b.paiements.map((p) => [formatDate(p.date), [t(`categorie.${p.categorie}`), p.caisse ? t(`caisse.${p.caisse}`) : null].filter(Boolean).join(' — '), montant(p.montantDzd)]),
        { classeNum: [2] })
      : C.el('p', { class: 'document-note', text: t('bp.aucun_paiement') }),
    ...pro.apres,
    b.declareCnas ? C.el('p', { class: 'document-note', id: 'bulletin-patronal', text: t('bp.pro.patronal', { v: montant(b.chargesPatronalesDzd) }) }) : null,
    ...controle.avertissements.map((c) => C.el('p', { class: 'document-note', id: `bulletin-note-${c.code}`, text: texteControle(c) })),
    bloque ? null : signatures(b.cachet),
    C.el('p', { class: 'document-pied', text: t('bp.confidentiel') }));
  if (bloque) ctx?.toast?.(t('bp.bloque_titre'), 'erreur');
  return afficherDocument(feuille, { titre, imprimable: !bloque });
}

export function ouvrirRecuPaie(ctx, r, { boutonsExtra = [] } = {}) {
  if (!autorise(ctx) || !r) return null;
  const titre = t('bp.recu_titre');
  const lettres = montantEnLettres(r.montantDzd, langue());
  const feuille = C.el('article', { class: 'document-feuille', id: 'document-feuille', data: { numero: r.numero } },
    enteteFeuille(r.entreprise, ctx.reglages),
    C.el('h1', { class: 'document-titre', text: titre }),
    C.el('div', { class: 'document-meta' },
      C.el('span', { id: 'document-numero', text: t('doc.numero', { numero: r.numero }) }),
      C.el('span', { text: t('doc.date', { date: formatDate(r.date) }) })),
    C.el('div', { class: 'document-meta' }, C.el('span', { id: 'bulletin-employe', text: t('bp.employe', { nom: r.employe.nom }) }),
      r.employe.poste ? C.el('span', { id: 'bulletin-poste', text: t('bp.poste', { poste: r.employe.poste }) }) : null,
      r.mois ? C.el('span', { text: t('bp.mois', { mois: libelleMois(r.mois) }) }) : null),
    tableau([t('doc.col_designation'), t('doc.col_montant')],
      [[[t(`categorie.${r.categorie}`), r.caisse ? t(`caisse.${r.caisse}`) : null, r.note || null].filter(Boolean).join(' — '), montant(r.montantDzd)]], { classeNum: [1] }),
    C.el('div', { class: 'document-total fort', id: 'document-montant' }, C.el('span', { text: t('bp.recu_total') }), C.el('span', { text: montant(r.montantDzd) })),
    lettres ? C.el('p', { class: 'document-lettres', id: 'document-lettres', text: t('bp.recu_lettres', { texte: lettres }) }) : null,
    C.el('p', { class: 'document-note', text: t('bp.recu_texte', { nom: r.employe.nom }) }),
    signatures(r.cachet),
    C.el('p', { class: 'document-pied', text: t('bp.confidentiel') }));
  return afficherDocument(feuille, { titre, boutonsExtra });
}

/** Bon de paiement A4 (admin) : numéro, date, bénéficiaire, montant en chiffres et en lettres, motif, mode, signatures, cachet. */
export function ouvrirBonPaiement(ctx, bon) {
  if (!autorise(ctx) || !bon) return null;
  const titre = t('bon.titre');
  const lettres = montantEnLettres(bon.montantDzd, langue());
  const feuille = C.el('article', { class: 'document-feuille', id: 'document-feuille', data: { numero: bon.numero } },
    enteteFeuille(bon.entreprise, ctx.reglages),
    C.el('h1', { class: 'document-titre', text: titre }),
    C.el('div', { class: 'document-meta' },
      C.el('span', { id: 'document-numero', text: t('doc.numero', { numero: bon.numero }) }),
      C.el('span', { id: 'bon-date', text: t('doc.date', { date: bon.date ? formatDate(bon.date) : '' }) })),
    tableau([t('bon.rubrique'), t('bon.valeur')], [
      [t('bon.beneficiaire'), bon.beneficiaire || '—'],
      [t('bon.motif'), [bon.categorie ? t(`categorie.${bon.categorie}`) : null, bon.motif || null].filter(Boolean).join(' — ') || '—'],
      [t('bon.mode'), bon.caisse ? t(`caisse.${bon.caisse}`) : '—'],
      bon.periode ? [t('bon.periode'), libelleMois(bon.periode)] : null,
    ].filter(Boolean), { classeNum: [] }),
    C.el('div', { class: 'document-total fort', id: 'bon-montant' }, C.el('span', { text: t('bon.montant') }), C.el('span', { text: montant(bon.montantDzd) })),
    lettres ? C.el('p', { class: 'document-lettres', id: 'bon-lettres', text: t('bon.lettres', { texte: lettres }) }) : null,
    C.el('div', { class: 'document-signature' },
      C.el('div', { text: t('bon.signature_beneficiaire') }),
      C.el('div', {}, C.el('span', { text: t('bon.signature_direction') }),
        bon.cachet ? C.el('img', { class: 'document-cachet', id: 'document-cachet', attrs: { src: bon.cachet, alt: t('cachet.alt') } }) : null)),
    C.el('p', { class: 'document-pied', text: t('bp.confidentiel') }));
  return afficherDocument(feuille, { titre });
}
