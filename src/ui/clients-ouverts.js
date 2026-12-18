// =============================================================================
// src/ui/clients-ouverts.js — « Clients › Ouverts » (D20) :
//   - sectionOuverts : sponsors ouverts vivants (actif, arrêté), un par ligne, lien vers l'écran du sponsor ;
//   - afficherConfirmer : #/clients?filtre=ouverts&vue=confirmer — jours encore « estimés » de tous les sponsors,
//     cases à cocher, « Tout sélectionner », « Confirmer la sélection » au montant prévu (data/sponsors-ouverts.confirmerLignes,
//     une transaction par sponsor). Pour un montant différent : écran du sponsor › « Confirmer ».
// =============================================================================
import * as C from './composants.js';
import { t, formatDate } from '../i18n/index.js';
import { entier, formatDzd, formatUsd } from '../core/money.js';
import { normaliser } from '../core/text.js';
import { budgetCourant } from '../core/sponsors-ouverts.js';
import { lienSponsorOuvert, modaleSaisie, saisieUsd } from './clients-commun.js';

export const LIEN_CONFIRMER = '#/clients?filtre=ouverts&vue=confirmer';

/** Carte « Sponsors ouverts » du filtre Ouverts. donnees = { sponsorsOuverts, lignesSo, clients }. */
export function sectionOuverts(ctx, donnees, { recherche = '' } = {}) {
  const clientsParId = new Map((donnees.clients ?? []).map((c) => [c.id, c]));
  const q = recherche ? normaliser(recherche) : '';
  const estimees = new Map();
  for (const l of donnees.lignesSo ?? []) if (l.statut === 'estime') estimees.set(l.sponsorId, (estimees.get(l.sponsorId) ?? 0) + 1);
  const nomDe = (s) => clientsParId.get(s.clientId)?.nom ?? s.clientNom ?? '';
  const liste = (donnees.sponsorsOuverts ?? [])
    .filter((s) => !q || normaliser(nomDe(s)).includes(q))
    .sort((a, b) => String(nomDe(a)).localeCompare(String(nomDe(b))) || (a.debut < b.debut ? 1 : -1));
  const total = [...estimees.values()].reduce((a, b) => a + b, 0);
  const lignes = liste.map((s) => {
    const p = budgetCourant(s, ctx.today());
    const n = estimees.get(s.id) ?? 0;
    return C.ligneCliquable({
      id: `ouvert-${s.id}`, lien: lienSponsorOuvert(s.id), ton: s.statut === 'actif' ? 'info' : 'alerte',
      titre: [nomDe(s), t(`sponso.plateforme.${s.plateforme}`)].filter(Boolean).join(' — '),
      detail: [p ? t('so.par_jour_court', { budget: C.isoler(formatUsd(p.budgetUsdCents)) }) : null,
        t('so.depuis', { date: formatDate(s.debut) }), n ? t('so.n_a_confirmer', { n }) : null].filter(Boolean).join(' · '),
      badge: C.badge(t(`so.statut.${s.statut}`), s.statut === 'actif' ? 'bon' : 'alerte'),
    });
  });
  return C.carte({
    id: 'sponsors-ouverts', titre: t('so.liste_titre', { n: liste.length }), sousTitre: t('so.liste_aide'),
    enfants: [
      total ? C.lienBouton({ libelle: t('so.confirmer_jours', { n: total }), lien: LIEN_CONFIRMER, variante: 'principal', plein: true, id: 'btn-vue-confirmer' }) : null,
      C.liste(lignes, { etiquette: t('so.liste_titre', { n: liste.length }),
        vide: C.etatVide({ titre: t('so.liste_vide'), texte: t('so.liste_vide_texte'), icone: 'vide' }) }),
    ].filter(Boolean),
  });
}

/** Vue « Confirmer les jours » (plein écran). */
export async function afficherConfirmer(conteneur, ctx) {
  let actif = true;
  let sod = null;
  let d = null;
  const choisis = new Set();
  const entete = () => C.titreEcran(t('so.vue_confirmer'), { retour: '#/clients?filtre=ouverts', sousTitre: t('so.vue_confirmer_aide') });

  const charger = async () => {
    if (!actif) return;
    C.vider(conteneur).append(entete(), C.chargement());
    try {
      const [ch, s] = await Promise.all([import('../data/chargements.js'), import('../data/sponsors-ouverts.js')]);
      sod = s;
      d = await ch.chargerSponsorsOuverts();
      if (!actif) return;
      choisis.clear();
      monter();
    } catch (e) {
      if (actif) C.vider(conteneur).append(entete(), C.erreurLisible(e, { reessayer: charger }));
    }
  };

  function monter() {
    const clientsParId = new Map((d.clients ?? []).map((c) => [c.id, c]));
    const soParId = new Map((d.sponsorsOuverts ?? []).map((s) => [s.id, s]));
    const estimees = (d.lignesSo ?? []).filter((l) => l.statut === 'estime' && soParId.has(l.sponsorId));
    if (estimees.length === 0) {
      C.vider(conteneur).append(entete(), C.etatVide({ titre: t('so.rien_a_confirmer'), icone: 'check', action: { libelle: t('so.retour_liste'), lien: '#/clients?filtre=ouverts' } }));
      return;
    }
    const cases = [];
    const bouton = C.bouton({ libelle: '', variante: 'principal', plein: true, taille: 'geant', id: 'btn-confirmer-selection', onClick: confirmer });
    const majBouton = () => {
      bouton.textContent = t('so.confirmer_selection', { n: choisis.size });
      bouton.disabled = choisis.size === 0;
    };
    const parSponsor = new Map();
    for (const l of estimees) parSponsor.set(l.sponsorId, [...(parSponsor.get(l.sponsorId) ?? []), l]);
    const groupes = [...parSponsor.entries()].map(([sponsorId, lignes]) => {
      const s = soParId.get(sponsorId);
      const nom = clientsParId.get(s.clientId)?.nom ?? s.clientNom ?? '';
      const items = [...lignes].sort((a, b) => (a.jour < b.jour ? -1 : 1)).map((l) => {
        const id = `case-${l.id}`;
        const input = C.el('input', { type: 'checkbox', id, class: 'ver-case', data: { ligne: l.id } });
        input.addEventListener('change', () => { if (input.checked) choisis.add(l.id); else choisis.delete(l.id); majBouton(); });
        cases.push({ input, id: l.id });
        // Comme l'ancien CRM : la dépense réelle d'un jour se saisit aussi ici (« Autre montant »).
        return C.el('div', { class: 'pile', id: `confirmer-${l.id}` },
          C.el('label', { class: 'ver-select', attrs: { for: id } }, input,
            C.el('span', { text: `${formatDate(l.jour)} — ${t('so.ligne_prevu_court', { prevu: C.isoler(formatUsd(l.estimeUsdCents)), montant: C.isoler(formatDzd(entier(l.dzd))) })}` })),
          C.bouton({ libelle: t('so.autre_montant'), variante: 'secondaire', plein: true, onClick: () => autreMontant(l) }));
      });
      return C.carte({
        id: `groupe-${sponsorId}`, titre: [nom, t(`sponso.plateforme.${s.plateforme}`)].filter(Boolean).join(' — '),
        enfants: [C.el('div', { class: 'pile' }, items), C.lienBouton({ libelle: t('so.voir_sponsor'), lien: lienSponsorOuvert(sponsorId), variante: 'discret', plein: true })],
      });
    });
    const tout = C.bouton({ libelle: t('so.tout_selectionner'), variante: 'secondaire', plein: true, id: 'btn-tout-selectionner', onClick: () => {
      const tous = cases.every((c) => c.input.checked);
      for (const c of cases) { c.input.checked = !tous; if (!tous) choisis.add(c.id); else choisis.delete(c.id); }
      majBouton();
    } });
    majBouton();
    C.vider(conteneur).append(entete(),
      C.el('p', { class: 'texte-discret', id: 'resume-confirmer', text: t('so.resume_confirmer', { n: estimees.length }) }),
      tout, ...groupes, bouton);
  }

  async function autreMontant(l) {
    const champ = C.champ({ nom: 'usd', libelle: t('so.depense_reelle'), requis: true, inputmode: 'decimal',
      valeur: String(entier(l.usdCents) / 100).replace('.', ','), aide: t('so.depense_reelle_aide', { prevu: C.isoler(formatUsd(l.estimeUsdCents)) }) });
    const ok = await modaleSaisie({
      titre: t('so.confirmer_jour', { date: formatDate(l.jour) }), champs: [champ], ok: t('so.confirmer'),
      valider: (v) => (Number.isSafeInteger(saisieUsd(v.usd)) ? [] : [{ champ: 'usd', code: 'montant_invalide' }]),
      onValider: async (v) => {
        const c = saisieUsd(v.usd);
        if (c > 2 * entier(l.estimeUsdCents) && !(await ctx.confirmer(t('so.depense_double', { montant: C.isoler(formatUsd(c)), prevu: C.isoler(formatUsd(l.estimeUsdCents)) }), { ok: t('bouton.confirmer') }))) return false;
        await sod.confirmerLigne(l.id, c);
        return true;
      },
    });
    if (ok === true) { ctx.toast(t('so.confirme_ok'), 'succes'); await charger(); }
  }

  async function confirmer() {
    if (choisis.size === 0) return;
    const parId = new Map((d.lignesSo ?? []).map((l) => [l.id, l]));
    const liste = [...choisis].map((id) => parId.get(id)).filter(Boolean).map((l) => ({ ligneId: l.id, usdCents: entier(l.estimeUsdCents) }));
    if (!(await ctx.confirmer(t('so.tout_confirmer_texte', { n: liste.length }), { titre: t('so.vue_confirmer'), ok: t('so.confirmer') }))) return;
    try {
      const r = await sod.confirmerLignes(liste);
      ctx.toast(t('so.confirmes_ok', { n: r.confirmees }), 'succes');
    } catch (e) {
      ctx.toast(C.messageErreur(e), 'erreur');
    }
    await charger();
  }

  await charger();
  return () => { actif = false; };
}
