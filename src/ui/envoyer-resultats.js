// =============================================================================
// src/ui/envoyer-resultats.js — « Envoyer les résultats » (lot 31, D34).
//   envoyerResultats(ctx, {client, sponsorId, fin}) → Promise<bool>   (true = WhatsApp ouvert)
//   telephoneValide(client) → bool  (même test que la relance)
// Même fenêtre que la relance : message prérempli, MODIFIABLE, wa.me ouvert au clic de l'employé (aucun envoi automatique,
// aucun appel externe). Le texte ne contient jamais de dollars / budget / marge : si l'employé en ajoute, l'ouverture est refusée.
// =============================================================================
import * as C from './composants.js';
import { t, formatDate } from '../i18n/index.js';
import { jourDe } from '../core/dates.js';
import { tracerSansBloquer } from './relances-trace.js';
import { preparerWhatsApp, LONGUEUR_MAX_MESSAGE } from '../core/modeles-wa.js';
import {
  messageResultats, gabaritResultats, observationsUtiles, contientMontantInterdit, langueMessage, LANGUES_MESSAGE,
} from '../core/message-resultats.js';

export const telephoneValide = (client) => preparerWhatsApp(client?.telephone, 'x').valide;

export async function envoyerResultats(ctx, { client, sponsorId, fin = null }) {
  let observations = [];
  try {
    const o = await import('../data/observations-pub.js');
    observations = await o.observationsDuSponsor(sponsorId);
  } catch { observations = []; }
  const gabarit = gabaritResultats(ctx.reglages);
  const agence = ctx.reglages?.nomEntreprise ?? t('app.nom');
  const construire = (langue) => messageResultats({ client: client.nom, observations, sponsorId, fin, today: ctx.today(), langue, gabarit, agence });
  const connue = langueMessage(client?.langue);
  const choixLangue = C.champ({
    nom: 'langueWa', libelle: t('res.langue'), type: 'select', valeur: connue,
    options: LANGUES_MESSAGE.map((l) => ({ valeur: l, libelle: t(`res.langue.${l}`) })),
  });
  const zone = C.champ({ nom: 'messageResultats', libelle: t('wa.message_label'), type: 'textarea', lignes: 6, longueurMax: LONGUEUR_MAX_MESSAGE, valeur: construire(connue).texte });
  zone.input.id = 'message-resultats';
  zone.input.dir = 'auto';
  choixLangue.input.addEventListener('change', () => zone.ecrire(construire(langueMessage(choixLangue.input.value)).texte));
  const lecture = () => preparerWhatsApp(client.telephone, zone.input.value);
  const valide = lecture().valide;
  const { principale } = observationsUtiles(observations, sponsorId);
  const r = await C.ouvrirModale({
    titre: t('res.titre', { client: client.nom }),
    contenu: [
      C.el('p', { class: 'texte-discret', id: 'res-etat', text: principale
        ? t('res.derniere', { date: Number.isSafeInteger(principale.collecteLe) ? formatDate(jourDe(principale.collecteLe)) : '—' })
        : t('res.aucune') }),
      choixLangue.el, zone.el,
      C.el('p', { class: 'texte-discret', text: t('res.aide') }),
      valide ? null : C.el('p', { class: 'champ-erreur', id: 'res-sans-numero', attrs: { role: 'alert' }, text: t('clients.relance_sans_numero') }),
    ],
    boutons: [{
      libelle: t('res.ouvrir'), variante: 'principal', valeur: 'wa', desactive: !valide, id: 'btn-resultats-whatsapp',
      avant: async () => {
        const w = lecture();
        if (!w.valide) return false;
        if (!w.message) { ctx.toast(t('wa.vide'), 'erreur'); return false; }
        if (contientMontantInterdit(w.message, { ignorer: [client.nom] })) { ctx.toast(t('res.interdit'), 'erreur'); return false; }
        window.open(w.lien, '_blank', 'noopener');
        await tracerSansBloquer(ctx, { type: 'resultats', client }); // D43 : trace best-effort, jamais bloquante
        return true;
      },
    }, { libelle: t('bouton.annuler'), variante: 'discret', valeur: null }],
  });
  if (r === 'wa') { ctx.toast(t('wa.ouvert'), 'succes'); return true; }
  return false;
}
