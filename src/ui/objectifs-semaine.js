// =============================================================================
// src/ui/objectifs-semaine.js — « Objectifs de la semaine » sur « Mon tableau du jour » (ARCHITECTURE §47, D54).
//
// preparerObjectifs(ctx, {today, relances}) → modèle (lu À L'OUVERTURE de l'accueil ; jamais bloquant : null si tout échoue)
// sectionObjectifs(ctx, modele, {recharger})  → HTMLElement | null
//   Employé : SES objectifs seulement (barre de progression + « reste à faire ») ; rien s'il n'en a pas.
//             Aucun objectif global ni aucun montant de la société ne lui est lu ni montré.
//   Admin   : les objectifs globaux de l'équipe (4 lignes au plus), le détail par employé replié, et le bouton « Régler ».
// =============================================================================
import * as C from './composants.js';
import { t } from '../i18n/index.js';
import { formatDzd } from '../core/money.js';
import {
  semaineObjectifs, progression, objectifsDe, validerObjectifs, TYPES_OBJECTIF, PLAFONDS,
} from '../core/objectifs-semaine.js';

export async function preparerObjectifs(ctx, { today, relances = [] } = {}) {
  try {
    const semaine = semaineObjectifs(today);
    const D = await import('../data/objectifs.js');
    const uid = ctx.session?.uid ?? null;
    const [realise, docs, utilisateurs] = await Promise.all([
      D.chargerRealise(semaine),
      ctx.estAdmin ? D.chargerObjectifsAvecReprise(semaine.id, today) : D.lireObjectifsAvecReprise(semaine.id, uid, today).then((d) => (d ? [d] : [])),
      ctx.estAdmin ? import('../data/utilisateurs.js').then((M) => M.listerUtilisateurs()).catch(() => []) : Promise.resolve([]),
    ]);
    const donnees = { du: semaine.du, au: semaine.au, ...realise, relances };
    if (!ctx.estAdmin) {
      return { semaine, lignes: progression({ objectifs: docs[0] ?? null, uid, ...donnees }) };
    }
    const parUid = new Map(docs.filter((d) => d.uid).map((d) => [d.uid, d]));
    const global = docs.find((d) => !d.uid) ?? null;
    const equipe = utilisateurs.filter((u) => u.role === 'equipe' && u.actif !== false)
      .map((u) => ({ uid: u.id, nom: u.nom || u.id }))
      .sort((a, b) => a.nom.localeCompare(b.nom) || (a.uid < b.uid ? -1 : 1));
    return {
      semaine, global, docs: parUid, equipe,
      lignesGlobal: progression({ objectifs: global, uid: null, ...donnees }),
      parEmploye: equipe.map((m) => ({ ...m, lignes: progression({ objectifs: parUid.get(m.uid) ?? null, uid: m.uid, ...donnees }) }))
        .filter((m) => m.lignes.length > 0),
    };
  } catch { return null; }
}

const valeurTexte = (type, n) => (type === 'encaisseDzd' ? C.isoler(formatDzd(n)) : String(n));

function ligne(l, prefixe) {
  const libelle = t(`objectifs.type.${l.type}`);
  const pct = Math.min(100, l.pct);
  return C.el('div', { class: ['budget', l.atteint ? 'ton-bon' : 'ton-info'], id: `${prefixe}-${l.type}`, data: { type: l.type, fait: String(l.fait), objectif: String(l.objectif) } },
    C.el('div', { class: 'budget-tete' },
      C.el('span', { class: 'budget-titre', text: libelle }),
      C.badge(l.atteint ? t('objectifs.atteint') : t('objectifs.pct', { pct: l.pct }), l.atteint ? 'succes' : 'info')),
    C.el('div', { class: 'budget-barre', attrs: { role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(pct), 'aria-label': libelle } },
      C.el('span', { attrs: { style: `width:${pct}%` } })),
    C.el('span', { class: 'budget-detail', id: `${prefixe}-${l.type}-detail`,
      text: l.atteint ? t('objectifs.detail_atteint', { fait: valeurTexte(l.type, l.fait), objectif: valeurTexte(l.type, l.objectif) })
        : t('objectifs.detail', { fait: valeurTexte(l.type, l.fait), objectif: valeurTexte(l.type, l.objectif), reste: valeurTexte(l.type, l.reste) }) }));
}

function sousTitre(m) {
  const s = m.semaine;
  return t('objectifs.sous_titre', { semaine: s.id, du: s.du.slice(8) + '/' + s.du.slice(5, 7), au: s.au.slice(8) + '/' + s.au.slice(5, 7) });
}

export function sectionObjectifs(ctx, modele, { recharger } = {}) {
  if (!modele) return null;
  if (!ctx.estAdmin) {
    if (modele.lignes.length === 0) return null;
    return C.carte({ id: 'objectifs-semaine', titre: t('objectifs.titre_employe'), sousTitre: sousTitre(modele),
      enfants: modele.lignes.map((l) => ligne(l, 'obj')) });
  }
  const enfants = [];
  if (modele.lignesGlobal.length > 0) enfants.push(C.el('h3', { class: 'tableau-groupe-titre', text: t('objectifs.global') }), ...modele.lignesGlobal.map((l) => ligne(l, 'obj-global')));
  else enfants.push(C.el('p', { class: 'texte-discret', id: 'objectifs-vide', text: t('objectifs.vide_admin') }));
  if (modele.parEmploye.length > 0) {
    enfants.push(C.blocDetails(t('objectifs.par_employe', { n: modele.parEmploye.length }), modele.parEmploye.map((m) => C.el('div', { class: 'pile', id: `obj-emp-${m.uid}` },
      C.el('h4', { class: 'tableau-groupe-titre', text: m.nom }), ...m.lignes.map((l) => ligne(l, `obj-${m.uid}`))))));
  }
  enfants.push(C.bouton({ libelle: t('objectifs.regler'), variante: 'secondaire', plein: true, id: 'objectifs-regler',
    onClick: async () => { if (await reglerObjectifs(ctx, modele)) await recharger?.(); } }));
  return C.carte({ id: 'objectifs-semaine', titre: t('objectifs.titre_admin'), sousTitre: sousTitre(modele), enfants });
}

/** Fenêtre de réglage (admin) : une personne ou toute l'équipe, 4 nombres entiers, enregistrement par personne. */
async function reglerObjectifs(ctx, modele) {
  const options = [{ valeur: '__global', libelle: t('objectifs.global') }, ...modele.equipe.map((m) => ({ valeur: m.uid, libelle: m.nom }))];
  const qui = C.champ({ nom: 'qui', libelle: t('objectifs.qui'), type: 'select', options, valeur: '__global', requis: true });
  const champs = TYPES_OBJECTIF.map((type) => C.champ({
    nom: type, libelle: t(`objectifs.type.${type}`), inputmode: 'numeric', valeur: '0', aide: t('objectifs.aide_max', { max: PLAFONDS[type] }),
  }));
  const pose = () => {
    const doc = qui.input.value === '__global' ? modele.global : modele.docs.get(qui.input.value);
    const o = objectifsDe(doc);
    for (const c of champs) c.input.value = String(o[c.nom]);
  };
  qui.input.addEventListener('change', pose);
  pose();
  const msg = C.el('p', { class: 'texte-discret', id: 'objectifs-msg', attrs: { role: 'status' } });
  const ok = await C.ouvrirModale({
    titre: t('objectifs.regler'),
    contenu: [C.el('p', { class: 'texte-discret', text: t('objectifs.regler_aide') }), qui.el, ...champs.map((c) => c.el), msg],
    boutons: [
      { libelle: t('bouton.enregistrer'), variante: 'principal', valeur: true, id: 'objectifs-enregistrer',
        avant: async () => {
          const brut = Object.fromEntries(champs.map((c) => [c.nom, c.input.value]));
          const v = validerObjectifs(brut);
          if (!v.ok) { msg.textContent = t('objectifs.erreur_valeur', { champ: t(`objectifs.type.${v.erreurs[0].champ}`) }); return false; }
          try {
            const D = await import('../data/objectifs.js');
            await D.enregistrerObjectifs({ semaine: modele.semaine.id, uid: qui.input.value === '__global' ? null : qui.input.value, valeurs: v.valeurs });
            ctx.toast(t('objectifs.enregistre'), 'succes');
            return true;
          } catch (e) { msg.textContent = C.messageErreur(e); return false; }
        } },
      { libelle: t('bouton.annuler'), variante: 'discret', valeur: false },
    ],
  });
  return ok === true;
}
