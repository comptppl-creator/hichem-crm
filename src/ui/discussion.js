// =============================================================================
// src/ui/discussion.js — « Demander à l'assistante » (#/assistante, admin et équipe ; docs/discussion-assistante.md).
//
// Une question (≤ 500), un client facultatif, les échanges d'aujourd'hui et d'hier. La mise à jour automatique n'est active que tant qu'une
// question est en cours ; elle s'arrête en quittant l'écran. Question et réponse sont affichées en TEXTE (jamais innerHTML).
// =============================================================================
import * as C from './composants.js';
import { t, formatDate, formatHeure } from '../i18n/index.js';
import { champClient } from './recherche-client.js';
import { MAX_QUESTION, MAX_QUESTIONS_JOUR, etatAffichage, prochainNumero } from '../core/discussion.js';
import { ajouterJours } from '../core/dates.js';

const TONS = { envoyee: 'info', pc_eteint: 'alerte', reflexion: 'info', lente: 'alerte', repondu: 'bon', erreur: 'danger' };
const enCours = (d) => d.etat === 'en_attente' || d.etat === 'en_cours';

export async function afficher(conteneur, ctx) {
  const M = await import('../data/discussion.js');
  const uid = ctx.session.uid;
  let actif = true;
  let echanges = null;          // null = pas encore lus
  let jourEcoute = null;
  let arreter = null;
  let tous = false;             // admin : « Tous les comptes »
  let envoiEnCours = false;
  let empreinte = '';

  // ---- formulaire ----
  const question = C.champ({ nom: 'question', libelle: t('discu.question'), type: 'textarea', lignes: 3, longueurMax: MAX_QUESTION });
  question.input.id = 'discu-question';
  question.el.querySelector('label')?.setAttribute('for', 'discu-question');
  question.input.setAttribute('dir', 'auto');
  const compteur = C.el('p', { id: 'discu-compteur', class: 'texte-discret' });
  const compter = () => { compteur.textContent = t('discu.compteur', { n: C.isoler(String(question.input.value.length)), max: MAX_QUESTION }); };
  question.input.addEventListener('input', compter);
  compter();
  const client = champClient({
    nom: 'clientId', libelle: t('discu.client'), requis: false, aide: t('discu.client_aide'),
    // Lu seulement si l'on touche le champ (quota).
    charger: async () => (await (await import('../data/chargements.js')).chargerClients()).clients.filter((c) => !c.archive),
  });
  const restantes = C.el('p', { id: 'discu-restantes', class: 'texte-discret', attrs: { role: 'status' } });
  const erreur = C.el('p', { id: 'discu-erreur', class: 'discu-etat ton-danger', hidden: true, attrs: { role: 'alert' } });
  const envoyer = C.bouton({ libelle: t('discu.envoyer'), type: 'submit', taille: 'geant', plein: true, id: 'btn-envoyer-question' });
  const formulaire = C.el('form', { class: 'pile', id: 'discu-form', noValidate: true }, question.el, compteur, client.el, erreur, envoyer, restantes);

  const zone = C.el('div', { class: 'pile', id: 'discu-liste' });
  const filtres = ctx.estAdmin ? C.el('div', { class: 'discu-filtres' }) : null;

  C.vider(conteneur).append(...[
    C.titreEcran(t('ecran.assistante'), { retour: '#/aujourdhui' }),
    C.el('p', { text: t('discu.intro') }),
    C.el('p', { class: 'texte-discret', text: [t('discu.limite'), ctx.estAdmin ? null : t('discu.visible_dirigeant')].filter(Boolean).join(' ') }),
    C.el('div', { class: 'col-pc' }, C.carte({ enfants: [formulaire] })),
    C.el('div', { class: 'col-pc' },
      C.el('h2', { class: 'carte-titre', text: t('discu.echanges') }),
      filtres,
      zone,
      C.el('p', { class: 'texte-discret', text: t('discu.verifier') })),
  ].filter(Boolean));

  // ---- liste ----
  const miens = () => (echanges ?? []).filter((d) => d.uid === uid);
  const numeroLibre = () => prochainNumero(miens().filter((d) => d.jour === ctx.today()));   // la limite est par jour
  const visibles = () => (tous ? echanges ?? [] : miens());

  function majFiltres() {
    if (!filtres) return;
    C.vider(filtres).append(...[[false, 'discu.miens', 'discu-filtre-miens'], [true, 'discu.tous', 'discu-filtre-tous']].map(([v, cle, id]) => {
      const b = C.bouton({ libelle: t(cle), id, variante: tous === v ? 'principal' : 'secondaire',
        onClick: () => { tous = v; majFiltres(); dessiner(true); document.getElementById(id)?.focus(); } });
      b.setAttribute('aria-pressed', String(tous === v));
      return b;
    }));
  }

  function carteEchange(d, etat) {
    return C.el('article', { class: 'carte discu-echange', data: { id: d.id, etat } },
      C.el('p', { class: 'texte-discret', text: t('discu.meta', { auteur: d.uid === uid ? t('discu.moi') : d.auteurNom,
        heure: C.isoler([d.jour === ctx.today() ? null : formatDate(d.jour), formatHeure(d.creeLe)].filter(Boolean).join(' ')) }) }),
      C.el('p', { class: 'discu-question', attrs: { dir: 'auto' }, text: d.question }),
      C.el('p', { class: `discu-etat ton-${TONS[etat]}`, text: t(`discu.etat.${etat}`) }),
      etat === 'repondu' ? C.el('p', { class: 'discu-reponse', attrs: { dir: 'auto' }, text: d.reponse ?? '' }) : null);
  }

  function dessiner(forcer = false) {
    if (echanges === null) return;
    const lignes = visibles().map((d) => [d, etatAffichage(d, ctx.now())]);
    const cle = JSON.stringify([ctx.today(), lignes.map(([d, e]) => [d.id, e, d.reponse ?? ''])]);
    if (!forcer && cle === empreinte) return;
    empreinte = cle;
    C.vider(zone).append(...(lignes.length
      ? lignes.map(([d, e]) => carteEchange(d, e))
      : [C.etatVide({ titre: t('discu.aucun'), icone: 'info' })]));
    const n = numeroLibre();
    restantes.textContent = n !== null ? t('discu.restantes', { n: MAX_QUESTIONS_JOUR - n + 1 }) : t('discu.atteinte');
    envoyer.disabled = envoiEnCours || n === null;
  }

  function stopper() {
    arreter?.();
    arreter = null;
  }

  function suivre() {
    const jour = ctx.today();
    if (arreter && jour === jourEcoute) return;
    stopper();
    jourEcoute = jour;
    if (echanges === null) C.vider(zone).append(C.chargement());
    // La veille aussi : la réponse à une question posée avant minuit doit encore apparaître.
    arreter = M.ecouterJours({ uid, jours: [ajouterJours(jour, -1), jour], tous: ctx.estAdmin }, (liste, depuisLeCache) => {
      if (!actif) return;
      echanges = liste;
      dessiner();
      // Plus rien en cours (réponse du serveur, pas du cache) : on arrête d'écouter.
      if (!depuisLeCache && !liste.some(enCours)) queueMicrotask(stopper);
    }, (e) => {
      if (!actif) return;
      stopper();
      C.vider(zone).append(C.erreurLisible(e, { reessayer: suivre }));
    });
  }

  function signaler(texte) {
    erreur.textContent = texte ?? '';
    erreur.hidden = !texte;
  }

  formulaire.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (envoiEnCours) return;
    signaler(null);
    const texte = (question.lire() ?? '').slice(0, MAX_QUESTION);
    if (!texte) { question.erreur(t('discu.vide')); question.focus(); return; }
    envoiEnCours = true;
    C.occuper(envoyer, true, t('discu.envoi'));
    try {
      await M.envoyerQuestion({ question: texte, clientId: client.lire(), session: ctx.session, now: ctx.now, langue: ctx.langue });
      if (!actif) return;
      question.ecrire('');
      client.ecrire('');
      compter();
      ctx.toast(t('discu.envoyee_ok'), 'succes');
    } catch (e) {
      if (!actif) return;
      signaler(e?.code === 'limite' ? t('discu.atteinte') : e?.code === 'refuse' ? t('discu.refusee') : C.messageErreur(e));
    } finally {
      envoiEnCours = false;
      C.occuper(envoyer, false);
      if (actif) { envoyer.disabled = echanges !== null && numeroLibre() === null; suivre(); }
    }
  });

  majFiltres();
  suivre();
  // « PC éteint » et « plus long que prévu » dépendent de l'heure : redessiné seulement si un état change.
  const minuterie = setInterval(() => {
    if (ctx.today() !== jourEcoute) suivre();   // minuit : nouvelle veille, nouvelle limite
    dessiner();
  }, 5000);
  return () => { actif = false; clearInterval(minuterie); stopper(); };
}
