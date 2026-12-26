// =============================================================================
// src/ui/supervision.js — « Supervision » (admin, sous-écran d'Alertes : #/alertes/supervision ; ARCHITECTURE « Supervision admin »).
//   1. Santé des alertes (par état / niveau / origine, les plus anciennes non traitées, pages numérotées)
//   2. Fraîcheur de l'assistant externe (à jour / en retard / jamais reçu ; seuil réglable, 6 h par défaut)
//   3. Dernier contrôle interne (date, constats, erreurs)
//   4. Matrice des rôles (lecture seule, générée depuis les constantes)
// Lectures bornées, aucune écriture hors seuil de l'assistant (settings/controle).
// =============================================================================
import * as C from './composants.js';
import { t, formatDate, formatHeure } from '../i18n/index.js';
import { listePaginee } from './pagination.js';
import { jourDe } from '../core/dates.js';
import { ROLES_COMPTES } from '../core/constants.js';
import { STATUTS_ALERTE, NIVEAUX_ALERTE, alertesAutomatiques, statutNormalise } from '../core/alertes.js';
import { resumeAnomalies } from '../core/anomalies.js';
import {
  santeAlertes, fraicheurAssistant, dernierControle, matriceRoles, seuilAssistant, validerSeuil, SEUIL_MIN_HEURES, SEUIL_MAX_HEURES,
} from '../core/supervision.js';

const TON_NIVEAU = { urgent: 'danger', attention: 'alerte', info: 'info' };
const TON_FRAICHEUR = { a_jour: 'succes', en_retard: 'danger', jamais: 'neutre' };
const dateHeure = (ms) => `${formatDate(jourDe(ms))} ${formatHeure(ms)}`;
const ORIGINES = ['equipe', 'assistant', 'auto', 'controle'];

function compteurs(titre, entrees, prefixe, id) {
  return C.carte({ id, titre, enfants: [C.el('ul', { class: 'liste-compteurs' },
    ...entrees.map(([cle, n]) => C.el('li', { class: 'ligne-compteur' }, C.el('span', { text: t(`${prefixe}${cle}`) }), C.badge(String(n), n > 0 ? 'info' : 'neutre'))))] });
}

/** Libellé d'un écran de la matrice : clé de menu traduite, ou « Menu › sous-écran ». */
// Sous-écrans : leur titre traduit, jamais le nom technique de la route.
const TITRES_SOUS = {
  'equipe/rh': 'rh.titre', 'equipe/evaluation': 'equipe.eval.titre', 'reglages/utilisateurs': 'reglages.users.titre', 'reglages/import': 'import.titre',
  'alertes/supervision': 'supervision.titre', 'alertes/a-valider': 'avalider.titre', 'argent/ajustement': 'argent.ajustement.titre',
  'argent/dollars': 'argent.onglet.dollars', 'argent/dollars-achat': 'argent.onglet.dollars', 'argent/caisses': 'argent.onglet.caisses',
  'argent/resultat': 'argent.onglet.resultat',
};
export function libelleEcran(cle) {
  const [a, b] = String(cle).split('/');
  const base = a === 'alertes' ? t('ecran.alertes') : t(`menu.${a}`);
  return b ? `${base} › ${t(TITRES_SOUS[cle] ?? (a === 'equipe' ? `equipe.${b}.titre` : `reglages.${b}.titre`))}` : base;
}

export async function afficher(conteneur, ctx) {
  let actif = true;
  const entete = () => C.titreEcran(t('supervision.titre'), { sousTitre: t('supervision.sous_titre'), retour: '#/alertes',
    actions: [C.bouton({ libelle: t('bouton.actualiser'), variante: 'discret', icone: 'rafraichir', onClick: () => charger(), id: 'btn-actualiser-supervision' })] });

  async function charger() {
    if (!actif) return;
    C.actualiser(conteneur, () => [entete(), C.chargement()]);
    try {
      const [api, core] = await Promise.all([import('../data/supervision.js'), import('../data/alertes.js')]);
      const today = ctx.today();
      const d = await api.chargerSupervision();
      const autres = await core.chargerAlertes(today);
      if (!actif) return;
      const autos = alertesAutomatiques({ today, now: ctx.now(), clients: autres.clients, operations: autres.operations,
        comptesPub: autres.comptesPub, reclamations: autres.reclamations, services: autres.services, reglages: ctx.reglages, observations: autres.observations,
        sponsorsOuverts: autres.sponsorsOuverts, verifications: autres.verifications, moi: { uid: ctx.session?.uid ?? null, estAdmin: true } });
      const sante = santeAlertes(d.stockees, { nbAutos: autos.length });
      const fraicheur = fraicheurAssistant(d.assistant, { now: ctx.now(), seuilHeures: seuilAssistant(d.controle) });
      const { MENU, SOUS_ROUTES_ADMIN } = await import('./app.js');
      const matrice = matriceRoles({ roles: ROLES_COMPTES, menu: MENU.map((m) => m.cle), sousRoutesAdmin: [...SOUS_ROUTES_ADMIN] });
      C.vider(conteneur).append(entete(), blocSante(sante), blocAssistant(fraicheur, api), blocControle(dernierControle(d.controle)), blocAnomalies(d.anomalies), blocMatrice(matrice));
    } catch (e) {
      if (!actif) return;
      C.vider(conteneur).append(entete(), C.erreurLisible(e, { reessayer: charger }));
    }
  }

  // ----- 1. Santé -----
  function blocSante(s) {
    const liste = listePaginee({ id: 'sup-anciennes', etiquette: t('supervision.anciennes'), items: s.plusAnciennes,
      vide: C.etatVide({ titre: t('supervision.anciennes_vide'), icone: 'check' }),
      rendreLigne: (a) => C.ligneCliquable({ id: `sup-${a.id}`, titre: a.titre ?? '', lien: '#/alertes',
        detail: [t(`alertes.statut1.${statutNormalise(a.statut)}`), t(`alertes.source.${a.source}`), a.date ? formatDate(a.date) : ''].filter(Boolean).join(' · '),
        ton: TON_NIVEAU[a.niveau] ?? 'neutre', badge: C.badge(t(`alertes.niveau.${a.niveau}`), TON_NIVEAU[a.niveau] ?? 'neutre') }) });
    return C.el('section', { class: 'pile', id: 'sup-sante' },
      C.el('h2', { class: 'titre-section', text: t('supervision.sante') }),
      C.el('p', { class: 'texte-discret', id: 'sup-resume', text: t('supervision.sante_resume', { actives: s.actives, total: s.total }) }),
      compteurs(t('supervision.par_etat'), STATUTS_ALERTE.map((k) => [k, s.parStatut[k]]), 'alertes.statut1.', 'sup-etat'),
      compteurs(t('supervision.par_niveau'), NIVEAUX_ALERTE.map((k) => [k, s.parNiveau[k]]), 'alertes.niveau.', 'sup-niveau'),
      compteurs(t('supervision.par_origine'), ORIGINES.map((k) => [k, s.parOrigine[k]]), 'alertes.source.', 'sup-origine'),
      C.carte({ titre: t('supervision.anciennes'), enfants: [liste.el] }));
  }

  // ----- 2. Assistant -----
  function blocAssistant(f, api) {
    const champ = C.champ({ nom: 'seuil', libelle: t('supervision.seuil'), type: 'number', inputmode: 'numeric', min: SEUIL_MIN_HEURES, max: SEUIL_MAX_HEURES,
      valeur: String(f.seuilHeures), aide: t('supervision.seuil_aide', { min: SEUIL_MIN_HEURES, max: SEUIL_MAX_HEURES }) });
    champ.input.id = 'sup-seuil';
    const enregistrer = C.bouton({ libelle: t('bouton.enregistrer'), variante: 'secondaire', id: 'sup-seuil-ok', onClick: async () => {
      const h = validerSeuil(champ.input.value);
      if (h === null) { champ.erreur(t('erreur.valeur_inconnue')); return; }
      try { await api.enregistrerSeuilAssistant(h); ctx.toast(t('supervision.seuil_ok'), 'succes'); await charger(); } catch (e) { ctx.toast(C.messageErreur(e), 'erreur'); }
    } });
    const detail = f.etat === 'jamais' ? t('supervision.assistant_jamais')
      : t('supervision.assistant_dernier', { date: dateHeure(f.dernierLe), h: f.ageHeures });
    return C.el('section', { class: 'pile', id: 'sup-assistant' },
      C.el('h2', { class: 'titre-section', text: t('supervision.assistant') }),
      C.carte({ id: 'sup-assistant-carte', enfants: [
        C.badge(t(`supervision.fraicheur.${f.etat}`), TON_FRAICHEUR[f.etat]),
        C.el('p', { class: 'texte-discret', id: 'sup-assistant-detail', text: detail }),
        champ.el, enregistrer] }));
  }

  // ----- 3. Contrôle -----
  function blocControle(c) {
    const enfants = c.execute
      ? [C.el('p', { id: 'sup-controle-date', text: t('supervision.controle_date', { date: dateHeure(c.dernierLe) }) }),
        C.el('p', { class: 'texte-discret', id: 'sup-controle-n', text: t('supervision.controle_n', { n: c.nbConstats ?? '—', e: c.nbErreurs ?? '—' }) })]
      : [C.el('p', { class: 'texte-discret', id: 'sup-controle-date', text: t('supervision.controle_jamais') })];
    return C.el('section', { class: 'pile', id: 'sup-controle' },
      C.el('h2', { class: 'titre-section', text: t('supervision.controle') }), C.carte({ enfants }));
  }

  // ----- 3 bis. Anomalies détectées (erreurs de l'application sur les appareils de l'équipe) -----
  function blocAnomalies(docs) {
    const titre = C.el('h2', { class: 'titre-section', text: t('supervision.anomalies') });
    if (docs === null) return C.el('section', { class: 'pile', id: 'sup-anomalies' }, titre, C.el('p', { class: 'texte-discret', id: 'sup-anomalies-illisible', text: t('supervision.anomalies_illisible') }));
    const r = resumeAnomalies(docs, { now: ctx.now() });
    const liste = listePaginee({ id: 'sup-anom', etiquette: t('supervision.anomalies'), items: r.liste,
      vide: C.etatVide({ titre: t('supervision.anomalies_vide'), icone: 'check' }),
      rendreLigne: (a) => C.ligneCliquable({ id: `sup-an-${a.id}`, titre: a.message, lien: '#/alertes/supervision',
        detail: [dateHeure(a.creeLe ?? 0), t('supervision.anomalie_page', { page: a.page }), a.role ? t(`supervision.role.${a.role}`) : '', a.appareil].filter(Boolean).join(' · '),
        ton: 'danger', badge: C.badge(a.type === 'promesse' ? t('supervision.anomalie_promesse') : t('supervision.anomalie_js'), 'alerte') }) });
    return C.el('section', { class: 'pile', id: 'sup-anomalies' }, titre,
      C.el('p', { class: 'texte-discret', id: 'sup-anomalies-resume', text: t('supervision.anomalies_resume', { h24: r.derniere24h, j7: r.derniere7j }) }),
      C.carte({ enfants: [liste.el] }));
  }

  // ----- 4. Matrice des rôles -----
  function blocMatrice(m) {
    const cartes = m.map((r) => {
      const enfants = [C.el('p', { class: 'texte-discret', text: t(`supervision.droits.${r.role}`) })];
      if (r.crm) enfants.push(C.el('p', { text: `${t('supervision.voit')} : ${r.ecrans.map(libelleEcran).join(', ')}` }));
      else enfants.push(C.el('p', { text: t('supervision.pas_de_crm') }));
      if (r.ecransAdmin.length) enfants.push(C.el('p', { class: 'texte-discret', text: `${t('supervision.reserve')} (${r.ecransAdmin.length}) : ${r.ecransAdmin.map(libelleEcran).join(', ')}` }));
      if (r.refuse.length) enfants.push(C.el('p', { class: 'texte-discret', text: `${t('supervision.refuse')} (${r.refuse.length}) : ${r.refuse.map(libelleEcran).join(', ')}` }));
      return C.carte({ id: `sup-role-${r.role}`, titre: t(`supervision.role.${r.role}`), enfants });
    });
    return C.el('section', { class: 'pile', id: 'sup-matrice' }, C.el('h2', { class: 'titre-section', text: t('supervision.matrice') }), ...cartes);
  }

  await charger();
  return () => { actif = false; };
}

export const rendre = afficher;
