// =============================================================================
// src/ui/anti-fautes.js — Bloc « anti-fautes de frappe » (lot 28, docs/ARCHITECTURE.md §27, D33).
//   • ligne calculée en direct : « 14,00 $ ÷ 5 jours = 2,80 $/jour » (division entière en centimes, core/anti-fautes) ;
//   • avertissements NON BLOQUANTS (jamais d'empêchement d'enregistrer) : offre inconnue, budget saisi par jour, taux incohérent ;
//     chacun propose « Corriger » (met les valeurs de l'offre la plus proche) et « C'est voulu » (masque pour CETTE saisie).
// Aucune lecture, aucune écriture : le bloc ne fait que lire les champs et, sur « Corriger », les réécrire. textContent seulement.
// =============================================================================
import * as C from './composants.js';
import { t } from '../i18n/index.js';
import { formatDzd, formatUsd, formatTaux } from '../core/money.js';
import { analyserSaisie, diviserCents, signatureSaisie } from '../core/anti-fautes.js';

const iso = (s) => C.isoler(s);

/**
 * @param offres        offres du catalogue (les actives servent de référence)
 * @param lire          () → { prixDzd, budgetUsdCents, dureeJours, taux } (typés ; null/NaN si vides ou illisibles)
 * @param appliquer     (offre) → écrit prix, budget et durée de l'offre dans le formulaire
 * @param tolerancePct  tolérance du contrôle de taux (défaut 8)
 * @param estAdmin      sans lui, le contrôle de taux ne montre ni le coût ni le taux d'achat
 */
export function blocAntiFautes({ offres, lire, appliquer, tolerancePct, estAdmin = false }) {
  const ligne = C.el('p', { class: 'texte-discret', id: 'ligne-par-jour', attrs: { role: 'status' } });
  const zone = C.el('div', { class: 'pile', id: 'anti-fautes', attrs: { role: 'status', 'aria-live': 'polite' } });
  const voulus = new Map();     // code → signature de la saisie pour laquelle l'employé a dit « c'est voulu »
  let dernier = '';

  const texte = (a, s) => {
    const o = a.offre ?? {};
    const base = { offre: o.nom ?? '', prix: iso(formatDzd(o.prixDzd)), budget: iso(formatUsd(o.budgetUsdCents)), jours: o.dureeJours, budgetO: iso(formatUsd(o.budgetUsdCents)) };
    switch (a.code) {
      case 'offre_inconnue': return t('af.offre_inconnue', base);
      case 'budget_par_jour':
        return a.sens === 'mult'
          ? t('af.par_jour_mult', { ...base, budget: iso(formatUsd(s.budgetUsdCents)), jours: s.dureeJours, total: iso(formatUsd(s.budgetUsdCents * s.dureeJours)) })
          : t('af.par_jour_div', { ...base, budget: iso(formatUsd(s.budgetUsdCents)), jours: s.dureeJours, unite: iso(formatUsd(o.budgetUsdCents)) });
      default: return !estAdmin ? t('af.prix_budget') : t('af.taux', { taux: formatTaux(a.vars?.taux), cout: iso(formatDzd(a.vars?.coutDzd)), prix: iso(formatDzd(a.vars?.prixDzd)) });
    }
  };

  function carte(a, s) {
    const actions = [];
    if (a.offre) {
      actions.push(C.bouton({ libelle: t('af.corriger'), variante: 'secondaire', plein: true, id: `af-corriger-${a.code}`,
        onClick: () => { appliquer(a.offre); maj(); } }));
    }
    actions.push(C.bouton({ libelle: t('af.voulu'), variante: 'discret', plein: true, id: `af-voulu-${a.code}`,
      onClick: () => { voulus.set(a.code, signatureSaisie(s)); maj(); } }));
    return C.el('div', { class: 'avertissement af-carte', id: `af-${a.code}`, data: { code: a.code } },
      C.icone('alerte', { taille: 22 }),
      C.el('div', { class: 'pile' }, C.el('span', { text: texte(a, s) }), C.el('div', { class: 'actions-grille' }, ...actions)));
  }

  function maj() {
    const s = lire();
    const parJour = Number.isSafeInteger(s.budgetUsdCents) && Number.isSafeInteger(s.dureeJours) ? diviserCents(s.budgetUsdCents, s.dureeJours) : null;
    ligne.textContent = parJour === null ? '' : t(s.dureeJours === 1 ? 'sponso.ligne_jour_1' : 'sponso.ligne_jour',
      { total: iso(formatUsd(s.budgetUsdCents)), jours: s.dureeJours, parJour: iso(formatUsd(parJour)) });
    const sig = signatureSaisie(s);
    const liste = analyserSaisie(s, { offres, tolerancePct }).filter((a) => voulus.get(a.code) !== sig);
    // Ne reconstruit le DOM que si l'affichage change (évite de voler le focus d'un bouton pendant la frappe).
    const cle = `${sig}|${s.taux ?? ''}|${liste.map((a) => `${a.code}:${a.offre?.id ?? ''}`).join(',')}`;
    if (cle === dernier) return;
    dernier = cle;
    zone.replaceChildren(...(liste.length
      ? [C.el('p', { class: 'texte-discret', text: t('af.titre') }), ...liste.map((a) => carte(a, s))]
      : []));
  }

  maj();
  return { el: C.el('div', { class: 'pile', id: 'bloc-anti-fautes' }, ligne, zone), maj };
}
