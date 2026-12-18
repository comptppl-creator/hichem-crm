// =============================================================================
// src/ui/signalement.js — « Signaler un problème » (passation de fin de service).
//
// signalement({ d, ctx, clients, comptesPub }) → Node
//   d    : { repos, metier } (couche data déjà chargée par l'écran Équipe)
//   ctx  : contexte d'écran (toast…)
// Choix d'abord : Client ou Compte.
//   Client : recherche client (champClient) + type (Problème / Réclamation / Sponsor avec erreur,
//            sponsoring concerné facultatif pour « Sponsor avec erreur ») + note.
//   Compte : plateforme + compte pub (facultatif, filtré par plateforme) + note.
// Enregistrer crée une entrée `reclamations` OUVERTE (suivie et réglée dans Équipe › Réclamations).
// =============================================================================
import * as C from './composants.js';
import { champClient } from './recherche-client.js';
import { t, formatDate } from '../i18n/index.js';
import { formatDzd } from '../core/money.js';
import { PLATEFORMES, TYPES_SIGNALEMENT } from '../core/constants.js';
import { validerReclamation } from '../core/validation.js';

const MAX_NOTE = 300;

export function signalement({ d, ctx, clients = [], comptesPub = [] }) {
  const zone = C.el('div', { class: 'pile', id: 'zone-signaler' });
  const boutons = {};
  let cible = null;

  const choisir = (c) => {
    cible = c;
    for (const [k, b] of Object.entries(boutons)) {
      b.setAttribute('aria-pressed', String(k === c));
      b.classList.toggle('btn-principal', k === c);
      b.classList.toggle('btn-secondaire', k !== c);
    }
    C.vider(zone).append(c === 'client' ? formClient() : formCompte());
  };
  for (const c of ['client', 'compte']) {
    boutons[c] = C.bouton({ libelle: t(`equipe.signal.cible.${c}`), variante: 'secondaire', id: `sig-cible-${c}`, plein: true, onClick: () => choisir(c) });
    boutons[c].setAttribute('aria-pressed', 'false');
  }

  const apresEnregistrement = () => {
    ctx.toast(t('equipe.signal.enregistre'), 'succes');
    choisir(cible);        // formulaire neuf, prêt pour un autre signalement
  };

  function formClient() {
    const cClient = champClient({ nom: 'clientId', libelle: t('equipe.recl.client'), requis: true, clients });
    const cType = C.champ({ nom: 'type', libelle: t('equipe.signal.type'), type: 'select', requis: true, valeur: 'probleme',
      options: TYPES_SIGNALEMENT.map((x) => ({ valeur: x, libelle: t(`equipe.signal.type.${x}`) })) });
    const cOp = C.champ({ nom: 'operationId', libelle: t('equipe.recl.operation'), aide: t('equipe.recl.operation_aide'), type: 'select', options: [] });
    const cNote = C.champ({ nom: 'motif', libelle: t('equipe.signal.note'), type: 'textarea', lignes: 3, requis: true, longueurMax: MAX_NOTE });
    const majOp = () => { cOp.el.hidden = cType.lire() !== 'sponsor'; };
    majOp();
    cType.input.addEventListener('change', majOp);
    cClient.input.addEventListener('change', async () => {
      const id = cClient.lire();
      while (cOp.input.options.length > 1) cOp.input.remove(1);
      if (!id) return;
      try {
        const ops = (await d.repos.operations.list({ where: [['clientId', '==', id]] })).sort((a, b) => String(b.date).localeCompare(String(a.date)));
        for (const o of ops) cOp.input.append(C.el('option', { value: o.id, text: `${formatDate(o.date)} · ${o.libelle} · ${formatDzd(o.prixDzd)}` }));
      } catch (e) { ctx.toast(C.messageErreur(e), 'erreur'); }
    });
    const form = C.formulaire({
      id: 'form-signal-client', champs: [cClient, cType, cOp, cNote], libelleEnvoyer: t('bouton.enregistrer'),
      valider: (v) => validerReclamation({ cible: 'client', clientId: v.clientId, type: v.type, motif: v.motif }).erreurs,
      onEnvoyer: async (v) => {
        await d.metier.ouvrirReclamation({
          cible: 'client', type: v.type, clientId: v.clientId, motif: v.motif,
          operationId: v.type === 'sponsor' ? (v.operationId ?? null) : null,
        });
        apresEnregistrement();
      },
    });
    return form.el;
  }

  function formCompte() {
    const cPlat = C.champ({ nom: 'plateforme', libelle: t('sponso.plateforme'), type: 'select', requis: true,
      options: PLATEFORMES.map((p) => ({ valeur: p, libelle: t(`pub.plateforme.${p}`) })) });
    const cCompte = C.champ({ nom: 'comptePubId', libelle: t('equipe.signal.compte'), aide: t('equipe.signal.compte_aide'), type: 'select', options: [] });
    const cNote = C.champ({ nom: 'motif', libelle: t('equipe.signal.note'), type: 'textarea', lignes: 3, requis: true, longueurMax: MAX_NOTE });
    const comptes = comptesPub.filter((c) => c.actif !== false);
    const majComptes = () => {
      const p = cPlat.lire();
      while (cCompte.input.options.length > 1) cCompte.input.remove(1);
      for (const c of comptes.filter((x) => p && x.plateforme === p)) cCompte.input.append(C.el('option', { value: c.id, text: c.nom ?? c.id }));
    };
    cPlat.input.addEventListener('change', majComptes);
    const form = C.formulaire({
      id: 'form-signal-compte', champs: [cPlat, cCompte, cNote], libelleEnvoyer: t('bouton.enregistrer'),
      valider: (v) => validerReclamation({ cible: 'compte', plateforme: v.plateforme, comptePubId: v.comptePubId ?? undefined, motif: v.motif }).erreurs,
      onEnvoyer: async (v) => {
        const compte = v.comptePubId ? comptes.find((c) => c.id === v.comptePubId) : null;
        await d.metier.ouvrirReclamation({
          cible: 'compte', type: 'probleme', plateforme: v.plateforme, motif: v.motif,
          comptePubId: compte?.id ?? null, comptePubNom: compte?.nom ?? null,
        });
        apresEnregistrement();
      },
    });
    return form.el;
  }

  return C.carte({
    id: 'carte-signaler', titre: t('equipe.signal.titre'), sousTitre: t('equipe.signal.sous_titre'),
    enfants: [
      C.el('div', { class: 'pile', role: 'group', aria: { label: t('equipe.signal.titre') } }, boutons.client, boutons.compte),
      zone,
      C.lienBouton({ libelle: t('equipe.signal.voir'), lien: '#/equipe/reclamations', variante: 'discret', plein: true, id: 'lien-voir-signalements' }),
    ],
  });
}
