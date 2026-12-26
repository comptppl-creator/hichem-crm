// Notification des événements du site de réservation quand le CRM est ouvert et relié : bandeau, pastille, son.
// Chaque événement sonne UNE fois par appareil ; le bandeau reste jusqu'à « Vu ». Aucune écriture, ni site ni CRM.
// Les annulations supprimées par le compte (site-masquees.js) ne sont plus signalées.
import * as C from './composants.js';
import { t, formatDate } from '../i18n/index.js';
import { formatDzd } from '../core/money.js';
import { evenementsSite } from '../core/notif-site.js';
import { jouerSon, preparerSon } from './fete-sons.js';

const CLE_VUS = 'hichem.site.vus';
const CLE_SONNES = 'hichem.site.sonnes';
const MAX_CLES = 500;
const MAX_LIGNES = 3;
let desabonner = null;
let sonArme = false;

const lire = (cle) => { try { return new Set(JSON.parse(localStorage.getItem(cle) ?? '[]')); } catch { return new Set(); } };
const noter = (cle, ajouts) => {
  try { localStorage.setItem(cle, JSON.stringify([...new Set([...lire(cle), ...ajouts])].slice(-MAX_CLES))); } catch { /* stockage indisponible */ }
};

function pastille(n) {
  const h = document.documentElement;
  if (n) { h.dataset.notifSite = String(n); h.style.setProperty('--notif-site-n', `"${n}"`); } else { delete h.dataset.notifSite; h.style.removeProperty('--notif-site-n'); }
}

function ligne(e) {
  return C.el('li', { text: [t(`site.notif.${e.type}`, { montant: C.isoler(formatDzd(e.montantDzd)) }), e.client || t('site.client_inconnu'),
    e.date ? `${formatDate(e.date)} ${C.isoler(e.heure)}` : null].filter(Boolean).join(' · ') });
}

function dessiner(site) {
  const zone = document.getElementById('notif-site');
  const s = site.instantane();
  if (s.etat !== 'actif') { pastille(0); if (zone) { C.vider(zone); zone.hidden = true; } return; }
  // Une annulation n'est signalée qu'une fois lue la liste de celles que ce compte a supprimées.
  const evenements = evenementsSite(s.commandes, Date.now())
    .filter((e) => e.type !== 'annulation' || (s.masquees && !s.masquees.has(e.id)));
  const vus = lire(CLE_VUS);
  const nouveaux = evenements.filter((e) => !vus.has(e.cle));
  pastille(nouveaux.length);
  const sonnes = lire(CLE_SONNES);
  const aSonner = nouveaux.filter((e) => !sonnes.has(e.cle));
  if (aSonner.length) { noter(CLE_SONNES, aSonner.map((e) => e.cle)); jouerSon('badge'); }
  if (!zone) return;
  C.vider(zone);
  zone.hidden = !nouveaux.length;
  if (!nouveaux.length) return;
  const vu = () => { noter(CLE_VUS, nouveaux.map((e) => e.cle)); dessiner(site); };
  zone.append(
    C.el('p', { class: 'notif-site-titre', text: `${t('site.notif.titre')} (${nouveaux.length})` }),
    C.el('ul', { class: 'notif-site-liste' }, nouveaux.slice(0, MAX_LIGNES).map(ligne)),
    nouveaux.length > MAX_LIGNES ? C.el('p', { text: t('site.notif.autres', { n: nouveaux.length - MAX_LIGNES }) }) : '',
    C.el('div', { class: 'notif-site-boutons' },
      C.bouton({ libelle: t('site.notif.voir'), id: 'notif-site-voir', onClick: () => { vu(); location.hash = '#/clients?vue=studio&onglet=rdv'; } }),
      C.bouton({ libelle: t('site.notif.vu'), variante: 'secondaire', id: 'notif-site-vu', onClick: vu })));
}

/** Branche la notification sur le pont (rappelable : un nouvel écran remplace l'ancien abonnement). */
export function demarrer(site) {
  if (!sonArme) { sonArme = true; document.addEventListener('pointerdown', () => preparerSon(), { once: true, capture: true }); }
  desabonner?.();
  desabonner = site.surChangement(() => dessiner(site));
  dessiner(site);
}
export function arreter() { desabonner?.(); desabonner = null; pastille(0); }
