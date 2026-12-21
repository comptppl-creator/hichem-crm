// =============================================================================
// src/ui/suivi-client.js — Fiche client › « Suivi client » (lot 19, portail Tracking client). Aucune entrée de menu.
//
// blocSuiviClient(ctx, {client, base}) → {bouton, zone, demarrerAuto()}
//   bouton : « Suivi client » (ouvre / ferme la zone ; le lien n'est lu qu'à la 1re ouverture, sauf publication auto)
//   zone   : créer le lien ; copier / envoyer par WhatsApp ; « Mettre à jour maintenant » (heure affichée) ;
//            admin : « Renouveler le lien » (nouveau code, ancien invalidé) et « Révoquer le lien ».
//            Aperçu « ce que voit le client » (nom affiché + titres des sponsors publiés) avec l'avertissement
//            « Le client verra ce texte » ; lu (un `get` de la projection) seulement quand la zone est ouverte.
//   Demande d'actualisation (lot 20) : bouton « Demander une actualisation » (1 par client et par jour, désactivé avec
//            message clair si déjà demandée aujourd'hui) + état en badge ; données : data/actualisation.js. Aucune requête externe.
//   demarrerAuto() : à l'ouverture de la fiche, republie la projection si la dernière publication a plus de 15 min
//            (non bloquant : un échec n'empêche jamais la fiche de marcher ; message discret dans cette zone).
// Données : data/tracking.js (chargé à la demande). Le lien public : core/tracking.lienSuivi (code dans le fragment).
// =============================================================================
import * as C from './composants.js';
import { t, formatDate, formatHeure } from '../i18n/index.js';
import { jourDe } from '../core/dates.js';
import { lienSuivi, messageWhatsApp, apercuClient } from '../core/tracking.js';
import { etatBouton } from '../core/actualisation.js';

const dateHeure = (ms) => (Number.isFinite(ms) ? { date: formatDate(jourDe(ms)), heure: formatHeure(ms) } : { date: '—', heure: '—' });

export function blocSuiviClient(ctx, { client, base = {} } = {}) {
  let data = null;
  let lien;          // undefined : pas encore lu ; null : aucun lien
  let charge = null; // promesse de la 1re lecture
  let projection;    // undefined : pas encore lue ; null : illisible ; objet : dernière projection publiée
  let echecAuto = false;
  let demande;       // undefined : pas encore lue ; null : aucune demande aujourd'hui ; objet : demande du jour
  let demandeIllisible = false;
  let demandeEnvoi = false;
  const zone = C.el('div', { id: 'suivi-client', class: 'pile', hidden: true });
  const module = async () => { data ??= await import('../data/tracking.js'); return data; };
  const erreur = (e) => ctx.toast(C.messageErreur(e), 'erreur');

  const lire = () => {
    charge ??= module().then((m) => m.lireLien(client.id)).then((l) => { lien = l; });
    return charge;
  };

  /** Aperçu de la projection publiée (lien actif) ; avant création : seulement le nom qui sera affiché. */
  function blocApercu() {
    const avert = C.el('p', { class: 'texte-discret', id: 'suivi-apercu-avert' }, C.badge(t('suivi_cl.apercu_avert'), 'alerte'));
    const kv = (cle, valeur, id) => C.el('div', { class: 'kv' }, C.el('dt', { text: t(cle) }), C.el('dd', { text: valeur, id }));
    if (!lien) {
      const nom = C.el('dl', { class: 'kv-liste' }, kv('suivi_cl.apercu_nom', String(client.nom ?? '').replace(/\s+/g, ' ').trim(), 'suivi-apercu-nom'));
      return C.el('section', { class: 'pile', id: 'suivi-apercu', 'aria-label': t('suivi_cl.apercu_titre') },
        C.el('h3', { class: 'texte-discret', text: t('suivi_cl.apercu_titre') }), avert, nom, C.el('p', { class: 'texte-discret', text: t('suivi_cl.apercu_avant') }));
    }
    if (projection === undefined) return C.el('div', { id: 'suivi-apercu' }, C.chargement());
    const a = apercuClient(projection, t);
    if (!a) return null;
    const items = a.sponsors.map((s, i) => C.el('li', { id: `suivi-apercu-s${i}`, text: `${s.titre} — ${s.statut}` }));
    return C.el('section', { class: 'pile', id: 'suivi-apercu', 'aria-label': t('suivi_cl.apercu_titre') },
      C.el('h3', { class: 'texte-discret', text: t('suivi_cl.apercu_titre') }), avert,
      C.el('dl', { class: 'kv-liste' }, kv('suivi_cl.apercu_nom', a.client, 'suivi-apercu-nom')),
      C.el('p', { class: 'texte-discret', text: t('suivi_cl.apercu_sponsors') }),
      items.length ? C.el('ul', { class: 'suivi-apercu-liste', id: 'suivi-apercu-sponsors' }, items)
        : C.el('p', { class: 'texte-discret', text: t('suivi_cl.apercu_vide') }),
      a.autres > 0 ? C.el('p', { class: 'texte-discret', text: t('suivi_cl.apercu_autres', { n: a.autres }) }) : null);
  }

  /** Lecture de la projection pour l'aperçu : seulement zone ouverte, lien actif, pas encore lue. */
  async function chargerApercu() {
    if (zone.hidden || !lien?.actif || projection !== undefined) return;
    try { projection = await (await module()).lireProjection(lien.code); } catch { projection = null; }
    dessiner();
  }

  /** Demande d'actualisation du jour : lue à la 1re ouverture de la zone (un seul `get`). */
  async function chargerDemande() {
    if (zone.hidden || demande !== undefined) return;
    try { demande = await (await module2()).lireDemandeDuJour(client.id); demandeIllisible = false; } catch { demande = null; demandeIllisible = true; }
    dessiner();
  }
  let data2 = null;
  const module2 = async () => { data2 ??= await import('../data/actualisation.js'); return data2; };

  async function demander() {
    demandeEnvoi = true;
    dessiner();
    try {
      demande = await (await module2()).demander(client);
      demandeIllisible = false;
      ctx.toast(t('actu.ok'), 'succes');
    } catch (e) {
      if (e?.code === 'doublon') { demande = undefined; demandeIllisible = false; await chargerDemande(); }
      else erreur(e);
    }
    demandeEnvoi = false;
    dessiner();
  }

  function blocActualisation() {
    const e = demande === undefined ? { peutDemander: false, etat: null, motif: null } : etatBouton(demande, Date.now());
    const enfants = [];
    if (demande === undefined) enfants.push(C.chargement());
    else {
      enfants.push(C.el('p', { class: 'texte-discret', id: 'actu-etat' },
        C.el('span', { text: `${t('actu.etat')} : ` }),
        e.etat ? C.badge(t(`actu.etat.${e.etat}`), e.ton) : C.el('span', { id: 'actu-aucune', text: t('actu.aucune') })));
      if (e.etat) {
        enfants.push(C.el('p', { class: 'texte-discret', id: 'actu-demande-le', text: t('actu.demande_le', { heure: formatHeure(demande.demandeLe) }) }));
        if (Number.isFinite(demande.majLe)) enfants.push(C.el('p', { class: 'texte-discret', id: 'actu-maj-le', text: t('actu.maj_le', { heure: formatHeure(demande.majLe) }) }));
        if (demande.message) enfants.push(C.el('p', { class: 'texte-discret', id: 'actu-message', text: t('actu.message', { message: demande.message }) }));
      }
      if (demandeIllisible) enfants.push(C.el('p', { class: 'texte-discret', id: 'actu-ko-lecture', role: 'status' }, C.badge(t('actu.ko_lecture'), 'alerte')));
      if (e.motif) enfants.push(C.el('p', { class: 'texte-discret', id: 'actu-deja', text: t('actu.deja') }));
    }
    enfants.push(C.bouton({ libelle: t('actu.bouton'), variante: 'secondaire', plein: true, id: 'btn-actualisation',
      desactive: !e.peutDemander || demandeEnvoi, onClick: demander }));
    return C.el('section', { class: 'pile', id: 'actualisation', 'aria-label': t('actu.titre') },
      C.el('h3', { class: 'texte-discret', text: t('actu.titre') }),
      C.el('p', { class: 'texte-discret', text: t('actu.aide') }), ...enfants);
  }

  function dessiner() {
    if (zone.hidden) return;
    const enfants = [blocActualisation()];
    if (echecAuto) enfants.push(C.el('p', { class: 'texte-discret', id: 'suivi-auto-erreur', role: 'status' }, C.badge(t('suivi_cl.auto_ko'), 'alerte')));
    if (lien === undefined) enfants.push(C.chargement());
    else if (!lien) {
      enfants.push(C.el('p', { class: 'texte-discret', id: 'suivi-aucun', text: t('suivi_cl.aucun') }),
        blocApercu(),
        C.bouton({ libelle: t('suivi_cl.creer'), plein: true, id: 'btn-suivi-creer', onClick: creer }));
    } else if (!lien.actif) {
      enfants.push(C.el('p', { class: 'texte-discret', id: 'suivi-revoque', text: t('suivi_cl.revoque_etat') }),
        ctx.estAdmin
          ? C.bouton({ libelle: t('suivi_cl.nouveau'), plein: true, id: 'btn-suivi-renouveler', onClick: renouveler })
          : C.el('p', { class: 'texte-discret', text: t('suivi_cl.admin_seul') }));
    } else {
      const url = lienSuivi(location.href, lien.code);
      const message = t('suivi_cl.message', { client: client.nom, lien: url });
      enfants.push(
        C.el('div', { class: 'kv-liste' },
          C.el('p', { class: 'texte-discret', text: t('suivi_cl.lien') }),
          C.el('p', { class: 'suivi-lien', id: 'suivi-lien', text: url })),
        C.el('p', { class: 'texte-discret', id: 'suivi-maj', text: t('suivi_cl.maj_le', dateHeure(lien.majLe)) }),
        C.el('div', { class: 'actions-grille' },
          C.bouton({ libelle: t('suivi_cl.copier'), variante: 'secondaire', plein: true, id: 'btn-suivi-copier', onClick: () => copier(url) }),
          C.lienBouton({ libelle: t('suivi_cl.whatsapp'), lien: messageWhatsApp(client.telephone, message), variante: 'secondaire', plein: true, id: 'btn-suivi-whatsapp' }),
          C.bouton({ libelle: t('suivi_cl.maj'), variante: 'secondaire', plein: true, id: 'btn-suivi-maj', onClick: mettreAJour }),
          ctx.estAdmin ? C.bouton({ libelle: t('suivi_cl.renouveler'), variante: 'secondaire', plein: true, id: 'btn-suivi-renouveler', onClick: renouveler }) : null,
          ctx.estAdmin ? C.bouton({ libelle: t('suivi_cl.revoquer'), variante: 'danger', plein: true, id: 'btn-suivi-revoquer', onClick: revoquer }) : null),
        C.el('p', { class: 'texte-discret', text: t('suivi_cl.auto') }),
        blocApercu());
    }
    C.vider(zone).append(C.carte({ titre: t('suivi_cl.titre'), sousTitre: t('suivi_cl.aide'), enfants }));
  }

  async function copier(url) {
    try { await navigator.clipboard.writeText(url); ctx.toast(t('suivi_cl.copie'), 'succes'); } catch { ctx.toast(t('suivi_cl.copie_ko'), 'alerte'); }
  }
  async function creer() {
    try {
      const m = await module();
      const r = await m.creerLien(client.id, base);
      lien = { code: r.code, actif: true, majLe: r.majLe };
      projection = r.projection;
      ctx.toast(t('suivi_cl.cree'), 'succes');
    } catch (e) { erreur(e); charge = null; lien = undefined; await lire().catch(() => {}); }
    dessiner();
  }
  async function mettreAJour() {
    try {
      const m = await module();
      const r = await m.publier(client.id, lien, base);
      lien = { ...lien, majLe: r.majLe };
      projection = r.projection;
      echecAuto = false;
      ctx.toast(t('suivi_cl.maj_ok'), 'succes');
    } catch (e) { erreur(e); }
    dessiner();
  }
  async function renouveler() {
    if (!(await C.confirmer(t('suivi_cl.renouveler_confirmer'), { ok: t('suivi_cl.renouveler') }))) return;
    try {
      const m = await module();
      const r = await m.renouveler(client.id, lien, base);
      lien = { code: r.code, actif: true, majLe: r.majLe };
      projection = r.projection;
      ctx.toast(t('suivi_cl.renouvele'), 'succes');
    } catch (e) { erreur(e); }
    dessiner();
  }
  async function revoquer() {
    if (!(await C.confirmer(t('suivi_cl.revoquer_confirmer'), { ok: t('suivi_cl.revoquer'), danger: true }))) return;
    try {
      const m = await module();
      await m.revoquer(client.id, lien);
      lien = { ...lien, actif: false };
      projection = undefined;
      ctx.toast(t('suivi_cl.revoque'), 'succes');
    } catch (e) { erreur(e); }
    dessiner();
  }

  const bouton = C.bouton({
    libelle: t('suivi_cl.bouton'), variante: 'secondaire', plein: true, id: 'btn-suivi-client',
    onClick: async () => {
      zone.hidden = !zone.hidden;
      bouton.setAttribute('aria-expanded', String(!zone.hidden));
      dessiner();
      if (!zone.hidden && lien === undefined) {
        try { await lire(); } catch (e) { erreur(e); charge = null; }
        dessiner();
      }
      await Promise.all([chargerApercu(), chargerDemande()]);
    },
  });
  bouton.setAttribute('aria-expanded', 'false');
  bouton.setAttribute('aria-controls', 'suivi-client');

  /** Publication automatique à l'ouverture de la fiche (lien actif publié il y a plus de 15 min). */
  async function demarrerAuto() {
    try {
      const m = await module();
      const r = await m.republierSiAncien(client.id, base);
      lien = r.lien;
      if (r.projection) projection = r.projection;
      charge = Promise.resolve();
      echecAuto = false;
      dessiner();
      await chargerApercu();
    } catch (e) {
      // Jamais bloquant : la fiche marche sans le suivi ; l'échec est signalé dans la zone « Suivi client ».
      echecAuto = true;
      console.warn('suivi client : publication automatique impossible', e?.code ?? e?.message ?? e);
      dessiner();
    }
  }

  return { bouton, zone, demarrerAuto };
}
