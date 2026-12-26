// Écran « Contrôle des sponsors » (lot 7) : #/controle. À contrôler, à corriger, suivi. textContent partout.
import * as C from './composants.js';
import { t, formatDate } from '../i18n/index.js';
import { formatUsd } from '../core/money.js';
import { modaleSaisie } from './clients-commun.js';
import { ligneCiblage } from './ciblage.js';
import { actionsPossibles, POINTS, ETATS_FINAUX, MAX_NOTE } from '../core/controle-sponsor.js';

const TONS = { en_attente: 'alerte', en_cours: 'info', verifie: 'succes', ecart: 'danger', correction_demandee: 'danger', a_reverifier: 'alerte', valide_apres_correction: 'succes' };

const attendu = (d) => ({
  statut: null,
  budget: Number.isSafeInteger(d.budgetCrmUsdCents) ? C.isoler(formatUsd(d.budgetCrmUsdCents)) : null,
  dates: `${formatDate(d.dateDebut)} ${t('ctl.fleche')} ${d.dateFin ? formatDate(d.dateFin) : '—'}`,
  ciblage: ligneCiblage(d.ciblageAttendu) || null,
  plateforme: t(`plateforme.${d.plateforme}`),
});

/** 5 points à répondre un par un (rien de coché d'avance). → true si enregistré. */
async function juger(d, m) {
  const valeurs = attendu(d);
  const champs = POINTS.map((p) => C.champ({ nom: p, type: 'select', requis: true,
    libelle: valeurs[p] ? t('ctl.point_attendu', { point: t(`ctl.point.${p}`), valeur: valeurs[p] }) : t(`ctl.point.${p}`),
    options: [{ valeur: 'ok', libelle: t('ctl.conforme') }, { valeur: 'ko', libelle: t('ctl.faux') }] }));
  const note = C.champ({ nom: 'note', libelle: t('ctl.note'), type: 'textarea', longueurMax: MAX_NOTE });
  const ok = await modaleSaisie({
    titre: t('ctl.juger'), champs: [...champs, note], ok: t('ctl.enregistrer'),
    valider: (v) => (POINTS.some((p) => v[p] === 'ko') && !v.note ? [{ champ: 'note', code: 'requis', message: t('ctl.note_requise') }] : []),
    onValider: async (v) => {
      await m.agirControle(d, 'juger', { criteres: Object.fromEntries(POINTS.map((p) => [p, { ok: v[p] === 'ok' }])), note: v.note });
    },
  });
  return ok === true;
}

async function consigne(d, m) {
  const note = C.champ({ nom: 'note', libelle: t('ctl.consigne'), type: 'textarea', requis: true, longueurMax: MAX_NOTE, valeur: d.note ?? '' });
  const ok = await modaleSaisie({ titre: t('ctl.action.demander_correction'), champs: [note], ok: t('ctl.enregistrer'),
    onValider: async (v) => { await m.agirControle(d, 'demander_correction', { note: v.note }); } });
  return ok === true;
}

function carte(ctx, d, m, recharger) {
  const faire = async (fn) => {
    try { if ((await fn()) !== false) await recharger(); } catch (e) { ctx.toast(C.messageErreur(e), 'danger'); }
  };
  const actions = actionsPossibles(d, { uid: ctx.session.uid, role: ctx.session.role }).map((a) => C.bouton({
    libelle: t(`ctl.action.${a}`), id: `ctl-${a}-${d.sponsorId}`, variante: a === 'abandonner' ? 'discret' : 'principal', plein: true,
    onClick: () => faire(() => (a === 'juger' ? juger(d, m) : a === 'demander_correction' ? consigne(d, m) : m.agirControle(d, a))),
  }));
  if (ctx.estAdmin && d.controleur !== 'assistant' && !ETATS_FINAUX.includes(d.etat)) {
    actions.push(C.bouton({ libelle: t('ctl.confier'), id: `ctl-confier-${d.sponsorId}`, variante: 'discret', plein: true, onClick: () => faire(() => m.confierAssistante(d)) }));
  }
  const qui = d.controleur === 'assistant' ? t('ctl.assistante') : d.controleur === ctx.session.uid ? t('ctl.moi') : t('ctl.collegue');
  const lignes = [[t('ctl.controleur'), qui], ...POINTS.filter((p) => attendu(d)[p]).map((p) => [t(`ctl.point.${p}`), attendu(d)[p]])];
  const faux = POINTS.filter((p) => d.criteres?.[p]?.ok === false).map((p) => t(`ctl.point.${p}`));
  if (d.etat !== 'en_attente' && faux.length) lignes.push([t('ctl.en_ecart'), faux.join(', ')]);
  if (d.note) lignes.push([t('ctl.note'), d.note]);
  if (d.anomalie?.note) lignes.push([t('ctl.anomalie_initiale'), d.anomalie.note]);
  if (d.consigne) lignes.push([t('ctl.consigne'), d.consigne]);
  return C.carte({ id: `ctl-${d.sponsorId}`, titre: d.clientNom, enfants: [
    C.badge(t(`ctl.etat.${d.etat}`), TONS[d.etat] ?? 'neutre'),
    C.el('dl', { class: 'kv-liste' }, lignes.map(([k, v]) => C.el('div', { class: 'kv' }, C.el('dt', { text: k }), C.el('dd', { text: v })))),
    ...actions,
  ] });
}

export async function afficher(conteneur, ctx) {
  let actif = true;
  const charger = async () => {
    const titre = C.titreEcran(t('ctl.titre'));
    C.actualiser(conteneur, () => [titre, C.chargement()]);
    try {
      const m = await import('../data/controle-sponsors.js');
      const liste = await m.chargerControles();
      if (!actif) return;
      const mien = (d) => actionsPossibles(d, { uid: ctx.session.uid, role: ctx.session.role });
      const aCorriger = liste.filter((d) => mien(d).includes('signaler_corrige'));
      const aControler = liste.filter((d) => !aCorriger.includes(d) && mien(d).length);
      const suivi = liste.filter((d) => !aCorriger.includes(d) && !aControler.includes(d));
      const section = (cle, l) => (l.length ? [C.el('h2', { text: t(cle, { n: l.length }) }), ...l.map((d) => carte(ctx, d, m, charger))] : []);
      C.vider(conteneur).append(titre, ...(liste.length ? [
        ...section('ctl.a_controler', aControler), ...section('ctl.a_corriger', aCorriger), ...section('ctl.suivi', suivi),
      ] : [C.etatVide({ titre: t('ctl.vide') })]));
    } catch (e) {
      if (actif) C.vider(conteneur).append(titre, C.erreurLisible(e, { reessayer: charger }));
    }
  };
  await charger();
  return () => { actif = false; };
}
