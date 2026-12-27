// =============================================================================
// src/ui/site-rembourse.js — « Remboursé » sur l'alerte d'argent d'une réservation du site annulée (§39), équipe et admin.
// Une confirmation courte ; « Rendre l'avance » est enregistré (ou seulement retrouvé), puis l'alerte disparaît pour tous.
// =============================================================================
import * as C from './composants.js';
import { t, formatDate } from '../i18n/index.js';
import { formatDzd } from '../core/money.js';
import { CAISSES_REMBOURSEMENT } from '../core/remboursements.js';
import { modaleSaisie, saisieDzd } from './clients-commun.js';

const montant = (n) => C.isoler(formatDzd(n));
const texte = (cle, vars) => C.el('p', { class: 'modale-texte', text: t(cle, vars) });
const boutons = (ok) => [{ libelle: ok, valeur: true, variante: 'principal' }, { libelle: t('bouton.annuler'), valeur: false, variante: 'discret' }];

/** Choix du client quand la commande n'est reliée à aucune fiche (0 ou plusieurs numéros identiques). Renvoie l'id ou null. */
async function choisirClient(site, orderId, p) {
  const c = p.commande;
  const nom = c.client.nom || c.client.telephone;
  const champ = p.possibles.length
    ? C.champ({ nom: 'clientId', libelle: t('site.rembourse.client'), type: 'select', requis: true, valeur: p.possibles[0].id,
      options: p.possibles.map((x) => ({ valeur: x.id, libelle: `${x.nom} · ${x.telephone ?? ''}` })) })
    : null;
  const ok = await C.ouvrirModale({ titre: t('site.rembourse.titre'),
    contenu: [texte(champ ? 'site.rembourse.client_choisir' : 'site.rembourse.client_creer', { client: nom }), champ?.el].filter(Boolean),
    boutons: boutons(t(champ ? 'bouton.confirmer' : 'site.rembourse.creer_client')) });
  if (ok !== true) return null;
  return champ ? champ.lire() : site.creerClient(orderId);
}

/** Déroule la confirmation. `apres()` est appelé quand l'alerte vient d'être fermée (ou l'était déjà). */
export async function marquerRembourse(ctx, site, orderId, { apres } = {}) {
  const fini = async (message) => { ctx.toast(message, 'succes'); if (apres) await apres(); };
  try {
    let p = await site.preparerRemboursement(orderId);
    if (p?.cas === 'choisir_client') {
      const clientId = await choisirClient(site, orderId, p);
      if (!clientId) return;
      p = await site.preparerRemboursement(orderId, { clientId });
    }
    if (!p) return;
    if (p.cas === 'ferme') { await fini(t('site.rembourse.deja_ferme')); return; }

    if (p.cas === 'rien') {
      const ok = await C.ouvrirModale({ titre: t('site.rembourse.titre'), contenu: [texte(`site.rembourse.rien.${p.raison}`)], boutons: boutons(t('site.rembourse.fermer_alerte')) });
      if (ok !== true) return;
      await site.fermerSansEcriture(orderId, { clientId: p.client?.id ?? null });
      await fini(t('site.rembourse.ferme'));
      return;
    }

    if (p.cas === 'deja') {
      const r = p.remboursement;
      const choix = await C.ouvrirModale({ titre: t('site.rembourse.titre'),
        contenu: [texte('site.rembourse.deja', { montant: montant(r.montantDzd), date: formatDate(r.date), caisse: t(`caisse.${r.caisse}`) })],
        boutons: [{ libelle: t('site.rembourse.fermer_alerte'), valeur: 'fermer', variante: 'principal' },
          p.montantMax > 0 ? { libelle: t('site.rembourse.autre'), valeur: 'autre', variante: 'secondaire' } : null,
          { libelle: t('bouton.annuler'), valeur: null, variante: 'discret' }].filter(Boolean) });
      if (choix === 'fermer') { await site.fermerSansEcriture(orderId, { remboursement: r }); await fini(t('site.rembourse.ferme')); return; }
      if (choix !== 'autre') return;
    }

    const champMontant = C.champ({ nom: 'montantDzd', libelle: t('rb.montant'), requis: true, inputmode: 'decimal', valeur: String(p.montantMax),
      aide: t('rb.montant_aide', { montant: montant(p.montantMax) }) });
    const champCaisse = C.champ({ nom: 'caisse', libelle: t('rb.caisse'), type: 'select', requis: true, valeur: p.caisse,
      options: CAISSES_REMBOURSEMENT.map((c) => ({ valeur: c, libelle: t(`caisse.${c}`) })) });
    let resultat = null;
    const ok = await modaleSaisie({
      titre: t('site.rembourse.titre'), ok: t('site.rembourse.ok'), champs: [champMontant, champCaisse],
      contenu: [texte('site.rembourse.texte', { client: p.client.nom }), p.dateAcompte ? texte('site.rembourse.acompte_aussi', { montant: montant(p.commande.acompteDzd), date: formatDate(p.dateAcompte) }) : null].filter(Boolean),
      valider: (v) => {
        const n = saisieDzd(v.montantDzd);
        if (!Number.isInteger(n) || n < 1) return [{ champ: 'montantDzd', code: 'montant_invalide' }];
        return n > p.montantMax ? [{ champ: 'montantDzd', code: 'trop_grand', message: t('rb.erreur_plafond', { montant: montant(p.montantMax) }) }] : [];
      },
      onValider: async (v) => {
        resultat = await site.rembourser(orderId, { clientId: p.client.id, montantDzd: saisieDzd(v.montantDzd), caisse: v.caisse,
          motif: t('site.rembourse.motif', { reference: p.commande.ref || orderId }) });
        return true;
      },
    });
    if (ok !== true) return;
    await fini(t(resultat?.fait ? 'site.rembourse.enregistre' : 'site.rembourse.deja_ferme'));
  } catch (e) {
    ctx.toast(C.messageErreur(e), 'erreur');
  }
}
