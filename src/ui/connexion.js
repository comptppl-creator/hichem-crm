// =============================================================================
// src/ui/connexion.js — Écran de connexion et premier démarrage.
//
// afficher(conteneur, ctx)                 → void
//   ctx = { t, toast, langue, connecter(email, mdp) → Promise<Session>, changerLangue(l),
//           demanderReinitialisation(email) → Promise<état neutre> (lot 11bis : « Mot de passe oublié ? ») }
//   Les erreurs de connexion (ErreurMetier) sont traduites : connexion_refusee, profil_absent,
//   compte_inactif, hors_ligne… Après succès, app.js (surSession) monte l'application.
//
// afficherPremierDemarrage(conteneur, ctx) → void
//   ctx = { t, session, toast, initialiser() → Promise<void>, deconnexion() → Promise<void> }
//   Affiché quand settings/general n'existe pas encore (ARCHITECTURE §4.3, étape 3) :
//   l'admin crée les réglages par défaut ; l'équipe est invitée à attendre le responsable.
// =============================================================================
import * as C from './composants.js';
import { t } from '../i18n/index.js';
import { cleMessage, bloquer } from './mot-de-passe-oublie.js';

function enteteMarque(ctx) {
  const autre = ctx.langue === 'ar' ? 'fr' : 'ar';
  return C.el('div', { class: 'connexion-haut' },
    C.el('div', { class: 'marque marque-grande' },
      C.el('span', { class: 'marque-logo', aria: { hidden: 'true' }, text: 'HS' }),
      C.el('span', { class: 'marque-nom', text: t('app.nom') })),
    ctx.changerLangue
      ? C.bouton({ libelle: t('bouton.langue_autre'), variante: 'discret', icone: 'langue', titre: t('bouton.langue_aide'),
        onClick: () => ctx.changerLangue(autre), id: 'btn-langue' })
      : null);
}

export async function afficher(conteneur, ctx) {
  const email = C.champ({ nom: 'email', libelle: t('connexion.email'), type: 'email', requis: true,
    autocomplete: 'username', inputmode: 'email' });
  const mdp = C.champ({ nom: 'motDePasse', libelle: t('connexion.mdp'), type: 'password', requis: true,
    autocomplete: 'current-password' });

  // Afficher / masquer le mot de passe
  const bascule = C.el('button', { type: 'button', class: 'btn btn-discret champ-bascule', aria: { pressed: 'false' } },
    C.icone('oeil', { taille: 20 }), C.el('span', { class: 'btn-libelle', text: t('bouton.afficher_mdp') }));
  bascule.addEventListener('click', () => {
    const visible = mdp.input.type === 'text';
    mdp.input.type = visible ? 'password' : 'text';
    bascule.setAttribute('aria-pressed', visible ? 'false' : 'true');
    bascule.querySelector('.btn-libelle').textContent = t(visible ? 'bouton.afficher_mdp' : 'bouton.masquer_mdp');
  });
  mdp.input.after(bascule);
  mdp.el.classList.add('champ-avec-bascule');

  const form = C.formulaire({
    id: 'form-connexion',
    champs: [email, mdp],
    libelleEnvoyer: t('bouton.se_connecter'),
    // Une erreur levée ici s'affiche dans le résumé du formulaire (jamais sur un champ précis :
    // on ne dit pas lequel des deux est faux).
    onEnvoyer: (v) => ctx.connecter(String(v.email).trim(), String(v.motDePasse ?? '')),
  });

  // ----- Mot de passe oublié (lot 11bis, D37) : message TOUJOURS neutre, anti-clics 30 s -----
  // Le formulaire n'est construit qu'au premier clic (il n'existe pas dans la page tant qu'on ne l'ouvre pas).
  const blocOubli = C.el('div', { id: 'bloc-oubli', class: 'pile', hidden: true });
  let cOubli = null;
  const construireOubli = () => {
    cOubli = C.champ({ nom: 'emailOubli', libelle: t('connexion.oubli_email'), type: 'email', requis: true,
      autocomplete: 'username', inputmode: 'email' });
    const msg = C.el('p', { id: 'oubli-message', class: 'texte-discret', attrs: { role: 'status' }, aria: { live: 'polite' } });
    const envoyer = C.bouton({ libelle: t('connexion.oubli_envoyer'), id: 'btn-oubli-envoyer', taille: 'geant', plein: true, type: 'submit' });
    const formOubli = C.el('form', { id: 'form-oubli', class: 'pile', attrs: { novalidate: '' } },
      C.el('p', { class: 'texte-discret', text: t('connexion.oubli_texte') }), cOubli.el, envoyer, msg);
    formOubli.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      if (envoyer.disabled || !ctx.demanderReinitialisation) return;
      const etat = await ctx.demanderReinitialisation(String(cOubli.input.value ?? '').trim());
      msg.textContent = t(cleMessage(etat));
      if (etat === 'envoye' || etat === 'trop_de_demandes' || etat === 'reseau') bloquer(envoyer, t('connexion.oubli_envoyer'), 30_000, t);
    });
    blocOubli.append(C.el('h2', { class: 'ecran-titre', text: t('connexion.oubli_titre') }), formOubli);
  };
  const lienOubli = C.bouton({ libelle: t('connexion.oubli_lien'), variante: 'discret', plein: true, id: 'btn-mdp-oublie',
    onClick: () => {
      if (!cOubli) construireOubli();
      const ouvrir = blocOubli.hidden;
      blocOubli.hidden = !ouvrir;
      lienOubli.setAttribute('aria-expanded', ouvrir ? 'true' : 'false');
      if (ouvrir) { if (!cOubli.input.value) cOubli.input.value = String(email.input.value ?? '').trim(); cOubli.input.focus(); }
    } });
  lienOubli.setAttribute('aria-expanded', 'false');

  conteneur.append(
    enteteMarque(ctx),
    C.el('div', { class: 'carte carte-connexion' },
      C.el('h1', { class: 'ecran-titre', text: t('connexion.titre') }),
      C.el('p', { class: 'ecran-sous-titre', text: t('connexion.sous_titre') }),
      form.el,
      lienOubli, blocOubli,
      C.blocDetails(t('connexion.aide_titre'), C.el('p', { text: t('connexion.aide_texte') }))));
  email.focus();
}

export async function afficherPremierDemarrage(conteneur, ctx) {
  const estAdmin = !!ctx.session?.estAdmin;
  const actions = estAdmin
    ? [C.bouton({ libelle: t('bouton.creer_reglages'), taille: 'geant', plein: true, icone: 'check', id: 'btn-creer-reglages',
      onClick: async () => {
        try { await ctx.initialiser(); } catch (e) { ctx.toast(C.messageErreur(e), 'erreur'); }
      } })]
    : [];
  actions.push(C.bouton({ libelle: t('bouton.deconnexion'), variante: 'discret', icone: 'deconnexion', plein: true,
    onClick: () => ctx.deconnexion() }));
  conteneur.append(
    enteteMarque({ ...ctx, changerLangue: null }),
    C.el('div', { class: 'carte carte-connexion' },
      C.el('h1', { class: 'ecran-titre', text: t('premier.titre') }),
      ctx.session?.nom ? C.el('p', { class: 'ecran-sous-titre', text: t('commun.bonjour', { nom: ctx.session.nom }) }) : null,
      C.el('p', { class: 'texte-lead', text: t(estAdmin ? 'premier.texte_admin' : 'premier.texte_equipe') }),
      C.el('div', { class: 'pile' }, actions)));
}
