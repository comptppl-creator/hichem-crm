// =============================================================================
// src/ui/ciblage.js — Saisie et affichage du « ciblage attendu » (D56) : âge min / max (liste courte), genre, placements
// (cases ≥ 48 px), note ≤ 200. Tout est facultatif. Réutilisé par la fiche client, la création de sponsor, le détail d'un sponsor
// et la demande de vérification. Aucun montant. textContent partout.
// =============================================================================
import * as C from './composants.js';
import { t } from '../i18n/index.js';
import { modaleSaisie } from './clients-commun.js';
import { GENRES, PLACEMENTS, MAX_NOTE_CIBLAGE, normaliserCiblage, validerCiblage, elementsCiblage, suggestionCiblage, ciblageRenseigne } from '../core/ciblage.js';

/** Liste courte d'âges (la valeur déjà enregistrée, même hors liste, est ajoutée pour ne rien perdre). */
export const AGES_COURTS = [13, 16, 18, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65];

/** Une ligne lisible : « 18–45 ans · Femmes · Facebook, Instagram · note » ; '' si rien de renseigné. */
export function ligneCiblage(c) {
  const e = elementsCiblage(c);
  if (!e) return '';
  const morceaux = [];
  if (e.age) morceaux.push(t('ciblage.ans', { age: e.age }));
  morceaux.push(t(`ciblage.genre.${e.genre}`));
  if (e.placements.length) morceaux.push(e.placements.map((p) => t(`ciblage.pl.${p}`)).join(', '));
  if (e.note) morceaux.push(e.note);
  return morceaux.join(' · ');
}

/** Champs d'édition (à passer à modaleSaisie) + lecture du ciblage saisi. `avecNote` : la note n'existe que sur la fiche / le sponsor. */
export function champsCiblage(init = null, { avecNote = true } = {}) {
  const c = normaliserCiblage(init ?? { ageMin: null, ageMax: null, genre: 'tous', placements: [] }) ?? { ageMin: null, ageMax: null, genre: 'tous', placements: [], note: '' };
  const ages = (v) => [...new Set([...AGES_COURTS, ...(Number.isInteger(v) ? [v] : [])])].sort((a, b) => a - b);
  const selectAge = (nom, valeur, libelle) => {
    const ch = C.champ({ nom, libelle, type: 'select', valeur: valeur ?? '', options: ages(valeur).map((a) => ({ valeur: String(a), libelle: t('ciblage.ans_court', { n: a }) })) });
    ch.input.options[0].textContent = t('ciblage.sans_limite');
    ch.input.id = `ciblage-${nom}`;
    return ch;
  };
  const ageMin = selectAge('ageMin', c.ageMin, t('ciblage.age_min'));
  const ageMax = selectAge('ageMax', c.ageMax, t('ciblage.age_max'));
  const genre = C.champ({ nom: 'genre', libelle: t('ciblage.genre'), type: 'select', valeur: c.genre ?? 'tous',
    options: GENRES.map((g) => ({ valeur: g, libelle: t(`ciblage.genre.${g}`) })) });
  genre.input.options[0].remove();                 // « Choisir » n'a pas de sens : « Tous » est la valeur par défaut
  genre.input.id = 'ciblage-genre';
  const choisis = new Set(c.placements ?? []);
  const cases = PLACEMENTS.map((p) => {
    const input = C.el('input', { type: 'checkbox', id: `ciblage-pl-${p}`, class: 'ver-case', data: { placement: p }, checked: choisis.has(p) });
    return { p, input, ligne: C.el('label', { class: 'ver-select', attrs: { for: `ciblage-pl-${p}` } }, input, C.el('span', { text: t(`ciblage.pl.${p}`) })) };
  });
  const erreurEl = C.el('p', { class: 'champ-erreur', hidden: true, attrs: { role: 'alert' } });
  const placements = {
    nom: 'placements', requis: false, input: cases[0].input,
    el: C.el('fieldset', { class: 'champ-cases' }, C.el('legend', { class: 'champ-libelle', text: t('ciblage.placements') }), ...cases.map((x) => x.ligne), erreurEl),
    lire: () => cases.filter((x) => x.input.checked).map((x) => x.p),
    erreur: (m) => { erreurEl.textContent = m ?? ''; erreurEl.hidden = !m; },
    focus: () => cases[0].input.focus(),
  };
  const note = avecNote ? C.champ({ nom: 'note', libelle: t('ciblage.note'), type: 'textarea', lignes: 2, longueurMax: MAX_NOTE_CIBLAGE, valeur: c.note ?? '' }) : null;
  if (note) note.input.id = 'ciblage-note';
  const champs = [ageMin, ageMax, genre, placements, note].filter(Boolean);
  const lire = (v) => {
    const n = (x) => (x === null || x === undefined || x === '' ? null : Number(x));
    return { ageMin: n(v.ageMin), ageMax: n(v.ageMax), genre: v.genre || 'tous', placements: v.placements ?? [], ...(avecNote ? { note: v.note ?? '' } : {}) };
  };
  const valider = (v) => {
    const r = validerCiblage(normaliserCiblage(lire(v), { avecNote }), { avecNote });
    return r.erreurs.map((e) => ({ champ: e.champ === 'ageMax' && e.code === 'age_inverse' ? 'ageMax' : e.champ, code: e.code, message: t(`ciblage.err.${e.code}`) }));
  };
  return { champs, lire, valider };
}

/** Fenêtre d'édition du ciblage ; `enregistrer(ciblage|null)` est appelée à la validation. → true si enregistré. */
export async function modifierCiblage({ titre, init = null, enregistrer, aide = null, avecNote = true, ok } = {}) {
  const { champs, lire, valider } = champsCiblage(init, { avecNote });
  return modaleSaisie({
    titre, champs, ok, contenu: aide ? [C.el('p', { class: 'texte-discret', text: aide })] : [],
    valider, onValider: (v) => enregistrer(normaliserCiblage(lire(v), { avecNote })),
  });
}

/**
 * Bloc « Ciblage attendu » d'un formulaire de création de sponsor : SUGGESTION pré-remplie (sponsor précédent, sinon fiche du
 * client), modifiable ; jamais devinée. La valeur est posée après la création (modification légère du sponsor). Suit le client
 * choisi tant que l'employé n'a pas modifié lui-même.
 * → { champ (à mettre dans `champs`), valeur() → ciblage|null, maj(client) }
 */
export function blocCiblageForm({ client = null, precedent = null } = {}) {
  let valeur = suggestionCiblage({ precedent, client });
  let touche = false;
  const resume = C.el('p', { class: 'texte-discret', id: 'ciblage-form-resume', attrs: { role: 'status' } });
  const rendre = () => { resume.textContent = valeur ? t('ciblage.suggestion', { ligne: ligneCiblage(valeur) }) : t('ciblage.aucun_form'); };
  const bouton = C.bouton({
    libelle: t('ciblage.modifier'), variante: 'secondaire', plein: true, id: 'btn-ciblage-form',
    onClick: async () => {
      await modifierCiblage({ titre: t('ciblage.titre_modif'), init: valeur, aide: t('ciblage.aide_form'),
        enregistrer: (c) => { valeur = ciblageRenseigne(c) ? c : null; touche = true; rendre(); } });
    },
  });
  rendre();
  const el = C.el('div', { class: 'ciblage-form', id: 'bloc-ciblage-form' }, C.el('span', { class: 'champ-libelle', text: t('ciblage.titre') }), resume, bouton);
  return {
    champ: { el, nom: '_ciblage', lire: () => null, erreur() {}, focus() {} },
    valeur: () => valeur,
    maj: (c) => { if (!touche) { valeur = suggestionCiblage({ precedent, client: c }); rendre(); } },
  };
}
