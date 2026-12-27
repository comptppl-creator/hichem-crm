// =============================================================================
// src/ui/clients-nos-comptes.js — « Clients › Nos comptes à sponsoriser » (#/clients?vue=nos-comptes).
// Notre propre pub : dollars + date → dépense « Pub pour nous » en caisse usdt (ni client, ni vente, ni dette).
// L'équipe voit les dollars, jamais les DA ni le taux d'achat. Annulation (admin) par écriture inverse.
// =============================================================================
import * as C from './composants.js';
import { t, formatDate } from '../i18n/index.js';
import { formatUsd } from '../core/money.js';
import { depenseCompte, erreursLancement, lancementsDe } from '../core/nos-comptes.js';
import { modaleSaisie, saisieUsd } from './clients-commun.js';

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
      d = await M.chargerNosComptes();
      if (actif) monter();
    } catch (e) {
      if (actif) C.vider(conteneur).append(entete(), C.erreurLisible(e, { reessayer: charger }));
    }
  };

  async function editer(compte = {}) {
    const champ = (nom, libelle, extra = {}) => C.champ({ nom, libelle, valeur: compte[nom] ?? '', longueurMax: 80, ...extra });
    const champs = [champ('nom', t('nc.nom'), { requis: true }), champ('instagram', t('nc.instagram')), champ('facebook', t('nc.facebook'))];
    if (compte.id) {
      champs.push(C.champ({ nom: 'retirer', libelle: t('nc.retirer'), type: 'select', valeur: 'non',
        options: [{ valeur: 'non', libelle: t('nc.non') }, { valeur: 'oui', libelle: t('nc.oui') }] }));
    }
    const ok = await modaleSaisie({
      titre: compte.id ? t('nc.modifier') : t('nc.ajouter'), champs,
      onValider: async (v) => { await M.enregistrerNotreCompte({ id: compte.id, nom: v.nom, instagram: v.instagram ?? '', facebook: v.facebook ?? '', archive: v.retirer === 'oui' }); },
    });
    if (ok === true) { ctx.toast(t('commun.enregistre'), 'succes'); await charger(); }
  }

  async function lancer(compte) {
    const montant = C.champ({ nom: 'montant', libelle: t('nc.dollars'), requis: true, inputmode: 'decimal' });
    const date = C.champ({ nom: 'date', libelle: t('nc.date'), type: 'date', requis: true, valeur: ctx.today() });
    const id = `dep_${crypto.randomUUID().replaceAll('-', '').slice(0, 16)}`;     // un seul enregistrement, même après un nouvel essai
    const ok = await modaleSaisie({
      titre: t('nc.lancer_titre', { compte: compte.nom }), champs: [montant, date],
      valider: (v) => erreursLancement({ usdCents: saisieUsd(v.montant), date: v.date },
        { today: ctx.today(), depuis: d.reglages?.caisses?.depuis, verrouCompta: d.reglages?.verrouCompta }),
      onValider: async (v) => { await M.enregistrerDepense({ id, ...depenseCompte({ compte, usdCents: saisieUsd(v.montant), date: v.date, taux: d.taux }) }); },
    });
    if (ok === true) { ctx.toast(t('nc.lance_ok'), 'succes'); await charger(); }
  }

  async function annuler(dep) {
    const motif = C.champ({ nom: 'motif', libelle: t('nc.motif'), requis: true, longueurMax: 200 });
    const ok = await modaleSaisie({
      titre: t('nc.annuler_titre'), champs: [motif], danger: true, ok: t('nc.confirmer_annulation'),
      onValider: async (v) => { await M.annulerDepenseCompte(dep.id, v.motif); },
    });
    if (ok === true) { ctx.toast(t('nc.annule_ok'), 'succes'); await charger(); }
  }

  function carteCompte(compte) {
    const { lignes, totalUsdCents } = lancementsDe(compte.id, d.depenses);
    const pages = [compte.instagram && `Instagram : ${compte.instagram}`, compte.facebook && `Facebook : ${compte.facebook}`].filter(Boolean).join(' · ');
    return C.carte({
      id: `nc-${compte.id}`, titre: compte.nom, sousTitre: pages || null,
      enfants: [
        C.bouton({ libelle: t('nc.lancer'), variante: 'principal', plein: true, id: `nc-lancer-${compte.id}`, onClick: () => lancer(compte) }),
        C.el('p', { class: 'texte-discret', id: `nc-total-${compte.id}`, text: t('nc.total', { montant: C.isoler(formatUsd(totalUsdCents)) }) }),
        lignes.length ? C.liste(lignes.slice(0, 10).map((x) => C.ligneCliquable({
          id: `nc-dep-${x.id}`, titre: formatDate(x.date), detail: C.isoler(formatUsd(x.montantUsdCents)),
          badge: x.annule ? C.badge(t('nc.annule'), 'info') : null,
          action: ctx.estAdmin && !x.annule ? { libelle: t('nc.annuler'), variante: 'discret', onClick: () => annuler(x) } : null,
        })), { etiquette: compte.nom }) : null,
        ctx.estAdmin ? C.bouton({ libelle: t('nc.modifier'), variante: 'discret', id: `nc-modifier-${compte.id}`, onClick: () => editer(compte) }) : null,
      ].filter(Boolean),
    });
  }

  function monter() {
    const comptes = d.comptes.filter((c) => !c.archive).sort((a, b) => a.nom.localeCompare(b.nom));
    C.vider(conteneur).append(entete(),
      ...(ctx.estAdmin ? [C.bouton({ libelle: t('nc.ajouter'), variante: 'secondaire', plein: true, id: 'nc-ajouter', onClick: () => editer() })] : []),
      ...(comptes.length ? comptes.map(carteCompte) : [C.etatVide({ titre: t('nc.vide'), texte: t('nc.vide_texte'), icone: 'vide' })]));
  }

  await charger();
  return () => { actif = false; };
}
