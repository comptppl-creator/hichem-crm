// =============================================================================
// src/ui/bilan-jour.js — « Fin de journée » (ARCHITECTURE §34, D41).
//   blocTerminerJournee(ctx, tableau, {aujourdhui, today, recharger}) → HTMLElement | null   (employé, dans Mon tableau du jour)
//     Bouton « Terminer ma journée » → panneau : chaque tâche du tableau, « Fait » / « Reporté à demain » (+ raison ≤ 140),
//     le reste = « non traité ». Rien de bloquant ; on peut rouvrir et modifier le bilan le même jour.
//   carteFinDeJournee(ctx) → HTMLElement   (admin, sur Aujourd'hui) : une ligne par personne pour le jour choisi, détail au toucher.
// Listes : pagination EXISTANTE (ui/pagination.listePaginee). Tout en textContent (C.el).
// =============================================================================
import * as C from './composants.js';
import { t, formatDate } from '../i18n/index.js';
import { listePaginee } from './pagination.js';
import {
  tachesDuBilan, construireEntrees, decoderLignes, fusionnerEntrees, resumeEntrees, resumeParPersonne, partiesResume, joursChoix, RAISON_MAX,
} from '../core/bilan-jour.js';
import { toutFait } from '../core/fete.js';
import { feter } from './fete.js';

const slug = (s) => String(s).replace(/[^A-Za-z0-9_-]/g, '_');

export function blocTerminerJournee(ctx, tableau, { aujourdhui = null, today, recharger } = {}) {
  const { taches, tronque } = tachesDuBilan(tableau);
  if (taches.length === 0) return null;
  let existantes = decoderLignes(aujourdhui?.lignes);
  const marques = {};
  for (const e of existantes) marques[e.cle] = { etat: e.etat, raison: e.raison };

  const compteur = C.el('p', { class: 'fin-compteur', id: 'fin-compteur', attrs: { role: 'status' }, aria: { live: 'polite' } });
  const majCompteur = () => {
    const r = resumeEntrees(construireEntrees(taches, marques));
    compteur.textContent = t('fin.compteur', { faits: r.faits, reportes: r.reportes, non: r.nonTraites });
  };

  const rendreLigne = (tache) => {
    const zone = C.el('div', { class: 'fin-ligne', id: `fin-ligne-${slug(tache.cle)}` });
    const dessiner = () => {
      const etat = marques[tache.cle]?.etat ?? 'non_traite';
      const btn = (cible, id) => {
        const b = C.bouton({ libelle: t(`fin.${cible}`), variante: etat === cible ? 'principal' : 'secondaire', plein: true, id,
          onClick: () => {
          marques[tache.cle] = { etat: etat === cible ? 'non_traite' : cible, raison: marques[tache.cle]?.raison ?? '' };
          majCompteur(); dessiner();
          if (marques[tache.cle].etat !== 'fait') return;
          feter(ctx, { type: 'tache', cle: tache.cle, genre: tache.type === 'relances' || tache.type === 'retours' ? 'relance' : undefined });
          if (tronque === 0 && toutFait(taches, marques)) feter(ctx, { type: 'journee' });
        } });
        b.setAttribute('aria-pressed', String(etat === cible));
        return b;
      };
      C.vider(zone).append(
        C.el('p', { class: 'fin-titre', text: tache.titre || tache.cle }),
        C.el('div', { class: 'fin-boutons', attrs: { role: 'group' }, aria: { label: t('fin.etat_tache', { titre: tache.titre || tache.cle }) } },
          btn('fait', `fin-fait-${slug(tache.cle)}`), btn('reporte', `fin-reporte-${slug(tache.cle)}`)));
      if (etat === 'reporte') {
        const champ = C.champ({ nom: 'raison', libelle: t('fin.raison'), valeur: marques[tache.cle]?.raison ?? '', longueurMax: RAISON_MAX });
        champ.input.id = `fin-raison-${slug(tache.cle)}`;
        champ.input.addEventListener('input', () => { marques[tache.cle] = { etat: 'reporte', raison: champ.input.value.slice(0, RAISON_MAX) }; });
        zone.append(champ.el);
      }
    };
    dessiner();
    return zone;
  };

  const liste = listePaginee({ items: taches, rendreLigne, id: 'fin-liste', etiquette: t('fin.titre') });
  const enregistrer = C.bouton({ libelle: t('fin.enregistrer'), plein: true, id: 'fin-enregistrer', onClick: async () => {
    try {
      const entrees = fusionnerEntrees(construireEntrees(taches, marques), existantes);
      const { enregistrerBilan } = await import('../data/bilans-jour.js');
      await enregistrerBilan({ entrees, today });
      existantes = entrees;
      C.toast(t('fin.enregistre'), 'succes');
      if (recharger) await recharger();
    } catch (e) { C.toast(`${t('fin.erreur')} ${C.messageErreur(e)}`, 'erreur'); }
  } });
  const panneau = C.el('div', { class: 'fin-panneau', id: 'fin-panneau', hidden: true },
    C.el('p', { class: 'texte-discret', text: t('fin.aide') }),
    existantes.length ? C.el('p', { class: 'texte-discret', id: 'fin-deja', text: t('fin.deja') }) : null,
    tronque > 0 ? C.el('p', { class: 'texte-discret', text: t('fin.tronque', { n: tronque }) }) : null,
    liste.el, compteur, enregistrer,
    C.bouton({ libelle: t('fin.fermer'), variante: 'discret', plein: true, id: 'fin-fermer', onClick: () => { panneau.hidden = true; ouvrir.hidden = false; } }));
  const ouvrir = C.bouton({ libelle: t('fin.bouton'), plein: true, id: 'fin-ouvrir', variante: 'secondaire',
    onClick: () => { panneau.hidden = false; ouvrir.hidden = true; majCompteur(); } });
  majCompteur();
  return C.el('div', { class: 'fin-bloc' }, ouvrir, panneau);
}

// ---------------------------------------------------------------------------
// Admin : récap « Fin de journée »
// ---------------------------------------------------------------------------
function phrase(r) {
  const p = partiesResume(r);
  if (!p.length) return t('fin.rien');
  return p.map(([k, n]) => t(`fin.n.${k}${n === 1 ? '_un' : ''}`, { n })).join(', ');
}

export function carteFinDeJournee(ctx) {
  const today = ctx.today();
  const zone = C.el('div', { class: 'pile', id: 'fin-recap' });
  const choix = C.champ({ nom: 'fin-jour', libelle: t('fin.jour'), type: 'select', valeur: today,
    options: joursChoix(today).map((j) => ({ valeur: j, libelle: j === today ? t('fin.jour.aujourdhui', { date: formatDate(j) }) : formatDate(j) })) });
  choix.input.id = 'fin-jour';
  choix.input.firstElementChild?.remove(); // pas d'option « Choisir » : un jour est toujours sélectionné
  choix.input.value = today;
  let jeton = 0;

  const detail = (r) => {
    if (!r.aBilan || r.entrees.length === 0) return C.el('p', { class: 'texte-discret', text: t('fin.detail_vide') });
    const items = r.entrees.map((e) => C.el('div', { class: 'fin-detail-ligne' },
      C.el('span', { class: 'fin-detail-titre', text: e.titre || e.cle }),
      C.badge(t(`fin.etat.${e.etat}`), e.etat === 'fait' ? 'succes' : e.etat === 'reporte' ? 'alerte' : 'neutre'),
      e.raison ? C.el('span', { class: 'texte-discret', text: t('fin.raison_detail', { raison: e.raison }) }) : null));
    return listePaginee({ items, rendreLigne: (x) => x, id: `fin-det-${slug(r.uid)}` }).el;
  };

  const dessiner = (rows) => {
    C.vider(zone);
    if (rows.length === 0) { zone.append(C.el('p', { class: 'texte-discret', text: t('fin.aucun') })); return; }
    const lignes = rows.map((r) => {
      const corps = C.el('div', { class: 'fin-detail', hidden: true, id: `fin-detail-${slug(r.uid)}` }, detail(r));
      const b = C.el('button', { type: 'button', class: 'ligne-principal fin-ligne-admin', id: `fin-personne-${slug(r.uid)}`, aria: { expanded: 'false' },
        on: { click: () => { corps.hidden = !corps.hidden; b.setAttribute('aria-expanded', String(!corps.hidden)); } } },
      C.el('span', { class: 'ligne-textes' }, C.el('span', { class: 'ligne-titre', text: r.aBilan ? `${r.nom} : ${phrase(r)}` : `${r.nom} : ${t('fin.sans_bilan')}` })));
      return C.el('div', { class: ['ligne', r.aBilan ? null : 'ton-alerte'] }, b, corps);
    });
    zone.append(listePaginee({ items: lignes, rendreLigne: (x) => x, id: 'fin-recap-liste', etiquette: t('fin.carte_titre') }).el);
  };

  const charger = async () => {
    const moi = ++jeton;
    C.vider(zone).append(C.chargement());
    try {
      const jour = choix.input.value || today;
      const [{ chargerBilansDuJour }, { listerUtilisateurs }] = await Promise.all([import('../data/bilans-jour.js'), import('../data/utilisateurs.js')]);
      const [bilans, users] = await Promise.all([chargerBilansDuJour(jour), listerUtilisateurs().catch(() => [])]);
      if (moi !== jeton) return;
      // « Sans bilan » seulement pour aujourd'hui (les comptes actuels ne disent rien d'un jour passé).
      const equipe = jour === today ? users.filter((u) => u.role === 'equipe' && u.actif === true).map((u) => ({ uid: u.id, nom: u.nom })) : [];
      dessiner(resumeParPersonne(bilans, { equipe }));
    } catch (e) {
      if (moi === jeton) C.vider(zone).append(C.erreurLisible(e, { reessayer: charger }));
    }
  };
  choix.input.addEventListener('change', charger);
  charger();
  return C.carte({ id: 'fin-journee-admin', titre: t('fin.carte_titre'), sousTitre: t('fin.carte_aide'), enfants: [choix.el, zone] });
}
