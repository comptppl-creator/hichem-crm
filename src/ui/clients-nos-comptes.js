// =============================================================================
// src/ui/clients-nos-comptes.js — « Clients › Nos comptes à sponsoriser » (#/clients?vue=nos-comptes).
// Nos comptes sont des fiches clients marquées `compteNous` : sponsorisés avec les mêmes écrans (durée fixe ou ouvert),
// jamais facturés. Ici : ajout (admin), dépensé par compte, retour sur investissement (admin). L'équipe ne voit que des dollars.
// =============================================================================
import * as C from './composants.js';
import { t, formatDate } from '../i18n/index.js';
import { formatUsd, formatDzd, entier } from '../core/money.js';
import { estCompteNous, retourPub } from '../core/nos-comptes.js';
import { moisDe, ajouterJours } from '../core/dates.js';
import { STATUTS_REALISES } from '../core/constants.js';
import { modaleSaisie, lienFiche } from './clients-commun.js';

export async function afficher(conteneur, ctx) {
  let actif = true;
  let M = null;
  let d = null;
  const entete = () => C.titreEcran(t('nc.titre'), { retour: '#/clients', sousTitre: t('nc.aide') });

  const charger = async () => {
    if (!actif) return;
    C.vider(conteneur).append(entete(), C.chargement());
    try {
      M = await import('../data/metier.js');
      // Depuis le 1er du mois dernier : le mois en cours et les mêmes jours du mois précédent.
      const depuis = `${moisDe(ajouterJours(`${moisDe(ctx.today())}-01`, -1))}-01`;
      d = await M.chargerNosComptes({ admin: ctx.estAdmin, depuis });
      if (actif) monter();
    } catch (e) {
      if (actif) C.vider(conteneur).append(entete(), C.erreurLisible(e, { reessayer: charger }));
    }
  };

  async function ajouter() {
    const nom = C.champ({ nom: 'nom', libelle: t('nc.nom'), requis: true, longueurMax: 80 });
    const instagram = C.champ({ nom: 'instagram', libelle: t('nc.instagram'), longueurMax: 60 });
    const ok = await modaleSaisie({
      titre: t('nc.ajouter'), champs: [nom, instagram],
      onValider: async (v) => { await M.creerClient({ nom: v.nom, instagram: v.instagram ?? '', compteNous: true }); },
    });
    if (ok === true) { ctx.toast(t('commun.enregistre'), 'succes'); await charger(); }
  }

  async function retirer(compte) {
    if (!(await ctx.confirmer(t('nc.retirer_confirmer', { compte: compte.nom }), { ok: t('nc.retirer') }))) return;
    try { await M.marquerCompteNous(compte.id, false); await charger(); } catch (e) { ctx.toast(C.messageErreur(e), 'erreur'); }
  }

  function carteCompte(compte) {
    const siens = d.operations.filter((o) => o.clientId === compte.id && STATUTS_REALISES.includes(o.statut))
      .sort((a, b) => String(b.jourExecution).localeCompare(String(a.jourExecution)));
    const total = siens.reduce((s, o) => s + entier(o.budgetUsdCents), 0);
    return C.carte({
      id: `nc-${compte.id}`, titre: compte.nom, sousTitre: compte.instagram || null,
      enfants: [
        C.lienBouton({ libelle: t('nc.sponsoriser'), lien: lienFiche(compte.id), variante: 'principal', plein: true, id: `nc-sponsoriser-${compte.id}` }),
        C.el('p', { class: 'texte-discret', id: `nc-total-${compte.id}`, text: t('nc.historique', { montant: C.isoler(formatUsd(total)) }) }),
        siens.length ? C.liste(siens.slice(0, 10).map((o) => C.ligneCliquable({ id: `nc-op-${o.id}`, titre: formatDate(o.jourExecution), detail: C.isoler(formatUsd(entier(o.budgetUsdCents))) })),
          { etiquette: compte.nom }) : null,
        ctx.estAdmin ? C.bouton({ libelle: t('nc.retirer'), variante: 'discret', id: `nc-retirer-${compte.id}`, onClick: () => retirer(compte) }) : null,
      ].filter(Boolean),
    });
  }

  function carteRetour() {
    const [mois, avant] = retourPub(d, ctx.today());
    const ligne = (libelle, x, id) => C.el('div', { id },
      C.el('strong', { text: libelle }),
      C.el('p', { class: 'texte-discret', text: t('nc.roi_ligne', { pub: C.isoler(formatDzd(x.pubDzd)), ventes: C.isoler(formatDzd(x.ventesDzd)), nouveaux: x.nouveaux, ratio: x.ratio }) }));
    return C.carte({ id: 'nc-roi', titre: t('nc.roi'), enfants: [ligne(t('nc.ce_mois'), mois, 'nc-roi-mois'), ligne(t('nc.avant'), avant, 'nc-roi-avant')] });
  }

  function monter() {
    const comptes = d.clients.filter((c) => estCompteNous(c) && !c.archive).sort((a, b) => a.nom.localeCompare(b.nom));
    C.vider(conteneur).append(entete(),
      ...(ctx.estAdmin ? [C.bouton({ libelle: t('nc.ajouter'), variante: 'secondaire', plein: true, id: 'nc-ajouter', onClick: ajouter }), carteRetour()] : []),
      ...(comptes.length ? comptes.map(carteCompte) : [C.etatVide({ titre: t('nc.vide'), texte: t('nc.vide_texte'), icone: 'vide' })]));
  }

  await charger();
  return () => { actif = false; };
}
