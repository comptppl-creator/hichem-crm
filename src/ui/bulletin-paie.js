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
import { peutOuvrirBulletin } from '../core/bulletin-paie.js';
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

/** Blocs « fiche de paie professionnelle » (employeur, salarié, salaire déclaré, congés, charges patronales) : seulement ce qui est rempli. */
function blocsPro(b) {
  const p = b.pro;
  if (!p) return [];
  const kv = (id, titre, lignes) => {
    const l = lignes.filter(([, v]) => v !== '' && v !== null && v !== undefined);
    return l.length ? C.el('div', { class: 'document-bloc', id },
      C.el('h2', { class: 'document-sous-titre', text: titre }),
      tableau([t('bp.pro.rubrique'), t('bp.pro.valeur')], l, { classeNum: [] })) : null;
  };
  const e = p.employeur;
  const s = p.salarie;
  const dec = p.declare;
  return [
    kv('bulletin-employeur', t('bp.pro.employeur'), [
      [t('bp.pro.raison'), e.raisonSociale], [t('bp.pro.adresse'), e.adresse], [t('bp.pro.rc'), e.rc], [t('bp.pro.nif'), e.nif],
      [t('bp.pro.nis'), e.nis], [t('bp.pro.ai'), e.ai], [t('bp.pro.cnas_employeur'), e.cnas]]),
    kv('bulletin-salarie', t('bp.pro.salarie'), [
      [t('bp.pro.nom'), s.nom], [t('bp.pro.poste'), s.poste], [t('bp.pro.matricule'), s.matricule], [t('bp.pro.num_ss'), s.numSs],
      [t('bp.pro.contrat'), s.contrat], [t('bp.pro.entree'), s.dateEmbauche ? formatDate(s.dateEmbauche) : '']]),
    dec ? C.el('div', { class: 'document-bloc', id: 'bulletin-declare' },
      C.el('h2', { class: 'document-sous-titre', text: t('bp.pro.declare') }),
      tableau([t('doc.col_designation'), t('doc.col_montant')], [
        [t('bp.pro.brut'), montant(dec.brutDzd)], [t('bp.pro.cnas'), `− ${montant(dec.cnasDzd)}`], [t('bp.pro.irg'), `− ${montant(dec.irgDzd)}`],
        [t('bp.pro.net_declare'), montant(dec.netDzd)]], { classeNum: [1] }),
      dec.coherent ? null : C.el('p', { class: 'document-note', id: 'bulletin-ecart', text: t('bp.pro.ecart') }),
      C.el('p', { class: 'document-note', id: 'bulletin-patronal', text: t('bp.pro.patronal', { v: montant(p.chargesPatronalesDzd) }) })) : null,
    p.conges ? kv('bulletin-conges', t('bp.pro.conges'), [
      [t('bp.pro.conges_droit'), String(p.conges.droit)], [t('bp.pro.conges_pris'), String(p.conges.pris)], [t('bp.pro.conges_solde'), String(p.conges.solde)]]) : null,
  ].filter(Boolean);
}

export function ouvrirBulletin(ctx, b) {
  if (!autorise(ctx) || !b) return null;
  const titre = t('bp.titre');
  const lignes = [
    [t('equipe.paie.base'), montant(b.baseDzd)],
    [t('bp.primes'), montant(b.primesDzd)],
    b.joursAbsence ? [t('equipe.paie.absences', { n: b.joursAbsence }), `− ${montant(b.retenueAbsenceDzd)}`] : null,
    [t('bp.avances_deduites'), `− ${montant(b.retenueAvancesDzd)}`],
  ].filter(Boolean);
  const lettres = montantEnLettres(b.netDzd, langue());
  const feuille = C.el('article', { class: 'document-feuille', id: 'document-feuille', data: { numero: b.numero } },
    enteteFeuille(b.entreprise, ctx.reglages),
    C.el('h1', { class: 'document-titre', text: titre }),
    C.el('div', { class: 'document-meta' },
      C.el('span', { id: 'document-numero', text: t('doc.numero', { numero: b.numero }) }),
      C.el('span', { id: 'bulletin-mois', text: t('bp.mois', { mois: libelleMois(b.mois) }) })),
    C.el('div', { class: 'document-meta' }, C.el('span', { id: 'bulletin-employe', text: t('bp.employe', { nom: b.employe.nom }) }),
      b.employe.poste ? C.el('span', { id: 'bulletin-poste', text: t('bp.poste', { poste: b.employe.poste }) }) : null),
    ...blocsPro(b),
    tableau([t('doc.col_designation'), t('doc.col_montant')], lignes, { classeNum: [1] }),
    C.el('div', { class: 'document-total', id: 'bulletin-brut' }, C.el('span', { text: t('equipe.paie.brut') }), C.el('span', { text: montant(b.brutDzd) })),
    C.el('div', { class: 'document-total fort', id: 'bulletin-net' }, C.el('span', { text: t('equipe.paie.net') }), C.el('span', { text: montant(b.netDzd) })),
    lettres ? C.el('p', { class: 'document-lettres', id: 'bulletin-lettres', text: t('bp.lettres', { texte: lettres }) }) : null,
    C.el('div', { class: 'document-total', id: 'bulletin-paye' }, C.el('span', { text: t('equipe.paie.paye') }), C.el('span', { text: montant(b.payeDzd) })),
    C.el('div', { class: 'document-total', id: 'bulletin-reste' }, C.el('span', { text: t('equipe.paie.reste') }), C.el('span', { text: montant(b.resteDzd) })),
    b.paiements.length
      ? tableau([t('doc.col_date'), t('bp.paiement'), t('doc.col_montant')],
        b.paiements.map((p) => [formatDate(p.date), [t(`categorie.${p.categorie}`), p.caisse ? t(`caisse.${p.caisse}`) : null].filter(Boolean).join(' — '), montant(p.montantDzd)]),
        { classeNum: [2] })
      : C.el('p', { class: 'document-note', text: t('bp.aucun_paiement') }),
    signatures(b.cachet),
    C.el('p', { class: 'document-pied', text: t('bp.confidentiel') }));
  return afficherDocument(feuille, { titre });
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
