// =============================================================================
// src/ui/rappel-vendredi.js — Rappel du vendredi 20h : achats USDT à transmettre à l'assistante (lot 36, §30, D36).
//
//   afficherRappelVendredi({ session, reglages, now, ecrire, memoire }) → Promise<'fait'|'reporte'|'ferme'|null>
//
// ADMIN : fenêtre BLOQUANTE (Échap sans effet, pas de clic à côté) : « Fait, envoyé » / « Reporter à demain »
//   (absent le dernier jour) / « Ouvrir la discussion avec l'assistante » (seulement si Réglages › lienAssistant est un
//   lien https ; jamais codé en dur). Les deux premiers écrivent settings/general.rappelVendredi (admin déjà autorisé).
// ÉQUIPE : simple fenêtre fermable, une fois par jour (mémoire locale du navigateur, aucune écriture), sans lien.
// Aucun appel externe : le lien n'est qu'une adresse ouverte par le clic de l'admin (nouvel onglet, noopener).
// =============================================================================
import * as C from './composants.js';
import { t } from '../i18n/index.js';
import { jourDe } from '../core/dates.js';
import {
  rappelVendrediDu, acquitterSemaine, reportJusquaDemain, afficherPourEmploye, lienHttpsValide,
} from '../core/rappel-vendredi.js';

export const CLE_VU = 'crm.rappelVendredi.vu';
/** Test seulement : désactive la fenêtre (les parcours e2e existants ne dépendent pas du jour réel). */
export const CLE_DESACTIVE = 'crm.sansRappelVendredi';

function lireMemoire(memoire, cle) { try { return memoire?.getItem(cle) ?? null; } catch { return null; } }
function ecrireMemoire(memoire, cle, v) { try { memoire?.setItem(cle, v); } catch { /* navigation privée : ignoré */ } }

/** Fenêtre à montrer maintenant ? (pur, sans DOM) → rappel ou null. */
export function rappelAMontrer({ session, reglages, maintenant, memoire = null }) {
  if (lireMemoire(memoire, CLE_DESACTIVE) === '1') return null;
  const rappel = rappelVendrediDu(maintenant, reglages?.rappelVendredi ?? null);
  if (!rappel) return null;
  if (session?.estAdmin) return rappel;
  return afficherPourEmploye(rappel, maintenant, lireMemoire(memoire, `${CLE_VU}.${session?.uid ?? ''}`)) ? rappel : null;
}

export function afficherRappelVendredi({ session, reglages, now, ecrire, memoire = null }) {
  const maintenant = now();
  const rappel = rappelAMontrer({ session, reglages, maintenant, memoire });
  if (!rappel) return Promise.resolve(null);
  const admin = !!session?.estAdmin;
  const lien = admin && lienHttpsValide(reglages?.lienAssistant) ? String(reglages.lienAssistant).trim() : null;

  return new Promise((resoudre) => {
    const avant = document.activeElement;
    const dlg = C.el('dialog', { class: 'modale rappel-vendredi', id: 'rappel-vendredi', aria: { labelledby: 'rappel-vendredi-titre' } });
    const erreur = C.el('p', { class: 'texte-discret', id: 'rappel-vendredi-erreur', attrs: { role: 'alert' }, hidden: true });
    let fini = false;
    const fermer = (valeur) => {
      if (fini) return;
      fini = true;
      try { dlg.close(); } catch { /* déjà fermée */ }
      dlg.remove();
      if (avant && avant.isConnected && typeof avant.focus === 'function') avant.focus();
      resoudre(valeur);
    };
    const enregistrer = (patch, valeur) => async () => {
      erreur.hidden = true;
      try { await ecrire({ rappelVendredi: patch }); fermer(valeur); }
      catch (e) { console.error(e); erreur.textContent = t('rappel_vendredi.erreur'); erreur.hidden = false; }
    };

    const actions = [];
    if (admin) {
      actions.push(C.bouton({ libelle: t('rappel_vendredi.fait'), variante: 'principal', plein: true, id: 'rappel-fait',
        onClick: enregistrer(acquitterSemaine(maintenant), 'fait') }));
      if (lien) {
        const a = C.el('a', { class: ['btn', 'btn-secondaire', 'btn-plein'], id: 'rappel-discussion', href: lien,
          attrs: { target: '_blank', rel: 'noopener noreferrer' } }, C.el('span', { class: 'btn-libelle', text: t('rappel_vendredi.discussion') }));
        actions.push(a);
      }
      if (rappel.peutReporter) {
        actions.push(C.bouton({ libelle: t('rappel_vendredi.reporter'), variante: 'discret', plein: true, id: 'rappel-reporter',
          onClick: enregistrer({ reporteJusqua: reportJusquaDemain(maintenant) }, 'reporte') }));
      }
      // Bloquante : ni Échap ni clic à côté ne ferment la fenêtre.
      dlg.addEventListener('cancel', (ev) => ev.preventDefault());
    } else {
      actions.push(C.bouton({ libelle: t('rappel_vendredi.fermer'), variante: 'principal', plein: true, id: 'rappel-fermer',
        onClick: () => {
          ecrireMemoire(memoire, `${CLE_VU}.${session?.uid ?? ''}`, jourDe(maintenant));
          fermer('ferme');
        } }));
      dlg.addEventListener('cancel', (ev) => {
        ev.preventDefault();
        ecrireMemoire(memoire, `${CLE_VU}.${session?.uid ?? ''}`, jourDe(maintenant));
        fermer('ferme');
      });
    }

    dlg.append(
      C.el('h2', { class: 'modale-titre', id: 'rappel-vendredi-titre', text: t('rappel_vendredi.titre') }),
      C.el('div', { class: 'modale-contenu' },
        C.el('p', { class: 'modale-texte', id: 'rappel-vendredi-texte', text: t(admin ? 'rappel_vendredi.texte_admin' : 'rappel_vendredi.texte_equipe') }),
        rappel.statut === 'dernier_jour' ? C.el('p', { class: 'texte-discret', text: t('rappel_vendredi.dernier_jour') }) : null,
        erreur),
      C.el('div', { class: 'modale-actions' }, actions));
    document.body.append(dlg);
    dlg.showModal();
    dlg.querySelector('button, a')?.focus();
  });
}
