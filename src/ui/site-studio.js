// =============================================================================
// src/ui/site-studio.js — Pont du site de réservation dans Clients › Studio (ARCHITECTURE §39).
//
// creerPontUi({ ctx, site, clients, recharger }) → {
//   banniere()            carte d'état (non relié / connexion Google / relié / refusé) ou null,
//   lignes()              lignes « SITE » du planning (format des rendez-vous du CRM, lecture seule),
//   conflit(saisie, reglages)   ligne du site qui bloque un créneau du CRM (ou null),
//   nonVerifie()          vrai si le site est configuré mais pas relié : les conflits ne sont pas vérifiés,
//   ligneSite(r)          une ligne du planning (étiquette SITE),
//   carteAutres(id)       carte « Autres services demandés sur le site » (liste à pages numérotées),
// }
// `site` = src/data/site-studio.js (état partagé, jamais d'écriture vers le site). Textes en textContent (via composants).
// =============================================================================
import * as C from './composants.js';
import { t, formatDate } from '../i18n/index.js';
import { jourDe } from '../core/dates.js';
import { formatDzd } from '../core/money.js';
import { lienWhatsApp } from '../core/text.js';
import { etatPaiement, erreurVersement, heureDeMinutes } from '../core/studio.js';
import { lignesPlanning, lignesAnnulees, conflitSite, etatLiaison, autresServices, resteSite, reglagesSite, code, resume } from '../core/pont-site.js';
import { listePaginee } from './pagination.js';
import { champClient } from './recherche-client.js';
import { modaleSaisie, groupePaiement, lienFiche } from './clients-commun.js';
import { feter } from './fete.js';

const TON_ETAT = { non_relie: 'alerte', chargement: 'info', actif: 'bon', refuse: 'danger', erreur: 'danger' };

export function creerPontUi({ ctx, site, clients = () => [], recharger = () => {} }) {
  let erreurConnexion = '';
  const snap = () => site.instantane();
  const reglages = () => reglagesSite(ctx.reglages);
  const depuis = () => ctx.reglages?.caisses?.depuis ?? null;
  const commande = (id) => snap().commandes.find((c) => c.id === id) ?? null;
  const ouvrirExterne = (lien, libelle) => C.el('a', { class: 'btn btn-secondaire', href: lien, attrs: { target: '_blank', rel: 'noopener noreferrer' } },
    C.el('span', { class: 'btn-libelle', text: libelle }));

  // -------------------------------------------------------------------------
  // Bandeau d'état
  // -------------------------------------------------------------------------
  async function connecter() {
    erreurConnexion = '';
    const r = await site.connecter();
    if (!r.ok && r.code !== 'annule') {
      erreurConnexion = t(`site.erreur.${r.code === 'domaine' || r.code === 'popup' ? r.code : 'autre'}`, { domaine: globalThis.location?.hostname ?? '' });
      ctx.toast(erreurConnexion, 'erreur');
    }
    recharger({ leger: true });
  }

  function banniere() {
    const s = snap();
    if (s.etat === 'inactif') {
      if (!ctx.estAdmin) return null;
      return C.carte({ id: 'site-banniere', ton: 'info', enfants: [C.el('p', { id: 'site-banniere-texte', text: t('site.banniere.inactif') }),
        C.lienBouton({ libelle: t('site.configurer'), lien: '#/reglages/site_studio', variante: 'secondaire', id: 'btn-site-configurer' })] });
    }
    const email = s.email || '';
    const attente = s.commandes.filter((c) => c.statut === 'pending').length;
    const texte = s.etat === 'actif'
      ? [t('site.banniere.actif', { email }), attente ? t('site.banniere.attente', { n: attente }) : null].filter(Boolean).join(' ')
      : t(`site.banniere.${s.etat}`, { email });
    const boutons = [];
    if (s.etat === 'non_relie') boutons.push(C.bouton({ libelle: t('site.connecter'), icone: 'plus', onClick: connecter, id: 'btn-site-connecter' }));
    if (s.etat === 'refuse' || s.etat === 'erreur') boutons.push(C.bouton({ libelle: t(s.etat === 'refuse' ? 'site.changer_compte' : 'site.reconnecter'), variante: 'secondaire', id: 'btn-site-changer',
      onClick: async () => { await site.deconnecter(); } }));
    if (s.etat === 'actif') boutons.push(C.bouton({ libelle: t('site.deconnecter'), variante: 'discret', id: 'btn-site-deconnecter', onClick: async () => { await site.deconnecter(); } }));
    const lienEquipe = reglages().adresseEquipe;
    if (lienEquipe) boutons.push(ouvrirExterne(lienEquipe, t('site.ouvrir_equipe')));
    return C.carte({ id: 'site-banniere', ton: TON_ETAT[s.etat] ?? 'info', enfants: [
      C.el('p', { id: 'site-banniere-texte', text: texte }),
      s.etat === 'actif' ? C.el('p', { class: 'texte-discret', text: t('site.banniere.aide', { caisse: t(`caisse.${reglages().caisseAcompte}`) }) }) : null,
      erreurConnexion ? C.el('p', { class: 'texte-erreur', id: 'site-banniere-erreur', text: erreurConnexion, attrs: { role: 'alert' } }) : null,
      boutons.length ? C.el('div', { class: 'filtres' }, boutons) : null,
    ].filter(Boolean) });
  }

  // -------------------------------------------------------------------------
  // Planning et conflits
  // -------------------------------------------------------------------------
  const lignes = () => lignesPlanning(snap().commandes, snap().liaisons, ctx.now());
  const annulees = () => {
    const masquees = snap().masquees;
    return lignesAnnulees(snap().commandes).filter((l) => !masquees?.has(l.orderId));
  };
  async function supprimerAlerte(orderId) {
    try { await site.masquerAnnulation(orderId); ctx.toast(t('site.annulee.supprimee'), 'succes'); }
    catch (e) { ctx.toast(C.messageErreur(e), 'erreur'); }
  }
  const conflit = (saisie, reglagesStudio) => conflitSite(saisie, lignes(), reglagesStudio);
  const nonVerifie = () => reglages().complete && snap().etat !== 'actif';

  const textePaiement = (r) => {
    const p = etatPaiement(r);
    return [t(`studio.paiement.${p.etat}`), t('studio.prix_verse', { prix: C.isoler(formatDzd(r.prixDzd ?? 0)), verse: C.isoler(formatDzd(p.payeDzd)) }),
      p.resteDzd > 0 ? t('studio.reste', { montant: C.isoler(formatDzd(p.resteDzd)) }) : null].filter(Boolean).join(' · ');
  };
  const badgeLigne = (r) => {
    if (r.statut === 'confirme') return C.badge(t('studio.statut_rdv.confirme'), 'info');
    if (r.statut === 'termine') return C.badge(t('studio.statut_rdv.termine'), 'bon');
    return r.expire ? C.badge(t('site.statut.delai'), 'danger') : C.badge(t('site.statut.attente'), 'alerte');
  };

  // Annulée : « à rembourser » jusqu'à ce qu'un compte ait cliqué « Remboursé » dans les Alertes.
  function texteAcompteAnnule(r) {
    const f = snap().rembourses.get(r.orderId);
    if (f && f.mode !== 'sans_ecriture') return t('site.annulee.rembourse_le', { montant: C.isoler(formatDzd(f.montantDzd)), date: formatDate(jourDe(f.le)) });
    if (f) return t('site.annulee.alerte_fermee');
    return r.acompteDzd > 0 ? t(r.remboursee ? 'site.annulee.remboursee' : 'site.annulee.a_rembourser', { montant: C.isoler(formatDzd(r.acompteDzd)) }) : null;
  }

  function ligneSite(r) {
    if (r.statut === 'annule') {
      return C.ligneCliquable({
        id: `rdv-${r.id}`,
        titre: `${t('site.etiquette')} · ${formatDate(r.date)} · ${C.isoler(`${r.heure}–${heureDeMinutes(r.fin)}`)} · ${r.clientNom}`,
        detail: [r.type || null, t('site.demande', { code: r.code }),
          texteAcompteAnnule(r)].filter(Boolean).join(' · '),
        ton: r.acompteDzd > 0 && !r.remboursee && !snap().rembourses.has(r.orderId) ? 'danger' : undefined,
        badge: C.badge(t('site.statut_commande.cancelled'), 'neutre'),
        onClick: () => actionsCommande(commande(r.orderId)),
        action: { libelle: t('site.annulee.supprimer'), onClick: () => supprimerAlerte(r.orderId) },
      });
    }
    return C.ligneCliquable({
      id: `rdv-${r.id}`,
      titre: `${t('site.etiquette')} · ${formatDate(r.date)} · ${C.isoler(`${r.heure}–${heureDeMinutes(r.fin)}`)} · ${r.clientNom}`,
      detail: [r.type || null, t('site.demande', { code: r.code }), textePaiement(r)].filter(Boolean).join(' · '),
      ton: r.expire ? 'danger' : etatPaiement(r).resteDzd > 0 ? 'alerte' : undefined,
      badge: badgeLigne(r),
      onClick: () => actionsCommande(commande(r.orderId)),
    });
  }

  // -------------------------------------------------------------------------
  // Fiche d'une commande : relier / créer le client, encaisser le reste
  // -------------------------------------------------------------------------
  function etatDe(c) {
    return etatLiaison(c, snap().liaisons.get(c.id) ?? null, { depuis: depuis(), now: ctx.now() });
  }

  async function relier(c) {
    const trouves = await site.clientsPossibles(c.id);
    const pool = trouves.length ? trouves : clients();
    const champ = champClient({ nom: 'clientId', clients: pool, valeur: trouves.length === 1 ? trouves[0].id : '' });
    const ok = await modaleSaisie({
      titre: t('site.relier_titre'), champs: [champ], ok: t('site.relier_ok_bouton'),
      contenu: [C.el('p', { class: 'modale-texte', text: trouves.length > 1 ? t('site.plusieurs', { n: trouves.length }) : t('site.relier_aide', { client: c.client.nom, tel: c.client.telephone }) })],
      onValider: async (v) => { await site.lier(c.id, v.clientId); },
    });
    if (ok === true) { ctx.toast(t('site.relie_ok'), 'succes'); recharger(); }
  }

  async function creer(c) {
    const trouves = await site.clientsPossibles(c.id);
    if (trouves.length) {                                      // jamais de doublon silencieux : on choisit parmi les existants
      ctx.toast(t('site.deja_client', { n: trouves.length }), 'info');
      return relier(c);
    }
    if (!(await ctx.confirmer(t('site.creer_confirmer', { nom: c.client.nom || t('site.client_inconnu'), tel: c.client.telephone || '—' }),
      { titre: t('site.creer_client'), ok: t('site.creer_ok') }))) return;
    try { await site.creerEtLier(c.id); ctx.toast(t('site.relie_ok'), 'succes'); recharger(); } catch (e) { ctx.toast(C.messageErreur(e), 'erreur'); }
  }

  async function encaisser(c) {
    const l = snap().liaisons.get(c.id);
    const reste = resteSite(c, l) ?? 0;
    const g = groupePaiement({ nom: 'reste', libelleMontant: t('studio.versement_montant'), aideMontant: t('studio.reste', { montant: formatDzd(reste) }),
      valeurMontant: reste > 0 ? String(reste) : '', tauxUsdt: ctx.reglages?.tauxUsdt ?? 250 });
    const ok = await modaleSaisie({
      titre: t('site.reste_titre'), champs: g.champs, ok: t('site.encaisser_reste'),
      valider: () => {
        const m = g.lire().montantDzd;
        const codeErr = erreurVersement({ prixDzd: c.totalDzd ?? 0, versements: [{ montantDzd: c.acompteDzd + (l?.restesDzd ?? 0) }] }, m);
        return codeErr ? [{ champ: g.montant.nom, code: codeErr, message: codeErr === 'trop_grand' ? t('studio.versement_trop', { montant: formatDzd(reste) }) : undefined }] : [];
      },
      onValider: async () => { await site.encaisserReste(c.id, g.lire()); feter(ctx, { type: 'tache', cle: `encaissement:site:${c.id}:${Date.now()}` }); },
    });
    if (ok === true) { ctx.toast(t('site.reste_ok'), 'succes'); recharger(); }
  }

  async function actionsCommande(c) {
    if (!c) return;
    const l = snap().liaisons.get(c.id) ?? null;
    const e = etatDe(c);
    const reste = resteSite(c, l);
    const boutons = [];
    if (e.etat === 'client_a_relier') {
      boutons.push({ libelle: t('site.relier'), valeur: 'relier', variante: 'principal' });
      boutons.push({ libelle: t('site.creer_client'), valeur: 'creer', variante: 'secondaire' });
    }
    if (l?.clientId && l.acompteDzd !== null && c.statut !== 'cancelled' && reste !== null && reste > 0) boutons.push({ libelle: t('site.encaisser_reste'), valeur: 'encaisser', variante: 'principal' });
    boutons.push({ libelle: t('bouton.fermer'), valeur: null, variante: 'discret' });
    const wa = lienWhatsApp(c.client.telephone, '');
    const statutTexte = c.statut === 'pending' ? t(c.expireLe > 0 && c.expireLe < ctx.now() ? 'site.statut.delai' : 'site.statut.attente')
      : t(`site.statut_commande.${c.statut}`);
    const contenu = [
      C.el('p', { class: 'modale-texte', text: [c.client.nom || t('site.client_inconnu'), c.client.telephone, t('site.demande', { code: code(c.id) }), c.ref].filter(Boolean).join(' · ') }),
      C.el('p', { class: 'modale-texte', text: `${statutTexte} · ${resume(c)}` }),
      C.el('p', { class: 'modale-texte', id: 'site-modale-paiement', text: c.totalDzd === null ? t('site.modale.devis', { acompte: C.isoler(formatDzd(c.acompteDzd)) })
        : t('site.modale.paiement', { acompte: C.isoler(formatDzd(c.acompteDzd)), prix: C.isoler(formatDzd(c.totalDzd)), reste: C.isoler(formatDzd(reste ?? 0)) }) }),
      C.el('p', { class: 'modale-texte', id: 'site-modale-etat', text: t(e.etat === 'a_jour' && c.totalDzd === null ? 'site.liaison.a_jour_devis' : `site.liaison.${e.etat}`) }),
      ...e.ecarts.map((x) => C.el('p', { class: 'modale-texte texte-erreur', text: t(`site.ecart.${x}`) })),
      c.note ? C.el('p', { class: 'modale-texte', text: c.note }) : null,
      wa ? C.el('a', { class: 'btn btn-secondaire btn-plein', href: wa, attrs: { target: '_blank', rel: 'noopener' } }, C.el('span', { class: 'btn-libelle', text: t('studio.whatsapp') })) : null,
      l?.clientId ? C.lienBouton({ libelle: t('studio.voir_fiche'), lien: lienFiche(l.clientId), variante: 'discret', plein: true }) : null,
      reglages().adresseEquipe ? ouvrirExterne(reglages().adresseEquipe, t('site.ouvrir_equipe')) : null,
    ].filter(Boolean);
    const choix = await C.ouvrirModale({ titre: `${t('site.etiquette')} · ${c.client.nom || code(c.id)}`, contenu, boutons });
    if (choix === 'relier') await relier(c);
    else if (choix === 'creer') await creer(c);
    else if (choix === 'encaisser') await encaisser(c);
  }

  // -------------------------------------------------------------------------
  // Autres services (shooting, vidéo, montage, pub)
  // -------------------------------------------------------------------------
  let pageAutres = null;
  function carteAutres() {
    const items = autresServices(snap().commandes);
    if (!items.length) { pageAutres = null; return null; }
    pageAutres = listePaginee({ items, id: 'site-autres', etiquette: t('site.autres.titre'),
      rendreLigne: ({ commande: c, lignes: ls }) => C.ligneCliquable({
        id: `site-autre-${c.id}`,
        titre: `${c.client.nom || t('site.client_inconnu')} · ${ls.map((x) => x.libelle || t(`site.service.${x.service}`)).join(', ')}`,
        detail: [t('site.demande', { code: code(c.id) }), c.acompteDzd > 0 ? t('site.acompte_recu', { montant: C.isoler(formatDzd(c.acompteDzd)) }) : null].filter(Boolean).join(' · '),
        badge: C.badge(t(c.statut === 'pending' ? 'site.statut.attente' : 'site.statut_commande.confirmed'), c.statut === 'pending' ? 'alerte' : 'bon'),
        onClick: () => actionsCommande(c),
      }) });
    return C.carte({ id: 'site-autres', titre: t('site.autres.titre'), sousTitre: t('site.autres.aide'), enfants: [pageAutres.el] });
  }

  return { banniere, lignes, conflit, nonVerifie, ligneSite, annulees, carteAutres, actionsCommande };
}
