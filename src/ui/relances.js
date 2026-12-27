// =============================================================================
// src/ui/relances.js — « Relances tracées » : marquer l'issue + section « Relances » de la fiche client (D43, §36).
//   marquerIssueRelance(ctx, relance) → Promise<bool>   (fenêtre : issue, date promise, note ; une seule fois)
//   sectionRelancesClient(ctx, {clientId, client, apres}) → {el, demarrer}   (onglet de la fiche : pages numérotées, récent d'abord)
//   libelleBadgeRetour(badge) → string   (« Relancé il y a 2 jours, pas de réponse »)
// Lecture (data/relances.js) : au plus 100 relances du client, une lecture à la 1re ouverture de l'onglet. Tout en textContent.
// =============================================================================
import * as C from './composants.js';
import { t, formatDate } from '../i18n/index.js';
import { formatDzd } from '../core/money.js';
import { ISSUES, NOTE_MAX, PROMESSE_MAX_JOURS, validerIssue, descriptionRelance, peutMarquerIssue, trierRelances } from '../core/relances.js';
import { estJour, ajouterJours } from '../core/dates.js';
import { modaleSaisie } from './clients-commun.js';
import { listePaginee } from './pagination.js';
import { feter } from './fete.js';

const unite = (n) => t(n === 1 ? 'relances.jour' : 'relances.jours');

/** {cle, vars} (core/relances.badgeRetour) → texte du badge. */
export function libelleBadgeRetour({ cle, vars }) {
  return t(`relances.badge.${cle}`, { n: vars.n, unite: unite(vars.n), date: vars.date && estJour(vars.date) ? formatDate(vars.date) : '' });
}

/** Fenêtre « Marquer l'issue » : une seule fois (les règles refusent une seconde marque). true = enregistrée. */
export async function marquerIssueRelance(ctx, relance) {
  const issue = C.champ({ nom: 'issue', libelle: t('relances.issue_champ'), type: 'select', requis: true,
    options: ISSUES.map((i) => ({ valeur: i, libelle: t(`relances.choix.${i}`) })) });
  const date = C.champ({ nom: 'promesse', libelle: t('relances.issue_date'), type: 'date', requis: true, min: ctx.today(), max: ajouterJours(ctx.today(), PROMESSE_MAX_JOURS) });
  const note = C.champ({ nom: 'note', libelle: t('relances.issue_note'), type: 'textarea', lignes: 3, longueurMax: NOTE_MAX });
  issue.input.id = 'relance-issue';
  date.input.id = 'relance-promesse';
  note.input.id = 'relance-note';
  const maj = () => { date.el.hidden = issue.lire() !== 'promis'; };
  maj();
  issue.input.addEventListener('change', maj);
  const ok = await modaleSaisie({
    titre: t('relances.issue_titre'), champs: [issue, date, note], ok: t('bouton.enregistrer'),
    contenu: [C.el('p', { class: 'modale-texte', text: `${relance.clientNom ?? ''}` }), C.el('p', { class: 'texte-discret', text: t('relances.issue_aide') })],
    valider: (v) => (validerIssue({ issue: v.issue, promesse: v.promesse, note: v.note }, ctx.today()).erreurs ?? []),
    onValider: async (v) => { await (await import('../data/relances.js')).marquerIssue(relance.id, { issue: v.issue, promesse: v.promesse, note: v.note }, ctx.today()); },
  });
  if (ok === true) ctx.toast(t('relances.issue_ok'), 'succes');
  return ok === true;
}

function ligne(ctx, r, client, apres) {
  const d = descriptionRelance(r, client, ctx.now());
  const titre = d.type === 'paiement' ? t('relances.ligne.paiement', { montant: C.isoler(formatDzd(d.montantDzd)) }) : t('relances.ligne.resultats');
  const issue = d.issue === '' ? t('relances.issue.aucune')
    : t(`relances.issue.${d.issue}`, { date: d.promesse ? formatDate(d.promesse) : '' });
  const detail = [t('relances.detail', { date: d.jour ? formatDate(d.jour) : '—', auteur: d.auteur || '—' }), issue,
    d.type === 'paiement' && d.etat !== 'sans_objet' ? t(`relances.etat.${d.etat}`) : null, d.note || null].filter(Boolean).join(' · ');
  const peut = peutMarquerIssue(r, { uid: ctx.session?.uid ?? null, estAdmin: !!ctx.estAdmin });
  return C.ligneCliquable({
    id: `relance-${r.id}`, titre, detail, ton: d.etat === 'a_reprendre' ? 'alerte' : (d.etat === 'resolue' ? 'bon' : undefined),
    action: peut ? { libelle: t('relances.bouton_issue'), variante: 'secondaire', onClick: async () => { if (await marquerIssueRelance(ctx, r)) { feter(ctx, { type: 'tache', cle: `relances:${r.clientId}` }); await apres?.(); } } } : null,
  });
}

/** Onglet « Relances » de la fiche client : lecture à la demande, liste à pages numérotées. */
export function sectionRelancesClient(ctx, { clientId, client, apres, sourcesIds = [] }) {
  const zone = C.el('div', { class: 'pile' });
  let demarre = false;
  const charger = async () => {
    C.vider(zone).append(C.chargement());
    try {
      const M = await import('../data/relances.js');
      const relances = trierRelances(await M.chargerRelancesClient(clientId, sourcesIds));
      const liste = listePaginee({ id: 'relances', items: relances, etiquette: t('relances.etiquette'),
        vide: C.el('p', { class: 'texte-discret', id: 'relances-vide', text: t('relances.vide') }),
        rendreLigne: (r) => ligne(ctx, r, client, async () => { await charger(); await apres?.(); }) });
      C.vider(zone).append(...[liste.el, relances.length >= M.MAX_RELANCES_CLIENT ? C.el('p', { class: 'texte-discret', text: t('relances.plafond') }) : null].filter(Boolean)); // (append(null) écrirait « null »)
    } catch (e) { C.vider(zone).append(C.erreurLisible(e, { reessayer: charger })); }
  };
  return { el: zone, demarrer: () => { if (demarre) return; demarre = true; charger(); } };
}
