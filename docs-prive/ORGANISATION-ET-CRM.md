# Hichem Sponsor — Organisation du pôle sponsoring + simplification du CRM

Document de travail — décembre 2026.
Il complète la « Proposition d'organisation interne v1.0 » (équipe, rôles, règles) avec : le plan d'action, la façon de compter les résultats, l'intégration dans le CRM, et la **simplification du CRM**.

> Deux objectifs, dans cet ordre :
> 1. **Mesurer juste** (savoir qui fait quoi) → sans ça, aucune décision sur les personnes n'est fiable.
> 2. **Simplifier** : moins de sections, moins de chiffres. Le dirigeant doit pouvoir tout suivre en quelques minutes par jour.

---

## 1. Le problème de départ

- Le CRM mélange **qui exécute**, **qui enregistre** et **qui vérifie** une opération.
- Wissem enregistre le soir des opérations lancées par le dirigeant (estimé : 40 à 50 % de ses lignes). Les chiffres par personne ne sont donc pas un classement de performance.
- Le CRM a trop de sections et trop de chiffres : le dirigeant n'arrive plus à tout suivre.

---

## 2. Le plan en 5 étapes

### Étape 1 — Séparer les champs dans le CRM (semaine 1)

| Champ | Règle |
|---|---|
| Exécuté par | **Obligatoire, sans valeur par défaut** : Douaa / Ryma / Wissem / Dirigeant |
| Enregistré par | Automatique = utilisateur connecté |
| Vérifié par | Automatique au clic « Vérifier » ; **doit être une autre personne** que l'exécutant |
| Date et heure d'exécution | Moment réel du lancement (différent de la saisie) |
| Statut | En attente / Lancé / Vérifié / Problème / Terminé |
| Motif d'erreur | Liste courte, obligatoire si statut « Problème » |

Pourquoi « Exécuté par » n'a pas de valeur par défaut : avec une valeur par défaut, le soir, tout retomberait sur Wissem et le biais actuel continuerait.
Les anciennes lignes ne sont **pas** reconstituées : les nouveaux champs s'appliquent à partir d'une date de départ.

### Étape 2 — Règles et passation (semaine 1)

- Matrice des responsabilités et 3 niveaux de décision (agit seule / agit puis informe / validation obligatoire) : sections 6 et 8 de la proposition v1.0.
- **Passation écrite à 16h00–16h30** (en attente, à surveiller, cas ouverts), lue par Wissem à 17h.
- Le soir, quand le dirigeant lance une opération, Wissem la saisit avec « Exécuté par = Dirigeant ».
- **Compte rendu de fin de service** de Wissem à 23h (3 lignes : fait / en attente / à signaler).

### Étape 3 — Période de référence (semaines 2 et 3)

Aucun quota. On note seulement ce qui se passe (voir §3). Les objectifs viendront après, selon volume, complexité et horaires.

### Étape 4 — Test des rôles de référente (semaines 2 à 4)

- **Douaa — référente relation client** : cohérence des réponses de jour, nouvelles demandes prises en charge, transmission des commandes, réclamations complexes signalées.
- **Ryma — référente qualité** : opérations en attente, complétude des informations, respect des procédures de lancement, répartition de la charge, liste des anomalies.
- Chacune garde la polyvalence (entraide, remplacement en cas d'absence).
- Chaque semaine : noter les points gérés **sans appeler le dirigeant**.

### Étape 5 — Évaluation et décision (fin de semaine 4)

- Comparer les chiffres mesurés aux observations de départ (initiative, créativité, organisation).
- Confirmer ou ajuster les rôles de référente.
- Décider si un poste de responsable des opérations est vraiment nécessaire (recommandation actuelle : **ne pas recruter tout de suite**).

---

## 3. Comment compter les résultats

### 3.1 Indicateurs (7 maximum)

| Indicateur | Calcul |
|---|---|
| Sponsoring exécutés | Nombre d'opérations par « Exécuté par », par semaine |
| Taux d'erreur | Opérations en « Problème » ÷ opérations vérifiées |
| Délai de lancement | Heure d'exécution − heure de validation de la commande (moyenne + maximum) |
| Vérifications tracées | Opérations avec « Vérifié par » ÷ opérations lancées |
| En attente en fin de service | Dossiers non terminés à 16h30 et à 23h00 |
| Traçabilité complète | Opérations avec tous les champs ÷ total |
| Réclamations | Nombre et délai de résolution (courantes / escaladées) |

Deux mesures pour le dirigeant lui-même :
- nombre d'appels et de validations demandés au dirigeant par semaine ;
- % de cas résolus sans lui.

### 3.2 Correction des anciennes données (estimation)

- Wissem réelle = enregistrées × (1 − part dirigeant), part = 40 à 50 %.
- Dirigeant = Admin + enregistrées Wissem × part dirigeant.

Comparaison par **opérations par jour** (décembre = 16 jours seulement) :

| | Novembre (30 j) | 1–16 déc. (16 j) |
|---|---|---|
| Douaa | 2,2 / jour | 4,3 / jour |
| Ryma | 1,8 / jour | 1,7 / jour |
| Wissem (enregistré) | 8,3 / jour | 6,4 / jour |

Ryma n'a pas « baissé » de 54 à 27 : décembre est incomplet, son rythme est stable. Ces chiffres mesurent le **volume** seulement ; ce n'est pas un classement.

---

## 4. Simplifier tout le CRM

### 4.1 Principe

**Un écran = une question.** Le dirigeant ouvre le CRM et voit tout de suite *ce qui demande une action aujourd'hui*, pas tous les chiffres possibles.

Règles :
1. **5 chiffres maximum** sur l'écran d'accueil.
2. **6 entrées de menu maximum** (au lieu de ~14 + sous-sections).
3. Tout le reste passe en « Détails » (replié par défaut), jamais supprimé.
4. **Gel des nouveaux modules** : tout nouvel écran doit en remplacer un autre.
5. Un chiffre qui n'a déclenché aucune décision pendant 30 jours est masqué.

### 4.2 Menu actuel → menu proposé

Menu actuel relevé dans le CRM : Dashboard, Clients, Transactions, Historique, Nouvelle To-Do, Offres, Dettes/Relances, Frais, Paiements, Achats USD, Comptes Pub, Demandes, Performance Salariés, Paramètres (+ Suivi pub, Studio, sous-onglets de la fiche client, etc.).

| Nouvelle entrée | Contient | Remplace |
|---|---|---|
| **1. Aujourd'hui** | 5 chiffres + liste « à faire » (demandes, relances du jour, cas pour le dirigeant, passation) | Dashboard, Nouvelle To-Do, Demandes |
| **2. Clients** | Liste + fiche (historique, offres, dettes dans la fiche) ; filtres « Dettes », « Studio » | Clients, Historique, Offres, Dettes/Relances |
| **3. Argent** | Encaissements, dépenses, achats USD, caisses | Transactions, Paiements, Frais, Achats USD |
| **4. Pub** | Comptes pub, soldes à payer (alerte 80 %), pixels | Comptes Pub, Suivi pub |
| **5. Équipe** | Passation, compte rendu, les 7 indicateurs (admin) | Performance Salariés + nouveau module |
| **6. Réglages** | Paramètres, sauvegarde, accès | Paramètres |

### 4.3 Écran d'accueil : 5 chiffres (à valider par le dirigeant)

1. **Encaissé** aujourd'hui / ce mois
2. **Reste à encaisser** (dettes) + nombre de clients à relancer
3. **Sponsoring** : lancés aujourd'hui / en attente
4. **Pub** : comptes à 80 % ou plus du seuil de paiement
5. **À décider par le dirigeant** : nombre de cas en attente de validation

Tout autre chiffre existant (bénéfice détaillé, stats par offre, etc.) passe dans « Détails ».

### 4.4 Méthode (sans casser l'existant)

1. **Inventaire d'usage (1 semaine)** : relever quelles sections sont réellement ouvertes. Le menu de premier niveau est déjà relevé ci-dessus ; les sous-sections (Gestion, fiche client, Studio) ne sont pas encore inventoriées.
2. **Regrouper le menu** : changer la navigation seulement (6 entrées), sans toucher aux données ni aux calculs.
3. **Nouvelle page « Aujourd'hui »** avec les 5 chiffres, en gardant l'ancien Dashboard accessible en « Détails ».
4. **Replier** les chiffres secondaires, puis masquer ceux jamais utilisés après 30 jours.
5. **Vérifier** : les chiffres affichés doivent rester identiques à ceux de l'ancien écran (même source, même calcul).

Ordre conseillé : d'abord le menu (étape 2 du §4.4), car c'est le gain le plus rapide et le plus sûr.

---

## 5. Intégration dans le CRM (Sponsor Manager, dépôt `sps-dz/hichem`)

1. **Données** : ajouter les 6 champs de l'étape 1 à l'objet opération de sponsoring.
2. **Formulaire de lancement** : « Exécuté par » en menu obligatoire ; bouton « Vérifier » refusé si l'utilisateur est l'exécutant.
3. **Nouveau module** `assets/js/equipe-kpi.js` (même modèle que `pub-suivi.js` : un fichier + une ligne dans `index.html`) : onglet « Équipe », admin seulement, 7 indicateurs par personne et par semaine, alerte « opérations sans exécutant ».
4. **Stockage** : paramètres dans `globalConfig.ext.equipeKpi` (part dirigeant, date de départ) ; données dans les opérations elles-mêmes → pas de nouvelle collection ni de nouvelle règle Firestore.
5. **Passation / compte rendu** : deux champs texte affichés sur « Aujourd'hui ».
6. **Menu et page « Aujourd'hui »** : voir §4.
7. **Tests** : fichier dans `tests/crm/` (`node --test tests/crm/*.test.mjs`) pour les calculs d'indicateurs.

Points d'attention :
- Le dépôt du CRM est lisible en lecture seule depuis cette session ; pour y écrire le code, il faut un accès en écriture (application GitHub Claude, ou ajout du dépôt en mode « push »).
- Rien n'a encore été testé dans un navigateur.

---

## 6. Calendrier récapitulatif

| Semaine | Organisation | CRM |
|---|---|---|
| 1 | Rôles provisoires, règles, passation | Champs séparés ; menu à 6 entrées |
| 2 | Test des référentes | Page « Aujourd'hui » (5 chiffres) |
| 3 | Mesure | Onglet « Équipe » ; repli des chiffres secondaires |
| 4 | Évaluation, décision sur les rôles | Masquer les chiffres jamais utilisés ; bilan |

## 7. Décisions à prendre par le dirigeant

- [ ] Valider les 5 chiffres de l'écran d'accueil (§4.3).
- [ ] Valider le menu à 6 entrées (§4.2).
- [ ] Date de départ des nouveaux champs.
- [ ] Autoriser l'écriture sur `sps-dz/hichem` pour commencer l'implémentation.
