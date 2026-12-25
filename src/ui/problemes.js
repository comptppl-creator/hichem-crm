// Registre commun des problèmes (#/problemes) : signaler, prendre en charge, mettre en attente, résoudre.
import * as C from './composants.js';
import { tl } from './organisation-textes.js';
import { listePaginee } from './pagination.js';
import { enRetard, estOuvert, TITRE_MAX, TEXTE_MAX } from '../core/problemes.js';
import { feter } from './fete.js';

const signaler = (e) => C.toast(`${tl('commun.erreur')} ${C.messageErreur(e)}`, 'erreur');
const TONS = { nouveau: 'alerte', en_cours: 'info', en_attente: 'neutre', resolu: 'succes' };

function formulaire(ctx, D, recharger) {
  const titre = C.champ({ nom: 'pb-titre', libelle: tl('pb.titre'), requis: true, longueurMax: TITRE_MAX });
  const detail = C.champ({ nom: 'pb-detail', libelle: tl('pb.detail'), type: 'textarea', longueurMax: TEXTE_MAX });
  const urgence = C.champ({ nom: 'pb-urgence', libelle: tl('pb.urgence'), type: 'select', requis: true, valeur: 'normal',
    options: ['urgent', 'normal'].map((v) => ({ valeur: v, libelle: tl(`pb.${v}`) })) });
  urgence.input.value = 'normal';
  titre.input.id = 'pb-titre';
  detail.input.id = 'pb-detail';
  urgence.input.id = 'pb-urgence';
  return C.blocDetails(tl('pb.nouveau'), C.el('div', { class: 'pile' }, titre.el, urgence.el, detail.el,
    C.bouton({ libelle: tl('pb.signaler'), plein: true, id: 'pb-signaler', onClick: async () => {
      try {
        await D.signalerProbleme({ titre: titre.lire(), detail: detail.lire() ?? '', urgence: urgence.lire(), now: ctx.now() });
        C.toast(tl('commun.enregistre'), 'succes');
        await recharger();
      } catch (e) { signaler(e); }
    } })));
}

function carteProbleme(ctx, D, p, nom, recharger) {
  const note = C.champ({ nom: `pb-note-${p.id}`, libelle: tl('pb.note'), longueurMax: TEXTE_MAX });
  const bouton = (etat, cle, variante) => (p.etat === etat ? null : C.bouton({ libelle: tl(cle), variante, plein: true, id: `pb-${etat}-${p.id}`,
    onClick: async () => {
      try { await D.suivreProbleme(p, { etat, note: note.lire() ?? '', now: ctx.now() }); if (etat === 'resolu') feter(ctx, { type: 'tache', cle: `probleme:${p.id}` }); await recharger(); } catch (e) { signaler(e); }
    } }));
  const notes = p.historique.filter((h) => h.note).map((h) => C.el('p', { class: 'texte-discret', text: `${nom(h.uid)} : ${h.note}` }));
  return C.carte({ titre: p.titre, ton: enRetard(p, ctx.now()) ? 'alerte' : undefined, enfants: [
    C.el('p', {}, C.badge(tl(`etat.${p.etat}`), TONS[p.etat]), ' ', C.badge(tl(`pb.${p.urgence}`), p.urgence === 'urgent' ? 'alerte' : 'neutre'),
      enRetard(p, ctx.now()) ? [' ', C.badge(tl('pb.retard'), 'alerte')] : null),
    p.detail ? C.el('p', { text: p.detail }) : null,
    C.el('p', { class: 'texte-discret', text: [tl('pb.par', { nom: nom(p.creeParUid) }), p.responsableUid ? tl('pb.responsable', { nom: nom(p.responsableUid) }) : null].filter(Boolean).join(' · ') }),
    ...notes,
    estOuvert(p) ? C.el('div', { class: 'pile' }, note.el, bouton('en_cours', 'pb.prendre', 'principal'),
      bouton('en_attente', 'pb.attendre', 'secondaire'), bouton('resolu', 'pb.resoudre', 'secondaire')) : null,
  ] });
}

export async function afficher(conteneur, ctx) {
  const charger = async () => {
    const titre = C.titreEcran(tl('problemes.titre'), { retour: '#/aujourdhui' });
    try {
      const D = await import('../data/organisation.js');
      const [{ problemes, resume }, equipe] = await Promise.all([D.chargerRegistre(ctx.now()), D.listerEquipe()]);
      const nom = (uid) => equipe.find((u) => u.id === uid)?.nom ?? '?';
      const liste = problemes.length
        ? listePaginee({ items: problemes, rendreLigne: (p) => carteProbleme(ctx, D, p, nom, charger), id: 'pb-liste', etiquette: tl('problemes.titre') }).el
        : C.el('p', { class: 'texte-discret', text: tl('pb.aucun') });
      C.vider(conteneur).append(titre,
        C.el('p', { id: 'pb-resume', text: tl('pb.resume', { ouverts: resume.ouverts, urgents: resume.urgents, retard: resume.enRetard }) }),
        formulaire(ctx, D, charger), liste);
    } catch (e) {
      C.vider(conteneur).append(titre, C.erreurLisible(e, { reessayer: charger }));
    }
  };
  await charger();
}
