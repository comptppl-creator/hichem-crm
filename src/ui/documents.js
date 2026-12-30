// =============================================================================
// src/ui/documents.js — Documents imprimables : reçu / facture et relevé de compte.
//
//   ouvrirRecu(ctx, donnees)            donnees = core/documents.donneesRecu(…)
//   ouvrirReleve(ctx, {client, releve}) releve  = core/documents.releveClient(…)
//
// Le document s'affiche en plein écran par-dessus l'application (aucune route ni entrée de menu en plus).
// Boutons : Imprimer / Enregistrer en PDF (window.print : le navigateur propose « Enregistrer en PDF »),
// Envoyer par WhatsApp (reçu), Fermer. La feuille de style @media print (assets/app.css) n'imprime que la feuille.
// Aucun innerHTML : tout passe par composants.js (texte) ; aucun hasard : le numéro vient de core/documents.
// =============================================================================
import * as C from './composants.js';
import { t, formatDate, langue } from '../i18n/index.js';
import { formatDzd, formatUsd } from '../core/money.js';
import { lienWhatsAppDocument, enteteEntreprise } from '../core/documents.js';
import { montantEnLettres } from '../core/montant-lettres.js';
import { enteteEtendue, moyensPaiement } from '../core/reglages-sections.js';

const ID = 'document-imprimable';

const montant = (n) => C.isoler(formatDzd(n));

export function enteteFeuille(entreprise, reglages) {
  const e = entreprise ?? {};
  return C.el('header', { class: 'document-entete' },
    C.el('strong', { text: e.nom || t('app.nom') }),
    e.telephone ? C.el('span', { text: C.isoler(e.telephone) }) : null,
    e.adresse ? C.el('span', { text: e.adresse }) : null,
    enteteEtendue(reglages).lignes.map((l) => C.el('span', { text: l })));
}

/** « Comment payer » + mention légale, en bas d'un document (rien si rien n'est réglé). */
export function piedReglages(reglages) {
  const moyens = moyensPaiement(reglages);
  const { mention } = enteteEtendue(reglages);
  return [
    moyens.length ? C.el('div', { class: 'document-paiement', id: 'document-paiement' },
      C.el('strong', { text: t('doc.paiement_titre') }),
      moyens.map((m) => C.el('span', { text: `${t(`doc.paiement.${m.cle}`)} : ${m.valeur}` }))) : null,
    mention ? C.el('p', { class: 'document-note', id: 'document-mention', text: mention }) : null,
  ];
}

/** Affiche `feuille` dans l'écran d'impression, avec la barre de boutons ; renvoie la fonction de fermeture. */
export function afficherDocument(feuille, { titre, boutonsExtra = [], imprimable = true } = {}) {
  document.getElementById(ID)?.remove();
  const avant = document.activeElement;
  let ferme = false;
  setTimeout(() => { if (!ferme) window.addEventListener('hashchange', fermer); }, 0);
  const fermer = () => {
    if (ferme) return;
    window.removeEventListener('hashchange', fermer);
    ferme = true;
    document.removeEventListener('keydown', surTouche);
    ecran.remove();
    if (avant && avant.isConnected && typeof avant.focus === 'function') avant.focus();
  };
  const surTouche = (ev) => { if (ev.key === 'Escape') fermer(); };
  const imprimer = C.bouton({ libelle: t('doc.imprimer'), icone: 'check', plein: true, id: 'btn-doc-imprimer', onClick: () => window.print() });
  // imprimable: false — document bloqué par ses contrôles (ex. bulletin incohérent) : pas de bouton Imprimer.
  const barre = C.el('div', { class: 'document-barre no-print' },
    imprimable ? imprimer : null, ...boutonsExtra,
    C.bouton({ libelle: t('doc.fermer'), variante: 'discret', plein: true, id: 'btn-doc-fermer', onClick: fermer }));
  const ecran = C.el('div', { id: ID, class: 'document-ecran', attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-label': titre } }, barre, feuille);
  document.body.append(ecran);
  document.addEventListener('keydown', surTouche);
  if (imprimable) imprimer.focus();
  return fermer;
}

export const tableau = (entetes, lignes, { classeNum = [] } = {}) => C.el('table', { class: 'document-table' },
  C.el('thead', {}, C.el('tr', {}, entetes.map((h, i) => C.el('th', { class: classeNum.includes(i) ? 'num' : null, attrs: { scope: 'col' }, text: h })))),
  C.el('tbody', {}, lignes.map((l) => C.el('tr', {}, l.map((cell, i) => C.el('td', { class: classeNum.includes(i) ? 'num' : null, text: cell }))))));

function libelleLigneRecu(l) {
  if (l.cle === 'paiement') {
    const base = t('doc.ligne_paiement', { caisse: t(`caisse.${l.caisse}`) });
    const usd = l.caisse === 'usdt' && l.montantUsdCents ? ` (${C.isoler(formatUsd(l.montantUsdCents))})` : '';
    return [base + usd, l.libelle].filter(Boolean).join(' — ');
  }
  if (l.cle === 'vente') return [l.sousType ? t(`fiche.vente_type.${l.sousType}`) : null, l.libelle].filter(Boolean).join(' — ');
  const details = [
    l.plateforme ? t(`sponso.plateforme.${l.plateforme}`) : null,
    l.dureeJours ? t('doc.duree_jours', { n: l.dureeJours }) : null,
    l.debut ? t('doc.a_partir_du', { date: formatDate(l.debut) }) : null,
  ].filter(Boolean).join(' · ');
  return [l.libelle || t('doc.sponsoring'), details].filter(Boolean).join(' — ');
}

/** Phrase « Reste dû : … » ou « Compte soldé. » / « Avance : … ». */
function phraseReste(resteDuDzd) {
  if (resteDuDzd > 0) return t('doc.reste_du_phrase', { montant: montant(resteDuDzd) });
  if (resteDuDzd < 0) return t('doc.avance_phrase', { montant: montant(-resteDuDzd) });
  return t('doc.solde_phrase');
}

export function messageWhatsAppRecu(ctx, r) {
  return t('doc.wa_message', {
    client: r.client.nom, genre: t(r.type === 'encaissement' ? 'doc.type_recu' : 'doc.type_facture'), numero: r.numero,
    date: formatDate(r.date), montant: montant(r.montantDzd), reste: phraseReste(r.resteDuDzd),
    entreprise: r.entreprise.nom || ctx.reglages?.nomEntreprise || t('app.nom'),
  });
}

export function ouvrirRecu(ctx, r) {
  const estRecu = r.type === 'encaissement';
  const titre = t(estRecu ? 'doc.recu_titre' : 'doc.facture_titre');
  const lien = lienWhatsAppDocument(r.client.telephone, messageWhatsAppRecu(ctx, r));
  const wa = C.lienBouton({ libelle: t('doc.whatsapp'), lien, variante: 'secondaire', plein: true, id: 'btn-doc-whatsapp' });
  wa.target = '_blank';
  wa.rel = 'noopener noreferrer';
  const feuille = C.el('article', { class: 'document-feuille', id: 'document-feuille', data: { numero: r.numero } },
    enteteFeuille(r.entreprise, ctx.reglages),
    C.el('h1', { class: 'document-titre', text: titre }),
    C.el('div', { class: 'document-meta' },
      C.el('span', { id: 'document-numero', text: t('doc.numero', { numero: r.numero }) }),
      C.el('span', { text: t('doc.date', { date: formatDate(r.date) }) })),
    C.el('div', { class: 'document-meta' },
      C.el('span', { id: 'document-client', text: t('doc.client', { client: r.client.nom }) }),
      r.client.telephone ? C.el('span', { text: C.isoler(r.client.telephone) }) : null),
    tableau([t('doc.col_designation'), t('doc.col_montant')], r.lignes.map((l) => [libelleLigneRecu(l), montant(l.montantDzd)]), { classeNum: [1] }),
    C.el('div', { class: 'document-total fort', id: 'document-montant' },
      C.el('span', { text: t(estRecu ? 'doc.total_recu' : 'doc.total_facture') }), C.el('span', { text: montant(r.montantDzd) })),
    C.el('div', { class: 'document-total', id: 'document-reste' },
      C.el('span', { text: r.resteDuDzd < 0 ? t('doc.avance') : t('doc.reste_du') }), C.el('span', { text: montant(Math.abs(r.resteDuDzd)) })),
    // D51 : montant en lettres (même montant que le total ci-dessus, dans la langue de l'écran) ; rien si le montant est illisible
    montantEnLettres(r.montantDzd, langue())
      ? C.el('p', { class: 'document-lettres', id: 'document-lettres', text: t(estRecu ? 'doc.lettres_recu' : 'doc.lettres_facture', { texte: montantEnLettres(r.montantDzd, langue()) }) })
      : null,
    r.annule ? C.el('p', { class: 'document-note', text: t('doc.annule') }) : null,
    piedReglages(ctx.reglages),
    C.el('p', { class: 'document-pied', text: t('doc.merci') }));
  return afficherDocument(feuille, { titre, boutonsExtra: [wa] });
}

export function ouvrirReleve(ctx, { client, releve, reglages }) {
  const titre = t('doc.releve_titre');
  const entreprise = enteteEntreprise(reglages ?? ctx.reglages);
  const periode = releve.du || releve.au
    ? t('doc.periode', { du: releve.du ? formatDate(releve.du) : t('doc.debut'), au: releve.au ? formatDate(releve.au) : t('doc.aujourdhui') })
    : t('doc.periode_tout');
  const lignes = releve.lignes.map((l) => [
    l.date ? formatDate(l.date) : '',
    l.type === 'ouverture' ? t('fiche.h_ouverture')
      : l.type === 'encaissement' ? [t('doc.releve_paiement'), l.libelle].filter(Boolean).join(' — ')
        : l.type === 'remboursement' || l.type === 'remboursement_annule' ? [t(l.type === 'remboursement' ? 'rb.releve' : 'rb.releve_annule'), l.libelle].filter(Boolean).join(' — ')
        : [l.type === 'vente' ? t('doc.releve_vente') : null, l.libelle].filter(Boolean).join(' — '),
    l.debitDzd ? montant(l.debitDzd) : '', l.creditDzd ? montant(l.creditDzd) : '', montant(l.soldeDzd),
  ]);
  const feuille = C.el('article', { class: 'document-feuille', id: 'document-feuille' },
    enteteFeuille(entreprise, reglages ?? ctx.reglages),
    C.el('h1', { class: 'document-titre', text: titre }),
    C.el('div', { class: 'document-meta' },
      C.el('span', { id: 'document-client', text: t('doc.client', { client: client.nom }) }),
      client.telephone ? C.el('span', { text: C.isoler(client.telephone) }) : null),
    C.el('p', { class: 'document-note', id: 'document-periode', text: periode }),
    C.el('div', { class: 'document-total', id: 'releve-solde-debut' },
      C.el('span', { text: t('doc.solde_debut') }), C.el('span', { text: montant(releve.soldeDebutDzd) })),
    tableau([t('doc.col_date'), t('doc.col_operation'), t('doc.col_debit'), t('doc.col_credit'), t('doc.col_solde')],
      lignes.length ? lignes : [['', t('doc.releve_vide'), '', '', '']], { classeNum: [2, 3, 4] }),
    C.el('div', { class: 'document-total', id: 'releve-totaux' },
      C.el('span', { text: t('doc.total_debit') }), C.el('span', { text: montant(releve.totalDebitDzd) })),
    C.el('div', { class: 'document-total' },
      C.el('span', { text: t('doc.total_credit') }), C.el('span', { text: montant(releve.totalCreditDzd) })),
    C.el('div', { class: 'document-total fort', id: 'releve-solde-fin' },
      C.el('span', { text: releve.soldeFinDzd < 0 ? t('doc.solde_fin_avance') : t('doc.solde_fin') }),
      C.el('span', { text: montant(Math.abs(releve.soldeFinDzd)) })),
    piedReglages(reglages ?? ctx.reglages),
    C.el('p', { class: 'document-pied', text: t('doc.merci') }));
  return afficherDocument(feuille, { titre });
}
