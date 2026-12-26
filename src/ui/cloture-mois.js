// =============================================================================
// src/ui/cloture-mois.js — Lot 4 : « Clôture du mois » (route #/cloture, ADMIN). Totaux figés, mois verrouillé ;
// une erreur dans un mois clos se corrige par une écriture inverse (motif obligatoire), jamais en modifiant.
// =============================================================================
import * as C from './composants.js';
import { t, formatDate } from '../i18n/index.js';
import { bornesMois } from '../core/dates.js';
import { formatDzd } from '../core/money.js';
import { moisACloturer } from '../core/cloture-mois.js';
import { modaleSaisie } from './clients-commun.js';
import { blocTotaux, lignesEcritures, libMois } from './comptable-commun.js';

export async function afficher(conteneur, ctx) {
  let actif = true;
  const D = await import('../data/cloture-mois.js');
  let choisi = null;

  const charger = async () => {
    if (!actif) return;
    C.vider(conteneur).append(C.chargement());
    try {
      const reglages = await ctx.rafraichirReglages();
      const mois = moisACloturer(reglages, ctx.today());
      const [clotures, apercu] = await Promise.all([D.listerClotures({ avecPrive: true }), mois ? D.preparerCloture(mois) : null]);
      if (!actif) return;
      if (!clotures.some((c) => c.mois === choisi)) choisi = clotures[0]?.mois ?? null;
      const corrections = choisi ? await carteCorrections(D, ctx, choisi, clotures, (m) => { choisi = m; return charger(); }, charger) : null;
      if (!actif) return;
      C.vider(conteneur).append(...[
        C.titreEcran(t('cm.titre'), { sousTitre: t('cm.sous_titre'), retour: '#/argent' }),
        mois ? carteACloturer(D, ctx, mois, apercu, charger) : C.carte({ id: 'cm-a-jour', enfants: [C.el('p', { text: t('cm.a_jour') })] }),
        ...clotures.map((c) => C.blocDetails(t('cm.clos_titre', { mois: libMois(c.mois) }), [blocTotaux(c, c.prive, c.mois)])),
        corrections,
      ].filter(Boolean));
    } catch (e) {
      if (actif) C.vider(conteneur).append(C.erreurLisible(e, { reessayer: charger }));
    }
  };
  await charger();
  return () => { actif = false; };
}

function carteACloturer(D, ctx, mois, apercu, recharger) {
  const bouton = C.bouton({
    libelle: t('cm.cloturer', { mois: libMois(mois) }), plein: true, id: 'btn-cloturer',
    onClick: async () => {
      if (!(await ctx.confirmer(t('cm.confirmer', { mois: libMois(mois) }), { titre: t('cm.confirmer_titre'), ok: t('cm.confirmer_ok'), danger: true }))) return;
      try {
        await D.cloturerMois(mois);
        ctx.toast(t('cm.fait', { mois: libMois(mois) }), 'succes');
        await recharger();
      } catch (e) { ctx.toast(C.messageErreur(e), 'erreur'); }
    },
  });
  return C.carte({ id: 'cm-a-cloturer', titre: t('cm.a_cloturer', { mois: libMois(mois) }), sousTitre: t('cm.apercu'),
    enfants: [
      // Nouveau départ des caisses APRÈS ce mois : les montants « en fin de mois » sont ceux du départ, pas ceux du mois.
      (ctx.reglages?.caisses?.depuis ?? '') > bornesMois(mois).au
        ? C.el('p', { class: 'champ-erreur', id: 'cm-avert-depart', attrs: { role: 'alert' }, text: t('cm.avert_depart') }) : null,
      blocTotaux(apercu.totaux, apercu.prive, 'apercu'), bouton].filter(Boolean) });
}

async function carteCorrections(D, ctx, mois, clotures, choisir, recharger) {
  const [ecritures, vus] = await Promise.all([D.ecrituresDuMois(mois, { avecSponsorings: true }), D.dejaContrepassees(mois)]);
  const champMois = C.champ({ nom: 'mois', libelle: t('cm.mois_clos'), type: 'select', valeur: mois,
    options: clotures.map((c) => ({ valeur: c.mois, libelle: libMois(c.mois) })) });
  champMois.input.addEventListener('change', () => { if (champMois.input.value) choisir(champMois.input.value); });
  const inverser = async (col, x, titre) => {
    const motif = C.champ({ nom: 'motif', libelle: t('cm.motif'), requis: true, longueurMax: 300 });
    const ok = await modaleSaisie({
      titre: t('cm.inverse_titre'), ok: t('cm.inverse_ok'), champs: [motif],
      contenu: [C.el('p', { class: 'modale-texte', text: titre }), C.el('p', { class: 'texte-discret', text: t('cm.inverse_aide') })],
      onValider: async (v) => { await D.contrepasser(col, x.id, v.motif); return true; },
    });
    if (ok === true) { ctx.toast(t('cm.inverse_fait'), 'succes'); await recharger(); }
  };
  // Remboursements (annulation) et mouvements de caisse (mouvement opposé) ont déjà leur propre écriture inverse.
  const lignes = lignesEcritures(ecritures, {
    cols: ['operations', 'ventes', 'encaissements', 'depenses', 'achatsUsd'],
    action: (col, x, titre) => (x.inverseDe || vus.has(`${col}/${x.id}`) ? null
      : { libelle: t('cm.inverser'), onClick: () => inverser(col, x, titre) }),
  });
  return C.carte({ id: 'cm-corrections', titre: t('cm.corriger_titre'), sousTitre: t('cm.corriger_aide'),
    enfants: [champMois.el, C.liste(lignes, { etiquette: t('cm.corriger_titre'), vide: C.etatVide({ titre: t('cm.vide') }) })] });
}
