// =============================================================================
// src/ui/equipe-rh.js — Équipe › RH (admin) : dossiers des salariés, congés, alertes.
//   #/equipe/rh              liste à pages numérotées, filtres, alertes, chiffres
//   #/equipe/rh?emp={id}     fiche RH : dossier, solde de congés, saisie et historique des congés
// Réservé à l'admin (garde dans equipe.js + app.js + règles Firestore). Calculs : core/rh.js.
// =============================================================================
import * as C from './composants.js';
import { listePaginee } from './pagination.js';
import { t, formatDate } from '../i18n/index.js';
import { ajouterJours } from '../core/dates.js';

import {
  CONTRATS, TYPES_CONGE, alertesEquipe, alertesEmploye, absencesDuMois, filtrerEmployes, soldeConges, verifierSolde,
  chevauche, joursOuvres, validerDossier, validerConge, droitAnnuel, historiqueAbsences,
} from '../core/rh.js';
import { controleSalaireDeclare, cnasPropose } from '../core/paie-pro.js';
import { formatDzd } from '../core/money.js';

const dzd = (n) => C.isoler(formatDzd(n));

let modules = null;
function donnees() {
  modules ??= Promise.all([import('../data/repo.js'), import('../data/rh.js')])
    .then(([r, rh]) => ({ repos: r.repos, rh }))
    .catch((e) => { modules = null; throw e; });
  return modules;
}

const nomDe = (employes, id) => employes.find((e) => e.id === id)?.nom || C.libelleExecutant(id) || id;
const options = (valeurs, cle) => valeurs.map((v) => ({ valeur: v, libelle: t(`${cle}.${v}`) }));

function texteAlerte(a, nom) {
  const vars = { nom, jour: formatDate(a.jour ?? ''), jours: a.jours ?? 0, n: a.n ?? 0, annees: a.annees ?? 0 };
  return t(`rh.alerte.${a.code}`, vars);
}
const tonAlerte = (a) => (a.code === 'fin_contrat' || a.code === 'contrat_termine' ? 'danger' : a.code === 'anniversaire' ? 'neutre' : 'alerte');

async function monter(conteneur, ctx, { titre, sousTitre, retour, charger, rendre }) {
  const vie = { actif: true };
  const corps = C.el('div', { class: 'pile' });
  C.vider(conteneur).append(C.titreEcran(titre, { sousTitre, retour }), corps);
  async function lancer() {
    C.vider(corps).append(C.chargement());
    try {
      const d = await donnees();
      const data = await charger(d);
      if (!vie.actif) return;
      C.vider(corps).append(...[].concat(rendre(data, d, lancer)).flat().filter(Boolean));
    } catch (e) {
      if (!vie.actif) return;
      console.error(e);
      C.vider(corps).append(C.erreurLisible(e, { reessayer: lancer }));
    }
  }
  await lancer();
  return () => { vie.actif = false; };
}

export async function ecranRh(conteneur, ctx) {
  if (!ctx.estAdmin) {
    conteneur.append(C.titreEcran(t('rh.titre'), { retour: '#/equipe' }),
      C.etatVide({ titre: t('commun.reserve_titre'), texte: t('commun.reserve_texte'), icone: 'cadenas', action: { libelle: t('bouton.accueil'), lien: '#/aujourdhui' } }));
    return undefined;
  }
  const emp = ctx.route?.params?.emp;
  return emp ? ecranFiche(conteneur, ctx, emp) : ecranListe(conteneur, ctx);
}

const chargerBase = (ctx) => async (d) => {
  const today = ctx.today();
  // Un congé à cheval sur le Nouvel An commence l'année d'avant : on remonte de 90 jours (les calculs par année filtrent).
  const debutConges = ajouterJours(`${today.slice(0, 4)}-01-01`, -90);
  const debutMois = `${today.slice(0, 7)}-01`;
  const [employes, dossiers, conges, absences] = await Promise.all([
    d.repos.employes.list({ limit: 200 }),
    d.rh.chargerDossiers(),
    d.rh.chargerConges({ depuis: debutConges }),
    d.repos.absences.list({ where: [['date', '>=', debutMois]], limit: 500 }).catch(() => []),
  ]);
  return { employes, dossiers, conges, absences, today };
};

// =============================================================================
// Liste
// =============================================================================
async function ecranListe(conteneur, ctx) {
  return monter(conteneur, ctx, {
    titre: t('rh.titre'), sousTitre: t('rh.sous_titre'), retour: '#/equipe',
    charger: chargerBase(ctx),
    rendre: ({ employes, dossiers, conges, absences, today }) => {
      const annee = today.slice(0, 4);
      const alertes = alertesEquipe({ employes, dossiers, today, absences });
      const toutesAlertes = Object.entries(alertes).flatMap(([id, l]) => l.map((a) => ({ ...a, nom: nomDe(employes, id) })));
      const actifs = employes.filter((e) => e.actif !== false);
      const enConge = new Set(conges.filter((c) => c.du <= today && c.au >= today).map((c) => c.employeId)).size;

      const cQ = C.champ({ nom: 'q', libelle: t('rh.filtre.recherche'), type: 'search', placeholder: t('rh.filtre.recherche_ph') });
      const cStatut = C.champ({ nom: 'statut', libelle: t('rh.filtre.statut'), type: 'select', valeur: 'actif',
        options: ['actif', 'archive', 'tous'].map((v) => ({ valeur: v, libelle: t(`rh.statut.${v}`) })) });
      const cContrat = C.champ({ nom: 'contrat', libelle: t('rh.filtre.contrat'), type: 'select', options: options(CONTRATS, 'rh.contrat') });
      const cAlerte = C.champ({ nom: 'alerte', libelle: t('rh.filtre.alerte'), type: 'select',
        options: ['avec', 'sans'].map((v) => ({ valeur: v, libelle: t(`rh.filtre.alerte_${v}`) })) });

      const ligne = (e) => {
        const dos = dossiers[e.id] ?? {};
        const s = soldeConges(dos, conges, e.id, annee);
        const n = alertes[e.id]?.length ?? 0;
        const detail = [dos.contrat ? t(`rh.contrat.${dos.contrat}`) : null, dos.poste || null, t('rh.solde_court', { n: s.solde })].filter(Boolean).join(' · ');
        return C.ligneCliquable({ id: `rh-emp-${e.id}`, titre: e.nom || e.id, detail, lien: `#/equipe/rh?emp=${encodeURIComponent(e.id)}`,
          badge: n ? C.badge(t('rh.nb_alertes', { n }), 'alerte') : (e.actif === false ? C.badge(t('rh.statut.archive')) : undefined) });
      };
      const liste = listePaginee({ id: 'rh-liste', items: [], rendreLigne: ligne, vide: t('rh.vide'), etiquette: t('rh.titre') });
      const compteur = C.el('p', { class: 'texte-discret', id: 'rh-compteur-filtre', attrs: { role: 'status' } });
      const filtrer = () => {
        const r = filtrerEmployes({ employes, dossiers, alertes, statut: cStatut.lire() || 'actif', contrat: cContrat.lire() || '', alerte: cAlerte.lire() || '', q: cQ.lire() || '' });
        compteur.textContent = t('rh.resultats', { n: r.length });
        liste.definir(r);
      };
      for (const c of [cQ, cStatut, cContrat, cAlerte]) { c.input.addEventListener('input', filtrer); c.input.addEventListener('change', filtrer); }
      filtrer();

      const alerteListe = listePaginee({ id: 'rh-alertes', items: toutesAlertes,
        rendreLigne: (a) => C.ligneCliquable({ titre: texteAlerte(a, a.nom), ton: tonAlerte(a), lien: `#/equipe/rh?emp=${encodeURIComponent(a.employeId)}` }),
        vide: t('rh.alertes_vide'), etiquette: t('rh.alertes') });

      return [
        C.grilleChiffres([
          C.grosChiffre({ id: 'rh-n-actifs', libelle: t('rh.chiffre.actifs'), valeur: String(actifs.length) }),
          C.grosChiffre({ id: 'rh-n-conge', libelle: t('rh.chiffre.en_conge'), valeur: String(enConge) }),
          C.grosChiffre({ id: 'rh-n-alertes', libelle: t('rh.chiffre.alertes'), valeur: String(toutesAlertes.length), ton: toutesAlertes.length ? 'alerte' : 'bon' }),
        ]),
        C.carte({ id: 'rh-carte-alertes', titre: t('rh.alertes'), enfants: [alerteListe.el] }),
        C.carte({ id: 'rh-carte-liste', titre: t('rh.salaries'), enfants: [
          C.el('div', { class: 'formulaire' }, cQ.el, cStatut.el, cContrat.el, cAlerte.el), compteur, liste.el] }),
        C.el('div', { class: 'pile' },
          C.lienBouton({ libelle: t('rh.raccourci_absences'), lien: '#/equipe/paie', variante: 'secondaire', plein: true, id: 'rh-lien-absences' })),
      ];
    },
  });
}

// =============================================================================
// Fiche RH
// =============================================================================
async function ecranFiche(conteneur, ctx, empId) {
  return monter(conteneur, ctx, {
    titre: t('rh.fiche'), retour: '#/equipe/rh',
    charger: async (d) => {
      const base = await chargerBase(ctx)(d);
      const congesEmp = await d.rh.chargerCongesEmploye(empId);
      return { ...base, congesEmp };
    },
    rendre: ({ employes, dossiers, congesEmp, absences, today }, d, recharger) => {
      const employe = employes.find((e) => e.id === empId);
      if (!employe) return C.etatVide({ titre: t('rh.introuvable'), icone: 'info', action: { libelle: t('rh.retour'), lien: '#/equipe/rh' } });
      const dos = dossiers[empId] ?? {};
      const annee = today.slice(0, 4);
      const s = soldeConges(dos, congesEmp, empId, annee);
      const alertes = alertesEmploye({ employeId: empId, dossier: dos, today, absencesMois: absencesDuMois(absences, today)[empId] ?? 0 });

      // ---- Dossier ----
      const champs = [
        C.champ({ nom: 'poste', libelle: t('rh.champ.poste'), valeur: dos.poste ?? '', longueurMax: 120 }),
        C.champ({ nom: 'contrat', libelle: t('rh.champ.contrat'), type: 'select', valeur: dos.contrat ?? '', options: options(CONTRATS, 'rh.contrat') }),
        C.champ({ nom: 'dateEmbauche', libelle: t('rh.champ.embauche'), type: 'date', valeur: dos.dateEmbauche ?? '' }),
        C.champ({ nom: 'finContrat', libelle: t('rh.champ.fin_contrat'), type: 'date', valeur: dos.finContrat ?? '', aide: t('rh.champ.fin_contrat_aide') }),
        C.champ({ nom: 'finEssai', libelle: t('rh.champ.fin_essai'), type: 'date', valeur: dos.finEssai ?? '' }),
        C.champ({ nom: 'telephone', libelle: t('rh.champ.telephone'), type: 'tel', inputmode: 'tel', valeur: dos.telephone ?? '', longueurMax: 120 }),
        C.champ({ nom: 'urgence', libelle: t('rh.champ.urgence'), valeur: dos.urgence ?? '', aide: t('rh.champ.urgence_aide'), longueurMax: 120 }),
        C.champ({ nom: 'droitAnnuel', libelle: t('rh.champ.droit'), type: 'number', inputmode: 'numeric', min: 0, max: 365, pas: 1,
          valeur: dos.droitAnnuel ?? '', aide: t('rh.champ.droit_aide', { n: droitAnnuel(null) }) }),
        C.champ({ nom: 'matricule', libelle: t('rh.champ.matricule'), valeur: dos.matricule ?? '', longueurMax: 30 }),
        C.champ({ nom: 'numSs', libelle: t('rh.champ.num_ss'), inputmode: 'numeric', valeur: dos.numSs ?? '', longueurMax: 30 }),
        C.champ({ nom: 'notes', libelle: t('rh.champ.notes'), type: 'textarea', valeur: dos.notes ?? '', lignes: 4, longueurMax: 2000 }),
      ];
      // Salaire déclaré (salariés déclarés CNAS) : saisi par l'admin ; la CNAS (9 % du brut) est seulement PROPOSÉE ;
      // le net n'est jamais recalculé : une alerte signale brut − CNAS − IRG ≠ net.
      const mnt = (nom, valeur) => C.champ({ nom, libelle: t(`rh.paie.${nom}`), type: 'text', inputmode: 'numeric', valeur: valeur ?? '' });
      const cDeclare = C.champ({ nom: 'declare', libelle: t('rh.paie.declare'), aide: t('rh.paie.declare_aide'), type: 'select', valeur: dos.declare ? 'oui' : 'non',
        options: [{ valeur: 'non', libelle: t('bouton.non') }, { valeur: 'oui', libelle: t('bouton.oui') }] });
      const cBrut = mnt('brutDzd', dos.brutDzd);
      const cCnas = mnt('cnasDzd', dos.cnasDzd);
      const cIrg = mnt('irgDzd', dos.irgDzd);
      const cNet = mnt('netDeclareDzd', dos.netDeclareDzd);
      const alerteSalaire = C.el('p', { class: 'texte-discret', id: 'rh-salaire-controle', attrs: { role: 'status' } });
      const num = (c) => { const x = String(c.lire() ?? '').replace(/\s/g, ''); return /^\d{1,10}$/.test(x) ? Number(x) : null; };
      const majSalaire = () => {
        const r = controleSalaireDeclare({ brutDzd: num(cBrut), cnasDzd: num(cCnas), irgDzd: num(cIrg), netDzd: num(cNet) });
        alerteSalaire.className = r.complet && !r.coherent ? 'texte-alerte' : 'texte-discret';
        alerteSalaire.textContent = !r.complet ? t('rh.paie.controle_incomplet')
          : r.coherent ? t('rh.paie.controle_ok')
            : t('rh.paie.controle_ecart', { ecart: dzd(Math.abs(r.ecart)), sens: t(r.ecart > 0 ? 'rh.paie.sens_haut' : 'rh.paie.sens_bas') });
      };
      cBrut.input.addEventListener('change', () => {
        if (!String(cCnas.lire() ?? '').trim() && num(cBrut) !== null) cCnas.input.value = String(cnasPropose(num(cBrut)));
        majSalaire();
      });
      for (const c of [cBrut, cCnas, cIrg, cNet]) c.input.addEventListener('input', majSalaire);
      majSalaire();
      champs.push(cDeclare, cBrut, cCnas, cIrg, cNet);
      const lireDossier = (v) => ({
        ...v, droitAnnuel: v.droitAnnuel === null || v.droitAnnuel === '' ? null : Number(v.droitAnnuel),
        declare: v.declare === 'oui', brutDzd: num(cBrut), cnasDzd: num(cCnas), irgDzd: num(cIrg), netDeclareDzd: num(cNet),
      });
      const formDossier = C.formulaire({
        id: 'form-rh-dossier', champs, libelleEnvoyer: t('rh.enregistrer_dossier'),
        valider: (v) => validerDossier(lireDossier(v)).erreurs,
        onEnvoyer: async (v) => {
          await d.rh.enregistrerDossier(empId, lireDossier(v));
          C.toast(t('rh.dossier_enregistre'), 'succes');
          await recharger();
        },
      });

      // ---- Congés ----
      const cType = C.champ({ nom: 'type', libelle: t('rh.conge.type'), type: 'select', requis: true, valeur: 'annuel', options: options(TYPES_CONGE, 'rh.type') });
      const cDu = C.champ({ nom: 'du', libelle: t('rh.conge.du'), type: 'date', requis: true, valeur: today });
      const cAu = C.champ({ nom: 'au', libelle: t('rh.conge.au'), type: 'date', requis: true, valeur: today });
      const cNote = C.champ({ nom: 'note', libelle: t('rh.conge.note'), valeur: '', longueurMax: 120 });
      const apercu = C.el('p', { class: 'texte-discret', id: 'rh-conge-apercu', attrs: { role: 'status' } });
      const majApercu = () => {
        const j = joursOuvres(cDu.lire() ?? '', cAu.lire() ?? '');
        apercu.textContent = t('rh.conge.apercu', { n: j });
      };
      for (const c of [cDu, cAu]) c.input.addEventListener('change', majApercu);
      majApercu();
      const formConge = C.formulaire({
        id: 'form-rh-conge', champs: [cType, cDu, cAu, cNote], libelleEnvoyer: t('rh.conge.enregistrer'),
        valider: (v) => validerConge({ ...v, employeId: empId }).erreurs,
        onEnvoyer: async (v) => {
          const jours = joursOuvres(v.du, v.au);
          if (v.type === 'annuel') {
            const sAn = soldeConges(dos, congesEmp, empId, v.du.slice(0, 4));
            const verif = verifierSolde(sAn.solde, jours);
            if (!verif.suffisant && !(await C.confirmer(t('rh.conge.solde_insuffisant', { solde: sAn.solde, jours, manque: verif.manque }),
              { titre: t('rh.conge.attention'), ok: t('rh.conge.enregistrer_quand_meme') }))) return;
          }
          if (chevauche(congesEmp, empId, v.du, v.au)
              && !(await C.confirmer(t('rh.conge.chevauche'), { titre: t('rh.conge.attention'), ok: t('rh.conge.enregistrer_quand_meme') }))) return;
          await d.rh.enregistrerConge({ employeId: empId, type: v.type, du: v.du, au: v.au, note: v.note ?? '' });
          C.toast(t('rh.conge.enregistre', { n: jours }), 'succes');
          await recharger();
        },
      });
      formConge.el.querySelector('.form-actions')?.before(apercu);

      // Historique : filtres année + type, pages numérotées.
      const annees = [...new Set(congesEmp.map((c) => String(c.du).slice(0, 4)).concat(annee))].sort().reverse();
      const fAnnee = C.champ({ nom: 'annee', libelle: t('rh.filtre.annee'), type: 'select', valeur: annee, options: annees.map((a) => ({ valeur: a, libelle: a })) });
      const fType = C.champ({ nom: 'ftype', libelle: t('rh.conge.type'), type: 'select', options: options(TYPES_CONGE, 'rh.type') });
      const ligneConge = (c) => C.ligneCliquable({
        id: `rh-conge-${c.id}`, titre: t(`rh.type.${c.type}`) + ` · ${t('rh.jours', { n: c.jours })}`,
        detail: `${formatDate(c.du)} → ${formatDate(c.au)}${c.note ? ` · ${c.note}` : ''}`,
        action: { libelle: t('rh.conge.annuler'), variante: 'discret', onClick: async () => {
          if (!(await C.confirmer(t('rh.conge.annuler_confirme', { du: formatDate(c.du), au: formatDate(c.au) }), { danger: true, ok: t('rh.conge.annuler_ok') }))) return;
          try { await d.rh.annulerConge(c.id); C.toast(t('rh.conge.annule'), 'succes'); await recharger(); } catch (e) { C.toast(C.messageErreur(e), 'erreur'); }
        } },
      });
      const histo = listePaginee({ id: 'rh-histo', items: [], rendreLigne: ligneConge, vide: t('rh.conge.vide'), etiquette: t('rh.conge.historique') });
      const filtrerHisto = () => histo.definir(congesEmp.filter((c) => (!fAnnee.lire() || String(c.du).slice(0, 4) === fAnnee.lire()) && (!fType.lire() || c.type === fType.lire())));
      for (const c of [fAnnee, fType]) c.input.addEventListener('change', filtrerHisto);
      filtrerHisto();

      // ---- Absences de l'année : lues seulement sur demande (aucune lecture à l'ouverture de la fiche). ----
      const zoneAbs = C.el('div', { class: 'pile' });
      const voirAbs = async () => {
        C.vider(zoneAbs).append(C.chargement());
        try {
          const toutes = await d.rh.chargerAbsencesEmploye(empId);
          const ans = [...new Set(toutes.map((a) => String(a.date).slice(0, 4)).concat(annee))].sort().reverse();
          const choix = C.champ({ nom: 'annee-abs', libelle: t('rh.filtre.annee'), type: 'select', requis: true, valeur: annee, options: ans.map((a) => ({ valeur: a, libelle: a })) });
          const total = C.el('p', { id: 'rh-abs-total', attrs: { role: 'status' } });
          const liste = listePaginee({ id: 'rh-abs', items: [], vide: t('rh.absences.vide'), etiquette: t('rh.absences.titre'),
            rendreLigne: (a) => C.ligneCliquable({ titre: formatDate(a.date), ton: a.justifiee ? undefined : 'alerte',
              detail: [t(a.justifiee ? 'equipe.paie.justifiee' : 'equipe.paie.non_justifiee'), a.motif || null].filter(Boolean).join(' · ') }) });
          const afficher = () => {
            const h = historiqueAbsences(toutes, empId, choix.lire() || annee);
            total.textContent = t('rh.absences.total', { n: h.total, j: h.justifiees, nj: h.nonJustifiees });
            liste.definir(h.lignes);
          };
          choix.input.addEventListener('change', afficher);
          C.vider(zoneAbs).append(choix.el, total, liste.el);
          afficher();
        } catch (e) {
          console.error(e);
          C.vider(zoneAbs).append(C.erreurLisible(e, { reessayer: voirAbs }));
        }
      };
      zoneAbs.append(C.bouton({ id: 'rh-abs-voir', libelle: t('rh.absences.voir'), variante: 'secondaire', plein: true, onClick: voirAbs }));

      // PC : deux colonnes (cartes consécutives, l'ordre du téléphone est gardé).
      const colonne = (...x) => C.el('div', { class: 'col-pc' }, ...x);
      const cartes = [
        C.carte({ id: 'rh-carte-identite', titre: employe.nom || empId,
          sousTitre: employe.actif === false ? t('rh.statut.archive') : t('rh.statut.actif'),
          enfants: [
            C.grilleChiffres([
              C.grosChiffre({ id: 'rh-solde', libelle: t('rh.solde', { annee }), valeur: t('rh.jours', { n: s.solde }), ton: s.solde < 0 ? 'danger' : 'neutre',
                detail: t('rh.solde_detail', { pris: s.pris, droit: s.droit }) }),
            ]),
            alertes.length ? C.liste(alertes.map((a) => C.ligneCliquable({ titre: texteAlerte(a, employe.nom || empId), ton: tonAlerte(a) })), { etiquette: t('rh.alertes') }) : null,
          ] }),
        C.carte({ id: 'rh-carte-absences', titre: t('rh.absences.titre'), enfants: [zoneAbs] }),
        C.carte({ id: 'rh-carte-dossier', titre: t('rh.dossier'), enfants: [formDossier.el, alerteSalaire] }),
        C.carte({ id: 'rh-carte-conge', titre: t('rh.conge.nouveau'), enfants: [formConge.el] }),
        C.carte({ id: 'rh-carte-histo', titre: t('rh.conge.historique'), enfants: [C.el('div', { class: 'formulaire' }, fAnnee.el, fType.el), histo.el] }),
        C.lienBouton({ libelle: t('rh.raccourci_paie'), lien: '#/equipe/paie', variante: 'secondaire', plein: true, id: 'rh-lien-paie' }),
      ];
      return [colonne(...cartes.slice(0, 3)), colonne(...cartes.slice(3))];
    },
  });
}
