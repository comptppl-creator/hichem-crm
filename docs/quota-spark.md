# Quota Firestore (plan gratuit Spark) : mesure et risque

Quota par jour : **50 000 lectures**, 20 000 écritures, 20 000 suppressions.

## Mesure

Émulateur, navigateur réel, données **fictives** : 8 530 documents (1 500 clients, 3 000 sponsorings, 2 500 encaissements,
600 dépenses…). Un relais placé devant l'émulateur compte les documents envoyés à l'application.

| Écran (lu en entier) | Lectures | Ce qui pèse |
|---|---|---|
| Accueil (avant) | 1 900 à 2 100 | toute la base clients |
| Accueil (après) | **820** | débiteurs et avances seulement, encaissements du mois, sponsorings actifs |
| Nouveau sponsoring, Argent › Reçus | 1 500 à 1 850 | toute la base clients (liste de choix) |
| Alertes | 2 630 | clients + 60 jours de sponsorings |
| Argent (admin), caisses, résultat | 1 500 à 3 900 | tout depuis le départ des caisses |
| Liste clients, fiche client, Pub, Équipe, journée, planning | 2 à 30 | déjà bornés |

Les écritures ne posent pas de problème : quelques documents par saisie, loin des 20 000 (estimation, non mesurée).

## Journée type (4 employés + 1 admin)

Firestore ne refacture que les changements quand un écran est relu **dans les 30 minutes** (le SDK envoie bien son
jeton de reprise ; l'émulateur, lui, renvoie tout : cette règle vient de la documentation de facturation, elle n'est pas
mesurée ici). Ce qui compte est donc le nombre d'**ouvertures « à froid »** (application reprise après plus de 30 min).

Hypothèse par ouverture à froid : employé = accueil + un nouveau sponsoring ; admin = accueil + Argent.

| Ouvertures à froid par personne et par jour | Avant | Après |
|---|---|---|
| 2 | ≈ 39 000 | ≈ 26 000 |
| 4 | ≈ 78 000 | ≈ 53 000 |
| 6 | ≈ 116 000 | ≈ 79 000 |

**Oui, le quota gratuit peut être dépassé.** La marge passe d'environ 2 à 3 à un peu moins de 4 ouvertures à froid par
personne et par jour, avec cette taille de base. Au dépassement, Firestore refuse les lectures jusqu'à la remise à zéro
quotidienne (minuit, heure du Pacifique).

## Ce qui reste (décisions, rien n'est fait)

1. **Caisses** : le solde relit tout depuis le « nouveau départ ». Environ 1 500 lectures à 40 jours, plus de 10 000 au
   bout d'un an. C'est le premier risque à moyen terme ; y remédier touche un calcul d'argent.
2. **Listes de choix de client** (nouveau sponsoring, reçu, alertes) : chercher au fur et à mesure de la frappe au lieu de
   tout charger. Change le comportement de l'écran.
3. **Sauvegarde** : chaque export lit toute la base ; en faire au plus une par jour.
4. Surveiller la courbe réelle dans la console Firebase (Firestore › Utilisation) la première semaine.

## Réductions du 24/12 (chiffres affichés inchangés)

Vérifié au navigateur : le **nombre de lectures lancées**. Les totaux en documents sont calculés sur la mesure ci-dessus
(1 500 clients, caisses ≈ 1 500 documents à 40 jours), pas re-mesurés.

| Cas | Avant | Après |
|---|---|---|
| Accueil du dirigeant quand un comptage de caisse existe | caisses lues 2 fois (≈ 3 800) | 1 fois (≈ 2 300) |
| Argent › Reçus, sans toucher le champ « Client » | 1 500 clients lus | 0 client lu (lus au premier toucher du champ) |

Aussi : le tri « par solde » de la liste Clients range un client fusionné selon son solde additionné (quelques fiches lues en plus).
Reste : le solde des caisses relit toujours tout depuis le départ.
