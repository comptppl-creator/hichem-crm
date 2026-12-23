// =============================================================================
// src/ui/observations-pub.js — Section « Dernière observation » (lot 18, mode observation) d'un sponsor.
//
// sectionObservations(ctx, {sponsor, sponsorType, lignes, paginateur}) → Node
//   paginateur : core/pagination-curseur (data/observations-pub.paginateurObservations), créé UNE fois par écran
//                par l'appelant : la 1re page (8 documents) est lue à l'ouverture, la suite seulement au clic.
// Contenu : carte résultat (fraîcheur à jour / périmée / jamais, statut plateforme, 3 chiffres : budget plateforme,
// dépensé, résultats ; bandeau d'écart de budget CRM ↔ plateforme si comparable, sinon « Non comparable : motif »),
// une ligne sur la dépense (comparée seulement sur la même période exacte), puis l'historique en pages numérotées (listeCurseur).
// Toute la carte et chaque ligne ouvrent le détail. Lecture seule : aucune écriture.
// =============================================================================
import * as C from './composants.js';
import { t, formatDate, formatHeure } from '../i18n/index.js';
import { jourDe } from '../core/dates.js';
import { carteResultat } from './carte-resultat.js';
import { listeCurseur } from './pagination.js';
import {
  fraicheur, budgetCrm, comparerBudget, comparerDepense, depenseCrmSponsorOuvert, formatMontantDevise, STATUTS_PROBLEME, TYPES_RESULTAT,
} from '../core/observations-pub.js';

const TON_FRAICHEUR = { a_jour: 'bon', perime: 'alerte', jamais: 'neutre' };
const montant = (cents, devise) => C.isoler(formatMontantDevise(cents, devise));
const signe = (cents, devise) => C.isoler(`${cents > 0 ? '+' : ''}${formatMontantDevise(cents, devise)}`);
const quand = (o) => (Number.isSafeInteger(o?.collecteLe) ? { date: formatDate(jourDe(o.collecteLe)), heure: formatHeure(o.collecteLe) } : { date: '—', heure: '' });
const periode = (o) => (o.periodeDu === o.periodeAu ? formatDate(o.periodeDu) : t('obs.periode_v', { du: formatDate(o.periodeDu), au: formatDate(o.periodeAu) }));
const libelleBudget = (o) => (o.budgetType ? t(`obs.budget.${o.budgetType}`) : t('obs.budget.inconnu'));
/** Clé de la liste fermée traduite ; une ancienne observation au texte libre reste lisible telle quelle (CRM interne). */
const typeObs = (o) => (TYPES_RESULTAT.includes(o.typeResultat) ? t(`track.type.${o.typeResultat}`) : (o.typeResultat || null));
const nombre = (n) => (Number.isSafeInteger(n) ? String(n) : '—');

/** Texte d'une comparaison {comparable, ecart, motif} (budget ou dépense). */
function texteComparaison(r, devise, quoi) {
  if (!r.comparable) return { texte: t('obs.non_comparable', { quoi: t(`obs.quoi.${quoi}`), motif: t(`obs.motif.${r.motif}`) }), ton: 'neutre' };
  const crm = montant(r.crmCents, devise);
  if (r.ecart.sens === 'egal') return { texte: t('obs.ecart_aucun', { quoi: t(`obs.quoi.${quoi}`), crm }), ton: 'bon' };
  const pct = r.ecart.pourcent === null ? '' : ` (${r.ecart.pourcent > 0 ? '+' : ''}${r.ecart.pourcent} %)`;
  return { texte: t('obs.ecart', { quoi: t(`obs.quoi.${quoi}`), ecart: signe(r.ecart.cents, devise) + pct, crm }), ton: 'alerte' };
}

export function sectionObservations(ctx, { sponsor, sponsorType = 'ouvert', lignes = [], paginateur }) {
  const zoneCarte = C.el('div', { id: 'obs-derniere' }, C.chargement());
  const zoneDepense = C.el('p', { class: 'texte-discret', id: 'obs-depense', hidden: true });

  const comparaisons = (o) => {
    const jour = Number.isSafeInteger(o.collecteLe) ? jourDe(o.collecteLe) : ctx.today();
    const budget = texteComparaison(comparerBudget(o, budgetCrm(sponsor, sponsorType, jour)), o.devise, 'budget');
    const crmDep = sponsorType === 'ouvert' ? depenseCrmSponsorOuvert(lignes, o.periodeDu, o.periodeAu) : null;
    const depense = texteComparaison(comparerDepense(o, crmDep), o.devise, 'depense');
    return { budget, depense };
  };

  async function detail(o) {
    const q = quand(o);
    const { budget, depense } = comparaisons(o);
    const kv = [
      [t('obs.d.plateforme'), t(`obs.plateforme.${o.plateforme}`)],
      [t('obs.d.statut'), t(`obs.statut.${o.statutPlateforme}`)],
      o.compteExterne ? [t('obs.d.compte'), o.compteExterne] : null,
      o.campagneId ? [t('obs.d.campagne'), o.campagneId] : null,
      o.annonceId ? [t('obs.d.annonce'), o.annonceId] : null,
      [libelleBudget(o), montant(o.budgetCents, o.devise)],
      [t('obs.d.depense', { periode: periode(o) }), montant(o.depenseCents, o.devise)],
      [t('obs.d.resultats'), [nombre(o.resultats), typeObs(o)].filter(Boolean).join(' ')],
      [t('obs.d.devise'), o.devise],
      [t('obs.d.collecte'), t('obs.collecte_le', q)],
      [t('obs.d.qualite'), t(`obs.qualite.${o.qualite}`)],
      o.erreur ? [t('obs.d.erreur'), o.erreur] : null,
      [t('obs.d.source'), t(`obs.source.${o.source}`)],
    ].filter(Boolean);
    await C.ouvrirModale({
      titre: t('obs.detail_titre'),
      contenu: [
        C.el('dl', { class: 'kv-liste', id: 'obs-detail' }, kv.map(([k, v]) => C.el('div', { class: 'kv' }, C.el('dt', { text: k }), C.el('dd', { text: v })))),
        C.el('p', { class: `carte ton-${budget.ton}`, text: budget.texte }),
        C.el('p', { class: 'texte-discret', text: depense.texte }),
        C.el('p', { class: 'texte-discret', text: t('obs.rappel_notions') }),
      ],
      boutons: [{ libelle: t('bouton.fermer'), variante: 'secondaire', valeur: null }],
    });
  }

  function dessinerCarte() {
    C.vider(zoneCarte);
    const items = paginateur.items;
    const o = items[0] ?? null;
    if (!o && paginateur.erreur) {
      zoneCarte.append(C.el('p', { class: 'texte-discret', id: 'obs-indisponible', text: t('obs.indisponible') }));
      zoneDepense.hidden = true;
      return;
    }
    const f = fraicheur(o, ctx.now());
    if (!o) {
      zoneCarte.append(carteResultat({ id: 'obs-carte', etat: { urgence: 'neutre' }, texteEtat: t('obs.fraicheur.jamais'),
        titre: t('obs.aucune'), sousTitre: t('obs.aucune_aide') }));
      zoneDepense.hidden = true;
      return;
    }
    const probleme = STATUTS_PROBLEME.includes(o.statutPlateforme);
    const { budget, depense } = comparaisons(o);
    zoneCarte.append(carteResultat({
      id: 'obs-carte',
      etat: { urgence: probleme ? 'danger' : TON_FRAICHEUR[f.etat] },
      texteEtat: t(`obs.fraicheur.${f.etat}`),
      titre: [t(`obs.plateforme.${o.plateforme}`), o.campagneId ?? o.annonceId].filter(Boolean).join(' · '),
      statut: t(`obs.statut.${o.statutPlateforme}`),
      sousTitre: [t('obs.collecte_le', quand(o)), t(`obs.qualite.${o.qualite}`)].join(' · '),
      chiffres: [
        { valeur: formatMontantDevise(o.budgetCents, o.devise), libelle: libelleBudget(o), ton: 'info' },
        { valeur: formatMontantDevise(o.depenseCents, o.devise), libelle: t('obs.depense', { periode: periode(o) }) },
        { valeur: nombre(o.resultats), libelle: typeObs(o) || t('obs.resultats') },
      ],
      bandeau: budget,
      onClick: () => detail(o),
    }));
    zoneDepense.textContent = depense.texte;
    zoneDepense.hidden = false;
  }

  const historique = listeCurseur({
    paginateur, id: 'obs-hist', etiquette: t('obs.historique'),
    vide: C.el('p', { class: 'texte-discret', text: t('obs.historique_vide') }),
    rendreLigne: (o) => {
      const q = quand(o);
      const probleme = STATUTS_PROBLEME.includes(o.statutPlateforme);
      return C.ligneCliquable({
        id: `obs-h-${o.id}`, ton: probleme ? 'danger' : (o.qualite === 'erreur' ? 'alerte' : undefined),
        titre: t('obs.ligne_titre', { ...q, statut: t(`obs.statut.${o.statutPlateforme}`) }),
        detail: [
          `${libelleBudget(o)} ${montant(o.budgetCents, o.devise)}`,
          `${t('obs.depense_court')} ${montant(o.depenseCents, o.devise)}`,
          `${t('obs.resultats')} ${nombre(o.resultats)}`,
          t(`obs.qualite.${o.qualite}`),
        ].join(' · '),
        onClick: () => detail(o),
      });
    },
    apresDessin: dessinerCarte,
  });

  const section = C.carte({
    id: 'obs-section', titre: t('obs.titre_section'), sousTitre: t('obs.sous_titre'),
    enfants: [zoneCarte, zoneDepense, C.blocDetails(t('obs.historique'), [historique.el])],
  });
  historique.demarrer().then(dessinerCarte, dessinerCarte);
  return section;
}
