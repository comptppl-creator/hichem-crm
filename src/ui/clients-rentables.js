// =============================================================================
// src/ui/clients-rentables.js — « Clients rentables » (sous-écran #/clients?vue=rentables, admin).
//
// Classement des clients par bénéfice réel (CA − coût des dollars au taux d'achat), pages numérotées, avec filtres
// (période, recherche, tri, marge faible seulement, à perte seulement) et une section « Ventes à marge faible »
// paginée. Les totaux portent sur TOUT le classement filtré. Tap sur un client = sa fiche. Lecture seule.
// Logique : core/clients-rentables.js ; lecture : data/clients-rentables.js (période par défaut 90 jours).
// =============================================================================
import * as C from './composants.js';
import { t, formatDate } from '../i18n/index.js';
import { formatDzd } from '../core/money.js';
import {
  PERIODES_RENTABLES, TRIS_RENTABLES, SEUIL_MARGE_DEFAUT, periodeRentables, classementClients, ventesMargeFaible,
  filtrerClassement, totauxClassement,
} from '../core/clients-rentables.js';
import { listePaginee } from './pagination.js';
import { lienFiche } from './clients-commun.js';

const SEUILS = [5, 10, 15, 20, 30];
const pct = (p) => (p === null || p === undefined ? t('rent.sans_marge') : C.isoler(t('rent.pct', { n: String(p).replace('.', ',') })));
const dzd = (n) => C.isoler(formatDzd(n));

export async function afficher(conteneur, ctx) {
  const entete = () => C.titreEcran(t('rent.titre'), { retour: '#/clients', sousTitre: t('rent.aide') });
  if (!ctx.estAdmin) {
    conteneur.append(entete(), C.etatVide({ titre: t('commun.reserve_titre'), texte: t('commun.reserve_texte'), icone: 'cadenas' }));
    return;
  }
  let actif = true;
  const seuilReglage = Number(ctx.reglages?.margeMinPct);
  const etat = {
    periode: '90', tri: 'benefice', recherche: '', faible: false, perte: false,
    seuil: SEUILS.includes(seuilReglage) ? seuilReglage : SEUIL_MARGE_DEFAUT,
    donnees: null,
  };

  const zoneControles = C.el('div', { class: 'pile' });
  const zoneResume = C.el('div', { class: 'pile', id: 'rent-resume' });
  const zoneClassement = C.el('div', { class: 'pile', id: 'rent-classement' });
  const zoneFaibles = C.el('div', { class: 'pile', id: 'rent-faibles' });
  const pgClassement = listePaginee({ items: [], rendreLigne: ligne, vide: C.etatVide({ titre: t('rent.vide'), icone: 'vide' }), etiquette: t('rent.classement'), id: 'rent-cl' });
  const pgFaibles = listePaginee({ items: [], rendreLigne: ligneFaible, vide: C.etatVide({ titre: t('rent.faibles_vide'), icone: 'check' }), etiquette: t('rent.faibles_titre', { seuil: etat.seuil }), id: 'rent-fb' });

  async function charger() {
    if (!actif) return;
    C.actualiser(conteneur, () => [entete(), C.chargement()]);
    try {
      const { chargerRentables } = await import('../data/clients-rentables.js');
      etat.donnees = await chargerRentables(periodeRentables(etat.periode, ctx.today()).du);
      if (!actif) return;
      monter();
    } catch (e) {
      if (!actif) return;
      C.vider(conteneur).append(entete(), C.erreurLisible(e, { reessayer: charger }));
    }
  }

  const parametres = () => ({ ...etat.donnees, ...periodeRentables(etat.periode, ctx.today()), seuilPct: etat.seuil, lignes: [] });

  function ligne(r) {
    const nom = r.nom ?? t('rent.sans_client');
    const detail = t('rent.ligne_detail', { n: r.nb, ca: dzd(r.caDzd), cout: dzd(r.coutDzd), pct: pct(r.pct) });
    return C.ligneCliquable({
      id: `rent-${r.clientId ?? 'sans'}`, titre: nom, detail, ton: r.perte ? 'danger' : r.faible ? 'alerte' : 'bon',
      lien: r.clientId ? lienFiche(r.clientId) : undefined,
      badge: C.badge(dzd(r.margeDzd), r.perte ? 'danger' : r.faible ? 'alerte' : 'bon'),
    });
  }

  function ligneFaible(v) {
    const detail = t('rent.faible_detail', { date: C.isoler(formatDate(v.jour)), ca: dzd(v.caDzd), cout: dzd(v.coutDzd), pct: pct(v.pct) });
    return C.ligneCliquable({
      id: `rent-faible-${v.id}`, titre: [v.nom ?? t('rent.sans_client'), v.libelle].filter(Boolean).join(' · '), detail, ton: v.perte ? 'danger' : 'alerte',
      lien: v.clientId ? lienFiche(v.clientId) : undefined,
      badge: C.badge(v.perte ? t('rent.perte') : pct(v.pct), v.perte ? 'danger' : 'alerte'),
    });
  }

  function recalculer() {
    const p = parametres();
    const tous = classementClients(p);
    const rows = filtrerClassement(tous, { recherche: etat.recherche, faibleSeulement: etat.faible, perteSeulement: etat.perte, tri: etat.tri });
    const tot = totauxClassement(rows);
    C.vider(zoneResume).append(C.grilleChiffres([
      C.grosChiffre({ libelle: t('rent.ca'), valeur: dzd(tot.caDzd), id: 'rent-tot-ca' }),
      C.grosChiffre({ libelle: t('rent.benefice'), valeur: dzd(tot.margeDzd), ton: tot.margeDzd < 0 ? 'danger' : 'bon', detail: `${t('rent.marge')} ${pct(tot.pct)}`, id: 'rent-tot-benefice' }),
      C.grosChiffre({ libelle: t('rent.a_perte'), valeur: String(tot.nbPerte), ton: tot.nbPerte ? 'danger' : 'bon', id: 'rent-tot-perte' }),
      C.grosChiffre({ libelle: t('rent.marge_faible'), valeur: String(tot.nbFaible), ton: tot.nbFaible ? 'alerte' : 'bon', detail: `${t('rent.clients')} ${tot.nbClients} · ${t('rent.sponsors')} ${tot.nbSponsors}`, id: 'rent-tot-faible' }),
    ]));
    pgClassement.definir(rows);
    const faibles = ventesMargeFaible(p);
    C.vider(zoneFaibles).append(C.carte({
      id: 'rent-faibles-carte', titre: t('rent.faibles_titre', { seuil: etat.seuil }), sousTitre: t('rent.faibles_aide'), ton: faibles.length ? 'alerte' : undefined,
      enfants: [pgFaibles.el],
    }));
    pgFaibles.definir(faibles);
    return { rows, tous };
  }

  function rendreControles() {
    const select = (nom, cles, cle, valeur, libelleDe, id) => {
      const c = C.champ({ nom, libelle: t(cle), type: 'select', valeur, options: cles.map((x) => ({ valeur: String(x), libelle: libelleDe(x) })) });
      c.input.id = id;
      c.input.querySelector('option[value=""]')?.remove();   // toujours une valeur choisie
      return c;
    };
    const periode = select('periode', PERIODES_RENTABLES, 'rent.periode', etat.periode, (x) => t(`rent.periode.${x}`), 'rent-periode');
    periode.input.addEventListener('change', () => { etat.periode = periode.input.value || '90'; charger(); });
    const tri = select('tri', TRIS_RENTABLES, 'rent.tri', etat.tri, (x) => t(`rent.tri.${x}`), 'rent-tri');
    tri.input.addEventListener('change', () => { etat.tri = tri.input.value || 'benefice'; recalculer(); });
    const seuil = select('seuil', SEUILS, 'rent.seuil', String(etat.seuil), (x) => t('rent.seuil_valeur', { n: x }), 'rent-seuil');
    seuil.input.addEventListener('change', () => { etat.seuil = Number(seuil.input.value) || SEUIL_MARGE_DEFAUT; recalculer(); });
    const recherche = C.champ({ nom: 'recherche', libelle: t('rent.recherche'), type: 'search', inputmode: 'search', placeholder: t('rent.recherche_aide'), valeur: etat.recherche, autocomplete: 'off' });
    recherche.input.id = 'rent-recherche';
    recherche.input.addEventListener('input', () => { etat.recherche = recherche.input.value; recalculer(); });
    const bascules = C.el('div', { class: 'filtres', attrs: { role: 'group', 'aria-label': t('rent.filtres') } });
    const bascule = (cle, id, libelle) => {
      const b = C.bouton({ libelle, variante: etat[cle] ? 'principal' : 'secondaire', plein: true, id,
        onClick: () => { etat[cle] = !etat[cle]; majBascules(); recalculer(); } });
      b.setAttribute('aria-pressed', String(etat[cle]));
      return b;
    };
    const majBascules = () => {
      C.vider(bascules).append(bascule('faible', 'rent-filtre-faible', t('rent.filtre_faible')), bascule('perte', 'rent-filtre-perte', t('rent.filtre_perte')));
    };
    majBascules();
    C.vider(zoneControles).append(recherche.el, C.el('div', { class: 'filtres-deux' }, periode.el, tri.el), seuil.el, bascules);
  }

  function monter() {
    C.vider(conteneur).append(
      entete(), zoneControles, zoneResume,
      C.carte({ id: 'rent-carte', titre: t('rent.classement'), sousTitre: t('rent.note_dette'), enfants: [pgClassement.el] }),
      zoneFaibles);
    rendreControles();
    recalculer();
  }

  await charger();
  return () => { actif = false; };
}

export const rendre = afficher;
