// Planning (#/planning) : la semaine (dimanche → samedi) en lecture pour l'équipe ; l'admin remplit, réaffecte et saisit les fériés.
import * as C from './composants.js';
import { formatDate } from '../i18n/index.js';
import { tl } from './organisation-textes.js';
import { ajouterJours, bornesSemaine } from '../core/dates.js';
import { posteDe, reaffectationsDe, controleurSemaine, prochainSamediRepos, reaffectationsDeLEquipe, absentsDuJour, POSTES, SAMEDIS } from '../core/planning.js';

// Les codes généraux (« saisie en double », « choix non reconnu ») ne disent pas quoi corriger sur cet écran.
const PRECIS = { doublon: 'sem.erreur_double', requis: 'sem.erreur_personnes', samedi_attendu: 'hor.erreur_samedi' };
const signaler = (e) => C.toast(`${tl('commun.erreur')} ${PRECIS[e?.code] ? tl(PRECIS[e.code]) : C.messageErreur(e)}`, 'erreur');

const select = (id, libelle, options, valeur) => {
  const c = C.champ({ nom: id, libelle, type: 'select', options, valeur });
  c.input.id = id;
  return c;
};

const personnesDe = (semaine) => [...new Set([...semaine.rotation, semaine.production, ...semaine.soir])];

/** Une carte par jour. Un congé remplace le poste ; un employé en congé hors planning est listé sous la journée. */
function vueJours(semaine, feries, horaires, du, nom, { conges, employes, equipe }) {
  const personnes = semaine ? personnesDe(semaine) : [];
  const nomEmploye = (id) => employes.find((e) => e.id === id)?.nom ?? C.libelleExecutant(id) ?? id;
  // Compte ↔ fiche employé : le membre du compte, sinon le même nom.
  const fiche = (uid) => equipe.find((u) => u.id === uid)?.membre || employes.find((e) => e.nom?.trim().toLowerCase() === nom(uid).trim().toLowerCase())?.id;
  if (!semaine && !conges.length) return [C.el('p', { class: 'texte-discret', id: 'sem-vide', text: tl('sem.vide') })];
  return Array.from({ length: 7 }, (_, i) => ajouterJours(du, i)).map((jour) => {
    const absents = absentsDuJour(conges, jour);
    const lignes = personnes.map((uid) => {
      if (absents.includes(fiche(uid))) return C.el('p', { text: `${nom(uid)} : ${tl('sem.conge')}` });
      const p = posteDe(semaine, feries, jour, uid, horaires);
      // Au repos, le motif (vendredi, samedi, férié) remplace « Repos ».
      const motif = p.poste === 'repos' && p.repos;
      const poste = motif ? tl(`repos.${p.repos}`) : p.poste ? tl(`poste.${p.poste}`) : '—';
      const details = [p.equipe === 'soir' ? tl('sem.soir_court') : null, !motif && p.repos ? tl(`repos.${p.repos}`) : null,
        semaine.reaffectations?.[`${jour}_${uid}`] ? tl('sem.reaffecte') : null].filter(Boolean).join(tl('commun.virgule'));
      return C.el('p', { text: `${nom(uid)} : ${poste}${details ? ` (${details})` : ''}` });
    });
    const vus = new Set(personnes.map(fiche));
    const autres = absents.filter((id) => !vus.has(id)).map(nomEmploye);
    if (autres.length) lignes.push(C.el('p', { text: `${tl('sem.conge')} : ${autres.join(tl('commun.virgule'))}` }));
    return C.carte({ titre: formatDate(jour), enfants: lignes });
  });
}

/** Réglage de départ d'une personne jamais réglée : ce que l'écran affiche déjà pour elle. */
function regleParDefaut(semaine, uid, du) {
  const soir = (semaine?.soir ?? []).includes(uid);
  return { horaire: soir ? 'soir' : 'jour', vendredi: !soir, samedi: soir ? 'jamais' : 'alterne', samediRef: prochainSamediRepos(du) };
}

function formulaireHoraires(D, du, semaine, horaires, equipe, recharger) {
  const lignes = equipe.filter((u) => u.role === 'equipe').map((u) => {
    const r = horaires[u.id] ?? regleParDefaut(semaine, u.id, du);
    const horaire = select(`hor-horaire-${u.id}`, tl('hor.horaire'), ['jour', 'soir'].map((v) => ({ valeur: v, libelle: tl(`hor.${v}`) })), r.horaire);
    const vendredi = select(`hor-vendredi-${u.id}`, tl('hor.vendredi'), ['oui', 'non'].map((v) => ({ valeur: v, libelle: tl(`hor.${v}`) })), r.vendredi ? 'oui' : 'non');
    const samedi = select(`hor-samedi-${u.id}`, tl('hor.samedi'), SAMEDIS.map((v) => ({ valeur: v, libelle: tl(`hor.${v}`) })), r.samedi);
    const ref = C.champ({ nom: `hor-ref-${u.id}`, libelle: tl('hor.prochain'), type: 'date', valeur: r.samediRef || prochainSamediRepos(du) });
    ref.input.id = `hor-ref-${u.id}`;
    const majRef = () => { ref.el.hidden = samedi.input.value !== 'alterne'; };
    samedi.input.addEventListener('change', majRef);
    majRef();
    return { uid: u.id, el: C.el('div', { class: 'pile', id: `hor-${u.id}` }, C.el('strong', { text: u.nom }), horaire.el, vendredi.el, samedi.el, ref.el),
      lire: () => ({ horaire: horaire.lire(), vendredi: vendredi.lire() === 'oui', samedi: samedi.lire(), samediRef: ref.lire() || '' }) };
  });
  return C.blocDetails(tl('hor.titre'), C.el('div', { class: 'pile' },
    C.el('p', { class: 'texte-discret', text: tl('hor.info', { du: formatDate(du) }) }), lignes.map((l) => l.el),
    C.bouton({ libelle: tl('hor.enregistrer'), plein: true, id: 'hor-enregistrer', onClick: async () => {
      try {
        await D.enregistrerHoraires(du, Object.fromEntries(lignes.map((l) => [l.uid, l.lire()])));
        C.toast(tl('commun.enregistre'), 'succes');
        await recharger();
      } catch (e) { signaler(e); }
    } })));
}

/** Équipe proposée : celle de la semaine affichée (au besoin reprise de la dernière enregistrée). */
function formulaireEquipe(D, du, semaine, equipe, recharger) {
  const options = equipe.filter((u) => u.role === 'equipe').map((u) => ({ valeur: u.id, libelle: u.nom }));
  const base = semaine;
  const rot = [0, 1, 2].map((i) => select(`sem-rot-${i}`, tl('sem.profil', { n: i + 1 }), options, base?.rotation[i] ?? ''));
  const prod = select('sem-prod', tl('sem.production'), options, base?.production ?? '');
  const soir = [0, 1].map((i) => select(`sem-soir-${i}`, tl('sem.soir', { n: i + 1 }), options, base?.soir[i] ?? ''));
  const contenu = C.el('div', { class: 'pile' }, rot.map((c) => c.el), prod.el, soir.map((c) => c.el),
    C.bouton({ libelle: tl('sem.enregistrer'), plein: true, id: 'sem-enregistrer', onClick: async () => {
      try {
        const choix = { rotation: rot.map((c) => c.lire()), production: prod.lire(), soir: soir.map((c) => c.lire()).filter(Boolean) };
        await D.enregistrerSemaine({ jour: du, ...choix,
          reaffectations: reaffectationsDeLEquipe(semaine?.reaffectations, [...choix.rotation, choix.production, ...choix.soir]) });
        C.toast(tl('commun.enregistre'), 'succes');
        await recharger();
      } catch (e) { signaler(e); }
    } }));
  return C.blocDetails(tl('sem.equipe'), contenu, { ouvert: !semaine });
}

function formulaireReaffectation(D, du, semaine, nom, recharger) {
  const jours = Array.from({ length: 7 }, (_, i) => ajouterJours(du, i));
  const jour = select('re-jour', tl('sem.jour'), jours.map((j) => ({ valeur: j, libelle: formatDate(j) })));
  const qui = select('re-qui', tl('sem.personne'), personnesDe(semaine).map((u) => ({ valeur: u, libelle: nom(u) })));
  const poste = select('re-poste', tl('sem.poste'), POSTES.map((p) => ({ valeur: p, libelle: tl(`poste.${p}`) })));
  const enCours = reaffectationsDe(semaine).sort((a, b) => a.jour.localeCompare(b.jour)).map((r) => C.el('div', { class: 'pile' },
    C.el('p', { text: `${formatDate(r.jour)} · ${nom(r.uid)} : ${tl(`poste.${r.poste}`)}` }),
    C.bouton({ libelle: tl('ferie.retirer'), variante: 'discret', plein: true, id: `re-retirer-${r.jour}-${r.uid}`, onClick: async () => {
      const reaffectations = { ...semaine.reaffectations };
      delete reaffectations[`${r.jour}_${r.uid}`];
      try { await D.enregistrerSemaine({ ...semaine, jour: du, reaffectations }); await recharger(); } catch (e) { signaler(e); }
    } })));
  return C.blocDetails(tl('sem.changer'), C.el('div', { class: 'pile' }, enCours, jour.el, qui.el, poste.el,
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
      if (ctx.estAdmin) await D.synchroniserConges(du).catch(signaler);
      const [semaine, horaires, feries, equipe, conges, employes] = await Promise.all([D.lireSemaine(du), D.lireHoraires(du), D.lireFeries(), D.listerEquipe(), D.lireConges(du), D.listerEmployes()]);
      const nom = (uid) => equipe.find((u) => u.id === uid)?.nom ?? '?';
      const aller = (n) => () => { du = ajouterJours(du, n); charger(); };
      const navigation = C.el('div', { class: 'fin-boutons' },
        C.bouton({ libelle: tl('sem.avant'), variante: 'secondaire', plein: true, id: 'sem-avant', onClick: aller(-7) }),
        C.bouton({ libelle: tl('sem.apres'), variante: 'secondaire', plein: true, id: 'sem-apres', onClick: aller(7) }));
      const controleur = semaine ? controleurSemaine(semaine.rotation, du) : null;
      // Les semaines passées ne se modifient plus : un changement vaut à partir de la semaine affichée.
      const passee = du < bornesSemaine(ctx.today()).du;
      const admin = ctx.estAdmin ? [...(passee ? [C.el('p', { class: 'texte-discret', id: 'sem-passee', text: tl('sem.passee') })] : [
        formulaireEquipe(D, du, semaine, equipe, charger), formulaireHoraires(D, du, semaine, horaires, equipe, charger),
        semaine ? formulaireReaffectation(D, du, semaine, nom, charger) : null]), formulaireFeries(D, feries, charger)] : [];
      C.vider(conteneur).append(...[titre, navigation,
        controleur ? C.el('p', { id: 'sem-controleur', text: `${tl('poste.controle')} : ${nom(controleur)}` }) : null,
        semaine?.heritee ? C.el('p', { class: 'texte-discret', id: 'sem-reprise', text: tl('sem.reprise', { du: formatDate(semaine.heritee) }) }) : null,
        ...admin,
        ...vueJours(semaine, feries, horaires, du, nom, { conges, employes, equipe }),
      ].filter(Boolean));
    } catch (e) {
      C.vider(conteneur).append(titre, C.erreurLisible(e, { reessayer: charger }));
    }
  };
  await charger();
}
