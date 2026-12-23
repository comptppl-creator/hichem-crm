# Hichem CRM — le CRM simple

Un CRM qui contrôle tout, avec **6 entrées de menu** seulement :

1. **Aujourd'hui** : 5 chiffres + la liste « à faire »
2. **Clients** : liste, fiche (historique, offres, dettes), filtres Dettes et Studio
3. **Argent** : reçu, dépensé, dollars, caisses, résultat
4. **Pub** : comptes pub, soldes à payer, alerte à 80 %, pixels
5. **Équipe** : passation, compte rendu, indicateurs, performance, paie, primes
6. **Réglages** : taux, utilisateurs, sauvegarde, import de l'ancien CRM

Site statique (aucune étape de build), base de données **Firestore** (projet `new-crm-2027`), connexion par e-mail et mot de passe.

## État du projet
- [x] Dépôt, configuration Firebase, outils de test (firebase-tools 13, émulateur)
- [x] Inventaire de l'ancien CRM
- [x] Architecture (`docs/ARCHITECTURE.md`) + règles Firestore
- [x] Logique métier (dettes, caisses, dépenses, achats USD, comptes pub, sponsoring, paie, primes, accueil) + tests unitaires
- [x] Section RH (Équipe › RH, admin) : dossiers, congés, alertes
- [x] Couche Firestore + tests sur émulateur
- [x] Règles de sécurité + tests de règles (autorisé ET refusé) + revue de failles
- [x] Import de l'ancien CRM (module, tests unitaires, test sur émulateur, script de contrôle)
- [x] Interface : accueil, Clients, Argent, Pub, Équipe, Réglages
- [x] Tests navigateur (Chromium, émulateurs) par écran
- [x] Intégration finale, revue indépendante de code et de sécurité (défauts corrigés)
- [x] Passation : « Signaler un problème » (client ou compte) suivi et réglé dans Réclamations (⚠ `firestore.rules` modifié : à republier)
- [x] Primes ÉVALUÉES (Équipe › Évaluation des primes) : note sur 100, 4 paliers, plafond 15 % du bénéfice réel, validation figée, historique (⚠ `firestore.rules` modifié : à republier)
- [x] Sponsor OUVERT (budget $ par jour, sans date de fin) : Nouveau sponsoring › Ouvert, écran du sponsor, jours à confirmer, clôture automatique (D20) (⚠ `firestore.rules` modifié : à republier ; `firestore.indexes.json` inchangé)
- [x] Suivi des paiements et des frais (Argent › « Qui me doit ? » / « Suivi des frais ») : lecture seule, listes de 7, filtres, totaux sur l'ensemble
- [x] Clients › Historique des sponsors (pages numérotées, filtres, totaux, lecture seule)
- [x] Clients rentables (Clients › « Clients rentables », admin) : classement par bénéfice réel, pages numérotées, filtres, ventes à marge faible (aucun changement de règles ni d'index)
- [x] Alertes et suivi (Aujourd'hui › Alertes et suivi) : alertes automatiques, notes de l'équipe, compte « assistant » limité aux alertes (⚠ `firestore.rules` modifié : à republier)
- [x] Réglages complétés : infos légales, paiements (CCP/BaridiMob/RedotPay), messages de relance, seuils d'alerte (accueil en 5 groupes courts ; rules inchangées)
- [x] Studio (Clients › Studio) : rendez-vous sans chevauchement, shooting produits, versements = encaissements, alerte « À faire » (⚠ `firestore.rules` modifié : à republier)
- [x] Pont du site de réservation du studio, phase 1 (Réglages › Site de réservation, Clients › Studio) : lecture seule du site (2e app Firebase configurée par l'admin), lignes « SITE » et conflits de créneaux, acompte en caisse puis dette, « Encaisser le reste », alertes calculées (⚠ `firestore.rules` : une ligne `siteOrderId` ; CSP : `frame-src *.firebaseapp.com` ; aucun index)
- [x] Champ « Client » unique (taper et choisir dans la même zone, 7 noms puis « Voir plus » dans le menu) ; Argent : chaque compte équipe ne voit que ce qu'il a encaissé (« Mon encaissé », D21 ; `firestore.rules` et `firestore.indexes.json` inchangés, masquage d'écran)
- [x] Pagination à curseur (lot 15) : listes à pages numérotées, la page suivante n'est LUE que quand on l'ouvre (fiche client, Clients, Historique, Argent › Reçu, À vérifier ; totaux par `count()`/`sum()`) (⚠ `firestore.indexes.json` modifié : à republier ; `firestore.rules` inchangé)
- [x] Fiche client en sections (lot 16) : 3 chiffres en tête (dépensé chez nous, sponsors créés, réclamations, calculés par le serveur), onglets Résumé / Sponsors / Paiements / Réclamations lus à l'ouverture, mêmes chiffres sur chaque ligne de la liste Clients (⚠ `firestore.indexes.json` modifié : à republier ; `firestore.rules` inchangé)
- [x] Carte résultat (lot 22, style Meta Ads Manager) : état de fin en couleur, 3 chiffres, bandeau d'alerte, carte entière cliquable — fiche › Sponsors, Historique des sponsors, sponsors ouverts
- [x] Contrôle interne déterministe (lot 17, sans IA) : à l'ouverture des Alertes l'admin voit les anomalies des 30 derniers jours (filtre « Contrôle », certain / à vérifier / inhabituel), sans rien modifier (⚠ `firestore.rules` modifié : à republier ; `firestore.indexes.json` inchangé)
- [x] Supervision admin (lot 21, Alertes › Supervision) : santé des alertes, fraîcheur de l'assistant (seuil 6 h réglable), dernier contrôle interne, matrice des rôles (⚠ `firestore.rules` modifié : à republier ; `firestore.indexes.json` inchangé)
- [x] Observations pub (lot 18, mode observation) : l'assistant écrit à 9 h, 11 h et 13 h ce qu'il lit sur Meta / TikTok ; « Dernière observation » sur l'écran du sponsor ouvert (fraîcheur, budget plateforme, dépensé, résultats, écart avec le CRM ou « Non comparable »), historique 7 par 7, alerte « Annonce refusée / Compte désactivé » (⚠ `firestore.rules` et `firestore.indexes.json` modifiés : à republier)
- [x] Portail « Tracking client » (lot 19) : fiche client › « Suivi client » crée un lien secret (128 bits) vers `tracking.html` ; le client, sans compte, voit ses sponsors actifs (cartes résultat, alerte de fin, fr/ar, DZD/USD), jamais sa dette ni nos notes ; mise à jour à l'ouverture de la fiche ou au clic, révocation et renouvellement par l'admin (⚠ `firestore.rules` modifié : à republier ; `firestore.indexes.json` inchangé)
- [x] Demande d'actualisation client (lot 20) : fiche client › « Suivi client » › « Demander une actualisation » (1 par client et par jour, état en badge, bouton désactivé avec message si déjà demandée) ; l'assistant fait avancer l'état, personne ne supprime, la projection tracking n'est jamais effacée ; aucune requête Meta/TikTok (⚠ `firestore.rules` modifié : à republier ; `firestore.indexes.json` inchangé)
- [x] Confirmer le lien de la campagne (lot 23, D26) : bouton dans « Nouveau sponsoring » et dans le détail d'un sponsoring ; proposition par nom/alias du client « à confirmer », choix de plusieurs campagnes d'un compte pub partagé, « Passer » sans blocage ; liste des campagnes déposée par l'assistant (`campagnesPub`, lecture seule dans le CRM, aucun appel Meta/TikTok) ; alias de campagnes sur la fiche client (⚠ `firestore.rules` modifié : à republier ; `firestore.indexes.json` inchangé)
- [x] Saisie par l'assistant « à valider » (lot 24, D27) : l'assistant propose des frais, paiements, nouveaux sponsors et lignes de paie (création seule, anti-doublon, plafond 200) ; rien ne compte avant **Alertes › À valider** (Valider = vraie écriture tracée, Refuser = motif, jamais de suppression) ; journal d'audit ; congés lus ; paie vue seulement par une projection envoyée par l'admin (Paie › « Envoyer à l'assistant ») ; désactiver le compte dans Réglages › Utilisateurs coupe tout (⚠ `firestore.rules` modifié : à republier ; `firestore.indexes.json` inchangé)
- [x] L'assistant lit tout le CRM (lot 29, D31, décision du dirigeant « Tout lire ») : le compte `assistant` actif lit toutes les collections (clients, argent, paie, RH, primes, réglages, journal, liens de suivi…) ; son écriture est inchangée (propositions « à valider », alertes, observations pub, campagnes, état des demandes) ; jamais de modification ni de suppression ailleurs ; l'équipe ne gagne aucun droit ; compte désactivé = plus aucun droit. ⚠ Risque assumé : compte assistant compromis = tout lisible (téléphones, paie, RH, liens secrets de suivi) → mot de passe fort, désactivation immédiate dans Réglages › Utilisateurs (⚠ `firestore.rules` modifié : à republier ; `firestore.indexes.json` inchangé)
- [x] Mot de passe oublié (lot 11bis, D37) : lien « Mot de passe oublié ? » sur la connexion (e-mail Firebase gratuit, message toujours neutre « si ce compte existe… », anti-clics 30 s) ; Réglages › Utilisateurs : bouton « Envoyer un lien de réinitialisation » par compte (l'admin ne voit jamais de mot de passe) ; avertissement « e-mail réel » à la création ; aide console Firebase si l'accès à l'e-mail est perdu (⚠ rien à republier : règles, index et CSP inchangés ; envoi réel à tester sur un vrai compte)
- [x] Fiche client : pages, pixel, site web, plateformes voulues (D38) : section pliable « Pages et plateformes » (jusqu'à 20 pages Facebook / Instagram / TikTok par client — le nom de la page peut différer de celui du client —, une principale par plateforme, lien https seulement, retirer = enlever la ligne après confirmation, jamais le client ; pixel, site web, plateformes voulues ; tout est facultatif) modifiable par l'équipe et l'admin ; l'assistante peut **proposer** une page (type `client_pages`, « à valider ») : validation par l'admin ligne par ligne ou **en lot** (« Valider les n pages », lignes bloquées expliquées) (⚠ `firestore.rules` modifié : à republier ; `firestore.indexes.json` inchangé)
- [x] Relance WhatsApp en 1 clic (lot 26, D28) : bouton « Relancer sur WhatsApp » (fiche client, liste des dettes) ; le message (nom, montant en DA, date) est affiché et modifiable, WhatsApp ne s'ouvre qu'au clic, aucun envoi automatique ni appel externe ; 4 modèles fr/ar (rappel, fin de sponsor, bienvenue, renouvellement) modifiables par l'admin dans Réglages › Modèles WhatsApp ; bouton désactivé sans numéro valide ; seul le rappel note « dernière relance » (`firestore.rules` et `firestore.indexes.json` inchangés)
- [x] Saisie d'un sponsor en 3 clics (lot 25, D29) : dans « Nouveau sponsoring », choisir un client existant pré-remplit offre, prix, budget, durée, plateforme et compte pub d'après son dernier sponsor (badge « Repris du dernier sponsor », ce que vous avez déjà saisi n'est jamais écrasé, une seule lecture, aucune écriture) ; à la création d'un client, les noms proches (« darkom meuble » ↔ « Darkoum Meuble ») sont proposés avec « C'est lui », sans jamais empêcher de créer (`firestore.rules` et `firestore.indexes.json` inchangés)
- [x] Saisie rapide par phrase (lot 30, D32) : dans « Nouveau sponsoring », tapez ou dites « 3amo 5000 14 5 jours » (micro du navigateur si disponible, fr ou arabe) : le CRM comprend, en local et sans IA externe, le client (fautes et darija 3/7/9/5 tolérés), le prix en DA, le budget $ total, la durée, la plateforme et l'offre ; il pré-remplit et affiche « J'ai compris… » ; si c'est ambigu il propose des choix à toucher et ne devine jamais ; il n'enregistre jamais seul et n'écrase pas ce que vous avez saisi (`firestore.rules` et `firestore.indexes.json` inchangés)
- [x] Anti-fautes de frappe (lot 28, D33) : le budget d'un sponsoring est un **TOTAL en dollars** (pas par jour) ; « Nouveau sponsoring » affiche en direct « 14 $ ÷ 5 jours = 2,80 $/jour » et avertit, sans jamais bloquer, si le prix / budget / durée ne correspond à aucune offre du catalogue (Clients › Offres), si le budget ressemble à un montant par jour (70 au lieu de 14) ou si la pub est incohérente avec le prix au taux du CRM ; « Corriger » applique l'offre la plus proche, « C'est voulu » masque l'avertissement ; le contrôle interne signale le même écart a posteriori (`firestore.rules` et `firestore.indexes.json` inchangés)
- [x] Envoyer les résultats (lot 31, D34) : sur un sponsoring (fiche client › toucher la carte) ou un sponsor ouvert, « Envoyer les résultats » ouvre la fenêtre WhatsApp avec une phrase simple (« votre campagne a généré 12 messages (couverture 3 400) et se termine le … ») tirée de la dernière observation pub, en français ou en arabe, modifiable avant l'ouverture ; **jamais de dollars, de budget ni de marge dans le texte du client** ; rien n'est envoyé automatiquement ; bouton désactivé sans téléphone valide ; modèle facultatif dans Réglages › Modèles WhatsApp (`firestore.rules` et `firestore.indexes.json` inchangés)
- [x] Achats USD par propositions + Résultat encaissé / avec dettes (lot 35, D35) : l'assistante propose des achats de dollars (date, dollars, total payé en DA, plateforme, référence) ; rien ne compte avant **Alertes › À valider** (ligne par ligne ou **en lot**, choix de la caisse payeuse) ; chaque validation crée un achat dans la section Dollars existante (taux = total ÷ dollars, total payé exact) ; une date avant le dernier comptage des caisses est dite clairement et jamais contournée, une référence déjà enregistrée est refusée ; Argent › Résultat montre côte à côte **« Bénéfice encaissé »** (argent réellement reçu − dollars − dépenses) et **« Bénéfice avec dettes »** (+ ce que les clients doivent à la fin du mois), le résultat net existant ne change pas (⚠ `firestore.rules` modifié : à republier ; `firestore.indexes.json` inchangé)
- [x] Rappel du vendredi 20h (lot 36, D36) : chaque vendredi dès 20:00 (heure d'Alger), jusqu'à dimanche, une fenêtre bloquante rappelle à l'admin d'envoyer les achats USDT de la semaine à l'assistante (« Fait, envoyé », « Reporter à demain » qui revient le lendemain à 00:00, « Ouvrir la discussion avec l'assistante » si le lien https est saisi dans Réglages › Clients › Discussion avec l'assistante) ; les employés ont une simple fenêtre fermable une fois par jour, sans lien. Calculé à l'ouverture, mémorisé dans les réglages existants (aucune règle changée, rien à republier)
- [x] « Mon tableau du jour » (lot 27, D30) : sur Aujourd'hui, par employé — sponsors qui se terminent (≤ 2 jours), clients à relancer (bouton WhatsApp), liens de campagne à confirmer, rappels qui le concernent ; chaque ligne mène à la fiche, 7 lignes puis « Voir plus », calculé à l'ouverture, un employé ne voit que ses sponsors, l'admin voit toute l'équipe, aucune donnée de paie/RH (`firestore.rules` et `firestore.indexes.json` inchangés)
- [x] Fin de journée (D41) : bouton « Terminer ma journée » sous Mon tableau du jour — chaque tâche « Fait » ou « Reporté à demain » (raison ≤ 140), le reste « non traité », rien de bloquant ; une tâche reportée revient le lendemain avec le badge « Reportée hier » ; l'admin voit sur Aujourd'hui une ligne par personne (« Douaa : 6 faits, 2 reportés, 1 non traité ») avec détail au toucher, 7 derniers jours ; nouvelle collection `bilansJour` (**`firestore.rules` à republier**, index inchangés)
- [x] **Pagination numérotée partout** (D42, §35) : « ‹ 1 2 3 … 12 › » à la place de tout « Voir plus » ; 5 lignes par page sur téléphone (≤ 640 px), 8 sinon ; page courante marquée, précédent/suivant, compteur « 9–16 sur 94 », clavier + lecteur d'écran, arabe (RTL) ; la page est gardée après une action sur une ligne, et revient à 1 quand un filtre change (`firestore.rules` et `firestore.indexes.json` inchangés)
- [x] Relances tracées + retour après 48 h (D43, §36) : « Relancer sur WhatsApp » (paiement) et « Envoyer les résultats » écrivent une trace (qui, quand, client, reste dû en DA) sans jamais bloquer WhatsApp ; onglet « Relances » dans la fiche client (pages numérotées) ; 48 h après une relance de paiement sans encaissement (ou à la date promise) le client revient dans « Mon tableau du jour » de celui qui a relancé avec le badge « Relancé il y a 2 jours, pas de réponse » ; bouton « Marquer l'issue » (a répondu / a promis le JJ/MM / pas de réponse, une seule fois, note ≤ 140) ; « résolue » = calcul à l'ouverture, aucune écriture automatique ; nouvelle collection `relances` (**`firestore.rules` changé, publié automatiquement après test:rules sur push main**, index inchangés)
- [x] **Nom de la campagne + colonne « Compte pub »** (D44, §37) : champ facultatif `campagne` (≤ 120) sur les sponsors à date fixe et les sponsors ouverts, saisi à la création et modifiable à tout moment (même terminé ou clôturé, admin et équipe, sans toucher aucun montant ni statut) ; les listes (Historique, fiche client, Ouverts) montrent « Compte pub : nom / Organique / Inconnu » à la place du type Ouvert / Fermé (qui reste dans le détail) ; la recherche trouve « 3amo plastique » ; la proposition assistante `sponsor` accepte `campagne` ; comptes pub lus une seule fois par écran (**`firestore.rules` changé, publié automatiquement après test:rules sur push main**, index inchangés)
- [x] **Suivi par page** (D45, §38) : fiche client › onglet « Par page » (mois, puces, dépensé en DA + USD réels, payé, reste dû par page, vue interne uniquement) ; `pageId` facultatif sur les sponsors (obligatoire dès 2 pages, automatique avec 1), les encaissements (affectation facultative, sinon répartis en lecture seule) et la proposition assistante `sponsor` ; « Rattacher à une page » un par un pour l'ancien historique ; filtre « Page » dans fiche › Sponsors et Paiements (**`firestore.rules` changé, publié automatiquement après test:rules sur push main**, index inchangés)
- [x] **Suite du suivi par page** (D47, §40) : champ « Client » + filtre « Page » dans l'Historique et Clients › Ouverts (filtre proposé seulement une fois le client choisi) ; clé de page = plateforme + identifiant (`plateforme:pageId`, anciens identifiants compris, ambigus « à rattacher ») ; retirer une page = l'**archiver** (jamais supprimer, « Réactiver » possible, historique gardé) ; recherche d'Historique sans plafond de 500 (par client : tout l'historique du client ; sans client : lots de 500 + « Chercher plus loin ») (**`firestore.rules` changé : `pageId` ≤ 80, publié automatiquement après test:rules sur push main**, index inchangés)
- [ ] Rapport final

## Périmètre
Les « demandes de sponsoring en ligne » (espace client public) de l'ancien CRM ne sont volontairement **pas** reprises.

## Mise en route (gestes à faire une seule fois)

### 1. Publier les règles de sécurité Firestore (5 lignes)
1. Ouvrir la [console Firebase](https://console.firebase.google.com) → projet `new-crm-2027` → **Firestore Database** → onglet **Règles**.
2. Effacer le contenu et coller tout le fichier `firestore.rules` de ce dépôt.
3. Cliquer **Publier**.
4. Onglet **Index** : créer les index de `firestore.indexes.json` (ou, avec l'outil en ligne de commande : `npx firebase deploy --only firestore:rules,firestore:indexes --project new-crm-2027`).
5. Vérifier : sans connexion, l'application ne doit rien afficher.

### 2. Créer le premier administrateur
Aucune règle ne permet de devenir admin sans l'être déjà : le premier compte se crée dans la console (détails : `docs/ARCHITECTURE.md` §4.3).
1. Console → **Authentication** → *Ajouter un utilisateur* (e-mail + mot de passe) ; copier l'**UID**.
2. Console → **Firestore** → collection `users` → document dont l'identifiant est cet UID : `nom`, `email`, `role` = `admin`, `membre` = `dirigeant`, `actif` = `true`, `langue` = `fr`.
3. Ouvrir l'application, se connecter, puis **Créer les réglages** au premier passage. Les autres comptes se créent ensuite dans Réglages → Utilisateurs.

### 3. Mettre le site en ligne (GitHub Pages)
Dépôt → **Settings** → **Pages** → *Deploy from a branch* → branche `main`, dossier `/ (root)`. Le site est alors servi à l'adresse affichée par GitHub. Dans la console Firebase → Authentication → Paramètres → **Domaines autorisés**, ajouter ce domaine (`<compte>.github.io`).
Tous les chemins du site sont relatifs : aucune autre configuration.

### 4. Reprendre les anciennes données
1. Dans l'**ancien** CRM : télécharger la sauvegarde (fichier `sponsor_hichem_backup_….json`).
2. Dans le nouveau CRM : **Réglages → Importer mes anciennes données**, choisir le fichier.
3. Lire l'**aperçu** (comptes par collection, avertissements, écarts de dette), puis confirmer. Les relances de l'import ne créent pas de doublons.
4. Optionnel, pour comparer ancien et nouveau calcul sans rien écrire :
   `node tools/controle-import.mjs chemin/vers/sauvegarde.json`
   (code de sortie 0 = les dettes concordent, 2 = écart de dette). Réglages → Contrôle répare les soldes clients si besoin.
5. **Studio** (rendez-vous, shootings, réglages) : repris par le même import, **sans rien écraser** (§41 de `docs/ARCHITECTURE.md`). Choisir le *départ comptable* (défaut 2027-01-01 : avant = historique sans effet sur les caisses). L'aperçu donne, par catégorie, lus / créés / ignorés / conflits / refusés et l'argent ancien / nouveau. Options CLI : `--depuis AAAA-MM-JJ`, `--dette-studio`, `--existant f.json`, `--rapport r.txt`. Les tarifs, services et jours fermés du site ne sont pas dans la sauvegarde.

## Pour les développeurs

```
npm install
npm test             # tests unitaires (logique pure)
npm run test:rules   # règles Firestore sur l'émulateur
npm run test:e2e     # navigateur + base sur émulateurs
npm run test:all
```
Les tests d'émulateur utilisent le projet factice `demo-crm` : aucune donnée réelle n'est touchée. Aller dans `docs/ARCHITECTURE.md` pour le schéma, les contrats de modules et les décisions.

Arborescence : `src/core` (logique pure), `src/data` (Firestore), `src/import` (ancien CRM), `src/ui` (écrans), `src/i18n` (français, arabe partiel).
