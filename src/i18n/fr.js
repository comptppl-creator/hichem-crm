// =============================================================================
// src/i18n/fr.js — Dictionnaire français (RÉFÉRENCE, complet).
//
// Dictionnaire plat : { 'domaine.sujet': 'Texte' }. Variables entre accolades : {nom}.
// Textes courts, sans jargon : « Reçu » plutôt que « Encaissement créditeur ».
//
// ORGANISATION PAR BLOCS (un bloc = un propriétaire). Pour ajouter vos clés :
//   1. créez un bloc « // ---- <écran> (propriétaire) ---- » à la fin du fichier ;
//   2. préfixez toutes vos clés (clients., fiche., sponso., argent., pub., equipe., reglages., import.) ;
//   3. ne modifiez pas les clés des autres blocs (ajoutez plutôt les vôtres).
// Préfixes partagés réservés (ARCHITECTURE §9) : menu. bouton. statut. caisse. categorie. erreur.
// avert. afaire. decider. relance. indic. — on peut y AJOUTER des clés, jamais en renommer.
// =============================================================================
export default {
  // ---- Application (UI-A) --------------------------------------------------
  'app.nom': 'Hichem Sponsor',
  'app.chargement': 'Chargement…',
  'app.demarrage_erreur': 'L’application n’a pas pu démarrer.',
  'app.demarrage_aide': 'Vérifiez la connexion internet, puis réessayez.',
  'app.hors_ligne': 'Pas de connexion internet. Les chiffres affichés peuvent être anciens.',
  'app.aller_contenu': 'Aller au contenu',
  'app.deconnexion_confirmer': 'Se déconnecter de l’application ?',
  'app.langue_changee': 'Langue changée.',

  // ---- Menu (6 entrées, ni plus ni moins) -----------------------------------
  'menu.titre': 'Menu principal',
  'menu.aujourdhui': 'Aujourd’hui',
  'menu.clients': 'Clients',
  'menu.argent': 'Argent',
  'menu.pub': 'Pub',
  'menu.equipe': 'Équipe',
  'menu.reglages': 'Réglages',
  // Libellés courts de la barre du bas (téléphone)
  'menu.court.aujourdhui': 'Accueil',        // « Aujourd’hui » ne tient pas en 60 px
  'menu.court.clients': 'Clients',
  'menu.court.argent': 'Argent',
  'menu.court.pub': 'Pub',
  'menu.court.equipe': 'Équipe',
  'menu.court.reglages': 'Réglages',

  // ---- Boutons communs -----------------------------------------------------
  'bouton.valider': 'Valider',
  'bouton.enregistrer': 'Enregistrer',
  'bouton.annuler': 'Annuler',
  'bouton.fermer': 'Fermer',
  'avert.doublon_encaissement': 'Doublon possible : le même montant a été reçu de ce client dans la même caisse il y a {minutes} min. L’enregistrer quand même ?',
  'bouton.confirmer': 'Confirmer',
  'bouton.oui': 'Oui',
  'bouton.non': 'Non',
  'bouton.reessayer': 'Réessayer',
  'bouton.retour': 'Retour',
  'bouton.actualiser': 'Actualiser',
  'bouton.deconnexion': 'Déconnexion',
  'bouton.langue_autre': 'العربية',
  'bouton.langue_aide': 'Afficher en arabe',
  'bouton.se_connecter': 'Se connecter',
  'bouton.afficher_mdp': 'Afficher',
  'bouton.masquer_mdp': 'Masquer',
  'bouton.nouveau_sponsoring': 'Nouveau sponsoring',
  'bouton.lancer': 'Lancer',
  'bouton.verifier': 'Vérifier',
  'bouton.relancer': 'Relancer',
  'bouton.payer': 'Payer',
  'bouton.voir': 'Voir',
  'bouton.cloturer': 'Clôturer',
  'bouton.passation': 'Faire la passation',
  'bouton.creer_reglages': 'Créer les réglages',
  'bouton.accueil': 'Retour à l’accueil',

  // ---- Textes communs ------------------------------------------------------
  'commun.obligatoire': 'obligatoire',
  'commun.choisir': 'Choisir…',
  'commun.aucun': 'Aucun',
  'commun.chargement': 'Chargement…',
  'commun.envoi': 'Enregistrement…',
  'commun.erreur_titre': 'Un problème est survenu',
  'commun.formulaire_erreurs': 'Corrigez les champs signalés en rouge.',
  'commun.voir_plus': 'Voir {n} de plus',
  'commun.affiches': '{n} affiché(s) sur {total}',
  'commun.enregistre': 'C’est enregistré.',
  'commun.bonjour': 'Bonjour {nom}',
  'commun.details': 'Détails',
  'commun.bientot_titre': 'Bientôt',
  'commun.bientot_texte': 'Cet écran arrive bientôt.',
  'commun.reserve_titre': 'Réservé au responsable',
  'commun.reserve_texte': 'Cette page est accessible seulement au responsable.',
  'commun.introuvable_titre': 'Page introuvable',
  'commun.introuvable_texte': 'Cette adresse ne mène nulle part.',
  'commun.vide': 'Rien à afficher.',
  'commun.notification': 'Notification',

  // ---- Champs partagés -------------------------------------------------------
  'champ.execute_par': 'Exécuté par',
  'champ.execute_par_aide': 'Qui a fait le travail ? Choix obligatoire.',
  'champ.verifie_par': 'Vérifié par',
  'champ.verifie_par_aide': 'Une autre personne que celle qui a lancé.',

  // ---- Exécutants ------------------------------------------------------------
  'executant.douaa': 'Douaa',
  'executant.ryma': 'Ryma',
  'executant.wissem': 'Wissem',
  'executant.dirigeant': 'Dirigeant',
  'executant.inconnu': 'Inconnu',

  // ---- Statuts de sponsoring -------------------------------------------------
  'statut.en_attente': 'En attente',
  'statut.lance': 'Lancé',
  'statut.verifie': 'Vérifié',
  'statut.probleme': 'Problème',
  'statut.termine': 'Terminé',

  // ---- Caisses ---------------------------------------------------------------
  'caisse.liquide': 'Liquide',
  'caisse.baridimob': 'BaridiMob / CCP',
  'caisse.usdt': 'USDT',

  // ---- Catégories de dépenses ------------------------------------------------
  'categorie.loyer': 'Loyer',
  'categorie.internet_telephone': 'Internet et téléphone',
  'categorie.transport': 'Transport',
  'categorie.materiel': 'Matériel',
  'categorie.pub_interne': 'Pub pour nous',
  'categorie.salaire': 'Salaire',
  'categorie.acompte': 'Acompte',
  'categorie.prime': 'Prime',
  'categorie.avance_salaire': 'Avance sur salaire',
  'categorie.autre': 'Autre',

  // ---- Plateformes -------------------------------------------------------------
  'plateforme.meta': 'Meta',
  'plateforme.tiktok': 'TikTok',
  'plateforme.autre': 'Autre',

  // ---- Erreurs (un code de core/erreurs.js = une clé) -------------------------
  'erreur.requis': 'Ce champ est obligatoire.',
  'erreur.montant_invalide': 'Montant illisible. Exemple : 12000',
  'erreur.entier_attendu': 'Entrez un nombre entier.',
  'erreur.positif_attendu': 'Le montant doit être plus grand que 0.',
  'erreur.trop_grand': 'Montant trop grand.',
  'erreur.trop_long': 'Texte trop long.',
  'erreur.date_invalide': 'Date invalide.',
  'erreur.heure_invalide': 'Heure invalide.',
  'erreur.mois_invalide': 'Mois invalide.',
  'erreur.valeur_inconnue': 'Choix non reconnu.',
  'erreur.executant_requis': 'Choisissez qui a fait le travail.',
  'erreur.verificateur_identique': 'La vérification doit être faite par une autre personne.',
  'erreur.verificateur_requis': 'Choisissez qui a vérifié.',
  'erreur.motif_requis': 'Expliquez le problème en quelques mots.',
  'erreur.transition_interdite': 'Ce changement n’est pas possible maintenant.',
  'erreur.date_execution_requise': 'Indiquez la date et l’heure du lancement.',
  'erreur.date_future': 'Cette date est dans le futur.',
  'erreur.date_verrouillee': 'Cette date est avant le dernier comptage des caisses.',
  'erreur.taux_invalide': 'Taux impossible.',
  'erreur.client_introuvable': 'Client introuvable.',
  'erreur.operation_introuvable': 'Sponsoring introuvable.',
  'erreur.doublon': 'Cela ressemble à une saisie en double.',
  'erreur.refuse': 'Vous n’avez pas le droit de faire cela.',
  'erreur.hors_ligne': 'Pas de connexion internet. Réessayez dans un instant.',
  'erreur.profil_absent': 'Ce compte n’a pas encore d’accès. Demandez au responsable.',
  'erreur.compte_inactif': 'Ce compte est désactivé. Demandez au responsable.',
  'erreur.connexion_refusee': 'E-mail ou mot de passe incorrect.',
  'erreur.import_format_inconnu': 'Fichier non reconnu.',
  'erreur.import_vide': 'Le fichier ne contient aucune donnée.',
  'erreur.inconnue': 'Une erreur inattendue est survenue. Réessayez.',

  // ---- Connexion et premier démarrage (UI-A) ---------------------------------
  'connexion.titre': 'Connexion',
  'connexion.sous_titre': 'Entrez votre e-mail et votre mot de passe.',
  'connexion.email': 'E-mail',
  'connexion.mdp': 'Mot de passe',
  'connexion.en_cours': 'Connexion…',
  'connexion.aide_titre': 'Première utilisation ?',
  'connexion.aide_texte': 'Le responsable crée le premier compte dans la console Firebase, puis les autres comptes depuis Réglages. Mot de passe oublié : demandez au responsable.',
  'premier.titre': 'Bienvenue !',
  'premier.texte_admin': 'Dernière étape : créer les réglages de départ. Les caisses commencent à zéro aujourd’hui. Vous pourrez tout changer ensuite dans Réglages.',
  'premier.texte_equipe': 'L’installation n’est pas encore terminée. Le responsable doit se connecter une première fois.',
  'premier.cree': 'Réglages créés. Bonne journée !',

  // ---- Écran Aujourd'hui (UI-A) ----------------------------------------------
  'accueil.titre': 'Aujourd’hui',
  'accueil.chiffres': 'Les chiffres du jour',
  'accueil.encaisse': 'Reçu aujourd’hui',
  'accueil.encaisse_detail': 'Ce mois : {montant}',
  'accueil.mon_encaisse': 'Mon reçu aujourd’hui',
  'accueil.a_encaisser': 'Reste à recevoir',
  'accueil.a_encaisser_detail': 'À relancer : {n}',
  'accueil.lances': 'Lancés aujourd’hui',
  'accueil.lances_detail': 'En attente : {n}',
  'accueil.pub': 'Comptes pub à payer bientôt',
  'accueil.pub_detail': '80 % du seuil ou plus',
  'accueil.decider': 'À décider',
  'accueil.decider_detail': 'Pour le responsable',
  'accueil.a_decider_titre': 'À décider',
  'accueil.a_faire_titre': 'À faire',
  'accueil.a_faire_vide': 'Rien à faire pour l’instant.',
  'accueil.a_faire_vide_detail': 'Les sponsorings à lancer et à vérifier apparaîtront ici.',
  'accueil.details': 'Détails',
  'accueil.details_mois': 'Reçu ce mois',
  'accueil.details_en_attente': 'Sponsorings en attente',
  'accueil.details_relancer': 'Clients à relancer',
  'accueil.details_pub': 'Comptes pub en alerte',
  'accueil.details_maj': 'Mis à jour à {heure}',
  'accueil.lancer_confirmer': 'Lancer maintenant : {client} — {libelle} ?',
  'accueil.lancer_ok': 'Sponsoring lancé.',
  'accueil.verifier_titre': 'Qui a vérifié ?',
  'accueil.verifier_texte': '{client} — {libelle}, lancé par {executant}.',
  'accueil.verifier_soi': 'Vous vérifiez en votre nom : {membre}.',
  'accueil.verifier_ok': 'Vérification enregistrée.',
  'accueil.cloturer_confirmer': 'Clôturer : {client} — {libelle} ? La campagne est finie.',
  'accueil.cloturer_ok': 'Sponsoring clôturé.',

  // ---- Liste « à faire » (clés produites par core/dashboard.aFaire) ------------
  'afaire.passation': 'Fin de service : faites votre passation',
  'afaire.passation.detail': 'Entre {debut} et {fin}',
  'afaire.lancer': 'À lancer : {client}',
  'afaire.lancer.detail': '{libelle} · attend depuis {attente}',
  'afaire.verifier': 'À vérifier : {client}',
  'afaire.verifier.detail': '{libelle} · lancé par {executant}',
  'afaire.payer_pub': 'Payer le compte pub {compte}',
  'afaire.payer_pub.detail': '{montant} dû · {pct} % du seuil',
  'afaire.relancer': 'Relancer {client}',
  'afaire.relancer.detail': 'Doit {montant}',
  'afaire.relancer.detail_jours': 'Doit {montant} depuis {jours} j',
  'afaire.fin_campagne': 'Campagne bientôt finie : {client}',
  'afaire.fin_campagne.detail': '{libelle} · dernier jour le {date}',
  'afaire.cloturer': 'À clôturer : {client}',
  'afaire.cloturer.detail': '{libelle} · finie le {date}',

  // ---- Cas à décider (clés produites par core/dashboard.casADecider) -----------
  'decider.operation_probleme': 'Problème : {client}',
  'decider.operation_probleme.detail': '{libelle} · {motif}',
  'decider.operation_probleme.avance': 'Le client avait payé : rembourser ou relancer.',
  'decider.reclamation_ouverte': 'Réclamation : {client}',
  'decider.reclamation_ouverte.detail': '{motif}',
  'decider.credit_depasse': 'Crédit dépassé : {client}',
  'decider.credit_depasse.detail': 'Doit {solde} pour un plafond de {plafond}',
  'decider.marge_faible': 'Marge faible : {client}',
  'decider.marge_faible.detail': '{libelle} · {marge} DA par dollar (minimum {min})',
  'decider.ecart_caisse': 'Écart de caisse : {membre}',
  'decider.ecart_caisse.detail': 'Liquide {liquide} · BaridiMob {baridimob}',

  // ---- Durées ----------------------------------------------------------------
  'duree.minutes': '{n} min',
  'duree.heures': '{h} h {m} min',
  'duree.jours': '{n} j',

  // ---- Titres des écrans (les propriétaires peuvent ajouter leurs sous-titres) --
  'ecran.clients': 'Clients',
  'ecran.fiche_client': 'Fiche client',
  'ecran.nouveau_sponsoring': 'Nouveau sponsoring',
  'ecran.argent': 'Argent',
  'ecran.pub': 'Pub',
  'ecran.equipe': 'Équipe',
  'ecran.reglages': 'Réglages',
  // ---- Compléments ----
  'bouton.renouveler': 'Renouveler',
  'afaire.renouveler': 'Campagnes à renouveler : {n}',
  'afaire.renouveler.detail': 'Par exemple {client} : {libelle}',
};
