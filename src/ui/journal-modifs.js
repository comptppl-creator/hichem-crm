// =============================================================================
// src/ui/journal-modifs.js — Lot 5 : Réglages › Journal des modifications (admin), lecture seule.
// Période en requête (ts), auteur / type / nature / texte filtrés ici ; lecture par lots de 200, « Voir plus anciens ».
// =============================================================================
import * as C from './composants.js';
import { t, aCle, formatDate, formatHeure } from '../i18n/index.js';
import { formatDzd, formatUsd } from '../core/money.js';
import { jourDe, ajouterJours } from '../core/dates.js';
import { ACTION_VALEURS, filtrerEntrees, natureDe } from '../core/journal-modifs.js';

const LOT = 200;
const COLLECTIONS = ['clients', 'operations', 'sponsorsOuverts', 'lignesSponsorOuvert', 'encaissements', 'ventes', 'depenses',
  'achatsUsd', 'mouvementsCaisse', 'remboursements', 'comptagesCaisse', 'settings', 'chargesFixes', 'comptesPub', 'pubPaiements',
  'contratsPaie', 'avancesSalaire', 'paieMois', 'evaluationsPrimes', 'rdvStudio', 'shootingsStudio', 'propositionsAssistant',
  'users', 'employes', 'services', 'absences'];

const nomCol = (c) => (aCle(`journal.col.${c}`) ? t(`journal.col.${c}`) : c);
const nomChamp = (champ) => {
  const fin = champ.split('.').filter((s) => !/^\d+$/.test(s)).pop();
  return aCle(`journal.champ.${fin}`) ? t(`journal.champ.${fin}`) : champ;
};

function valeur(champ, v) {
  if (v === null || v === undefined) return '—';
  if (typeof v === 'boolean') return t(v ? 'journal.oui' : 'journal.non');
  if (typeof v === 'number' && natureDe(champ) === 'montant') {
    if (/Cents$/.test(champ)) return C.isoler(formatUsd(v));
    if (/Dzd$/.test(champ)) return C.isoler(formatDzd(v));
  }
  if (typeof v === 'string' && /statut$/.test(champ) && aCle(`statut.${v}`)) return t(`statut.${v}`);
  return C.isoler(String(v));
}

function carteEntree(e, noms) {
  const jour = jourDe(e.ts);
  return C.el('div', { class: 'carte journal-entree' },
    C.el('p', { class: 'carte-titre', text: [nomCol(e.col), e.details?.nom].filter(Boolean).join(' · ') }),
    C.el('p', { class: 'texte-discret', text: [`${formatDate(jour)} ${formatHeure(e.ts)}`, noms.get(e.uid) ?? t('journal.inconnu'),
      t(`journal.op.${e.details?.op ?? 'modification'}`),
      // écart entre l'heure du poste et celle du serveur : saisie hors ligne ou horloge déréglée
      Number.isFinite(e.recuLe) && Math.abs(e.recuLe - e.ts) > 600_000
        ? t('journal.recu', { quand: `${formatDate(jourDe(e.recuLe))} ${formatHeure(e.recuLe)}` }) : null].filter(Boolean).join(' · ') }),
    ...(e.changements ?? []).map((c) => C.el('p', { text: `${nomChamp(c.champ)} : ${valeur(c.champ, c.avant)} ${t('journal.fleche')} ${valeur(c.champ, c.apres)}` })));
}

export async function ecranJournal(conteneur, ctx) {
  let actif = true;
  let numero = 0;
  const etat = { du: ajouterJours(ctx.today(), -30), au: ctx.today(), uid: '', col: '', nature: '', recherche: '', docs: [], fin: false, lire: null };
  const noms = new Map();
  const zone = C.el('div', { class: 'pile' });

  const champ = (nom, type, libelle, options) => {
    const c = C.champ({ nom, libelle, type, valeur: etat[nom], options });
    c.input.id = `journal-${nom === 'uid' ? 'auteur' : nom}`;
    if (type === 'select') c.input.firstElementChild.textContent = t('journal.tous');
    return c;
  };
  const du = champ('du', 'date', t('journal.du'));
  const au = champ('au', 'date', t('journal.au'));
  const auteur = champ('uid', 'select', t('journal.auteur'), []);
  const col = champ('col', 'select', t('journal.type'), COLLECTIONS.map((v) => ({ valeur: v, libelle: nomCol(v) })));
  const nature = champ('nature', 'select', t('journal.nature'), ['montant', 'statut'].map((v) => ({ valeur: v, libelle: t(`journal.nature.${v}`) })));
  const recherche = champ('recherche', 'search', t('journal.recherche'));

  function dessiner() {
    const liste = filtrerEntrees(etat.docs, etat);
    const plus = etat.fin ? null : C.bouton({ libelle: t('journal.plus'), variante: 'secondaire', plein: true, id: 'journal-plus', onClick: () => lireLot(numero) });
    C.vider(zone).append(...[
      C.el('p', { class: 'texte-discret', id: 'journal-lus', text: t('journal.lus', { n: liste.length }) }),
      liste.length
        ? C.el('div', { class: 'pile', id: 'journal-liste', attrs: { role: 'group' }, aria: { label: t('journal.liste') } }, liste.map((e) => carteEntree(e, noms)))
        : C.etatVide({ titre: t('journal.vide'), icone: 'vide' }),
      plus,
    ].filter(Boolean));
  }

  async function lireLot(n) {
    try {
      const r = await etat.lire(LOT);
      if (!actif || n !== numero) return;
      etat.docs = etat.docs.concat(r.docs.filter((e) => e.action === ACTION_VALEURS));
      etat.fin = r.fin || r.docs.length === 0;
      dessiner();
    } catch (e) {
      if (actif && n === numero) C.vider(zone).append(C.erreurLisible(e, { reessayer: charger }));
    }
  }

  async function charger() {
    const n = ++numero;
    C.vider(zone).append(C.chargement());
    const { lecteurJournal } = await import('../data/journal-modifs.js');
    // Heure d'Alger (UTC+1) : de 00:00 du premier jour à 23:59:59 du dernier.
    const borne = (jour, heure) => (jour ? Date.parse(`${jour}T${heure}+01:00`) : null);
    Object.assign(etat, { docs: [], fin: false, lire: lecteurJournal({ du: borne(etat.du, '00:00:00.000'), au: borne(etat.au, '23:59:59.999') }) });
    await lireLot(n);
  }

  for (const [c, cle] of [[du, 'du'], [au, 'au']]) c.input.addEventListener('change', () => { etat[cle] = c.input.value; charger(); });
  for (const [c, cle] of [[auteur, 'uid'], [col, 'col'], [nature, 'nature']]) c.input.addEventListener('change', () => { etat[cle] = c.input.value; dessiner(); });
  recherche.input.addEventListener('input', () => { etat.recherche = recherche.input.value; dessiner(); });

  C.vider(conteneur).append(C.titreEcran(t('reglages.journal.titre'), { sousTitre: t('journal.sous_titre'), retour: '#/reglages' }),
    du.el, au.el, auteur.el, col.el, nature.el, recherche.el, zone);
  try {
    const { repos } = await import('../data/repo.js');
    for (const u of await repos.users.list()) noms.set(u.id, u.nom || u.email || u.id);
    auteur.input.append(...[...noms].map(([v, l]) => C.el('option', { value: v, text: l })));
  } catch { /* les noms restent « compte inconnu » */ }
  await charger();
  return () => { actif = false; };
}
