// =============================================================================
// src/ui/clients-offres.js — Catalogue des offres (sous-écran #/clients?vue=offres).
//
// Liste des offres (nom, prix, budget pub, durée) ; le responsable peut ajouter, modifier,
// désactiver/réactiver une offre (les règles Firestore réservent l'écriture à l'admin :
// l'équipe voit la liste en lecture seule). On ne supprime jamais une offre : on la désactive,
// pour que l'historique des sponsorings reste lisible.
// =============================================================================
import * as C from './composants.js';
import { t } from '../i18n/index.js';
import { formatDzd, formatUsd } from '../core/money.js';
import { MAX_DZD, MAX_USD_CENTS } from '../core/constants.js';
import { modaleSaisie, saisieDzd, saisieUsd, saisieEntier } from './clients-commun.js';

function validerOffre(v) {
  const e = [];
  if (v.nom && v.nom.length > 80) e.push({ champ: 'nom', code: 'trop_long' });
  const dzd = saisieDzd(v.prix);
  if (Number.isNaN(dzd)) e.push({ champ: 'prix', code: 'montant_invalide' });
  else if (dzd !== null && dzd < 0) e.push({ champ: 'prix', code: 'positif_attendu' });
  else if (dzd !== null && dzd > MAX_DZD) e.push({ champ: 'prix', code: 'trop_grand' });
  const usd = saisieUsd(v.budget);
  if (Number.isNaN(usd)) e.push({ champ: 'budget', code: 'montant_invalide' });
  else if (usd !== null && usd > MAX_USD_CENTS) e.push({ champ: 'budget', code: 'trop_grand' });
  const d = saisieEntier(v.duree);
  if (Number.isNaN(d)) e.push({ champ: 'duree', code: 'entier_attendu' });
  else if (d !== null && d < 1) e.push({ champ: 'duree', code: 'positif_attendu' });
  else if (d !== null && d > 365) e.push({ champ: 'duree', code: 'trop_grand' });
  return e;
}

export async function afficher(conteneur, ctx) {
  let actif = true;
  let repo = null;
  let offres = [];

  const entete = () => C.titreEcran(t('clients.offres_titre'), { retour: '#/clients' });

  const charger = async () => {
    if (!actif) return;
    C.actualiser(conteneur, () => [entete(), C.chargement()]);
    try {
      repo = (await import('../data/repo.js')).repos.offres;
      offres = (await repo.list()).sort((a, b) => String(a.nom ?? '').localeCompare(String(b.nom ?? ''), 'fr'));
      if (!actif) return;
      monter();
    } catch (e) {
      if (!actif) return;
      C.vider(conteneur).append(entete(), C.erreurLisible(e, { reessayer: charger }));
    }
  };

  async function editer(offre) {
    const nom = C.champ({ nom: 'nom', libelle: t('clients.offre_nom'), requis: true, valeur: offre?.nom ?? '', longueurMax: 80 });
    const prix = C.champ({ nom: 'prix', libelle: t('clients.offre_prix'), requis: true, inputmode: 'decimal', placeholder: t('fiche.montant_exemple'),
      valeur: offre ? String(offre.prixDzd) : '' });
    const budget = C.champ({ nom: 'budget', libelle: t('clients.offre_budget'), requis: true, inputmode: 'decimal', aide: t('clients.offre_budget_aide'),
      valeur: offre ? String(offre.budgetUsdCents / 100).replace('.', ',') : '' });
    const duree = C.champ({ nom: 'duree', libelle: t('clients.offre_duree'), requis: true, inputmode: 'numeric', valeur: offre ? String(offre.dureeJours) : '7' });
    const ok = await modaleSaisie({
      titre: offre ? t('clients.offre_modifier') : t('clients.offre_ajouter'), champs: [nom, prix, budget, duree],
      valider: validerOffre,
      onValider: async (v) => {
        const data = { nom: v.nom, prixDzd: saisieDzd(v.prix), budgetUsdCents: saisieUsd(v.budget), dureeJours: saisieEntier(v.duree) };
        if (offre) await repo.update(offre.id, data);
        else await repo.create({ ...data, actif: true });
      },
    });
    if (ok === true) { ctx.toast(t('clients.offre_ok'), 'succes'); await charger(); }
  }

  async function basculer(offre) {
    const desactiver = offre.actif !== false;
    const oui = await ctx.confirmer(
      t(desactiver ? 'clients.offre_desactiver_confirmer' : 'clients.offre_reactiver_confirmer', { nom: offre.nom }),
      { titre: t(desactiver ? 'clients.offre_desactiver' : 'clients.offre_reactiver'), ok: t(desactiver ? 'clients.offre_desactiver' : 'clients.offre_reactiver'), danger: desactiver });
    if (!oui) return;
    try {
      await repo.update(offre.id, { actif: !desactiver });
      ctx.toast(t('clients.offre_ok'), 'succes');
      await charger();
    } catch (e) { ctx.toast(C.messageErreur(e), 'erreur'); }
  }

  function monter() {
    const lignes = offres.map((o) => {
      const detail = t('clients.offre_detail', {
        prix: C.isoler(formatDzd(o.prixDzd)), budget: C.isoler(formatUsd(o.budgetUsdCents)), jours: o.dureeJours,
      });
      const ligne = C.ligneCliquable({
        id: `offre-${o.id}`, titre: o.nom, detail, ton: o.actif === false ? undefined : 'info',
        badge: o.actif === false ? C.badge(t('clients.offre_inactive'), 'neutre') : null,
        onClick: ctx.estAdmin ? () => editer(o) : undefined,
      });
      if (!ctx.estAdmin) return ligne;
      return C.el('div', { class: 'pile' }, ligne,
        C.bouton({ libelle: o.actif === false ? t('clients.offre_reactiver') : t('clients.offre_desactiver'), variante: 'secondaire', plein: true,
          id: `offre-bascule-${o.id}`, onClick: () => basculer(o) }));
    });
    C.vider(conteneur).append(...[
      entete(),
      ctx.estAdmin
        ? C.bouton({ libelle: t('clients.offre_ajouter'), icone: 'plus', taille: 'geant', plein: true, id: 'btn-offre-nouvelle', onClick: () => editer(null) })
        : C.el('p', { class: 'texte-discret', text: t('clients.offres_lecture_seule') }),
      C.liste(lignes, { etiquette: t('clients.offres_titre'), vide: C.etatVide({ titre: t('clients.offres_vide'), texte: ctx.estAdmin ? t('clients.offres_vide_admin') : t('clients.offres_vide_equipe'), icone: 'vide' }) }),
    ].filter(Boolean));
  }

  await charger();
  return () => { actif = false; };
}

export const rendre = afficher;
