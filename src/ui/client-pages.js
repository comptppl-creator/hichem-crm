// =============================================================================
// src/ui/client-pages.js — Fiche client › section pliable « Pages et plateformes » (D38, §32).
// Liste des pages (Facebook / Instagram / TikTok) + pixel + site web + plateformes voulues. TOUT est facultatif ; le nom du
// client n'a pas de rapport obligatoire avec celui de la page ; un client peut avoir plusieurs pages (≤ 20).
// Écritures : data/metier (appliquerPageClient, archiverPageClient, modifierClient) — D47 : « Archiver » (jamais « Retirer » :
// la ligne n'est jamais supprimée) après confirmation ; une page archivée disparaît des choix mais garde son historique ;
// « Réactiver » la remet dans les choix. Liens : https seulement (ouverture dans un nouvel onglet, noopener noreferrer).
// Modifiable par l'équipe et l'admin (comme les autres champs du client, firestore.rules › clients). Boutons ≥ 48 px.
// =============================================================================
import * as C from './composants.js';
import { t, formatDate } from '../i18n/index.js';
import { modaleSaisie } from './clients-commun.js';
import { ligneCiblage, modifierCiblage } from './ciblage.js';
import { ciblageRenseigne } from '../core/ciblage.js';
import {
  PLATEFORMES_PAGE, PLATEFORMES_VOULUES, MAX_PAGES, MAX_PAGE_ID, MAX_NOM_PAGE, MAX_PIXEL, MAX_LIEN,
  clePage, lienHttpsPage, normaliserPage, normaliserPages, validerPage, validerExtras, appliquerPage,
} from '../core/client-pages.js';

/** Fiches dont la section est ouverte (la fiche se redessine après chaque action : on garde l'état). */
const ouverts = new Set();
const idSur = (s) => String(s).replace(/[^A-Za-z0-9_-]/g, '_');

/** Lien cliquable (https seulement) ; sinon le texte seul. */
export function lienHttps(url, { libelle, id, classe = 'btn btn-discret' } = {}) {
  if (!lienHttpsPage(url) || url === '') return null;
  return C.el('a', { id, class: classe, href: url, attrs: { target: '_blank', rel: 'noopener noreferrer' }, text: libelle ?? url });
}

/**
 * @param {{client:object, metier:object, ctx:object, apres:(message:string)=>Promise<void>, erreur:(e:unknown)=>void}} p
 * @returns {HTMLElement} le bloc pliable
 */
export function blocPagesPlateformes({ client, metier, ctx, apres, erreur }) {
  // D47 : les pages actives d'abord, les archivées ensuite (ordre de la fiche conservé dans chaque groupe)
  const toutes = normaliserPages(client.pages);
  const pages = [...toutes.filter((p) => !p.archivee), ...toutes.filter((p) => p.archivee)];
  const nbActives = toutes.filter((p) => !p.archivee).length;
  const kv = (libelle, enfant) => C.el('div', { class: 'kv' }, C.el('dt', { text: libelle }), C.el('dd', {}, enfant));
  const vide = () => C.el('span', { class: 'texte-discret', text: t('pages.non_renseigne') });

  // -- Fenêtre « page » (ajout / modification) -------------------------------------------------------------------
  async function saisirPage(existante) {
    const modif = !!existante;
    const plateforme = C.champ({ nom: 'plateforme', libelle: t('pages.champ_plateforme'), type: 'select', requis: true, valeur: existante?.plateforme ?? '',
      options: PLATEFORMES_PAGE.map((p) => ({ valeur: p, libelle: t(`pages.plateforme.${p}`) })) });
    const pageId = C.champ({ nom: 'pageId', libelle: t('pages.champ_id'), requis: true, valeur: existante?.pageId ?? '', longueurMax: MAX_PAGE_ID,
      aide: modif ? t('pages.champ_id_fixe') : t('pages.champ_id_aide') });
    const nom = C.champ({ nom: 'nom', libelle: t('pages.champ_nom'), requis: true, valeur: existante?.nom ?? '', longueurMax: MAX_NOM_PAGE });
    const lien = C.champ({ nom: 'lien', libelle: t('pages.champ_lien'), type: 'url', inputmode: 'url', valeur: existante?.lien ?? '', longueurMax: MAX_LIEN,
      aide: t('pages.champ_lien_aide'), placeholder: 'https://' });
    const principale = C.champ({ nom: 'principale', libelle: t('pages.champ_principale'), type: 'select', requis: true, valeur: existante?.principale ? 'oui' : 'non',
      options: [{ valeur: 'oui', libelle: t('pages.oui') }, { valeur: 'non', libelle: t('pages.non') }] });
    for (const c of [plateforme, principale]) c.input.removeChild(c.input.firstElementChild);   // pas de « Choisir » vide pour oui/non
    plateforme.input.value = existante?.plateforme ?? 'facebook';
    plateforme.input.id = 'page-champ-plateforme'; pageId.input.id = 'page-champ-id'; nom.input.id = 'page-champ-nom';
    lien.input.id = 'page-champ-lien'; principale.input.id = 'page-champ-principale';
    if (modif) { plateforme.input.disabled = true; pageId.input.readOnly = true; }
    const lireTout = (v) => normaliserPage({ plateforme: v.plateforme, pageId: v.pageId, nom: v.nom, lien: v.lien ?? '', principale: v.principale === 'oui' });
    const ok = await modaleSaisie({
      titre: modif ? t('pages.titre_modif') : t('pages.titre_ajout'),
      champs: [plateforme, pageId, nom, lien, principale],
      valider: (v) => {
        const p = lireTout(v);
        const e = validerPage(p).erreurs;
        if (e.length) return e;
        const r = appliquerPage(client.pages, modif ? 'modifier' : 'ajouter', p);
        if (r.ok) return [];
        return [{ champ: r.code === 'trop_de_pages' ? 'plateforme' : 'pageId', code: ({ deja_presente: 'page_deja_presente', introuvable: 'page_introuvable', trop_de_pages: 'trop_de_pages' })[r.code] ?? 'page_invalide' }];
      },
      onValider: (v) => metier.appliquerPageClient({ clientId: client.id, action: modif ? 'modifier' : 'ajouter', page: lireTout(v) }),
    });
    if (ok === true) await apres(t(modif ? 'pages.modifiee' : 'pages.ajoutee'));
  }

  /** D47 : archiver / réactiver (jamais supprimer la ligne). Confirmation avant chaque changement. */
  async function archiver(p, archiver) {
    const cle = archiver ? 'archiver' : 'reactiver';
    const msg = t(`pages.${cle}_confirmer`, { nom: C.isoler(p.nom), plateforme: t(`pages.plateforme.${p.plateforme}`) });
    if (!(await ctx.confirmer(msg, { titre: t(`pages.${cle}_titre`), ok: t(`pages.${cle}`), danger: archiver }))) return;
    try { await metier.archiverPageClient(client.id, p, archiver); await apres(t(archiver ? 'pages.archivee_ok' : 'pages.reactivee_ok')); } catch (e) { erreur(e); }
  }

  // -- Fenêtre « pixel, site, plateformes voulues » ----------------------------------------------------------------
  async function saisirInfos() {
    const pixel = C.champ({ nom: 'pixel', libelle: t('pages.champ_pixel'), valeur: client.pixel ?? '', longueurMax: MAX_PIXEL, aide: t('pages.champ_pixel_aide') });
    const site = C.champ({ nom: 'siteWeb', libelle: t('pages.champ_site'), type: 'url', inputmode: 'url', valeur: client.siteWeb ?? '', longueurMax: MAX_LIEN,
      aide: t('pages.champ_lien_aide'), placeholder: 'https://' });
    pixel.input.id = 'page-champ-pixel'; site.input.id = 'page-champ-site';
    // Groupe de cases à cocher (une par plateforme voulue)
    const choisies = new Set(Array.isArray(client.plateformesVoulues) ? client.plateformesVoulues : []);
    const cases = PLATEFORMES_VOULUES.map((p) => {
      const input = C.el('input', { type: 'checkbox', id: `voulue-${p}`, class: 'ver-case', data: { plateforme: p }, checked: choisies.has(p) });
      return { p, input, ligne: C.el('label', { class: 'ver-select', attrs: { for: `voulue-${p}` } }, input, C.el('span', { text: t(`pages.plateforme.${p}`) })) };
    });
    const erreurEl = C.el('p', { class: 'champ-erreur', hidden: true, attrs: { role: 'alert' } });
    const voulues = {
      nom: 'plateformesVoulues', requis: false, input: cases[0].input,
      el: C.el('fieldset', { class: 'champ-cases' }, C.el('legend', { class: 'champ-libelle', text: t('pages.champ_voulues') }),
        C.el('p', { class: 'champ-aide', text: t('pages.voulues_aide') }), ...cases.map((c) => c.ligne), erreurEl),
      lire: () => cases.filter((c) => c.input.checked).map((c) => c.p),
      erreur: (m) => { erreurEl.textContent = m ?? ''; erreurEl.hidden = !m; },
      focus: () => cases[0].input.focus(),
    };
    const ok = await modaleSaisie({
      titre: t('pages.infos_titre_modif'), champs: [pixel, site, voulues],
      valider: (v) => validerExtras({ pixel: v.pixel ?? '', siteWeb: v.siteWeb ?? '', plateformesVoulues: v.plateformesVoulues }).erreurs,
      onValider: (v) => metier.modifierClient(client.id, { pixel: v.pixel ?? '', siteWeb: v.siteWeb ?? '', plateformesVoulues: v.plateformesVoulues }),
    });
    if (ok === true) await apres(t('pages.enregistre'));
  }

  // -- Affichage -------------------------------------------------------------------------------------------------
  const carte = (p) => {
    const k = idSur(clePage(p));
    const lien = lienHttps(p.lien, { libelle: t('pages.ouvrir'), id: `page-lien-${k}`, classe: 'btn btn-secondaire btn-plein' });
    return C.carte({
      id: `page-${k}`, titre: p.nom,
      enfants: [
        C.el('p', {}, C.badge(t(`pages.plateforme.${p.plateforme}`), 'info'), ' ', p.principale ? C.badge(t('pages.principale'), 'bon') : null,
          p.archivee ? ' ' : null, p.archivee ? C.badge(t('pages.archivee'), 'neutre') : null),
        C.el('p', { class: 'texte-discret', text: p.pageId }),
        p.archivee && p.archiveeLe ? C.el('p', { class: 'texte-discret', text: t('pages.archivee_le', { date: formatDate(p.archiveeLe) }) }) : null,
        C.el('div', { class: 'actions-grille' },
          lien,
          C.bouton({ libelle: t('pages.modifier'), variante: 'secondaire', plein: true, id: `page-modifier-${k}`, onClick: () => saisirPage(p) }),
          p.archivee
            ? C.bouton({ libelle: t('pages.reactiver'), variante: 'secondaire', plein: true, id: `page-reactiver-${k}`, onClick: () => archiver(p, false) })
            : C.bouton({ libelle: t('pages.archiver'), variante: 'discret', plein: true, id: `page-archiver-${k}`, onClick: () => archiver(p, true) })),
      ].filter(Boolean),
    });
  };

  const plein = toutes.length >= MAX_PAGES;
  const voulues = (Array.isArray(client.plateformesVoulues) ? client.plateformesVoulues : []).filter((x) => PLATEFORMES_VOULUES.includes(x));
  const infos = C.el('dl', { class: 'kv-liste', id: 'fiche-pages-infos' },
    kv(t('pages.pixel'), client.pixel ? C.el('span', { text: client.pixel }) : vide()),
    kv(t('pages.site'), lienHttps(client.siteWeb, { id: 'page-site-lien', libelle: client.siteWeb }) ?? vide()),
    kv(t('pages.voulues'), voulues.length ? C.el('span', { text: voulues.map((x) => t(`pages.plateforme.${x}`)).join(' · ') }) : vide()),
    // D56 : ciblage attendu, en UNE ligne (âge · genre · placements · note)
    kv(t('ciblage.titre'), ciblageRenseigne(client.ciblageAttendu) ? C.el('span', { id: 'fiche-ciblage-ligne', text: ligneCiblage(client.ciblageAttendu) }) : vide()));

  async function saisirCiblage() {
    const ok = await modifierCiblage({
      titre: t('ciblage.titre_modif'), init: client.ciblageAttendu ?? null, aide: t('ciblage.aide_fiche'),
      enregistrer: (c) => metier.modifierClient(client.id, { ciblageAttendu: c }),
    });
    if (ok === true) await apres(t('ciblage.enregistre'));
  }

  const contenu = [
    C.el('p', { class: 'texte-discret', text: t('pages.aide') }),
    pages.length
      ? C.el('div', { class: 'pile', id: 'fiche-pages-liste' }, ...pages.map(carte))
      : C.el('p', { id: 'fiche-pages-vide', text: t('pages.vide') }),
    C.bouton({ libelle: t('pages.ajouter'), icone: 'plus', variante: 'secondaire', plein: true, id: 'btn-page-ajouter', desactive: plein, onClick: () => saisirPage(null) }),
    plein ? C.el('p', { class: 'texte-discret', text: t('pages.max', { n: MAX_PAGES }) }) : null,
    infos,
    C.bouton({ libelle: t('pages.infos_modifier'), variante: 'secondaire', plein: true, id: 'btn-pages-infos', onClick: saisirInfos }),
    C.bouton({ libelle: t('ciblage.modifier'), variante: 'secondaire', plein: true, id: 'btn-ciblage-client', onClick: saisirCiblage }),
  ].filter(Boolean);

  const bloc = C.blocDetails(nbActives ? t('pages.titre_n', { n: nbActives }) : t('pages.titre'), contenu, { ouvert: ouverts.has(client.id) });
  bloc.id = 'fiche-pages';
  bloc.addEventListener('toggle', () => { if (bloc.open) ouverts.add(client.id); else ouverts.delete(client.id); });
  return bloc;
}
