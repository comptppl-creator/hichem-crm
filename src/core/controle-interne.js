// Contrôle interne DÉTERMINISTE (lot 17, docs/ARCHITECTURE.md « Contrôle interne ») : vérifie les sponsorings et les
// encaissements saisis par l'équipe et produit des CONSTATS pour l'administrateur. Fonctions pures : aucune IA, aucun appel
// externe, aucune écriture. Ne modifie JAMAIS un montant, un paiement, une dette ni un sponsor : l'admin décide.
//
// Quatre niveaux :
//   certain               incohérence technique (prix ≤ 0, dates incohérentes, montant ≠ offre sans motif, doublon exact,
//                         paiement supérieur à la dette sans avance, sponsoring d'un client archivé) ;
//   a_verifier            écart fort à l'habitude du client, plateforme jamais utilisée, saisie de nuit, sans exécutant ;
//   inhabituel            écart modéré mais plausible, rythme inhabituel ;
//   donnees_insuffisantes moins de `minHistorique` opérations d'historique : on ne conclut pas.
// Un constat statistique n'est JAMAIS présenté comme une erreur (« À vérifier » / « Inhabituel »).
import { entier, formatDzd, formatUsd } from './money.js';
import { estJour, jourDe, heureDe, ajouterJours } from './dates.js';
import { normaliser } from './text.js';
import { analyserSaisie } from './anti-fautes.js';
import { t as traduire } from '../i18n/index.js';

export const NIVEAUX_CONTROLE = Object.freeze(['certain', 'a_verifier', 'inhabituel', 'donnees_insuffisantes']);
export const CODES_CONTROLE = Object.freeze({
  certain: ['prix_invalide', 'dates_incoherentes', 'montant_offre', 'doublon', 'paiement_sup_dette', 'client_archive'],
  a_verifier: ['prix_ecart_fort', 'budget_ecart_fort', 'duree_ecart_fort', 'plateforme_inedite', 'hors_horaires', 'sans_executant', 'budget_par_jour', 'remboursement_equipe'],
  inhabituel: ['prix_inhabituel', 'budget_inhabituel', 'duree_inhabituelle', 'frequence_inhabituelle', 'offre_inconnue'],
  donnees_insuffisantes: ['donnees_insuffisantes'],
});

/** Seuils configurables (passés en option `seuils`, fusionnés avec ces valeurs). */
export const SEUILS_CONTROLE = Object.freeze({
  minHistorique: 5,     // moins d'opérations d'historique : « données insuffisantes », aucun contrôle statistique
  fenetreJours: 30,     // période contrôlée (jours avant aujourd'hui)
  ecartForte: 2,        // valeur ≥ 2 × la médiane ou ≤ médiane / 2 → « à vérifier »
  ecartModere: 1.5,     // valeur ≥ 1,5 × la médiane ou ≤ médiane / 1,5 → « inhabituel »
  maxParJour: 3,        // à partir de la 3e opération du même client le même jour → « inhabituel »
  nuitDe: 23,           // saisie entre 23 h et 5 h (heure locale) → « à vérifier »
  nuitA: 5,
  joursWeekend: [],     // jours (0 = dimanche … 6 = samedi) où une saisie est signalée ; vide = pas de contrôle de week-end
});

const liste = (v) => (Array.isArray(v) ? v.filter(Boolean) : []);
const ent = (v) => (Number.isSafeInteger(v) ? v : null);
const NIVEAU_ALERTE = { certain: 'urgent', a_verifier: 'attention', inhabituel: 'info', donnees_insuffisantes: 'info' };

/** Médiane entière (valeurs de rang pair : moyenne arrondie). null si vide. */
export function medianeEntiere(valeurs) {
  const v = liste(valeurs).filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (v.length === 0) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 === 1 ? v[m] : Math.round((v[m - 1] + v[m]) / 2);
}

/** 'fort' | 'modere' | null selon le rapport valeur / médiane (null si médiane ≤ 0 ou valeur invalide). */
export function ecart(valeur, mediane, seuils = SEUILS_CONTROLE) {
  if (!Number.isFinite(valeur) || !Number.isFinite(mediane) || mediane <= 0 || valeur <= 0) return null;
  const r = valeur / mediane;
  if (r >= seuils.ecartForte || r <= 1 / seuils.ecartForte) return 'fort';
  if (r >= seuils.ecartModere || r <= 1 / seuils.ecartModere) return 'modere';
  return null;
}

const cleOrdre = (o) => [ent(o?.createdAt) ?? 0, String(o?.id ?? '')];
/** `a` a été saisie avant `b` (createdAt, puis id). */
function avant(a, b) {
  const [ta, ia] = cleOrdre(a);
  const [tb, ib] = cleOrdre(b);
  return ta !== tb ? ta < tb : ia < ib;
}

const memeOffre = (a, b) => (a.offreId ? a.offreId === b.offreId : (!b.offreId && String(a.libelle ?? '') === String(b.libelle ?? '')));

function constat(code, niveau, op, { saisi, attendu, periode, extra = {} }) {
  const vars = { saisi: String(saisi ?? '—'), attendu: String(attendu ?? '—'), periode: String(periode ?? '—'), ...extra };
  const regle = traduire(`controle.${code}.regle`, vars);
  return {
    code, niveau,
    titre: traduire(`controle.${code}`, vars),
    explication: traduire('controle.detail', { ...vars, regle }),
    operationId: op.operationId ?? null,
    encaissementId: op.encaissementId ?? null,
    remboursementId: op.remboursementId ?? null,
    clientId: op.clientId ?? null,
    clientNom: op.clientNom ?? '',
    employe: op.employe ?? null,
    date: op.date ?? null,
  };
}

const idx = (o) => ({ operationId: o.id, clientId: o.clientId, clientNom: o.clientNom, employe: o.executePar ?? null, date: o.date });
const jourLisible = (j) => String(j ?? '').replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$3/$2/$1'); // JJ/MM/AAAA à l'écran
const periodeTexte = (du, au) => traduire('controle.periode', { du: jourLisible(du), au: jourLisible(au) });

/**
 * Constats d'UNE opération de sponsoring.
 * @param op       l'opération contrôlée
 * @param ctx      { historique (opérations du client, `op` comprise ou non), toutes (opérations connues, pour doublons et rythme),
 *                   client, offres (Map id → offre), catalogue (tableau d'offres, lot 28), du, au, seuils }
 */
export function controlerOperation(op, ctx = {}) {
  const seuils = { ...SEUILS_CONTROLE, ...(ctx.seuils ?? {}) };
  const o = op ?? {};
  const base = idx(o);
  const du = ctx.du ?? o.date; const au = ctx.au ?? o.date;
  const out = [];
  const add = (code, niveau, d) => out.push(constat(code, niveau, base, { periode: periodeTexte(du, au), ...d }));

  // ----- certain -----
  if (ctx.client?.compteNous !== true && (!(entier(o.prixDzd) > 0) || !Number.isSafeInteger(o.prixDzd))) {
    add('prix_invalide', 'certain', { saisi: formatDzd(entier(o.prixDzd)), attendu: '> 0' });
  }
  const debut = estJour(o.jourExecution) ? o.jourExecution : null;
  const commande = estJour(o.date) ? o.date : null;
  if (debut && commande && debut < commande) {
    add('dates_incoherentes', 'certain', { saisi: debut, attendu: `≥ ${commande}` });
  } else if (ent(o.termineLe) !== null && ent(o.dateExecution) !== null && o.termineLe < o.dateExecution) {
    add('dates_incoherentes', 'certain', { saisi: jourDe(o.termineLe), attendu: `≥ ${jourDe(o.dateExecution)}` });
  }
  const offre = o.offreId && ctx.offres ? ctx.offres.get?.(o.offreId) : null;
  if (offre && Number.isSafeInteger(offre.prixDzd) && Number.isSafeInteger(o.prixDzd) && o.prixDzd !== offre.prixDzd
      && String(o.note ?? '').trim() === '') {
    add('montant_offre', 'certain', { saisi: formatDzd(o.prixDzd), attendu: formatDzd(offre.prixDzd), extra: { offre: offre.nom ?? o.libelle ?? '' } });
  }
  const toutes = liste(ctx.toutes);
  const doublon = toutes.find((x) => x.id !== o.id && x.clientId === o.clientId && x.date === o.date && x.plateforme === o.plateforme
    && memeOffre(x, o) && avant(x, o));
  if (doublon) add('doublon', 'certain', { saisi: `${o.libelle ?? ''} · ${o.plateforme ?? ''} · ${o.date}`, attendu: traduire('controle.doublon.attendu') });
  if (ctx.client?.archive === true && ['en_attente', 'lance', 'verifie'].includes(o.statut)) {
    add('client_archive', 'certain', { saisi: o.clientNom ?? '', attendu: traduire('controle.client_archive.attendu') });
  }

  // ----- anti-fautes (lot 28) : même détection que l'avertissement à la saisie, a posteriori (clé stable code + opération) -----
  // Sans effet sans catalogue ; ni pour un import, ni si une note explique la saisie, ni si « prix ≠ offre » est déjà signalé.
  if (liste(ctx.catalogue).length && o.source !== 'import' && String(o.note ?? '').trim() === '' && !out.some((c) => c.code === 'montant_offre')) {
    const af = analyserSaisie({ prixDzd: o.prixDzd, budgetUsdCents: o.budgetUsdCents, dureeJours: o.dureeJours, taux: null }, { offres: ctx.catalogue })
      .find((a) => a.code === 'offre_inconnue' || a.code === 'budget_par_jour');
    if (af) {
      const attendu = `${formatDzd(af.offre.prixDzd)} · ${formatUsd(af.offre.budgetUsdCents)} · ${traduire('controle.jours', { n: af.offre.dureeJours })}`;
      const saisi = `${formatDzd(o.prixDzd)} · ${formatUsd(o.budgetUsdCents)} · ${traduire('controle.jours', { n: o.dureeJours })}`;
      add(af.code, af.code === 'budget_par_jour' ? 'a_verifier' : 'inhabituel', { saisi, attendu, extra: { offre: af.offre.nom } });
    }
  }

  // ----- à vérifier : sans exécutant -----
  if (!o.executePar || o.executePar === 'inconnu') {
    if (o.source !== 'import') add('sans_executant', 'a_verifier', { saisi: '—', attendu: traduire('controle.sans_executant.attendu') });
  }

  // ----- saisie de nuit / week-end (selon la configuration) -----
  if (ent(o.createdAt) !== null) {
    const h = Number(heureDe(o.createdAt).slice(0, 2));
    const nuit = seuils.nuitDe > seuils.nuitA ? (h >= seuils.nuitDe || h < seuils.nuitA) : (h >= seuils.nuitDe && h < seuils.nuitA);
    const jourSemaine = new Date(`${jourDe(o.createdAt)}T00:00:00Z`).getUTCDay();
    const weekend = liste(seuils.joursWeekend).includes(jourSemaine);
    if (nuit || weekend) {
      add('hors_horaires', 'a_verifier', { saisi: `${jourDe(o.createdAt)} ${heureDe(o.createdAt)}`,
        attendu: weekend ? traduire('controle.hors_horaires.attendu_semaine') : `${String(seuils.nuitA).padStart(2, '0')}:00–${String(seuils.nuitDe).padStart(2, '0')}:00` });
    }
  }

  // ----- statistiques : seulement avec assez d'historique -----
  const histo = liste(ctx.historique).filter((x) => x.id !== o.id && x.clientId === o.clientId && avant(x, o)
    && Number.isSafeInteger(x.prixDzd) && x.prixDzd > 0);
  if (histo.length < seuils.minHistorique) {
    add('donnees_insuffisantes', 'donnees_insuffisantes', { saisi: String(histo.length), attendu: `≥ ${seuils.minHistorique}` });
    return out;
  }
  const regles = [
    ['prix', o.prixDzd, histo.map((x) => x.prixDzd), formatDzd, 'prix_ecart_fort', 'prix_inhabituel'],
    ['budget', o.budgetUsdCents, histo.map((x) => x.budgetUsdCents).filter((v) => v > 0), formatUsd, 'budget_ecart_fort', 'budget_inhabituel'],
    ['duree', o.dureeJours, histo.map((x) => x.dureeJours).filter((v) => v > 0), (v) => traduire('controle.jours', { n: v }), 'duree_ecart_fort', 'duree_inhabituelle'],
  ];
  for (const [, valeur, serie, fmt, codeFort, codeModere] of regles) {
    const m = medianeEntiere(serie);
    const e = ecart(valeur, m, seuils);
    if (e === 'fort') add(codeFort, 'a_verifier', { saisi: fmt(valeur), attendu: fmt(m), extra: { n: serie.length } });
    else if (e === 'modere') add(codeModere, 'inhabituel', { saisi: fmt(valeur), attendu: fmt(m), extra: { n: serie.length } });
  }
  if (o.plateforme && !histo.some((x) => x.plateforme === o.plateforme)) {
    add('plateforme_inedite', 'a_verifier', { saisi: o.plateforme, attendu: [...new Set(histo.map((x) => x.plateforme).filter(Boolean))].join(', ') });
  }
  const memeJour = toutes.filter((x) => x.clientId === o.clientId && x.date === o.date && (x.id === o.id || avant(x, o)));
  if (memeJour.length >= seuils.maxParJour) {
    add('frequence_inhabituelle', 'inhabituel', { saisi: String(memeJour.length), attendu: `< ${seuils.maxParJour}` });
  }
  return out;
}

/**
 * Constat d'un encaissement : paiement supérieur à la dette (le client est maintenant en avance) sans mention d'avance.
 * Seul le DERNIER encaissement du client est jugé (le solde courant ne dit rien des précédents).
 */
export function controlerEncaissement(enc, { client, encaissementsClient, du, au } = {}) {
  const e = enc ?? {};
  if (!client || !(Number.isSafeInteger(e.montantDzd) && e.montantDzd > 0) || !Number.isSafeInteger(client.soldeDzd)) return [];
  const dernier = liste(encaissementsClient).every((x) => x.id === e.id
    || String(x.date ?? '') < String(e.date ?? '') || (x.date === e.date && avant(x, e)));
  if (!dernier || client.soldeDzd >= 0) return [];
  if (normaliser(e.note ?? '').includes('avance')) return [];
  const detteAvant = Math.max(0, client.soldeDzd + e.montantDzd);
  const base = { encaissementId: e.id, clientId: e.clientId, clientNom: e.clientNom ?? client.nom ?? '', employe: null, date: e.date };
  return [constat('paiement_sup_dette', 'certain', base, { saisi: formatDzd(e.montantDzd), attendu: formatDzd(detteAvant),
    periode: periodeTexte(du ?? e.date, au ?? e.date) })];
}

/**
 * Constat d'un REMBOURSEMENT saisi par un employé (D61) : l'admin est prévenu à chaque fois (jamais bloquant, rien n'est modifié).
 * `auteur` = { nom, role } du compte qui l'a saisi (rôle ≠ admin) ; une annulation ou un remboursement de l'admin ne donne rien.
 */
export function controlerRemboursement(r, { auteur = null, clientNom = '' } = {}) {
  const x = r ?? {};
  if (x.type !== 'remboursement' || !(Number.isSafeInteger(x.montantDzd) && x.montantDzd > 0) || typeof x.id !== 'string' || x.id === '') return [];
  if (auteur && auteur.role === 'admin') return [];
  const employe = String(auteur?.nom ?? '').trim() || traduire('controle.remboursement_equipe.inconnu');
  const nom = x.clientNom ?? clientNom ?? '';
  const base = { remboursementId: x.id, clientId: x.clientId, clientNom: nom, employe, date: x.date };
  const c = constat('remboursement_equipe', 'a_verifier', base, { saisi: formatDzd(x.montantDzd), attendu: '—', periode: x.date ?? '—',
    extra: { employe, caisse: traduire(`caisse.${x.caisse}`), motif: String(x.motif ?? '').trim() || '—', montant: formatDzd(x.montantDzd), date: x.date ?? '—' } });
  return [{ ...c, explication: c.explication.replace(/ Saisi : .*$/, '') }];
}

/**
 * Contrôle d'un lot : `operations` = opérations de la période contrôlée ; `historiqueParClient` = Map ou objet clientId → opérations
 * (historique lu à part, borné) ; `clients`, `offres` (tableau), `encaissements` (de la période). → constats triés (gravité, date, id).
 */
export function controlerPeriode({ today, operations, historiqueParClient, clients, offres, encaissements, seuils, remboursements, auteurs } = {}) {
  if (!estJour(today)) return [];
  const s = { ...SEUILS_CONTROLE, ...(seuils ?? {}) };
  const du = ajouterJours(today, -s.fenetreJours);
  const parClient = new Map(liste(clients).map((c) => [c.id, c]));
  const offresParId = new Map(liste(offres).map((x) => [x.id, x]));
  const hist = historiqueParClient instanceof Map ? historiqueParClient : new Map(Object.entries(historiqueParClient ?? {}));
  const out = [];
  for (const op of liste(operations)) {
    if (!estJour(op.date) || op.date < du || op.date > today) continue;
    const connues = new Map();
    for (const x of [...liste(hist.get(op.clientId)), ...liste(operations).filter((y) => y.clientId === op.clientId)]) connues.set(x.id, x);
    const toutes = [...connues.values()];
    out.push(...controlerOperation(op, { historique: toutes, toutes, client: parClient.get(op.clientId), offres: offresParId, catalogue: liste(offres), du, au: today, seuils: s }));
  }
  const encs = liste(encaissements);
  for (const e of encs) {
    if (!estJour(e.date) || e.date < du || e.date > today) continue;
    out.push(...controlerEncaissement(e, { client: parClient.get(e.clientId), encaissementsClient: encs.filter((x) => x.clientId === e.clientId), du, au: today }));
  }
  // D61 : chaque remboursement saisi par un employé (auteurs : Map ou objet uid → { nom, role }) ; un auteur inconnu compte comme employé
  const aut = auteurs instanceof Map ? auteurs : new Map(Object.entries(auteurs ?? {}));
  for (const r of liste(remboursements)) {
    // Fenêtre sur le jour de SAISIE : un remboursement antidaté (ou mal daté) doit quand même alerter l'admin.
    const saisiLe = Number.isSafeInteger(r.createdAt) && r.createdAt > 1_500_000_000_000 ? jourDe(r.createdAt) : r.date;
    if (!estJour(saisiLe) || saisiLe < du || saisiLe > today) continue;
    out.push(...controlerRemboursement(r, { auteur: aut.get(r.createdBy) ?? null }));
  }
  const rang = (c) => NIVEAUX_CONTROLE.indexOf(c.niveau);
  return out.sort((a, b) => rang(a) - rang(b) || String(b.date).localeCompare(String(a.date)) || cleConstat(a).localeCompare(cleConstat(b)));
}

// -----------------------------------------------------------------------------
// Publication comme alertes (id stable par code + opération, aucun doublon, jamais de réouverture sans changement de valeur)
// -----------------------------------------------------------------------------
export const PREFIXE_ID_CONTROLE = 'ctl_';
const nettoyer = (s) => String(s ?? '').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 60);
const cleConstat = (c) => `${c.code}_${nettoyer(c.operationId ?? c.encaissementId ?? c.remboursementId)}`;
/** Identifiant de document stable : `ctl_{code}_{opération ou encaissement}`. */
export const idAlerteControle = (c) => `${PREFIXE_ID_CONTROLE}${cleConstat(c)}`;
/** Les constats « données insuffisantes » ne sont pas publiés (ils ne concluent rien) mais restent retournés. */
export const estPubliable = (c) => c.niveau !== 'donnees_insuffisantes';

const clip = (s, n) => { const x = String(s ?? ''); return x.length > n ? `${x.slice(0, n - 1)}…` : x; };
const RE_ID = /^[A-Za-z0-9_-]{1,128}$/;

/** Contenu d'alerte (sans état ni métadonnées) d'un constat. */
export function contenuAlerte(c) {
  return {
    titre: clip(`${traduire(`controle.niveau.${c.niveau}`)} · ${c.titre}${c.clientNom ? ` — ${c.clientNom}` : ''}`, 120),
    texte: clip(c.explication, 2000),
    niveau: NIVEAU_ALERTE[c.niveau],
    categorie: c.code === 'paiement_sup_dette' || c.code === 'remboursement_equipe' ? 'paiement' : 'suivi',
    lien: c.clientId && RE_ID.test(c.clientId) ? { type: 'client', id: c.clientId, nom: clip(c.clientNom, 120) } : null,
    date: estJour(c.date) ? c.date : null,
    auteurNom: c.employe ? clip(c.employe, 60) : null,
  };
}

/**
 * Texte d'alerte sans la « Période : du JJ/MM/AAAA au JJ/MM/AAAA » finale (fenêtre glissante de 30 jours, qui change chaque jour).
 * Sans cela, chaque alerte Contrôle était réécrite chaque jour et, résolue ou ignorée, rouverte le lendemain.
 * Seule la comparaison l'ignore : le texte enregistré et affiché garde sa période.
 */
const RE_PERIODE_FIN = /\d{2}\/\d{2}\/\d{4}\s+\S+\s+\d{2}\/\d{2}\/\d{4}\.?\s*$/u;
export const texteComparable = (texte) => String(texte ?? '').replace(RE_PERIODE_FIN, '');

/**
 * Plan d'écriture. `existantes` = alertes déjà stockées de source 'controle'.
 *  - absente → création (statut 'nouvelle', visibilité 'admin', source 'controle') ;
 *  - présente et même texte (période glissante mise à part, voir texteComparable) → RIEN (une alerte ignorée ou résolue le reste) ;
 *  - présente et texte différent (la valeur a changé) → mise à jour du contenu ; clôturée → rouverte ; active → statut gardé.
 * → { creations: [{id, doc}], majs: [{id, patch}], inchanges: n }
 */
export function planifierPublication(constats, existantes, { uid, now, today } = {}) {
  const parId = new Map(liste(existantes).map((a) => [a.id, a]));
  const vus = new Set();
  const creations = []; const majs = []; let inchanges = 0;
  for (const c of liste(constats)) {
    if (!estPubliable(c)) continue;
    const id = idAlerteControle(c);
    if (vus.has(id)) continue;
    vus.add(id);
    const k = contenuAlerte(c);
    const jour = k.date ?? (estJour(today) ? today : jourDe(now));
    const ex = parId.get(id);
    if (!ex) {
      creations.push({ id, doc: { titre: k.titre, texte: k.texte, source: 'controle', niveau: k.niveau, categorie: k.categorie, lien: k.lien,
        cle: null, statut: 'nouvelle', visibilite: 'admin', date: jour, resoluPar: null, resoluLe: null,
        ...(k.auteurNom ? { auteurNom: k.auteurNom } : {}), createdAt: now, createdBy: uid, updatedAt: now, updatedBy: uid } });
      continue;
    }
    if (texteComparable(ex.texte) === texteComparable(k.texte)) { inchanges += 1; continue; }
    const close = ['ignoree', 'resolue', 'regle'].includes(ex.statut);
    majs.push({ id, patch: { titre: k.titre, texte: k.texte, niveau: k.niveau, categorie: k.categorie, lien: k.lien, date: jour,
      ...(close ? { statut: 'nouvelle', resoluPar: null, resoluLe: null, resoluParNom: null } : {}), updatedAt: now, updatedBy: uid } });
  }
  return { creations, majs, inchanges };
}
