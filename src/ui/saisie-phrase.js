// =============================================================================
// src/ui/saisie-phrase.js — « Saisie rapide » du formulaire Nouveau sponsoring (lot 30, D32).
// Un champ texte + bouton « Comprendre » + (si le navigateur sait) un bouton micro (Web Speech API, fr-FR ou ar-DZ).
// L'analyse est 100 % locale (core/saisie-phrase.js) : aucun appel réseau de notre part. Le bloc est HORS du <form> :
// la touche Entrée ne peut jamais enregistrer le sponsoring ; il ne fait que pré-remplir, l'employé vérifie et valide.
// Tout le texte affiché passe par textContent (jamais innerHTML).
// =============================================================================
import * as C from './composants.js';
import { t, langue } from '../i18n/index.js';
import { formatDzd, formatUsd } from '../core/money.js';
import { analyserPhrase, valeursFormulaire } from '../core/saisie-phrase.js';

/** Constructeur de reconnaissance vocale du navigateur, ou null (le micro est alors masqué). */
export function reconnaissanceDispo(fenetre = typeof window !== 'undefined' ? window : null) {
  return fenetre?.SpeechRecognition ?? fenetre?.webkitSpeechRecognition ?? null;
}

/**
 * @param {object} o
 * @param {Array} o.clients  clients proposables (non archivés)
 * @param {Array} o.offres   offres actives
 * @param {(valeurs:object)=>Promise<string[]>|string[]} o.appliquer  écrit les valeurs dans le formulaire (sans écraser
 *   ce que l'employé a touché) ; renvoie les noms de champs laissés tels quels car déjà remplis par l'employé.
 */
export function blocSaisiePhrase({ clients, offres, appliquer }) {
  const champ = C.champ({ nom: 'saisieRapide', libelle: t('phrase.label'), placeholder: t('phrase.exemple'), autocomplete: 'off', longueurMax: 300 });
  champ.input.id = 'saisie-phrase';
  champ.input.setAttribute('enterkeyhint', 'go');
  const recap = C.el('div', { class: 'phrase-recap', id: 'phrase-recap', attrs: { role: 'status', 'aria-live': 'polite' } });
  let choix = {};
  let phrase = '';

  const nomChamp = (c) => t(`phrase.champ_${c}`);
  const libPlateforme = (p) => t(`sponso.plateforme.${p}`);

  async function rendre() {
    const a = analyserPhrase(phrase, { clients, offres }, choix);
    C.vider(recap);
    if (a.vide) { recap.append(C.el('p', { class: 'texte-discret', text: t('phrase.rien') })); return; }
    const v = valeursFormulaire(a);
    const ignores = await appliquer(v);
    const dejaTouches = new Set(ignores ?? []);
    const parts = [];
    if (a.client.statut === 'trouve') parts.push(t('phrase.p_client', { nom: a.client.client.nom }));
    if (v.prix) parts.push(t('phrase.p_prix', { montant: formatDzd(Number(v.prix)) }));
    if (v.budget) parts.push(t('phrase.p_budget', { montant: formatUsd(Math.round(Number(v.budget.replace(',', '.')) * 100)) }));
    if (v.duree) parts.push(t('phrase.p_duree', { n: v.duree }));
    if (v.plateforme) parts.push(t('phrase.p_plateforme', { nom: libPlateforme(v.plateforme) }));
    if (a.offre.statut === 'trouve') parts.push(t('phrase.p_offre', { nom: a.offre.offre.nom }));
    if (parts.length) {
      recap.append(C.el('p', { class: 'phrase-compris', id: 'phrase-compris', text: t('phrase.compris', { liste: parts.join(', ') }) }),
        C.el('p', { class: 'texte-discret', text: t('phrase.verifier') }));
    }
    if (dejaTouches.size) recap.append(C.el('p', { class: 'texte-discret', id: 'phrase-deja', text: t('phrase.deja', { liste: [...dejaTouches].map(nomChamp).join(', ') }) }));

    const chips = (texte, items, id) => {
      recap.append(C.el('p', { class: 'phrase-question', text: texte }),
        C.el('div', { class: 'phrase-candidats', id }, items.map((it) => C.bouton({ libelle: it.libelle, variante: 'secondaire',
          onClick: () => { choix = { ...choix, ...it.choix }; return rendre(); } }))));
    };
    if (a.client.statut === 'ambigu') {
      chips(t('phrase.client_ambigu'), a.client.candidats.map((c) => ({ libelle: c.nom, choix: { clientId: c.id } })), 'phrase-cand-client');
    } else if (a.client.statut === 'aucun') {
      recap.append(C.el('p', { class: 'texte-discret', id: 'phrase-client-aucun',
        text: a.client.texte ? t('phrase.client_aucun', { texte: a.client.texte }) : t('phrase.client_aucun_vide') }));
    }
    if (a.offre.statut === 'ambigu') chips(t('phrase.offre_ambigu'), a.offre.candidats.map((o) => ({ libelle: o.nom, choix: { offreId: o.id } })), 'phrase-cand-offre');
    for (const amb of a.ambigus) {
      const cle = { prix: 'prixDzd', budget: 'budgetUsdCents', duree: 'dureeJours', plateforme: 'plateforme' }[amb.champ];
      const lib = (x) => (amb.champ === 'prix' ? formatDzd(x) : amb.champ === 'budget' ? formatUsd(x) : amb.champ === 'duree' ? t('phrase.p_duree', { n: x }) : libPlateforme(x));
      chips(t(`phrase.ambigu_${amb.champ}`), amb.valeurs.map((x) => ({ libelle: lib(x), choix: { [cle]: x } })), `phrase-cand-${amb.champ}`);
    }
    if (a.nonClasses.length) recap.append(C.el('p', { class: 'texte-discret', id: 'phrase-non-classe', text: t('phrase.non_classe', { liste: a.nonClasses.join(', ') }) }));
  }

  const comprendre = () => { phrase = champ.input.value; choix = {}; return rendre(); };
  const bouton = C.bouton({ libelle: t('phrase.comprendre'), variante: 'principal', id: 'btn-phrase-comprendre', onClick: comprendre });
  champ.input.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); comprendre(); } });

  // -- Micro (si le navigateur le permet) ----------------------------------------
  const barre = C.el('div', { class: 'phrase-barre' }, bouton);
  const SR = reconnaissanceDispo();
  let micro = null;
  let extra = [];
  if (SR) {
    const sel = C.champ({ nom: 'langueMicro', libelle: t('phrase.langue'), type: 'select', valeur: langue() === 'ar' ? 'ar-DZ' : 'fr-FR',
      options: [{ valeur: 'fr-FR', libelle: t('phrase.langue_fr') }, { valeur: 'ar-DZ', libelle: t('phrase.langue_ar') }] });
    sel.input.id = 'phrase-langue';
    const etat = C.el('p', { class: 'texte-discret', id: 'phrase-micro-etat', attrs: { role: 'status' } });
    let rec = null;
    const arreter = () => { try { rec?.stop(); } catch { /* déjà arrêté */ } };
    micro = C.bouton({ libelle: t('phrase.micro'), variante: 'secondaire', id: 'btn-phrase-micro', onClick: () => {
      if (rec) { arreter(); return; }
      const r = new SR();
      rec = r;
      r.lang = sel.lire() || 'fr-FR'; r.interimResults = false; r.maxAlternatives = 1; r.continuous = false;
      r.onresult = (e) => {
        const texte = e?.results?.[0]?.[0]?.transcript ?? '';
        if (texte.trim()) { champ.input.value = texte.trim(); comprendre(); }
      };
      r.onerror = (e) => {
        const err = e?.error;
        etat.textContent = err === 'not-allowed' || err === 'service-not-allowed' ? t('phrase.micro_refus')
          : err === 'no-speech' || err === 'aborted' ? t('phrase.micro_rien') : t('phrase.micro_indispo');
      };
      r.onend = () => { rec = null; micro.querySelector('.btn-libelle').textContent = t('phrase.micro'); if (etat.textContent === t('phrase.micro_ecoute')) etat.textContent = ''; };
      try {
        r.start();
        etat.textContent = t('phrase.micro_ecoute');
        micro.querySelector('.btn-libelle').textContent = t('phrase.micro_stop');
      } catch { rec = null; etat.textContent = t('phrase.micro_indispo'); }
    } });
    barre.append(micro);
    extra = [sel.el, etat, C.el('p', { class: 'texte-discret', text: t('phrase.micro_note') })];
  }

  const el = C.el('section', { class: 'carte phrase-bloc', id: 'bloc-saisie-phrase', attrs: { 'aria-label': t('phrase.titre') } },
    C.el('h2', { class: 'phrase-titre', text: t('phrase.titre') }),
    C.el('p', { class: 'texte-discret', text: t('phrase.aide') }),
    champ.el, barre, ...extra, recap);
  return { el };
}
