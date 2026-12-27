// « Ma journée » (#/journee) : fiche du jour, rapport de 15:00 et passation au soir. L'admin voit celle de l'équipe.
// `blocFicheDuJour(ctx)` est aussi affiché sur Aujourd'hui, à côté de « Terminer ma journée ».
import * as C from './composants.js';
import { formatDate } from '../i18n/index.js';
import { tl } from './organisation-textes.js';
import { ficheDuJour, cocher, resteAFaire, NOTE_MAX } from '../core/fiche-jour.js';
import { etatRapportMidi } from '../core/passation-soir.js';
import { TEXTE_MAX } from '../core/problemes.js';
import { feter } from './fete.js';

const donnees = () => import('../data/organisation.js');
const texte = (s, attrs = {}) => C.el('p', { class: 'texte-discret', text: s, ...attrs });
const signaler = (e) => C.toast(`${tl('commun.erreur')} ${C.messageErreur(e)}`, 'erreur');

/** Liens vers les écrans d'organisation ; `ici` = écran affiché (pas de lien vers soi-même). */
export const liensOrganisation = ({ admin = false, ici = null } = {}) => C.el('div', { class: 'pile' },
  [['problemes', 'liens.probleme'], ['journee', admin ? 'journee.equipe' : 'liens.journee'], ['planning', 'liens.planning']]
    .filter(([route]) => route !== ici)
    .map(([route, cle]) => C.lienBouton({ libelle: tl(cle), lien: `#/${route}`, variante: 'secondaire', plein: true, id: `lien-${route}` })));

function dessinerFiche(zone, ctx, initiale, D) {
  let fiche = initiale;
  let note = fiche.lignes.find((l) => l.cle === 'messages')?.note ?? '';
  const compteur = C.el('p', { class: 'texte-discret', id: 'fiche-reste', attrs: { role: 'status' } });
  const majCompteur = () => { const n = resteAFaire(fiche); compteur.textContent = n ? tl('fiche.reste', { n }) : tl('fiche.finie'); };
  // Les enregistrements se suivent : deux touches rapides ne se croisent pas.
  let file = Promise.resolve();
  const enregistrer = () => {
    const faits = Object.fromEntries(fiche.lignes.filter((l) => l.fait).map((l) => [l.cle, l.le]));
    const valeur = note;
    file = file.then(() => D.enregistrerFiche({ today: fiche.jour, faits, note: valeur })).catch(signaler);
  };
  const ligne = (cle) => {
    const bouton = C.bouton({ libelle: '', variante: 'secondaire', plein: true, id: `fiche-${cle}` });
    const dessiner = () => {
      const fait = fiche.lignes.find((l) => l.cle === cle).fait;
      bouton.querySelector('.btn-libelle').textContent = `${fait ? '✓ ' : ''}${tl(`ligne.${cle}`)}`;
      bouton.className = `btn btn-plein ${fait ? 'btn-principal' : 'btn-secondaire'}`;
      bouton.setAttribute('aria-pressed', String(fait));
    };
    bouton.addEventListener('click', () => {
      const fait = !fiche.lignes.find((l) => l.cle === cle).fait;
      fiche = cocher(fiche, cle, fait);
      fiche.lignes.find((l) => l.cle === cle).le = fait ? ctx.now() : null;
      dessiner(); majCompteur(); enregistrer();
      if (fait) feter(ctx, { type: 'tache', cle: `fiche:${fiche.jour}:${cle}` });
    });
    dessiner();
    if (cle !== 'messages') return bouton;
    const qui = C.champ({ nom: 'fiche-note', libelle: tl('fiche.qui'), valeur: note, longueurMax: NOTE_MAX });
    qui.input.id = 'fiche-note';
    qui.input.addEventListener('change', () => { note = qui.input.value.trim().slice(0, NOTE_MAX); enregistrer(); });
    return C.el('div', { class: 'pile' }, bouton, qui.el);
  };
  C.vider(zone).append(C.carte({ titre: tl('fiche.titre'), sousTitre: tl(`poste.${fiche.profil ?? 'repos'}`),
    enfants: [compteur, C.el('div', { class: 'pile' }, fiche.lignes.map((l) => ligne(l.cle)))] }));
  majCompteur();
}

/** Fiche du jour du compte connecté. Se charge seule et ne bloque jamais l'écran qui l'accueille. */
export function blocFicheDuJour(ctx) {
  const zone = C.el('div', { id: 'bloc-fiche' });
  (async () => {
    const D = await donnees();
    const today = ctx.today();
    const moi = await D.monPoste(today);
    const profil = moi?.poste ?? null;
    let fiche = moi ? ficheDuJour({ jour: today, uid: ctx.session.uid, profil, equipe: moi.equipe }) : null;
    if (!fiche) { zone.append(texte(tl(moi ? 'fiche.sans' : 'fiche.hors_planning'), { id: 'fiche-absente' })); return; }
    const sauve = await D.lireFiche(today).catch(() => null);
    for (const l of fiche.lignes) {
      if (sauve?.faits?.[l.cle]) Object.assign(l, { fait: true, le: sauve.faits[l.cle] });
      if (l.cle === 'messages') l.note = sauve?.note ?? '';
    }
    dessinerFiche(zone, ctx, fiche, D);
  })().catch(() => {});
  return zone;
}

function carteMidi(ctx, D, rapport, recharger) {
  const etat = etatRapportMidi(ctx.now(), !!rapport);
  if (etat === 'fait') return C.carte({ titre: tl('midi.titre'), enfants: [texte(tl('midi.envoye'), { id: 'midi-envoye' }), texte(rapport.fait)] });
  if (etat === 'avant') return C.carte({ titre: tl('midi.titre'), enfants: [texte(tl('midi.avant'))] });
  const fait = C.champ({ nom: 'midi-fait', libelle: tl('midi.fait'), type: 'textarea', requis: true, longueurMax: TEXTE_MAX });
  const reste = C.champ({ nom: 'midi-reste', libelle: tl('midi.reste'), type: 'textarea', longueurMax: TEXTE_MAX });
  fait.input.id = 'midi-fait';
  reste.input.id = 'midi-reste';
  return C.carte({ titre: tl('midi.titre'), enfants: [fait.el, reste.el,
    C.bouton({ libelle: tl('midi.envoyer'), plein: true, id: 'midi-envoyer', onClick: async () => {
      try { await D.envoyerRapport({ now: ctx.now(), fait: fait.lire(), reste: reste.lire() ?? '' }); await recharger(); } catch (e) { signaler(e); }
    } })] });
}

function cartePassation(ctx, D, equipe, passations, nom, recharger) {
  const moi = ctx.session.uid;
  const mienne = passations.find((p) => p.deUid === moi);
  const recues = passations.filter((p) => p.versUid === moi);
  const enfants = [];
  for (const p of recues) {
    enfants.push(C.el('div', { class: 'pile' }, C.el('p', { class: 'ligne-titre', text: tl('passation.de', { nom: nom(p.deUid) }) }),
      p.notes ? texte(p.notes) : null, texte(tl('passation.problemes', { n: p.problemeIds.length })),
      p.confirmeeLe ? texte(tl('passation.confirmee', { nom: nom(moi) }))
        : C.bouton({ libelle: tl('passation.lu'), plein: true, id: `passation-lu-${p.deUid}`, onClick: async () => {
          try { await D.confirmerPassation(p, ctx.now()); await recharger(); } catch (e) { signaler(e); }
        } })));
  }
  if (mienne) {
    enfants.push(texte(tl('passation.envoyee', { nom: nom(mienne.versUid) }), { id: 'passation-envoyee' }),
      texte(mienne.confirmeeLe ? tl('passation.confirmee', { nom: nom(mienne.versUid) }) : tl('passation.attente')));
  } else {
    const a = C.champ({ nom: 'passation-a', libelle: tl('passation.a'), type: 'select', requis: true,
      options: equipe.filter((u) => u.id !== moi).map((u) => ({ valeur: u.id, libelle: u.nom })) });
    const notes = C.champ({ nom: 'passation-notes', libelle: tl('passation.notes'), type: 'textarea', longueurMax: TEXTE_MAX });
    a.input.id = 'passation-a';
    notes.input.id = 'passation-notes';
    enfants.push(a.el, notes.el, C.bouton({ libelle: tl('passation.envoyer'), plein: true, id: 'passation-envoyer', onClick: async () => {
      try { await D.envoyerPassation({ versUid: a.lire(), notes: notes.lire() ?? '', now: ctx.now() }); await recharger(); } catch (e) { signaler(e); }
    } }));
  }
  return C.carte({ titre: tl('passation.titre'), enfants });
}

function cartesAdmin(equipe, rapports, passations, fiches, nom) {
  return equipe.filter((u) => u.role === 'equipe').map((u) => {
    const r = rapports.find((x) => x.uid === u.id);
    const p = passations.find((x) => x.deUid === u.id);
    const f = fiches.find((x) => x.uid === u.id);
    return C.carte({ titre: u.nom, enfants: [
      C.el('p', { text: `${tl('fiche.equipe')} : ${Object.keys(f?.faits ?? {}).map((c) => tl(`ligne.${c}`)).join(tl('commun.virgule')) || '—'}` }),
      f?.note ? texte(`${tl('fiche.qui')} ${f.note}`) : null,
      texte(`${tl('midi.titre')} : ${r ? [r.fait, r.reste].filter(Boolean).join(' · ') : '—'}`),
      texte(`${tl('passation.titre')} : ${p ? `${nom(p.versUid)} · ${p.confirmeeLe ? tl('passation.confirmee', { nom: nom(p.versUid) }) : tl('passation.attente')}` : '—'}`),
    ] });
  });
}

export async function afficher(conteneur, ctx) {
  const charger = async () => {
    const today = ctx.today();
    const titre = C.titreEcran(tl(ctx.estAdmin ? 'journee.equipe' : 'journee.titre'), { sousTitre: formatDate(today), retour: '#/aujourdhui' });
    try {
      const D = await donnees();
      const [equipe, passations] = await Promise.all([D.listerEquipe(), D.passationsDuJour(today)]);
      const nom = (uid) => equipe.find((u) => u.id === uid)?.nom ?? '?';
      let corps;
      if (ctx.estAdmin) {
        const [rapports, fiches] = await Promise.all([D.rapportsDuJour(today), D.fichesDuJour(today)]);
        corps = cartesAdmin(equipe, rapports, passations, fiches, nom);
      } else {
        corps = [blocFicheDuJour(ctx), carteMidi(ctx, D, await D.lireMonRapport(today), charger),
          cartePassation(ctx, D, equipe, passations, nom, charger)];
      }
      C.vider(conteneur).append(titre, ...corps, liensOrganisation({ admin: ctx.estAdmin, ici: 'journee' }));
    } catch (e) {
      C.vider(conteneur).append(titre, C.erreurLisible(e, { reessayer: charger }));
    }
  };
  await charger();
}
