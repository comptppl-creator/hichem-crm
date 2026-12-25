// Planning (#/planning) : la semaine (dimanche → samedi) en lecture pour l'équipe ; l'admin remplit, réaffecte et saisit les fériés.
import * as C from './composants.js';
import { formatDate } from '../i18n/index.js';
import { tl } from './organisation-textes.js';
import { ajouterJours, bornesSemaine } from '../core/dates.js';
import { posteDe, reaffectationsDe, controleurSemaine, POSTES } from '../core/planning.js';

// Les codes généraux (« saisie en double », « choix non reconnu ») ne disent pas quoi corriger sur cet écran.
const PRECIS = { doublon: 'sem.erreur_double', requis: 'sem.erreur_personnes' };
const signaler = (e) => C.toast(`${tl('commun.erreur')} ${PRECIS[e?.code] ? tl(PRECIS[e.code]) : C.messageErreur(e)}`, 'erreur');

const select = (id, libelle, options, valeur) => {
  const c = C.champ({ nom: id, libelle, type: 'select', options, valeur });
  c.input.id = id;
  return c;
};

function vueJours(semaine, feries, du, nom) {
  const personnes = [...semaine.rotation, semaine.production, ...semaine.soir];
  const changes = new Set(reaffectationsDe(semaine).map((r) => `${r.jour}_${r.uid}`));
  return Array.from({ length: 7 }, (_, i) => ajouterJours(du, i)).map((jour) => C.carte({ titre: formatDate(jour),
    enfants: personnes.map((uid) => {
      const p = posteDe(semaine, feries, jour, uid);
      // Au repos, le motif (vendredi, samedi, férié) remplace « Repos ».
      const motif = p.poste === 'repos' && p.repos;
      const poste = motif ? tl(`repos.${p.repos}`) : p.poste ? tl(`poste.${p.poste}`) : '—';
      const details = [p.equipe === 'soir' ? tl('sem.soir_court') : null, !motif && p.repos ? tl(`repos.${p.repos}`) : null,
        changes.has(`${jour}_${uid}`) ? tl('sem.reaffecte') : null].filter(Boolean).join(tl('commun.virgule'));
      return C.el('p', { text: `${nom(uid)} : ${poste}${details ? ` (${details})` : ''}` });
    }) }));
}

/** Équipe proposée : celle de la semaine affichée, sinon celle de la semaine précédente. */
function formulaireEquipe(D, du, semaine, modele, equipe, recharger) {
  const options = equipe.filter((u) => u.role === 'equipe').map((u) => ({ valeur: u.id, libelle: u.nom }));
  const base = semaine ?? modele;
  const rot = [0, 1, 2].map((i) => select(`sem-rot-${i}`, tl('sem.profil', { n: i + 1 }), options, base?.rotation[i] ?? ''));
  const prod = select('sem-prod', tl('sem.production'), options, base?.production ?? '');
  const soir = [0, 1].map((i) => select(`sem-soir-${i}`, tl('sem.soir', { n: i + 1 }), options, base?.soir[i] ?? ''));
  const contenu = C.el('div', { class: 'pile' }, rot.map((c) => c.el), prod.el, soir.map((c) => c.el),
    C.bouton({ libelle: tl('sem.enregistrer'), plein: true, id: 'sem-enregistrer', onClick: async () => {
      try {
        await D.enregistrerSemaine({ jour: du, rotation: rot.map((c) => c.lire()), production: prod.lire(),
          soir: soir.map((c) => c.lire()).filter(Boolean), reaffectations: semaine?.reaffectations ?? {} });
        C.toast(tl('commun.enregistre'), 'succes');
        await recharger();
      } catch (e) { signaler(e); }
    } }));
  return C.blocDetails(tl('sem.equipe'), contenu, { ouvert: !semaine });
}

function formulaireReaffectation(D, du, semaine, nom, recharger) {
  const jours = Array.from({ length: 7 }, (_, i) => ajouterJours(du, i));
  const jour = select('re-jour', tl('sem.jour'), jours.map((j) => ({ valeur: j, libelle: formatDate(j) })));
  const qui = select('re-qui', tl('sem.personne'), [...semaine.rotation, semaine.production, ...semaine.soir].map((u) => ({ valeur: u, libelle: nom(u) })));
  const poste = select('re-poste', tl('sem.poste'), POSTES.map((p) => ({ valeur: p, libelle: tl(`poste.${p}`) })));
  return C.blocDetails(tl('sem.changer'), C.el('div', { class: 'pile' }, jour.el, qui.el, poste.el,
    C.bouton({ libelle: tl('sem.appliquer'), plein: true, id: 're-appliquer', onClick: async () => {
      if (!jour.lire() || !qui.lire() || !poste.lire()) return;
      try {
        await D.enregistrerSemaine({ ...semaine, jour: du, reaffectations: { ...semaine.reaffectations, [`${jour.lire()}_${qui.lire()}`]: poste.lire() } });
        await recharger();
      } catch (e) { signaler(e); }
    } })));
}

function formulaireFeries(D, feries, recharger) {
  const date = C.champ({ nom: 'ferie-date', libelle: tl('ferie.date'), type: 'date' });
  date.input.id = 'ferie-date';
  const soir = select('ferie-travaille', tl('ferie.qui'), [{ valeur: 'soir', libelle: tl('ferie.soir') }, { valeur: 'jour', libelle: tl('ferie.jour') }]);
  const lignes = [...feries].sort((a, b) => a.jour.localeCompare(b.jour)).map((f) => C.el('div', { class: 'pile' },
    C.el('p', { text: [formatDate(f.jour), ...f.travaille.map((e) => tl(`ferie.${e}`))].join(' · ') }),
    C.bouton({ libelle: tl('ferie.retirer'), variante: 'discret', plein: true, id: `ferie-retirer-${f.jour}`, onClick: async () => {
      try { await D.supprimerFerie(f.jour); await recharger(); } catch (e) { signaler(e); }
    } })));
  return C.blocDetails(tl('ferie.titre'), C.el('div', { class: 'pile' }, lignes, date.el, soir.el,
    C.bouton({ libelle: tl('ferie.ajouter'), plein: true, id: 'ferie-ajouter', onClick: async () => {
      if (!date.lire()) return;
      try { await D.enregistrerFerie(date.lire(), soir.lire() ? [soir.lire()] : []); await recharger(); } catch (e) { signaler(e); }
    } })));
}

export async function afficher(conteneur, ctx) {
  let du = bornesSemaine(ctx.today()).du;
  const charger = async () => {
    const titre = C.titreEcran(tl('planning.titre'), { sousTitre: tl('sem.titre', { du: formatDate(du), au: formatDate(ajouterJours(du, 6)) }), retour: '#/aujourdhui' });
    try {
      const D = await import('../data/organisation.js');
      const [semaine, avant, feries, equipe] = await Promise.all([D.lireSemaine(du), D.lireSemaine(ajouterJours(du, -7)), D.lireFeries(), D.listerEquipe()]);
      const nom = (uid) => equipe.find((u) => u.id === uid)?.nom ?? '?';
      const aller = (n) => () => { du = ajouterJours(du, n); charger(); };
      const navigation = C.el('div', { class: 'fin-boutons' },
        C.bouton({ libelle: tl('sem.avant'), variante: 'secondaire', plein: true, id: 'sem-avant', onClick: aller(-7) }),
        C.bouton({ libelle: tl('sem.apres'), variante: 'secondaire', plein: true, id: 'sem-apres', onClick: aller(7) }));
      const controleur = semaine ? controleurSemaine(semaine.rotation, du) : null;
      const admin = ctx.estAdmin ? [formulaireEquipe(D, du, semaine, avant, equipe, charger),
        semaine ? formulaireReaffectation(D, du, semaine, nom, charger) : null, formulaireFeries(D, feries, charger)] : [];
      C.vider(conteneur).append(...[titre, navigation,
        controleur ? C.el('p', { id: 'sem-controleur', text: `${tl('poste.controle')} : ${nom(controleur)}` }) : null,
        ...admin,
        ...(semaine ? vueJours(semaine, feries, du, nom) : [C.el('p', { class: 'texte-discret', id: 'sem-vide', text: tl('sem.vide') })]),
      ].filter(Boolean));
    } catch (e) {
      C.vider(conteneur).append(titre, C.erreurLisible(e, { reessayer: charger }));
    }
  };
  await charger();
}
