// =============================================================================
// src/ui/clients-doublons.js — « Clients › Doublons » (admin seul) : fusion NON destructive de doublons (D59, ARCHITECTURE §51).
//
// Détecte les doublons probables (même nom normalisé, ou même téléphone) parmi les clients actifs, propose « Fusionner A dans B ».
// AUCUNE suppression : A est archivé avec `fusionneDans: B` ; ses opérations / paiements / ventes / relances ne sont pas réécrits,
// B les affiche (résolveur d'alias, core/fusion-clients). « Fusions faites » : liste + « Défusionner » (réversible).
// Logique : core/fusion-clients.js ; écritures : data/metier (fusionnerClients, defusionnerClient). textContent partout.
// =============================================================================
import * as C from './composants.js';
import { t, formatDate } from '../i18n/index.js';
import { entier, formatDzd } from '../core/money.js';
import { detecterDoublons, fusionsFaites } from '../core/fusion-clients.js';
import { lienFiche } from './clients-commun.js';

const dzd = (n) => C.isoler(formatDzd(entier(n)));

export async function afficher(conteneur, ctx) {
  const entete = () => C.titreEcran(t('fusion.titre'), { retour: '#/clients', sousTitre: t('fusion.aide') });
  if (!ctx.estAdmin) {
    conteneur.append(entete(), C.etatVide({ titre: t('commun.reserve_titre'), texte: t('fusion.reserve'), icone: 'cadenas' }));
    return;
  }
  let actif = true;
  const etat = { clients: [], metier: null, cibles: new Map() };

  async function charger() {
    if (!actif) return;
    C.actualiser(conteneur, () => [entete(), C.chargement()]);
    try {
      const [ch, metier] = await Promise.all([import('../data/chargements.js'), import('../data/metier.js')]);
      etat.metier = metier;
      etat.clients = (await ch.chargerClientsBruts()).clients;
      if (!actif) return;
      monter();
    } catch (e) {
      if (!actif) return;
      C.vider(conteneur).append(entete(), C.erreurLisible(e, { reessayer: charger }));
    }
  }

  const parId = () => new Map(etat.clients.map((c) => [c.id, c]));

  async function fusionner(a, b) {
    const apres = entier(b.soldeDzd) + entier(a.soldeDzd);
    const texte = t('fusion.confirmer', { a: a.nom, b: b.nom, soldeA: dzd(a.soldeDzd), soldeB: dzd(b.soldeDzd), apres: dzd(apres) });
    if (!(await ctx.confirmer(texte, { titre: t('fusion.confirmer_titre'), ok: t('fusion.confirmer_ok') }))) return;
    try {
      await etat.metier.fusionnerClients(a.id, b.id);
      ctx.toast(t('fusion.fusionne_ok', { a: a.nom, b: b.nom }), 'succes');
      await charger();
    } catch (e) {
      ctx.toast(e?.details?.raison ? t('erreur.fusion_refusee') : C.messageErreur(e), 'erreur');
    }
  }

  async function defusionner(c) {
    if (!(await ctx.confirmer(t('fusion.defusionner_confirmer', { nom: c.nom }), { titre: t('fusion.defusionner'), ok: t('fusion.defusionner') }))) return;
    try {
      await etat.metier.defusionnerClient(c.id);
      ctx.toast(t('fusion.defusionne_ok'), 'succes');
      await charger();
    } catch (e) { ctx.toast(e?.details?.raison ? t('erreur.fusion_refusee') : C.messageErreur(e), 'erreur'); }
  }

  function carteGroupe(g, i) {
    const cibleId = etat.cibles.get(g.ids[0]) ?? g.propose;
    const cible = g.clients.find((c) => c.id === cibleId) ?? g.clients[0];
    const choix = C.champ({ nom: `cible-${i}`, libelle: t('fusion.garder'), type: 'select', valeur: cible.id,
      options: g.clients.map((c) => ({ valeur: c.id, libelle: t('fusion.client_ligne', { nom: c.nom, solde: dzd(c.soldeDzd) }) })) });
    choix.input.id = `doublon-cible-${i}`;
    choix.input.addEventListener('change', () => { etat.cibles.set(g.ids[0], choix.input.value); monter(); });
    const lignes = g.clients.filter((c) => c.id !== cible.id).map((c) => C.el('div', { class: 'pile', id: `doublon-ligne-${c.id}` },
      C.el('p', { class: 'texte-discret', text: [t('fusion.client_ligne', { nom: c.nom, solde: dzd(c.soldeDzd) }), c.telephone || null,
        Number.isFinite(c.createdAt) ? t('fusion.cree_le', { date: formatDate(new Date(c.createdAt + 3_600_000).toISOString().slice(0, 10)) }) : null].filter(Boolean).join(' · ') }),
      C.bouton({ libelle: t('fusion.fusionner', { a: c.nom, b: cible.nom }), variante: 'principal', plein: true, taille: 'geant', id: `btn-fusionner-${c.id}`, onClick: () => fusionner(c, cible) })));
    return C.carte({ id: `doublon-groupe-${i}`, titre: t('fusion.groupe'),
      sousTitre: g.raisons.map((r) => t(`fusion.raison.${r}`)).join(' · '), enfants: [choix.el, ...lignes] });
  }

  function carteFaites() {
    const index = parId();
    const lignes = fusionsFaites(etat.clients).map((c) => {
      const b = index.get(c.fusionneDans);
      return C.ligneCliquable({
        id: `fusion-faite-${c.id}`, titre: c.nom, lien: lienFiche(c.id),
        detail: t('fusion.faite_detail', { b: b?.nom ?? t('fusion.inconnu'), date: Number.isFinite(c.fusionneLe) ? formatDate(new Date(c.fusionneLe + 3_600_000).toISOString().slice(0, 10)) : '—', solde: dzd(c.soldeDzd) }),
        action: { libelle: t('fusion.defusionner'), variante: 'secondaire', onClick: () => defusionner(c) },
      });
    });
    return C.carte({ id: 'fusions-faites', titre: t('fusion.faites_titre'),
      enfants: [C.liste(lignes, { etiquette: t('fusion.faites_titre'), vide: C.el('p', { class: 'texte-discret', id: 'fusions-vide', text: t('fusion.faites_vide') }) })] });
  }

  function monter() {
    if (!actif) return;
    const groupes = detecterDoublons(etat.clients);
    C.vider(conteneur).append(entete(),
      ...(groupes.length ? groupes.map(carteGroupe) : [C.etatVide({ titre: t('fusion.vide'), icone: 'check' })]),
      carteFaites());
  }

  await charger();
  return () => { actif = false; };
}

export const rendre = afficher;
