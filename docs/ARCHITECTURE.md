# Architecture du CRM Hichem Sponsor

Ce document est le **contrat** commun à tous les développeurs. Il fixe l'arborescence, le schéma Firestore, la sécurité, les règles de calcul et la signature exacte de chaque fonction partagée. Le code doit le respecter à la lettre. Toute divergence se corrige ici d'abord : on modifie ce document, puis le code.

Fichiers liés : `firestore.rules`, `firestore.indexes.json`, `firebase.json`, `config/firebase-config.js`.

---

## 0. Principes

1. **Six entrées de menu**, pas une de plus : Aujourd'hui, Clients, Argent, Pub, Équipe, Réglages.
2. **Lisible par tous** : gros boutons (48 px de haut minimum), une action principale par écran, textes courts, aucun jargon (« Reçu » et non « Encaissement créditeur »), d'abord pensé pour mobile (largeur 360 px), en français, avec l'arabe en option via `src/i18n`.
3. **Pas d'étape de build** : modules ES natifs servis tels quels par GitHub Pages. Le SDK Firebase v10.14.1 est importé depuis `https://www.gstatic.com/firebasejs/10.14.1/…`, et **uniquement** dans `src/data/sdk.js`.
4. **Logique pure séparée** : `src/core` ne touche ni au DOM, ni à Firebase, ni à l'horloge (`Date.now()` interdit : l'heure est passée en paramètre). On le teste sous Node avec `node --test`.
5. **Une seule source de vérité par chiffre** : chaque chiffre affiché sort d'une fonction de `src/core`. Le seul chiffre stocké en cache est `clients.soldeDzd` (§6.1), et il est vérifiable.
6. **Montants entiers** partout (§2.1).

---

## 1. Arborescence

```
/
├── index.html                  Page unique (coquille + <script type="module" src="src/ui/app.js">)
├── assets/
│   ├── app.css                 Styles (variables CSS, gros boutons, RTL)
│   └── icones/                 (réservé) les icônes de l'interface sont des tracés SVG statiques dans `ui/composants.js` (`ICONES`, `icone(nom)`)
├── config/
│   └── firebase-config.js      Config web Firebase (existe déjà, ne pas modifier)
├── src/
│   ├── core/                   LOGIQUE PURE — aucun import hors de src/core
│   │   ├── constants.js        Listes fermées (exécutants, statuts, caisses, catégories) + réglages par défaut
│   │   ├── erreurs.js          Classe ErreurMetier + liste des codes
│   │   ├── money.js            Arrondis, conversions DZD ↔ USD, saisie et affichage des montants
│   │   ├── dates.js            Jours/mois/heures à Alger (UTC+1 fixe)
│   │   ├── text.js             Normalisation, clé téléphone, WhatsApp, gabarits
│   │   ├── ids.js              Génération d'identifiants
│   │   ├── validation.js       Validation structurelle des saisies
│   │   ├── debts.js            Soldes clients, dettes, relances, historique client
│   │   ├── etat-fin.js         État de fin de la carte résultat, chiffres d'un client (§16, §17)
│   │   ├── ledger.js           Caisses : mouvements, soldes, livre, comptage
│   │   ├── expenses.js         Dépenses, catégories, charges fixes
│   │   ├── resultat.js         Chiffre d'affaires, coût, résultat d'une période
│   │   ├── usd-purchases.js    Achats USD, taux actuel, taux moyen, contrôle de taux
│   │   ├── ad-accounts.js      Comptes pub : seuil, alerte 80 %, pixels
│   │   ├── operations.js       Sponsoring : création, transitions, campagnes, doublons, indicateurs
│   │   ├── services.js         Fin de service et passation 16h-16h30
│   │   ├── payroll.js          Fiche de paie mensuelle, avances, absences
│   │   ├── bonuses.js          Tâches et primes (mode Équipe ou classique)
│   │   ├── evaluation-primes.js Primes ÉVALUÉES : score /100, 4 paliers, plafond 15 % du bénéfice, historique (§7.20)
│   │   ├── dashboard.js        Les 5 chiffres de l'accueil, cas à décider, liste « à faire »
│   │   ├── csv.js              Exports CSV pour Excel (BOM, « ; », protection contre les formules)
│   │   └── documents.js        Numéro, données de reçu / facture et relevé client imprimables
│   ├── data/                   COUCHE FIRESTORE — seule à importer le SDK
│   │   ├── sdk.js              Ré-export des fonctions du SDK (gstatic 10.14.1)
│   │   ├── firebase.js         Initialisation app/auth/db, émulateurs
│   │   ├── session.js          Connexion, profil, rôle
│   │   ├── repo.js             Dépôt générique par collection
│   │   ├── reglages.js         Lecture/écriture de settings/general
│   │   ├── metier.js           Écritures métier transactionnelles (+ journal)
│   │   ├── chargements.js      Requêtes de lecture prêtes à l'emploi pour chaque écran
│   │   ├── utilisateurs.js     Création de comptes, rôles
│   │   └── sauvegarde.js       Export JSON complet
│   ├── import/                 IMPORT DE L'ANCIEN CRM (pur sauf ecrire.js)
│   │   ├── detecter.js         Détection des formats A-F (et N = notre sauvegarde)
│   │   ├── nettoyer.js         Exclusions, dédoublonnage, normalisation des champs
│   │   ├── ancien-calcul.js    Recalcul des caisses selon les règles de l'ancien CRM
│   │   ├── convertir.js        Ancien schéma → nouveau schéma + rapport
│   │   ├── index.js            preparerImport() : enchaîne les 4 étapes ci-dessus
│   │   └── ecrire.js           Écriture par lots dans Firestore (utilise src/data)
│   ├── i18n/
│   │   ├── index.js            t(), langue courante, sens d'écriture
│   │   ├── fr.js, ar.js        Dictionnaires de base (commun, menu, erreurs, accueil, connexion)
│   │   ├── fr.clients.js, fr.argent.js, fr.pub.js, fr.equipe.js, fr.reglages.js   Un dictionnaire français par écran (référence, complet)
│   │   └── ar.clients.js, ar.argent.js, ar.pub.js, ar.equipe.js, ar.reglages.js   Leurs équivalents arabes (mêmes clés : vérifié par `tests/unit/i18n.test.js`)
│   └── ui/
│       ├── app.js              Démarrage, session, routeur (#/…), menu des 6 entrées
│       ├── composants.js       Briques d'affichage (bouton, carte, chiffre, liste, formulaire, toast, modale)
│       ├── connexion.js        Écran de connexion
│       ├── aujourdhui.js       1 Aujourd'hui
│       ├── clients.js          2 Clients (liste + filtres)
│       ├── client-fiche.js     2 Fiche client
│       ├── clients-commun.js   Briques partagées par la liste et la fiche client (formulaire client, libellés, lignes)
│       ├── documents.js        Reçu / facture et relevé imprimables (écran plein page, @media print)
│       ├── clients-offres.js   Catalogue d'offres (liste, ajout, modification, désactivation) ouvert depuis Clients
│       ├── operation-form.js   Formulaire « Nouveau sponsoring » (ouvert depuis Aujourd'hui et la fiche client)
│       ├── argent.js           3 Argent
│       ├── pub.js              4 Pub
│       ├── equipe.js           5 Équipe
│       ├── equipe-evaluation.js 5 Équipe › Évaluation des primes (admin, §7.20)
│       └── reglages.js         6 Réglages (dont import)
├── tests/
│   ├── unit/                   node --test : un fichier *.test.js par module de src/core et src/import
│   ├── rules/                  node --test sur l'émulateur Firestore (@firebase/rules-unit-testing)
│   ├── e2e/*.test.mjs          Scénarios de bout en bout (émulateurs firestore + auth, navigateur Playwright pour les écrans)
│   ├── e2e/lancer.mjs          Lance tous les e2e un par un (`node --test --test-concurrency=1`)
│   └── fixtures/               Sauvegardes d'ancien CRM SYNTHÉTIQUES (formats A, B, E, F, N + fichiers corrompus)
├── firestore.rules
├── firestore.indexes.json
├── firebase.json
└── docs/ARCHITECTURE.md
```

**Sens des dépendances** (interdit dans l'autre sens) :
`ui → data → core`, `ui → core`, `ui → i18n`, `import → core`, `import/ecrire.js → data`.
`core` n'importe que `core`. `i18n` n'importe rien.

Chaque fichier JS est un module ES (`export function …`). On n'utilise jamais d'`export default`, sauf pour les dictionnaires i18n.

---

## 2. Conventions

### 2.1 Montants : entiers, toujours

| Grandeur | Unité stockée | Type | Pourquoi |
|---|---|---|---|
| Dinars | **dinar entier** (`…Dzd`) | entier JS (`Number.isSafeInteger`) | Le centime de dinar n'existe pas en pratique (pièces de 5 et 10 DA) et l'ancien CRM saisissait déjà des dinars entiers. Les entiers suppriment les erreurs d'arrondi des flottants (0,1 + 0,2), et Firestore les stocke en `integerValue`, ce que les règles vérifient avec `is int`. |
| Dollars / USDT | **centime de dollar** (`…UsdCents`, `usdCents`) | entier | Les montants en dollars ont des centimes (reçu Meta 10,06 $). Deux décimales suffisent pour l'USDT tel qu'il est utilisé ici. |
| Taux | **DZD pour 1 USD** (`taux`, `tauxAchat`, `tauxUsdt`) | nombre > 0, **2 décimales au plus** | Un taux n'est pas un montant. On ne l'arrondit pas en entier (252,5 existe). Il ne sert que dans une multiplication suivie d'un arrondi unique. |
| Ratios | nombre (0,85) | nombre | Seuil pub, pourcentages. |

Règles d'arrondi (module `money.js`) :
- `arrondi(x)` = arrondi **au plus proche, demi s'éloignant de zéro** : `Math.sign(x) * Math.round(Math.abs(x))`. On n'utilise jamais `Math.round` seul sur une valeur négative.
- Conversion : `usdCentsVersDzd(cents, taux) = arrondi(cents * taux / 100)` et `dzdVersUsdCents(dzd, taux) = arrondi(dzd * 100 / taux)`.
- Un calcul n'arrondit **qu'une fois, à la fin**. On n'additionne jamais des valeurs déjà arrondies si l'on peut faire autrement. Exception documentée : les lignes de caisse sont arrondies une à une (chaque ligne est un mouvement réel).

### 2.2 Dates et heures

- **Jour métier** : chaîne `'AAAA-MM-JJ'` à l'heure d'Alger. **Mois** : `'AAAA-MM'`. On peut comparer ces chaînes par ordre lexicographique.
- **Instant** : entier, millisecondes depuis l'époque Unix (UTC). On n'utilise **pas** de `Timestamp` Firestore : les noms en `…At`, `…Le`, `dateExecution`, `commandeLe` et `ts` désignent tous des millisecondes. Ce choix garde `core` sans dépendance et les règles le vérifient (`ms()` : après 2017, au plus 5 min dans le futur).
- Fuseau : **Africa/Algiers = UTC+1 fixe** (pas d'heure d'été). `core/dates.js` calcule sans `Intl` : `jour = new Date(ms + 3_600_000).toISOString().slice(0, 10)`.
- La semaine va du dimanche au samedi. Un mois va du 1er au dernier jour réel.

### 2.3 Identifiants

- Nouveaux documents : `nouvelId(prefixe)` renvoie `` `${prefixe}_${16 caractères hexadécimaux}` `` (voir `core/ids.js`). Préfixes : `cli` clients, `off` offres, `ope` opérations, `enc` encaissements, `ven` ventes, `dep` dépenses, `ach` achats USD, `mvt` mouvements de caisse, `cf` charges fixes, `pub` comptes pub, `pp` paiements pub, `pix` pixels, `rcl` réclamations, `av` avances, `tp` tâches de performance, `jrn` journal, `imp` imports.
- Identifiants **déterministes** (l'opération doit être idempotente) :
  - `services/{jour}_{membre}` ;
  - `absences/{employeId}_{jour}` ;
  - dépense générée par une charge fixe : `cf_{chargeFixeId}_{AAAA-MM}` ;
  - `paieMois/{AAAA-MM}` ;
  - `employes/{id}` : `douaa`, `ryma`, `wissem`, `ali`, `dirigeant` pour les cinq exécutants. Les autres salariés prennent `nouvelId('emp')` ou leur ancien id ;
  - `settings/general` (document unique).
- Import : on **garde l'ancien id** quand il est sûr (`/^[A-Za-z0-9_-]{1,120}$/`). Les documents dérivés reçoivent un id déterministe (§10.4).

### 2.4 Exécutants (liste fermée)

`EXECUTANTS = ['douaa', 'ryma', 'wissem', 'ali', 'dirigeant']`, libellés `Douaa`, `Ryma`, `Wissem`, `Ali`, `Dirigeant`.
Cette liste apparaît à **deux** endroits, à garder identiques : `src/core/constants.js` et la fonction `EXECUTANTS()` de `firestore.rules`. Pour ajouter un exécutant, on modifie les deux, on déploie les règles et on crée `employes/{slug}`.

### 2.5 Erreurs

- `core/erreurs.js` : `class ErreurMetier extends Error { constructor(code: string, details?: object) }`. Elle expose `.code` et `.details`, et `message === code`.
- Un code correspond à une clé i18n `erreur.<code>`. Liste fermée : `requis`, `montant_invalide`, `entier_attendu`, `positif_attendu`, `trop_grand`, `trop_long`, `date_invalide`, `heure_invalide`, `mois_invalide`, `valeur_inconnue`, `executant_requis`, `verificateur_identique`, `verificateur_requis`, `motif_requis`, `transition_interdite`, `date_execution_requise`, `date_future`, `date_verrouillee`, `taux_invalide`, `client_introuvable`, `operation_introuvable`, `doublon`, `refuse`, `hors_ligne`, `profil_absent`, `compte_inactif`, `connexion_refusee`, `import_format_inconnu`, `import_vide`, `inconnue`.
- Les fonctions de **calcul** de `core` ne lèvent jamais d'erreur sur une donnée imparfaite. Un champ montant qui n'est pas un entier sûr compte pour 0 (helper `entier(v)`). Les fonctions de **construction ou de transition** (`nouvelleOperation`, `transitionOperation`, conversions avec taux) lèvent `ErreurMetier`.

### 2.6 Documents en mémoire

Un document lu est un objet simple `{ id, ...champs }`. Tous les champs du schéma sont **présents**, et une valeur vide vaut `null` (jamais `undefined`). Les règles l'exigent pour `operations` et `encaissements`, et la couche data complète les autres collections à l'écriture.

Champs de métadonnées communs, posés par `src/data` (jamais par l'UI) : `createdAt` (ms), `createdBy` (uid), `updatedAt` (ms), `updatedBy` (uid), `source` (`'app'` | `'import'`).

---

## 3. Schéma Firestore

Légende des types : `int` entier ; `int≥0` ; `int>0` ; `str(n)` chaîne de n caractères au plus ; `jour` `'AAAA-MM-JJ'` ; `mois` `'AAAA-MM'` ; `ms` instant ; `?` nullable (présent, valeur `null` autorisée) ; `slug` élément de `EXECUTANTS`.

### 3.1 `users/{uid}` — profils (uid = uid Firebase Auth)
| Champ | Type | Sens |
|---|---|---|
| nom | str(60) | Nom affiché |
| email | str(120) | Copie de l'e-mail de connexion |
| role | `'admin'` \| `'equipe'` | Droits |
| membre | slug? | Exécutant que ce compte représente (`null` pour un compte partagé) |
| actif | bool | `false` : plus aucun accès |
| langue | `'fr'` \| `'ar'` | Langue de l'interface |
| createdAt, createdBy, updatedAt, updatedBy | ms/uid | |

### 3.2 `settings/general` — réglages (document unique)
| Champ | Type | Défaut | Sens |
|---|---|---|---|
| tauxAchat | taux | 255 | DZD payés pour 1 $ (coût du sponsoring, valeur du stock). Proposé à la saisie ; le **dernier achat USD** a priorité (§7.10) |
| tauxUsdt | taux | 250 | DZD comptés pour 1 USDT reçu d'un client (pré-remplissage seulement) |
| tauxVente | taux | 357 | Taux de vente indicatif |
| margeMinDzdParUsd | int | 40 | Marge minimale par dollar |
| seuilAlertePub | nombre | 0.8 | Alerte compte pub à 80 % du seuil |
| relanceEcartJours | int | 3 | Délai minimal entre deux relances d'un même client |
| doublonMinutes | int | 15 | Fenêtre de détection des doublons |
| primes | map | voir §7.15 | `{ mode: 'equipe'\|'classique', bareme: [{min:int, primeDzd:int}] (1 à 4, trié ; points), pctMin:int, pctMax:int, classique: { tarifTacheDzd: int≥0, bareme: [{min:int, primeDzd:int}] (1 à 4, trié ; DZD de gain), encadrement: { actif: bool, tarifTacheDzd: int≥0, bareme: [{min:int, primeDzd:int}] (0 à 4, trié ; tâches), objectifPrimeDzd: int≥0 } } }` |
| passation | map | `{debut:'16:00', fin:'16:30'}` | Fenêtre de passation |
| caisses | map | `{depuis: jour d'installation, liquideDzd:0, baridimobDzd:0, usdtCents:0}` | **Solde d'ouverture** des caisses au matin du jour `depuis`, qui sert aussi de verrou (§6.2) |
| nomEntreprise | str(60) | `'Hichem Sponsor'` | En-tête des messages |
| entreprise | map (facultatif) | absent | En-tête des reçus et relevés imprimés : `{ nom: str(60), telephone: str(30), adresse: str(120) }`, chaque champ facultatif (`''` pour effacer ; `nom` vide → `nomEntreprise`). Validé par `validerReglages`. Les règles Firestore n'imposent aucune liste de clés sur `settings/general` : aucun changement de règles. |
| primesEvaluees | map | voir §7.20 | Primes évaluées : `{ pctBudget: int 0–15, primeMinDzd, primeMaxDzd: int, paliers: [4 × {min: int 0–100, primeDzd: int}] (croissants, dans [min, max]), postes: {employeId: 'gerante'\|'media_buyer'\|'aucun'}, palierMax: {gerante, media_buyer: int 1–4}, poids: {media_buyer: {qualite, productivite, assiduite}, gerante: {qualite, productivite, verifications, suivi, equipe, assiduite}} (somme 100 par poste), objectifs: {media_buyer, gerante: int ≥ 0}, partObjectifGerante, tauxErreurBon < tauxErreurMax, verifBas < verifHaut, penaliteAbsence, penaliteRetard: int 0–100, joursOuvres 1–31, ajustementMax 0–20, arrondiDzd 1–1000, utiliserPourPaie: bool (false) }`. Clé ajoutée par `fusionnerReglages` aux réglages déjà enregistrés (aucune migration) ; validée par `validerReglages`. |
| budgetsDepenses | map (facultatif) | absent | Plafond mensuel par catégorie de dépense : `{ <categorie hors paie>: int ≥ 0 }` (`0` ou absent = pas de plafond). Sert à `budgetsCategories` (§7.9). |
| updatedAt, updatedBy | | | |

### 3.3 `clients/{id}`
| Champ | Type | Sens |
|---|---|---|
| nom | str(80) | requis |
| nomRecherche | str(80) | `normaliser(nom)`, posé par la couche data |
| telephone | str(30) | brut, `''` si absent |
| telKey | str(9) | `telKey(telephone)` (9 derniers chiffres, `''` si invalide) |
| instagram | str(60) | identifiant sans `@` |
| notes | str(2000) | |
| studio | bool | Client venu du studio (filtre « Studio ») |
| archive | bool | Masqué des listes |
| soldeOuvertureDzd | int | Solde repris (import ou correction admin). > 0 : il doit ; < 0 : avance |
| **soldeDzd** | int | **Cache** du solde courant (§6.1). > 0 : dette ; < 0 : avance. Mis à jour dans chaque transaction métier |
| detteDepuis | jour? | Début de la dette en cours (§6.1) |
| creditMaxDzd | int≥0? | Plafond de dette (`null` = aucun) |
| promesse | map? | `{date: jour, montantDzd: int≥0}`, promesse de paiement |
| derniereRelance | jour? | Dernière relance envoyée |
| source, createdAt, createdBy, updatedAt, updatedBy | | |

### 3.4 `offres/{id}`
`nom` str(80), `prixDzd` int≥0, `budgetUsdCents` int≥0 (budget pub inclus), `dureeJours` int 1–365, `actif` bool, métadonnées.

### 3.5 `operations/{id}` — opérations de sponsoring
Tous les champs sont **obligatoires**, `null` quand la valeur est absente (`hasAll` + `hasOnly` dans les règles).

**Champ facultatif `campagne`** (D44, §37) : nom de la campagne, texte ≤ 120, absent tant qu'il n'a pas été saisi (jamais `null`) ; seul champ hors liste obligatoire avec `ancien` et le lien de campagne (lot 23).

| Champ | Type | Sens |
|---|---|---|
| clientId | str | Client facturé |
| clientNom | str(80) | Nom dénormalisé, figé à la saisie |
| offreId | str? | `null` = offre personnalisée |
| libelle | str(80) | Nom de l'offre ou libellé personnalisé |
| plateforme | `'meta'`\|`'tiktok'`\|`'autre'` | |
| comptePubId | str? | `null` = organique / inconnu |
| prixDzd | int≥0 | Prix de vente |
| budgetUsdCents | int≥0 | Budget pub (dollars consommés au lancement) |
| tauxAchat | taux | Taux d'achat **figé à la création** |
| dureeJours | int 1–365 | Durée de diffusion |
| date | jour | Jour d'enregistrement (commande) |
| commandeLe | ms | Moment de la commande (par défaut = `createdAt`) ; point de départ du délai de lancement |
| statut | `'en_attente'`\|`'lance'`\|`'verifie'`\|`'probleme'`\|`'termine'` | §7.12 |
| **executePar** | slug | **Obligatoire, aucune valeur par défaut** (`'inconnu'` admis seulement si `source='import'`) |
| **enregistrePar** | uid | **Automatique** : uid connecté à la création, immuable |
| dateExecution | ms? | Date et heure réelles du lancement, obligatoires dès que `statut ∉ {en_attente, probleme}` |
| jourExecution | jour? | **Toujours `jourDe(dateExecution)`** (vérifié par les règles, sauf historique importé) ; sert aux requêtes, au CA, au stock et au verrou de date |
| **verifiePar** | slug? | Qui a vérifié, toujours **différent de `executePar`** |
| verifieParUid | uid? | Compte connecté lors de la vérification (automatique) |
| verifieLe | ms? | Moment de la vérification (automatique) |
| erreur | map? | `{motif: str(200), le: ms, parUid: uid}`, la **dernière** erreur, conservée après la relance |
| nbErreurs | int≥0 | Nombre de passages en `probleme` (historique) |
| termineLe | ms? | Moment du passage en `termine` |
| stockUsd | bool | `true` : le budget sort de la caisse USDT au lancement (`false` seulement pour l'ancien statut `completed` importé) |
| note | str(500) | |
| ancien | map | **Import seulement, facultatif** : `{id, statut, …}` d'origine |
| source, createdAt, createdBy, updatedAt, updatedBy | | `createdBy == enregistrePar` |

### 3.6 `encaissements/{id}` — argent reçu d'un client (diminue toujours sa dette)
| Champ | Type | Sens |
|---|---|---|
| clientId, clientNom | str | requis |
| date | jour | |
| caisse | `'liquide'`\|`'baridimob'`\|`'usdt'` | Où l'argent est entré (CCP et virement vont dans `baridimob`) |
| montantDzd | int>0 | Valeur en dinars, **retirée de la dette du client** |
| montantUsdCents | int | `> 0` si `caisse='usdt'` (USDT réellement reçus), sinon `0` |
| operationId | str? | Paiement versé lors de la création d'un sponsoring |
| note | str(300) | |
| ancien | map | import seulement |
| source + métadonnées | | |

### 3.7 `ventes/{id}` — ventes hors sponsoring (studio, shooting, autre)
`clientId`, `clientNom`, `date` jour, `type` (`'studio'`\|`'shooting'`\|`'autre'`), `libelle` str(80), `prixDzd` int>0, `note`, source + métadonnées. Une vente augmente la dette du client et le chiffre d'affaires. Si le client paie tout de suite, on crée aussi un encaissement (`metier.enregistrerVente` le fait dans la même transaction).

### 3.8 `depenses/{id}`
| Champ | Type | Sens |
|---|---|---|
| date | jour | |
| categorie | `CATEGORIES` | `loyer`, `internet_telephone`, `transport`, `materiel`, `pub_interne`, `salaire`, `acompte`, `prime`, `avance_salaire`, `autre` |
| libelle | str(80) | |
| caisse | caisse | |
| montantDzd | int>0 | Valeur en DZD (pour l'USDT : `usdCentsVersDzd(cents, tauxAchat du jour)`) |
| montantUsdCents | int | `> 0` si `caisse='usdt'`, sinon `0` |
| employeId | str? | Obligatoire pour les catégories de paie |
| periode | mois? | Mois de paie concerné, obligatoire pour les catégories de paie |
| chargeFixeId | str? | Dépense générée par une charge fixe (**admin seulement** : l'équipe doit mettre `null`) |
| avanceId | str? | Versement d'une avance sur salaire (**admin seulement** : l'équipe doit mettre `null`) |
| note | str(300) | |
| source + métadonnées | | |

`CATEGORIES_PAIE = ['salaire', 'acompte', 'prime', 'avance_salaire']` : réservées à l'admin. **Un salaire payé est UNE dépense, et rien d'autre** : il n'existe pas de « paiement de paie » séparé, donc pas de double comptage possible.

### 3.9 `achatsUsd/{id}` (admin)
`date` jour, `usdCents` int>0, `taux` taux, `totalDzd` int>0 (= `totalDzdAchat(usdCents, taux)`), `caisseDzd` (`'liquide'`\|`'baridimob'`), `fournisseur` str(60), **facultatifs (lot 35, D35)** : `plateforme` (`'binance'`\|`'bybit'`\|`'autre'`) et `reference` (`[A-Za-z0-9._-]{1,60}` : id d'ordre ou `histo-AAAA-MM`, sert d'anti-doublon), source + métadonnées. Quand le total réellement payé est connu (achat validé depuis une proposition), `totalDzd` est CE total (contrôlé cohérent avec `usdCents × taux` à l'arrondi du taux près, `totalCoherent`), et `taux = round2(totalDzd × 100 / usdCents)`.

### 3.10 `mouvementsCaisse/{id}` (admin)
- Ajustement : `{type:'ajustement', date, caisse, montant: int ≠ 0 (signé, dans l'unité de la caisse : DZD ou centimes), motif}`.
- Transfert : `{type:'transfert', date, de: 'liquide'|'baridimob', vers: autre caisse DZD, montant: int>0 DZD, motif}`.
- Pour passer des DZD en USDT, on enregistre un **achat USD**, jamais un transfert.

### 3.11 `chargesFixes/{id}` (admin)
`libelle` str(80), `categorie` (catégorie hors paie), `caisse` (`'liquide'`\|`'baridimob'`), `montantDzd` int>0, `jour` int 1–28 (jour du mois où la dépense est datée), `actif` bool, métadonnées.

### 3.12 `comptesPub/{id}`
`nom` str(80), `plateforme` (`'meta'`\|`'tiktok'`), `idExterne` str(40) (ex. `act_…`), `seuilUsdCents` int≥0? (seuil de facturation), `soldeDuUsdCents` int≥0? (montant dû actuel, saisi ou lu sur Meta), `soldeMisAJourLe` ms?, `actif` bool, métadonnées. L'équipe ne peut modifier que `soldeDuUsdCents` et `soldeMisAJourLe` (les deux ensemble : `soldeMisAJourLe` est alors obligatoire et doit être un instant plausible).

### 3.13 `pubPaiements/{id}` — trace d'un paiement de facture pub
`comptePubId`, `date`, `usdCents` int>0, `note`, métadonnées. Il n'a **aucun effet sur les caisses** : les dollars ont déjà été comptés au lancement de chaque sponsoring (§13, décision D10). `metier.payerComptePub` remet `soldeDuUsdCents` à `max(0, dû − payé)`.

### 3.14 `pixels/{id}`
`nom` str(80), `idPixel` (`/^[A-Za-z0-9]{8,32}$/`), `plateforme` (`'meta'`\|`'tiktok'`). L'id déterministe recommandé est `pix_{plateforme}_{idPixel}`.

### 3.15 `services/{jour}_{membre}` — fin de service et passation
| Champ | Type | Sens |
|---|---|---|
| jour | jour | |
| membre | slug | Membre qui termine son service |
| uid | uid | Auteur (= compte connecté) |
| debut, fin | `'HH:MM'`? | Heures du service |
| compteRendu | str(2000) | Ce qui a été fait, en texte libre |
| nbLances | int | Sponsorings lancés par ce membre ce jour (calculé à l'envoi) |
| enAttenteFin | str[] | Ids des opérations `en_attente` au moment de l'envoi (instantané) |
| nbEnAttenteFin | int | `enAttenteFin.length` |
| problemes | str(1000) | |
| caisseComptee | map | `{liquideDzd: int?, baridimobDzd: int?}` (montants comptés) |
| caisseTheorique | map | `{liquideDzd: int, baridimobDzd: int}` (calculés à l'envoi) |
| ecart | map | `{liquideDzd: int?, baridimobDzd: int?}` = compté − théorique |
| ecartTraite | bool | L'admin passe ce champ à `true` une fois l'écart traité |
| passation | map | `{versMembre: slug?, faiteLe: ms?, notes: str(1000), confirmeeLe: ms?, confirmeeParUid: uid?}` |
| createdAt… | | |

### 3.16 `reclamations/{id}`
`clientId`, `date`, `operationId` str?, `executePar` slug? (copié depuis l'opération), `motif` str(300), `statut` (`'ouverte'`\|`'resolue'`), `resolution` str(500), `resolueLe` ms?, `resolueParUid` uid? (le compte connecté qui résout : `== request.auth.uid`, posé en même temps que `resolueLe`), métadonnées.

**Signalements** (passation › « Signaler un problème », suivi dans Équipe › Réclamations). Extension rétro-compatible : tous ces champs sont **facultatifs**, un ancien document sans eux reste valide et s'affiche comme avant (cible `client`, sans type).
- `cible` (`'client'` défaut \| `'compte'`), `type` (`'probleme'`\|`'reclamation'`\|`'sponsor'` = sponsor avec erreur), `plateforme` (`PLATEFORMES`), `comptePubId` str?, `comptePubNom` str(120)?.
- cible `'compte'` : `clientId` absent ou `null` ; `plateforme` **ou** `comptePubId` requis. Cible `'client'` : `clientId` requis (comme avant).
- Règles : `cible`, `type`, `plateforme`, `comptePubId`, `comptePubNom` et `clientId` sont figés à la mise à jour ; `keys().size() ≤ 22` (16 avant). Un signalement reste `ouverte` jusqu'à « Régler » (`resoudreReclamation`).

### 3.17 Équipe et paie
- `employes/{id}` (lecture : équipe ; écriture : admin) : `nom`, `actif` bool, `chefId` str? (responsable direct), `objectifMensuel` int≥0 (tâches), `sansPrime` bool (`true` pour `dirigeant`), métadonnées.
- `contratsPaie/{employeId}` (**admin seulement**, y compris en lecture) : `salaireBaseDzd` int≥0, métadonnées.
- `avancesSalaire/{id}` (admin) : `employeId`, `montantDzd` int>0, `mois` int 1–24 (nombre de retenues), `debut` mois (première retenue), `actif` bool (`false` = avance annulée avec sa dépense), `arretMois` mois facultatif (arrêtée : plus de retenue à partir de ce mois, les mois d'avant gardent la leur), métadonnées. Le versement de l'avance est une dépense `avance_salaire` (`avanceId`).
- `absences/{employeId}_{jour}` (admin) : `employeId`, `date`, `justifiee` bool, `motif` str(200).
- `tachesPerf/{id}` (admin) : `employeId`, `date`, `nombre` int>0, `note`. Ce sont les tâches manuelles qui comptent pour les primes, en plus des sponsorings.
- `paieMois/{AAAA-MM}` (admin) : `{figeLe: ms, figePar: uid, lignes: { [employeId]: FichePaie } }` (paie figée, §7.14).

### 3.17bis `evaluationsPrimes/{AAAA-MM}` — primes évaluées (admin seulement, lecture comprise)
| Champ | Type | Sens |
|---|---|---|
| mois | mois | = identifiant du document |
| etat | `'brouillon'`\|`'valide'` | `valide` = mois **figé** |
| saisies | map | `{ [employeId]: {retards: int 0–31, ajustement: int ±20 (borné à ±ajustementMax au calcul), justification: str(1000), exclusionsOps: id[] , exclusionsRecl: id[], justifieLe: ms?, justifieParUid: uid?} }` — saisies du responsable ; `exclusions*` = erreurs / réclamations déclarées **non imputables** (organisation) |
| resultat | map? | `null` en brouillon ; à la validation : `resultatAFiger` (§7.20) = budget (`beneficeDzd`, `pctBudget`, `budgetDzd`, `totalCalculeDzd`, `totalFinalDzd`, `margeDzd`, `regle`, `plafonne`, `partConserveeDixiemes`), `paliers` utilisés et, par employé, mesures, scores, poids, note, palier, prime calculée et prime finale (entiers) |
| valideLe, valideParUid | ms?, uid? | Validation (posés ensemble ; `valideParUid == request.auth.uid`) |
| rouverture | map? | `{le, parUid, motif: str(300), ancienTotalDzd}` : dernière réouverture d'un mois validé |
| createdAt, createdBy, updatedAt, updatedBy | | pas de champ `source` |

Règles : lecture et écriture **admin seulement** (l'équipe, gérante comprise, ne voit pas les primes des autres) ; liste fermée de champs ; un document `valide` ne se modifie plus, sauf **réouverture** (`etat → brouillon` + `rouverture` avec motif et `parUid == request.auth.uid`) ; **jamais supprimé** (historique). La justification (≥ 10 caractères par employé) est exigée par `core` et `metier.validerEvaluationPrimes`, pas par les règles (elles ne parcourent pas une map). La sauvegarde JSON l'exporte ; l'import format N la compte sans la restaurer.

### 3.18 `journal/{id}` (ajout seul, lecture admin)
`ts` ms, `uid`, `action` str(60) (ex. `operation.creer`), `col` str, `refId` str, `details` map (5 clés au plus, valeurs courtes). Aucune donnée sensible.

### 3.19 `imports/{id}` (admin)
`ts`, `uid`, `fichier` str, `format` (`'A'`…`'F'`,`'N'`), `partiel` bool, `rapport` map (résumé §10.6 ; listes tronquées à 200 éléments), `etat` (`'apercu'`\|`'termine'`\|`'erreur'`).

### 3.20 `sponsorsOuverts/{id}` — sponsor ouvert (sans date de fin, budget USD par jour, D20)
Id `so_…`. `clientId`, `clientNom` str(80), `plateforme` (liste, **immuable**), `comptePubId`|null, `executePar` (liste fermée, obligatoire), `enregistrePar` (= uid à la création, immuable), `debut` jour (≥ verrou `caisses.depuis`, ≤ aujourd'hui, au plus 60 jours en arrière), `fin` jour|null (dernier jour facturé, posé à l'arrêt), `statut` `'actif'`\|`'arrete'`\|`'cloture'`\|`'annule'`, `paliers` liste (ajout seul) de `{du, budgetUsdCents, tauxVente, parUid, le}` — le palier en vigueur un jour J est le dernier tel que `du ≤ J` ; `tauxAchat` (figé à la création : moyenne des 5 derniers achats USD, sinon réglage) ; `note` ; `arreteLe`, `arreteJour`, `arreteParUid` ; `recap` map|null `{du, au, nbJours, nbEstimes, totalUsdCents, totalDzd, jourRecap}` et `recapOperationId`|null (posés à la clôture) ; `clotureLe`, `clotureParUid` ; métadonnées. Réglage facultatif `settings.general.sponsorsOuverts` (surcharge de `SPONSOR_OUVERT`, §7.21 ; délai de clôture jamais < 7 jours, imposé par les règles).

**Champ facultatif `campagne`** sur `sponsorsOuverts` (D44, §37) : texte ≤ 120, modifiable à tout moment, même clôturé.

### 3.21 `lignesSponsorOuvert/{sponsorId}_{AAAA-MM-JJ}` — un jour facturé
Id **déterministe** (un seul document par sponsor et par jour : deux onglets ne peuvent pas facturer deux fois). `sponsorId`, `clientId`, `jour`, `estimeUsdCents` (budget du palier), `tauxVente` (taux du palier), `usdCents` (dépense réelle, = estimé tant que non confirmé), `dzd` (= `usdCentsVersDzd(usdCents, tauxVente)`, tolérance 0,5 DA), `statut` `'estime'`\|`'confirme'`, `confirmeParUid`, `confirmeLe`, `source`, métadonnées. Créée seulement pour un **jour terminé** (heure serveur d'Alger), pour un sponsor vivant, entre `debut` et `fin` ; jamais supprimée ; modifiable seulement pour la confirmation (montant, statut) tant que le sponsor est vivant.

---

## 4. Sécurité

### 4.1 Rôles

| Rôle | Qui | Peut |
|---|---|---|
| `admin` | Dirigeant | Tout : réglages, utilisateurs et rôles, paie, achats USD, ajustements de caisse, suppressions, corrections de montants, import |
| `equipe` | Douaa, Ryma, Wissem… | Clients (créer, modifier, sans toucher au solde d'ouverture), sponsoring (créer, faire avancer le statut, vérifier), encaissements, ventes, dépenses **hors paie**, réclamations, comptes rendus et passation, mise à jour des soldes pub, pixels |
| `assistant` | Agent externe (session hors CRM, compte sans membre) | **Lire TOUTES les collections** (get et liste ; lot 29, D31, §25) : clients, argent, RH, paie, primes, réglages, journal, liens secrets de suivi, propositions, audit… **Écrire** seulement : alertes, observations pub, campagnes pub, état des demandes d'actualisation, **propositions** « à valider » (§21, création seule). **Jamais** modifier ni supprimer ailleurs, jamais écrire sur l'argent, les profils, les rôles ou les règles. Désactivé = plus aucun droit. Il n'ouvre pas le CRM |
| connecté sans profil `users` | Toute autre personne | **Rien**, pas même la lecture |

### 4.2 Matrice (résumé de `firestore.rules`)

> **Lot 29 (D31) — colonne « Lire » : l'assistant ACTIF s'ajoute à CHAQUE ligne ci-dessous** (y compris les collections réservées à l'admin : paie, RH, primes, journal, imports, `propositionsAssistant`, `auditAssistant`, `settings/*`, `trackingLiens`, `trackingPublic` — liste comprise). Cela passe par une seule fonction `estAssistant()` (actif et rôle `assistant`), uniquement dans des clauses de lecture. Les colonnes Créer / Modifier / Supprimer **ne changent pas** : l'assistant n'y figure que là où il y figurait (alertes, observations pub, campagnes pub, demandes d'actualisation, propositions). L'**équipe ne gagne aucun droit**. Détail et risque : §25.

| Collection | Lire | Créer | Modifier | Supprimer |
|---|---|---|---|---|
| users | équipe ; soi-même | admin (jamais soi) | admin (sur soi : ni `role`, ni `actif`, ni `email`) ; soi : `langue` seulement | admin (jamais soi) |
| settings | équipe | admin | admin | — |
| clients | équipe | équipe (soldes à 0) ; admin | équipe (sauf `soldeOuvertureDzd`) | admin |
| offres | équipe | admin | admin | admin |
| operations | équipe | équipe (statut `en_attente`/`lance`) | équipe (sans montants, client ni exécutant ; pas une fois `termine`) ; admin | admin |
| encaissements | équipe (écran : seulement les siens, D21) | équipe | admin | admin |
| ventes | équipe | équipe (date ≥ verrou) | admin (date ≥ verrou) | admin |
| depenses | équipe | équipe hors paie, sans `avanceId` ni `chargeFixeId` ; admin | admin | admin |
| achatsUsd, mouvementsCaisse | équipe | admin | admin / — | admin |
| chargesFixes | admin | admin | admin | admin |
| comptesPub | équipe | admin | équipe (solde dû) ; admin | admin |
| pubPaiements | équipe | équipe | — | admin |
| pixels | équipe | équipe | équipe | admin |
| services | équipe | équipe (pour son propre membre ; une passation ne naît jamais confirmée) | auteur (sans confirmer lui-même sa passation) ; un AUTRE compte : confirmation de passation, **une seule fois** (`confirmeeParUid == uid`, jamais réécrite) ; admin | admin |
| reclamations | équipe | équipe | équipe | admin |
| employes, tachesPerf, absences | équipe | admin | admin | admin |
| contratsPaie, avancesSalaire, paieMois | **admin** | admin | admin | admin |
| evaluationsPrimes | **admin** | admin | admin (brouillon ; mois validé : réouverture tracée seulement) | — (jamais) |
| sponsorsOuverts | équipe | équipe (`actif`, sans arrêt ni récap, début ≥ verrou) | équipe : budget (paliers ajoutés, taux du dernier palier), arrêt, reprise, annulation sans ligne, clôture (J+7, avec l'opération récap dans le même lot) ; **taux : admin** ; `plateforme`, client, début, exécutant immuables ; figé une fois `cloture`/`annule` | — (jamais) |
| lignesSponsorOuvert | équipe | équipe (jour terminé, montants du palier, sponsor vivant) | équipe (confirmation : `usdCents`, `dzd`, statut) tant que le sponsor est vivant | — (jamais) |
| observationsPub (lot 18) | équipe ; assistant : un id **inexistant** seulement (404) | assistant (`source: 'assistant'`), admin (`source: 'admin'`), id `{sponsorId}_{AAAAMMJJHH}` | — (jamais, admin compris) | admin |
| conges (lot 24) | admin ; **assistant (lecture seule)** | admin | admin | admin |
| propositionsAssistant (lot 24) | admin ; assistant : un id **inexistant** seulement | **assistant** (lot : audit + compteur +1, payload exact, plafond 200) | admin : `a_valider` → `validee` / `refusee` (vraie écriture au même id exigée / absente), état final figé | — (personne) |
| compteursAssistant, auditAssistant (lot 24) | compteur : admin + assistant ; audit : **admin seul** | compteur : assistant (+1 avec une nouvelle proposition) ou admin ; audit : création seule, cohérente avec la proposition | compteur : admin (recalage) ; audit : — | — |
| paieAssistant (lot 24) | admin + assistant ; **jamais l'équipe** | admin (11 champs exacts) | admin | admin |
| bilansJour (lot Fin de journée, D41) | admin ; assistant ; l'employé : `get` de SON document seulement (jamais en liste) | **équipe** (pas l'admin ni l'assistant) : son document du jour, id `{uid}_{jour d'Alger}`, champs exacts, horodatage serveur | le même employé, le même jour seulement | — (jamais) |
| relances (lot Relances tracées, D43) | équipe, admin, assistant (get + liste) | **équipe ou admin**, leur propre relance (uid = soi) : champs exacts, type `paiement`\|`resultats`, montant entier 0…100 000 000 (0 pour les résultats), jour d'Alger, issue/promesse/note vides, horodatage serveur | l'auteur **ou** l'admin, **une seule fois**, seulement issue / promesse / note / issueLe | — (jamais) |
| journal | admin | équipe (uid = soi) | — | — |
| imports | admin | admin | admin | admin |

Validations critiques dans les règles :
- `operations` : `executePar` obligatoire et pris dans la liste ; `enregistrePar == request.auth.uid` à la création, puis immuable ; `verifiePar ≠ executePar`. À chaque changement de vérificateur, `verifieParUid == request.auth.uid`, et un compte rattaché à un membre ne vérifie qu'en son propre nom. `dateExecution` est obligatoire dès le lancement, `erreur.motif` dès le statut `probleme`, et un statut `verifie`/`termine` exige un vérificateur (sauf pour l'historique importé).
- Argent : montants entiers > 0. La caisse est prise dans la liste. Les centimes USD sont obligatoires si et seulement si la caisse est `usdt`. Aucune date antérieure à `settings.caisses.depuis` (verrou), **admin compris** (seul un import admin y échappe). Le verrou s'applique aussi au `jourExecution` d'une opération (sortie USDT) à la création et à chaque modification de `dateExecution`/`jourExecution`. `jourExecution` doit valoir `jourDe(dateExecution)`.
- Métadonnées : `createdBy == updatedBy == request.auth.uid` ; `createdAt` et `updatedAt` plausibles.
- Rien d'autre n'est accessible (règle finale `match /{document=**}` qui refuse tout).

### 4.3 Amorçage du premier admin (procédure sûre)

Aucune règle ne permet de créer un admin sans être déjà admin : l'auto-promotion est impossible, même pour le premier compte. Le premier admin se crée **depuis la console Firebase**, qui contourne les règles et n'est accessible qu'aux propriétaires du projet :
1. Console → Authentication → *Ajouter un utilisateur* (e-mail + mot de passe). Copier l'**UID**.
2. Console → Firestore → collection `users` → document d'id = cet UID : `{nom, email, role:'admin', membre:'dirigeant', actif:true, langue:'fr'}`. Les nombres doivent être des entiers.
3. Se connecter à l'application. Au premier passage, `reglages.lireReglages()` ne trouve pas `settings/general` : l'écran Réglages propose alors « Créer les réglages » (écriture admin avec `DEFAUTS_REGLAGES`, `caisses.depuis = aujourd'hui`).
4. Les comptes suivants se créent depuis Réglages → Utilisateurs (`utilisateurs.creerUtilisateur`, §8.6).

Recommandé ensuite : dans la console Authentication, limiter l'inscription libre si l'option est disponible. Même sans cette limite, un compte créé par un inconnu reste sans profil et n'a donc accès à rien.
Émulateurs et tests : utiliser `testEnv.withSecurityRulesDisabled()` pour créer le premier profil.

---

## 5. Index (`firestore.indexes.json`)

Firestore indexe automatiquement chaque champ seul, ce qui suffit aux requêtes sur un seul champ (égalité ou plage, ex. `date >= x`). Les index composés déclarés correspondent exactement aux requêtes de `src/data/chargements.js` :

| Collection | Champs | Requête |
|---|---|---|
| operations | statut ↑, createdAt ↑ | file « à lancer » (`statut == 'en_attente'`, triée par ancienneté) |
| operations | statut ↑, jourExecution ↑ | campagnes `lance`/`verifie` par date |
| operations | clientId ↑, date ↓ | historique d'une fiche client |
| operations | executePar ↑, jourExecution ↑ | indicateurs par membre et par période |
| encaissements | clientId ↑, date ↓ | fiche client |
| ventes | clientId ↑, date ↓ | fiche client |
| depenses | employeId ↑, periode ↑ | paie d'un salarié pour un mois |
| depenses | categorie ↑, date ↑ | dépenses par catégorie et période |
| clients | studio ↑, nomRecherche ↑ | filtre Studio |
| reclamations | statut ↑, createdAt ↓ | réclamations ouvertes |
| reclamations | clientId ↑, date ↓ | fiche client |
| services | membre ↑, jour ↓ | derniers rapports d'un membre |
| pubPaiements | comptePubId ↑, date ↓ | historique d'un compte pub |
| absences | employeId ↑, date ↑ | paie |
| tachesPerf | employeId ↑, date ↑ | primes |
| operations | clientId ↑, statut ↑ | lot 16 : « Dépensé chez nous » (`sum(prixDzd)` des réalisés d'un client) |

Toute **nouvelle requête composée** exige d'ajouter son index ici, dans le même commit.

---

## 6. Modèle financier

### 6.1 Dette client (un seul solde par client)

Il n'y a **pas** de case « payé » sur une vente. L'argent reçu est toujours un **encaissement**, rattaché au client, et la dette est un solde :

```
solde(client) = client.soldeOuvertureDzd
              + Σ prixDzd des operations du client dont statut ≠ 'probleme'
              + Σ prixDzd des ventes du client
              − Σ montantDzd des encaissements du client
              + Σ dzd des lignesSponsorOuvert du client dont le sponsor n'est pas clôturé ni annulé   (D20)
```
- Sponsor ouvert : chaque jour terminé crée une ligne (dette immédiate). À la clôture, les lignes sortent de la formule et une opération récapitulative `ope_{sponsorId}` de même montant y entre (statut `lance`, à vérifier) : la dette ne bouge pas, `clients.soldeDzd` n'est pas écrit.
- `solde > 0` : il nous doit (dette). `solde < 0` : il a payé d'avance (avance).
- « Payé tout de suite » : à la création d'un sponsoring, la case « Le client a payé » crée un encaissement dans la **même transaction** (`operationId` renseigné).
- « Payé avec son avance » : on n'enregistre rien. Son solde négatif absorbe le prix.
- Opération en `probleme` : retirée de la dette. Si le client l'avait déjà payée, son solde devient une avance et le cas apparaît dans « À décider » (rembourser ou relancer).
- `clients.soldeDzd` est un **cache** de cette formule, recalculé dans chaque transaction de `src/data/metier.js` qui touche l'un des termes. `debts.ecartsSoldes()` le contrôle et `metier.recalculerSoldesClients()` (admin) le répare.
- **Début de dette** (`detteDepuis`) : quand le solde passe de `≤ 0` à `> 0`, on pose `aujourd'hui`. Quand il redevient `≤ 0`, on pose `null`. Sinon, la date ne change pas.

### 6.2 Caisses

Trois caisses : `liquide` (DZD), `baridimob` (DZD, qui regroupe BaridiMob, CCP et virement) et `usdt` (centimes de dollar).

```
solde(caisse) = ouverture[caisse] (settings.caisses)
              + Σ entrées − Σ sorties des lignes dont date ≥ settings.caisses.depuis
                et dont le document source a source ≠ 'import'
```

| Source | Condition | Caisse | Entrée | Sortie | Type |
|---|---|---|---|---|---|
| encaissement | — | `caisse` | `montantDzd`, ou `montantUsdCents` si usdt | | ENC |
| dépense | — | `caisse` | | `montantDzd`, ou `montantUsdCents` si usdt | DEP |
| achat USD | — | `caisseDzd` | | `totalDzd` | ACH |
| achat USD | — | `usdt` | `usdCents` | | ACH |
| opération | `stockUsd` et statut ∈ {lance, verifie, termine} et `budgetUsdCents > 0`, datée par `jourExecution` | `usdt` | | `budgetUsdCents` | OPE |
| ajustement | — | `caisse` | `montant` si > 0 | `−montant` si < 0 | AJU |
| transfert | — | `de` / `vers` | `montant` (vers) | `montant` (de) | TRF |

- **Verrou** : `settings.caisses.depuis` est à la fois la date du solde d'ouverture et la limite au-delà de laquelle on ne saisit plus d'argent (les règles refusent une date antérieure). Un « nouveau départ » (§8.5, `metier.nouveauDepartCaisses`) recompte les caisses et avance cette date.
- Les documents importés (`source='import'`) n'entrent **jamais** dans les caisses : leur effet est déjà compris dans l'ouverture calculée par l'import (§10.5).
- Une caisse négative déclenche une alerte (« une entrée oubliée ou une sortie en trop »).

### 6.3 Chiffre d'affaires et résultat (période `du`–`au`, bornes incluses)

```
CA       = Σ prixDzd des opérations statut ∈ {lance, verifie, termine} avec jourExecution dans la période
         + Σ prixDzd des ventes datées dans la période
coût     = Σ usdCentsVersDzd(budgetUsdCents, tauxAchat) des mêmes opérations
dépenses = Σ montantDzd des dépenses datées dans la période (toutes catégories, paie comprise)
marge brute = CA − coût ; résultat = marge brute − dépenses
```
Une opération `en_attente` compte dans la dette (le client a commandé) mais pas dans le CA (le service n'est pas rendu). Une opération `probleme` ne compte nulle part.

### 6.4 Les 5 chiffres de l'accueil (dérivation)

| # | Chiffre | Formule (`core/dashboard.js`) |
|---|---|---|
| 1 | Encaissé aujourd'hui / ce mois | Σ `montantDzd` des encaissements datés aujourd'hui / dans le mois en cours |
| 2 | Reste à encaisser + nb de clients à relancer | Σ `max(0, soldeDzd)` des clients non archivés ; nombre de `debts.clientsARelancer()` |
| 3 | Sponsoring lancés aujourd'hui / en attente | Opérations dont `jourExecution == aujourd'hui` et statut ≠ `en_attente` ; nombre d'opérations au statut `en_attente` |
| 4 | Comptes pub à 80 % ou plus | Nombre de `adAccounts.comptesEnAlerte()` |
| 5 | Cas à décider par le dirigeant | Nombre d'éléments de `dashboard.casADecider()` |

La liste « à faire » vient de `dashboard.aFaire()` (§7.16).

---

## 7. Contrats de `src/core`

Notation : `fn(a: Type, b?: Type = défaut) → Retour`. Les types `Operation`, `Client`… désignent les documents du §3 (avec `id`). `Jour` = `'AAAA-MM-JJ'`, `Mois` = `'AAAA-MM'`, `Ms` = entier. Toutes les fonctions sont **pures** et ne modifient jamais leurs arguments (elles renvoient de nouveaux objets).

### 7.1 `constants.js`
```js
export const EXECUTANTS = ['douaa', 'ryma', 'wissem', 'ali', 'dirigeant'];
export const LIBELLES_EXECUTANTS = { douaa: 'Douaa', ryma: 'Ryma', wissem: 'Wissem', ali: 'Ali', dirigeant: 'Dirigeant' };
export const STATUTS = ['en_attente', 'lance', 'verifie', 'probleme', 'termine'];
export const STATUTS_DETTE = ['en_attente', 'lance', 'verifie', 'termine'];      // comptent dans la dette
export const STATUTS_REALISES = ['lance', 'verifie', 'termine'];                  // CA, coût, stock USD, tâches
export const CAISSES = ['liquide', 'baridimob', 'usdt'];
export const CAISSES_DZD = ['liquide', 'baridimob'];
export const CATEGORIES = ['loyer', 'internet_telephone', 'transport', 'materiel', 'pub_interne',
                           'salaire', 'acompte', 'prime', 'avance_salaire', 'autre'];
export const CATEGORIES_PAIE = ['salaire', 'acompte', 'prime', 'avance_salaire'];
export const PLATEFORMES = ['meta', 'tiktok', 'autre'];
export const TYPES_VENTE = ['studio', 'shooting', 'autre'];
export const ROLES = ['admin', 'equipe'];
export const LANGUES = ['fr', 'ar'];
export const MODES_PRIMES = ['equipe', 'classique'];
export const MAX_DZD = 1_000_000_000;      // plafond de saisie d'un montant DZD
export const MAX_USD_CENTS = 100_000_000;  // 1 000 000 $
export const TAUX_LIMITES = { min: 100, max: 1000 };       // hors limites : impossible
export const TAUX_PLAUSIBLE = { min: 240, max: 265 };      // plage habituelle (garde-fou de l'ancien CRM) : hors plage = confirmation demandée, pas un refus
export const DEFAUTS_REGLAGES = {
  tauxAchat: 255, tauxUsdt: 250, tauxVente: 357, margeMinDzdParUsd: 40, seuilAlertePub: 0.8,
  relanceEcartJours: 3, doublonMinutes: 15,
  primes: { mode: 'equipe',
            bareme: [ {min:130, primeDzd:5000}, {min:200, primeDzd:8000},
                      {min:300, primeDzd:12000}, {min:400, primeDzd:15000} ], pctMin: 50, pctMax: 80,
            classique: { tarifTacheDzd: 1700,
                         bareme: [ {min:150000, primeDzd:5000}, {min:250000, primeDzd:8000}, {min:350000, primeDzd:12000} ],
                         encadrement: { actif: false, tarifTacheDzd: 0, bareme: [], objectifPrimeDzd: 0 } } },
  passation: { debut: '16:00', fin: '16:30' },
  caisses: { depuis: null /* posé à l'installation */, liquideDzd: 0, baridimobDzd: 0, usdtCents: 0 },
  nomEntreprise: 'Hichem Sponsor',
};
```
`fusionnerReglages(doc: object|null) → Reglages` : fusion profonde de `DEFAUTS_REGLAGES` et `doc`. Les valeurs du document l'emportent ; les tableaux (`primes.bareme`, `primes.classique.bareme`, `primes.classique.encadrement.bareme`) sont remplacés en entier, sans fusion élément par élément.

### 7.2 `money.js`
| Signature | Sémantique | Exemples |
|---|---|---|
| `entier(v) → int` | `v` si `Number.isSafeInteger(v)`, sinon `0` | `entier(12.5)=0`, `entier('3')=0` |
| `arrondi(x: number) → int` | Demi s'éloignant de zéro | `arrondi(2.5)=3`, `arrondi(-2.5)=-3`, `arrondi(2666.67)=2667` |
| `somme(valeurs: number[]) → int` | Σ `entier(v)` | |
| `usdCentsVersDzd(cents: int, taux: number) → int` | `arrondi(cents*taux/100)`, calculé **en entiers exacts** (taux en centièmes) pour qu'un demi ne soit jamais faussé par les flottants (`(7500, 256.02)=19202`). Lève `ErreurMetier('taux_invalide')` si le taux n'est pas fini ou ≤ 0 | `(10000, 250)=25000`, `(1006, 255)=2565` |
| `dzdVersUsdCents(dzd: int, taux: number) → int` | `arrondi(dzd*100/taux)`, même erreur, même calcul entier exact (`(161, 257.6)=63`) | `(25000, 250)=10000`, `(25000, 260)=9615` |
| `lireDzd(texte: string, {negatif=false}={}) → int\|null` | Retire espaces, espaces insécables, `DA`, `DZD`, `د.ج` (insensible à la casse). Puis : `^-?\d+([.,]\d{1,2})?$` → `arrondi(nombre)` ; sinon `^-?\d{1,3}([.,]\d{3})+$` → séparateurs de milliers retirés. Sinon `null`. Un nombre négatif sans `negatif:true` → `null`. `''` → `null` | `'12 000'→12000`, `'12.000'→12000`, `'12,5'→13`, `'1.5'→2`, `'12 000 DA'→12000`, `'abc'→null`, `'-500'→null`, `('-500',{negatif:true})→-500` |
| `lireUsdCents(texte: string) → int\|null` | Retire espaces et `$`/`USD`/`USDT`. Puis `^\d+([.,]\d{1,2})?$` → centimes exacts (calcul sur la chaîne, pas en flottant). Sinon `null` | `'10.06'→1006`, `'10,5'→1050`, `'1 000'→100000`, `'1,000.50'→null`, `'0'→0` |
| `lireTaux(texte: string) → number\|null` | `^\d+([.,]\d{1,2})?$` → nombre (2 décimales au plus), `null` si ≤ 0 | `'252,5'→252.5` |
| `formatDzd(dzd: int) → string` | Séparateur de milliers U+00A0, signe `-` (U+002D) devant, suffixe `'\u00A0DA'`. Pas d'`Intl` | `12000→'12\u00A0000\u00A0DA'`, `-5000→'-5\u00A0000\u00A0DA'`, `0→'0\u00A0DA'` |
| `formatUsd(cents: int) → string` | Partie entière groupée par U+00A0, virgule, 2 décimales, suffixe `'\u00A0$'` | `1006→'10,06\u00A0$'`, `100050→'1\u00A0000,50\u00A0$'`, `-150→'-1,50\u00A0$'` |
| `formatTaux(taux) → string` | Virgule décimale, sans zéros inutiles | `252.5→'252,5'`, `255→'255'` |
| `margeParDollar(prixDzd: int, budgetUsdCents: int, tauxAchat: number) → number\|null` | `round2(prixDzd*100/budgetUsdCents − tauxAchat)` ; `null` si l'un des trois est ≤ 0. `round2(x)=arrondi(x*100)/100` | `(30000, 10000, 260)=40`, `(29000, 10000, 260)=30` |

### 7.3 `dates.js` (Alger = UTC+1 fixe)
| Signature | Sémantique / exemple |
|---|---|
| `jourDe(ms: Ms) → Jour` | `new Date(ms+3_600_000).toISOString().slice(0,10)`. `jourDe(Date.UTC(2026,11,16,23,30))='2026-12-17'` |
| `heureDe(ms) → 'HH:MM'` | heure d'Alger. `heureDe(Date.UTC(2026,11,17,15,5))='16:05'` |
| `msDe(jour: Jour, heure: 'HH:MM' = '00:00') → Ms` | `Date.UTC(a, m−1, j, h, mi) − 3_600_000` ; lève `ErreurMetier('date_invalide')` / `('heure_invalide')` |
| `estJour(s) → bool`, `estMois(s) → bool`, `estHeure(s) → bool` | Format **et** date réelle : `'2026-02-30'` → false |
| `ajouterJours(jour, n: int) → Jour` | gère les fins de mois et d'année. `('2026-12-30', 3)='2027-01-02'` |
| `joursEntre(a: Jour, b: Jour) → int` | `(UTC(b) − UTC(a)) / 86_400_000`, négatif si b < a. `('2026-12-10','2026-12-17')=7` |
| `moisDe(jour) → Mois` | `jour.slice(0,7)` |
| `bornesMois(mois) → {du: Jour, au: Jour}` | `'2027-02'` → `{du:'2027-02-01', au:'2027-02-28'}` |
| `decalerMois(mois, n) → Mois` | `('2026-12', 1)='2027-01'` |
| `joursDansMois(mois) → int` | |
| `bornesSemaine(jour) → {du, au}` | dimanche → samedi |
| `dansPeriode(jour, du, au) → bool` | `du ≤ jour ≤ au` (bornes incluses ; `null` sur une borne = non bornée) |
| `minutesEntre(ms1, ms2) → int` | `arrondi((ms2 − ms1) / 60000)` |

### 7.4 `text.js`
| Signature | Sémantique / exemple |
|---|---|
| `normaliser(s) → string` | minuscules, accents retirés (NFD + suppression des diacritiques), espaces réduits, `trim`. `' Élodie  BEN '→'elodie ben'` |
| `chiffres(s) → string` | ne garde que `0-9` |
| `telKey(tel) → string` | chiffres ; retire `00` en tête ; si 12 chiffres commençant par `213` → retire `213` ; si 10 chiffres commençant par `0` → retire le `0` ; résultat si exactement 9 chiffres, sinon `''`. `'+213 555 12 34 56'→'555123456'`, `'0555123456'→'555123456'`, `'12345'→''` |
| `numeroWhatsApp(tel) → string\|null` | `telKey` non vide → `'213'+telKey`, sinon `null` |
| `lienWhatsApp(tel, message) → string\|null` | `https://wa.me/<numero>?text=<encodeURIComponent(message)>` |
| `remplir(gabarit, vars) → string` | remplace `{cle}` ; une clé absente donne `''` |
| `instagramPropre(s) → string` | retire `@`, l'URL `instagram.com/` et les espaces |

### 7.5 `ids.js`
`nouvelId(prefixe: string) → string` : `` `${prefixe}_${hex16}` `` via `globalThis.crypto.getRandomValues(new Uint8Array(8))`. `idSur(id) → bool` : `/^[A-Za-z0-9_-]{1,120}$/`.

### 7.6 `validation.js`
Forme commune : `valider…(saisie, ctx?) → { ok: bool, erreurs: Array<{champ: string, code: string}> }`. Les erreurs sont **bloquantes** ; les avertissements viennent des modules métier. La `saisie` est **typée** : l'UI a déjà converti les montants avec `money.lire…`, et un texte illisible y vaut `NaN`. Règles communes : `null`/`undefined`/`''` → `requis` ; `NaN` ou non entier → `montant_invalide` ; ≤ 0 là où `>0` est attendu → `positif_attendu` ; dépassement de `MAX_*` → `trop_grand` ; texte trop long → `trop_long`.

| Fonction | Champs vérifiés (codes spécifiques) |
|---|---|
| `validerClient(s)` | `nom` requis ≤ 80 ; `telephone` ≤ 30 ; `instagram` ≤ 60 ; `creditMaxDzd` null ou int ≥ 0 |
| `validerOperation(s, {today: Jour, now: Ms, depuis: Jour})` | `clientId` ; `libelle` ; `plateforme ∈ PLATEFORMES` ; `prixDzd` int ≥ 0 ; `budgetUsdCents` int ≥ 0 ; `tauxAchat` dans `TAUX_LIMITES` (`taux_invalide`) ; `dureeJours` int 1–365 ; **`executePar` absent → `executant_requis`, hors liste → `valeur_inconnue`** ; si `lanceMaintenant` : `dateExecution` requise (`date_execution_requise`), pas plus de 5 min dans le futur (`date_future`), `jourDe(dateExecution) ≥ depuis` (`date_verrouillee`) ; `paiement` facultatif : `{caisse, montantDzd, montantUsdCents}` validé comme un encaissement |
| `validerEncaissement(s, {depuis})` | `clientId` ; `date` (`date_invalide`, `< depuis` → `date_verrouillee`) ; `caisse ∈ CAISSES` ; `montantDzd` int > 0 ; si usdt : `montantUsdCents` int > 0 |
| `validerVente(s, {depuis})` | `clientId`, `date`, `type ∈ TYPES_VENTE`, `libelle`, `prixDzd` > 0, paiement facultatif comme ci-dessus |
| `validerDepense(s, {depuis, estAdmin})` | `date`, `categorie ∈ CATEGORIES` (paie sans `estAdmin` → `refuse`), `caisse`, `montantDzd` > 0, usdt → `montantUsdCents` > 0, paie → `employeId` et `periode` (mois) requis |
| `validerAchatUsd(s, {depuis})` | `date`, `usdCents` > 0, `taux` (`taux_invalide` hors `TAUX_LIMITES`), `caisseDzd ∈ CAISSES_DZD` |
| `validerMouvementCaisse(s, {depuis})` | `type`, `motif` requis ; ajustement : `montant` int ≠ 0 ; transfert : `de ≠ vers`, `montant` > 0 |
| `validerTransition(op, vers, params)` | délègue à `operations.transitionOperation` (capture l'erreur) |
| `validerService(s)` | `membre ∈ EXECUTANTS`, montants comptés `null` ou int ≥ 0, `compteRendu` ≤ 2000 |
| `validerReclamation(s)` | `clientId`, `motif` requis ≤ 300 |
| `validerReglages(s)` | taux dans `TAUX_LIMITES` ; `seuilAlertePub` dans ]0, 1] ; `primes.mode ∈ MODES_PRIMES` (`valeur_inconnue`) ; barèmes `primes.bareme` et `primes.classique.bareme` de 1 à 4 paliers (`primes.classique.encadrement.bareme` de 0 à 4), `min` > 0 strictement croissants, `primeDzd` ≥ 0 ; `classique.tarifTacheDzd`, `encadrement.tarifTacheDzd`, `encadrement.objectifPrimeDzd` int ≥ 0 ; `encadrement.actif` booléen ; `0 ≤ pctMin ≤ pctMax ≤ 100` ; heures de passation valides et `debut < fin` |
| `validerUtilisateur(s)` | `email` contient `@`, `nom`, `role ∈ ROLES`, `membre` null ou ∈ EXECUTANTS, `langue`, `motDePasse` ≥ 8 caractères à la création |

### 7.7 `debts.js`
| Signature | Sémantique |
|---|---|
| `soldeClient(client, operations, ventes, encaissements) → int` | Formule du §6.1. Filtre lui-même sur `clientId === client.id`. |
| `soldesClients(clients, operations, ventes, encaissements) → Map<clientId, int>` | Même calcul pour tous, en un seul passage (complexité O(n)). |
| `nouveauSolde(client, deltaDzd: int, today: Jour) → {soldeDzd: int, detteDepuis: Jour\|null}` | `soldeDzd = client.soldeDzd + delta`. Règle `detteDepuis` du §6.1. |
| `ecartsSoldes(clients, soldes: Map) → Array<{clientId, stocke: int, recalcule: int, ecart: int}>` | Clients avec `stocke ≠ recalcule`, triés par `|ecart|` décroissant. |
| `resteAEncaisser(clients) → int` | Σ `max(0, soldeDzd)`, clients non archivés. |
| `ancienneteJours(client, today) → int\|null` | `max(0, joursEntre(detteDepuis, today))`, `null` si pas de dette. |
| `tranche(jours: int) → 'douce'\|'ferme'\|'urgente'` | 0–7 douce, 8–30 ferme, > 30 urgente. |
| `estARelancer(client, today, ecartJours) → bool` | `soldeDzd > 0` et `!archive`, et pas de promesse en cours (`promesse` null, ou `promesse.date < today`), et (`derniereRelance` null ou `joursEntre(derniereRelance, today) ≥ ecartJours`). |
| `clientsARelancer(clients, today, ecartJours) → Array<{client, soldeDzd, jours: int\|null, tranche, promesseDepassee: bool, plafondDepasse: bool}>` | Clients `estARelancer`, triés par `soldeDzd` décroissant puis `nom`. `promesseDepassee = promesse && promesse.date < today`. `plafondDepasse = creditMaxDzd > 0 && soldeDzd > creditMaxDzd`. |
| `doublonEncaissement(saisie, encaissements, {now, doublonMinutes}) → {encaissementId, minutes, n}\|null` | Décision D4 : même `clientId`, même `montantDzd`, même `caisse`, `createdAt ≥ now − doublonMinutes*60000`. Avertissement confirmé à l'écran (fiche client et Argent › Reçu), jamais un blocage. |
| `controleEncaissement(client, montantDzd) → {confirmations: string[], avanceDzd: int}` | `client.soldeDzd ≤ 0` → `['avance']` ; `montantDzd > soldeDzd > 0` → `['depasse_dette']`. `avanceDzd = max(0, montantDzd − max(0, soldeDzd))`. |
| `historiqueClient(client, operations, ventes, encaissements) → Array<Ligne>` | `Ligne = {date, ts, type: 'ouverture'\|'operation'\|'vente'\|'encaissement', ref: {col, id}\|null, libelle, debitDzd: int, creditDzd: int, soldeDzd: int, statut?: string}`. Ligne d'ouverture si `soldeOuvertureDzd ≠ 0` (date `''`, débit si > 0, crédit si < 0). Les opérations en `probleme` apparaissent avec débit 0. Tri : `date`, puis `ts` (`createdAt`), puis `id`. Le solde se cumule ; le dernier solde vaut `soldeClient`. |
| `messageRelance(client, {today, nomEntreprise, gabarits}) → string` | Gabarit `gabarits[tranche]` (clés i18n `relance.douce/ferme/urgente`), variables `{client} {montant} {jours} {agence}`. |

Exemple (testable) : ouverture 5 000 ; opération A 30 000 (`lance`, sans paiement) ; opération B 10 000 + encaissement 10 000 ; opération C 8 000 « payée avec l'avance » (rien d'encaissé) ; opération D 4 000 en `probleme` ; encaissement 12 000 → `soldeClient = 5000 + 30000 + 10000 + 8000 − 10000 − 12000 = 31000`.
`nouveauSolde({soldeDzd: 0, detteDepuis: null}, 20000, '2026-12-17') = {soldeDzd: 20000, detteDepuis: '2026-12-17'}` ; puis `−25000` → `{soldeDzd: −5000, detteDepuis: null}`.

### 7.8 `ledger.js` (caisses)
Types :
```
Ligne = { date: Jour, ts: Ms, caisse: 'liquide'|'baridimob'|'usdt', entree: int≥0, sortie: int≥0,
          valeurDzd: int≥0, type: 'ENC'|'DEP'|'ACH'|'OPE'|'AJU'|'TRF', ref: {col, id}, libelle: string }
Soldes = { liquide: int /*DZD*/, baridimob: int /*DZD*/, usdt: int /*centimes*/ }
```
`entree`/`sortie` s'expriment dans l'unité de la caisse. `valeurDzd` est la valeur en DZD de la ligne : ENC et DEP → `montantDzd` ; ACH (les 2 lignes) → `totalDzd` ; OPE → `usdCentsVersDzd(budgetUsdCents, tauxAchat)` ; AJU en DZD → `|montant|`, AJU en usdt → 0 ; TRF → `montant`.

| Signature | Sémantique |
|---|---|
| `lignesCaisse({encaissements=[], depenses=[], achatsUsd=[], operations=[], mouvementsCaisse=[]}, {depuis: Jour\|null}) → Ligne[]` | Table du §6.2. Exclut `source === 'import'` et `date < depuis` (pour OPE, la date est `jourExecution`). `ts` = `createdAt` (pour OPE : `dateExecution`). Tri : `date`, `ts`, `ref.id`. |
| `ouvertureDepuisReglages(caisses) → Soldes` | `{liquide: liquideDzd, baridimob: baridimobDzd, usdt: usdtCents}` |
| `soldes(ouverture: Soldes, lignes) → Soldes` | ouverture + Σ (entrée − sortie) par caisse |
| `livre(lignes, caisse, ouvertureCaisse: int) → Array<Ligne & {solde: int}>` | Lignes de la caisse avec solde cumulé |
| `flux(lignes, du, au) → {entreesDzd, sortiesDzd, achatsUsdDzd, netDzd}` | `entreesDzd` = Σ `valeurDzd` des ENC ; `sortiesDzd` = Σ `valeurDzd` des DEP (**dépenses en USDT comprises**, décision D5) ; `achatsUsdDzd` = Σ `valeurDzd` des ACH côté DZD ; `netDzd = entrees − sorties` (sans les achats USD ni les OPE) |
| `ecartComptage(theorique: int, compte: int\|null) → {ecart: int\|null, conforme: bool}` | `ecart = compte − theorique` ; `conforme = ecart === 0` ; `compte` null → `{ecart: null, conforme: true}` |
| `alertesCaisses(soldes) → Array<{caisse, code: 'negatif'}>` | |
| `valeurTotaleDzd(soldes, tauxAchat) → int` | `liquide + baridimob + usdCentsVersDzd(usdt, tauxAchat)` |

Exemple (testable, ouverture 0) : encaissement 10 000 baridimob ; opération lancée prix 30 000, budget 10 000 c (100 $), taux 250, avec encaissement 30 000 liquide ; opération `probleme` 5 000, budget 2 000 c, sans paiement ; dépense 2 000 liquide ; achat 50 000 c à 240 (`totalDzd` 120 000, baridimob) ; dépense usdt 1 000 c (`montantDzd` 2 550) → `soldes = {liquide: 28000, baridimob: −110000, usdt: 39000}` (390,00 $). `flux` = `{entreesDzd: 40000, sortiesDzd: 4550, achatsUsdDzd: 120000, netDzd: 35450}`.

### 7.9 `expenses.js` et `resultat.js`
`expenses.js` :
| Signature | Sémantique |
|---|---|
| `estCategoriePaie(c) → bool` | |
| `totalParCategorie(depenses, du, au) → Array<{categorie, totalDzd, n}>` | Tri par total décroissant |
| `depensesChargesFixes(chargesFixes, mois: Mois, existantes: Depense[]) → Array<{id, ...Depense}>` | Pour chaque charge `actif`, une dépense d'id `cf_{chargeId}_{mois}`, datée `{mois}-{jour sur 2 chiffres}`, avec `categorie`, `libelle`, `caisse`, `montantDzd`, `montantUsdCents: 0`, `chargeFixeId`, et `employeId`, `periode`, `avanceId` à `null`, `note: ''`. Les ids déjà présents dans `existantes` sont omis (idempotence). |
| `valeurDepenseUsdt(usdCents, tauxAchat) → int` | `usdCentsVersDzd` (pré-remplit `montantDzd` d'une dépense en USDT) |
| `budgetsCategories(depenses, budgets, du, au) → Array<{categorie, plafondDzd, depenseDzd, resteDzd, pct, etat}>` | Une ligne par catégorie (hors paie) ayant un plafond entier > 0 dans `budgets` (`settings.budgetsDepenses`). `pct` = arrondi de `depense / plafond × 100` ; `etat` : `ok`, `alerte` (≥ 80 %, `SEUIL_ALERTE_BUDGET`) ou `depasse` (> 100 %). Affiché dans Argent › Dépensé. |

`resultat.js` :
| Signature | Sémantique |
|---|---|
| `resultatPeriode({operations, ventes, depenses}, du, au) → {caDzd, coutDzd, margeBruteDzd, depensesDzd, resultatDzd, nbSponsoring, nbVentes, margePct: number\|null}` | Formules du §6.3. Le coût se calcule ligne par ligne (`usdCentsVersDzd` par opération), puis on additionne. `margePct = round1(margeBrute*100/CA)`, `null` si CA = 0. `round1(x) = arrondi(x*10)/10`. |
| `rentabiliteParGroupe(operations, du, au, cle: 'offreId'\|'clientId'\|'comptePubId'\|'executePar') → Array<{cle, caDzd, coutDzd, margeDzd, pct, n}>` | Opérations réalisées de la période ; `pct` null si CA = 0 ; tri par marge décroissante |

Exemple : opération 30 000 DA, 10 000 c, taux 250 ; vente studio 5 000 ; dépense 2 000 ; dépense usdt 1 000 c valant 2 500 → `{caDzd: 35000, coutDzd: 25000, margeBruteDzd: 10000, depensesDzd: 4500, resultatDzd: 5500}`.

**Lot 35 (D35) — fonctions AJOUTÉES, les précédentes ne changent pas :**
| Signature | Sémantique |
|---|---|
| `beneficesEncaisseEtAvecDettes({operations, ventes, depenses, encaissements}, du, au, creancesDzd\|null) → {encaisseDzd, nbEncaissements, coutDzd, depensesDzd, beneficeEncaisseDzd, creancesDzd, beneficeAvecDettesDzd\|null}` | `beneficeEncaisse` = Σ encaissements réels de la période (`montantDzd`) − coût (mêmes opérations réalisées que `resultatPeriode`) − dépenses ; `beneficeAvecDettes` = `beneficeEncaisse` + créances (`null` si les créances n'ont pas pu être lues) |
| `creancesFinPeriode({clients, operations, ventes, encaissements}, au) → {creancesDzd, nbClients}` | Σ `max(0, solde du client à la fin de la période)` ; solde à `au` = `client.soldeDzd` (cache) − mouvements POSTÉRIEURS à `au` calculés par `debts.soldesClients` (opérations par `date` de commande, ventes et encaissements par `date`) |

### 7.10 `usd-purchases.js`
| Signature | Sémantique / exemple |
|---|---|
| `totalDzdAchat(usdCents, taux) → int` | `usdCentsVersDzd`. `(50000, 255)=127500` |
| `tauxActuel(achatsUsd, tauxParDefaut) → number` | Taux du dernier achat (tri `date` décroissante, puis `createdAt` décroissant) avec `taux > 0`, sinon `tauxParDefaut` |
| `tauxMoyen(achatsUsd, du, au) → number\|null` | `round2(Σ totalDzd * 100 / Σ usdCents)` sur les achats de la période dont le taux est dans `TAUX_LIMITES` |
| `controleTaux(taux) → 'ok'\|'inhabituel'\|'impossible'` | hors `TAUX_LIMITES` → impossible ; hors `TAUX_PLAUSIBLE` (240–265) → inhabituel (l'écran demande confirmation) ; hors `TAUX_LIMITES` (100–1000) → impossible (refusé) |
| `avertissementsAchat(saisie) → string[]` | `'taux_inhabituel'` ; `'gros_montant'` si `usdCents > 500000` (5 000 $) |
| `tauxDeAchat(dzd, usdCents) → number` | Lot 35 : `round2(dzd × 100 / usdCents)` en une division entière. `(500000, 196998) = 253,81` |
| `totalCoherent(usdCents, taux, totalDzd) → bool` | Lot 35 : `|totalDzd − totalDzdAchat| ≤ ⌈usdCents/20000⌉ + 1` (écart dû à l'arrondi du taux) |
| `achatParReference(achatsUsd, reference, exceptId?) → achat\|null` | Lot 35 : premier achat de même `reference` (hors `exceptId`) ; achats sans référence ignorés |

### 7.11 `ad-accounts.js`
| Signature | Sémantique / exemple |
|---|---|
| `ratioSeuil(compte) → number\|null` | `soldeDuUsdCents / seuilUsdCents` ; `null` si seuil null ou ≤ 0, ou dû null |
| `etatCompte(compte, seuilAlerte = 0.8) → 'seuil_absent'\|'a_payer'\|'proche'\|'ok'` | ratio null → seuil_absent ; ≥ 1 → a_payer ; ≥ seuilAlerte → proche ; sinon ok |
| `pourcentAffiche(ratio) → int` | `Math.floor(max(0, ratio)*100)` ; la jauge affiche `min(100, …)` |
| `comptesEnAlerte(comptes, seuilAlerte = 0.8) → Array<{compte, ratio, etat}>` | Comptes `actif` avec ratio ≥ seuilAlerte, triés par ratio décroissant |
| `apresPaiement(compte, usdCents) → int` | `max(0, soldeDuUsdCents − usdCents)` |
| `centimesMeta(balance: string\|number, devise: string) → int\|null` | Le solde Meta est en unités mineures ; devises sans centimes (`CLP COP CRC HUF ISK IDR JPY KRW PYG TWD VND`) → ×100. Illisible → null. `('8500','USD')=8500`, `('8500','JPY')=850000` |
| `lirePixels(texte) → {pixels: Array<{nom, idPixel, plateforme}>, erreurs: Array<{ligne: int, texte}>}` | Une ligne `nom ; ID ; plateforme` (séparateur `;` ou tabulation). ID `^[A-Za-z0-9]{8,32}$`. Plateforme `tiktok` si la 3e colonne contient « tik » (insensible à la casse) ou si l'ID contient une lettre, sinon `meta`. Lignes vides ignorées. Doublons (plateforme + ID) éliminés. |

Exemple : `{soldeDuUsdCents: 8500, seuilUsdCents: 10000}` → ratio 0,85, état `proche`, 85 %.

### 7.12 `operations.js` — sponsoring
Transitions autorisées (`TRANSITIONS`) :
```
en_attente → lance | probleme
lance      → verifie | probleme
verifie    → termine | probleme
probleme   → en_attente | lance          (relance après correction)
termine    → (aucune, sauf correction admin via metier.modifierOperation)
```

| Signature | Sémantique |
|---|---|
| `peutPasser(de, vers) → bool` | Selon `TRANSITIONS` |
| `nouvelleOperation(saisie, {uid, now, today}) → Omit<Operation,'id'>` | Construit le document complet (tous les champs, `null` par défaut). `saisie = {clientId, clientNom, offreId, libelle, plateforme, comptePubId, prixDzd, budgetUsdCents, tauxAchat, dureeJours, executePar, commandeLe?, note?, lanceMaintenant: bool, dateExecution?: Ms}`. Résultat : `statut = lanceMaintenant ? 'lance' : 'en_attente'`, `enregistrePar = createdBy = updatedBy = uid`, `date = today`, `commandeLe = saisie.commandeLe ?? now`, `jourExecution = jourDe(dateExecution)` ou null, `nbErreurs = 0`, `stockUsd = true`, `source = 'app'`, `createdAt = updatedAt = now`. **Ne donne jamais de valeur par défaut à `executePar`** : absent → `ErreurMetier('executant_requis')`. |
| `transitionOperation(op, vers, {uid, now, membreConnecte?: slug\|null, verifiePar?, motif?, dateExecution?}) → Patch` | Lève `ErreurMetier('transition_interdite')` si `!peutPasser`. Le patch contient toujours `statut`, `updatedAt: now`, `updatedBy: uid`. Selon la cible : **→ lance** : `dateExecution` requise (`date_execution_requise`), ≤ now + 5 min (`date_future`), pose `jourExecution`. **→ verifie** : `verifiePar` requis (`verificateur_requis`), ∈ EXECUTANTS, ≠ `op.executePar` (`verificateur_identique`), et égal à `membreConnecte` quand celui-ci n'est pas null (`refuse`) ; pose `verifieParUid = uid`, `verifieLe = now`. **→ probleme** : `motif` non vide, 200 caractères au plus (`motif_requis`) ; pose `erreur = {motif, le: now, parUid: uid}` et `nbErreurs = op.nbErreurs + 1`. **→ termine** : exige `op.verifiePar` (`verificateur_requis`) et pose `termineLe = now`. **probleme → en_attente** : `dateExecution = jourExecution = verifiePar = verifieParUid = verifieLe = null`. **probleme → lance** : comme « → lance », et remet la vérification à null. `erreur` et `nbErreurs` restent (historique). |
| `effetDette(op, patch) → int` | Variation du solde client causée par la transition : entrée en `probleme` → `−prixDzd` ; sortie de `probleme` → `+prixDzd` ; sinon 0 |
| `campagne(op, today) → {debut: Jour, dernierJour: Jour, etat: 'a_venir'\|'en_cours'\|'finie', joursRestants: int}\|null` | `null` sans `jourExecution`. `debut = jourExecution` ; `dernierJour = ajouterJours(debut, dureeJours − 1)` (décision D3) ; `etat` : `today < debut` → a_venir, `today > dernierJour` → finie, sinon en_cours ; `joursRestants = max(0, joursEntre(today, dernierJour))` |
| `campagnesARenouveler(operations, today, {joursAvant = 2, joursApres = 7}) → Array<{operation, clientId, clientNom, libelle, dernierJour, etat: 'bientot'\|'finie', joursRestants, joursDepuisFin}>` | Sponsorings `lance`, `verifie` ou `termine` dont la campagne finit dans ≤ `joursAvant` jours ou est finie depuis ≤ `joursApres` jours. Une ligne par client et offre (la plus récente) ; elle disparaît dès qu'une commande plus récente (non `probleme`) existe pour la même offre. Tri par dernier jour. Alimente Clients › « À renouveler » (`data/chargements.chargerARenouveler`) et la ligne `renouveler` de `aFaire`. |
| `avertissementsOperation(saisie, {operations, client, reglages, now}) → Array<{code, vars}>` | `'doublon'` : même `clientId`, même `prixDzd`, même `offreId` (ou même `normaliser(libelle)` si `offreId` est null), `createdAt ≥ now − doublonMinutes*60000`. `'marge_faible'` : `margeParDollar < margeMinDzdParUsd`. `'vente_a_perte'` : `prixDzd < usdCentsVersDzd(budget, taux)`. `'plafond_depasse'` : `creditMaxDzd > 0` et `soldeDzd + prixDzd − paiementImmediat > creditMaxDzd`. `'avance_insuffisante'` est réservé. |
| `delaiLancementMinutes(op) → int\|null` | `max(0, minutesEntre(commandeLe, dateExecution))`, `null` sans `dateExecution` |
| `estTracable(op) → bool` | `executePar ∈ EXECUTANTS` et `enregistrePar` non vide et `dateExecution` entier et `verifiePar ∈ EXECUTANTS` et `verifiePar ≠ executePar` et `verifieLe` entier et (`nbErreurs === 0` ou `erreur.motif` non vide) |
| `indicateurs({operations, reclamations, services}, {du, au, executePar = null}) → Indicateurs` | Voir ci-dessous |
| `performanceMembres({operations, reclamations, tachesPerf}, {du, au}) → Array<{membre, executes, erreurs, tauxErreurPct, verificationsFaites, taches, reclamations}>` | Une ligne par EXECUTANT. `verificationsFaites` = opérations avec `verifiePar === membre` et `verifieLe` dans la période. `taches` = `bonuses.tachesParEmploye` sur la période. |

`Indicateurs` (périmètre : `E` = opérations dont `jourExecution ∈ [du, au]`, avec en plus `executePar === filtre` si un filtre est donné ; sans filtre, les opérations `'inconnu'` sont exclues) :
```
{
  executes: |E|,                                              // sponsoring exécutés
  enErreur: |{o ∈ E : o.nbErreurs > 0}|,
  tauxErreurPct: |E| ? round1(enErreur*100/|E|) : null,       // taux d'erreur
  delai: { n, moyenneMin: int|null, medianeMin: int|null },   // délai de lancement, sur E avec source 'app'
  verifiees: |{o ∈ E : verifiePar ∈ EXECUTANTS, ≠ executePar, verifieLe entier}|,
  verifieesPct: |E| ? round1(verifiees*100/|E|) : null,       // vérifications tracées
  enAttenteFinService: { rapports: n, total: Σ nbEnAttenteFin, dernier: int|null },
        // services de la période (et du membre si filtre) ; dernier = celui au plus grand jour puis updatedAt
  tracables: |{o ∈ E : estTracable(o)}|,
  tracablesPct: |E| ? round1(tracables*100/|E|) : null,       // traçabilité complète
  reclamations: { total, ouvertes }                           // reclamations.date ∈ période (filtre sur executePar si donné)
}
```
Moyenne = `arrondi(Σ/n)`. Médiane : valeur du milieu après tri ; pour n pair, `arrondi((a + b) / 2)`.

Exemple : 4 opérations exécutées le 2026-12-17 par Douaa, délais 10, 20, 30, 100 min, dont une passée une fois en problème et 3 vérifiées par Ryma → `executes 4, enErreur 1, tauxErreurPct 25, delai {n:4, moyenneMin 40, medianeMin 25}, verifiees 3, verifieesPct 75`.
Campagne : `jourExecution '2026-12-10'`, `dureeJours 7` → `dernierJour '2026-12-16'`. Le 16 : `en_cours`, `joursRestants 0` (« se termine aujourd'hui »). Le 17 : `finie`.

### 7.13 `services.js` — fin de service et passation
| Signature | Sémantique |
|---|---|
| `etatPassation(now: Ms, {debut, fin}, aRapport: bool) → 'avant'\|'maintenant'\|'en_retard'\|'faite'` | `aRapport` → faite ; `heureDe(now) < debut` → avant ; `< fin` → maintenant ; sinon en_retard |
| `preparerRapport({jour, membre, uid, now, operations, soldesTheoriques: Soldes, caisseComptee, compteRendu, problemes, passation}) → Omit<Service,'id'>` | `nbLances` = opérations avec `executePar === membre` et `jourExecution === jour`, statut ≠ en_attente ; `enAttenteFin` = ids des opérations `en_attente`, triés ; `caisseTheorique` vient des soldes ; `ecart` via `ledger.ecartComptage` ; `ecartTraite = false` ; métadonnées complètes |
| `idService(jour, membre) → string` | `` `${jour}_${membre}` `` |

### 7.14 `payroll.js` — paie
```
FichePaie = { employeId, mois, baseDzd, primeEquipeDzd, primesManuellesDzd, joursAbsence, retenueAbsenceDzd,
              retenueAvancesDzd, brutDzd, netDzd, payeDzd, resteDzd,
              statut: 'rien'|'non_paye'|'partiel'|'trop_paye'|'solde' }
```
| Signature | Sémantique |
|---|---|
| `joursAbsenceNonJustifies(absences, employeId, mois) → int` | Absences du mois de cet employé avec `!justifiee` (une par jour au plus, par construction de l'id) |
| `retenueAvance(avance, mois) → int` | 0 si `!actif`, si `mois ≥ arretMois`, ou si `mois` est hors de `[debut, debut + mois − 1]`. Sinon, avec `k` = rang du mois (0-based), `b = floor(montant / n)`, `r = montant − b*n` : `b + (k < r ? 1 : 0)`. La somme des retenues égale exactement le montant. `30000/3` → 10000 ×3 ; `10000/3` → 3334, 3333, 3333 |
| `fichePaie({employeId, mois, salaireBaseDzd, primeEquipeDzd, depenses, absences, avances}) → FichePaie` | `primesManuelles` = Σ dépenses `prime` (employé, `periode === mois`) ; `paye` = Σ dépenses `salaire` + `acompte` + `prime` (employé, période) ; `retenueAbsence = arrondi(base * jours / 30)` (décision D6) ; `retenueAvances` = Σ `retenueAvance` ; `brut = base + primeEquipe + primesManuelles` (`primeEquipeDzd` = `primeDzd` de `bonuses.calculerPrimes`, dans le mode réglé : Équipe ou classique) ; `net = max(0, brut − retenueAbsence − retenueAvances)` ; `reste = net − paye`. Statut : `net = 0` et `paye = 0` → rien ; `paye = 0` → non_paye ; `reste > 0` → partiel ; `reste < 0` → trop_paye ; sinon solde. Les dépenses `avance_salaire` ne comptent pas dans `paye`. |
| `ficheFigee(ligne: FichePaie, depenses) → FichePaie` | Garde base, primes et retenues figées ; recalcule `payeDzd`, `resteDzd` et `statut` à partir des dépenses ; une prime versée après le gel s'ajoute au net |
| `avertissementPaiement(fiche, montantDzd, categorie) → 'depassement'\|null` | `categorie ∈ {salaire, acompte}` et `payeDzd + montant > netDzd` |

Exemple : base 40 000 ; 2 absences non justifiées → `arrondi(2666,67) = 2667` ; prime d'équipe 5 000 ; avance 30 000 sur 3 mois en cours → 10 000 ; brut 45 000 ; net 32 333 ; payé 20 000 → partiel, reste 12 333.

### 7.15 `bonuses.js` — tâches et primes (mode Équipe ou classique)
Le réglage `primes.mode` choisit le calcul : `'equipe'` (défaut) ou `'classique'` (règles de l'ancien CRM). `calculerPrimes` est le point d'entrée unique ; son `primeDzd` est passé à `payroll.fichePaie` comme `primeEquipeDzd`, quel que soit le mode.

| Signature | Sémantique |
|---|---|
| `tachesParEmploye(operations, tachesPerf, du, au) → Map<employeId, int>` | +1 par opération réalisée (`STATUTS_REALISES`) avec `jourExecution ∈ [du, au]`, comptée pour `executePar` (l'id employé est égal au slug) ; + Σ `nombre` des `tachesPerf` de la période. `'inconnu'` est ignoré. |
| `primePalier(points, bareme) → int` | `primeDzd` du plus haut palier avec `points ≥ min` (barème trié par `min`), sinon 0 |
| `primesEquipe({employes, taches: Map, bareme, pctMin, pctMax, objectifs?}) → Map<employeId, {own, points, role: 'chef'\|'membre'\|'seul', chefId: string\|null, pct: number\|null, primeDzd}>` | **Chef** = employé actif ayant au moins un subordonné direct actif (`chefId` = lui). `points(chef) = own + own de tous ses descendants actifs` (parcours protégé contre les cycles : un id déjà visité est ignoré). `prime(chef) = primePalier(points)`, 0 si `sansPrime`. **Membre** = a un chef, n'est pas chef : `facteur = objectifMensuel > 0 ? min(1, own/objectif) : 0`, `pct = round1(pctMin + (pctMax − pctMin)*facteur)`, `prime = arrondi(prime(chef direct) * pct / 100)`, 0 si `sansPrime`. **Seul** (ni chef ni membre) → prime 0. Les tâches sans employé connu ne comptent pour personne. |
| `simulation(pointsEquipe, nbMembres, pctMoyen, bareme) → {primeChef, primeMembre, coutTotal}` | `coutTotal = primeChef + primeMembre × nbMembres` (mode Équipe) |
| `primeClassique(taches: int, {tarifTacheDzd, bareme}) → {gainDzd, primeDzd}` | `gainDzd = taches × tarifTacheDzd` (1 700 par défaut) ; `primeDzd = primePalier(gainDzd, bareme)` (barème en DZD de gain, `≥` inclusif) |
| `primeEncadrement(employeId, {employes, taches: Map, encadrement, objectifs?}) → {tachesEquipe, objectifEquipe, tarifDzd, palierDzd, objectifDzd, totalDzd}` | Tout à 0 si `!encadrement.actif` (défaut) ou si l'employé n'est pas un responsable actif. `tachesEquipe` = Σ tâches de tous ses **descendants** actifs (pas les siennes ; cycles ignorés) ; `tarifDzd = tachesEquipe × encadrement.tarifTacheDzd` ; `palierDzd = primePalier(tachesEquipe, encadrement.bareme)` (barème en tâches) ; `objectifEquipe` = Σ `objectifMensuel` des descendants ; `objectifDzd = encadrement.objectifPrimeDzd` si `objectifEquipe > 0` et `tachesEquipe ≥ objectifEquipe`, sinon 0 ; `totalDzd = arrondi(tarif + palier + objectif)` |
| `primesClassique({employes, taches: Map, classique, objectifs?}) → Map<employeId, {own, gainDzd, primePerfDzd, encadrementDzd, tachesEquipe, role: 'chef'\|'seul', primeDzd}>` | Pour chaque employé actif : `primePerfDzd = primeClassique(own).primeDzd`, `encadrementDzd = primeEncadrement(id).totalDzd`, `primeDzd = primePerf + encadrement` ; tout à 0 si `sansPrime` |
| `calculerPrimes({employes, taches: Map, primes: Reglages.primes, objectifs?}) → Map<employeId, {mode, primeDzd, …détail}>` | `primes.mode === 'classique'` → `primesClassique` avec `primes.classique` ; sinon (y compris mode absent ou inconnu) → `primesEquipe` avec `primes.bareme/pctMin/pctMax`. Chaque entrée reçoit `mode` |

Exemple (barème par défaut) : Ryma chef (own 100) avec Douaa (own 80, objectif 100) et Wissem (own 70, objectif 0) → points 250 → Ryma 8 000 ; Douaa : facteur 0,8 → 74 % → 5 920 ; Wissem : 50 % → 4 000.
Exemple (mode classique, défauts) : 88 tâches × 1 700 = 149 600 → 0 ; 89 → 151 300 → 5 000 ; 148 → 251 600 → 8 000 ; 206 → 350 200 → 12 000. Encadrement (`actif`, tarif 100, barème 50 → 2 000 / 100 → 4 000, objectif 3 000) : descendants 40 + 30 tâches, objectifs 40 + 30 → 7 000 + 2 000 + 3 000 = 12 000.

### 7.20 `evaluation-primes.js` — primes mensuelles évaluées (s'ajoute à §7.15, ne le remplace pas)
Employés évalués : actifs, sans `sansPrime`, dont `primesEvaluees.postes[id]` vaut `gerante` ou `media_buyer` (défaut : Wissem gérante ; Douaa, Ryma, Ali media buyers juniors ; le dirigeant n'a pas de prime). Mois `AAAA-MM`, données du mois (jour d'exécution, date de réclamation, date d'absence).

| Critère (score 0–100, entier) | Mesure (données du CRM) | Formule |
|---|---|---|
| qualite | `executes` = opérations de l'employé avec `jourExecution` dans le mois (tous statuts) ; `erreurs` = celles avec `nbErreurs > 0` **non exclues** + réclamations `executePar = id` (hors cible `compte`, non exclues, sans double compte avec une opération déjà en erreur) | `scoreInverse(erreurs×100/executes, tauxErreurBon, tauxErreurMax)` ; `executes = 0` → non mesurable |
| productivite | `volume` = `bonuses.tachesParEmploye` (sponsorings réalisés + tâches manuelles, même comptage que §7.15) ; objectif = `employes.objectifMensuel`, sinon `objectifs[poste]`, sinon **relatif** (moyenne des media buyers ; × `partObjectifGerante` % pour la gérante) ; `objectifEffectif = arrondi(objectif × (joursOuvres − jours d'absence) / joursOuvres)` | `min(100, arrondi(volume×100/objectifEffectif))` ; objectif 0 → non mesurable |
| assiduite | absences **non justifiées** (`absences.justifiee == false`), retards saisis | `max(0, 100 − penaliteAbsence×nj − penaliteRetard×retards)` ; une absence justifiée ne coûte rien (elle réduit seulement l'objectif) |
| verifications (gérante) | sponsorings réalisés du mois (tous exécutants connus) vérifiés (`verifiePar`) | `scoreLineaire(%vérifiés, verifBas, verifHaut)` |
| suivi (gérante) | réclamations du mois réglées / total | `arrondi(100×réglées/total)` ; 0 réclamation → non mesurable |
| equipe (gérante) | moyenne des scores `productivite` des media buyers | `arrondi(moyenne)` |

`scoreBrut = arrondi(Σ poids×score / Σ poids)` sur les critères **mesurables** (les poids des critères non mesurables sont redistribués) ; si aucun critère de travail (tout sauf l'assiduité) n'est mesurable → 0 (`manquants: ['aucune_mesure']`). `total = borne(scoreBrut + borne(ajustement, ±ajustementMax), 0, 100)`. `palier = palierDe(total, paliers, palierMax[poste])` (0 = sous le palier 1 → **pas de prime**) ; `primeCalculee = borne(paliers[palier−1].primeDzd, primeMin, primeMax)`.

| Signature | Sémantique |
|---|---|
| `reglageEvaluation(reglages) → primesEvaluees` | défauts + document |
| `posteDe(employe, pe) → 'gerante'\|'media_buyer'\|null` | |
| `scoreLineaire(x, bas, haut)`, `scoreInverse(x, bon, max) → int` | linéaires bornés 0–100 |
| `palierDe(total, paliers, palierMax) → 0..4` | seuils inclusifs |
| `budgetPrimes(beneficeDzd, pct) → int` | `floor(bénéfice × pct / 100)`, 0 si bénéfice ≤ 0 |
| `beneficeReelMois({operations, ventes, depenses}, mois) → {resultatDzd, primesPayeesDzd, beneficeDzd}` | `resultatPeriode` du mois + dépenses `prime` du mois (réintégrées : pas de circularité) |
| `plafonner(lignes, budget, {primeMinDzd, arrondiDzd}) → {lignes[+primeFinaleDzd], totalCalculeDzd, totalFinalDzd, regle, plafonne, partConserveePct}` | Total ≤ budget → `aucune`. Budget ≥ Σ minimums garantis (`min(prime, primeMin)` des primes > 0) → `reduction_au_dessus_minimum` : `final = g + versLeBas(floor((p − g)(B − G)/(T − G)), arrondi)`. Sinon → `reduction_totale` : `final = versLeBas(floor(p×B/T), arrondi)` (le plafond prime sur le minimum). Garanties : Σ ≤ budget, `final ≤ p ≤ primeMax`, ordre conservé, entiers |
| `evaluerEmployes({mois, employes, operations, reclamations, tachesPerf, absences, saisies, reglage}) → Ligne[]` | `Ligne = {employeId, nom, poste, mesures, scores, poids, scoreBrut, ajustement, total, palier, palierPlafonne, primeCalculeeDzd, manquants}` |
| `evaluerMois({…, beneficeDzd}) → {mois, lignes[+primeFinaleDzd], budget}` | `budget = {beneficeDzd, pctBudget, budgetDzd, totalCalculeDzd, totalFinalDzd, margeDzd, regle, plafonne, partConserveePct}` |
| `erreursValidation(evaluation, saisies) → [{employeId, code}]` | `justification_requise` (< `LONGUEUR_MIN_JUSTIFICATION` = 10 caractères), `aucun_employe` |
| `validerSaisiesEvaluation(saisies)`, `normaliserSaisies(saisies, {anciennes, uid, now})` | contrôle / forme complète ; trace `justifieLe/ParUid` quand le texte change |
| `resultatAFiger(evaluation, pe)` | objet simple à stocker (entiers) |
| `primesPourPaie(doc) → Map\|null` | primes finales si `etat == 'valide'`, sinon `null` |
| `historique(docs)` | mois décroissants : état, budget, total, lignes |

Exemple (tests/unit/evaluation-primes.test.js, données fictives) : primes calculées 6 000 + 12 000 + 12 000 + 0 = 30 000 ; bénéfice 600 000 → budget 90 000, aucune réduction ; bénéfice 150 000 → budget 22 500, G = 7 500, part conservée 66,7 % → 4 800 / 8 800 / 8 800 / 0 = 22 400.
**Paie** : si `primesEvaluees.utiliserPourPaie` (faux par défaut), la paie prend `primesPourPaie` du mois (0 tant que le mois n'est pas validé) à la place de `calculerPrimes`. Sinon rien ne change.
**Écran** : `#/equipe/evaluation` (admin, `SOUS_ROUTES_ADMIN`), lien depuis Équipe › Primes (l'accueil d'Équipe garde ses 7 entrées). Écritures : `metier.enregistrerEvaluationPrimes(mois, saisies)`, `validerEvaluationPrimes(mois, {saisies, resultat})`, `rouvrirEvaluationPrimes(mois, motif)` (journal `primes.evaluation|valider|rouvrir`). Lecture : `chargements.chargerEvaluation(mois)` (= `chargerEquipe` + ventes et dépenses du mois + toutes les évaluations).

### 7.16 `dashboard.js`
| Signature | Sémantique |
|---|---|
| `chiffresAccueil({today, encaissements, clients, operations, comptesPub, reglages, aDecider: Array}) → Chiffres` | `Chiffres = { encaisse: {jourDzd, moisDzd}, aEncaisser: {totalDzd, nbARelancer}, sponsoring: {lancesAujourdhui, enAttente}, pub: {nbAlerte}, aDecider: {nb} }`. Formules du §6.4. Le tableau `encaissements` peut contenir plus que le mois en cours : la fonction filtre elle-même. |
| `casADecider({today, operations, clients, reclamations, services, reglages}) → Array<Cas>` | `Cas = {type, ref: {col, id}, cle: string (i18n), vars: object, date: Jour}`. Types, dans cet ordre : `operation_probleme` (statut probleme) ; `reclamation_ouverte` ; `credit_depasse` (`creditMaxDzd > 0` et `soldeDzd > creditMaxDzd`) ; `marge_faible` (opération `en_attente` avec `margeParDollar < margeMinDzdParUsd`) ; `ecart_caisse` (service avec un écart ≠ 0 et `!ecartTraite`). Tri à l'intérieur d'un même type : le plus ancien d'abord. |
| `aFaire({now, today, membre: slug\|null, operations, clients, comptesPub, servicesDuJour, reglages, max = 20}) → Array<Tache>` | `Tache = {type, priorite: int, ref: {col, id}\|null, cle, vars}`, triées par `priorite` puis ancienneté. Priorités : 1 `passation` (si `membre` est donné et `etatPassation ∈ {maintenant, en_retard}`) ; 2 `lancer` (opérations `en_attente`, les plus anciennes d'abord) ; 3 `verifier` (statut `lance`) ; 4 `payer_pub` (`etatCompte === 'a_payer'`) ; 5 `relancer` (les 5 premiers de `clientsARelancer`) ; 6 `fin_campagne` (statut lance ou verifie, `dernierJour ∈ {today, today + 1}`) ; 7 `cloturer` (statut `verifie` et campagne `finie`) ; 8 `renouveler` (**une seule** ligne récapitulative `{n, client, libelle}` quand `campagnesARenouveler` n'est pas vide : jamais un chiffre de plus à l'accueil, elle renvoie vers Clients › « À renouveler »). La liste est tronquée à `max`. |

### 7.17 `erreurs.js`
`ErreurMetier`, `CODES` (liste du §2.5), `estErreurMetier(e) → bool`.

### 7.18 `csv.js` — exports pour Excel français
Pur. Fichier = **BOM UTF-8** + lignes séparées par `;` et terminées par CRLF. `echapperCellule(v)` : un nombre est écrit tel quel (virgule décimale) ; un texte commençant par `=`, `+`, `-`, `@`, tabulation ou retour chariot reçoit une **apostrophe** (protection contre l'injection de formule) ; une cellule contenant `;`, `,`, `"` ou un retour à la ligne est entourée de guillemets, les guillemets internes étant doublés. `genererCsv(entetes, lignes)`, `csvClients`, `csvEncaissements`, `csvDepenses`, `csvOperations` (en-têtes dans `ENTETES`, tri par date). Boutons dans Réglages › Sauvegarde (admin).

### 7.19 `documents.js` — reçu, facture, relevé imprimables
Pur, sans texte traduit. `numeroDocument(type, doc)` : `R-AAAAMMJJ-XXXX` (paiement) ou `F-AAAAMMJJ-XXXX` (sponsoring, vente), `XXXX = codeCourt(id)` (FNV-1a 32 bits, base 36) : **dérivé, jamais aléatoire**, identique à chaque impression. `donneesRecu(type, id, {client, operations, ventes, encaissements, reglages})` → `{numero, date, entreprise, client, lignes, montantDzd, resteDuDzd (solde du client juste après ce document), annule}` ou `null`. `enteteEntreprise(reglages)` (repli sur `nomEntreprise`). `lienWhatsAppDocument(tel, message)` (`wa.me/213…`, sinon `wa.me/?text=`). `releveClient({client, operations, ventes, encaissements}, {du, au})` → `{soldeDebutDzd, lignes, totalDebitDzd, totalCreditDzd, soldeFinDzd}` d'après `historiqueClient`. UI : `src/ui/documents.js` (écran plein page + `@media print`, bouton « Imprimer / Enregistrer en PDF » = `window.print()`), ouvert depuis la fiche client › Détails › « Reçus et relevé ». Aucune route et aucune entrée de menu en plus.

---

### 7.21 `sponsors-ouverts.js` — sponsor ouvert (D20)
- Constantes (`constants.js`) : `STATUTS_SPONSOR_OUVERT`, `VIVANTS_SPONSOR_OUVERT = ['actif','arrete']`, `SPONSOR_OUVERT = {delaiClotureJours: 7, plafondJoursBudget: 7, rattrapageMaxJours: 60, lotJours: 60, lotsParExecution: 6, longueDureeJours: 300, maxJoursCloture: 366, tauxClientPlausible: {min: 300, max: 420}}` ; `parametres(reglages)` applique `settings.general.sponsorsOuverts` (délai ≥ 7, lot ≤ 60).
- `palierAu(s, jour)`, `budgetCourant(s, today)`, `dernierFacturable(s, today)` (hier, ou `fin`), `joursAFacturer(s, existants, today, {max, depuis})` (jours manquants ≥ verrou, du plus ancien), `idLigne`, `ligneQuotidienne(s, jour, {uid, now})`, `confirmationLigne(ligne, usdCents) → {patch, deltaDzd}`.
- `totauxSponsor(lignes)`, `lignesEnDette(lignes, sponsors)` (lignes des sponsors non clôturés/annulés ; sponsor inconnu ⇒ compté), `regrouperParSponsor`.
- `recapCloture(s, lignes, {depuis, today, now}) → {recap, saisieOperation|null}` : tous les jours `debut..fin` (≥ verrou) doivent exister, sinon `requis` ; total nul ⇒ pas d'opération ; libellé `libelleRecap` ≤ 80 car. ; `estRecapSponsorOuvert(op)` (`/^ope_so_/`), exclu de l'indicateur de délai.
- `jourCloture(s, reglages)` = `arreteJour + delai`, `plafondSponsor` (dette ≥ `plafondJoursBudget` jours du budget courant ⇒ alerte, jamais bloquant), `etatSponsor`, `avertissementsSponsorOuvert` (`marge_faible`, `taux_inhabituel`, `rattrapage`, `doublon`, `plafond_depasse`), `sponsorsAConfirmer`.
- `debts.soldeClient/soldesClients/historiqueClient` et `documents.donneesRecu/releveClient` prennent en dernier paramètre (facultatif, défaut `[]`) les lignes déjà filtrées par `lignesEnDette` ; l'historique les regroupe en une ligne par sponsor. `dashboard.casADecider` (`sponsor_ouvert_plafond`, `sponsor_ouvert_cloture` si non clôturé 2 jours après la date prévue) et `aFaire` (`confirmer_ouverts`, une seule tâche, priorité 3) reçoivent `sponsorsOuverts`/`lignesSo` (défaut `[]`). Les 5 chiffres de l'accueil ne changent pas.
- Écritures (`src/data/sponsors-ouverts.js`) : `creerSponsorOuvert`, `genererLignes({sponsorId})` (une transaction par sponsor et par lot de 60 jours : relit sponsor, réglages, client et chaque ligne candidate, crée les manquantes, met à jour le cache de solde, journal), `confirmerLignes([{ligneId, usdCents}])` (une transaction par sponsor), `changerBudget` (palier dès demain par défaut, ou aujourd'hui), `arreter(id, fin)` (refusé si une ligne existe après `fin`), `reprendre`, `annuler` (sans ligne), `cloturerDus` (opération récap + sponsor `cloture` dans la même transaction), `executerSponsorsOuverts()` (verrou par onglet, ne lève jamais ; lancé à l'ouverture de session et au retour sur l'onglet si la date a changé). Les lectures refusées des deux collections (règles pas encore publiées) valent « vide » (`lireOuVide`) : Contrôle / Réparer des soldes continuent de marcher.
- Limite d'accès de Firestore (≈ 20 documents distincts lus par les règles dans un même lot, mesurée sur l'émulateur ; les relectures du même document ne comptent qu'une fois) : d'où **un seul sponsor par transaction**.

## 8. Contrat de `src/data`

### 8.1 `sdk.js`
Seul fichier qui importe `https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js`, `…/firebase-auth.js` et `…/firebase-firestore.js`. Il ré-exporte par leur nom : `initializeApp`, `getApp`, `deleteApp`, `getAuth`, `signInWithEmailAndPassword`, `signOut`, `onAuthStateChanged`, `createUserWithEmailAndPassword`, `connectAuthEmulator`, `initializeFirestore`, `persistentLocalCache`, `persistentMultipleTabManager`, `connectFirestoreEmulator`, `doc`, `collection`, `getDoc`, `getDocs`, `setDoc`, `updateDoc`, `deleteDoc`, `query`, `where`, `orderBy`, `limit`, `onSnapshot`, `runTransaction`, `writeBatch`. C'est le **point de substitution unique** pour les tests (une carte d'import peut le remplacer).

### 8.2 `firebase.js`
`export const app, auth, db`. `db = initializeFirestore(app, {localCache: persistentLocalCache({tabManager: persistentMultipleTabManager()})})`. Les émulateurs s'activent si `location.hostname ∈ {'localhost', '127.0.0.1'}` **et** si l'URL contient `?emu` : Firestore `127.0.0.1:8080`, Auth `http://127.0.0.1:9099`.

### 8.3 `session.js`
- `Session = {uid, email, nom, role, membre, langue, estAdmin: bool}`.
- `connexion(email, motDePasse) → Promise<Session>`. Lève `ErreurMetier` : `connexion_refusee` (identifiants), `profil_absent` (pas de `users/{uid}` ; la fonction se déconnecte alors), `compte_inactif`.
- `deconnexion() → Promise<void>`.
- `surSession(cb: (Session|null) => void) → () => void`. Écoute aussi `users/{uid}` : un profil désactivé déconnecte l'utilisateur.
- `changerLangue(langue) → Promise<void>`.
- `sessionCourante() → Session|null` (synchrone).

### 8.4 `repo.js` — dépôt générique
```
creerRepo(nomCollection: string) → Repo
Repo.get(id) → Promise<Doc|null>
Repo.list({ where?: Array<[champ, op, valeur]>, orderBy?: Array<[champ, 'asc'|'desc']>, limit?: int } = {}) → Promise<Doc[]>
Repo.watch(options /* comme list */, cb: (docs: Doc[]) => void) → () => void
Repo.create(data, { id? } = {}) → Promise<string>   // ajoute createdAt/By, updatedAt/By, source:'app' (si absent) ; id = options.id ?? nouvelId(PREFIXES[nomCollection])
Repo.update(id, patch) → Promise<void>              // ajoute updatedAt/By
Repo.remove(id) → Promise<void>
export const repos = { users, settings, clients, offres, operations, encaissements, ventes, depenses, achatsUsd,
  mouvementsCaisse, chargesFixes, comptesPub, pubPaiements, pixels, services, reclamations, employes,
  contratsPaie, avancesSalaire, absences, tachesPerf, paieMois, evaluationsPrimes, journal, imports }
```
- `Doc = {id, ...data}`. Un `Timestamp` rencontré (donnée saisie à la main dans la console) est converti en ms.
- Erreurs : `permission-denied` → `ErreurMetier('refuse')` ; `unavailable` → `('hors_ligne')` ; autre → `('inconnue', {cause})`.
- Le repo **n'est pas** fait pour écrire de l'argent : les écritures qui touchent `operations`, `encaissements`, `ventes`, `depenses`, `achatsUsd`, `mouvementsCaisse` ou `clients.soldeDzd` passent **obligatoirement** par `metier.js`.

### 8.5 `metier.js` — écritures transactionnelles
Toutes les fonctions : (1) valident avec `core/validation` (une erreur lève `ErreurMetier`) ; (2) écrivent dans **une seule** transaction (`runTransaction`) ou un seul lot ; (3) ajoutent une ligne `journal` dans la même transaction ; (4) renvoient l'id créé ou `void`. L'uid et l'heure viennent de `session` et de `Date.now()`, lus **ici seulement**. Les avertissements sont calculés **avant** l'appel par l'UI, qui demande confirmation à l'utilisateur.

| Fonction | Effets (dans la même transaction) | Action journal |
|---|---|---|
| `creerClient(saisie) → id` | normalise `nomRecherche` et `telKey` ; soldes à 0 | `client.creer` |
| `modifierClient(id, patch)` | ignore `soldeDzd`, `soldeOuvertureDzd` | `client.modifier` |
| `noterRelance(clientId, jour)` | `derniereRelance = jour` | `client.relance` |
| `corrigerSoldeOuverture(clientId, nouveauDzd)` (admin) | recalcule `soldeDzd` (lecture des docs du client) | `client.ouverture` |
| `enregistrerOperation(saisie, {paiement?: {caisse, montantDzd, montantUsdCents}}) → id` | lit le client ; crée l'opération (`nouvelleOperation`) ; crée l'encaissement éventuel (`operationId` renseigné) ; client : `nouveauSolde(+prix − paiement)` | `operation.creer` |
| `changerStatut(opId, vers, params)` | lit l'opération et le client ; `transitionOperation` ; client : `nouveauSolde(effetDette)` | `operation.<vers>` |
| `modifierOperation(opId, patch)` (admin) | si `prixDzd` ou `statut` changent, ajuste le solde du client de la différence | `operation.modifier` |
| `supprimerOperation(opId)` (admin) | retire le prix du solde si l'opération comptait dans la dette | `operation.supprimer` |
| `enregistrerEncaissement(saisie) → id` | crée ; client : `nouveauSolde(−montantDzd)` | `encaissement.creer` |
| `supprimerEncaissement(id)` (admin) | client : `+montantDzd` | `encaissement.supprimer` |
| `enregistrerVente(saisie, {paiement?}) → id` | vente + encaissement éventuel ; solde `+prix − paiement` | `vente.creer` |
| `supprimerVente(id)` (admin) | solde `−prix` | `vente.supprimer` |
| `enregistrerDepense(saisie) → id` | — | `depense.creer` |
| `supprimerDepense(id)` (admin) | — | `depense.supprimer` |
| `genererChargesFixes(mois) → int` (admin) | crée les dépenses `depensesChargesFixes` manquantes (lot) | `charges.generer` |
| `enregistrerAchatUsd(saisie) → id` (admin) | `totalDzd` calculé par `totalDzdAchat` | `achat.creer` |
| `supprimerAchatUsd(id)` (admin) | — | `achat.supprimer` |
| `enregistrerMouvementCaisse(saisie) → id` (admin) | — | `caisse.mouvement` |
| `nouveauDepartCaisses({depuis, liquideDzd, baridimobDzd, usdtCents})` (admin) | met à jour `settings.caisses` | `caisse.depart` |
| `payerSalaire({employeId, periode, categorie, montantDzd, caisse, montantUsdCents, date, libelle}) → id` (admin) | dépense de paie | `paie.payer` |
| `creerAvance({employeId, montantDzd, mois, debut, caisse, date}) → id` (admin) | `avancesSalaire` + dépense `avance_salaire` (`avanceId`, `periode = debut`) | `paie.avance` |
| `figerPaie(mois, fiches: FichePaie[])` / `rouvrirPaie(mois, motif)` (admin) | `paieMois/{mois}` créé / supprimé | `paie.figer` / `paie.rouvrir` |
| `majSoldePub(compteId, soldeDuUsdCents)` | `soldeMisAJourLe = now` | `pub.solde` |
| `payerComptePub(compteId, {date, usdCents, note}) → id` | `pubPaiements` + `soldeDu = apresPaiement` | `pub.payer` |
| `enregistrerRapportService(saisie) → id` | `services/{jour}_{membre}` via `preparerRapport` | `service.rapport` |
| `confirmerPassation(serviceId)` | `passation.confirmeeLe/ParUid` | `service.passation` |
| `ouvrirReclamation(saisie) → id` / `resoudreReclamation(id, resolution)` | copie `executePar` depuis l'opération | `reclamation.*` |
| `recalculerSoldesClients() → {corriges: int}` (admin) | lit clients, opérations, ventes et encaissements ; corrige `soldeDzd` et `detteDepuis` (règle §6.1 ; si le solde reste > 0 et que `detteDepuis` existe, on la garde) par lots de 400 | `client.recalcul` |
| `journaliser(action, col, refId, details)` | interne : ajoute à la transaction en cours | |

**Atomicité** : une transaction Firestore relit le document client avant de l'écrire. Deux encaissements simultanés pour le même client sont donc sérialisés, et le cache reste exact.

### 8.6 `utilisateurs.js`
- `creerUtilisateur({email, motDePasse, nom, role, membre, langue}) → Promise<uid>` (admin) : crée une **application secondaire** (`initializeApp(firebaseConfig, 'creation-' + Date.now())`), appelle `createUserWithEmailAndPassword` sur son auth (la session admin reste intacte), écrit `users/{uid}` avec la session admin, puis `deleteApp(secondaire)`.
- `modifierUtilisateur(uid, patch)`, `listerUtilisateurs()`.
- On ne réinitialise pas un mot de passe depuis l'application : on passe par la console ou par l'e-mail de réinitialisation Firebase.

### 8.7 `reglages.js`
`lireReglages() → Promise<Reglages|null>` (fusionnés avec `DEFAUTS_REGLAGES` ; `null` si le document n'existe pas) ; `ecrireReglages(patch)` (admin, valide avec `validerReglages`) ; `initialiserReglages(today)` (admin, crée le document s'il est absent).

### 8.8 `chargements.js` — lectures par écran
| Fonction | Requêtes |
|---|---|
| `chargerAccueil(today, membre)` | clients (tous) ; opérations `statut ∈ ['en_attente','lance','verifie','probleme']` (`where in`) + `jourExecution == today` ; encaissements `date ≥ début du mois` ; comptesPub ; réclamations `statut == 'ouverte'` ; services `jour == today` ; services `ecartTraite == false` |
| `chargerLignesOuvertes(clientId?)` / `chargerSponsorsOuverts()` / `chargerSponsorOuvert(id)` | sponsorsOuverts et lignesSponsorOuvert (`clientId ==`, `statut in` vivants, `statut == 'estime'`, `sponsorId ==` : index simples) ; refus de lecture ⇒ vide (D20). `chargerAccueil` et `chargerFicheClient` y ajoutent `sponsorsOuverts`, `lignesSo` (et `lignesOuvertes` pour la fiche) |
| `chargerClients()` | clients (tous, triés côté client par `nomRecherche`) |
| `chargerFicheClient(clientId)` | client ; opérations, ventes, encaissements et réclamations `where clientId ==` triés par `date desc` |
| `statsClientServeur(clientId)` / `totalEncaisseClient(clientId, du)` (lot 16) | 3 chiffres d'un client par `count()`/`sum()` (§16) ; total reçu sur une période (`sum(montantDzd)`) |
| `chargerEnteteFiche(clientId)` / `fluxClient(col, clientId, {filtre, du})` (lot 15, `du` lot 16) | client + sponsors ouverts ; puis flux à curseur `clientId ==`, `date ↓, createdAt ↓` (réclamations : `date ↓`), documents marqués `__col` (§15). `chargerFicheClient` reste pour reçu, relevé, offres complètes et formulaires |
| `fluxClients({studio, tri, archives})` / `compterClients({studio, archives})` / `chargerClientsNonSoldes()` (lot 15) | liste Clients à curseur (§15) ; nombre par `count()` ; clients `soldeDzd != 0` (Qui me doit ?, filtre Dettes) |
| `chargerCaisses(reglages)` | encaissements, dépenses, achatsUsd, mouvementsCaisse `date ≥ depuis` ; opérations `jourExecution ≥ depuis` |
| `chargerPeriode(du, au)` | opérations `jourExecution` dans la période ; ventes, dépenses, encaissements `date` dans la période |
| `chargerPub()` | comptesPub, pixels, pubPaiements (les 50 derniers) |
| `chargerEquipe(mois)` | opérations du mois (`jourExecution`) ; services du mois ; réclamations du mois ; tachesPerf ; employes ; et pour l'admin seulement : contratsPaie, avancesSalaire, absences, dépenses `categorie in CATEGORIES_PAIE` + `date`, `paieMois/{mois}` |

Chaque fonction renvoie un objet nommé, par exemple `{clients, operations, encaissements, …}`, prêt pour les fonctions de `core`.

### 8.9 `sauvegarde.js`
`exporterTout() → Promise<object>` (admin) : `{format: 'hichem-crm', version: 1, exporteLe: Ms, collections: { [nom]: Doc[] } }` pour toutes les collections sauf `imports`. L'UI propose ensuite le téléchargement de `hichem-crm-sauvegarde-AAAA-MM-JJ.json`. Pour restaurer, on importe ce fichier (format **N**, §10.1).

---

## 9. Interface et i18n (résumé du contrat)

- **Routeur** (`ui/app.js`) : `#/aujourdhui` (accueil), `#/clients`, `#/clients/{id}`, `#/argent`, `#/pub`, `#/equipe`, `#/reglages`, `#/nouveau-sponsoring?client={id}` (formulaire « Date fixe » ; `&type=ouvert` : formulaire « Ouvert », `sponsor-ouvert-form.js`) et `#/sponsor-ouvert/{id}` (écran du sponsor ouvert, menu actif Clients, D20). Clients : filtre `?filtre=ouverts` et vue `?filtre=ouverts&vue=confirmer` (cases à cocher, « Tout sélectionner », `clients-ouverts.js`). Si la session est absente, l'application affiche `connexion.js`.
- **Champ « Client »** (`ui/recherche-client.js`, `champClient`) : UN seul champ (combobox accessible : `role=combobox` + `listbox`, ↓/↑/Entrée/Échap, toucher une option la choisit, toucher ailleurs ferme), filtré par `core/recherche.filtrerParNom`, 7 options puis « Voir 7 de plus » (`optionsCombobox`), bouton « Changer » ; la valeur reste l'id dans un champ caché `name=<nom>` (`Champ.input`, qui reçoit « change »).
- **Écran** : chaque module exporte `async function afficher(conteneur: HTMLElement, ctx: Ctx) → (() => void) | void`, qui renvoie une fonction de nettoyage (désabonnements). `Ctx = {session, reglages, t, aller(route), toast(message, type?), confirmer(message, opts?) → Promise<bool>, now() → Ms, today() → Jour, estAdmin, langue, route: {chemin, segments, params, id, sous}, rafraichirReglages() → Promise<Reglages|null>}`. `ctx.reglages` est un accesseur (lecture/écriture) : il renvoie toujours les réglages courants, y compris après `rafraichirReglages()`. Le module peut aussi exporter `rendre`, **alias** accepté de `afficher`.
- **Sous-routes admin** : `SOUS_ROUTES_ADMIN` (dans `app.js`) liste `equipe/paie|primes|evaluation`, `argent/dollars|caisses|resultat` (+ alias `dollars-achat`, `ajustement`) et `reglages/taux|passation|caisses|primes|utilisateurs|membres|sauvegarde|import|controle` : l'équipe voit « Réservé au responsable ». Chaque écran refait la même garde (défense en profondeur) ; le vrai contrôle reste `firestore.rules`.
- **Formulaires** (`composants.formulaire`) : les champs `requis` vides sont signalés avant `valider`, sauf s'ils sont masqués (`hidden` ou `display:none`, eux-mêmes ou un parent) ; le résumé « Corrigez les champs signalés » disparaît dès que plus aucun champ n'est signalé.
- **Sponsoring** : le formulaire propose le compte pub utilisé (facultatif, vide = organique → `comptePubId: null`). Sur la fiche client, l'admin « Gère » un sponsoring : *Corriger* (prix, budget, durée, note via `metier.modifierOperation`, solde ajusté) ou *Supprimer*.
- **Sécurité navigateur** : `index.html` porte une CSP en balise meta (GitHub Pages n'envoie pas d'en-têtes) : scripts `'self'` + `www.gstatic.com` (SDK figé 10.14.1) + `apis.google.com`, réseau limité aux API Google (Firestore, Auth) et aux émulateurs locaux, aucun script en ligne. `composants.el()` refuse les liens dont le schéma contient un caractère de contrôle (« java\tscript: »).
- **Menu** : barre fixe en bas sur mobile, avec 6 boutons (icône + mot). L'équipe voit aussi « Réglages », réduit à la langue et à la déconnexion.
- **Contenu de chaque entrée** :
  1. *Aujourd'hui* : 5 tuiles-chiffres (§6.4), un très gros bouton « + Nouveau sponsoring », puis la liste « À faire » (chaque élément porte un bouton d'action directe : Lancer, Vérifier, Relancer…).
  2. *Clients* : recherche, filtres `Tous | Dettes | Studio`, liste (nom, solde coloré), bouton « + Client ». La fiche montre le solde en gros, les boutons « Reçu de l'argent », « Nouveau sponsoring », « Relancer (WhatsApp) », puis l'historique (`historiqueClient`), les offres achetées et les réclamations.
  3. *Argent* : onglets `Reçu | Dépensé` (équipe et admin), puis pour l'admin `Dollars | Caisses | Résultat`. Caisses : 3 soldes, comptage et écart, ajustement, transfert, verrou, livre par caisse (« Détails »). Résultat : chiffres du mois + rentabilité par offre / client / compte pub / exécutant (`rentabiliteParGroupe`).
  4. *Pub* : comptes pub avec jauge (vert / orange à 80 % / rouge à 100 %), bouton « J'ai payé », solde dû modifiable ; pixels (liste, copier, coller une liste).
  5. *Équipe* : `Fin de service` (formulaire + passation), `Indicateurs` (§7.12), `Performance`, puis pour l'admin `Paie` et `Primes`.
  6. *Réglages* : taux, utilisateurs et rôles, sauvegarde (export), import de l'ancien CRM (aperçu → importer → rapport), langue.
- **i18n** : `src/i18n/index.js` exporte `t(cle, vars?) → string` (repli : arabe → français → la clé elle-même), `langue() → 'fr'|'ar'`, `definirLangue(l)` (pose `document.documentElement.lang` et `dir = 'rtl'` pour l'arabe) et `formatDate(jour) → 'JJ/MM/AAAA'`. Les dictionnaires sont plats (`{'menu.aujourdhui': 'Aujourd\'hui', …}`), avec des clés en `domaine.sujet`. Préfixes réservés : `menu.`, `bouton.`, `statut.`, `caisse.`, `categorie.`, `erreur.`, `avert.`, `afaire.`, `decider.`, `relance.`, `indic.`. Un dictionnaire par écran (`fr.<écran>.js` / `ar.<écran>.js`), fusionnés dans `index.js`. **Aucun texte visible ne s'écrit en dur dans `src/ui`.** `tests/unit/i18n.test.js` vérifie que toute clé `t('…')` de `src/ui` existe en français et que l'arabe a exactement les mêmes clés.

---

## 10. Contrat d'import de l'ancien CRM

`src/import/index.js` : `preparerImport(texte: string, {nomFichier, now: Ms, uid: string, importExistant: bool}) → PlanImport` (pur, testable sous Node). Ensuite `ecrire.js` : `ecrireImport(plan, {onProgression?: (fait, total) => void, remplacerCaisses: bool}) → Promise<{idImport}>`.

```
PlanImport = {
  format: 'A'|'B'|'C'|'D'|'E'|'F'|'N',
  partiel: bool,
  collections: { [nomNouvelleCollection]: Doc[] },    // docs complets, id compris, source:'import'
  reglages: Partial<Reglages>,                         // taux, barème
  ouvertureCaisses: { depuis: Jour, liquideDzd, baridimobDzd, usdtCents },
  rapport: RapportImport
}
```

### 10.1 Détection (`detecter.js`) : `detecterFormat(obj) → {format, partiel, donnees}`
Dans l'ordre :
1. `obj.format === 'hichem-crm'` → **N** (notre sauvegarde) : `donnees = obj.collections`, écrites telles quelles. Seule l'étape de dédoublonnage s'applique.
2. `obj.data` est un objet et `obj.kind` ou `obj.counts` existe → **E** : `donnees = obj.data`.
3. `obj.periode` et `obj._ext` existent → **F**, `partiel: true`. L'aperçu affiche alors « Fichier partiel : il ne remplace pas une sauvegarde complète ».
4. `obj` contient un tableau `clients` ou `transactions` :
   - **A** s'il a des clés techniques (`sync`, `session`, `currentTab`, `balances`, `syncQueue`, `lastUpdated`…) et que le texte n'est pas indenté (pas de `\n` dans les 200 premiers caractères) ;
   - **C** s'il a des clés techniques, est indenté et contient l'en-tête de `backupData` (`ui`/`currentTab`) ; **D** pour la même forme indentée sans distinction possible. C et D se traitent comme A ; le nom du fichier aide (`backup_sponsor_manager_…` → C, `hichem-sponsor-backup.json` → D) ;
   - **B** sinon (que des clés de données).
5. Sinon : `ErreurMetier('import_format_inconnu')`. Si ni `clients` ni `transactions` n'est un tableau : `import_vide`.

Pour F, `donnees._ext` tient lieu de `globalConfig.ext`.

### 10.2 Nettoyage (`nettoyer.js`) : `nettoyer(donnees, format) → {base: AncienneBase, ignores: Array<{collection, id, raison}>}`
- **Ignorés** (avec leur raison) : `_deleted === true` (`supprime`) ; id commençant par `demo_` (`demo`) ; id non sûr (`id_dangereux`) ; entrée de `sync.pendingDeletions` (`suppression_en_attente`) ; doc sans id (`sans_id`).
- **Dédoublonnage** par (collection, id) : on garde le document dont `updatedAt || createdAt || 0` est le plus grand.
- **To-do déjà validée** : une to-do dont la clé `clientId|createdAt` existe dans `transactions` est ignorée (`todo_validee`).
- **Normalisations** :
  - `offer.price` → `priceDzd` ; `employee.username` → `login` ; `client.note` → `notes` ;
  - `payment.account` absent → déduit de `method` (`caisseDepuisMoyen`) ; vente `paidAccount` absent mais `paid` → `liquide` ; `status` absent → `active` ;
  - dates : chaîne ISO → `slice(0, 10)`, ms → `jourDe` ;
  - montants : `Number(x)`, `0` s'il n'est pas fini ;
  - absences : `absences` à la racine, sinon `globalConfig.ext.absences`.
- **Champs sensibles jamais repris** : `password`, `passwordHash`, `passwordSalt`, `paymentProof`, `globalConfig.ccp/baridimob/redotpay.id`, `clientToken`.
- `caisseDepuisMoyen(texte) → 'liquide'|'baridimob'|'usdt'` (décision D2) : `normaliser(texte)` ∈ {`baridimob`, `ccp`, `virement`} → baridimob ; ∈ {`usdt`, `redotpay`} → usdt ; sinon liquide. Cette fonction unique sert pour `payments.method`, `paidAccount`, `expenses.account`, `employeePayments.method` et les versements studio.

### 10.3 Recalcul des anciennes caisses (`ancien-calcul.js`)
`anciennesCaisses(base) → {liquide: number /*DZD*/, baridimob: number /*DZD*/, usdt: number /*USD*/}` = solde **affiché** par l'ancien CRM = théorique (règles de l'ancien `FinanceCore.movements`, y compris `ledgerStart.inLedger`, les salaires liés, les ventes en problème payées et les versements studio) + `manualBalances`. Exemple de test (taux 250, pas de départ) : paiement 10 000 `ccp` ; vente payée liquide 30 000 / 100 $ active ; vente en problème non payée ; frais 2 000 ; achat 500 $ à 240 (120 000, baridimob) ; dépense USDT 10 $ → `{liquide: 28000, baridimob: −110000, usdt: 390}`.
`ouvertureCaisses = {depuis: jourDe(now), liquideDzd: arrondi(liquide), baridimobDzd: arrondi(baridimob), usdtCents: arrondi(usdt*100)}`.

### 10.4 Correspondance des données (`convertir.js`) : `convertir(base, {now, uid, reglagesAnciens}) → {collections, reglages, rapport}`
Tous les documents produits portent `source: 'import'`, `createdBy = updatedBy = uid`, `updatedAt = now`, et `createdAt` = ancien `createdAt`, sinon `msDe(date, '12:00')`, sinon la constante `CREE_LE_INCONNU` (1er janv. 2020, 12:00 UTC : constante et non `now`, pour que relancer l'import réécrive le même `createdAt`, que les règles refusent de modifier).

| Ancien | Nouveau | Règles |
|---|---|---|
| `clients` | `clients` (même id) | `nom=name` ; `telephone = phone \|\| whatsapp \|\| ''` ; `telKey` ; `instagram = instagramPropre(instagram \|\| social.instagram[0] \|\| '')` ; `notes = [notes, debtNote].filter(Boolean).join('\n')` ; `studio = !!studio` ; `archive=false` ; `soldeDzd = arrondi(unpaid)` ; `detteDepuis = soldeDzd > 0 ? (debtStartDate valide \|\| jourDe(now)) : null` ; `clientMeta` : `creditMaxDzd = arrondi(creditLimit)` si > 0, `promesse` si `promiseDate` valide, `derniereRelance = lastReminder.slice(0,10)` ; `soldeOuvertureDzd` : voir §10.5 |
| `offers` | `offres` | `prixDzd = arrondi(priceDzd ?? price)` ; `budgetUsdCents = arrondi(costPerUnit*100)` ; `dureeJours = parseInt(duration)` borné à 1–365, 7 s'il est illisible ; `actif = true` |
| `transactions` (vente) | `operations` (même id) | `statut` : `problem` → `probleme` (`erreur = {motif: 'Importé : problème', le: createdAt, parUid: uid}`, `nbErreurs = 1`) ; sinon (`active`, absent ou `completed`) → `lance` si la campagne n'est pas finie au jour de l'import, sinon `termine` (`termineLe = now`). `stockUsd = status !== 'completed'` (décision D8). `executePar = executantAncien(t)`. `dateExecution = completedAt \|\| createdAt \|\| msDe(date,'12:00')` ; `jourExecution = date` ; `commandeLe = createdAt \|\| dateExecution`. `prixDzd = arrondi(priceDzd)` ; `budgetUsdCents = arrondi(amount*100)` ; `tauxAchat = buyRate > 0 ? buyRate : legacyBuyRate \|\| rates.buy \|\| 255` ; `dureeJours = customDurationDays \|\| parseInt(duration) \|\| 7` ; `libelle = offerName \|\| 'Offre'` ; `plateforme = 'meta'` ; vérification à null ; `ancien = {id, status, paid, paidAccount, employeeName}` |
| `transactions` payée (`paid` et `paidAccount ≠ 'avance'`) | + `encaissements` id `enc_{txId}` | `montantDzd = prixDzd`, `caisse = caisseDepuisMoyen(paidAccount)`, usdt → `montantUsdCents = dzdVersUsdCents(prix, usdtRate \|\| redotpay.rate \|\| 250)`, `date = date`, `operationId = txId`. Y compris pour les ventes en problème (l'argent a été reçu : décision D1) |
| `transactions` `tx-emp-*` | `tachesPerf` id `tp_{id}` | `nombre = 1`, `employeId = employeAncien(employeeId)` |
| `todoTransactions` | `operations` (même id) | `pending`/`in_progress` → `en_attente` (sans `dateExecution`) ; `completed` (OCR) → traité comme une vente active ; payée → encaissement `enc_{todoId}` comme ci-dessus |
| `payments` | `encaissements` (même id) | `montantDzd = arrondi(amount)` (ignoré si ≤ 0 : `montant_invalide`), `caisse = caisseDepuisMoyen(account \|\| method)`, usdt → cents via `usdtRate \|\| redotpay.rate \|\| 250`, `note = [note, method].join(' · ')` |
| `expenses` | `depenses` (même id) | **ignorés** si `id` commence par `exp_pay_` ou si `payrollPaymentId` est renseigné (la paie est reprise depuis `employeePayments`). `categorie = categorieAncienne(category)` : regex insensibles à la casse `/loyer/` → loyer, `/internet\|t[ée]l[ée]phone/` → internet_telephone, `/transport\|taxi\|carburant/` → transport, `/mat[ée]riel/` → materiel, `/pub/` → pub_interne, sinon autre ; `libelle = label \|\| category` ; `caisse = caisseDepuisMoyen(account)` ; une caisse usdt sans dollars connus est reprise en `liquide`, avec l'avertissement `frais_usdt_converti` |
| `usdtExpenses` | `depenses` caisse usdt | `montantUsdCents = arrondi(amount*100)` ; `montantDzd = arrondi(costDzd > 0 ? costDzd : amount × (buyRate > 0 ? buyRate : legacyBuyRate \|\| 255))` ; `date = month valide ? month + '-01' : date` ; `categorie = 'pub_interne'` si la note contient « pub », sinon autre |
| `recurringExpenses` | `chargesFixes` | `libelle = label \|\| note \|\| category` ; `caisse` (usdt → liquide) ; `jour = 1` ; `actif = true` |
| `usdPurchases` | `achatsUsd` | `usdCents = arrondi(amount*100)` ; `taux = round2(rate)` ; `totalDzd = |amount×rate − totalDzd| ≤ 1 ? arrondi(totalDzd) : arrondi(amount×rate)` (sinon avertissement `achat_total_corrige`) ; un taux hors `TAUX_LIMITES` (> 1000 ou ≤ 0) est **remplacé** (taux déduit de `totalDzd/amount`, sinon `legacyBuyRate`/`rates.buy`, sinon 255) avec l'avertissement `taux_impossible` ; un taux entre 0 et 100 est repris tel quel avec ce même avertissement ; `caisseDzd = dzdAccount === 'baridimob' ? 'baridimob' : 'liquide'` ; `fournisseur = source` |
| `employees` | `employes` + `contratsPaie` | id = `executantDepuisNom(name \|\| login)` s'il est reconnu, sinon l'ancien id ; `chefId = employeAncien(managerId)` ; `objectifMensuel = ext.goals[id] \|\| 0` ; `actif = active !== false` ; `contratsPaie.salaireBaseDzd = arrondi(salary)`. Un document `employes/dirigeant` (`sansPrime: true`) est toujours créé |
| `employeePayments` payés | `depenses` (même id) | type `salaire`/`acompte`/`prime` → catégorie identique ; `frais`/`autre` → `autre` (avec `employeId`) ; `periode = period \|\| date[0:7]` ; `caisse = caisseDepuisMoyen(method)` (usdt → cents via `redotpay.rate`). Les paiements **non payés** sont ignorés (`paie_planifiee`). Une note `avance adv-…` → catégorie `avance_salaire`, `avanceId` |
| `ext.advances` | `avancesSalaire` (même id) | `mois = months`, `debut = startMonth`, `actif = true` |
| `absences` + `ext.absenceMeta` | `absences/{empId}_{date}` | `justifiee = absenceMeta[id]?.justified === true` |
| `adAccounts` | `comptesPub` (même id) | `plateforme = platform === 'tiktok' ? 'tiktok' : 'meta'` ; `idExterne = metaAdAccountId \|\| ''` ; seuil et dû repris de `ext.pubSuivi.accounts[id]` (×100) s'ils existent ; l'ancien `balance` interne n'est pas repris (avertissement `solde_interne_ignore`) |
| `ext.pubSuivi.accounts` sans compte correspondant | `comptesPub` id `pub_{cle}` | |
| `ext.pubSuivi.pixels` | `pixels` id `pix_{plat}_{id}` | |
| `ext.studioBookings[].payments`, `ext.productShoots[].payments` | `ventes` `ven_{resaId}_{i}` + `encaissements` `enc_{resaId}_{i}` | Une vente de type studio/shooting, avec `prixDzd` = versement, et un encaissement du même montant (effet nul sur la dette, CA et historique justes). Client : `clientId`, sinon `telKey`, sinon le client technique `cli_studio_comptoir` (« Clients studio (comptoir) », `studio: true`) |
| `ext.studioBookings` | `rdvStudio` id `imp_rdv_{idAncien}` + `rdvStudioJours/{AAAA-MM-JJ}` | **Phase 2 (D48, §41).** Fiche : `heure` H:MM→HH:MM, `dureeMin` bornée 15–720 et à minuit, `statut` (`confirmed`→`confirme`, `done`→`termine`, `cancelled`→`annule`, inconnu→`confirme` + avertissement), `versements[]` = encaissements `enc_{id}_{i}`, `venteId`, `importe: true`, `chevauche: true` si chevauchement, `source: 'import'`. Index du jour = créneaux des RDV actifs (confirmé/terminé). |
| `ext.productShoots` | `shootingsStudio` id `imp_sht_{idAncien}` | `produit`, `dateShooting` (null si après la remise), `dateRemise` (obligatoire), statuts `todo/shot/edit/done` → `a_faire/shooting_fait/retouche/livre`, `livreLe`, `versements[]`, `venteId`, `source: 'import'` |
| `ext.studioSettings` | `studioReglages/general` | `ouverture`, `fermeture`, `dureeDefautMin`, `unParJour` (seuls réglages studio présents dans la sauvegarde ; tarifs, services et jours fermés vivent dans le projet du site → **non importables**, §41) |
| `globalConfig.rates`, `redotpay.rate`, `ext.primeRules`/`ext.team.scale` | `reglages` | `tauxAchat = rates.buy`, `tauxVente = rates.sell`, `tauxUsdt = redotpay.rate`, barème en points s'il est valide |
| `openSponsors`, `openSponsorDays`, `studioSiteLinks`, `clientRequests`, `activityLog`, `quotes`, `creditNotes`, `prospects`, `hrFiles`, `hrLeaves`, `cashClosings`, `reconciliations`, `closures`, `budgets`, `customSection`, `metaEvents` | — | **Non repris** : seulement comptés dans `rapport.nonRepris`. Leur effet sur les dettes est conservé grâce à l'alignement du §10.5 |

Fonctions de correspondance (exportées pour les tests) :
- `executantDepuisNom(s) → slug|null` : `normaliser(s)` contient `douaa`/`doua` → douaa ; `ryma`/`rima` → ryma ; `wissem`/`wissam` → wissem ; `ali`/`harhouz` → ali ; `admin`/`hichem`/`dirigeant` → dirigeant.
- `executantAncien(t) → slug|'inconnu'` : on essaie dans l'ordre `employeAncien(employeeId)` (si c'est un slug), puis `launchedByName`, `employeeName`, `handledByName`. Un `launchedById` null avec `launchedByName` égal à `'Admin'` donne `dirigeant`. Sinon `inconnu`.
- `employeAncien(ancienId) → string|null` : id du nouvel employé correspondant.
- Opération dont le client est introuvable : rattachée par `normaliser(clientName)` à un client existant, sinon à un client créé `cli_imp_{hex16 du nom}`, sinon à `cli_inconnu` (« Client inconnu »). Chaque cas est signalé dans le rapport (`client_cree`).

### 10.5 Alignement des soldes (le résultat reste celui de l'ancien CRM)
- **Clients** : pour chaque client importé, `soldeOuvertureDzd = soldeDzd(importé) − (Σ prix des opérations importées comptant dans la dette + Σ ventes importées − Σ encaissements importés)`. Après l'import, `soldeClient()` redonne exactement l'ancien `unpaid` arrondi, quels que soient le « nouveau départ », les sponsors ouverts ou les réservations studio de l'ancien CRM. En complément, le rapport liste `ecartsAnciens` : les clients dont l'ancien `unpaid` diffère de plus de 1 DA du recalcul de l'ancienne formule (§3.1 de l'ancien CRM, sans nouveau départ). C'est une information, rien de plus.
- **Commandes « à faire » impayées** : hors de la dette reprise, comme dans l'ancien CRM. Elles sont marquées `ancien.aFacturer` et ne comptent dans le solde (§6.1) qu'à partir de leur lancement.
- **Sponsorings pas encore faits** (`en_attente`, `probleme`) : marqués `ancien.aConsommer`, leurs dollars sortent de la caisse USDT quand ils sont lancés (exception à `source: 'import'`, §6.2).
- **Caisses** : `settings.caisses = ouvertureCaisses` (§10.3), avec `depuis` = jour de l'import, appliqué seulement si `remplacerCaisses` (par défaut `true` au premier import, `false` si un import `termine` existe déjà). Les documents importés étant exclus des caisses (§6.2), on ne compte rien deux fois.
- Après l'écriture, `ecrire.js` appelle `metier.recalculerSoldesClients()`. Si de nouvelles données existent déjà dans le nouveau CRM, elles s'ajoutent correctement au solde repris.

### 10.6 Aperçu et rapport
```
RapportImport = {
  format, partiel, fichier, lu: { [ancienneCollection]: int },
  aImporter: { [nouvelleCollection]: int },
  ignores: Array<{collection, id, raison}>,         // raisons : supprime, demo, id_dangereux, suppression_en_attente,
                                                    //   sans_id, todo_validee, doublon_id, paie_planifiee, montant_invalide, frais_paie_lie
  avertissements: Array<{code, collection, id, details}>,
        // codes : client_cree, executant_inconnu, achat_total_corrige, taux_impossible, frais_usdt_converti,
        //         solde_interne_ignore, date_invalide_corrigee, montant_arrondi (écart d'arrondi > 0,5 DA)
  doublonsClients: Array<{ids: [string, string], raison: 'meme_telephone'|'meme_nom'}>,   // proposés, jamais fusionnés
  ecartsAnciens: Array<{clientId, nom, unpaid, recalcule}>,
  caisses: { liquideDzd, baridimobDzd, usdtCents },
  nonRepris: { [cle]: int },
  totaux: { detteTotaleDzd, avancesTotalesDzd, nbClientsEnDette }
}
```
`apercu(plan) → Array<{cle, nombre}>` donne les lignes lisibles de l'écran d'aperçu (« 412 clients », « 3 120 sponsorings »…). L'utilisateur voit l'aperçu, puis appuie sur « Importer » ou « Annuler ».

### 10.6bis Écarts entre ce contrat et l'implémentation
- **Fixtures** : les sauvegardes d'essai (synthétiques, noms et numéros fictifs) sont dans `tests/fixtures/` (et non `tests/unit/fixtures/`) : formats A, B, E, F, N, deux sauvegardes complètes et six fichiers corrompus.
- **Format N** : notre propre sauvegarde (`{collections: {…}}`) est reconnue par `detecterFormat` et réimportée telle quelle.
- **`createdAt` inconnu** : voir §10.4 (`CREE_LE_INCONNU`).
- **Taux hors `TAUX_LIMITES`** (achats USD) : un taux > 1000 (ou ≤ 0) est remplacé par un taux déduit ou par défaut, avec l'avertissement `taux_impossible` (§10.4, `usdPurchases`).
- **Restauration (format N)** : les règles imposent `enregistrePar == compte qui restaure` ; l'auteur d'origine est conservé dans `operations.ancien.enregistrePar` (et `ancien.source`).
- **`clientRequests`** (demandes de sponsoring en ligne de l'ancien CRM) : non repris et non affichés ; ils ne figurent pas dans la liste « non repris » de l'écran.

### 10.7 Écriture (`ecrire.js`)
Écriture par lots `writeBatch` de 400 documents (`set` complet, idempotent : mêmes ids à chaque relance ; règles de relance ci-dessous). Ordre : `settings` (fusion des taux, de `caisses` si `remplacerCaisses`), `employes`, `contratsPaie`, `clients`, `offres`, `comptesPub`, `pixels`, `operations`, `encaissements`, `ventes`, `depenses`, `achatsUsd`, `chargesFixes`, `absences`, `avancesSalaire`, `tachesPerf`, **puis le studio** (`studioReglages`, `rdvStudio`, `shootingsStudio`, `rdvStudioJours` : jamais d'écrasement, lecture préalable des documents présents, §41), puis `imports/{id}` (rapport tronqué), puis `recalculerSoldesClients()`. En cas d'échec d'un lot, l'écriture s'arrête et `imports/{id}.etat = 'erreur'` (relancer est sans risque).

**Relance / import delta** (`relance.js`) : ce qui a été saisi, modifié ou supprimé dans le CRM n'est jamais touché.
- Chaque import note `imports/{id}.horodatage` (= `updatedAt` posé sur ses documents) et, dans des documents `imports/{id}_{n}` (`type: 'ids'`, écrits dans le même lot que les données), les ids passés par lui.
- Un document présent n'est réécrit que si son `updatedAt` est un de ces horodatages (intact). Sinon il est **gardé** (y compris une fiche dont seul le solde a changé, ou un document déjà là avant tout import).
- Un id déjà importé mais absent a été supprimé : **pas recréé**. **Non importés, à vérifier** : les lignes d'un client supprimé ; le paiement d'une opération supprimée ou déjà encaissée dans le CRM ; le versement / la vente d'une fiche studio modifiée qui porte déjà une saisie du CRM.
- Réglages modifiés dans le CRM : gardés (les caisses ne sont remplacées que si on le demande à l'écran).
- Après un import de l'ancienne version (sans trace) : rien d'existant n'est réécrit, et un document daté d'avant cet import et absent n'est pas recréé.
- Limites : un même paiement saisi des deux côtés sans lien avec une opération reste en double ; une saisie faite **pendant** l'écriture peut être écrasée (importer quand personne ne saisit).
- La remise à zéro du CRM de test vide `imports` ; les collections qu'elle garde (`employes`, `offres`, `comptesPub`) ne sont donc pas réécrites par l'import suivant.

---

## 11. Plan des tests

| Niveau | Où | Commande | Contenu minimal |
|---|---|---|---|
| Unitaires | `tests/unit/*.test.js` | `npm test` | Un fichier par module de `src/core` et `src/import`, plus `i18n.test.js` (clés `t('…')` de `src/ui` présentes en français ; arabe = mêmes clés que le français). Chaque exemple chiffré de ce document y est un test, avec les cas limites (arrondis négatifs, `lireDzd`/`lireUsdCents`, changements d'année, transitions autorisées/interdites, barèmes aux bornes, `controleTaux` aux bornes 240/265 et 100/1000, import des formats A-F et N sur `tests/fixtures/`, **aucune donnée réelle**) |
| Règles | `tests/rules/*.test.mjs` | `npm run test:rules` | Émulateur Firestore seul. Par collection : anonyme et sans profil refusés, matrice du §4.2 (équipe/admin), opérations (exécutant, vérificateur, `jourExecution`, verrou de date admin compris), argent, users, services (passation confirmée une fois par un autre compte), réclamations (`resolueParUid`), `depenses.avanceId/chargeFixeId` admin-only, `comptesPub.soldeMisAJourLe`, paie illisible par l'équipe |
| Bout en bout | `tests/e2e/*.test.mjs` | `npm run test:e2e` | Émulateurs firestore + auth ; `tests/e2e/lancer.mjs` exécute TOUS les fichiers l'un après l'autre (`--test-concurrency=1` : chacun vide les données de l'émulateur). `data.test.mjs` (couche données et scénario métier complet), `import.test.mjs` (import réel de fixtures), `ui-*.test.mjs` (écrans dans un vrai navigateur, mobile 360 px, français et arabe, captures) |
| Tout | — | `npm run test:all` | `npm test`, puis `test:rules`, puis `test:e2e` |
| Manuel mobile | navigateur 360 px | — | Les 6 écrans en français et en arabe (RTL), boutons ≥ 48 px, aucun défilement horizontal |

Fixtures : `tests/fixtures/` (fichiers synthétiques) ou objets construits dans les tests. **Aucune** copie de sauvegarde réelle dans le dépôt.

---

## 12. Répartition pour le travail en parallèle

| Lot | Fichiers (propriétaire unique) | Dépend de |
|---|---|---|
| Core-1 | `constants`, `erreurs`, `money`, `dates`, `text`, `ids`, `validation` | — |
| Core-2 | `debts`, `ledger`, `expenses`, `resultat`, `usd-purchases`, `ad-accounts` | Core-1 (signatures seulement) |
| Core-3 | `operations`, `services`, `payroll`, `bonuses`, `dashboard` | Core-1, et `debts`/`ad-accounts`/`ledger` par leurs signatures |
| Data | `src/data/*` | core (signatures) |
| Import | `src/import/*` | core (signatures), `data/metier.recalculerSoldesClients` |
| UI | `src/ui/*`, `assets/*`, `index.html`, `src/i18n/*` | tout, par les signatures |
| Tests règles | `tests/rules/*` | `firestore.rules` |

On ne modifie que les fichiers de son lot. Un besoin hors de son lot se traite dans ce document d'abord.

---

## 13. Décisions

### 13.1 Les 9 incohérences de l'ancien CRM

| # | Incohérence | Décision | Raison |
|---|---|---|---|
| D1 | Vente « problème » payée : comptée en caisse par un calcul, ignorée par l'autre | **L'argent reçu compte toujours en caisse.** La vente en problème sort de la dette, du CA et du stock USD. Comme l'encaissement est un document séparé, le client se retrouve avec une **avance**, et le cas apparaît dans « À décider » (rembourser ou relancer) | La caisse doit refléter l'argent physiquement présent. On n'efface pas un paiement : on décide quoi en faire |
| D2 | `ccp` → liquide d'un côté, baridimob de l'autre | **Une seule fonction `caisseDepuisMoyen`** (ccp, virement, baridimob → baridimob ; usdt, redotpay → usdt ; sinon liquide). Le nouveau CRM ne stocke **que** les 3 codes de caisse, jamais un « moyen » libre | Une seule règle, et le CCP arrive bien sur le compte postal |
| D3 | Fin de campagne : le code fait `date + durée`, le texte dit `date + durée − 1` | **`dernierJour = début + durée − 1`** (7 jours de diffusion = du 10 au 16). « Se termine aujourd'hui » le 16, campagne finie le 17 | C'est ce qui est annoncé au client ; le jour de lancement est un jour de diffusion |
| D4 | Doublon de paiement : 60 s à un endroit, 120 s à l'autre | **Une seule fenêtre réglable, `doublonMinutes` = 15 min**, pour les sponsorings comme pour les encaissements. Même client + même montant (+ même offre ou même caisse). C'est un **avertissement** avec confirmation, jamais un blocage | 60-120 s laissait passer les ressaisies réelles ; un seul réglage reste compréhensible |
| D5 | Le flux de trésorerie ignorait les dépenses en USDT | **Les dépenses USDT comptent dans les sorties**, pour leur valeur DZD (`montantDzd`, fixée à la saisie) | Une dépense est une dépense, quelle que soit la caisse ; les achats USD restent hors du net (ce sont des échanges, pas des dépenses) |
| D6 | Journée de paie = base/30, même en février | **Gardé : base/30**, arrondi au dinar | Règle du « mois de 30 jours » courante en paie, prévisible pour l'équipe ; elle conserve le résultat de l'ancien CRM |
| D7 | Deux règles de marge (40 DA/$ et 10 % du prix) | **Une seule : marge par dollar ≥ `margeMinDzdParUsd` (40)**, plus l'alerte « vente à perte ». Une marge faible est un avertissement à la saisie et un « cas à décider » tant que l'opération est en attente | La décision la plus récente (10/12/2026) ; un seul chiffre à retenir |
| D8 | Ancien statut `completed` hors stock USD et hors contrôles | Importé en **`termine`** avec **`stockUsd = false`** : il compte dans le CA et l'historique, mais ne sort pas de dollars. Le nouveau CRM ne crée jamais de `stockUsd = false` | Reproduit fidèlement l'ancien calcul sans garder un statut fantôme |
| D9 | Bilan « ventes impayées » : `!paid` seulement, sans les ventes payées par avance | **La notion de « vente impayée » disparaît** : la dette est un **solde par client** (§6.1). « Reste à encaisser » = Σ des soldes positifs | Plus de case « payé » à tenir à jour, plus de double comptage avance/paiement ; un seul chiffre juste |

### 13.2 Autres décisions structurantes
- **D10 — Dollars consommés au lancement** : le budget d'un sponsoring sort de la caisse USDT au lancement (`OPE`), comme dans l'ancien CRM. Le paiement d'une facture pub (seuil atteint) est une **trace** (`pubPaiements`) qui remet le solde dû à jour, sans mouvement de caisse : sinon les dollars seraient comptés deux fois.
- **D11 — Dette dès la commande, CA au lancement** : une opération `en_attente` compte dans la dette (le client a commandé et le solde ne « saute » pas à la validation), mais n'entre dans le CA et le coût qu'une fois lancée.
- **D12 — Verrou par date** : le « nouveau départ » et la « clôture » de l'ancien CRM sont remplacés par un seul mécanisme, `settings.caisses.depuis` (solde d'ouverture + verrou de saisie), appliqué aussi par les règles.
- **D13 — Taux figés par construction** : chaque document en USDT porte à la fois les dinars et les centimes, et chaque sponsoring porte son `tauxAchat`. Un changement de taux ne modifie jamais le passé.
- **D14 — Deux modes de primes, Équipe par défaut** : aucune fonction de l'ancien CRM n'est perdue. Le réglage `primes.mode` choisit entre le mode **Équipe** (défaut de l'ancien CRM, barème en points) et le mode **classique** (1 700 DA par tâche, paliers 150 000 / 250 000 / 350 000 DA de gain → 5 000 / 8 000 / 12 000, prime d'encadrement facultative, désactivée par défaut). Les deux modes ne s'additionnent jamais : un seul s'applique au mois calculé. Les tâches comptées pour les primes sont, dans les deux modes, les sponsorings **réalisés** par la personne (`executePar`), plus les tâches manuelles.
- **D15 — Paie = dépenses** : un versement de salaire est une dépense de catégorie paie, rien d'autre. Les paiements « planifiés non payés » n'existent plus : la fiche de paie affiche le reste à payer.
- **D16 — Relance** : un client est « à relancer » s'il doit de l'argent, n'a pas de promesse en cours et n'a pas été relancé depuis `relanceEcartJours` (3) jours. Les tranches de ton restent 0-7 / 8-30 / > 30 jours.
- **D17 — Non repris volontairement** : espace client public, prospects, devis et avoirs, RH détaillée, Meta Live, emails Meta, OCR, assistant IA. Ces fonctions sortent du périmètre « 6 entrées » ; leurs effets sur l'argent sont conservés par l'alignement de l'import.
- **D19 — Primes évaluées, en plus des deux modes** (§7.20) : système ajouté, sans toucher aux modes Équipe / classique ni à leurs données. Il ne modifie la paie que si l'admin coche « utiliser pour la paie ». Productivité = même comptage que les primes actuelles (sponsorings **réalisés** par la personne + tâches manuelles), pas le comptage de l'ancien CRM (toute transaction portant un `employeeId`, quel que soit son type) : on mesure du travail fait, pas des lignes saisies. C'est la cause de l'écart constaté entre ancien et nouveau CRM (ex. 1 750 « tâches » de Wissem dans l'ancien).
- **D20 — Sponsor ouvert (budget par jour, sans date de fin)** (§3.20, §3.21, §6.1, §7.21) — remplace la mention « sponsors ouverts » de D17. Une ligne par jour terminé (id déterministe, dette immédiate au budget prévu, confirmation de la dépense réelle ensuite), clôture automatique 7 jours après l'arrêt par **une seule** opération récapitulative (statut `lance`, sortie USDT au total réel, coût au `tauxAchat` figé à la création). Choix prudents : taux facturé = taux client du palier en vigueur ; changer le taux = **admin seulement** (à la création, le taux est prérempli avec `tauxVente` des réglages et en lecture seule pour l'équipe) ; plafond = alerte (7 jours de budget), jamais blocage ; délai de clôture 7 jours (moins exige de modifier les règles) ; `plateforme` immuable. **Pas de migration automatique** des sponsors ouverts de l'ancien CRM : leur montant est déjà dans le solde importé (§10.5) ; pour continuer, recréer le sponsor dans le nouveau CRM avec comme premier jour **le lendemain du dernier jour facturé** dans l'ancien. USDT : les dollars sortent à la clôture (pas de ligne « USD engagés » dans Argent pour l'instant). **Repris de l'ancien CRM** (`assets/js/open-sponsor.js`) : une ligne par jour terminé (veille, jamais aujourd'hui), estimé = budget en vigueur, confirmation de la dépense réelle (seule la différence touche la dette), budget modifié **effectif le lendemain**, arrêt avec « date de fin = dernier jour facturé », clôture automatique 7 jours après l'arrêt par un récapitulatif, alerte plafond = 7 jours de budget, libellés (Actif / Arrêté / Clôturé, Non confirmé, Confirmer les dépenses…). **Écarts voulus** : lignes et historique des budgets conservés (l'ancien les effaçait) ; pas d'écriture directe de `client.unpaid` (dette = formule §6.1) ; taux par palier, changeable par l'admin seulement ; début au plus 60 jours en arrière (ancien : 730) et jamais dans le futur ; « Annuler l'arrêt » et « Annuler » (sans jour facturé) ajoutés ; clôture faite par tout compte de l'équipe (ancien : admin seulement) ; liste « Ouverts » limitée aux sponsors non clôturés, sans colonne « Total dépensé ».
- **D21 — Argent : chaque compte équipe ne voit que ce qu'il a encaissé** (§4.2, §6.4) — Auteur d'un encaissement = `createdBy` (uid, imposé par les règles ; les versements du studio aussi). Équipe : Argent › Reçu devient « Mon encaissé » (`src/core/mon-encaisse.js` : période jour / semaine depuis dimanche / mois, total et total par mode `liquide` / `baridimob` / `usdt`, liste de SES reçus 7 par 7) ; Dépensé ne montre que SES dépenses, sans budgets ; « Suivi des frais » réservé ; « Qui me doit ? » garde les dettes clients mais seulement SES encaissements ; la tuile « Reçu » de l'accueil ne compte que les siens. Aucun solde de caisse, fonds, résultat, paie ni total global n'est affiché à l'équipe. L'admin voit tout comme avant. **Règles inchangées, risque restant** : `encaissements`, `depenses`, `achatsUsd`, `mouvementsCaisse` restent lisibles par toute l'équipe, car l'accueil (`chargerAccueil` : reçus du mois), la fiche client (historique des paiements par `clientId`), l'historique des sponsors et le contrôle de doublon lisent les encaissements de tous ; une règle `createdBy == uid` ferait échouer ces requêtes. Un employé qui ouvre la console du navigateur peut donc encore lire ces chiffres : c'est un masquage d'écran, pas un secret. Vraie solution (coût estimé : 1 à 2 jours + republier règles et index) : soit filtrer toutes les requêtes d'équipe sur `createdBy` (index composé `createdBy` + `date`) et servir l'historique client depuis un résumé admin ; soit déplacer les totaux sensibles dans des documents réservés à l'admin (Cloud Function ou écriture admin).
- **D18 — Le cache de solde** est le seul chiffre stocké. Il est écrit uniquement en transaction et réparable par `recalculerSoldesClients`. Le contrôle `ecartsSoldes` est affiché à l'admin dans Réglages.
- **D22 — Contrôle interne sans IA** (« Contrôle interne », lot 17) — règles explicites et seuils configurables plutôt qu'un modèle : chaque constat dit la règle, la valeur saisie, la valeur attendue et la période, et une statistique reste « À vérifier » (jamais « erreur »). L'admin décide ; le contrôle ne corrige rien. Nouvelle source d'alerte `controle` (admin seulement) plutôt que de se faire passer pour `equipe`, pour pouvoir filtrer et pour que l'équipe ne puisse jamais les voir ni les modifier. Pas de déclenchement à la création d'une opération (aucun risque pour l'enregistrement).
- **D23 — Observations pub en mode observation** (« Observations publicitaires », lot 18) — le CRM ne parle JAMAIS à Meta ni à TikTok : un agent externe (compte `assistant`, lecture seule sur les pubs) écrit ce qu'il lit dans `observationsPub`, historisé (création seule, id `{sponsorId}_{AAAAMMJJHH}`). Budget CRM, budget plateforme et dépense réelle restent trois notions distinctes ; une comparaison n'est faite qu'à périmètre identique (même type de budget et même devise ; dépense : même période exacte et jours CRM complets), sinon « Non comparable : motif ». Aucune conversion de devise, aucune estimation.
- **D24 — Portail « Tracking client » : un lien secret par client, projection en liste blanche** (« Portail Tracking client », lot 19) — un seul lien par client (tous ses sponsors actifs, décision du dirigeant), code aléatoire de 128 bits dans le **fragment** de l'URL (jamais envoyé au serveur ni dans un Referer) ; le document public `trackingPublic/{code}` est une **projection** reconstruite champ par champ par `core/tracking.projeterPourClient` (seule source), jamais une recopie du CRM ; la correspondance client → code vit dans `trackingLiens/{clientId}` (équipe/admin). Lecture publique par `get` seulement, `list` interdit à tous ; révocation définitive (renouveler = nouveau code). Pas de serveur dans ce lot : la projection est republiée à l'ouverture de la fiche (15 min au plus) ou au clic. Devise : **dinars uniquement** — le client ne voit jamais de dollars ni le coût de la pub (voir « Devise et dépensé » au lot 19).
- **D25 — Demande d'actualisation : une file d'attente, pas un appel** (« Demande d'actualisation client », lot 20) — le CRM ne parle toujours JAMAIS à Meta ni à TikTok : demander une actualisation = écrire UN document `demandesActualisation/{clientId}_{AAAA-MM-JJ}` (jour d'Alger) que l'assistant externe lit et fait avancer. L'id déterministe + la création seule (aucune modification par l'équipe) = une demande par client et par jour, sans doublon possible ; états `en_attente` → `en_cours` → `terminee` / `echouee`, seuls l'assistant et l'admin les changent, jamais de suppression. Une demande n'efface rien : la projection tracking (D24) et son dernier résultat valide ne sont ni lus ni écrits par cette collection. Le client public n'y a aucun accès.
- **D26 — Le lien se fait au niveau de la CAMPAGNE, jamais deviné** (« Confirmer le lien de la campagne », lot 23) — plusieurs clients partagent le même compte pub, et un client peut avoir plusieurs campagnes (parfois dans plusieurs comptes) : lier un sponsor à un *compte* serait faux. Le sponsor garde donc une liste d'**identifiants** de campagnes (≤ 10, jamais des noms) d'un compte, avec un statut `propose` / `confirme`. Le CRM peut *proposer* une campagne (même nom que le client ou un de ses alias) mais ne la lie qu'après le clic « Confirmer » d'une personne. La liste des campagnes vient d'une collection lecture seule `campagnesPub` écrite par l'assistant ; le navigateur ne parle toujours JAMAIS à Meta ni à TikTok (D23, D25). Tout est facultatif : sans liste, « Passer » ne bloque rien.
- **D27 — L'assistant SAISIT en création seule, l'admin VALIDE** (« Saisie par le compte assistant », lot 24, §21) — décision confirmée par le dirigeant (frais, paiements, nouveaux sponsors, paie). Plan gratuit Spark : aucune Cloud Function, tout est imposé par les règles. L'assistant ne crée jamais une écriture d'argent : il dépose une **proposition** (`propositionsAssistant/pa_{cle}`, statut `a_valider`, horodatage serveur) que rien ne lit dans l'argent, les caisses, les soldes ni les rapports. L'admin **valide** (la vraie écriture est créée par la logique existante de `data/metier.js`, sous le **même id** que la proposition : trace `refId` + `valideePar` + `valideeLe`, et rejouer ne double rien) ou **refuse** (motif obligatoire) ; personne ne supprime. Anti-doublon par id déterministe (clé d'idempotence de l'assistant), plafond de **200** propositions en attente (compteur incrémenté dans le même lot, imposé par les règles), montants entiers bornés (≤ 100 000 000). Chaque création / validation / refus écrit une entrée `auditAssistant` dans le même lot (création seule, lecture admin). Paie : *(avant le lot 29 ; l'assistant lit désormais aussi ces collections, D31)* l'assistant ne lisait **jamais** `dossiersRh`, `contratsPaie`, `paieMois` ni les primes ; il lit une **projection** `paieAssistant/{employeId}` écrite par l'admin seul (net, payé, reste du mois ; droit, pris et solde de congés) — conception choisie plutôt qu'un accès en lecture filtré, impossible à restreindre par champ dans Firestore. Congés : lecture de `conges` (rappels via `alertes` catégorie `rappel`), aucune écriture. Révocation : Réglages › Utilisateurs › Actif : non (effet immédiat, toutes les règles exigent un profil actif).
- **D28 — Relance WhatsApp : message affiché et modifiable, jamais envoyé tout seul** (« Relance de paiement en 1 clic », lot 26, §22) — réutilise la relance existante (`relancerClient`, `lienWhatsApp`, `derniereRelance`). Le bouton « Relancer sur WhatsApp » ouvre `wa.me/213…?text=encodeURIComponent(message)` dans un nouvel onglet **seulement au clic** de l'employé, après qu'il a vu et pu corriger le message : aucun envoi automatique, aucun appel externe, aucune Cloud Function. Quatre modèles fr/ar (rappel de paiement, fin de sponsor, bienvenue, renouvellement) avec `{client}` `{montant}` `{date}` ; l'admin peut les remplacer dans Réglages › Clients › Modèles WhatsApp (champ optionnel `settings/general.modelesWhatsApp`, valeurs par défaut dans le code). Choix prudents : seul le modèle **rappel** note `derniereRelance` (une bienvenue ne doit pas masquer un client de « À relancer ») ; sans réglage, le rappel reste le message à trois tons existant (douce / ferme / urgente, `messages.*`) ; téléphone illisible → bouton désactivé + message clair, « Noter comme relancé » reste possible. Aucune règle Firestore ni index modifié (le bloc `settings/general` n'a pas de liste blanche de champs).
- **D29 — Saisie d'un sponsor en 3 clics : reprise du dernier sponsor et avertissement de doublon de client, jamais bloquants** (lot 25, §23) — le choix d'un client existant dans « Nouveau sponsoring » pré-remplit offre, prix, budget, durée, plateforme et compte pub d'après SON dernier sponsor (une lecture `limit 1`, aucune écriture, aucun droit nouveau) ; l'employé corrige seulement ce qui change. Choix prudents : on n'écrase **jamais** un champ que l'employé a touché (choisir une offre à la main protège aussi prix / budget / durée) ; changer de client retire les valeurs reprises non retouchées ; en renouvellement (`?renouveler=`), la reprise est inactive (le sponsoring précédent fait foi) ; « Exécuté par » reste à choisir ; le bouton « Confirmer le lien de la campagne » (lot 23) est inchangé. À la création d'un client, les noms proches (normalisation minuscules / accents / espaces ; distance d'édition ≤ 2, ≤ 1 pour 3-4 lettres ; ou un nom début de l'autre à partir de 4 lettres ; des mots communs comme « Boutique » ne suffisent pas) sont listés avec « C'est lui » (ouvre la fiche existante) ; « Créer le client » reste toujours possible. Aucune règle Firestore ni index modifié.
- **D31 — L'assistant LIT tout le CRM, n'écrit rien de plus** (lot 29, §25) — décision du dirigeant (« Tout lire ») : le rôle `assistant` actif lit (get ET liste) toutes les collections, y compris RH, paie, primes, réglages, journal, `trackingLiens` (liens secrets des clients), `trackingPublic`, `propositionsAssistant`, `auditAssistant`, `compteursAssistant`, `campagnesPub`. Implémentation : une fonction `estAssistant()` ajoutée dans le `allow read` (ou `get`/`list`) de chaque collection ; aucune règle d'écriture touchée, donc aucun surcoût d'expressions sur les écritures (budget ~1000 inchangé). L'écriture de l'assistant est inchangée (création seule de propositions « à valider », alertes, observations pub, campagnes pub, état des demandes d'actualisation) ; jamais de modification ni de suppression ailleurs, rien sur l'argent, les profils, les rôles, les règles. Un assistant désactivé n'a plus aucun droit. **Risque résiduel assumé** : un compte assistant compromis rend TOUT lisible (téléphones clients, paie, RH, primes, et les liens secrets de suivi des clients) — mitigation : mot de passe fort, révocation immédiate par Réglages › Utilisateurs. `firestore.rules` modifié (à republier), `firestore.indexes.json` inchangé.
- **D33 — Anti-fautes de frappe : avertissements NON BLOQUANTS, entiers, aucun droit nouveau** (lot 28, §27) — le « budget » d'un sponsoring est un **TOTAL** en dollars pour toute la durée (pas par jour) ; le formulaire le dit et affiche en direct « 14 $ ÷ 5 jours = 2,80 $/jour » (division entière en centimes, arrondi au plus proche, jamais de flottant). Un module pur (`src/core/anti-fautes.js`) signale offre inconnue du catalogue, budget saisi par jour, taux incohérent ; chaque avertissement propose « Corriger » (valeurs de l'offre la plus proche) et « C'est voulu » (masque pour cette saisie seulement) et **ne bloque jamais l'enregistrement**. Le contrôle interne détecte le même écart a posteriori (clé stable code + opération). Aucune écriture nouvelle, `firestore.rules` et `firestore.indexes.json` inchangés.
- **D32 — Saisie rapide par phrase, 100 % locale, jamais de devinette** (lot 30, §26) — décision du dirigeant (priorité extrême) : dans « Nouveau sponsoring », l'employé tape ou dicte une phrase (« 3amo 5000 14 5 jours ») ; un module pur (`src/core/saisie-phrase.js`) en extrait client, prix DA, budget USD **total**, durée, plateforme et offre du catalogue, puis pré-remplit le formulaire. Aucune IA externe, aucun serveur, aucun appel réseau du CRM, aucune écriture Firestore, `firestore.rules` et `firestore.indexes.json` inchangés. Le bloc est hors du `<form>` : il ne soumet jamais ; ce que l'employé a déjà saisi n'est jamais écrasé ; tout doute (plusieurs clients proches, chiffre ou plateforme ambigus) donne des candidats cliquables, sans rien remplir. Le micro utilise la Web Speech API **du navigateur** (masqué si absente) : le son peut transiter par les serveurs du navigateur, pas par le CRM (limite assumée, affichée à l'écran).
- **D35 — Achats USD par propositions « à valider » + Résultat « encaissé vs avec dettes » ; AUCUNE nouvelle section** (lot 35, §29) — l'assistante dépose des propositions `achat_usd` (création seule) ; l'admin les valide ligne par ligne ou en lot dans la file « À valider » existante et chaque validation crée un achat dans la collection **existante** `achatsUsd` (champs facultatifs `plateforme`, `reference`). Le verrou de date `caisses.depuis` n'est jamais contourné (la ligne est dite bloquée, l'admin décide) ; la référence sert d'anti-doublon ; la caisse payeuse est choisie par l'admin (jamais devinée). Argent › Résultat montre côte à côte « Bénéfice encaissé » (encaissements réels − coûts − dépenses) et « Bénéfice avec dettes » (+ créances clients à la fin du mois) sans toucher au résultat net existant. FIFO : non (plus tard, en option). ⚠ `firestore.rules` modifié (à republier) ; `firestore.indexes.json` inchangé.
- **D36 — Rappel du vendredi 20h : calcul à l'ouverture, persistance dans `settings/general`, AUCUNE règle nouvelle** (lot 36, §30) — à partir du vendredi 20:00 (heure d'Alger) jusqu'au dimanche 23:59, l'admin voit une fenêtre BLOQUANTE « envoie les achats USDT de la semaine à l'assistante » ; les employés une simple fenêtre fermable, une fois par jour. Fonction pure `core/rappel-vendredi.js` ; état dans `settings/general.rappelVendredi {semaine, faitLe, reporteJusqua}` (semaine = date du vendredi acquitté) ; lien du bouton « Ouvrir la discussion » = `settings/general.lienAssistant` (https validé, vide par défaut, jamais codé en dur). Pas de Cloud Function, pas d'alerte écrite (aucune écriture de rappel dans `alertes`, donc aucune règle à toucher). `firestore.rules` et `firestore.indexes.json` inchangés.
- **D34 — « Envoyer les résultats » : une phrase pour le client, jamais de dollars, rien d'envoyé seul** (lot 31, §28) — sur un sponsoring (fiche client › détail) et sur un sponsor ouvert, le bouton ouvre la fenêtre WhatsApp de la relance (message MODIFIABLE, `wa.me` seulement au clic de l'employé, aucun appel externe, aucune écriture). Le texte vient de la dernière observation pub lisible du sponsor (`resultats` + `typeResultat`, types traduits fr/ar). **Règle absolue** : aucun `$`, USD, dollar, budget, marge, ni dette d'autres clients dans le texte du client ; un module pur le garantit (test qui échoue sinon) et l'écran refuse d'ouvrir WhatsApp si l'employé en ajoute. Modèle facultatif `settings/general.modelesWhatsApp.resultats` (≤ 500 car., ignoré s'il contient un terme interdit). `firestore.rules` et `firestore.indexes.json` inchangés.
- **D30 — « Mon tableau du jour » : calcul à l'ouverture de l'accueil, à partir de données déjà lues, sans nouveau droit** (lot 27, §24) — pour l'employé connecté, 4 groupes de lignes cliquables (sponsors qui se terminent aujourd'hui ou dans ≤ 2 jours ; clients à relancer, avec le bouton « Relancer » WhatsApp du lot 26 ; liens de campagne Meta/TikTok à confirmer ; rappels actifs qui le visent). Un employé ne voit que ses sponsors (`executePar` = son membre ; sans membre lié, aucun) ; l'admin voit toute l'équipe. Les clients à relancer sont visibles de tous (déjà le cas dans « À faire »). Aucune donnée de paie ou de RH. Aucun chiffre ajouté en tête (règle des 5 chiffres) : les nombres sont dans les titres de groupes. Listes à pages numérotées (affichage local, D42). Seule lecture ajoutée : les alertes actives (même requête bornée à 300 que l'écran Alertes ; filtre « rappel » en mémoire), jamais bloquante. `firestore.rules` et `firestore.indexes.json` inchangés.
- **D37 — Mot de passe oublié par e-mail Firebase (plan gratuit), message toujours neutre ; AUCUNE règle Firestore** (lot 11bis, §31) — `sendPasswordResetEmail` (Firebase Auth, gratuit) depuis l'écran de connexion et, pour l'admin, par compte dans Réglages › Utilisateurs. L'écran ne révèle jamais si un compte existe (`auth/user-not-found` = même message que le succès) ; l'admin ne voit ni ne choisit jamais de mot de passe ; anti-clics 30 s. `firestore.rules`, `firestore.indexes.json` et la CSP : **inchangés**.
- **D38 — Fiche client : pages en LISTE, pixel, site web, plateformes voulues ; proposition assistante `client_pages`** (lot « fiche client pages », §32) — champs **optionnels** sur `clients/{id}` : `pages` (≤ 20 entrées `{plateforme facebook|instagram|tiktok, pageId ≤ 64, nom ≤ 120, lien '' ou https ≤ 300, principale bool}`), `pixel` (≤ 64), `siteWeb` (https ≤ 300), `plateformesVoulues` (sous-ensemble de instagram|facebook|whatsapp|tiktok). Aucune donnée existante modifiée. Unicité (plateforme + pageId, casse ignorée) et « une seule principale par plateforme » garanties par `core/client-pages.js` (pas par les règles : trop coûteux, voir §32). **`pages` ne se pose pas à la création** (budget de 1000 expressions des règles) mais par modification, sur un chemin de règles « léger ». Type `client_pages` (création seule « à valider ») : la cible est le **client**, pas un document du même id que la proposition → `refId` = `clientId`, `refCollection` = `clients`. **`firestore.rules` modifié (à republier)**, `firestore.indexes.json` inchangé.
- **D56 — Ciblage attendu (client, sponsor) : champ facultatif, validation légère côté règles, alerte calculée** (§49.1) — `ciblageAttendu` {ageMin, ageMax, genre, placements, note} sur `clients`, `operations`, `sponsorsOuverts` ; suggestion à la création d'un sponsor (précédent, sinon client), posée après la création ; alerte `auto_ciblage_{clientId}` pour les clients avec sponsor actif. `ageMin ≤ ageMax` garanti par l'application. ⚠ `firestore.rules` modifié (à republier), index inchangé.
- **D57 — Demande de vérification : l'employé demande, SEULE l'assistante répond ; une demande active par sponsor** (§49.2) — `demandesVerification/ver_{sponsorId}[_n]`, états en_attente → en_cours → verifie | ecart, verdict cohérent imposé par les règles (ok ⇔ 3 critères ok), lecture auteur/admin/assistante, jamais de suppression ; badge « Vérifié par l'assistante ✓ », alerte « À corriger » (`auto_verification_{sponsorId}`), délai annoncé réglable `settings/general.delaiVerification`. La vérification humaine par un collègue (statut `verifie` d'une opération) reste distincte et inchangée. ⚠ `firestore.rules` modifié (à republier), index inchangé.

## Suivi des paiements et des frais (lot 8)
Sous-écrans d'Argent, lecture seule : `#/argent/paiements` et `#/argent/frais` (boutons dans l'en-tête d'Argent), code dans `src/ui/suivi-argent.js`, logique pure dans `src/core/suivi-argent.js`. Paiements : reste à payer par client (cache `soldeDzd`, plus grand d'abord), ancienneté (`detteDepuis`), promesses (`promesse`), avances (solde < 0), retards (> 30 jours ou promesse dépassée), derniers encaissements ; filtres recherche, période, caisse, mode. Frais : dépenses de la période par catégorie (parts en %), budgets mensuels (Réglages › Budgets) quand la période est un mois entier, liste filtrée (catégorie, caisse, libellé) ; la paie n'est pas comptée pour l'équipe. Lectures limitées à la période (`date` entre deux bornes). Listes de 7 par `listePaginee` ; totaux sur l'ensemble filtré. Aucune règle ni index modifié.
---

## 14. Historique des sponsors (Clients › Historique)

Sous-écran `#/clients?vue=historique` (bouton « Historique » de l'écran Clients), **lecture seule**. Logique pure : `src/core/historique.js` (période, tri, filtres, totaux) ; lecture : `src/data/historique.js` (sponsorings de la période, `limit` 500, clients, encaissements) ; écran : `src/ui/historique.js` (liste `listePaginee`, 7 lignes à la fois).
- Période par défaut : mois en cours ; 30 j / 90 j / tout pour élargir (relecture). Filtres : nom du client, statut, plateforme, exécutant, client qui doit / à jour.
- Totaux sur l'**ensemble filtré** : nombre, CA (hors sponsorings en problème), encaissé (encaissements de la période des clients de la liste).
- Pas de « payé » par sponsoring (D9 : la dette est un solde par client) : la ligne affiche ce que le client doit encore.
- Les lignes sont rendues par un registre `LIGNES` (type → rendu) : d'autres types de lignes pourront s'y ajouter.
- Aucun changement de `firestore.rules` ni de `firestore.indexes.json`.
---

## 14. Clients rentables (lot 10)

Sous-écran de Clients, **admin seulement** : `#/clients?vue=rentables` (bouton « Clients rentables » dans l'en-tête de Clients). Lecture seule, aucun nouveau document ni règle ni index.

- **Calcul** (`core/clients-rentables.js`, pur) : `classementClients({operations, lignes, clients, du, au, seuilPct, inclureSansVente})` s'appuie sur `resultat.rentabiliteParGroupe(…, 'clientId')` (opérations réalisées `lance|verifie|termine`, `jourExecution` dans la période, coût = `usdCentsVersDzd(budget, tauxAchat)` par ligne). Chaque client : `{clientId, nom, nb, caDzd, coutDzd, margeDzd, pct (1 décimale, null si CA 0), perte, faible}`. `faible` = marge × 100 < seuil × CA (entiers, strictement sous le seuil) ; une marge négative est toujours « faible ». `lignes` accepte des lignes génériques `{clientId, caDzd, coutDzd, jour?, id?, clientNom?, libelle?}` (prévu pour les sponsors ouverts) ; elles comptent pour 1 sponsor chacune.
- `filtrerClassement` (recherche sans accent, marge faible, à perte, tri bénéfice | CA | marge %), `totauxClassement` (sur tout l'ensemble filtré), `ventesMargeFaible` (opérations ou lignes sous le seuil, la pire d'abord), `periodeRentables` (30 / 90 / 365 jours inclus, ou tout).
- **Seuil** : 10 % par défaut, choisi à l'écran (5, 10, 15, 20, 30). Un réglage facultatif `margeMinPct` (non écrit par l'application) est lu s'il existe ; la règle D7 (`margeMinDzdParUsd`, en DA par dollar) reste celle de la saisie d'un sponsoring.
- **Lecture** (`data/clients-rentables.js`) : opérations dont `jourExecution ≥ début de période` (90 jours par défaut ; « depuis le début » lit tout) + clients. Pas d'index composé.
- **Écran** (`ui/clients-rentables.js`) : `listePaginee` (pages numérotées, D42) pour le classement et pour les ventes à marge faible ; un tap sur un client ouvre sa fiche.
## Section RH (Équipe › RH, admin seulement)
- Écran `#/equipe/rh` (liste, filtres actif/archivé, contrat, alertes, pages numérotées) et `#/equipe/rh?emp={id}` (fiche : dossier, solde, congés). Code : `src/core/rh.js` (pur), `src/data/rh.js`, `src/ui/equipe-rh.js`.
- Collections facultatives, **admin seulement (lecture comprise)** : `dossiersRh/{employeId}` (poste, contrat, dates, contacts, notes, `droitAnnuel` ; jamais supprimé) et `conges/{id}` (employeId, type annuel/maladie/sans_solde/autre, du, au, `jours` entier ouvré, note ; annulable).
- Jours ouvrés = hors vendredi et samedi. Droit annuel 30 j par défaut. Seul le congé annuel entre dans le solde (année du début). Solde insuffisant ou chevauchement : avertissement avec « Enregistrer quand même », pas de blocage.
- Alertes (fenêtre 30 j) : fin de contrat, contrat terminé, fin d'essai, anniversaire d'embauche, ≥ 3 jours d'absence dans le mois. Paie, absences et primes ne sont pas modifiées. Pas d'index composite requis.
---

## Alertes et suivi (compte « assistant »)

Sous-écran d'**Aujourd'hui** (route `#/alertes`, aucune entrée de menu ajoutée). Accueil : bouton « Alertes et suivi » (nombre d'urgentes) et, s'il y a des urgentes, **une seule** ligne en tête de « À faire » ; toujours 5 chiffres au plus.

**Trois sources**, affichées ensemble, triées par urgence (actives d'abord, puis urgent > attention > info, puis la plus récente), 7 à la fois (`listePaginee`), filtres état / niveau / catégorie / origine / recherche ; compteurs calculés sur l'ensemble filtré.
1. **Automatiques** (`core/alertes.alertesAutomatiques`, jamais stockées, recalculées à l'ouverture) : dette > 7 j (> 30 j = urgent, via `debts.ancienneteJours/tranche`), promesse échue (prioritaire sur la dette du même client), compte pub au seuil d'alerte (`ad-accounts.comptesEnAlerte` ; à payer = urgent), campagne à renouveler (`operations.campagnesARenouveler`), signalement/réclamation ouvert (> 7 j = urgent), passation non confirmée des 7 derniers jours (veille ou avant = urgent).
2. **Notes de l'équipe** (`source: 'equipe'`, id `alr_…`, sans clé).
3. **Assistant** : agent externe connecté avec un compte Firebase de rôle `assistant` (créé par l'admin dans Réglages › Utilisateurs, sans membre). Il écrit par l'API REST Firestore.

### Schéma `alertes/{id}`
| Champ | Type | Sens |
|---|---|---|
| titre | str(1..120) | |
| texte | str(≤2000) | |
| source | `'equipe'` \| `'assistant'` | jamais modifiable |
| niveau | `'urgent'` \| `'attention'` \| `'info'` | |
| categorie | `'compte'` \| `'pub'` \| `'paiement'` \| `'rappel'` \| `'suivi'` | |
| lien | null \| `{type: 'client'\|'compte'\|'employe'\|'autre', id: str?([A-Za-z0-9_-]{1,128}), nom: str(≤120)}` | lien libre |
| cle | str?(`[A-Za-z0-9_.:-]{1,100}`) | assistant : obligatoire ; équipe : null |
| statut | `'nouvelle'` \| `'en_cours'` \| `'confirmee'` (actifs) \| `'ignoree'` \| `'resolue'` (clos) | anciens `'ouvert'`/`'regle'` lus comme nouvelle/résolue |
| visibilite | `'equipe'` \| `'admin'` | `admin` : l'équipe ne la voit jamais |
| date | jour | |
| resoluPar, resoluLe | uid?, ms? | posés (au nom du compte connecté, maintenant) pour un état clos, null sinon |
| auteurNom, resoluParNom, resolution | facultatifs str(60/60/500) | |
| createdAt/By, updatedAt/By | ms/uid | |

**Règle de la clé** : id = `'cle_' + cle`. Même clé = même alerte : l'agent lit d'abord le document (404 = libre), le crée (`currentDocument.exists=false`), sinon le met à jour avec un `updateMask` (sans toucher `createdAt/createdBy/source/cle`). Aucun doublon possible.

### Droits (firestore.rules, bloc `alertes`)
- **assistant** : **depuis le lot 29 (D31, §25) lit TOUTES les alertes** (visibilité `admin` et contrôle interne compris, requêtes sans filtre) ; avant : ses alertes et celles de visibilité `equipe` (un document absent est lisible : 404) ; crée avec `source: 'assistant'`, `statut: 'nouvelle'`, id dérivé de la clé, visibilité `equipe` ou `admin` ; met à jour SES alertes seulement ; ne supprime jamais ; **écriture refusée sur toutes les autres collections** (lecture : tout, lot 29) sauf la création d'observations `observationsPub` (lot 18), `campagnesPub` (lot 23), `demandesActualisation` (lot 20) et le lot 24 (§21 : propositions « à valider », lecture de `conges` et de `paieAssistant`) (matrice des règles), ne modifie même pas sa langue ; lit tous les profils (lot 29 ; avant : le sien seulement). Dans le navigateur, ce compte voit un simple message (pas de CRM).
- **équipe** : lit et requête seulement `visibilite == 'equipe'` (les requêtes doivent porter ce filtre) ; crée des notes (`equipe`, sans clé, id hors `cle_…`) ; change l'état de toute alerte visible ; modifie le contenu des notes de l'équipe.
- **admin** : tout, dont supprimer et la visibilité `admin` ; jamais la source, la clé ni la création.

Lectures limitées et sans index composé : alertes actives (≤ 300) + closes (≤ 100), égalités seulement (`statut in`, `visibilite ==`).
Fichiers : `src/core/alertes.js`, `src/data/alertes.js`, `src/ui/alertes.js`, `src/i18n/{fr,ar}.alertes.js`, tests `tests/unit/alertes.test.js`, `tests/rules/alertes.test.mjs` (+ rôle `assistant` dans la matrice), `tests/e2e/ui-alertes.test.mjs`. Le schéma détaillé pour l'agent externe est remis hors dépôt.
## Contrôle interne (lot 17)

Contrôle **déterministe** (aucune IA, aucun appel externe) des sponsorings et des encaissements saisis par l'équipe. `src/core/controle-interne.js` (pur) produit des constats `{code, niveau, titre, explication, operationId, clientId, employe, date}` ; `src/data/controle-interne.js` les publie comme alertes ; `src/ui/alertes.js` le déclenche.

- **Niveaux** : `certain` (incohérence technique : prix ≤ 0, lancement avant la commande ou fin avant le début, prix ≠ prix de l'offre sans note, doublon exact client + offre + plateforme + jour — seule la 2e saisie est signalée —, dernier paiement supérieur à la dette sans « avance » dans la note, sponsoring actif d'un client archivé) → alerte `urgent` ; `a_verifier` (prix, budget ou durée ≥ 2 × ou ≤ ½ de la **médiane** du client, plateforme jamais utilisée par ce client, saisie entre 23 h et 5 h, sans exécutant sauf import) → `attention`, libellé « À vérifier », jamais « erreur » ; `inhabituel` (écart ≥ 1,5 ×, ou 3e saisie du même client le même jour) → `info` ; `donnees_insuffisantes` (moins de 5 opérations **antérieures** du client) : aucun contrôle statistique, constat retourné mais **non publié**.
- **Seuils** : `SEUILS_CONTROLE` (`minHistorique` 5, `fenetreJours` 30, `ecartForte` 2, `ecartModere` 1,5, `maxParJour` 3, `nuitDe` 23, `nuitA` 5, `joursWeekend` vide = pas de contrôle de week-end), surchargeables par l'option `seuils`. L'historique d'une opération = les opérations du client saisies **avant** elle (le texte d'une alerte ne change donc pas quand de nouvelles opérations arrivent).
- **Lectures bornées** (admin seulement, à l'ouverture de « Alertes et suivi ») : opérations des 30 derniers jours (≤ 300), encaissements des 30 jours (≤ 300), offres (≤ 200), alertes `controle` existantes (≤ 500), et par client concerné (≤ 40) ses 30 dernières opérations (index `clientId` + `date` existant). Au plus 60 écritures par ouverture. Aucun index nouveau.
- **Publication** : `alertes/ctl_{code}_{opérationId}` (encaissement : son id), `source: 'controle'`, `visibilite: 'admin'`, `cle: null`, `statut: 'nouvelle'`, `auteurNom` = exécutant. Id déterministe : réexécuter ne crée aucun doublon. Même texte (donc mêmes valeurs saisie/attendue) ⇒ **rien n'est écrit** : une alerte ignorée ou résolue le reste. Texte différent (la valeur a changé) ⇒ contenu mis à jour et alerte clôturée rouverte (une alerte active garde son état). Le texte est écrit dans la langue de l'admin au moment du calcul.
- **Sécurité** : le contrôle n'écrit QUE dans `alertes` ; il ne modifie jamais un montant, un paiement, une dette ni un sponsor. Une erreur du contrôle est avalée (l'écran Alertes s'ouvre quand même). Le contrôle **après chaque création d'opération** n'est volontairement pas branché (risque de ralentir l'enregistrement ; le calcul à l'ouverture suffit).
- **Règles** (⚠ `firestore.rules` modifié, à republier ; `firestore.indexes.json` inchangé) : `source` accepte `'controle'` ; l'admin seul crée une telle alerte, avec id `ctl_…`, sans clé, visibilité `admin`. L'équipe et l'assistant ne la lisent, ne la créent, ne la modifient ni ne la suppriment (tests autorisé et refusé dans `tests/rules/alertes.test.mjs`).
- **Écran** : filtre « Origine » › « Contrôle » (admin), liste à pages numérotées comme les autres alertes ; détail : règle, valeur saisie, valeur attendue, période ; boutons Résoudre / Ignorer / Voir le client.
- **Vitesse et période (02/01/2027)** : l'écran Alertes s'affiche dès que les alertes sont lues ; le contrôle tourne **ensuite**, sans bloquer (un seul à la fois), et la liste se met à jour s'il a écrit. Ses écritures partent en parallèle (avant : une par une, jusqu'à 60 allers-retours avant d'afficher l'écran). La comparaison des textes ignore la « Période : du … au … » finale (`texteComparable`) : la fenêtre de 30 jours glisse chaque jour, ce qui réécrivait chaque jour toutes les alertes Contrôle et **rouvrait celles résolues ou ignorées**. Au-delà de 500 alertes `controle` lues, chaque création prévue est relue avant d'être écrite (jamais de retour à « nouvelle » d'une alerte résolue non lue).
- **Traiter en une fois (02/01/2027, admin)** : bloc « Traiter en une fois (N) » au-dessus des filtres ; alertes stockées et actives de la liste affichée, regroupées par type (`cleTypeAlerte` : contrôle → intitulé sans le client ; sinon origine + catégorie), 5 types au plus ; toucher un type filtre la liste ; « Tout résoudre » → confirmation avec le nombre, note facultative, puis `resoudreParLot` (même changement d'état que « Résoudre », envoyé par paquets de 200 avec `writeBatch`). Rien n'est supprimé, chaque alerte reste dans « Closes » et peut être rouverte. Les alertes automatiques ne sont pas concernées. Règles inchangées.
- Tests : `tests/unit/controle-interne.test.js`, `tests/unit/alertes-lot-periode.test.js`, `tests/e2e/ui-controle-interne.test.mjs`.

## Supervision admin (lot 21)

Sous-écran **admin seulement** d'Alertes (bouton « Supervision », route `#/alertes/supervision` ; `alertes/supervision` ∈ `SOUS_ROUTES_ADMIN`, l'équipe voit « Réservé au responsable » ; aucune entrée de menu). Lectures bornées, listes 7 par 7 (`listePaginee`). Logique pure : `src/core/supervision.js` ; données : `src/data/supervision.js` ; écran : `src/ui/supervision.js` ; textes `src/i18n/{fr,ar}.supervision.js`.

1. **Santé des alertes** : nombre par état (anciens états lus), par niveau et par origine (équipe / assistant / automatique / contrôle), et les plus anciennes alertes **actives** non traitées (≤ 21, 7 par 7). Alertes stockées : mêmes bornes que l'écran Alertes (actives ≤ 300, closes ≤ 100) ; l'origine « automatique » ajoute le nombre d'alertes calculées.
2. **Fraîcheur de l'assistant** : dernière écriture (max de `updatedAt`/`createdAt`) des alertes `source == 'assistant'` (≤ 300, égalité seule, sans index). États « à jour » (âge ≤ seuil, pile au seuil inclus), « en retard », « jamais reçu » (aucune alerte datée : rien n'est inventé). Seuil par défaut **6 h**, réglable (entier 1–168) dans l'écran et gardé dans `settings/controle.seuilAssistantHeures`.
3. **Dernier contrôle interne** : le lot 17 n'ayant pas de journal, un document facultatif **`settings/controle`** `{dernierLe, nbConstats, nbErreurs, seuilAssistantHeures}` est écrit par l'admin à chaque exécution (`executerControle` : constats trouvés, 0 erreur ; si le contrôle échoue : `nbErreurs` 1, `nbConstats` null). Sans document : « Jamais exécuté ».
4. **Matrice des rôles** (lecture seule) : calculée par `matriceRoles` à partir de `ROLES_COMPTES`, `MENU` et `SOUS_ROUTES_ADMIN` (écrans visibles, réservés à l'admin, refusés à l'équipe ; l'assistant n'a aucun écran, il n'écrit que des alertes par l'API).

**Règles** (⚠ `firestore.rules` modifié, à republier ; `firestore.indexes.json` inchangé) : `settings/controle` lu et écrit par l'admin seul (champs bornés, aucun champ inconnu) ; `settings` : lecture d'un document (`get`) pour l'équipe sauf `controle`, **liste de la collection réservée à l'admin** (et, lot 29, à l'assistant, qui lit aussi `controle`) (l'app ne lit que `settings/general`). Tests autorisé et refusé dans `tests/rules/alertes.test.mjs` ; `tests/rules/matrice.test.mjs` ajusté (requête `settings` : admin seul).
Tests : `tests/unit/supervision.test.js`, `tests/e2e/ui-supervision.test.mjs`.

## Observations publicitaires (lot 18, mode observation)

**But** : l'agent externe (compte `assistant`, déjà limité aux alertes) écrit à **09 h, 11 h et 13 h (Alger)** ce qu'il LIT sur Meta / TikTok pour chaque sponsor suivi ; le CRM l'affiche et le compare, sans jamais appeler une plateforme (D23). Le guide détaillé de l'agent (schéma, créneaux, requêtes REST) est remis hors dépôt, en complément de celui des alertes.

### Schéma `observationsPub/{sponsorId}_{AAAAMMJJHH}` (historisé : création seule)
| Champ | Type | Sens |
|---|---|---|
| sponsorId | str(`[A-Za-z0-9_-]{1,100}`) | sponsor ouvert (`so_…`) ou opération |
| sponsorType | `'ouvert'` \| `'operation'` | |
| plateforme | `'meta'` \| `'tiktok'` | |
| comptePubId | str?(id CRM ≤ 128) | |
| compteExterne, campagneId, annonceId | str?(`[A-Za-z0-9_.:-]{1,64}`) | identifiants plateforme |
| statutPlateforme | `'actif'`\|`'en_examen'`\|`'en_pause'`\|`'refuse'`\|`'desactive'`\|`'termine'`\|`'inconnu'` | |
| budgetType, budgetCents | `'quotidien'`\|`'total'`\|null, int?(0..10¹¹) | budget **configuré sur la plateforme** ; null ensemble |
| devise | `[A-Z]{3}` | devise du compte pub, jamais convertie |
| depenseCents, resultats | int?(0..10¹¹), int?(0..10⁹) | dépense **réelle** et résultats sur la période |
| typeResultat, erreur | facultatifs : `typeResultat` = clé de la liste fermée `TYPES_RESULTAT` (messages, clics, prospects, achats, vues, interactions, abonnes, couverture, impressions, installations, autre) ; `erreur` str(300) | `typeResultat` peut être publié chez le client (§18) : jamais de texte libre |
| periodeDu, periodeAu | jours (Alger) | du ≤ au ≤ jour du créneau |
| collecteLe | ms | dans `[début du créneau, +2 h[`, ≤ maintenant + 5 min |
| creneau | `'AAAAMMJJHH'` (heure d'Alger) | 09, 11 ou 13 prévus |
| qualite | `'complete'`\|`'partielle'`\|`'periodee'`\|`'erreur'` | `erreur` ⇒ aucun chiffre |
| source | `'assistant'` \| `'admin'` | = rôle du compte qui crée |
| createdAt, createdBy | ms, uid | |

**Logique pure** (`src/core/observations-pub.js`, `tests/unit/observations-pub.test.js`) : `validerObservation` (miroir des règles), `creneauDe`/`msCreneau`/`idObservation`/`creneauPrevu`, `dernierCreneauAttendu(now, {margeMin: 60})`, `fraicheur` → `a_jour` (collectée depuis le début du dernier créneau dû, créneau + 60 min) / `perime` / `jamais` (rien d'inventé) ; `budgetCrm` (sponsor ouvert : palier du jour, quotidien USD ; opération : `budgetUsdCents`, total USD) ; `comparerBudget` et `comparerDepense` → `{comparable, ecart: {cents, pourcent, sens}, motif}` — motifs `aucune_observation`, `qualite_erreur`, `observation_invalide`, `budget_plateforme_absent`, `budget_crm_absent`, `type_budget_different`, `devise_differente`, `depense_plateforme_absente`, `depense_crm_absente`, `periode_differente`, `periode_incomplete` (un jour de la période n'a pas encore sa ligne CRM, toujours le cas du jour en cours) ; `depenseCrmSponsorOuvert(lignes, du, au)` ; `problemesConfirmes`.

**Règles** (bloc `observationsPub`) : création par l'assistant ou l'admin seulement, source = rôle, id = `sponsorId + '_' + creneau`, champs stricts et bornés (aucun champ inconnu, donc aucun secret), `createdBy` = soi ; **update interdit à tous**, delete admin seulement ; lecture (`get`, `list`) équipe + admin ; l'assistant peut seulement `get` un id **inexistant** (404 = créneau libre), jamais lire une observation existante ni lister — l'option la plus restrictive qui garde l'idempotence. Un second envoi au même créneau est refusé (pas d'écrasement). Tests : `tests/rules/observations-pub.test.mjs` (autorisé ET refusé : admin, équipe, assistant, anonyme, sans profil, désactivés) et la matrice (`tests/rules/matrice.test.mjs`).

**Écran** : écran du sponsor ouvert (`#/sponsor-ouvert/{id}`, aucune entrée de menu), carte « Dernière observation » (`src/ui/observations-pub.js`) : carte résultat (§17) avec fraîcheur (vert à jour, orange périmée, gris jamais ; rouge si annonce refusée / compte désactivé), statut plateforme, 3 chiffres (budget plateforme, dépensé sur la période, résultats), bandeau d'écart de budget CRM ↔ plateforme ou « Budget non comparable : motif », une ligne pour la dépense, détail complet au clic ; historique 7 par 7 (`listeCurseur`, 8 documents lus à l'ouverture, la suite au clic ; index `observationsPub (sponsorId ↑, collecteLe ↓)`, repli sans index). Lecture refusée (règles pas encore publiées) : « Observations indisponibles », l'écran marche. Sponsorings à date fixe : logique prête (`sponsorType: 'operation'`), affichage pas encore branché.

**Alerte automatique** : `alertesAutomatiques({…, observations})` ajoute `auto_observation_{sponsorId}` (urgent, catégorie pub, visible par l'équipe) quand la DERNIÈRE observation lisible (qualité ≠ erreur) d'un sponsor dit `refuse` ou `desactive` ; une observation plus récente « actif » l'efface ; id stable = jamais de doublon ; lien vers le sponsor ouvert. Lecture `observationsRecentes` : 26 dernières heures, ≤ 300, filtre sur un seul champ (aucun index composé), vide en cas d'erreur (écran Alertes, Supervision et compteur de l'accueil).

⚠ `firestore.rules` modifié (à republier) ; `firestore.indexes.json` modifié (index `observationsPub`, à publier). Test navigateur : `tests/e2e/ui-observations-pub.test.mjs` (création REST par l'assistant, écran 360 px, alerte).

## Réglages complétés (lot 12)

Réglages ajoutés **sans rien changer** aux clés existantes (aucun défaut ni sens modifié) ; tous facultatifs, validés par `validerReglages`, fusionnés avec les défauts par `fusionnerReglages` (un ancien `settings/general` sans ces clés reste valide). **Aucun changement de `firestore.rules` ni de `firestore.indexes.json`** (les règles n'imposent pas de liste de clés).

| Clé | Contenu | Validation |
|---|---|---|
| `entreprise.activite/email/adresse2/nif/rc/nis/ai/mentionLegale` | s'ajoute à `{nom, telephone, adresse}` ; imprimé dans l'en-tête et le pied des reçus et relevés | texte ≤ 80/120/120/30/200 |
| `paiements` | `{ccp, baridimob, redotpay, usdt: str(80) = '', afficherSurDocuments: bool = false}` ; bloc « Comment payer » sur reçus et relevés seulement si `afficherSurDocuments` | texte, booléen |
| `messages` | `{relanceDouce, relanceFerme, relanceUrgente: str(500) = ''}` ; `''` = message par défaut ; utilisés par la relance WhatsApp (Clients › À relancer) | texte |
| `alertes` | `{clientInactifJours: 30, priseEnChargeH: 12, livraisonH: 48}` (reprise de l'ancien « Relation client ») ; 0 = pas d'alerte | entier 0–365 / 0–720 |

Code : `src/core/reglages-sections.js` (`enteteEtendue`, `moyensPaiement`, `gabaritsRelance`), `src/ui/reglages-sections.js` (sous-écrans `legal`, `paiements`, `relances`, `alertes`, admin seulement), textes `fr.sections.js` / `ar.sections.js`. L'accueil Réglages est groupé en 5 cartes (Entreprise, Argent, Clients, Équipe, Données), 7 lignes au plus chacune. **`alertes.*` est stocké mais pas encore lu** par les alertes de l'accueil (à brancher quand ces alertes existeront).
---

## 14. Section Studio (lot 11) — Clients › Studio

Portage de l'ancien CRM (`assets/js/studio.js`) : mêmes règles, mêmes libellés, mêmes alertes ; les globals (`Ext`, `appState`, HTML Tailwind en chaînes, `onclick` globaux) sont remplacés par `src/core/studio.js` (logique pure, testée), `src/data/studio.js` (transactions) et `src/ui/clients-studio.js` (écran). Correspondances : `findConflict` → `conflitRdv`, `freeSlots` → `creneauxLibres`, `payInfo` → `etatPaiement`, `dueBadge` → `etatRemise`, `GuardsAlerts` → `alertesStudio` + `tacheStudio`.
Réservations du site client (`studio-site-sync.js`, `studio-crm-link.js`) : **reprises en lecture seule par le pont du site (§39, D46)** — le CRM lit le projet Firebase du site sans jamais l'écrire. Non repris : calendrier mensuel (remplacé par les filtres jour / semaine / mois et la liste de 7) ; création de client dans le formulaire (se fait dans Clients).

**Route** : `#/clients?vue=studio&onglet=rdv|shooting` (bouton « Studio » de l'écran Clients ; aucune entrée de menu ajoutée).

**Collections**
- `rdvStudio/{id}` : `clientId, clientNom, telephone, date (jour), heure ('HH:MM'), dureeMin (15–720), debut, fin (minutes, fin = debut + dureeMin ≤ 1440), type, prixDzd (int ≥ 0), versements [], statut ('confirme'|'termine'|'annule'), venteId?, note`, + métadonnées.
- `rdvStudioJours/{jour}` : `{creneaux: {rdvId: {debut, fin}}}` — index des créneaux actifs du jour (confirmés et terminés).
- `shootingsStudio/{id}` : `clientId, clientNom, telephone, produit, dateShooting?, dateRemise, prixDzd, versements [], statut ('a_faire'|'shooting_fait'|'retouche'|'livre'), livreLe?, venteId?, note`, + métadonnées.
- `studioReglages/general` (admin) : `ouverture, fermeture, dureeDefautMin, unParJour`.
- Un versement : `{encaissementId, montantDzd, date, caisse}`.

**Anti-chevauchement** : deux rendez-vous non annulés ne se superposent pas le même jour (bout à bout permis) ; option « un seul rendez-vous par jour ». Vérifié dans l'écran, puis DANS la transaction (`creerRdv`, `modifierRdv`, réactivation) qui relit l'index du jour : deux téléphones ne peuvent pas réserver le même créneau. Garde-fou des règles : un rendez-vous actif doit figurer dans l'index avec les mêmes minutes (même lot), un annulé ne doit pas y figurer, l'index ne change qu'une entrée à la fois et ne garde qu'une entrée si `unParJour`. Le chevauchement lui-même n'est pas recalculé par les règles (pas de boucle possible).

**D20 — Argent du studio** : un versement est un **encaissement** ordinaire du client (même validation, même verrou de date, même cache de solde) écrit dans la même transaction que sa trace sur la fiche. La **vente** (`ventes`, type `studio` / `shooting`) n'est créée qu'au passage à « Terminé » (rendez-vous) ou « Livré » (shooting), si le prix est fixé, datée de ce jour. Avant cela, un acompte apparaît comme une avance du client ; une annulation ne supprime rien (l'argent reste compté, le cas se règle comme une avance). Après la vente, prix et client sont figés (règles). Suppression : admin seulement, sans versement ni vente.

**Accueil** : une seule ligne « À faire » (`afaire.studio`, priorité 6) résume rendez-vous du jour / demain, rendez-vous proches (≤ J+2) avec solde, remises en retard ou sous 2 jours. Les 5 chiffres ne changent pas. Une panne de lecture du studio ne bloque pas l'accueil.

**Lectures bornées** (aucun index composé) : rendez-vous de la période affichée (`date` entre `du` et `au`, 500 max) ; shootings ouverts + remises du mois ; accueil : rendez-vous de J à J+2 et shootings ouverts.

---

## 15. Pagination à curseur (lot 15) — « on ne lit jamais la page 2 avant de l'ouvrir »

**Décision** (révisée par la D42, §35 : pagination NUMÉROTÉE, 5 lignes sur téléphone / 8 ailleurs, plus aucun « Voir plus ») : toute liste affiche une page à la fois (à l'origine : 7 éléments puis « Voir 7 de plus »). Pour les listes qui grossissent sans limite (catégorie A), on ne lit plus toute la collection : la requête lit **8 documents** (7 affichés + 1 pour savoir s'il en reste), et le lot suivant **seulement au clic**, à partir du dernier document lu (`orderBy` + `startAfter` + `limit`). Les pages déjà lues ne sont jamais relues ; une nouvelle lecture ne repart de zéro que si un filtre change ou après une écriture (rechargement de l'écran). Les totaux portent toujours sur l'ensemble filtré, calculés par le serveur (`count()` / `sum()`, aucun document téléchargé) ou par une lecture bornée séparée.

```
écran ──► listeCurseur (ui/pagination.js) ── clic sur un numéro de page ──┐
              │ dessine items, compteur, bouton / « Réessayer »          │
              ▼                                                          ▼
          creerPaginateur (core/pagination-curseur.js) : items[], encore, erreur, suivante()
              │  1 flux  = liste simple        n flux + comparer = fusion triée (fiche client)
              ▼
          creerFlux(lirePage, {lot = 8, filtre})  ── tampon : le 8e document attend le prochain clic
              ▼
          lecteurFirestore (data/pagination-curseur.js) : where + orderBy + startAfter(dernier) + limit(n)
              └─ index composé absent (failed-precondition) au 1er lot → lecture simple (where seul) une fois,
                 triée ici, puis pages servies depuis la mémoire (lecteurAvecRepli)
          totaux(collection, where, {sommes}) → count()/sum() côté serveur
```

- **Logique pure** (`src/core/pagination-curseur.js`, testée sans Firestore) : `creerFlux`, `enchainerFlux` (deux sources l'une après l'autre), `creerPaginateur` (une seule lecture en cours ; une erreur réseau garde les lignes déjà là et « Réessayer » reprend au même curseur ; `suivante()` ne rejette jamais), `pagesMemoire` (liste déjà en mémoire), `lecteurAvecRepli`, `comparerRecentsDabord` (date ↓, createdAt ↓, id ↓).
- **Filtre local** (`creerFlux({filtre})`) : pour ce que la requête ne peut pas filtrer (archivés, studio hors tri par nom). Lots de 20 par défaut, 8 quand le filtre écarte peu. Au pire (filtre très rare) on lit jusqu'à remplir la page : jamais plus que l'ancienne lecture complète.
- **Instrumentation** : `statsLectures` (`globalThis.__hichemLectures`) compte les documents lus par collection ; le test `tests/e2e/ui-pagination-curseur.test.mjs` prouve 8 lectures à l'ouverture pour une liste de 30, puis 8 de plus au clic (Clients, fiche client, Historique).

**Écrans migrés (lecture à curseur)**

| Écran | Requête | Totaux |
|---|---|---|
| Fiche client › historique | fusion de 3 flux `clientId ==`, `date ↓, createdAt ↓` (opérations, ventes, encaissements) + sponsors ouverts et solde d'ouverture (petite liste en mémoire) ; plus récent d'abord ; solde après chaque ligne calculé en remontant depuis `client.soldeDzd` (`core/debts.soldesDepuisFin`) | contrôle « écart de solde » affiché seulement quand tout l'historique est lu |
| Fiche client › Détails (reçus, réclamations) | mêmes flux, lus **à l'ouverture** de « Détails » | — |
| Fiche client › reçu, relevé, offres | lecture complète du client (`chargerFicheClient`) **seulement au clic** (offres : immédiat si tous les sponsorings sont déjà lus) | — |
| Clients (Tous, Studio, sans recherche) | `nomRecherche ↑` (Studio : index existant) ; tri solde `soldeDzd ↓` ; ancienneté : `detteDepuis > ''` ↑ puis les autres par nom | nombre : `count()` (moins les archivés) |
| Historique des sponsors | `date ≥ du`, `statut`/`plateforme`/`executePar ==`, `clientId in` (≤ 30, depuis la recherche par nom faite sur les clients en mémoire), `date ↓, createdAt ↓` | nombre, CA, problèmes : `count()`/`sum(prixDzd)` ; encaissé : `sum(montantDzd)` des encaissements de la période (des clients filtrés si recherche/dette) |
| Argent › Reçu (responsable) | encaissements du mois, `date ↓, createdAt ↓` | jour et mois : `sum(montantDzd)`, `count()` |
| Équipe › À vérifier › déjà vérifiées | `statut == 'verifie'`, `verifieLe ↓`, `limit 7` | — |

**Repli « borné »** (Historique) : si plus de 30 clients correspondent à la recherche / au filtre « dette », ou si un index n'est pas encore publié, on revient à l'ancienne lecture (500 sponsorings de la période au plus, filtres et totaux ici). Changement de sens assumé : « Encaissé » = argent reçu sur la période (des clients cherchés), et non plus « des seuls clients présents dans la liste filtrée » quand un filtre statut / plateforme / exécutant est actif.

**Listes gardées en lecture complète (catégories B et C)** et pourquoi :
- *Bornées par nature* (B, pages numérotées) : sponsorings « lancés » à vérifier (sélection « Tout »), sponsors ouverts vivants, RH, alertes, studio (période ≤ 500), comptes pub, utilisateurs, équipe.
- *Besoin de tout l'ensemble* (C) : Qui me doit ? (compteurs dettes / retards / promesses / avances → seulement les clients `soldeDzd ≠ 0`, plus les clients à jour) ; filtre Dettes et « À relancer » (clients qui doivent seulement) ; Argent › Dépensé (dépenses du mois seulement : catégories, budgets, paie) ; Mon encaissé (ses reçus de la semaine / du mois) ; Suivi des frais (période) ; Clients rentables, Résultat (calculs sur la période) ; **caisses** (`chargerCaisses` : tout depuis `caisses.depuis`, nécessaire aux soldes — à remplacer plus tard par des `sum()` par caisse) ; liste complète des clients pour la recherche par nom et le champ « Client » (une lecture par écran qui en a besoin).

**Index ajoutés** (`firestore.indexes.json`, à publier) : operations (clientId, date ↓, createdAt ↓), (date ↓, createdAt ↓), (statut | plateforme | executePar, date ↓, createdAt ↓), (statut | plateforme | executePar | clientId, date ↑) pour les compteurs, (statut, verifieLe ↓) ; ventes (clientId, date ↓, createdAt ↓) ; encaissements (clientId, date ↓, createdAt ↓), (date ↓, createdAt ↓), (clientId, date ↑). Tant qu'ils ne sont pas publiés, les écrans fonctionnent par repli (lecture simple ou bornée) : rien ne casse, seulement plus de lectures.

## 16. Fiche client en sections et chiffres du client (lot 16)

**Demande** : « chaque client ajoute dans ses informations le total d'argent dépensé chez nous et le nombre de fois qu'on a créé pour lui un sponsor ou reçu une réclamation », dans la fiche et dans la liste.

- **En tête de fiche** (`ui/client-fiche.js`, `blocStats`) : 3 chiffres — *Dépensé chez nous* = Σ `prixDzd` des opérations du client `statut ∈ {lance, verifie, termine}` (CA §6.3 : jamais « problème » ni « en attente », toutes dates) ; *Sponsors créés* = nombre de ses opérations (tous statuts, récapitulatifs de sponsors ouverts clôturés compris ; les sponsors ouverts encore vivants sont signalés à part « + N ouvert(s) en cours ») ; *Réclamations* = nombre de ses réclamations (ouvertes et résolues). Logique pure : `core/etat-fin.requetesStatsClient` / `statsClient` ; lecture : `data/chargements.statsClientServeur` (3 agrégats `count()`/`sum()`, **aucun document téléchargé**). En cas d'échec (index pas encore publié, réseau) : « — », rien ne casse.
- **Onglets courts** (role=tablist, flèches clavier, 2 × 2 sur téléphone) : *Résumé* (historique avec solde, offres, coordonnées — ouvert par défaut, comme avant), *Sponsors* (cartes résultat §17, filtres période + statut, tap = détail du sponsoring avec Reçu et Gérer/Annuler, menu ⋮), *Paiements* (période, total reçu calculé par le serveur, Reçu par ligne), *Réclamations* (période + statut). Chaque onglet ne lit ses 8 premiers documents qu'à **sa première ouverture**, la suite seulement au clic (`listeCurseur`). Période : `date >=` dans la requête (même index que l'historique) ; statut : filtre local (`creerFlux({filtre})`, lots de 20), donc **aucun nouvel index** pour les listes. Les réclamations ne sont plus dans « Détails ».
- **Liste Clients** (`ui/clients.js`, `ajouterStats`) : sous chaque ligne affichée, « Dépensé … · N sponsor(s) · N réclamation(s) », mêmes 3 agrégats, **seulement pour les lignes affichées**, une fois par client et par visite (cache en mémoire de l'écran).

**Choix : compteurs serveur, pas de champs dénormalisés.** Option la plus sûre : aucune écriture nouvelle, aucun champ ajouté aux clients, aucune règle modifiée, aucune donnée existante à rattraper (les anciens imports sont comptés tels quels). Coût : 3 agrégats par client affiché (≈ 1 lecture facturée chacun, jusqu'à 1 000 entrées d'index), soit ~21 pour une page de 7 clients, contre la lecture de toutes les opérations. Si le volume l'exige un jour, des compteurs `stats` facultatifs sur `clients/{id}` (mis à jour dans les transactions de `data/metier.js`, rattrapables par Réglages › Contrôle) pourront remplacer ces agrégats sans changer l'affichage.

**Index ajouté** (à publier) : `operations (clientId ↑, statut ↑)` pour la somme des réalisés. Sans lui : « — » à la place du total dépensé.

## 17. Carte résultat (lot 22) — style « Meta Ads Manager »

`ui/carte-resultat.js` : `carteResultat({id, lien | onClick, etat, titre, initiales, statut, sousTitre, chiffres[≤3], bandeau, menu})`. De haut en bas : badge d'état (pastille ronde + texte, couleur d'urgence : rouge `danger`, orange `alerte`, vert `bon`, bleu `info`, gris `neutre`) et menu ⋮ facultatif (48 px, actions dans une fenêtre) ; vignette d'initiales (dégradé indigo → bleu) + titre + « Statut • plateforme · … » ; 3 chiffres en colonnes (grand chiffre + légende) ; bandeau d'information en bas avec chevron. **Toute la carte est cliquable** : un vrai lien `<a>` (ou `<button>`) dont la zone `::after` couvre la carte (role=link natif, Entrée au clavier, nom = titre, `aria-describedby` = état, sous-titre, chiffres, bandeau) ; le ⋮ reste au-dessus. CSS : bloc « Carte résultat » de `assets/app.css` (tokens existants, coins `--rayon`, textes ≥ 16 px, RTL par propriétés logiques).

Logique pure (`core/etat-fin.js`, testée) : `etatFin(debut, fin, today, {termine})` → `{clef, jours, urgence}` — `aujourdhui` (« Se termine aujourd'hui », orange), `restants` (« N jours restants », orange si ≤ 2, vert sinon), `retard` (« En retard de N j », rouge), `termine` (gris), `a_venir` (bleu), `en_cours` (sans fin, vert) ; `etatOperation(op, today)` (campagne §7.12 : jour d'exécution + durée − 1 ; `en_attente` = « À lancer » orange le jour même puis rouge ; `probleme` rouge ; lancé/vérifié dont la fin est passée = « En retard » = à clôturer) ; `etatSponsorOuvert(so, today)` (actif sans fin = « En cours », arrêté et fini / clôturé / annulé = « Terminé »).

Utilisée par : fiche client › Sponsors (chiffres prix, budget pub, durée ; bandeau problème / à clôturer / pas encore lancé / exécutant), Clients › Historique des sponsors (bandeau « Dette N DA » du client ou « Client à jour », clic = fiche), sponsors ouverts (fiche et Clients › Ouverts, désormais 7 par 7 : budget du jour, jours diffusés, jours à confirmer). Aussi utilisée par la page publique `tracking.html` (portail « Tracking client », lot 19). Pas encore branchée : Meta / TikTok.

## 18. Portail « Tracking client » (lot 19) — page publique en lecture seule

**But** : le client ouvre un lien secret (`tracking.html#<code>`), **sans compte**, et voit le dernier résultat de ses sponsors actifs avec la date et l'heure de la dernière mise à jour (D24). Aucune entrée de menu : bouton **« Suivi client »** sur la fiche client.

### Modèle
| Document | Qui | Contenu |
|---|---|---|
| `trackingPublic/{code}` | `get` : tout le monde si `actif` (équipe/admin : toujours) ; `list` : **personne** ; écriture : équipe/admin ; révocation : admin ; suppression : **personne** (la projection révoquée reste comme pierre tombale) | `{v: 1, actif, client (≤ 60), sponsors: [≤ 8], autres (≤ 1000), publieLe}` |
| `trackingLiens/{clientId}` | `get` et écriture : équipe/admin ; `list` : **admin seulement** (un employé ne récupère pas tous les codes d'un coup ; le CRM ne fait que des `get`) ; suppression : admin, seulement si la projection associée est révoquée ou inexistante | `{code, actif, creeLe, majLe, majPar}` |

Chaque sponsor (22 champs exactement) : `ref` (nom de l'offre, ≤ 80, **seulement pour une offre du catalogue** ; vide pour une offre personnalisée ou un sponsor ouvert : la page affiche alors un titre générique, la plateforme ou « Sponsor sans date de fin », car le libellé d'une offre personnalisée est un texte interne), `plateforme`, `statut` (`en_cours`/`a_lancer`/`arrete`/`termine`), `debut`, `fin`, `dureeJours`, `devise` (`DZD`), `budget`, `budgetType` (`total`/`quotidien`), `depense`, `depenseEstimee`, `restant` (seulement si le calcul est valide), `tauxDzd`, puis la dernière observation valide (lot 18) : `resultats`, `typeResultat` (clé d'une **liste fermée**, `TYPES_RESULTAT` : `messages`, `clics`, `prospects`, `achats`, `vues`, `interactions`, `abonnes`, `couverture`, `impressions`, `installations`, `autre` ; traduite fr / ar par la page, jamais affichée telle quelle), `depensePlateforme`, `budgetPlateforme`, `devisePlateforme`, `periodeDu`, `periodeAu`, `fraicheur` (`a_jour`/`ancien`/`echec`/null = aucune), `observeLe`. Montants entiers (DZD en dinars, USD en centimes). **Jamais** : dette, solde, bénéfice, taux d'achat, notes, employés, ids internes (client, opération, compte pub, campagne), autre client, jeton.

**Logique pure** (`src/core/tracking.js`, `tests/unit/tracking.test.js`) : `genererCode` (16 octets de `crypto.getRandomValues`, base64url, 22 caractères ; erreur sans générateur cryptographique), `sponsorsSuivis` (sponsorings en attente / lancés / vérifiés, sponsors ouverts actifs ou arrêtés, finis depuis ≤ 7 jours ; jamais problème, terminé, récapitulatif ; en cours d'abord, 8 au plus + `autres`), `projeterPourClient` (liste blanche ; chaque valeur recopiée et bornée une à une ; textes coupés par points de code, jamais un emoji coupé en deux), `validerProjection(doc, {now})` (miroir complet ; `publieLe` ≤ maintenant + 5 min comme la règle ; la page passe `now: null` car l'horloge du téléphone du client n'est pas fiable), `cleTitreSponsor` / `apercuClient` (titre générique et aperçu « ce que voit le client »), `projectionRevoquee`, `documentLien`, `montantAffiche`, `fraicheurPublication` (> 24 h = ancienne), `codeDepuisFragment`, `lienSuivi`.

**Devise et dépensé** : **le client ne voit que des dinars**, et jamais un montant lu sur la plateforme publicitaire (c'est le coût de la pub : il révélerait la marge). Sponsoring à date fixe (offre du catalogue ou personnalisée) → budget = prix payé (`prixDzd`), dépensé et restant non affichés. Sponsor ouvert → DZD par jour (budget du palier au `tauxVente`), dépensé = somme des `dzd` de ses lignes du CRM (signalé « estimé » si une ligne n'est pas confirmée). `depensePlateforme`, `budgetPlateforme`, `devisePlateforme` et `tauxDzd` restent dans la projection (liste blanche inchangée) mais valent toujours null. Un ancien document encore en USD est converti à l'affichage avec son `tauxDzd`, sinon « — » (`montantAffiche`) ; il est remplacé à la prochaine republication.

**Page publique** (`tracking.html`, `src/ui/tracking-public.js`) : statique, même style (`assets/app.css`, polices, tokens), UN `get` avec le SDK Firestore figé (cache mémoire, aucune persistance, **pas de Firebase Auth**), revalidation du document (`validerProjection` ; non conforme = indisponible), cartes résultat (§17) cliquables (détail en fenêtre), bandeau « Se termine aujourd'hui » / « N jours restants » sinon fraîcheur, badge « Mise à jour ancienne » après 24 h, fr / ar (bouton langue), 390 px. Code invalide, inexistant ou révoqué : **même** message neutre « Lien indisponible » ; erreur réseau : « Connexion impossible » + Réessayer. `meta robots noindex`, `referrer no-referrer`, CSP propre (scripts `'self'` + `https://www.gstatic.com/firebasejs/10.14.1/` seulement — la version exacte du SDK, vérifiée par un test unitaire contre `tracking-public.js` ; réseau = `https://firestore.googleapis.com` seulement ; `default-src 'none'`, ni iframe, ni formulaire). **Aucun hôte d'émulateur dans le fichier déployé** : le serveur statique des tests e2e (`tests/e2e/lot-ui-c-outils.cspEmulateur`) ajoute `127.0.0.1:8080` à `connect-src` à la volée, seulement pour `tracking.html` servi en test. Celle d'`index.html` est inchangée. **Idéal (non fait)** : servir la page publique depuis un sous-domaine séparé (ex. `suivi.<domaine>`) pour l'isoler totalement de l'origine du CRM (stockage, Service Worker, cookies) ; aujourd'hui elle partage l'origine du CRM (aucun secret du CRM n'est lisible sans connexion, et la page n'utilise ni Auth ni stockage persistant). En-têtes `Cache-Control: no-store`, `X-Robots-Tag`, `Referrer-Policy` déclarés dans `firebase.json` (pris en compte seulement si le site passe sur Firebase Hosting ; GitHub Pages n'envoie pas d'en-têtes : la page ne contient aucune donnée, elles viennent de Firestore sans cache).

**CRM** (`src/ui/suivi-client.js`, `src/data/tracking.js`) : « Créer le lien » (projection + lien dans UN lot), « Copier le lien », « Envoyer par WhatsApp » (`wa.me` vers le numéro du client, sinon sans destinataire), « Mettre à jour maintenant » (heure affichée) ; **aperçu « ce que voit le client »** (nom affiché + titre et statut de chaque sponsor publié, lu par un seul `get` de la projection quand la zone est ouverte ; avant création : le nom qui sera affiché) avec l'avertissement « Le client verra ce texte » ; admin : « Renouveler le lien » (nouveau code ; l'ancienne projection est révoquée dans le même lot) et « Révoquer le lien » (projection vidée, `actif: false`). **Publication automatique** : à l'ouverture de la fiche, si le lien est actif et publié depuis plus de 15 min ; un échec ne bloque jamais la fiche mais s'affiche (message discret) dans la zone « Suivi client ». Pas de serveur ni de tâche planifiée : sans visite de la fiche, la page montre la dernière publication avec son heure (limite assumée) ; l'assistant externe pourra republier plus tard (nécessitera un droit d'écriture dédié dans les règles).

**Règles** : voir l'en-tête du bloc dans `firestore.rules`. Coût : une évaluation est plafonnée à 1 000 expressions ; vérifier les 22 champs de chaque sponsor dépasse ce plafond dès 2 sponsors. Les règles garantissent donc la **forme** (exactement 6 champs à la racine et 22 par sponsor, 8 sponsors au plus, `client`/`ref` bornés, devise, statut et `typeResultat` fermés, `v`, `actif`, `autres`, `publieLe` typés, révoqué = vide) ; les autres valeurs sont validées par `validerProjection` avant l'écriture ET par la page avant l'affichage. Lien : un lien actif pointe vers une projection active après le lot (`getAfter`), un code changé ou désactivé exige l'ancienne projection révoquée, l'équipe ne change que `majLe`/`majPar` d'un lien actif ; suppression d'un lien seulement si sa projection est révoquée ou absente (jamais de projection active orpheline, impossible à révoquer depuis le CRM). Les règles ne vérifient que la **forme** du code (base64url, 22 à 64 caractères) : **l'entropie dépend de l'application** (`genererCode`, 128 bits), pas des règles. Tests : `tests/rules/tracking.test.mjs` (autorisé ET refusé : anonyme, assistant, sans profil, désactivés, équipe, admin ; list de la projection refusé pour tous, list des liens refusé à l'équipe et autorisé à l'admin ; code inexistant = même refus que révoqué ; suppression d'une projection refusée à tous ; suppression d'un lien dont la projection est active refusée ; `typeResultat` hors liste refusé) ; navigateur : `tests/e2e/ui-tracking.test.mjs`.

### Modèle de menace (risques restants)
| Menace | Protection | Reste |
|---|---|---|
| Deviner un code | 128 bits aléatoires (application) ; `list` interdit (ni énumération, ni requête par champ, ni groupe de collections) | Aucune limite de débit native sur les `get` : la protection repose sur l'entropie (2¹²⁸ essais), qui dépend de l'application, pas des règles (elles ne contrôlent que la forme) |
| Employé qui récupère tous les codes | `trackingLiens` : `list` réservé à l'admin, `get` par client seulement | Un employé peut encore lire le lien d'un client qu'il ouvre (nécessaire au métier) |
| Distinguer révoqué / inexistant | même refus des règles, même message sur la page | — |
| Lien transféré ou qui fuit (capture, téléphone partagé, historique) | révocation et renouvellement (admin) ; seul le prénom / nom commercial et les chiffres des sponsors sont visibles | Toute personne qui a le lien voit ces chiffres jusqu'à la révocation |
| Coût par lectures en masse (codes au hasard ou lien connu) | — | Facturation des lectures ; **mitigation proposée, non implémentée** : App Check (reCAPTCHA Enterprise) sur Firestore, alerte de budget, ou lecture via une Cloud Function avec limite par IP |
| Champ interne publié par erreur | liste blanche unique (`projeterPourClient`), tests qui ajoutent des champs au client et à l'opération, `hasOnly` dans les règles, revalidation par la page | — |
| Texte libre injecté chez le client par l'assistant (lot 18) | `typeResultat` = clé d'une liste fermée (règle `observationsPub`, `validerObservation`, `projeterPourClient`, règle `trackingPublic`) ; la page traduit la clé, n'affiche jamais une valeur brute ; libellé d'une offre personnalisée jamais publié | — |
| Chiffres faux écrits par un assistant compromis | l'observation doit respecter le contrat (bornes, créneau, `periodeAu` ≤ jour du créneau, collecte dans les 2 h) ; historique immuable, trace `createdBy` | **Risque résiduel** : un compte assistant compromis peut écrire des résultats, dépenses ou une `periodeDu` plausibles mais faux, qui seront publiés au client à la prochaine publication. **Option proposée, non implémentée** : ne publier au client que les observations **validées par l'équipe** (champ `valideePar`/`valideeLe` posé par l'équipe sur l'observation ou liste blanche d'ids dans la projection), au prix d'une action manuelle à chaque créneau |
| Compte équipe malveillant (console) | champs fixes, révocation définitive, admin seul révoque, personne ne supprime une projection ; la page refuse un document non conforme ; le nom affiché est visible dans l'aperçu du CRM | Il peut écrire des valeurs fausses dans une projection active (dont `client` et `ref`, textes bornés), ou créer une projection orpheline (règles incapables de relier un code à un client sans exposer l'id) ; il lit déjà les vraies données |
| Données périmées | heure de publication affichée, « Mise à jour ancienne » après 24 h, fraîcheur par sponsor | Republication seulement à l'ouverture de la fiche ou au clic |
| Indexation, traqueurs | `noindex`, pas de lien depuis le site, aucun script tiers hors SDK Firebase ; code jamais envoyé au serveur | Les polices Google voient l'adresse IP (comme le CRM) |

⚠ `firestore.rules` modifié (blocs `trackingPublic`, `trackingLiens`, et `observationsPub` pour la liste fermée de `typeResultat` : à republier) ; `firestore.indexes.json` inchangé (lectures par égalité ; index `observationsPub` existant).

## 19. Demande d'actualisation client (lot 20) — « 1 par client et par jour »

**But** : depuis **Fiche client › Suivi client**, l'équipe et l'admin demandent à l'assistant d'actualiser les résultats d'un client (D25). Aucune requête externe : le CRM n'écrit qu'un document ; l'assistant (compte rôle `assistant`) le lit, fait son travail de lecture Meta/TikTok comme au lot 18, puis fait avancer l'état.

### Modèle `demandesActualisation/{clientId}_{AAAA-MM-JJ}` (jour = fuseau Africa/Algiers, UTC+1)
| Champ | Type | Qui l'écrit |
|---|---|---|
| `clientId` (≤ 128), `clientNom` (≤ 80), `jour` | texte | création (équipe/admin) ; `jour` = jour d'Alger de `request.time` |
| `statut` | `en_attente` / `en_cours` / `terminee` / `echouee` | `en_attente` à la création ; ensuite assistant ou admin |
| `demandeLe` (ms), `demandePar` (uid) | | création (`demandePar` = uid de l'appelant) |
| `majLe` (ms), `majPar` (uid), `message` (≤ 300, facultatif) | | assistant ou admin, à chaque changement d'état |

**Logique pure** (`src/core/actualisation.js`, `tests/unit/actualisation.test.js`) : `ETATS`, `TRANSITIONS`, `transitionPermise`, `idDemande`, `creerDemande` (id + document exact), `validerDemande` (miroir de la règle), `validerMiseAJour`, `etatBouton(demande, now)` (seule une demande d'AUJOURD'HUI bloque le bouton ; hier ne bloque pas), `tonEtat` (ton du badge).

**Règles** (bloc `demandesActualisation` de `firestore.rules`) : `create` équipe/admin seulement (jamais l'assistant), id = `clientId_jour`, jour = jour d'Alger de l'instant du serveur, `en_attente`, client existant, exactement 6 champs ; `update` assistant/admin seulement, `changes()` limité à `statut`, `majLe`, `majPar`, `message`, transitions avant seulement (un état final ne change plus, même pour l'admin), `majPar` = appelant ; `delete` : personne ; `get`/`list` : équipe, admin et assistant. Tests : `tests/rules/actualisation.test.mjs` (15) ; navigateur : `tests/e2e/ui-actualisation.test.mjs` (6).

**Interface** (`src/ui/suivi-client.js`, `src/data/actualisation.js`) : bloc « Actualisation des résultats » en tête de la zone « Suivi client » (visible même sans lien) ; état de la demande du jour en badge (En attente / En cours / Terminée / Échouée), heure de la demande, dernier changement et message de l'assistant ; bouton **« Demander une actualisation »** (≥ 48 px) désactivé avec le message « Déjà demandée aujourd'hui… » dès qu'une demande du jour existe (relue à l'ouverture de la zone, donc aussi après rechargement ou depuis un autre téléphone). fr + ar.

**Limites assumées** : (1) « pas de doublon tant qu'une demande est en attente » est garanti par l'id du jour : une demande restée `en_attente` **la veille** ne bloque pas celle du lendemain (les règles ne peuvent pas relier deux jours sans lecture supplémentaire) ; l'assistant doit traiter les demandes par ordre et les clore. (2) Rien ne garantit que l'assistant agit : sans lui l'état reste « En attente » (la supervision du lot 21 n'affiche pas encore cette file). (3) `message` est un texte libre de l'assistant, visible par l'équipe seulement (jamais publié au client).

⚠ `firestore.rules` modifié (nouveau bloc `demandesActualisation` : à republier) ; `firestore.indexes.json` **inchangé** (lecture par `get` ; l'assistant peut lister par `statut` seul, sans index composite).

## 20. Confirmer le lien de la campagne (lot 23, décision D26)

**But** : relier un sponsoring à la ou aux campagnes de la plateforme (Meta / TikTok) qui le diffusent, pour que l'assistant sache QUELLE campagne observer quand un compte pub est partagé par plusieurs clients. Le CRM n'appelle jamais une plateforme : il lit une liste que l'assistant dépose.

### Modèle
| Document | Champs | Qui |
|---|---|---|
| `campagnesPub/{plateforme}_{compteId}` (`meta_act_123`, `tiktok_7001`) | `compteNom` (1..80), `maj` (**timestamp**, ≤ maintenant + 5 min), `campagnes`: liste ≤ 200 de `{id, nom, statut}` (id `[A-Za-z0-9_.:-]{1,64}`, nom ≤ 120, statut ≤ 30) — exactement ces 3 champs | écriture : **assistant et admin** (création et remplacement) ; lecture : équipe, admin, assistant ; suppression : admin seulement, jamais l'équipe ni l'assistant |
| `operations/{id}` (sponsor à date fixe), 4 champs **facultatifs, tout ou rien** | `lienPlateforme` (`meta`\|`tiktok`), `compteId`, `campagnesLiees` (1..10 identifiants distincts, jamais des noms), `statutLien` (`propose`\|`confirme`) | équipe et admin, par **modification** |
| `clients/{id}` | `aliasCampagnes` facultatif : ≤ 10 noms de ≤ 80 caractères (noms sous lesquels les campagnes du client existent sur la plateforme) | équipe et admin (Fiche client › Modifier) |

`lienPlateforme` et non `plateforme` : l'opération a déjà un champ `plateforme` (`meta`/`tiktok`/`autre`, la plateforme commandée). Aucun champ existant n'est modifié ; un sponsor sans lien est inchangé. Aucun secret : les identifiants de campagne ne sont pas des jetons.

### Logique pure (`src/core/campagnes.js`, `tests/unit/campagnes.test.js`)
`idCampagnesPub` / `lireIdCampagnesPub`, `validerCampagnesPub` (miroir des règles **plus** le contrôle de chaque campagne), `comptesDepuisDocs` (comptes triés ; document ou campagne invalide **écarté**, jamais affiché), `filtrerCampagnes` (recherche sans accent), `parserAlias` / `validerAlias`, `proposerCampagne` (alias identique > nom identique > alias contenu > nom du client contenu, 3 caractères au moins ; déterministe ; ne lie rien), `validerLien` / `construireLien` / `lienDeOperation` / `resumeLien`. `validerClient` accepte `aliasCampagnes`.

### Règles (`firestore.rules`)
- Bloc `campagnesPub` : forme exacte (3 champs, id `meta_`/`tiktok_` + compte, `maj` timestamp, liste ≤ 200). **Limite des règles** (pas de boucle) : la forme de chaque entrée de la liste n'est pas vérifiée par les règles ; `comptesDepuisDocs` la vérifie avant tout affichage et le texte est rendu en `textContent`. L'assistant suit le guide (hors dépôt). Un assistant compromis pourrait donc écrire des noms de campagne trompeurs (lus par l'équipe), jamais du HTML exécuté.
- `operations` : le lien n'est accepté qu'en **modification** (`CHAMPS_LIEN_CAMPAGNE`, `lienCampagneValide`, 4 champs ensemble, ids distincts, ≤ 10). **Pas à la création** : la création d'une opération évalue déjà près de 1000 expressions (limite du moteur) et 10 identifiants la dépassent (mesuré à l'émulateur) ; le CRM crée donc le sponsoring, puis pose le lien dans un second temps (`metier.lierCampagneOperation`, journal `operation.lien_campagne`). Un échec du lien n'annule jamais le sponsoring : message « refaites-le depuis sa fiche ». L'équipe ne modifie toujours pas un sponsoring `termine` (l'admin le peut) ; aucun montant n'est touché.
- `clients` : `aliasCampagnes` liste ≤ 10 de textes 1..80.
- `alertes` : la catégorie `suivi` était déjà acceptée (règle et `CATEGORIES_ALERTE`) ; test ajouté : l'assistant crée une alerte `suivi` avec clé stable.
Tests : `tests/rules/campagnes.test.mjs` (15, autorisé ET refusé) + `campagnesPub` dans la matrice des rôles.

### Écran (`src/ui/campagne-lien.js`, `src/data/campagnes-pub.js`)
- Bouton **« Confirmer le lien de la campagne »** : dans « Nouveau sponsoring » (sous le compte pub) et dans le **détail d'un sponsoring** de la fiche client (« Modifier le lien » s'il y en a déjà un ; Plateforme meta/tiktok seulement).
- Fenêtre : compte pub (liste issue de `campagnesPub`), campagne **proposée** d'après le nom/alias du client, pré-cochée avec le badge **« À confirmer »** (liste figée) ; recherche ; cases (≤ 10) ; boutons **Confirmer** (écrit les identifiants, `statutLien: 'confirme'`), **Modifier** (rend la liste modifiable ; absent s'il n'y a pas de proposition), **Passer**. `campagnesPub` vide ou illisible : message clair, seul « Passer » est proposé, rien ne bloque. Une seule lecture (≤ 100 comptes) à l'ouverture de la fenêtre ; aucune lecture ailleurs, sauf le détail d'un sponsoring déjà lié (pour afficher les noms).
- Fiche client › Modifier : champ « Noms des campagnes (alias) » (un par ligne). 48 px, mobile, fr + ar (`src/i18n/{fr,ar}.campagnes.js`).
- **Non branché** : sponsors ouverts (`sponsorsOuverts`) — même logique possible, hors périmètre de ce lot ; le statut `propose` est accepté par les règles et la validation mais l'écran n'écrit que `confirme` (l'assistant n'a aucun droit sur `operations` : il ne peut pas proposer un lien lui-même).

Test navigateur : `tests/e2e/ui-campagnes.test.mjs` (6 : écriture REST de l'assistant et refus de l'équipe, proposition par alias, Modifier / recherche / plusieurs cases, lien posé après l'enregistrement, Passer, fiche existante, alias, liste vide, arabe, texte HTML inerte).

⚠ `firestore.rules` modifié (à republier) ; `firestore.indexes.json` **inchangé** (une seule lecture bornée, aucune requête composée).

## 21. Saisie par le compte « assistant » : création seule, « à valider » (lot 24, décision D27)

**But** : l'assistant externe (compte rôle `assistant`, session hors CRM) prépare le travail de saisie — frais, paiements reçus, nouveaux sponsors, lignes de paie — sans jamais toucher à l'argent : l'admin garde la main sur ce qui compte. Plan gratuit (Spark) : aucune Cloud Function, aucune tâche planifiée ; toutes les garanties ci-dessous viennent des **règles** (`firestore.rules`, bloc « Lot 24 ») et de la logique existante. Le guide de l'agent (schéma, requêtes REST `documents:commit`) est remis hors dépôt.

### Modèle
| Document | Qui | Contenu |
|---|---|---|
| `propositionsAssistant/pa_{cle}` | création : **assistant** seul, dans un lot avec l'audit et le compteur ; lecture : admin **et assistant** (lot 29 ; avant : un id **inexistant** seulement = clé libre) ; mise à jour : admin seul, de `a_valider` vers `validee` ou `refusee` ; suppression : **personne** | `type` (`frais` / `encaissement` / `sponsor` / `paie` / `achat_usd` [lot 35] / `client_pages` [D38, §32 : cible = le client, `refId` = `clientId`]), `cle` (`[A-Za-z0-9_-]{1,100}`, clé d'idempotence), `payload` (champs exacts du type, ci-dessous), `motif` (≤ 300, explication de l'assistant), `source: 'assistant'`, `statut: 'a_valider'`, `createdBy` (= uid), `creeLe` (= horodatage serveur). Validée : `refId` (= id de la proposition), `refCollection`, `valideePar`, `valideeLe` (serveur). Refusée : `motifRefus` (1..300), `refuseePar`, `refuseeLe` (serveur) |
| `compteursAssistant/propositions` | lecture : admin + assistant ; l'assistant n'ajoute que **+1**, avec une proposition nouvelle du même lot (`dernier`), jamais au-delà de 200 ; l'admin le recale ; suppression : personne | `{n, dernier}` |
| `auditAssistant/{proposition}_{action}` | création seule, cohérente avec la proposition dans le même lot (création par l'assistant, validation / refus par l'admin) ; lecture **admin et assistant** (lot 29 ; avant : admin seul) ; jamais modifiée ni supprimée | `action` (`creation` / `validation` / `refus`), `propositionId`, `type`, `par` (= uid), `le` (serveur), `refId` (validation), `motif` (refus, = `motifRefus`) |
| `paieAssistant/{employeId}` | écriture : **admin seul** (Paie › « Envoyer à l'assistant » / « Retirer pour l'assistant ») ; lecture : admin + assistant ; **l'équipe : aucun accès** | `employeId`, `nom`, `mois`, `netDzd`, `payeDzd`, `resteDzd`, `droitConges`, `congesPris`, `soldeConges`, `publieLe` (serveur), `publiePar` — exactement ces 11 champs |
| `conges/{id}` | **+ lecture assistant** (get et requêtes) ; aucune écriture | inchangé |

**Payload par type** (montants entiers : DZD en dinars, USD en centimes ; ≤ 100 000 000 ; caisse `usdt` ⇒ centimes > 0, sinon 0) :
- `frais` : `date`, `categorie` (toutes sauf la paie), `libelle` (1..80), `caisse`, `montantDzd` (> 0), `montantUsdCents`, `note` (≤ 300) → `depenses/{id}` par `enregistrerDepense`.
- `encaissement` : `clientId` (id ou null), `clientNom` (1..80), `date`, `caisse`, `montantDzd`, `montantUsdCents`, `note` → `encaissements/{id}` par `enregistrerEncaissement` (solde client mis à jour par la transaction existante).
- `sponsor` : `clientId` (id ou null), `clientNom`, `offreId` (id ou null), `libelle`, `plateforme`, `prixDzd` (≥ 0), `budgetUsdCents` (≥ 0), `dureeJours` (1..365), `executePar`, `note` → `operations/{id}` par `enregistrerOperation` (statut `en_attente`, `tauxAchat` des réglages au moment de la validation, date = jour de la validation).
- `paie` : `employeId`, `periode` (`AAAA-MM`), `categorie` (`salaire` / `acompte` / `prime` ; l'avance reste une action admin), `date`, `caisse`, `montantDzd`, `montantUsdCents`, `note` → dépense de paie par `payerSalaire` (D15).
- `achat_usd` (lot 35, §29) : `date`, `usdCents` (> 0), `dzd` (> 0, **total payé**), `plateforme` (`binance` / `bybit` / `autre`), `reference` (1..60, `[A-Za-z0-9._-]`), `note` (≤ 300) ; `dzd ÷ usdCents × 100` doit rester entre 100 et 1000 → `achatsUsd/{id}` par `enregistrerAchatUsd`.
- `client_pages` (D38, §32) : `clientId` (id existant), `action` (`ajouter` / `modifier`), `page` = `{plateforme (facebook/instagram/tiktok), pageId (1..64), nom (1..120), lien ('' ou https ≤ 300), principale (bool)}` (les 5 champs), `note` (≤ 300) → page ajoutée / mise à jour dans `clients/{clientId}.pages` (anti-doublon plateforme + pageId).

L'assistant **ne connaît pas toujours l'id du client** (depuis le lot 29 il peut lire `clients`, §25) : s'il ne connaît pas l'id (`clientId: null`) ou si l'id n'existe pas, l'admin choisit le client au moment de valider (champ « Client » unique), aidé par `clientNom`.

### Flux
1. **Assistant** : lit `compteursAssistant/propositions` (n), puis UN `documents:commit` : proposition (`currentDocument.exists = false`, `creeLe` = REQUEST_TIME) + `auditAssistant/{id}_creation` (`le` = REQUEST_TIME) + compteur `{n: n+1, dernier: id}`. Rejouer la même clé est refusé (aucun doublon) ; une proposition existante ne se modifie pas : une correction = une nouvelle clé (l'admin refuse l'ancienne).
2. **Admin**, Alertes › **« À valider (N) »** (`#/alertes/a-valider`, admin seul ; N = agrégat `count()`, pastille visible sur téléphone) : liste 7 par 7, la plus ancienne d'abord, filtres état / type, montants, date, caisse, catégorie, explication de l'assistant, boutons **Valider** / **Refuser** (≥ 48 px), fr + ar.
3. **Valider** = (a) la vraie écriture par la fonction existante, avec `id` = id de la proposition (idempotent) ; (b) une transaction : proposition `validee` + audit `{id}_validation` + compteur − 1. Les règles exigent que la vraie écriture **existe** au même id. Si (b) échoue, la proposition reste « à valider » et un nouveau clic termine sans rien doubler.
4. **Refuser** = une transaction : `refusee` + motif + audit `{id}_refus` + compteur − 1. Les règles exigent que la vraie écriture **n'existe pas** (sinon : « déjà enregistrée, cliquez Valider »).
5. Le compteur est recalé sur le nombre réel de propositions en attente à chaque ouverture de l'écran (si différent).

**Logique pure** : `src/core/propositions.js` (`validerPayload`, `creerProposition`, `validerProposition`, `saisieDeValidation`, `clientAChoisir`, `filtrerPropositions`, `projectionPaie`, `validerProjectionPaie`, `entreeAudit`…), tests `tests/unit/propositions.test.js`. Données : `src/data/propositions.js`. Écran : `src/ui/a-valider.js` (+ bloc « Pour l'assistant » de Paie dans `src/ui/equipe.js`), textes `src/i18n/{fr,ar}.avalider.js`. Règles : `tests/rules/propositions-assistant.test.mjs` (autorisé ET refusé), `tests/rules/rh.test.mjs` (congés lus par l'assistant), `tests/rules/matrice.test.mjs` (requêtes). Navigateur : `tests/e2e/ui-a-valider.test.mjs`.

### Révocation du compte assistant
Réglages › Utilisateurs › (compte assistant) › Modifier › **Actif : non**. Toutes les règles passent par `roleActif()` (profil `users/{uid}` actif) : l'effet est **immédiat**, même avec un jeton de connexion encore valide (≤ 1 h). Vérifié par un test de règles (compte assistant désactivé : propositions, compteur, congés, projection paie, alertes, campagnes, demandes d'actualisation refusés ; réactivé : droits rendus). Pour couper aussi la connexion : console Firebase › Authentication › désactiver l'utilisateur ou changer son mot de passe. Pour retirer seulement la paie : Paie › « Retirer pour l'assistant ».

### Risques résiduels (assumés, documentés)
| Risque | Protection | Reste |
|---|---|---|
| Compte assistant compromis | création seule, payload exact et borné, aucun effet sur l'argent avant validation, plafond 200, audit immuable, révocation immédiate | Il **voit la projection paie** (net, payé, reste par employé pour le mois publié, soldes de congés) et **les congés** (dont le champ `note`, ≤ 120). Il peut remplir la file de 200 propositions plausibles mais fausses (l'admin les refuse ; elles restent dans l'historique). Limiter l'exposition : ne publier la projection que quand l'assistant en a besoin, puis « Retirer » |
| Admin qui valide sans lire | carte claire (montant, caisse, catégorie, client, explication), confirmation, validations existantes (verrou de date, client, exécutant) appliquées à la vraie écriture | une validation reste une décision humaine |
| Deux lots simultanés de l'assistant | les règles lisent le compteur **courant** (`n` doit être exactement l'ancien + 1) : un second commit calculé sur un `n` périmé est refusé, jamais accepté ; testé (deux propositions dans un lot : refusé) | l'assistant relit le compteur et réessaie ; aucun dépassement du plafond de 200 |
| Texte libre de l'assistant (`motif`, `note`, `clientNom`, `libelle`) | bornés, affichés en `textContent` (jamais du HTML) ; jamais publiés au client | un texte trompeur reste possible (lu par l'admin seul) |
| Paie dans les alertes ou le tracking | rien dans les règles n'empêche l'assistant d'écrire un montant dans le **texte** d'une alerte | règle de conduite du guide : aucune donnée de paie dans les alertes ; le tracking client ne lit jamais ces collections |
| Projection périmée | heure de publication (`publieLe`) ; elle n'est mise à jour qu'au clic de l'admin | pas de serveur (plan gratuit) |
| Clé devinable (« squat ») | une clé `pa_…` devinée par un compte équipe permettrait de créer `depenses/pa_…` avant la validation : la validation (idempotente : « existe déjà ») marquerait alors la proposition validée sur un document qu'elle n'a pas créé. L'équipe ne lit pas les propositions, donc ne connaît pas les clés | le guide impose un suffixe aléatoire (6+ caractères) ; l'admin voit la carte avant de valider | Un employé qui devinerait la clé garde ce pouvoir ; la trace `refId` + journal `depense.creer` (auteur) le rend visible |
| Date de la proposition | les règles ne contrôlent que le **format** `AAAA-MM-JJ` (pas la validité du calendrier, pas le verrou de date) ; la logique existante (`validerDepense`, etc.) les contrôle **à la validation** | une date impossible ou verrouillée est refusée à la validation : l'admin refuse alors la proposition |
| Sauvegarde JSON | l'export (Réglages › Sauvegarde) liste les collections de `repo.js` : il **n'inclut pas** `propositionsAssistant`, `auditAssistant`, `paieAssistant` | les vraies écritures validées (dépenses, encaissements, opérations) sont, elles, dans la sauvegarde ; l'historique des propositions reste dans Firestore |
| Budget d'expressions des règles (~1000) | création d'une proposition : une seule évaluation `payloadProp` (OR court-circuité par type) + 3 lectures ; testé dans l'émulateur avec les 4 types au maximum de champs | non mesuré en production ; un nouveau champ de payload doit être testé avec le même soin |
| Écriture réelle sans champ « source » | la vraie écriture (dépense, encaissement, opération) est créée par la logique existante : même id `pa_{cle}`, `createdBy` = admin, journal `*.creer`. La trace complète (`refId`, `valideePar`, `valideeLe`, audit) est sur la **proposition**, pas dupliquée sur l'écriture (ajouter un champ aux règles d'argent coûterait des expressions et toucherait chaque écran) | lien par l'id (préfixe `pa_`) |

### Droits par rôle (résumé, lot 24)
| Rôle | Propositions | Audit / compteur | Paie / congés | Argent et clients |
|---|---|---|---|---|
| **admin** | lit, valide, refuse (jamais supprime) | lit l'audit, recale le compteur | écrit la projection `paieAssistant` ; lit tout (RH, contrats, congés) | tout |
| **équipe** | **aucun accès** | aucun | aucun accès à `paieAssistant`, `conges` ni `dossiersRh` | selon les règles existantes (§4.2) |
| **assistant** (actif) | **crée** ; jamais modifie ni supprime ; **lit tout** (lot 29) | écrit l'audit de création et le compteur +1 (dans le même lot) ; **lit** le compteur et l'audit (lot 29) | **lit** `conges`, `paieAssistant` et, depuis le lot 29, `dossiersRh`, `contratsPaie`, `paieMois`, avances, primes | **lecture de tout** (lot 29) ; **aucune écriture** d'argent ni de client (hors alertes, observations pub, campagnes, demandes d'actualisation déjà prévues) |
| **public « tracking »** (sans compte) | aucun accès | aucun | aucun | seulement la projection de son lien secret (§18), inchangée par ce lot |
| compte assistant **désactivé** | aucun | aucun | aucun | aucun (effet immédiat) |

### Revue du travail précédent (audit de sécurité, lot 24)
Le code rédigé avant la coupure a été relu contre la spécification, puis testé : règles, logique pure et écran étaient **conformes**. Écarts trouvés et traités : guide de l'agent absent (écrit, hors dépôt) ; tests manquants ajoutés (deux propositions dans un même lot pour contourner le plafond, clés mal formées, écriture d'argent glissée dans le lot, compteur pointant une proposition existante, USDT) ; §4.1 / §4.2 sans le rôle assistant ni les nouvelles collections (ajoutés) ; risques « clé devinable », « date », « sauvegarde », « budget d'expressions », « trace sur la proposition » documentés ci-dessus.

⚠ `firestore.rules` modifié (nouveaux blocs `propositionsAssistant`, `compteursAssistant`, `auditAssistant`, `paieAssistant` ; lecture de `conges` par l'assistant) : **à republier**. `firestore.indexes.json` **inchangé** (égalités et tri sur un seul champ : `statut ==`, `creeLe desc`, `du` entre deux bornes).

## 22. Relance WhatsApp et modèles de messages (lot 26, décision D28)

**But** : relancer un client qui doit de l'argent en un clic, sans rien envoyer à sa place (D28).

### Logique pure (`src/core/modeles-wa.js`, `tests/unit/modeles-wa.test.js`)
| Fonction | Rôle |
|---|---|
| `MODELES_WA` | `rappel`, `finSponsor`, `bienvenue`, `renouvellement` |
| `gabaritsModeles(reglages, defauts)` | texte non vide de `reglages.modelesWhatsApp[cle]` sinon défaut du code |
| `messageModele(gabarit, {client, montant, date, jours, agence})` | `remplir` ; montant entier en DA (`formatDzd`, jamais négatif) |
| `preparerWhatsApp(telephone, message)` | `{valide, lien, message}` ; lien = `lienWhatsApp` (`telKey` → `213`+9 chiffres, `encodeURIComponent`) ; message coupé à 1500 caractères ; numéro illisible → `valide=false`, `lien=null` |

### Réglage
`settings/general.modelesWhatsApp = {rappel, finSponsor, bienvenue, renouvellement}`, chaque texte ≤ 500 caractères, `''` = modèle du code ; absent sur les anciens documents (aucun défaut stocké). Validé par `validerReglages`. Écran : Réglages › Clients › Modèles WhatsApp (admin). **Règles** : inchangées (écriture admin seule déjà imposée) ; testé dans `tests/rules/argent.test.mjs`.

### Écran (`src/ui/clients-commun.js › relancerClient`)
Fenêtre ouverte par « Relancer » (fiche client, liste Dettes › À relancer, sponsor ouvert) : liste de modèles, zone de message **modifiable** (`#message-whatsapp`), boutons « Relancer sur WhatsApp » (désactivé sans numéro valide), « Noter comme relancé », « Annuler » (≥ 48 px, testé à 390 px). Texte affiché via `textContent`/`value`, jamais `innerHTML`. `window.open(lien, '_blank', 'noopener')` au clic ; `derniereRelance` n'est notée que pour le modèle rappel (`metier.noterRelance`, existant). **D43 (§36)** : pour le modèle rappel, l'ouverture de WhatsApp écrit aussi une trace `relances/{id}` (best-effort, jamais bloquante).

### Tests
Unit (`modeles-wa.test.js`), règles (`argent.test.mjs`), e2e (`ui-reglages-sections.test.mjs` « lot 26 » : réglage admin, message modifié → URL `wa.me` exacte, aucune requête externe hors `wa.me`, bouton désactivé sans numéro).

## 23. Saisie d'un sponsor en 3 clics et doublon de client (lot 25, décision D29)

**But** : créer un sponsor en choisissant le client puis en corrigeant seulement ce qui change ; éviter les clients en double (D29). Données existantes uniquement : aucune écriture ajoutée, `firestore.rules` et `firestore.indexes.json` inchangés.

### Logique pure (`src/core/saisie-rapide.js`, `tests/unit/saisie-rapide.test.js`)
| Fonction | Rôle |
|---|---|
| `dernierSponsor(operations)` | plus récent par `date` puis `createdAt` ; `null` si aucun |
| `reprendreDernier(op, {offres, comptes, plateformes})` | valeurs prêtes pour le formulaire : `offre` (id connu, sinon `'perso'` + `libelle`), `plateforme`, `comptePub`, `prix`, `budget` ($, virgule), `duree` ; valeur invalide ou inconnue omise ; `null` si rien |
| `reprisesAEcrire(reprise, touches)` | la reprise sans les champs déjà touchés par l'employé (le libellé suit l'offre) |
| `distanceEdition(a, b)` | Levenshtein |
| `nomsProches(nom, clients, {limite=5})` | `[{client, distance}]`, plus proches d'abord, archivés inclus ; seuil : ≤ 2 (≥ 5 lettres), ≤ 1 (3-4 lettres), ou début de l'autre nom (≥ 4 lettres) |

### Lecture (`src/data/chargements.js › chargerDernierSponsor(clientId)`)
Une requête `operations where clientId == … orderBy date ↓, createdAt ↓ limit 1`. Si l'index composé manque : `(clientId, date ↓)` `limit 1` (index existant) ; s'il manque aussi : lecture simple `clientId ==` puis choix en mémoire (`lireAvecRepli`). Aucun nouvel index obligatoire. Un résultat par client et par ouverture du formulaire (cache) ; une erreur de lecture laisse simplement la saisie vide.

### Écrans
- **Nouveau sponsoring** (`src/ui/operation-form.js`) : écoute le champ client unique (`champClient`) ; badge `#badge-repris` « Repris du dernier sponsor » + détail (libellé, date) ; les champs touchés sont suivis par les événements `input`/`change` (une écriture programmatique n'en émet pas) ; le client posé par l'URL (`?client=`) déclenche la reprise à l'ouverture.
- **Nouveau client** (`src/ui/clients.js › ajouterClient`) : sous le nom, `#doublon-client` (role=status) liste les clients proches avec un bouton « C'est lui » (≥ 48 px) qui ferme la fenêtre et ouvre la fiche ; la liste complète des clients est lue au premier besoin (déjà utilisée par la recherche) ; sans elle, pas d'avertissement. « Créer le client » n'est jamais désactivé.
- i18n fr + ar (`sponso.repris*`, `clients.doublon_*`), styles `.repris-bloc`, `.doublon-client` (`assets/app.css`).

### Tests
Unit (`saisie-rapide.test.js`) ; e2e (`tests/e2e/ui-saisie-rapide.test.mjs`, 390 px) : reprise complète, badge, aucune écriture, bouton lien de campagne intact, changement de client, champs saisis non écrasés, doublon « darkom meuble » → « Darkoum Meuble », « C'est lui », création malgré l'avertissement.

## 24. « Mon tableau du jour » par employé (lot 27, décision D30)

**But** : l'employé ouvre « Aujourd'hui » et voit tout de suite ses propres urgences, chaque ligne menant à la fiche concernée. Calcul **à l'ouverture** (ou « Actualiser »), aucune tâche de fond, aucune écriture, aucun droit nouveau.

### Logique pure (`src/core/mon-tableau.js`, `tests/unit/mon-tableau.test.js`)
`tableauDuJour({today, membre, uid, estAdmin, operations, clients, alertes, reglages}) → {groupes, total}`. Groupes dans l'ordre fixe `fins`, `relances`, `liens`, `rappels` (un groupe vide est omis) ; ligne = `{id, type, ref, vars, lien, client?, niveau?}`.
| Groupe | Contenu |
|---|---|
| `fins` | sponsors `lance`/`verifie` en cours dont le dernier jour (`operations.campagne`) est ≤ aujourd'hui + 2 jours |
| `relances` | `debts.clientsARelancer` (dette la plus lourde d'abord) ; bouton « Relancer » = `clients-commun.relancerClient` |
| `liens` | sponsors `en_attente`/`lance`/`verifie` dont `plateforme` (ou `lienPlateforme`) est meta/tiktok et `statutLien` ≠ `confirme` |
| `rappels` | alertes stockées actives, catégorie `rappel`, qui visent le membre (`lien` employé) ou créées par lui ; l'admin les voit toutes ; une alerte `visibilite: admin` n'est jamais montrée à l'équipe |
Employé : seulement `executePar` = son membre. Les alertes « rappel » automatiques (à renouveler) restent dans « À faire » / Alertes. **D43 (§36)** : cinquième groupe `retours` (clients relancés pour un paiement il y a ≥ 48 h, sans encaissement), placé avant `relances`.

### Lectures (bornes)
- Opérations et clients : celles déjà lues par `chargerAccueil` (opérations aux statuts actifs + du jour) — **aucune lecture de plus**.
- Rappels : `data/alertes.js › chargerRappelsActifs()` = `actives()` (statut `in` actifs [+ `visibilite == equipe` hors admin], `limit 300`, mêmes champs que l'écran Alertes) ; la catégorie est filtrée en mémoire. Deux champs d'égalité/`in` sans `orderBy` : aucun index composé requis, donc pas de repli nécessaire ; erreur → liste vide (l'accueil ne casse jamais).

### Écran (`src/ui/mon-tableau.js`, appelé par `src/ui/aujourdhui.js`)
Carte `#mon-tableau` sous les chiffres ; un bloc `#tableau-<groupe>` par groupe (titre avec le nombre), pages numérotées `#tableau-<groupe>-pages` (affichage local) ; lignes `.ligne-principal` ≥ 48 px ; état vide explicite ; titre « (toute l'équipe) » pour l'admin. i18n fr + ar (`tableau.*`), style `.tableau-groupe`.

### Tests
Unit : fenêtre des fins, filtre employé/admin, liens, relances, rappels (statuts, anciens états, visibilité), formes dégénérées. E2E (`tests/e2e/ui-mon-tableau.test.mjs`, 390 px) : employé (ses sponsors seulement, 5 par page + pages numérotées, relance WhatsApp, rappels, lignes cliquables, arabe RTL, aucune écriture, ≤ 5 chiffres) et admin.

## 25. L'assistant lit tout le CRM (lot 29, décision D31)

**But** : l'agent externe (compte rôle `assistant`) peut **tout lire** pour préparer alertes, rappels, propositions et contrôles, sans jamais rien écrire de plus. Décision du dirigeant : « Tout lire ». Plan gratuit : aucune Cloud Function ; tout vient de `firestore.rules`.

### Règle
```
function estAssistant() { return actif() && profil().get('role', '') == 'assistant'; }
```
Ajoutée dans la clause de lecture de **chaque** collection : `allow read: if estEquipe() || estAssistant();` (collections ouvertes à l'équipe), `allow read: if estAdmin() || estAssistant();` (collections réservées à l'admin), ou `allow get, list: if estAssistant();` là où get et list étaient séparés (`settings`, `observationsPub`, `trackingPublic`, `trackingLiens`, `compteursAssistant`). Elle n'apparaît **jamais** dans une clause `create` / `update` / `delete` / `write`. `alertes` : l'assistant lit toutes les alertes (visibilité `admin` et contrôle interne compris), requêtes sans filtre comprises. `actif()` est faux pour un compte désactivé ou sans profil : **aucun** droit.

### Droits par rôle (résumé, lot 29)
| Rôle | Lecture | Écriture |
|---|---|---|
| **admin** | tout | tout (selon §4.2) |
| **équipe** | inchangée (§4.2) : **aucun droit gagné** ; toujours pas la paie, les RH, les primes, le journal, les imports, les propositions, l'audit, la projection paie, `settings/controle`, les listes de `settings`, `trackingLiens`, `trackingPublic` | inchangée |
| **assistant** (actif) | **toutes les collections**, get et liste | alertes (`source: 'assistant'`, id `cle_…`), `observationsPub` (création seule), `campagnesPub`, `demandesActualisation` (état seulement), `propositionsAssistant` (création seule, avec audit + compteur). **Rien d'autre : jamais de modification ni de suppression ailleurs, aucune écriture sur l'argent, les profils, les rôles ou les règles** |
| **assistant désactivé**, anonyme, sans profil | rien (hors projection publique `trackingPublic` ACTIVE, `get` par code, comme avant) | rien |

### Risque résiduel (assumé par le dirigeant)
| Risque | Protection | Reste |
|---|---|---|
| Compte assistant compromis | création seule, payload borné, rien ne compte avant validation, plafond 200, audit immuable, **révocation immédiate** (Réglages › Utilisateurs › Actif : non ; en plus : console Authentication, changer le mot de passe) | Il peut **tout lire** : téléphones et soldes des clients, paie, contrats, primes, dossiers RH, réglages, journal, projections de suivi **et les liens secrets de suivi des clients** (`trackingLiens` : code = clé d'accès à la page publique du client, qui n'expose que la projection en liste blanche). Mitigation : mot de passe fort et unique, jamais saisi ailleurs ; ne le communiquer à personne ; révoquer au moindre doute ; régénérer les liens de suivi des clients concernés (nouveau code, l'ancien est révoqué définitivement). Aucune écriture de sa part ne peut modifier l'argent ou les accès |
| Données lues puis recopiées par l'agent | règle de conduite du guide (hors dépôt) : aucun montant de paie, numéro de téléphone ni code de suivi dans une alerte, une note ou un message ; aucun secret dans le dépôt | les règles ne peuvent pas empêcher l'agent d'écrire un texte libre dans une alerte (lue par l'admin, et l'équipe pour la visibilité `equipe`) |
| Lecture en masse (quota) | plan gratuit : 50 000 lectures par jour ; une lecture de liste = une lecture par document | le guide impose des requêtes bornées et ciblées (`limit`, filtres) ; un agent qui relirait toute la base chaque heure épuiserait le quota |
| Budget d'expressions des règles (~1000 par requête) | **mesuré à l'émulateur** : aucune règle d'écriture n'est modifiée ; les lectures évaluent au plus `estEquipe() || estAssistant()` (≈ 2 lectures de profil mises en cache + une dizaine d'expressions) ; le journal de l'émulateur sur toute la suite (1 671 tests) ne contient aucun dépassement pour un `get` ou un `list` | aucun nouveau champ ni nouvelle collection ne doit contourner `estAssistant()` : le test de couverture de `assistant-lecture.test.mjs` échoue si une collection de `firestore.rules` n'y figure pas |

### Tests
`tests/rules/assistant-lecture.test.mjs` : (1) couverture — chaque collection déclarée dans `firestore.rules` est testée ; (2) assistant actif : get **et** liste de chacune des collections ; (3) désactivé, anonyme, sans profil, admin désactivé : refusés partout ; (4) équipe : droits exactement inchangés (aucune lecture gagnée) ; (5) assistant : aucune suppression, aucune modification hors de ses droits, aucune création d'argent / client / sponsor / profil / réglage / paie / journal / tracking ; droits d'écriture déjà prévus toujours ouverts ; (6) révocation : désactivé puis réactivé, puis rôle changé en `equipe` (lecture équipe seulement). La matrice (`matrice.test.mjs`) et les fichiers par collection (alertes, observations pub, tracking, RH, primes, sponsors ouverts, propositions) sont alignés.

⚠ `firestore.rules` modifié : **à republier**. `firestore.indexes.json` **inchangé**. Aucun code d'interface modifié.

## 26. Saisie rapide par phrase (lot 30, décision D32)

**But** : créer un sponsor en une phrase (« 3amo 5000 14 5 jours »), tapée ou dictée, que l'employé vérifie puis valide. Analyse 100 % locale : pas d'IA, pas de réseau, aucune lecture ni écriture ajoutée. `firestore.rules` et `firestore.indexes.json` inchangés.

### Logique pure (`src/core/saisie-phrase.js`, `tests/unit/saisie-phrase.test.js`, 26 tests / ≈ 60 phrases)
| Fonction | Rôle |
|---|---|
| `analyserPhrase(phrase, {clients, offres}, choix?)` | `{vide, client:{statut trouve/ambigu/aucun, client, candidats, texte}, prixDzd, budgetUsdCents, dureeJours, plateforme, offre:{statut trouve/ambigu/aucune, offre, candidats}, ambigus:[{champ, valeurs}], nonClasses}` ; `choix` = décisions de l'employé sur les candidats (`clientId`, `offreId`, `prixDzd`, `budgetUsdCents`, `dureeJours`, `plateforme`) |
| `valeursFormulaire(analyse)` | chaînes prêtes à écrire, **seulement le certain** (client/offre/prix/budget/durée/plateforme) ; prix, budget, durée de la phrase priment, sinon ceux de l'offre reconnue |
| `cleMot` / `cleNom` | clé phonétique commune latin / darija chiffré / arabe : `3`=ع→a, `7`=ح→h, `9`=ق→k, `5`=خ→kh, `ou`/`o`→u, `e`/`y`→i, `c`/`q`→k, lettres doublées réduites ; « 3amo » = « Ammo » = « عمو » |
| `normaliserPhrase` | minuscules, accents, chiffres arabes-indiens → ASCII, hamza/alef unifiés |

**Chiffres** : milliers (« 5 000 », « 5.000 »), décimales (« 15,5 »), « 5k » = 5000 ; unité explicite d'abord : `$ usd dollar دولار` → USD, `da dzd dinar دج دينار` → DA, `j jour(s) day(s) يوم ايام` → jours, `semaine(s)`/`sem`/`اسبوع` ×7 (« semaine » seule = 7 j si aucune autre durée ; « 14 semaine » : 14 reste un montant). Sans unité : ≥ 1000 → DA, petit nombre → USD (budget TOTAL). Deux valeurs distinctes pour un champ → `ambigus` (rien n'est écrit). 0, durée > 366 j, montants à décimales en DA → `nonClasses`.

**Client** : mots restants après chiffres/unités/plateformes/mots vides (« pour », « svp », « sponsor »…) et mots de l'offre. Comparaison sur les clés phonétiques avec le nom, les `aliasCampagnes` et `alias` ; tolérance d'édition 0 (≤ 3 lettres), 1 (4-5), 2 (≥ 6) ; mot seul d'un nom composé (« nour » ↔ « Boutique Nour ») ou début de mot (≥ 4 lettres) acceptés avec un score plus faible. Plusieurs clients à moins de 1 point du meilleur → `ambigu` (jusqu'à 5 candidats). Mots génériques de noms (boutique, store, shop, magasin…) ignorés.

**Offre** : par nom (nom complet, ou tous ses mots distinctifs ; « pro plus » l'emporte sur « pro »), sinon par prix identique sans contradiction de budget/durée ; plusieurs → candidats. **Plateforme** : meta/facebook/fb/insta/instagram → `meta`, tiktok → `tiktok` ; les deux citées → ambigu.

### Écran (`src/ui/saisie-phrase.js`, appelé par `src/ui/operation-form.js`)
- Bloc `#bloc-saisie-phrase` **hors du `<form>`** (Entrée lance l'analyse, jamais l'enregistrement) : champ `#saisie-phrase`, bouton « Comprendre », micro `#btn-phrase-micro` + choix de langue (`fr-FR` / `ar-DZ`) seulement si `SpeechRecognition` / `webkitSpeechRecognition` existe.
- Récapitulatif `#phrase-recap` (role=status) : « J'ai compris : client X, 5 000 DA, 14,00 $ au total, 5 jours, offre Y » ; candidats cliquables (`#phrase-cand-client`, `-offre`, `-budget`, `-prix`, `-duree`, `-plateforme`) ; `#phrase-deja` liste les champs déjà remplis par l'employé et laissés intacts ; chiffres non classés signalés. Tout texte via `textContent`.
- Application : `appliquerPhrase` écrit les valeurs via `reprisesAEcrire` (mêmes règles que la reprise du lot 25 : champs touchés par l'employé protégés ; les champs posés par la phrase restent réécrivables par une nouvelle phrase tant que l'employé n'y touche pas) ; si aucun client n'est choisi, le client trouvé est posé puis la reprise du dernier sponsor (lot 25) complète le reste. Inactif en renouvellement.
- i18n fr + ar (`phrase.*`), styles `.phrase-*` (`assets/app.css`), boutons ≥ 48 px, 390 px sans défilement horizontal.

### Limites assumées
Pas de nombres écrits en lettres (« cinq mille ») : le navigateur les transcrit en général en chiffres ; « 14 500 » (espace + 3 chiffres) est lu 14500 ; une durée sans « jours » (« 14 5 ») est ambiguë, jamais devinée ; le micro dépend du navigateur (Chrome/Edge/Safari récents, connexion souvent requise) et envoie le son au service du navigateur ; les noms d'un seul mot très courts (≤ 3 lettres) exigent une correspondance exacte.

### Tests
Unit (`saisie-phrase.test.js`) ; e2e (`tests/e2e/ui-saisie-phrase.test.mjs`, 390 px) : phrase → formulaire + récap + aucune écriture + Entrée sans envoi + micro masqué sans API, champ déjà saisi protégé, candidats clients/budget cliquables, texte hostile inerte, micro simulé (langue transmise), phrase en lettres arabes.

## 27. Anti-fautes de frappe (lot 28, décision D33)

Cas réels : l'offre est 14 $ pour 5 jours **au total** ; l'employé tape 14 par jour (= 70) ou 13 au lieu de 14. Tout est calculé côté navigateur, à partir des offres déjà lues par le formulaire ; **aucune lecture ni écriture ajoutée**, `firestore.rules` et `firestore.indexes.json` inchangés.

### Module pur `src/core/anti-fautes.js` (entiers : DA, centimes, jours)
- `diviserCents(cents, jours)` : budget par jour en centimes, arrondi au plus proche (demi vers le haut) en arithmétique entière (14 $ ÷ 5 = 280 ; 10 $ ÷ 3 = 333) ; `null` si invalide.
- `analyserSaisie({ prixDzd, budgetUsdCents, dureeJours, taux }, { offres, tolerancePct })` → un avertissement au plus :
  1. saisie **identique** à une offre active (prix, budget total, durée) → rien ;
  2. `budget_par_jour` : budget × durée = budget d'une offre (sens `mult`, ex. 14 $ saisis pour 5 jours, offre à 70 $) ou budget = budget d'une offre × durée (sens `div`, ex. 70 $ saisis, offre à 14 $) ; durée ≥ 2 et même prix OU même durée que l'offre ;
  3. `offre_inconnue` : le couple (prix, budget, durée) ne correspond à aucune offre **active** ; l'offre proposée est celle qui partage le plus de valeurs, puis la plus proche (13 au lieu de 14 → l'offre à 14 $) ;
  4. `taux_incoherent` (seulement quand le catalogue n'a aucune offre active) : au taux du CRM, la pub (budget × taux, `usdCentsVersDzd`) coûte plus de (100 + tolérance) % du prix (tolérance par défaut **8 %**, réglable via `reglages.antiFautes.tolerancePct`, lue sans écran de réglage) ou moins de 25 % du prix (virgule oubliée). Le prix de vente contient la marge : seule la dérive est signalée, pas la marge.
  Saisie incomplète ou illisible → aucun avertissement (le formulaire gère déjà ses erreurs).
- `signatureSaisie` : « C'est voulu » ne vaut que pour la saisie vue ; changer prix, budget ou durée réaffiche l'avertissement.

### Écrans
- `src/ui/anti-fautes.js` (`blocAntiFautes`) : `#ligne-par-jour` (role=status), `#anti-fautes` (cartes `#af-{code}`, boutons `#af-corriger-{code}` et `#af-voulu-{code}`, ≥ 48 px, textContent seulement). « Corriger » réécrit prix, budget et durée (et choisit l'offre, sauf si « Offre personnalisée »), sans rien enregistrer.
- « Nouveau sponsoring » (`operation-form.js`) et « Corriger » d'un sponsoring (`client-fiche.js`, admin) : libellé **« Budget TOTAL en USD (pas par jour) »** (`sponso.budget`, aide avec l'exemple 14 $ / 5 jours). Le renouvellement et la saisie rapide (lots 25, 30) passent par le même calcul.
- Catalogue des offres : **Clients › Offres** (`clients-offres.js`, admin) — et non Réglages — permet de saisir prix DA, budget USD total et durée ; libellés corrigés (`clients.offre_budget` : « Budget TOTAL en USD (pas par jour) », détail « pub 14,00 $ au total »).
- fr + ar (`sponso.ligne_jour*`, `af.*`).

### Contrôle interne (a posteriori)
`controlerOperation` reçoit `ctx.catalogue` (tableau d'offres, fourni par `controlerPeriode`) : codes `offre_inconnue` (niveau *inhabituel*) et `budget_par_jour` (*à vérifier*), clé stable `ctl_{code}_{opération}` (comme les autres constats ; pas de doublon, pas de réouverture sans changement). Ignorés pour un import, pour une opération avec note, et quand « prix ≠ offre » (`montant_offre`) est déjà signalé. Sans catalogue actif : rien. Les 19 codes remplacent les 17 d'avant.

### Tests
Unit : `tests/unit/anti-fautes.test.js` (14 × 5, 13 vs 14, offre inconnue, taux, tolérance, entiers) et `controle-interne.test.js` ; e2e ciblé `tests/e2e/ui-anti-fautes.test.mjs` (390 px, fr + ar, Corriger, C'est voulu, enregistrement jamais bloqué, modification admin, contrôle interne).

## 28. Envoyer les résultats au client (lot 31, décision D34)

**But** : un clic pour dire au client ce que sa campagne a donné, sans jamais lui montrer de dollars, de budget ni de marge.

### Logique pure (`src/core/message-resultats.js`, `tests/unit/message-resultats.test.js`)
| Fonction | Rôle |
|---|---|
| `observationsUtiles(observations, sponsorId)` | `{principale, couverture}` : dernière observation lisible (qualité ≠ erreur, `resultats` entier ≥ 0, `typeResultat` de la liste fermée) ; couverture = dernière observation de type `couverture` si la principale n'en est pas une |
| `libelleResultat(type, n, langue)` | « 12 messages » / « 1 message » (fr) ; « الرسائل: 12 » (ar) ; 11 types traduits, inconnu → « résultats » |
| `messageResultats({client, observations, sponsorId, fin, today, langue, gabarit, agence})` | `{texte, sansResultats, langue}`. Ex. « Bonjour Karim, votre campagne a généré 12 messages (couverture 3 400) et se termine le 20/01/2027. » ; date passée → « s’est terminée le » ; sans observation → « les résultats de votre campagne arrivent bientôt » |
| `contientMontantInterdit(texte, {ignorer})` | vrai si `$`, `usd`, `dollar`, `budget`, `marge`, `دولار`, `ميزانية`, `هامش`, `ربح` (le nom du client peut être écarté) |
| `gabaritResultats(reglages)` | modèle personnalisé `{client} {resultats} {fin} {agence}` ; ignoré s'il contient un terme interdit |

Langue du message : celle du CLIENT (`client.langue` si connue — champ non encore saisi dans le CRM —, sinon français) ; l'employé peut la changer dans la fenêtre. Les libellés vivent donc dans le module (pas dans l'i18n de l'écran). Aucun prix en DA n'est mis dans le message (non pertinent) ; le budget CRM, la dépense plateforme et le budget plateforme ne sont jamais lus par le module.

### Réglage
`settings/general.modelesWhatsApp.resultats` (facultatif, ≤ 500 caractères, `''` = texte du code), validé par `validerReglages`, éditable dans Réglages › Clients › Modèles WhatsApp (admin). `MODELES_WA` (liste du menu de la relance) n'est PAS modifié : ce modèle n'apparaît pas dans la relance. **Règles inchangées** (le bloc `settings/general` n'a pas de liste blanche).

### Écrans
`src/ui/envoyer-resultats.js › envoyerResultats(ctx, {client, sponsorId, fin})` : lit les 7 dernières observations du sponsor (`data/observations-pub.js › observationsDuSponsor`, lecture seule, jamais bloquant), fenêtre `#message-resultats` modifiable + choix de langue, bouton « Ouvrir WhatsApp » (≥ 48 px, `window.open(wa.me, '_blank', 'noopener')`, `encodeURIComponent`, `textContent`/`value`). Refus avec message si le texte modifié contient un terme interdit. Boutons : `#btn-envoyer-resultats` (détail d'un sponsoring, fiche client) et `#btn-so-resultats` (sponsor ouvert) ; **désactivés sans téléphone valide**, avec une ligne d'explication. Sans observation : message neutre (le bouton reste actif, la fenêtre l'indique).

### Tests
Unit (`message-resultats.test.js` : 15 tests dont la règle « jamais de dollars » sur 2 langues × 11 types × 3 dates, avec observations pleines de budget/dépense) ; e2e ciblé `tests/e2e/ui-envoyer-resultats.test.mjs` (390 px, wa.me exact, refus d'un « 14 $ » ajouté à la main, variante arabe, message neutre, bouton désactivé sans téléphone, sponsor ouvert, aucun appel externe, rien écrit). `npm run test:e2e` complet non lancé.

## 29. Achats USD par propositions + Résultat encaissé / avec dettes (lot 35, décision D35)

**But** : que l'assistante dépose les achats de dollars (relevé Binance, Bybit…) sans que rien ne compte avant le clic de l'admin, et voir d'un coup d'œil ce qui est réellement encaissé et ce qui reste dû. **Aucune nouvelle section d'écran, aucune nouvelle collection.**

### 1. Proposition `achat_usd` (création seule, §21)
- Payload exact : `{date, usdCents, dzd, plateforme, reference, note}` (cf. §21). Le **taux** n'est pas fourni : il est calculé `round2(dzd × 100 / usdCents)` (`tauxDeAchat`). Contrainte (règles + `validerPayload`) : `dzd ≥ usdCents` et `dzd ≤ 10 × usdCents` (taux 100..1000, les limites du CRM).
- Règles (`firestore.rules`, bloc Lot 24) : `achat_usd` ajouté à `TYPES_PROP()`, branche `payloadProp` (une seule évaluation, OR court-circuité par type : le budget d'environ 1000 expressions reste respecté, **testé au maximum de longueur** dans `tests/rules/propositions-assistant.test.mjs`), `colCibleProp('achat_usd') = 'achatsUsd'`. Le nouveau type ne change aucun droit : seule l'assistante crée, jamais de modification ni de suppression, l'admin décide.
- `achatsUsd` : champs **facultatifs** `plateforme` (`binance`/`bybit`/`autre`) et `reference` (`^[A-Za-z0-9._-]{0,60}$`), contrôlés à la création et à la modification par `achatFacultatifsValides()` ; les anciens achats (sans ces champs) restent valides ; `core/validation.validerAchatUsd` fait le même contrôle (+ `totalDzd` facultatif cohérent).

### 2. Validation (admin, `src/ui/a-valider.js`, `src/data/propositions.js`)
- **Un achat par proposition**, même id que la proposition (`pa_{cle}` : idempotent, rejouer ne double rien) ; la logique existante `metier.enregistrerAchatUsd` est utilisée telle quelle, avec `totalDzd` = le total payé réel (sinon l'arrondi du taux à 2 décimales ferait dériver le total de quelques dinars) ; le journal `achat.creer` garde la référence.
- **Caisse payeuse** : absente de la proposition, choisie par l'admin dans la fenêtre de validation (`liquide` ou `baridimob`, défaut `baridimob`).
- **Verrou de date** `caisses.depuis` : une date strictement antérieure est **dite clairement** (« avant le dernier comptage des caisses (JJ/MM/AAAA) ») ; **rien n'est écrit**, la proposition reste « à valider » ; l'admin décide : refuser la ligne, ou refaire d'abord le départ des caisses (Argent › Caisses › Nouveau départ, qui recale aussi le verrou). Les règles refusent de toute façon l'écriture (`dateOuverte`).
- **Anti-doublon par `reference`** : avant d'écrire, une lecture `achatsUsd where reference == …` ; un achat de même référence autre que celui de la proposition → refus `doublon` (message clair). L'id déterministe `pa_{cle}` protège déjà contre un rejeu ; la clé recommandée à l'assistante est `achat-{reference}`. Dans un lot, une référence répétée n'est validée qu'une fois.
- **Ligne par ligne ou en lot** : filtre État « À valider » + Type « Achat de dollars » → carte « Validation en lot » (bouton ≥ 48 px). Une fenêtre unique résume (n achats, total USD, total DA, taux inhabituels), liste les lignes **bloquées avec la raison** (`date_verrouillee`, `doublon_reference`, `doublon_lot`), demande la caisse, puis valide les autres **une par une** ; les échecs éventuels sont listés et restent « à valider ». Logique pure : `planifierLotAchats`, `dateVerrouilleeAchat` (`core/propositions.js`). **Jamais de suppression** (refuser = motif obligatoire, comme les autres types).

### 3. Argent › Résultat : « Bénéfice encaissé » / « Bénéfice avec dettes » (`src/ui/argent.js`)
- Carte `#carte-encaisse-dettes` au-dessus des chiffres existants, deux tuiles côte à côte (`#res-encaisse`, `#res-avec-dettes`), libellés fr + ar. Formules : §7.9 (`beneficesEncaisseEtAvecDettes`, `creancesFinPeriode`). Le résultat net et la rentabilité (§6.3) sont **inchangés**.
- Lecture : `data/chargements.chargerCreancesFin(au, today)` = clients (solde en cache) + si le mois est passé, les opérations / ventes / encaissements dont la `date` est **après** la fin du mois (une requête d'un seul champ chacune : pas d'index). Si cette lecture échoue, la tuile « avec dettes » le dit (« Dettes illisibles ») sans bloquer l'écran.
- **Limites assumées** : (a) les créances sont **toutes** celles dues à la fin du mois, y compris des mois antérieurs (le but : ce qui reste à recevoir) ; ce n'est donc pas un bénéfice comptable du seul mois ; (b) les lignes de sponsors ouverts (D20) postérieures à la fin d'un mois passé ne sont pas retirées du solde ; (c) un encaissement en USDT compte pour sa valeur `montantDzd`.

### Tests
Unit : `propositions.test.js` (type `achat_usd`, 7 lignes 2026 : totaux exacts, `planifierLotAchats`), `usd-purchases.test.js` (`tauxDeAchat`, `totalCoherent`, `achatParReference`), `validation.test.js`, `resultat.test.js` (les deux fonctions) ; règles : `tests/rules/propositions-assistant.test.mjs` (payload exact et borné, taux 100/1000, maximum de longueur, validation avec achat au même id, `achatsUsd` facultatifs) ; e2e ciblé : `tests/e2e/ui-achat-usd-proposition.test.mjs` (REST comme le guide, ligne par ligne, verrou dit, doublon refusé, lot, Résultat côte à côte, arabe, 390 px). `npm run test:e2e` complet non lancé.

⚠ `firestore.rules` modifié : **à republier**. `firestore.indexes.json` inchangé.

## 30. Rappel du vendredi 20h — achats USDT à transmettre à l'assistante (lot 36, décision D36)

**But** : chaque semaine, ne pas oublier d'envoyer les achats USDT à l'assistante. Tout est calculé **à l'ouverture de l'app** (plan gratuit : pas de Cloud Function, pas de planificateur).

### Règle (`src/core/rappel-vendredi.js`, pur, `tests/unit/rappel-vendredi.test.js`)
- `rappelVendrediDu(maintenantMs, etat)` → `null` ou `{semaine, statut: 'du'|'dernier_jour', peutReporter}`. L'heure et le jour sont ceux d'**Africa/Algiers (UTC+1 fixe, `core/dates.js`)**.
- Dû : **vendredi dès 20:00**, puis **samedi** et **dimanche** (statut `dernier_jour`) tant que la semaine n'est pas acquittée. Lundi 00:00 → jeudi : rien. 19:59:59.999 → rien ; 20:00:00.000 → dû.
- `semaine` = **date du vendredi** (`AAAA-MM-JJ`) : pas de numéro de semaine ISO, donc aucun piège d'année (samedi 2028-01-01 → semaine `2027-12-31`).
- « Fait, envoyé » (`acquitterSemaine`) : enregistre `{semaine, faitLe, reporteJusqua: 0}`. « Reporter à demain » (`reportJusquaDemain`) : `reporteJusqua` = lendemain 00:00 Alger ; le rappel **revient tout seul** à ce moment, jamais perdu. Le **dimanche, « Reporter » n'est pas proposé** (lundi la semaine est close) : l'admin ne peut donc pas le perdre sans le décider.
- `lienHttpsValide` : `https://` uniquement, sans espace, ≤ 300 caractères (refuse `http:`, `javascript:`, `data:`, texte libre).

### Persistance — aucune règle Firestore nouvelle
- `settings/general` (écrit par l'admin seul, **sans liste blanche de champs** : vérifié dans `firestore.rules`) reçoit deux champs facultatifs : `rappelVendredi: {semaine: ''|jour, faitLe: int≥0, reporteJusqua: int≥0}` et `lienAssistant: ''|https`. Contrôlés côté application par `core/validation.validerReglages` ; valeurs par défaut dans `DEFAUTS_REGLAGES` (`''`, `{'', 0, 0}`). Les anciens documents (champs absents) restent valides. Test de règles ajouté (`tests/rules/argent.test.mjs`) : l'admin écrit, l'équipe lit sans pouvoir modifier.
- Conséquence : **l'équipe ne peut rien écrire** ; sa fenêtre est mémorisée dans le navigateur (`localStorage` `crm.rappelVendredi.vu.{uid}` = dernier jour vu). Si l'admin acquitte, l'équipe ne voit plus rien (même document).
- **Pas d'alerte `rappel` écrite** dans `alertes` : cela demanderait une écriture par l'application (le rôle admin ne crée pas d'alerte) donc une règle nouvelle ; volontairement non fait.

### Écrans
- `src/ui/rappel-vendredi.js` (appelé par `src/ui/app.js › lancerRappelVendredi`, à l'ouverture de session puis au retour sur l'onglet — une relecture de `settings/general` seulement si le rappel est dû, jamais bloquant, erreurs ignorées en silence). **Admin** : `<dialog>` modal bloquant (Échap et clic à côté sans effet) : « Fait, envoyé », « Reporter à demain » (absent le dernier jour), « Ouvrir la discussion avec l'assistante » (lien `<a target=_blank rel="noopener noreferrer">`, **absent si `lienAssistant` est vide ou invalide**). **Équipe** : fenêtre avec « Fermer » seulement (Échap ferme), une fois par jour, sans lien. Boutons ≥ 48 px, `textContent` partout, fr + ar (`rappel_vendredi.*`), 390 px sans défilement horizontal. Aucun appel externe (le lien ne s'ouvre qu'au clic).
- Réglages › Clients › **Discussion avec l'assistante** (`#/reglages/assistant`, admin) : champ « Lien de la discussion assistant », vide par défaut, https seulement.
- **Limite assumée** : si l'onglet reste ouvert sans jamais être masqué ni rechargé pendant que 20:00 passe, la fenêtre n'apparaît qu'au prochain retour sur l'onglet / rechargement (pas de minuteur).
- **Test seulement** : la clé `localStorage` `crm.sansRappelVendredi = '1'` désactive la fenêtre ; les aides e2e la posent pour que les parcours existants ne dépendent pas du jour réel (le test dédié ne la pose pas).

### Tests
Unit `rappel-vendredi.test.js` (18 : limites 19:59/20:00, fuseau, minuit, reports, année bissextile, semaines à cheval sur l'année, entrées invalides, validation des réglages, défauts) ; règles (1 test, `argent.test.mjs`) ; e2e ciblé `tests/e2e/ui-rappel-vendredi.test.mjs` (horloge simulée `context.clock.setFixedTime`, indépendant du vrai jour : admin 19:59/20:00, lien, Échap, report → samedi 00:00, acquittement, dimanche sans report, équipe une fois par jour sans écriture, arabe, Réglages https seulement, aucun appel externe). `npm run test:e2e` complet non lancé.

`firestore.rules` et `firestore.indexes.json` : **inchangés** (rien à republier pour ce lot).

## 31. Mot de passe oublié (lot 11bis, décision D37)

**But** : retrouver l'accès sans le responsable, avec Firebase Auth gratuit (Spark), sans Cloud Function.

- **Logique pure** `src/core/mot-de-passe-oublie.js` : `emailValide` (contrôle local seul), `classerResultat(erreur)` → `envoye` (succès ET `auth/user-not-found`, message neutre) | `trop_de_demandes` | `reseau` | `invalide` | `echec`, `creerLimiteur(délai, horloge)` (anti-clics 30 s par adresse, insensible à la casse). Tests : `tests/unit/mot-de-passe-oublie.test.js`.
- **Couche data** `src/data/mot-de-passe.js` : `demander(email)` ne lève jamais (état ci-dessus + `patience` si l'adresse a déjà été demandée il y a < 30 s, rien d'envoyé) ; `envoyerLienReinitialisation(email)` = idem mais réservé à l'admin (`refuse` sinon). **Interface injectable** : `definirEnvoyeur({ envoyer(email) }, limiteur?)` (faux pour les tests ; sans argument = envoi réel `S.sendPasswordResetEmail(auth, email)`, exporté par `sdk.js`).
- **Connexion** (`src/ui/connexion.js`) : bouton « Mot de passe oublié ? » (≥ 48 px) ; le petit formulaire (e-mail, prérempli avec celui déjà saisi) n'est construit qu'au premier clic. Message TOUJOURS « Si ce compte existe, un e-mail vient d'être envoyé… » (identique compte existant ou non) ; e-mail mal formé, trop de demandes, réseau : messages clairs qui ne révèlent rien. Après un envoi, le bouton est désactivé 30 s avec compte à rebours (`src/ui/mot-de-passe-oublie.js`).
- **Réglages › Utilisateurs** (admin) : bouton « Envoyer un lien de réinitialisation » (≥ 48 px, pleine largeur) sous chaque compte → toast « Lien envoyé à … » ; désactivé 30 s. Avertissement visible dans « Créer un compte » : l'e-mail doit être une vraie adresse lue par la personne. Bloc d'aide « Perte d'accès à l'e-mail ou au compte » : console Firebase › Authentication › Users › ⋮ › Reset password (ou modifier l'e-mail). fr + ar.
- **CSP** : `sendPasswordResetEmail` appelle `identitytoolkit.googleapis.com` (déjà dans `connect-src`) → **CSP inchangée**. Le lien reçu par e-mail ouvre la page hébergée par Firebase (`new-crm-2027.firebaseapp.com`) : aucun écran du CRM à ajouter.
- **Tests** : unit (4) ; e2e ciblé `tests/e2e/ui-mot-de-passe-oublie.test.mjs` (émulateur Auth : le code `PASSWORD_RESET` est lu via `/emulator/v1/projects/…/oobCodes` — émis pour le compte existant, aucun pour l'inconnu, message identique, anti-clics, arabe, bouton par compte, 390 px).
- **Non vérifié ici** : l'envoi réel d'un e-mail (modèle d'e-mail Firebase, délivrabilité, dossier spam) — à tester sur un vrai compte. Le modèle d'e-mail « Réinitialisation du mot de passe » se règle dans la console Firebase › Authentication › Templates.

## 32. Fiche client : pages en liste, pixel, site web, plateformes voulues + proposition `client_pages` (décision D38)

**But** : noter, sur la fiche, les **pages** d'un client (le nom du client n'a pas forcément de rapport avec le nom de sa page ; un client peut en avoir plusieurs), son pixel, son site et les plateformes qu'il veut ; laisser l'assistante **proposer** une page (ajout ou mise à jour) validée ensuite par l'admin, ligne par ligne ou en lot.

### 1. Données (tout OPTIONNEL, aucune donnée existante modifiée)
`clients/{id}` : `pages` = liste (≤ 20) de `{plateforme: facebook|instagram|tiktok, pageId (ou identité TikTok) ≤ 64, nom ≤ 120, lien ('' ou https ≤ 300), principale: bool}` ; `pixel` (texte ≤ 64) ; `siteWeb` (https ≤ 300) ; `plateformesVoulues` (sous-ensemble sans doublon de `instagram|facebook|whatsapp|tiktok`).
- **Logique pure** `src/core/client-pages.js` (+ `tests/unit/client-pages.test.js`) : `normaliserPage(s)`, `validerPage`, `validerPages` (≤ 20, **doublon plateforme + pageId refusé** — casse ignorée —, **au plus une principale par plateforme**), `validerExtras`, `appliquerPage(pages, 'ajouter'|'modifier', page)` (ajout refusé si déjà présente, modification refusée si introuvable, 21e refusée ; une page principale retire la marque des autres pages de la même plateforme), `planifierLotPages(propositions, clients)`. `validerClient` (core/validation.js) contrôle ces champs **seulement s'ils sont présents**.
- **Écritures** (`src/data/metier.js`) : `modifierClient` accepte `pages`, `pixel`, `siteWeb`, `plateformesVoulues` ; `appliquerPageClient({clientId, action, page})` et `archiverPageClient(clientId, {plateforme, pageId}, archiver)` (D47, §40 ; avant : `retirerPageClient`) travaillent sur le client **lu dans la transaction** (deux téléphones ne s'écrasent pas) ; journal `client.pages`. *D47 (§40) : « Retirer » est remplacé par « Archiver » / « Réactiver » — la ligne n'est jamais supprimée.*

### 2. Règles (`firestore.rules`, bloc `clients`) — contrat et limites MESURÉES
- Droits inchangés : l'équipe ET l'admin créent / modifient un client (`estEquipe()`), l'assistante ne modifie pas un client, seul l'admin supprime.
- **Budget d'expressions** (1000 par requête) : la création d'un client en consomme déjà environ 700 ; mesuré à l'émulateur, un contrôle complet de 5 champs par entrée ne tient que pour ~4 entrées. Choix : (a) `pages` **n'est pas acceptée à la création** (elle se pose par modification, comme le lien de campagne, lot 23) ; (b) une modification qui ne touche **que** `pages / pixel / siteWeb / plateformesVoulues` (+ `updatedAt/By`) passe par un **premier `allow update` léger** (le document stocké est valide par construction) ; (c) chaque entrée de la liste est contrôlée par **4 expressions régulières** (lien '' ou `https://…` sans espace ≤ 300, plateforme connue, identifiant 1–64, nom 1–120) : **20 entrées tiennent** (testé au maximum de longueur) ; (d) le deuxième `allow update` (modifications ordinaires : solde, nom, téléphone…) refuse tout changement de `pages`.
- **Ce que les règles NE garantissent PAS pour la liste** (garanti par l'application) : jeu de champs exact d'une entrée, `principale` booléen, unicité de (plateforme, pageId), une seule principale par plateforme. Un compte équipe qui contournerait l'application pourrait donc écrire une entrée avec un champ en trop : sans danger (champs ignorés, liens https seulement à l'affichage) mais non vérifié par les règles.
- `pixel` ≤ 64, `siteWeb` ('' ou https ≤ 300), `plateformesVoulues` (≤ 4, valeurs connues, sans doublon) : contrôlés par `clientValide` et par le chemin léger.

### 3. Proposition assistante `client_pages` (création seule, §21)
- Payload exact : `{clientId, action: 'ajouter'|'modifier', page: {plateforme, pageId, nom, lien, principale}, note}` (les 5 champs de `page` sont obligatoires, `lien` = '' s'il n'y en a pas). `clientId` obligatoire (l'assistante lit tout depuis le lot 29). Contrôlé **champ par champ** par les règles (`pageProp`, une seule entrée) et par `core/propositions.validerPayload`.
- **Cible = le client** : contrairement aux autres types, il n'existe pas de document d'id `pa_…` dans `clients`. À la validation : `refId` = `clientId`, `refCollection` = `'clients'` (règles `idCibleProp`, `colCibleProp('client_pages') = 'clients'`) ; l'audit de validation porte le même `refId` (règle : `d.refId == apres.data.refId`, équivalent à l'ancien contrôle pour les autres types). Le **refus** ne teste pas `!exists(cible)` pour ce type (le client existe toujours).
- Validation = **UNE transaction** (`data/propositions.validerPagesClient`) : page ajoutée / mise à jour dans `clients/{clientId}.pages` (anti-doublon par plateforme + pageId, sur le client lu), proposition `validee` (`refId` = clientId), audit `{id}_validation`, compteur −1. Page déjà présente, introuvable, client absent ou 20 pages atteintes → **rien n'est écrit**, la proposition reste « à valider » et l'admin la refuse avec un motif. Rien n'est jamais supprimé. Droit de décision inchangé : **admin seul**.
- **Ligne par ligne ou EN LOT** (`src/ui/a-valider.js`) : filtre État « À valider » + Type « Page du client » → carte « Validation en lot » (bouton « Valider les n pages », ≥ 48 px) ; une fenêtre unique résume (n pages, c clients), liste les **lignes bloquées avec la raison** (`client_introuvable`, `deja_presente`, `introuvable`, `trop_de_pages`, `page_invalide`), puis valide les autres **une par une** (propositions d'un même client appliquées dans l'ordre) ; les échecs sont listés et restent « à valider ». Le nom du client est lu seulement pour les propositions en attente (une lecture par client concerné).

### 4. Écran : fiche client › section pliable « Pages et plateformes » (`src/ui/client-pages.js`)
Dans l'onglet Résumé, sous « Coordonnées » ; repliée par défaut, reste ouverte après une action. Une carte par page (plateforme, identifiant, nom, badge « Principale », bouton « Ouvrir la page » **seulement si le lien est https**, nouvel onglet `rel="noopener noreferrer"`), « Modifier » (plateforme et identifiant figés : pour les changer, archiver puis ajouter), « Archiver » / « Réactiver » (confirmation ; D47), « Ajouter une page » (désactivé à 20), puis pixel, site web, plateformes voulues et « Modifier pixel, site et plateformes ». Tout en `textContent`, boutons ≥ 48 px, 390 px, fr + ar (`src/i18n/fr.pages.js`, `ar.pages.js`). Équipe et admin.

### Tests
Unit : `tests/unit/client-pages.test.js` (14), `propositions.test.js` (+5 : payload exact, cible `clients`, `refId` = client, saisieDeValidation, résumé), `i18n.test.js` (parité) ; règles : `tests/rules/client-pages.test.mjs` (12 : champs optionnels, 20 pages au maximum de longueur, 21 refusées, entrées hors contrat, chemin léger, création sans `pages`, payload `client_pages` exact, décision avec `refId` = client, refus, droits, autres types inchangés) ; e2e ciblé `tests/e2e/ui-client-pages.test.mjs` (6 : fiche admin 390 px, pixel/site/plateformes + arabe, équipe, assistante REST, lot, ligne par ligne). `npm run test:e2e` complet non lancé.

⚠ `firestore.rules` modifié : **à republier**. `firestore.indexes.json` inchangé.

## 33. Publication automatique des règles Firestore (décision D40)

- **Quoi** : `.github/workflows/deployer-regles.yml`. Déclenché par un push sur `main` qui modifie `firestore.rules`, ou à la main (`workflow_dispatch`). Jamais sur pull request ni sur un fork (condition sur le dépôt). Permissions du workflow : `contents: read` seulement.
- **Étapes** : vérifie que le secret existe (sinon échec clair « secret FIREBASE_SERVICE_ACCOUNT absent » ; le push n'est pas affecté, seul le workflow est rouge) → `npm ci` → `npm run test:rules` (si rouge, rien n'est publié) → `firebase deploy --only firestore:rules --project new-crm-2027`. Les **index** (`firestore.indexes.json`) et toutes les autres ressources Firebase ne sont PAS touchés : ils restent publiés à la main.
- **Identité** : secret de dépôt `FIREBASE_SERVICE_ACCOUNT` = clé JSON d'un compte de service dédié, rôle **Firebase Rules Admin** seulement. La clé est écrite dans un fichier temporaire (umask 077) pour la durée du job puis effacée ; GitHub masque la valeur dans les journaux. Aucune valeur secrète n'est dans le dépôt.
- **Créer** : Google Cloud › IAM et administration › Comptes de service (projet new-crm-2027) › Créer › rôle « Firebase Rules Admin » seul › Clés › Ajouter une clé › JSON. Puis GitHub › dépôt › Settings › Secrets and variables › Actions › New repository secret › nom `FIREBASE_SERVICE_ACCOUNT`, coller tout le JSON. Supprimer ensuite le fichier téléchargé.
- **Révoquer** : supprimer le secret GitHub ET la clé (ou le compte de service) dans Google Cloud ; le workflow échouera proprement.
- **Risque assumé** : une règle fautive que les tests laissent passer est publiée en ligne automatiquement (avant : republication à la main). Mitigation : les tests de règles sont bloquants ; la clé n'a que le droit de publier des règles ; pour revenir en arrière, `git revert` du fichier (le push suivant republie).
- **Non vérifié** : l'environnement de développement ne peut joindre ni Firebase ni GitHub Actions ; le workflow n'a jamais tourné. Premier essai : bouton « Run workflow » dans l'onglet Actions.

### 33.1 Publication automatique des index (`.github/workflows/deployer-index.yml`)

Même principe et même secret `FIREBASE_SERVICE_ACCOUNT` que les règles. Déclenché par un push sur `main` qui modifie `firestore.indexes.json`, ou à la main (`workflow_dispatch`) ; jamais sur un fork ; permissions `contents: read`. Étapes : contrôle du secret, `npm ci`, contrôle que le fichier est du JSON avec une liste `indexes`, `npm test` (bloquant), puis `firebase deploy --only firestore:indexes --project new-crm-2027` (les règles ne sont pas touchées). **Rôle IAM à ajouter au compte de service** : « Cloud Datastore Index Admin » (si « permission denied » : ajouter aussi « Cloud Datastore Viewer »). Sans `--force`, un index présent en ligne mais absent du fichier n'est pas supprimé. Après le déploiement, les index se construisent en quelques minutes ; une requête qui en dépend échoue tant qu'il n'est pas « Activé » (console › Firestore › Index).

### 33.2 Remise à zéro du CRM de TEST (`.github/workflows/remise-a-zero.yml`)

Workflow **manuel uniquement** (`workflow_dispatch`), réservé au propriétaire du dépôt, jamais sur un fork. Garde-fous : phrase tapée exactement `VIDER new-crm-2027` ; le projet est écrit en dur (`new-crm-2027`) et la clé du compte de service doit viser ce projet, sinon arrêt avant toute suppression ; liste blanche de 39 collections métier (clients, sponsorings, argent, studio, journal…) ; `firebase firestore:delete <collection> --recursive` une par une ; résumé de l'exécution (collections vidées / en échec, date, lanceur) dans le résumé du job. **Jamais touchées** : `users`, `settings`, `studioReglages`, `offres`, `comptesPub`, `employes`. Rôle IAM temporaire à ajouter au compte de service puis **retirer** : « Cloud Datastore User ». À ne jamais utiliser en production réelle (le journal est vidé). Après la remise à zéro : relire `settings/general` (l'import remplace `caisses`), puis importer avec le fichier de corrections.

## 34. Fin de journée : bilan des tâches du jour (décision D41)

**But** : en fin de journée, chaque employé passe en revue SES tâches de « Mon tableau du jour » (§24 : fins dans ≤ 2 jours, relances, liens à confirmer, rappels) et marque chacune **« Fait »** ou **« Reporté à demain »** (raison facultative ≤ 140 caractères) ; ce qui n'est pas marqué est « non traité ». Rien de bloquant, aucun calcul d'argent, aucune suppression. Calcul **à l'ouverture** (plan gratuit : aucune tâche de fond).

### Logique pure (`src/core/bilan-jour.js`, `tests/unit/bilan-jour.test.js`, 19 tests)
`tachesDuBilan(tableau)` (aplatit les groupes, clé = `id` de la ligne du tableau, ≤ 60 ; le surplus est compté et signalé), `construireEntrees(taches, marques)` (non marqué → `non_traite` ; la raison ne vaut que pour `reporte`), `encoderLignes`/`decoderLignes`, `validerEntrees`, `fusionnerEntrees` (une remise à jour du jour garde les entrées dont la tâche a disparu du tableau), `resumeParPersonne(bilans, {equipe})` (une ligne par personne, tri par nom ; membre sans bilan → `aBilan:false`), `partiesResume` (« 6 faits, 2 reportés, 1 non traité » : seuls les nombres non nuls), `cleReportees`, `annoterTableau` (copie du tableau avec `reporteeHier`/`raisonReport`/`faitAujourdhui`, aucune ligne retirée), `joursChoix` (aujourd'hui + 6 jours), `jourPrecedent`.
**Report** : une tâche « reportée » n'est pas recopiée ; elle réapparaît le lendemain parce que « Mon tableau du jour » la recalcule, et la ligne porte le badge **« Reportée hier »** (+ la raison) si la veille l'a marquée `reporte`. Si la tâche n'existe plus dans le tableau (ex. client payé), elle ne réapparaît pas (assumé).

### Persistance — NOUVELLE collection, règles changées
Aucune collection existante n'est à la fois écrivable par l'employé pour lui-même et lisible par l'admin (`alertes` mélangerait bilans et alertes ; `journal` est une trace d'audit) : création de **`bilansJour/{uid}_{AAAA-MM-JJ}`** (jour d'Alger).
- Champs exacts : `uid`, `nom` (≤ 60), `jour`, `lignes`, `majLe` (== `request.time`).
- `lignes` = **texte**, une entrée par ligne `cle~etat~titre~raison` (`etat` fait|reporte|non_traite, titre ≤ 80, raison ≤ 140, ≤ 60 lignes, ≤ 24 000 caractères). Écart assumé avec « une liste » : les règles ne parcourent pas une liste ; une seule expression régulière + `split('\n').size() <= 60` borne tout (une liste de 60 maps dépasserait le budget). `titre` (non demandé au départ) permet à l'admin de lire le détail. `~` et retours à la ligne sont retirés des textes par l'application.
- Écriture : rôle **`equipe` seulement** (ni admin, ni assistant) ; création et remise à jour de SON document du JOUR seulement (le jour doit être celui d'Alger de `request.time` : un jour passé est figé) ; **jamais de suppression**. Lecture : soi-même (`get`), admin et assistant (`get` + liste, lot 29). Budget : ~30 expressions (limite 1000).
- Lectures : l'employé lit 2 documents (hier, aujourd'hui) à l'ouverture de l'accueil, jamais bloquant (erreur → rien) ; l'admin lit `where jour == choisi` (≤ 100) + la liste des comptes (pour « bilan non fait », seulement pour aujourd'hui).

### Écrans (`src/ui/bilan-jour.js`, `src/ui/mon-tableau.js`, `src/ui/aujourdhui.js`)
- **Employé** : bouton « Terminer ma journée » (`#fin-ouvrir`, sous Mon tableau du jour, absent s'il n'y a aucune tâche et pour l'admin) → panneau : une ligne par tâche, deux boutons « Fait » / « Reporté à demain » (`aria-pressed`, un second toucher annule), champ raison (≤ 140) pour « reporté », compteur en direct, « Enregistrer mon bilan ». Liste à pages numérotées (`listePaginee`, D42). Rouvrir le même jour recharge le bilan et permet de le modifier.
- **Admin** : carte « Fin de journée » (`#fin-journee-admin`) sur **Aujourd'hui** (c'est là que vit le suivi de l'équipe ; la Supervision ne contient aucun suivi par employé), sélecteur du jour (7 derniers), une ligne par personne « Douaa : 6 faits, 2 reportés, 1 non traité », détail au toucher (titre, état, raison), « bilan non fait » pour les comptes équipe actifs sans document (aujourd'hui seulement). Tout en `textContent`, boutons ≥ 48 px, 390 px, fr + ar (`fin.*`).

### Tests
Unit `bilan-jour.test.js` (19) ; règles `tests/rules/bilans-jour.test.mjs` (8 : 0/3/60 lignes, maximum de longueur, 61 lignes, raison 141, titre 81, états/clés invalides, champs, horodatage client, jours hier/demain, jour passé figé, rôles, suppression, lecture) + lignes ajoutées à `matrice.test.mjs` et `assistant-lecture.test.mjs` (couverture) ; e2e ciblé `tests/e2e/ui-fin-de-journee.test.mjs` (2 : employé et admin, 390 px, arabe). `npm run test:e2e` complet non lancé.

⚠ **`firestore.rules` modifié : à republier** (nouveau bloc `bilansJour`). `firestore.indexes.json` inchangé (égalités seulement).

## 35. Pagination numérotée partout (décision D42)

**Exigence du dirigeant** : plus aucun « Voir plus / Afficher plus » et plus aucune liste qui s'allonge : une **pagination numérotée** style Google, « ‹ 1 2 3 … 12 › ».

- **Taille** : 5 lignes par page si l'écran est étroit (`matchMedia('(max-width: 640px)')`), 8 sinon. La page suit le changement de taille / la rotation en gardant le **premier élément visible** (`pageApresChangementTaille`) ; une seule écoute `matchMedia` pour toutes les listes (les listes d'un écran quitté sont oubliées).
- **Logique pure** (`src/core/pagination.js`, testée sans DOM) : `taillePage(largeur)`, `nombrePages`, `pageValide`, `page(items, n, taille)` → `{visibles, page, pages, total, debut, fin}` (une page hors limites est ramenée dans [1, pages]), `pagesAffichees(courante, total)` (jusqu'à 5 pages tout est montré ; au-delà : première, dernière, courante et voisines, `'ellipse'` entre les trous, jamais d'ellipse pour un seul numéro), `pageApresChangementTaille`, `nombrePagesCurseur`. `tranche`/`TAILLE_COMBO` (7) ne servent plus qu'au menu déroulant « Client » (hors périmètre : ce n'est pas une liste de pages).
- **Interface** (`src/ui/pagination.js`) : `listePaginee({items, rendreLigne, vide, etiquette, id, apresDessin, taille?, memoire?})` garde la signature publique. `definir(nouveaux)` = nouvelles données ET page 1 (filtre / recherche changé) ; **`majDonnees(nouveaux)`** = nouvelles données en GARDANT la page (une ligne modifiée / validée), page disparue → dernière page. `memoire` (`{page}` tenu par l'écran) garde la page quand l'écran entier est reconstruit après une action (À vérifier, Mon tableau du jour). Utilisé par À valider et Alertes (`appliquer({garder})` : `majDonnees` après une action / Actualiser, `definir` après un filtre).
- **Barre** : `<nav id="<id>-pages" aria-label="Pages — …">` ; boutons `<id>-prec`, `<id>-suiv` (désactivés aux extrémités), `<id>-page-N` (`aria-current="page"` sur la courante, style plein) ; boutons ≥ 48 px de haut (≥ 44 px de large sur téléphone ; la barre passe à la ligne plutôt que de déborder) ; clavier natif (Tab, Entrée, Espace), focus rendu à la page courante après un clic ; compteur `<id>-compteur` « 9–16 sur 94 » ; annonce persistante `<id>-annonce` (`role=status`, `aria-live=polite`, masquée à l'écran) « Page 2 sur 12 ». Arabe : flex suit `dir`, donc précédent à droite et numéros dans l'ordre ; la flèche est retournée par CSS (`[dir=rtl] .pagination-prec/suiv`). Ids conservés : `<id>-liste` ; **supprimés** : `<id>-plus`.
- **Listes à curseur** (`listeCurseur`, §15) : mêmes pages numérotées, mais lues À LA DEMANDE. Lot de lecture = 8 + 1 (`LOT_PAGE` = 9) : 9 documents lus à l'ouverture. Atteindre la page N lit, dans l'ordre, les pages qui la précèdent (curseur Firestore) mais jamais plus loin ; les pages déjà lues ne sont pas relues. Avec un total connu (compteur serveur) tous les numéros sont proposés ; sans total, seules les pages lues + la suivante le sont. Pendant une lecture la barre est désactivée (`aria-busy`) ; erreur réseau : lignes déjà lues gardées, « Réessayer » (`<id>-reessayer`) reprend au même curseur. Une liste à curseur recréée après une action (nouveau filtre ou rechargement de l'écran) revient à la page 1 (la garder obligerait à relire les pages d'avant).
- **Migré** : toutes les `listePaginee` (20 instances : À valider, Alertes, Sponsors ouverts, Fin de journée ×3, Studio ×2, Suivi des paiements ×3, Argent ×2, Clients rentables ×2, RH ×3, Supervision, À vérifier), toutes les `listeCurseur` (Clients, fiche client, Historique, Argent › Reçu, Observations pub) et Mon tableau du jour (qui avait son propre « Voir plus »).
- **Laissé tel quel** : le menu déroulant du champ « Client » (`recherche-client.js`, combobox : 7 options puis une ligne « Voir 7 de plus » DANS le menu — ce n'est pas une liste de pages) ; listes plafonnées sans bouton (aperçus d'import `slice(0, 10/50/100)`, « À valider » du tableau équipe `slice(0, 10)`, 15 groupes de rentabilité, « Déjà vérifiées » = les 8 plus récentes, aperçus de l'assistant).
- **Tests** : unit `pagination.test.js` (limites 0/1/2 pages, 94 éléments, courante début/milieu/fin, 5 et 8 par page, changement de taille), `pagination-curseur.test.js` ; e2e `ui-pagination.test.mjs` (94 clients : barre, compteur, clavier, annonce, filtre → page 1, rotation 5↔8, arabe RTL, page gardée après une action) et les tests des écrans migrés.


## 36. Relances tracées + retour après 48 h (décision D43)

**But** : aujourd'hui la relance WhatsApp (§22) n'écrit qu'une date « relancé » ; on garde maintenant la **trace** (qui, quand, quel client, quel montant restant) et le client **revient tout seul** dans « Mon tableau du jour » de celui qui l'a relancé s'il n'a pas payé. Aucune tâche de fond (plan gratuit) : tout est calculé à l'ouverture. Aucun montant en dollars.

### Persistance — NOUVELLE collection `relances/{id}` (id automatique), règles changées
Aucune collection existante ne convient : `clients/{id}` est un document unique (pas de sous-collection autorisée par le catch-all, et un tableau grossirait sans borne), `operations` est de l'argent (~1000 expressions déjà consommées à la création), `alertes` mélangerait traces et alertes de l'assistante, `journal` est lisible par l'admin seul. Document : `uid`, `nom` (auteur, ≤ 60), `clientId`, `clientNom` (≤ 120), `type` (`paiement` | `resultats`), `montantDzd` (entier 0…100 000 000 ; **0 pour `resultats`** ; = reste dû du client **au moment** de la relance), `jour` (jour d'Alger), `issue` (`''` | `repondu` | `promis` | `sans_reponse`), `promesse` (`''` | AAAA-MM-JJ), `note` (≤ 140), `creeLe` (horodatage serveur), `issueLe` (null | horodatage serveur du marquage).
- **Création** : équipe ou admin, SA relance (`uid` = soi), champs exacts, `issue`/`promesse`/`note` vides et `issueLe` null (l'issue se marque **après coup**), `jour` = jour d'Alger de `request.time`, `creeLe == request.time`. L'assistant, les comptes désactivés, anonymes : refusés.
- **Mise à jour** : l'auteur **ou** l'admin, **une seule fois** (issue `''` → `repondu` | `promis` | `sans_reponse`) ; « promis » exige une vraie date ≥ jour de la relance, sinon `promesse` reste vide ; seuls `issue`, `promesse`, `note`, `issueLe` (= `request.time`) changent. **Suppression : jamais**, pour personne.
- **Lecture** : équipe, admin, assistant (get + liste, lot 29). Budget des règles : ~25 expressions (limite 1000).
- **Lectures sans index composé** (égalités / `in`, tri et filtre en mémoire ; `firestore.indexes.json` **inchangé**) : fiche client = `clientId ==` (≤ 100) ; accueil = `jour in [22 derniers jours]` (+ `uid ==` pour un employé ; admin : toutes, ≤ 300). Une relance n'est suivie que 21 jours.

### Logique pure (`src/core/relances.js`, `tests/unit/relances.test.js`, 28 tests ; + 5 dans `mon-tableau.test.js`)
`construireRelance`, `validerIssue` (promesse d'aujourd'hui à +14 jours, note ≤ 140), `etatRelance(relance, client, now)` → `resolue` (solde ≤ 0 : un encaissement ou règlement couvre le reste dû), `expiree` (> 21 jours), `paiement_partiel` (solde < reste dû relancé : un encaissement a eu lieu, pas de retour), `a_reprendre` (≥ 48 h, ou la date promise est arrivée — minuit d'Alger), `en_attente`, `sans_objet` (résultats, client inconnu) ; `retoursDuJour` (**dernière** relance de paiement de chaque client ; l'employé ne voit que les siennes, l'admin toute l'équipe ; tri : retour le plus ancien, dette la plus lourde), `badgeRetour`, `trierRelances` (récent d'abord), `joursFenetre`, `peutMarquerIssue`, `descriptionRelance`. Rien n'est jamais écrit automatiquement : « résolue » est un calcul d'affichage.
**Limite assumée** : « sans encaissement depuis » se déduit du solde actuel (relire les encaissements de chaque client coûterait des lectures) ; une nouvelle dette ajoutée entre-temps peut masquer un petit paiement. Un employé qui relance un client déjà relancé par une collègue ne voit pas la trace de celle-ci (il ne lit que les siennes dans Mon tableau).

### Écran
- **Trace** (`ui/relances-trace.js`) : « Relancer sur WhatsApp » (modèle rappel de paiement, `clients-commun.relancerClient`) et « Ouvrir WhatsApp » de « Envoyer les résultats » (`envoyer-resultats.js`) ouvrent **d'abord** `wa.me`, puis écrivent la trace en **best-effort** : attente d'au plus 1,5 s (pour que l'écran rechargé la voie), jamais d'exception ; en cas d'échec (réseau, règles) un avertissement discret « La relance n'a pas pu être tracée… WhatsApp reste ouvert ». Les autres modèles (bienvenue, fin de sponsor, renouvellement) et « Noter comme relancé » ne tracent rien.
- **Mon tableau du jour** (`ui/mon-tableau.js`) : groupe `#tableau-retours` « Clients à reprendre après relance (n) » avant « Clients à relancer » (un client qui revient n'est pas listé deux fois) ; badge sous la ligne « Relancé il y a 2 jours, pas de réponse » / « …a répondu mais n'a pas payé » / « …avait promis de payer le JJ/MM/AAAA » ; boutons « Relancer » et « Marquer l'issue » (`#tableau-issue-<id>`, ≥ 48 px, absent si l'issue est déjà marquée ou si ce n'est pas l'auteur/admin). Fenêtre « Issue de la relance » : issue, date promise (cachée tant que « a promis » n'est pas choisi), note ≤ 140 ; « une seule fois ». Promesse tenue/dépassée : le client revient **à** la date promise.
- **Fiche client** : onglet « Relances » (`#onglet-relances`), lu à la 1re ouverture, `listePaginee` (pages numérotées, plus récente d'abord, ≤ 100 relances) : type, montant restant en DA, date, auteur, issue, état (résolue / paiement partiel / à reprendre), note, bouton « Marquer l'issue » si permis. La grille des onglets passe à 3 colonnes (5 onglets).
- fr + ar (`fr.relances.js` / `ar.relances.js`, `relances.*`, `tableau.groupe.retours`), `textContent` partout, aucun dollar.

### Tests
Unit (`relances.test.js`, `mon-tableau.test.js`, `i18n.test.js`), règles (`tests/rules/relances.test.mjs`, 12 tests + lignes dans `matrice.test.mjs` et `assistant-lecture.test.mjs`), e2e ciblé `tests/e2e/ui-relances-tracees.test.mjs` (5 : retour + badge + promesse + marquer l'issue une fois + fiche, trace de paiement, trace de résultats, échec de la trace sans blocage, admin + arabe RTL, 390 px) ; les e2e existants touchés (`ui-reglages-sections` lot 26, `ui-mon-tableau`, `ui-fiche-sections`, `ui-envoyer-resultats`) relancés séparément. `npm run test:e2e` complet non lancé.

⚠ **`firestore.rules` modifié** (nouveau bloc `relances`) : tout push sur `main` qui le modifie le publie après `test:rules` (§33). `firestore.indexes.json` inchangé.


## 37. Nom de la campagne + colonne « Compte pub » (décision D44)

**But** : retrouver un sponsor par le nom de sa campagne (« 3amo plastique ») et voir, dans les listes, **quel compte publicitaire** le diffuse (à la place du type Ouvert / Fermé).

### Données (tout OPTIONNEL, aucune donnée existante modifiée)
- `campagne` : texte ≤ 120 caractères, **jamais obligatoire**, sur `operations` (sponsor à date fixe) et `sponsorsOuverts`. Absent tant que personne n'en a saisi ; effacer = écrire `''` (les règles interdisent de retirer le champ). Saisi à la création (formulaire « Nouveau sponsoring », création d'un sponsor ouvert, proposition assistante), **modifiable à tout moment, même terminé ou clôturé**, par l'**admin et l'équipe** (même droit que « Nouveau sponsoring » : aucun rôle ne perd ni ne gagne de pouvoir). Écrire la campagne ne touche **aucun** autre champ, montant, statut ni dette, ne rouvre rien, ne crée aucune écriture d'argent. Le récapitulatif d'un sponsor ouvert clôturé (`ope_so_…`) reprend la campagne.
- **Compte pub d'un sponsor** (`core/campagne-nom.js › comptePubDe`) : `comptePubId` (id du compte dans `comptesPub`), sinon `compteId` (identifiant plateforme posé par le lien de campagne, lot 23) rapproché de `comptesPub.idExterne` (avec ou sans préfixe `act_`) ; l'id du CRM prime. Vide → **Organique** ; renseigné mais introuvable (ou compte sans nom) → **Inconnu**. Les comptes sont lus **une seule fois par écran** (`chargements.chargerComptesPub`, jamais bloquant : `[]` si illisible) et indexés en `Map` ; aucune lecture par ligne.

### Règles (`firestore.rules`) — ce qu'elles garantissent / ce que fait l'application
- **Budget d'expressions mesuré** (méthode : clauses de remplissage `request.time.toMillis() > 0` ajoutées jusqu'au refus, avant/après, 8 écritures types) : création d'opération lancée, marge 18 → 16 clauses ; création 36 → 34 ; modification équipe 39 → 36 ; admin 62 → 59 ; création de sponsor ouvert 33 → 30 ; arrêt 35 → 30 ; ajout de palier 34 → 28 ; proposition `sponsor` 76 → 73. Le contrôle complet **tient** : une seule regex n'était pas nécessaire (`texte(d.get('campagne', ''), 120)` = taille ≤ 120 + type texte).
- **Création** (`operationValide`, `soValide`, `payloadProp`) : `campagne` accepté seulement si texte ≤ 120 (non-texte, `null`, > 120 refusés ; absent accepté). Les autres types de proposition la refusent.
- **Modification : premier `allow update` léger** sur `operations` et `sponsorsOuverts` (avant le contrôle complet, comme `pages` des clients, §32) : `changes().hasOnly(['campagne','updatedAt','updatedBy'])` + équipe/admin actif + `metaMaj()` (au nom de soi, horodatage plausible) + `texte(nouv().campagne, 120)`. Il n'est **pas** soumis aux verrous « terminé » / « clôturé » (c'est voulu). Le chemin complet **refuse** désormais toute modification de `campagne` (`campagne` ajouté aux listes de champs interdits d'`opMaj` et `soMaj` : sinon un autre champ modifié en même temps aurait fait passer une valeur non validée).
- **Garanti par les règles** : type texte, ≤ 120 (longueur brute), rôles (assistant, comptes désactivés, anonymes refusés), aucun autre champ touché, auteur = soi. **Garanti par l'application seulement** : le *trim* et la réduction des espaces (`normaliserCampagne`), la création sans champ vide, le journal, « Aucun changement » si rien ne change. Les règles ne savent pas nettoyer un texte.
- **Proposition `sponsor`** : champ facultatif `campagne` (texte ≤ 120) dans le `payload` (`CHAMPS_PAYLOAD_FACULTATIFS`) ; à la validation l'admin crée l'opération avec ce champ (`saisieDeValidation` → `enregistrerOperation`). Guide de l'assistante mis à jour hors dépôt.

### Écrans
- Formulaires : champ « Nom de la campagne » (`#champ-campagne-nom`, `maxlength` 120, facultatif) dans « Nouveau sponsoring » (date fixe) et « Sponsor ouvert ».
- Listes (Historique, fiche client › Sponsors et carte Sponsors ouverts, Clients › Ouverts) : `carteResultat` reçoit `comptePub` et `campagne` → lignes « Compte pub : … » et « Campagne : … » (absente si vide). Le type Ouvert / Fermé n'est plus dans les listes ; il reste dans le **détail** : badge « Ouvert » de l'écran du sponsor, ligne « Type : Fermé (date fixe) » du détail d'un sponsoring. « À faire » / « Mon tableau » : la campagne s'ajoute à la ligne d'un sponsor à lancer, à vérifier, qui se termine ou à clôturer.
- Détail d'un sponsoring (fiche client) et écran du sponsor ouvert : bouton « Nom de la campagne » (≥ 48 px) → fenêtre à un champ, « vide = effacer », via `metier.nommerCampagneOperation` / `sponsors-ouverts.nommerCampagneSponsorOuvert` (une transaction : mise à jour du seul champ + journal).
- **Recherche** (`core/recherche.js › filtrerSponsors`, `core/campagne-nom.js › texteRechercheSponsor`) : tous les mots tapés doivent se trouver dans « client + nom enregistré + campagne », accents et casse ignorés (« 3amo plastique »). Historique : une recherche non vide passe en **lecture bornée** (≤ 500 sponsors de la période, lus une fois puis filtrés en mémoire), car une requête serveur ne sait pas filtrer sur la campagne ; Clients › Ouverts : filtre en mémoire. La recherche de la liste des clients (nom, téléphone, Instagram) n'est pas modifiée.
- fr + ar (`cnom.*`, `fr.campagnes.js` / `ar.campagnes.js`), `textContent` partout, boutons ≥ 48 px, testé à 390 px.

### Tests
Unit `campagne-nom.test.js` (14 : validation, normalisation, compte pub Organique / Inconnu / `act_`, recherche, historique, proposition, récap de clôture, tâche « à lancer »), règles `campagne-nom.test.mjs` (25 : création, chemin léger à tout moment — terminé / clôturé / annulé —, refus > 120 / non-texte / champ retiré / autre champ en plus / autre auteur, matrice des rôles, arrêt d'un sponsor qui porte une campagne, proposition `sponsor`, validation admin), e2e ciblé `ui-campagne-nom.test.mjs` (5 : Historique + recherche, détail et modification d'un sponsoring terminé, sponsor ouvert clôturé, création avec / sans campagne, arabe) ; e2e existants des écrans modifiés relancés séparément. `npm run test:e2e` complet non lancé.

⚠ **`firestore.rules` modifié** : tout push sur `main` qui le modifie le publie après `test:rules` (§33). `firestore.indexes.json` inchangé.

## 38. Suivi par page (décision D45)

**But** : savoir, pour un client qui a plusieurs pages (Facebook / Instagram / TikTok), **combien chaque page a dépensé, payé et reste devoir** sur un mois. **Vue INTERNE uniquement** : aucun dollar n'apparaît dans un texte destiné au client (WhatsApp, résultats, suivi client) ; l'onglet l'affiche en tête (« Vue interne »).

### Données (tout OPTIONNEL, aucune donnée existante modifiée ni recalculée)
- `pageId` (texte ≤ 64) sur `operations`, `sponsorsOuverts` et `encaissements` : l'identifiant **exact** d'une entrée de `client.pages` (§32, D38), comparé sans tenir compte de la casse. Absent = « sans page » (anciens sponsors) ou « non affecté » (encaissement) ; `''` = affectation retirée. Jamais `null`.
- **Sponsors** : choisi à la création (Nouveau sponsoring, sponsor ouvert, renouvellement qui reprend la page) — **obligatoire dès que le client a ≥ 2 pages, automatique s'il n'en a qu'une**, absent s'il n'en a aucune (`core/par-page.js › pageObligatoire / pageParDefaut / validerPageSponsor`, `data/metier.js › pageDuSponsor`). L'encaissement créé avec un sponsor (paiement immédiat) reprend la page du sponsor. **Encaissement** : facultatif, à la création (« Encaisser » de la fiche) ou plus tard (« Affecter à une page », en toucher la ligne) sans toucher au montant.
- **Migration non destructive** : les anciens sponsors restent « sans page » ; bouton **« Rattacher à une page »** (≥ 48 px) dans le détail d'un sponsoring et sur l'écran d'un sponsor ouvert (même clôturé), **un par un** ; n'écrit que `pageId` + une ligne de journal (`operation.page`, `sponsor_ouvert.page`, `encaissement.page`) ; rattacher un sponsor ouvert clôturé rattache aussi son opération récapitulative `ope_so_…` dans la même transaction. Rien n'est jamais rattaché automatiquement.
- **Proposition assistante `sponsor`** : `pageId` facultatif (texte ≤ 64) dans le payload ; sans page elle est tolérée (sponsor créé « sans page »), mais si elle est donnée elle doit appartenir à `client.pages` sinon la **validation est refusée** (l'admin valide d'abord la page par `client_pages`). Ligne « Page : … » dans la carte « À valider ». Guide de l'assistante mis à jour hors dépôt.

### Règle de calcul (`core/par-page.js › calculerParPage`, module pur, entiers, testé à la main)
- **Dépensé du mois** : valeurs RÉELLES, jamais recalculées. Sponsor fermé = règle de `resultat.js` (statut lancé / vérifié / terminé, `jourExecution` dans le mois ; DA = `prixDzd`, USD = `budgetUsdCents`). Sponsor ouvert = lignes `lignesSponsorOuvert` du mois (DA = `dzd`, USD = `usdCents`), page portée par le sponsor, sponsors `annule` ignorés ; les opérations récapitulatives `ope_so_…` sont **ignorées** (déjà comptées par les lignes). Nb sponsors = sponsors qui ont dépensé dans le mois.
- **Dû** = opérations (hors `probleme`) + lignes ; **reste dû** = dû − encaissements affectés − part répartie des non affectés. Les encaissements **non affectés** (sans `pageId`, ou page absente de la fiche) sont répartis **au prorata du reste dû**, méthode des plus grands restes en entiers (BigInt), plafonnés au reste ; l'excédent est signalé « non réparti ». **Payé du mois** = affecté du mois + part du pool du mois. Ventes studio et solde d'ouverture : non rattachés à une page. Tout est calculé en lecture, **rien n'est écrit**.
- Exemple chiffré (test unitaire) : A 17 100 DA / B 6 000 / sans page 3 600 ; non affecté 6 500 → parts 4 091 / 1 771 / 638.

### Règles (`firestore.rules`) — ⚠ modifié, publié automatiquement après `test:rules` sur push `main`
- **Création** : `pageId` facultatif, texte ≤ 64, dans `operationValide`, `soValide`, `encaissementValide` et le payload de proposition `sponsor` (`payloadProp`) ; non-texte / `null` / > 64 refusés.
- **Modification** : `allow update` léger (comme `campagne`, D44) sur `operations`, `sponsorsOuverts` et `encaissements` : `changes().hasOnly(['pageId','updatedAt','updatedBy'])` + équipe/admin actif + `metaMaj()` + `texte(nouv().pageId, 64)`, **à tout moment, tous états** (terminé, clôturé, annulé, problème). Le chemin complet refuse de modifier `pageId` (ajouté aux champs interdits d'`opMaj` et `soMaj`). Pour les encaissements, l'affectation seule est donc permise à l'équipe et à l'admin, sans toucher montant, date, caisse ni client (la modification complète reste réservée à l'admin).
- **Budget d'expressions mesuré** (clauses de remplissage ≈ 3 expressions, avant D45 → après D45, mêmes 8 écritures types ; plus c'est haut, plus la marge est grande) : création d'opération 34 → 31 ; création lancée 16 → 13 ; sponsor ouvert 30 → 28 ; modification équipe 36 → 34 ; admin 59 → 56 ; arrêt de sponsor ouvert 30 → 24 ; ajout de palier 28 → 23 ; proposition `sponsor` 74 → 72 (avec `campagne` ET `pageId` au maximum) ; création d'encaissement 78 → 78 ; chemins légers `pageId` 78. Rien ne dépasse, aucune marge négative. (Remarque : la première mesure de la proposition `sponsor` avait « échoué » à cause d'un document de compteur manquant dans le script, pas des règles.)
- **Garanti par les règles** : type texte, ≤ 64, rôles, auteur, aucun autre champ touché. **Garanti par l'application seulement** : `pageId` ∈ `client.pages`, obligatoire dès 2 pages, page unique choisie automatiquement, répartition en lecture seule, validation d'une proposition (page de la fiche).

### Écrans
- Fiche client › nouvel onglet **« Par page »** (affiché seulement si la fiche a au moins une page) : mois (défaut = mois courant, Africa/Algiers, 24 mois), puces « Toutes / chaque page / Sans page », une carte par page (sponsors du mois, dépensé en DA + équivalent USD, payé du mois, reste dû), carte « Sans page », carte « Total toutes pages », aides (répartition des non affectés, anciens sponsors, ventes studio hors page). Lu une seule fois à l'ouverture. À 390 px les 6 onglets passent sur 2 colonnes (3 dès 560 px).
- Filtre **« Page »** (Toutes / une page / Sans page ou Non affecté) dans fiche client › **Sponsors** et **Paiements**, avec la pagination numérotée existante ; le total serveur des paiements est masqué quand un filtre Page est actif. *(Limite levée par la D47, §40 : le filtre existe aussi dans l'Historique et Clients › Ouverts, une fois le client choisi.)*
- Cartes de sponsor : ligne « Page : nom » (ou « Sans page ») si le client a des pages. fr + ar (`fr.parpage.js` / `ar.parpage.js`, clés `page.*` et `pp.*`), `textContent` partout, boutons ≥ 48 px.

### Limites connues
- ~~Deux pages de plateformes différentes ayant le même `pageId` ne sont pas discernables~~ → **levée par la D47 (§40)** : la clé de page est « plateforme:pageId ».
- ~~Un sponsor dont la page a été retirée de la fiche est compté « sans page »~~ → **levée par la D47 (§40)** : une page ne se retire plus, elle s'**archive** (elle reste dans la fiche, avec son nom, ses sponsors et ses chiffres). Un sponsor dont la page serait absente de la fiche (données anciennes ou modifiées hors application) reste compté « sans page ».
- Nb de sponsors = sponsors ayant dépensé dans le mois (un sponsor sans dépense ce mois-là n'est pas compté).

### Tests
Unit `par-page.test.js` (13), règles `par-page.test.mjs` (38 : création, chemins légers tous rôles et tous états, refus, chemin complet, encaissements, propositions), e2e `ui-par-page.test.mjs` (6 : onglet et chiffres, XSS inoffensif, aucun écrit, rattacher, affecter, formulaires 2 / 1 / 0 page, arabe). `npm run test:e2e` complet non lancé ; e2e existants des écrans modifiés relancés séparément.

---

## 39. Pont du site de réservation du studio — phase 1 (décision D46)

Le site public de réservation est un **autre projet Firebase, inchangé** (aucune écriture vers lui, aucune règle changée chez lui). Le CRM le lit en **lecture seule** et en tire : lignes « SITE » dans le planning, blocage des conflits de créneaux, alertes, acompte en caisse, dette du client. L'ancien pont était déjà à sens unique (lecture seule, jamais de statut écrit vers le site) ; **rien n'est écrit vers le site non plus ici** (l'écriture facultative `days/{date}` du site, « S4 », n'est pas faite).

### Configuration et connexion
- **Réglages › Clients › Site de réservation** (admin) : `settings/general.siteStudio = {apiKey, authDomain, projectId, appId, caisseAcompte, adresseEquipe}`. **Vide par défaut** (rien n'est codé en dur ; ces valeurs sont publiques mais propres au site). Vide = pont désactivé, rien n'est chargé. Les 4 premières valeurs sont tout ou rien. `caisseAcompte` ∈ `liquide` / `baridimob` (défaut `baridimob`). Aucune règle changée pour ce champ : `settings/general` est déjà écrit par l'admin sans liste de clés et lu par l'équipe.
- Une **2e application Firebase nommée « site »** est initialisée à la demande (`src/data/site-firebase.js`, SDK via `sdk.js`) ; connexion **Google** de l'équipe (popup, `select_account`), écoute `orders` (300 plus récentes, `createdAt` décroissant). États : inactif / non relié / chargement / actif / refusé (règles du site) / erreur. Codes d'erreur : domaine non autorisé (`auth/unauthorized-domain`), popup bloquée, annulé. Le compte Google doit être un membre actif de l'équipe **côté site**.
- **CSP** (`index.html`) : un seul ajout, `frame-src https://*.firebaseapp.com` (iframe d'authentification du site, dont l'hôte est configurable donc non codable en dur). `connect-src`/`script-src` couvraient déjà Firestore, identitytoolkit, securetoken, www.googleapis.com, gstatic, apis.google.com. **À vérifier en vrai navigateur** (Firebase inaccessible depuis l'environnement de développement).
- **Interface injectable** : `globalThis.__HICHEM_SITE__ = { creer(config) → fournisseur }` (`ecouter`, `connecter`, `deconnecter`, `arreter`) ; utilisée par les tests e2e avec un faux site.

### Format `orders` lu (champs génériques, rien d'autre n'est lu)
`status` (`pending` | `confirmed` | `done` | `cancelled`), `ref`, `note`, `createdAt`, `holdExpiresAt` ; `customer {name, phone}` ; `deposit {amount, at}` ; `refund` ; `cancelledBy`, `cancelledAt` ; `pricing {total (null = sur devis), lines [{service: studio|product|video|editing|ad, label, price (null = sur devis), booking {date, start, durationMinutes}}]}`. Dates = horodatage Firestore ou millisecondes. `core/pont-site.js › commandeDepuis` normalise (montants entiers ≥ 0, textes bornés, id de commande `^[A-Za-z0-9_-]{1,90}$`, sinon la commande est ignorée).

### Planning, conflits, autres services
- Les commandes `pending` (créneau retenu tant que le délai court) et `confirmed`/`done` donnent des **lignes « SITE »** (lecture seule, badge, modale) fusionnées dans la liste paginée des rendez-vous. Les annulées n'occupent rien.
- **Anti-chevauchement** : à la création/modification d'un RDV du CRM, la même règle que `conflitRdv` s'applique aux lignes du site (bloquant : « Créneau déjà pris par le site »). Si le site est configuré mais **non relié**, un avertissement non bloquant indique que les conflits du site ne sont pas vérifiés.
- Carte **« Autres services demandés sur le site »** (shooting, vidéo, montage, pub) : commandes ouvertes contenant d'autres services, liste à pages numérotées, même modale (relier un client, encaisser le reste).

### Argent (D20 respecté ; modèle choisi)
1. **Acompte** (statut confirmed/done, acompte > 0) → **encaissement `site_{orderId}`** (caisse réglable, champ `siteOrderId`), **dès que le client CRM est résolu**. L'acompte du site **compte donc dans les caisses du CRM** (décision du dirigeant). Id déterministe = idempotent (`enregistrerEncaissement` renvoie si l'id existe) ; aucune suppression.
2. **Vente `site_{orderId}`** (type studio, prix = total du site) créée **quand la prestation est rendue** : commande `done`, ou `confirmed` dont toutes les lignes sont des locations studio au créneau passé (commandes mixtes / autres services : seulement `done`). La **dette = total − acompte** apparaît alors (solde client = vente − encaissements). **Écart assumé avec « dette dès la confirmation »** : les ventes sont positives et non supprimables, donc une vente créée à la confirmation ne pourrait pas être réduite/annulée si le client annule ensuite. Avant la prestation, l'acompte est une avance du client. Variante possible si le dirigeant la préfère (vente à la confirmation) — non faite.
3. **« Encaisser le reste »** : encaissement ordinaire `site_{orderId}_r_…` (`siteOrderId`), plafonné au reste (`erreurVersement`), disponible dès que le client est lié.
4. **Corrections par différence** : *partielles*. Avant la création de la vente, le total courant du site est lu tel quel ; **après**, un changement de prix/acompte du site ou une annulation avec acompte déjà en caisse est **signalé** (modale + alerte `site_ecart` / `site_rembourser`) mais **jamais corrigé automatiquement** (ni suppression ni écriture inverse).
5. **Commandes dont l'acompte est antérieur au « nouveau départ »** (`caisses.depuis`) : ignorées (déjà comprises dans le solde importé, §10.5) pour éviter un double comptage.
6. **Client** : retrouvé par `telKey` (9 derniers chiffres) — un seul = lien automatique ; plusieurs = choix humain ; aucun = **création proposée** (confirmation), id déterministe `cli_site_{telKey}` (jamais de doublon silencieux). Le lien commande → client = le `clientId` de l'encaissement `site_{orderId}` (aucune collection de liens).

7. **Annulation à la main respectée** : supprimer (admin) l'acompte ou la vente `site_{orderId}` note `settings/general.siteAnnules.{orderId}.{acompte|vente} = clientId` dans la même transaction ; le pont ne le refait pas pour ce client (relier un autre client, ou le même à la main, le permet). Aucune règle changée.
8. **Dates et relecture** : l'acompte et la vente sont datés au plus tôt du premier jour encore ouvert (départ des caisses **ou clôture mensuelle**, lu à l'instant) ; « Encaisser le reste » relit la liaison juste avant d'écrire (jamais deux fois depuis deux appareils) ; réactiver un RDV annulé sur un créneau pris par le site est refusé. Étapes de configuration : `docs/pont-site-configuration.md`.

### « Supprimer l'alerte » d'une annulation
Sur la ligne « Annulée » du planning, tout compte équipe / admin peut masquer l'annulation **pour lui seul** : carte, bandeau, pastille et alerte `site_annulee`. Liste dans `siteMasquees/{uid}` (`{commandes: {orderId: ms}, majLe}`, 500 au plus, lue en direct : tous ses appareils). Affichage seulement ; les alertes d'argent (`site_rembourser`, `site_rembourse_crm`, `site_ecart`) restent. Hors sauvegarde, comme `badges`.

### Alertes (calculées, jamais écrites)
L'équipe ne peut créer que des alertes sans clé (`firestore.rules`) : les alertes du site sont donc **automatiques** (`alertesAutomatiques({…, site})`, ids stables `auto_site_{type}_{orderId}`) : `site_attente`, `site_delai` (urgent), `site_annulee` (client, < 7 jours), `site_rembourser` (annulée avec acompte non remboursé), `site_relier`, `site_ecart`, `site_non_relie` (admin si non relié ; tous si refusé/erreur). Elles ouvrent Clients › Studio › Rendez-vous.

### Règles Firestore, index, lectures
- **Une seule ligne** ajoutée à `encaissementValide` : `siteOrderId` autorisé (texte ≤ 90) ; `ventes` accepte déjà des champs libres. Tests `tests/rules/pont-site.test.mjs` (9). Dépense d'expressions : une clause de plus sur la création d'encaissement (marge mesurée par la suite de règles ; aucun dépassement).
- **Aucun index composite** : lecture par `siteOrderId in [≤30 ids]` (index mono-champ automatiques) sur les commandes à acompte des ~120 derniers jours ; recherche client par `telKey ==`.

### Tests
Unit `pont-site.test.js` (23 avec la validation et les alertes), `site-firebase.test.js` (faux SDK) ; règles `pont-site.test.mjs` ; e2e `ui-pont-site.test.mjs` (faux site : lignes SITE, acompte en caisse idempotent, vente à la prestation rendue, conflit bloqué, client proposé, reste, alertes sans écriture, écran Réglages à 390 px).

### Phase 2
~~Import des RDV / shootings / réglages studio depuis la sauvegarde de l'ancien CRM~~ → **fait au §41 (D48)**. Reste à faire : écriture facultative du site (S4, `days/{date}`) ; relance WhatsApp « réservation au studio » ; fusion de doublons client ; correction automatique par différence après la vente.

### « Remboursé » sur l'alerte d'argent d'une annulation

Dans « Alertes », `site_rembourser`, `site_rembourse_crm` et l'écart « annulée après acompte » portent un bouton **Remboursé** (équipe et admin). La fermeture vaut pour TOUS les comptes : `siteRembourses/{commande}` = `{commandeId, mode, montantDzd, caisse, clientId, remboursementId, par, le}`, création seule (règles : ni modification ni suppression), plus une ligne de journal `site.rembourse`.

- `mode: remboursement` : « Rendre l'avance » (`remboursements/rmb_site_{commande}`, plafond = min(avance, acompte)) et fermeture dans la même transaction (`metier.enregistrerRemboursement`, champ `siteCommande`). Id unique : deux clics ou deux appareils n'écrivent qu'une fois.
- `mode: deja` : un remboursement du même montant, daté de l'annulation ou après, non annulé et non rattaché ailleurs est proposé ; la fermeture n'écrit rien en caisse.
- `mode: sans_ecriture` : aucune avance à rendre, acompte annulé à la main, ou acompte antérieur au départ des caisses.
- Acompte pas encore dans le CRM : client retrouvé par téléphone (ou choisi / créé), acompte enregistré (`encaissements/site_{commande}`, premier jour ouvert si le mois est clos), puis rendu.
- Annuler ensuite le remboursement (admin) rétablit la caisse mais ne rouvre pas l'alerte.
- `siteRembourses` n'est pas dans la sauvegarde ; la remise à zéro la vide.

### Commande « sur devis » avec acompte ; shooting annulé

- `pricing.total = null` et acompte payé : l'acompte entre en caisse comme les autres (`encaissements/site_{commande}`, avance du client). Aucune vente automatique, faute de prix : elle se saisit sur la fiche.
- Shooting : statut `annule` (hors étapes du travail). Permis tant que rien n'est livré ni vendu (règles : jamais `annule` avec un `venteId`) ; un annulé ne fait que reprendre « à faire ». Les versements restent en avance du client (« Rendre l'avance » depuis sa fiche), aucun versement sur un annulé.
- Réactivation après remboursement (rendez-vous comme shooting) : refusée par l'application (`refuse`, raison `reactivation_rembourse`) si le client a été remboursé (remboursement non annulé) depuis un versement de la fiche ; on crée une nouvelle réservation. Contrôle côté application seulement (les règles ne peuvent pas chercher les remboursements).

## 40. Suite du suivi par page : filtre Page partout, clé plateforme + pageId, archivage, recherche sans plafond (décision D47)
*(Numérotation : le §39 / D46 est le pont du site de réservation du studio, écrit en parallèle ; ce lot prend §40 / D47.)*

Le dirigeant accepte les limites signalées en §38 et demande des solutions **simples et logiques, en gardant le concept**. Quatre changements.

### 1. Filtre « Page » dans l'Historique et dans Clients › Ouverts
- Les deux écrans reçoivent le même champ **« Client »** (combobox existante `champClient`, facultatif) et, **seulement quand un client est choisi** et qu'il a des pages, le même filtre « Page » que la fiche client (`ui/par-page.filtrePage` : Toutes / une entrée par page active / « Pages archivées » (si le client en a) / « Sans page »). Sans client, le filtre n'a pas de sens : une phrase l'explique (« Choisissez d'abord un client… ») et le filtre est masqué. Changer de client remet le filtre à « Toutes ». « Sans page » comprend les sponsors sans page, ceux dont la page n'est plus dans la fiche et les « à rattacher » (ci-dessous).
- Historique : un client choisi remplace la recherche par nom pour cibler ce client (requête serveur `clientId in [id]` inchangée, totaux serveur inchangés). Sous un filtre Page, le total « encaissé » est masqué (les paiements ne sont pas répartis par page à cet endroit). Les cartes affichent « Page : nom » (« (archivée) », « À rattacher » ou « Sans page ») quand le client a des pages.
- Clients › Ouverts : filtre en mémoire sur les sponsors ouverts déjà lus ; l'état `{clientId, page}` est gardé par l'écran (`filtreOuverts`).
- Logique pure : `core/par-page.predicatPage` (utilisée par la fiche, l'Historique et Ouverts) et `core/historique.filtrerHistorique({clientId, page})`.

### 2. Clé de page = plateforme + `pageId` (choix : `pageId` composite, pas de champ de plus)
- **Choix** : les NOUVEAUX rattachements écrivent `pageId` = **`plateforme:pageId`** (ex. `facebook:123`, `instagram:nour.shop`) dans le même champ `pageId` des opérations, sponsors ouverts, encaissements et de la proposition `sponsor` — pas de champ `pagePlateforme` (un seul champ à lire, aucune règle de plus, aucune incohérence possible entre deux champs). Fabriqué par `core/par-page.refPage`, choisi par les listes déroulantes (la valeur d'une option est la clé).
- **Limite des règles : 64 → 80.** Le `pageId` d'une page de la fiche reste ≤ 64 (inchangé, donc aucune fiche existante n'est touchée) ; la clé composite fait au plus 10 + 64 = 74 caractères (`instagram:` + 64). `firestore.rules` : `texte(pageId, 64)` → `texte(pageId, 80)` aux **sept** endroits concernés (création + chemin léger de `operations`, `sponsorsOuverts`, `encaissements`, plus `payloadProp` de la proposition `sponsor`) ; la liste `pages` du client (identifiant ≤ 64) n'est pas modifiée. **Budget d'expressions** : aucune expression n'est ajoutée ni retirée (seule une constante change), donc les marges mesurées en §38 sont identiques ; vérifié par les tests de règles (création d'opération au maximum, sponsor ouvert, encaissement, proposition `sponsor` avec `campagne` ET `pageId` composite au maximum, chemins légers).
- **Anciens documents** (`pageId` seul) : **migration NON destructive, rien n'est réécrit.** `core/par-page.resoudrePage(client, ref)` : si la valeur est « plateforme:pageId » → cette page ; si c'est un ancien identifiant porté par **une seule** page du client → cette page ; par **deux plateformes** → état « ambigu » : le sponsor est affiché **« À rattacher »**, compté dans « Sans page » (jamais d'attribution arbitraire) ; absent de la fiche → « Sans page ». Le bouton existant « Rattacher à une page » écrit alors la clé composite (un par un).
- Proposition `sponsor` : `pageId` facultatif ≤ 80, format `plateforme:pageId` (l'ancien format est accepté s'il n'est pas ambigu) ; à la validation, la page doit être dans la fiche, **non archivée**, sinon la validation est refusée ; la clé composite est écrite. Guide assistante mis à jour (hors dépôt).

### 3. Retirer une page = l'ARCHIVER (jamais supprimer)
- Champs **optionnels** sur l'entrée de `client.pages` : `archivee: true` (jamais `false` : réactiver retire le champ) et `archiveeLe` (jour d'Alger). Une page archivée n'est **jamais principale** (archiver retire la marque). La ligne n'est jamais supprimée : le bouton « Retirer de la liste » est remplacé par **« Archiver »** / **« Réactiver »** (≥ 48 px, confirmation), la fonction `retirerPageClient` disparaît au profit de `data/metier.archiverPageClient` (journal `client.pages` action `archiver` / `reactiver`). Les pages archivées sont listées après les actives, avec le badge « Archivée » et la date. Une page archivée compte dans la limite de 20.
- **Effets** (`core/par-page.pagesActives / pageChoisissable`) : une page archivée n'est plus proposée dans « Nouveau sponsoring », « Sponsor ouvert », « Rattacher », « Affecter », ni dans les filtres par défaut (une seule entrée « Pages archivées » les regroupe quand il y en a) ; elle ne compte plus pour « obligatoire dès 2 pages » / « automatique avec 1 » ; `validerPageSponsor` la refuse. Elle **reste affichée** dans « Par page » (carte « Nom (archivée) » tant qu'elle a des sponsors ou des paiements, ses chiffres sont conservés) et sur ses sponsors / paiements (« Nom (archivée) »).
- **Règles clients** : `pageMapValide` (contrôle « léger », 4 expressions par entrée) ne restreint pas le jeu de champs d'une entrée → `archivee` et `archiveeLe` passent **sans règle ajoutée** (budget inchangé) ; mesuré : 20 entrées au maximum, toutes archivées, passent ; la forme des deux champs est garantie par l'application (`validerPage`). L'assistante, elle, ne peut pas les envoyer (`pageProp` : 5 champs exacts ; refusé aussi côté application).
- **Proposition `client_pages`** : `ajouter` d'une page existante (même archivée) = `deja_presente` ; `modifier` sur une page archivée met à jour nom / lien mais la **laisse archivée** et non principale ; l'archivage reste une décision humaine (boutons de la fiche).

### 4. Recherche d'Historique sans plafond de 500 (choix et raison)
- **Raison** : la recherche par nom de campagne ne peut pas se faire dans la requête (Firestore ne sait pas chercher « contient »). Avant : lecture bornée à 500 puis message « tronqué ».
- **Par client d'abord** : un client choisi + une recherche (ou un filtre Page / dette) → requête serveur existante par client (période, statut, plateforme, exécutant dans la requête) lue **jusqu'au bout** par lots de 500, puis filtre en mémoire (campagne, page, dette) : un client a peu de sponsors, **aucun plafond**. Sans filtre mémoire, la lecture page par page + totaux serveur reste inchangée.
- **Sans client** : la recherche texte libre lit par **lots de 500 « à la demande »** (curseur `data/historique.lecteurHistorique`) ; le message « seuls les 500 plus récents sont lus » est remplacé par « N sponsors lus, jusqu'au … » + bouton **« Chercher plus loin »** (≥ 48 px) qui lit les 500 suivants ; les lots déjà lus restent en mémoire tant que période / statut / plateforme / exécutant ne changent pas. Le même mode remplace le « mode borné » quand un filtre « dette » désigne plus de 30 clients. Le repli « borné » à 500 n'existe plus que si un index n'est pas publié.
- Total « encaissé » du mode lots = encaissements de la période (≤ 2 000) des clients des sponsors lus, comme avant.

### Tests
Unit : `par-page.test.js` (+6 : clé composite, ancien pageId unique / ambigu, validation, filtre, archivée, calcul par page), `client-pages.test.js` (+4 : normalisation, validation, `archiverPage`, `modifier` d'une archivée). Règles : `par-page.test.mjs` (+3 : clé composite ≤ 80 partout, rattachement composite, proposition), `client-pages.test.mjs` (+1 : 20 pages archivées au budget, archiver / réactiver ; proposition avec `archivee` refusée). E2E ciblés : `ui-pages-suite.test.mjs` (nouveau, 6 : filtre Page Historique / Ouverts, ambigu « À rattacher », migration par rattachement, archivée hors des choix et gardée dans « Par page », recherche par client sans plafond et « Chercher plus loin » avec 510 sponsors, arabe), `ui-client-pages` (retrait → archivage), `ui-par-page` (valeurs en clé composite). `npm run test:e2e` complet non lancé.

## 41. Import studio : rendez-vous, shootings, réglages, dettes (décision D48)
*(Numérotation vérifiée : §39 = D46 pont du site, §40 = D47 suivi par page ; ce lot prend §41 / D48.)* Étend l'import du §10 (qui ne reprenait que les versements) : la sauvegarde `sponsor_hichem_backup_….json` de l'ancien CRM est reprise **sans rien détruire** dans `rdvStudio`, `rdvStudioJours`, `shootingsStudio`, `studioReglages`, `ventes` et `encaissements`. Code : `src/import/studio.js` (pur), `convertir.js`, `index.js`, `ecrire.js` ; écran Réglages → Importer ; `tools/controle-import.mjs`.

### Identifiants et correspondance
`imp_rdv_{idAncien}`, `imp_sht_{idAncien}`, index des jours `AAAA-MM-JJ`, réglages `general`. Argent : ids inchangés `ven_{id}_{i}` / `enc_{id}_{i}` ; seule nouveauté `ven_{id}_reste`. Tout est déterministe : relancer ne crée rien de plus. Détail des champs : §10.4.

### Départ comptable (`depuis`, défaut `2027-01-01`)
Champ explicite de l'écran et de la CLI (`--depuis`). Il **n'est pas lu dans les réglages** : le premier import fixe `caisses.depuis` au jour de l'import, ce n'est pas le départ voulu. Un RDV (date) ou shooting (`dateRemise`) **avant** le départ = **historique** : les ventes et encaissements de ses versements sont repris comme avant l'extension (le solde d'ouverture de l'ancien CRM les compte déjà : aucun effet de caisse en plus), `venteId` est posé (aucune seconde vente à « Terminé »).

### Argent sous les règles D20 (jamais compté deux fois)
- **À partir du départ, prestation non rendue** (RDV non terminé / shooting non livré, annulé compris) : seul l'**encaissement** `enc_{id}_{i}` est créé (l'acompte est une **avance**), **aucune vente** et `venteId = null` : la vente naîtra à « Terminé » / « Livré » avec le prix entier, et l'avance la réduira (règle existante). Un RDV annulé garde donc son acompte en avance à rembourser ou reporter.
- **Terminé / livré non soldé** : compté (`terminesNonSoldes`). Après le départ → vente `ven_{id}_reste` du reste = **dette client** (le solde client = ancien solde + reste ; l'alignement §10.5 l'exclut volontairement). Avant le départ → **pas de dette** (comme dans l'ancien CRM) sauf option `detteStudio` (case « créer la dette », défaut non).
- Un versement déjà importé n'est jamais recompté : mêmes ids, ignorés s'ils existent identiques ; aucune écriture d'argent n'est ajoutée à un versement existant.
- Client : `clientId`, sinon téléphone (`telKey`), sinon nom normalisé, sinon client comptoir `cli_studio_comptoir`.

### Pas d'écrasement : « ignorés » et « conflits »
Avant d'écrire, l'import **lit** les documents studio de mêmes ids (`lireDocs`, `documentId in` par 30). Contenu identique (hors `createdAt/By`, `updatedAt/By`) → **ignoré** ; différent (modifié depuis dans ce CRM) → **conflit** : non écrit, listé (ids) à l'écran et dans le rapport. L'index d'un jour est **complété** (entrées manquantes ajoutées, aucune entrée existante modifiée ; entrée de mêmes ids mais autres minutes = conflit). Les autres catégories (clients, opérations…) suivent les règles de relance du §10.7.

### Chevauchements et refus
Les RDV qui se chevauchent dans l'ancien CRM (confirmé/terminé, ou plus d'un par jour si `unParJour`) sont importés quand même, `importe: true` + `chevauche: true`, avertissement `studio_chevauchement` : **non bloquant**. Refus (avec raison, par catégorie) : `date_invalide`, `heure_invalide`, `produit_manquant`, `date_remise_manquante`, doublon d'id, supprimé, `montant_invalide` (ligne de versement). Corrections avec avertissement : durée, statut inconnu, dates de shooting inversées, horaires illisibles.

### Contrôle à blanc (écran et `node tools/controle-import.mjs fichier [--depuis J] [--dette-studio] [--existant f.json] [--rapport r.txt]`)
Par catégorie : **lus / créés / ignorés / conflits / refusés** (+ raisons), puis les totaux d'argent **ancien / nouveau** (prix des RDV et shootings, versements au total et par caisse) : tout écart doit être « expliqué par les fiches refusées ». Le rapport texte exportable ne contient **aucun nom de client** (compteurs, ids, montants).

### Règles Firestore (bloc studio uniquement)
L'import tourne en admin connecté ; sans changement les règles refusaient l'historique. Modifiées : `rdvValide` accepte `importe` / `chevauche` (vrais seulement, `source == 'import'` obligatoire) ; `rdvCreation` et la création de shooting dispensent l'import de « confirmé + sans vente + 1 versement + index même lot » (le reste du schéma reste exigé) ; `rdvStudioJours` accepte `source: 'import'` (admin) avec jusqu'à 48 créneaux **seulement ajoutés** (`removedKeys` et `changedKeys` vides). Aucune règle d'argent n'est touchée ; le chemin normal de l'application est inchangé. Dépense d'expressions : les 50 versements maximum et 48 créneaux passent sous les règles réelles (tests) ; aucune limite d'appels (`existsAfter`, `getAfter`) n'est utilisée par l'import.

### Hors périmètre et limites
- **Tarifs, services, jours fermés du site** : ils vivent dans le projet du site `sponsorhichem`, pas dans la sauvegarde : **non importables** (le pont du site §39 les lit en direct).
- **Service « autres »** (§39) : le pont le lit en direct ; rien dans la sauvegarde, donc rien à importer.
- `studioSiteLinks` (non repris, §10.4). Pas de pastille « importé / chevauche » dans l'écran Clients studio (laissé à un lot dédié).

### Tests
Unit `import-studio.test.js` (24 : mappage, D20, historique, dette, option, chevauchements, ignorés / conflits, no-écrasement) ; règles `import-studio.test.mjs` (13) ; e2e `import.test.mjs` (collections studio relues) et `ui-import-studio.test.mjs` (aperçu, import réel, rapport sans nom, relance, conflit, option dette, arabe, 390 px). Fixture synthétique `tests/fixtures/ancien-studio.json`.

## 42. Corrections d'import par client (décision D49)
*(Numérotation vérifiée : §41 = D48 import studio ; ce lot prend §42 / D49.)* Le dirigeant peut imposer **quelques exceptions** à l'import, pour ses TESTS, sans toucher à sa sauvegarde ni à l'ancien CRM : un **fichier de corrections facultatif, LOCAL, jamais committé** (il contient de vrais noms de clients : à garder hors du dépôt public, comme la sauvegarde). Code : `src/import/corrections.js` (pur), branché dans `index.js › preparerImport` (option `corrections`) ; CLI `--corrections` ; écran Réglages › Importer, champ « Fichier de corrections (facultatif) » (le fichier est lu **dans le navigateur**, rien n'est envoyé ailleurs).

### Format du fichier (exemples INVENTÉS)
```json
{
  "corrections": [
    { "client": "Atelier Zinnia",  "action": "dette_zero",  "note": "remise de test" },
    { "client": "Boutique Lilas",  "action": "exclure" },
    { "client": "Éclat Tulipe",    "action": "solde_final", "soldeDzd": 12345, "note": "dette imposée" },
    { "client": "Café Mimosa",     "action": "garder" }
  ]
}
```
`client` : texte comme dans la sauvegarde. `action` : `dette_zero` | `exclure` | `solde_final` | `garder`. `soldeDzd` : **entier DA ≥ 0**, obligatoire pour `solde_final` (dette finale imposée). `note` : libre (300 caractères), **locale**. Une liste nue `[ … ]` est aussi acceptée. 500 lignes et 1 Mo au plus ; un fichier illisible ou sans liste est **refusé** (l'écran n'importe pas sans lui : on n'importe jamais « sans le savoir » sans les corrections demandées) ; une **ligne** invalide n'est pas fatale (« non appliquée : entrée invalide »).

### Appariement
Nom **normalisé exact** (`cleNom` : minuscules, accents, ponctuation et espaces répétés ignorés). Aucun client ou **plusieurs** clients (deux fiches du même nom) → **rien n'est corrigé**, la ligne est rapportée « non appliquée : introuvable / ambiguë », l'import continue. Deux lignes pour le même client : seule la première compte (« déjà corrigé »).

### Sémantique (aucune écriture d'argent artificielle, journal jamais modifié)
- **`dette_zero`** : le solde importé du client est forcé à 0 en ajustant son **solde reporté** `soldeOuvertureDzd` (le solde client = ouverture + opérations + ventes − encaissements, §6.1). Aucun encaissement, aucune vente, aucune avance n'est créé. Solde ancien positif = dette effacée ; négatif = **avance effacée** (le paiement réel reste dans les encaissements et les caisses) ; l'écart est tracé dans le rapport (`effet` : `dette_effacee`, `avance_effacee`, `aucun`).
- **`solde_final`** : même mécanisme, avec la dette finale = `soldeDzd` (ex. 12 345). Le solde reporté change de `cible − solde importé` ; les encaissements réels, opérations, ventes et caisses ne bougent pas. Choisi parce que c'est le plus simple, non destructif, déjà le rôle du solde reporté, et que le recalcul des soldes (`recalculerSoldesClients`) redonne exactement la cible : **aucune règle Firestore nécessaire**.
- **`garder`** : accepté, rien ne change, la ligne est enregistrée « confirmée ».
- **`exclure`** : le client **et tout ce qui s'y rattache** sont retirés du plan : sponsorings (+ to-do), paiements, ventes, rendez-vous / shootings studio, réclamations (format N), jours de sponsor ouvert et liens du site (ancien calcul de dette). Rattachement identique à `convertir.js` (identifiant, sinon téléphone pour le studio, sinon nom normalisé). Chaque document retiré est compté (`ignores`, raison `exclu_correction`) et résumé dans `rapport.corrections.exclus` (clients, sponsorings, paiements, ventes, studio, réclamations). Le client technique « comptoir » et les documents sans client ne sont pas touchés.

### Effet sur les caisses (documenté, testé)
Les caisses du nouveau CRM démarrent sur le solde de l'ancien CRM, calculé à partir des documents (§10.3). **L'exclusion est appliquée AVANT ce calcul** : l'argent qu'un paiement, une vente encaissée ou un acompte studio du client exclu avait fait entrer dans une caisse n'est **plus compté** (et le budget USDT que ses sponsorings consommaient n'est plus déduit). Le rapport montre « Caisses reprises : avant → après » et l'**effet** par caisse ; `rapport.anciennesCaisses` suit l'ouverture corrigée pour que le contrôle compare des grandeurs cohérentes. Conséquence assumée : pour un test, l'ouverture ne correspond plus au solde réel affiché par l'ancien CRM de la valeur de ces documents. Dans une sauvegarde du nouveau CRM (format N), les lignes de caisse sont recalculées sans les documents exclus. Les corrections de solde (`dette_zero`, `solde_final`) n'ont **aucun** effet sur les caisses.

### Rapport (écran et texte exportable)
Section « Corrections » : une ligne par correction — **« client n°k » par défaut** (le rapport est local, mais ne montre pas les noms sans demande) —, action, ancien solde, solde imposé, écart, « appliquée / confirmée / NON appliquée » + raison ; puis exclus, totaux **avant / après** (reste à encaisser, avances) et caisses. Case **« Inclure les noms (local seulement) »** : affiche le nom et la note tels que saisis dans le fichier, aussi dans le rapport téléchargé (à ne pas publier). Le rapport **enregistré** dans `imports/{id}` ne contient **jamais** de nom ni de note (seulement n°, action, montants, compteurs ; tronqué à 200 lignes).

### Contrôle à blanc
`node tools/controle-import.mjs sauvegarde.json --corrections corrections.json [--noms]` : mêmes chiffres que l'import réel (même code), section Corrections, dettes et caisses comparées **après** corrections (contre-épreuve sur la base sans les clients exclus). `--noms` affiche les noms (local). Code de sortie inchangé.

### Idempotence et non-destruction
Plan déterministe : même sauvegarde + même fichier = mêmes documents, mêmes ids (test unit + e2e : relance sans doublon, soldes identiques). L'import garde les mêmes ids (§10.7) ; il **ne supprime rien** : relancer avec une exclusion n'efface pas les documents d'un client déjà importé avant (à archiver à la main) ; le journal existant n'est jamais modifié.

### Règles Firestore
**Aucune règle modifiée, aucun index** : le client est écrit avec ses champs habituels (`soldeOuvertureDzd`, `soldeDzd`, `detteDepuis`), l'import tourne en admin, le rapport (`imports/{id}`) accepte un champ de plus.

### Limites connues
- Sauvegardes de l'ancien CRM : les réclamations ne sont pas reprises (déjà non importées) ; seules celles du format N sont exclues.
- Un client technique créé par nom (« client retrouvé par son nom ») est lié par son nom normalisé : si le même nom est écrit autrement dans un document, il n'est pas rattaché au client exclu.
- Une exclusion modifie l'ouverture des caisses (voir plus haut) : à n'utiliser que pour des tests.

### Tests
Unit `import-corrections.test.js` (16 : lecture, appariement, dette_zero positif / négatif, solde_final, exclure + caisses, ambigu / introuvable / invalide, garder, idempotence jusqu'à l'écriture, rapport masqué / avec noms / enregistré sans noms, plafond, format N) ; e2e `ui-import-corrections.test.mjs` (fichier refusé, aperçu 390 px sans noms, case noms, import réel sous règles, caisses, rapport, relance, arabe). Fixtures synthétiques `tests/fixtures/ancien-corrections.json` et `corrections-exemple.json`. Les sélecteurs de `ui-import-studio` / `ui-reglages` visent désormais `input[name="fichier"]` (deux champs fichier sur l'écran).

## 43. Tutoriel intégré : visites guidées + questions fréquentes (décision D50)
*(Numérotation vérifiée : §42 = D49 corrections d'import ; ce lot prend §43 / D50.)* Un bouton **« ? Aide »** toujours visible dans l'en-tête de la coquille (`#btn-aide`, **pas** une 7ᵉ entrée du menu fixe de 6) ouvre une fenêtre avec (a) une **recherche de questions fréquentes** et (b) la liste des **visites guidées** du rôle. Une visite entoure l'élément à toucher (anneau + pulsation) et affiche une bulle d'une phrase avec **Précédent / Suivant / Passer** (≥ 48 px).

### Code (aucune bibliothèque, aucun script externe, aucune règle Firestore)
- `src/core/tuto.js` (pur, testé) : catalogue `VISITES` (accueil, `saisir_sponsor`, `encaisser`, `fin_journee`, `rdv_studio`, `rattacher_page`, `valider_propositions` = admin seulement) ; `visitesPour(role)` ; `trouverEtape` (moteur : première étape utilisable, étapes absentes **sautées**, sens avant/arrière) ; `routeCorrespond` (hash + paramètres) ; mémorisation `hichem.tuto.<uid>` = `{vues:[ids], proposee}` en `localStorage` (stockage cassé toléré) ; recherche FAQ (`normaliser` : minuscules, accents, ponctuation, alif arabe ; mot correspondant = exact, début de mot ≥ 3 lettres, ou **une faute** pour les mots ≥ 4 lettres) ; `erreursSchemaFaq`. (`core/anti-fautes.js` n'a pas été réutilisé : il contrôle les montants de saisie, pas du texte.)
- `src/ui/tuto.js` : rendu (`textContent` uniquement), `lancerVisite`, `ouvrirAide`, `proposerAccueil`.
- `src/ui/app.js` : +22 lignes (bouton, `depsTuto`, `ouvrirAideTuto`, `proposerTuto`). `assets/app.css` : bloc « Visites guidées ». Textes : `src/i18n/fr.tuto.js` / `ar.tuto.js` (visites, parité testée) et `fr.faq.js` / `ar.faq.js` (**tableaux** `{ id:'faq_…', roles, visite|null, q, mots, r }`, 43 entrées fournies par le dirigeant, mêmes ids fr/ar testés).
- **Cibles = ids déjà présents** (`#btn-nouveau-sponsoring`, `#btn-recu-ajouter`, `#fin-ouvrir`, `#btn-studio`, `.menu-lien[data-menu]`…) : **aucun fichier d'écran modifié**.

### Comportement
- L'étape `avance: 'clic'` se termine quand l'utilisateur **touche vraiment** la cible : écouteur en phase de capture, sans `preventDefault` ni `stopPropagation` (le vrai clic a lieu : navigation, ouverture du formulaire…). `avance: 'suivant'` : bouton seulement.
- Cible absente (rôle sans droit, autre écran, bloc replié) → étape **sautée** ; si l'étape a une `route` et que l'écran courant n'y correspond pas, le routeur existant (`aller`) y navigue d'abord, puis la cible est attendue (arrêt dès que l'écran a fini de charger sans elle). Une cible dans un `<details>` fermé est considérée absente (la visite « Rattacher une page » a donc une étape qui déplie le bloc). Aucune étape utilisable : message « Rien à montrer ici ».
- Repositionnement au redimensionnement, défilement, `visualViewport` et mutation du DOM ; cible replacée à l'écran par `window.scrollBy` (`scrollIntoView` ne défilait pas sur la fiche client) ; bulle placée sous/au-dessus de la cible, toujours dans l'écran (390 px et 320 px testés).
- `prefers-reduced-motion: reduce` : pas de classe de pulsation. Accessibilité : bulle `role="dialog"` focalisée, texte `aria-live`, **Échap = passer**, focus rendu à l'élément précédent.
- **Rôles** : filtrage par `session.role` ; l'équipe ne voit jamais « Valider les propositions ». Le compte `assistant` n'ouvre pas la coquille du CRM (il n'a que son écran « Alertes et suivi ») : aucune visite ne lui est proposée ; ses entrées de FAQ existent (`roles` accepte `assistant`) pour un futur écran.
- **« Vu »** par uid, dans le navigateur de l'appareil (pas de règle Firestore) : une visite terminée est marquée « ✓ Déjà faite » ; la **visite d'accueil est proposée une seule fois** (bandeau **dans le flux**, qui ne couvre aucun bouton ; « Plus tard » ou fermeture = ne revient pas ; rejouable depuis « ? Aide »).
- **FAQ** : champ de recherche dans « ? Aide » ; résultat = question + réponse (texte brut) + **« Me montrer »** (≥ 48 px) si `visite` est une visite visible pour le rôle. Aucun résultat → bouton « Poser la question à l'assistante » = lien `https` de `settings/general.lienAssistant` (ouvert à la demande, `noopener`) ; réglage vide → texte « Demandez à l'admin ». Les réponses ne contiennent jamais de montant en dollars (contrôlé par le test de schéma).
- Test seulement : `localStorage['crm.sansTuto']='1'` désactive la proposition d'accueil (comme `crm.sansRappelVendredi`) ; posé par les outils e2e existants.

### Limites connues
- Pas de visite pour le compte `assistant` (écran séparé). Les visites dépendent des ids des écrans : renommer un id fait simplement **sauter** l'étape (le test e2e le détecte).
- Les réponses FAQ décrivent l'interface au moment de l'écriture ; les libellés cités ont été comparés aux textes réels (voir le rapport du lot).

### Tests
Unit `tuto.test.js` (10 : catalogue, rôles, parité fr/ar + clés requises + pas d'USD, routes, moteur / saut d'étapes, mémorisation, normalisation, recherche tolérante, schéma FAQ + parité). E2E `ui-tuto.test.mjs` (13, 390 px : accueil complète avec clics réels et mémorisation, proposition fermable, filtrage par rôle, saisir un sponsor, encaisser, fin de journée (étape absente sautée), rendez-vous studio, rattacher une page, valider (navigation automatique), redimensionnement / défilement, arabe RTL, FAQ avec faute de frappe + « Me montrer », FAQ sans résultat avec / sans lien assistante).

## 44. Remboursement d'une avance client, montant en lettres, bulletin de paie et reçu de salaire (décisions D51, D52, D53)
*(Numérotation vérifiée : dernier § existant = §43 / D50. Ce lot regroupe trois décisions : **D51** remboursement client, **D52** montant en lettres, **D53** documents de paie imprimables ; les commentaires du code les citent tous « D51 ».)* Audit de parité : F31 (remboursement), M04 (montant en lettres), H04 (bulletin et reçu imprimables).

### 44.1 Remboursement d'une avance client (D51) — admin seul
- **Problème.** Un solde client < 0 est une **avance** (le client a payé plus que sa dette). L'écran « À décider » disait « rembourser ou relancer » mais aucune écriture « remboursement » n'existait : l'argent rendu devait être saisi à la main comme une dépense ou un ajustement, sans lien avec le client.
- **Choix du modèle (le plus cohérent avec l'existant).** Nouvelle collection **`remboursements`** (un document par écriture, **append-only**), PAS un type de `mouvementsCaisse` (qui n'a pas de client) ni une dépense (ce n'est pas une charge : l'avance est une dette envers le client). Elle suit exactement le patron des encaissements, en sens inverse :
  - **Caisse** : `core/ledger.lignesCaisse({…, remboursements})` ajoute une ligne `RMB` : **sortie** de la caisse qui paie pour un `remboursement`, **entrée** pour une `annulation`. Caisses autorisées : `liquide` et `baridimob` (**BaridiMob / CCP est la même caisse** : libellé « BaridiMob / CCP ») ; jamais USDT. Aucune ligne avant `caisses.depuis` (verrou, comme tout l'argent), aucune ligne `source:'import'`. Le **flux** (`ledger.flux`) n'est volontairement PAS changé : un remboursement n'est ni une dépense ni un encaissement (rendre une avance n'est pas une charge) ; il apparaît dans le livre de caisse (type « Avance rendue ») et dans les soldes.
  - **Solde client** : `core/debts.soldeClient / soldesClients / historiqueClient` reçoivent un 6ᵉ argument facultatif `remboursements` : `solde += montant` (remboursement) ou `−= montant` (annulation) — `core/remboursements.deltaSolde`. Le cache `clients.soldeDzd` est mis à jour **dans la même transaction** que l'écriture (`appliquerSolde`, comme un encaissement) ; `metier.recalculerSoldesClients` et Réglages › Contrôle incluent les remboursements (sans eux, « Réparer » annulerait les remboursements). Les anciens appels sans 6ᵉ argument calculent comme avant.
- **Document** `remboursements/{id}` (id `rmb_…`, ou `ann_<id>` pour une annulation) : `clientId, clientNom, type ('remboursement'|'annulation'), date (jour Algérie ≥ caisses.depuis), caisse, montantDzd (entier > 0), motif (≤ 200, facultatif ; **obligatoire** pour une annulation), annuleId (null, ou id du remboursement annulé), source:'app', métadonnées`. Aucun champ en plus.
- **Écriture** `metier.enregistrerRemboursement(saisie)` (admin ; idempotente par id) : transaction = relit le client et `settings`, valide (`core/remboursements.validerRemboursement`), écrit le document, fait remonter le solde, ajoute le journal `remboursement.creer`. **Plafond** : montant ≤ avance (`max(0, −soldeDzd)`) relue **dans la transaction** ; refus sinon (code `trop_grand`, message « Le montant dépasse l'avance du client »). **Avertissement** (non bloquant) : si la caisse choisie deviendrait **négative** (`controleRemboursement` → `caisse_negative`), l'écran demande confirmation ; refusée = rien n'est écrit. Les soldes de caisse viennent de `chargerCaisses` (+ `remboursements`, lecture tolérante : liste vide si refusée).
- **Jamais de suppression, jamais de modification.** Correction = **écriture inverse** `metier.annulerRemboursement(id, {date, motif})` : crée `ann_<id>` (même client, même caisse, même montant, `annuleId`), remet l'argent en caisse, rétablit l'avance du client, journal `remboursement.annuler`. **Une seule annulation** par remboursement (l'id est déterministe : le 2ᵉ essai trouve le document et est refusé) ; une annulation ne s'annule pas. L'écriture d'origine reste visible (badge « Annulé ») dans l'historique du client.
- **Règles Firestore** (`remboursements`, après `mouvementsCaisse`) : `read` admin + assistante (lot 29) ; `create` **admin seul**, `source == 'app'`, clés exactes, `date` ouverte (`dateOuverte`), caisse `liquide|baridimob`, montant entier > 0 ≤ 10⁹, motif ≤ 200 ; remboursement : `annuleId == null` **et** `clients/{clientId}.soldeDzd <= −montant` (1 `get`, plafond) ; annulation : id imposé `ann_` + annuleId, motif non vide, et le remboursement d'origine existe avec même type/client/caisse/montant (`get` ×4, ~30 expressions) ; **`update` et `delete` : `false` pour tous**. Test `tests/rules/remboursements.test.mjs` (30 : admin seul, plafond, immuabilité, annulations, rôles, lecture).
- **Équipe : ne voit rien, ne fait rien** (lecture refusée par les règles ; bouton, ligne d'historique et badge absents de l'écran). *Conséquence connue* : le rapport de fin de service d'un employé calcule la caisse théorique SANS les remboursements du jour (il ne peut pas les lire) ; un remboursement fait par l'admin le jour même peut donc apparaître comme un écart de caisse dans « À décider » — l'admin sait pourquoi. Si ce n'est pas souhaité : ouvrir la lecture de `remboursements` à l'équipe (une ligne de règle) sans rien changer à l'écran.
- **L'assistante ne peut PAS proposer un remboursement** (non fait volontairement) : un type de proposition touche `TYPES_PROP`, la validation de forme des règles (budget ~1000 expressions déjà serré), l'écran « À valider » et le schéma de l'assistante — trop pour « rester simple ». À reprendre dans un lot dédié si besoin.
- **Écran** (`src/ui/remboursement.js`) : bouton **« Rendre l'avance »** (≥ 48 px) dans la fiche client (admin, client en avance) et sur chaque ligne de « À décider » dont le sponsoring est en problème et le client en avance ; fenêtre : montant (par défaut toute l'avance, bouton « Tout rendre »), caisse, date, motif facultatif. Historique client : ligne « Avance rendue (caisse) » + action « Annuler » (admin) ; relevé de compte : lignes « Avance rendue » / « Remboursement annulé » ; livre de caisse : type « Avance rendue ».
- **Limites.** Le Résultat « encaissé » du mois (`core/resultat`) ne retranche PAS les remboursements (un acompte rendu reste compté comme encaissé) — à décider avec le dirigeant. Un remboursement ne se rattache pas à une page (D45). Le relevé et le reçu d'un client en équipe ne montrent pas les remboursements (données admin).

### 44.2 Montant en lettres (D52)
- `src/core/montant-lettres.js` (pur, sans bibliothèque) : `montantEnLettres(montant, 'fr'|'ar', {centimes})`, `nombreEnLettresFr/Ar`. Français traditionnel : « vingt et un », « soixante et onze », « quatre-vingts » / « quatre-vingt-un » / « quatre-vingt-onze », « cent un », « deux cents » mais « deux cent mille », « mille » invariable, « un million **de** dinars », « deux millions cinq cent mille dinars algériens ». Arabe : formes 1/2 (« دينار جزائري واحد », « ديناران جزائريان »), pluriel 3-10, accusatif 11-99 (« واحد وعشرون دينارا جزائريا »), génitif pour les centaines/milliers ronds (« ألف دينار جزائري »). Montants entiers ; **centimes seulement sur demande** (le CRM ne manie que des dinars entiers). Montant invalide (négatif, non fini, ≥ 10¹²) → `''` (la ligne n'est pas affichée).
- Branché dans `ui/documents.js` : **reçu** et **facture** affichent « Arrêté le présent reçu / Arrêtée la présente facture à la somme de : … » sous le total, dans la **langue de l'écran** ; les chiffres du document (`core/documents.donneesRecu`) sont inchangés. L'arabe est à relire par un locuteur natif (formes courantes, sans voyelles brèves).

### 44.3 Bulletin de paie et reçu de paiement de salaire imprimables (D53) — admin seul
- `src/core/bulletin-paie.js` (pur) : `donneesBulletin` (employé, mois, salaire de base, primes = prime d'équipe + primes versées, absences, **avances déduites**, brut, **net à payer**, payé, reste, paiements du mois) ; **aucun recalcul** : chiffres de `payroll.fichePaie` / `ficheFigee` recopiés. `donneesRecuPaie` (un paiement salaire/acompte/prime d'un employé), numéros stables `B-AAAAMM-XXXX` / `P-AAAAMMJJ-XXXX` (empreinte, jamais aléatoire), `peutOuvrirBulletin(role)` (= admin).
- `src/ui/bulletin-paie.js` : feuille A4 (mêmes mécanismes que les reçus clients : plein écran, **Imprimer / Enregistrer en PDF** = `window.print()`, `@media print` + `@page { size: A4 }` dans `assets/app.css`, aucun PDF externe), montant en lettres du net / de la somme reçue, lignes de signature. Boutons : **« Bulletin »** sur chaque fiche de Équipe › Paie ; **« Reçu »** sur chaque paiement (bloc « Paiements du mois »).
- **Confidentialité.** L'écran Paie est déjà réservé à l'admin (`SOUS_ADMIN`) ; `contratsPaie`, `paieMois`, `avancesSalaire` restent illisibles pour l'équipe (règles). En plus, `ouvrirBulletin` / `ouvrirRecuPaie` **refusent d'ouvrir** si `session.role` n'est pas `admin` (garde testée en appelant le module à la main depuis un compte équipe : rien ne s'ouvre). Il n'existe pas de bulletin « en libre-service » pour l'employé.

### Tests
Unit : `remboursements.test.js` (13 : avance, plafond, entiers, caisses, verrou, aperçu caisse négative, recalcul des soldes clients et des caisses, historique, annulation unique, documents), `montant-lettres.test.js` (6 : 0, 1, 21, 71, 80, 81, 91, 100, 101, 1 000, 1 000 000, 2 500 000, accords, arabe, centimes, invalides), `bulletin-paie.test.js` (7). Règles : `remboursements.test.mjs` (30) + `assistant-lecture` (collection ajoutée). E2E : `ui-remboursement.test.mjs` (8 : remboursement + plafond + caisse + journal, annulation, avertissement caisse négative, « À décider », équipe, reçu en lettres, bulletin + reçu de salaire, équipe sans bulletin).

## 47. Objectifs de la semaine (décision D54)
*(Numérotation : §44 = remboursement / documents (D51-D53, autre lot du même jour) ; §45-§46 laissés libres pour d'autres lots en cours ; ce lot prend §47 / D54.)* Objectifs simples fixés par l'admin pour la **semaine d'Alger du DIMANCHE au SAMEDI** (identifiant `AAAA-Sww`, voir « Semaine dimanche → samedi » ci-dessous ; l'ancienne définition ISO lundi → dimanche est abandonnée, voir D54 bis), globalement et par employé, avec une **progression calculée à l'ouverture de l'accueil** à partir de données déjà présentes. Aucun lien avec les primes (l'évaluation des primes reste séparée).

### Types (liste FIXE, 4 nombres entiers, 0 = pas d'objectif)
| Type | Mesure (semaine du dimanche 00:00 au samedi 23:59, Alger) | Plafond |
|---|---|---|
| `sponsors` | sponsors créés (opérations + sponsors ouverts, `createdBy`, hors annulés et importés) | 200 |
| `encaisseDzd` | somme des `montantDzd` des encaissements notés (`createdBy`, date dans la semaine, hors importés) | 100 000 000 |
| `relances` | relances de paiement tracées (`relances`, type `paiement`, D43) | 500 |
| `clients` | clients contactés = clients distincts ayant une relance tracée (tout type) | 500 |
Pour l'équipe entière (`uid` null) les mêmes mesures sans filtre d'auteur.

### Données : `objectifsSemaine/{AAAA-Sww}` et `objectifsSemaine/{AAAA-Sww}_{uid}`
Collection **facultative**, deux sortes de documents (même schéma) : **global** (id = semaine, `uid` null) et **par employé** (id = semaine + `_` + uid). Champs exacts : `semaine`, `uid`, `sponsors`, `encaisseDzd`, `relances`, `clients` (entiers ≥ 0 plafonnés), `majLe` (= `request.time`), `majPar` (= uid de l'admin). **Écriture : admin seul** (création et modification) ; **jamais de suppression**, pour personne. **Lecture** : l'admin et l'assistant lisent tout (get + liste) ; **l'employé lit (get) uniquement son propre document** (id `AAAA-Sww_<son uid>`, même absent), **jamais le global** (il contient un montant d'argent de la société), jamais celui d'un collègue, jamais de liste. Un « objectif en DA » n'est donc montré à l'employé que pour lui-même et mesuré sur SES encaissements (il voit déjà « Mon encaissé »). Règle ≈ 20 expressions ; aucun index (`where semaine ==`, un seul champ).

### Semaine dimanche → samedi (D54 bis, décision du dirigeant, remplace la semaine ISO)
- **Module** `src/core/semaine-dimanche.js` (pur : ni DOM, ni réseau, ni horloge) : `semaineDimanche(jour)` → `{id, annee, numero, du, au}` (`du` = dimanche, `au` = samedi), `semaineDeMsDimanche`, `estIdSemaineDimanche`, `bornesIdDimanche`, `idIsoHerite` (ancien id ISO, uniquement pour RETROUVER l'ancien document). Le changement de semaine se fait à minuit, heure d'Alger.
- **Identifiant `AAAA-Sww`** (même forme qu'avant : **`firestore.rules` inchangé**) : `AAAA` = année du **samedi de fin** ; `ww = ⌊(jour de l'année du samedi − 1) / 7⌋ + 1` (de 01 à 53 ; le n° 53 n'existe que si le samedi tombe un 30 ou 31 décembre). Une semaine à cheval sur deux années porte donc l'année et le n° 01 de la nouvelle : **27/12/2026 → 02/01/2027 = `2027-S01`** ; **03/01/2027 (dimanche) = nouveau cycle** (`2027-S02`) ; 20/12 → 26/12/2026 = `2026-S52`.
- **Reprise des anciens objectifs (lecture seule)** : les identifiants des deux définitions se chevauchent. `src/data/objectifs.js` : `lireObjectifsAvecReprise(semaine, uid, jour)` (un employé) et `chargerObjectifsAvecReprise(semaine, jour)` (admin : global + employés) lisent d'abord le document de la NOUVELLE semaine ; **s'il n'existe pas**, ils lisent l'ancien document de même identifiant ISO du jour (`idIsoHerite`) pour que l'objectif déjà posé reste visible. **Jamais d'écriture ni de suppression** de l'ancien document ; l'enregistrement d'un objectif écrit toujours sous le nouvel identifiant (le document ancien n'est pas touché).
- **Collision d'identifiant (limite connue, non convertie)** : quand l'ancien id ISO du jour est **identique** au nouvel id (ex. un objectif posé en `2026-S52` du 21 au 27/12 sous l'ancienne définition, alors que la nouvelle `2026-S52` couvre du 20 au 26/12), la reprise ne fait rien de plus : le document de cet identifiant est lu tel quel, sans pouvoir distinguer l'ancienne de la nouvelle période. Il n'y a ni conversion ni alerte à l'écran (le code ne signale rien) : l'admin repose l'objectif si la période ne lui convient pas. Un ancien document repris porte `reprisDe` (mémoire seulement, jamais écrit).
- **Mesures** : bornes du dimanche 00:00 au samedi 23:59 (Alger) de la semaine choisie ; le sponsoring « en problème » est exclu du décompte des sponsors.
- **Commentaire obsolète** « Semaine ISO d'Alger (lundi → dimanche) » : corrigé ici (docs) ; le même commentaire dans `firestore.rules` (bloc `objectifsSemaine`) est **volontairement laissé** (aucune modification de règles pour ce point : texte seulement, sans effet).

### Calcul et écrans
- **Noyau pur** `src/core/objectifs-semaine.js` : `semaineObjectifs` (remplace `semaineIso`, supprimée ; = `semaineDimanche` du module `semaine-dimanche.js`), `bornesDeId`, `validerObjectifs` (entiers, plafonds), `realise` (4 mesures par auteur ou globale), `progression` (lignes `{type, objectif, fait, reste, pct, atteint}` des seuls types > 0). Couche données `src/data/objectifs.js` (lectures bornées à la semaine : `createdAt` / `date` d'un seul champ, une lecture qui échoue donne « rien », jamais un écran cassé). Écran `src/ui/objectifs-semaine.js`.
- **Accueil (Aujourd'hui)**, juste au-dessus de « Mon tableau du jour » : **employé** = « Mes objectifs de la semaine » (une barre + « 1 sur 3 · reste 2 » par type, au plus 4 lignes ; rien s'il n'a pas d'objectif ; les relances viennent des 22 jours déjà lus par l'accueil) ; **admin** = objectifs de l'équipe (4 lignes au plus), détail par employé replié, bouton **« Régler les objectifs »** (fenêtre : « Pour qui ? » équipe entière ou un employé, 4 nombres, enregistrement par personne). Au plus 5 chiffres d'objectif visibles à la fois sur l'accueil.
- La progression se recalcule à chaque ouverture / « Actualiser » (aucune tâche de fond) : elle bouge après une action (relance tracée, sponsor créé, paiement noté).

### Limites connues
- « Sponsors » compte les sponsors **créés** par la personne ; un sponsor saisi par l'admin pour le compte d'un employé compte pour l'admin (le CRM n'a pas d'autre auteur fiable). Les propositions de l'assistante validées comptent pour l'admin qui valide.
- Un objectif d'un type absent d'une semaine n'est pas reconduit à la suivante : l'admin le repose (volontaire, pas de report automatique).
- Les admin sans objectifs voient seulement l'invitation à en régler.

### Tests
Unit `objectifs-semaine.test.js` (semaine dimanche → samedi dont 2027-S01 / reprise des anciens ids ; l'énumération ci-après date de la première version ISO : dimanche soir Alger, identifiants, validation + plafonds, document, réalisé par employé et global, progression, entrées non modifiées) ; règles `objectifs-semaine.test.mjs` (admin crée / modifie, plafonds, id / semaine / uid, champs exacts, horodatage serveur, équipe et assistant sans écriture, pas de suppression, lecture de soi seulement, liste admin / assistant) + couverture `assistant-lecture` ; e2e `ui-objectifs-semaine.test.mjs` (admin règle global + employé, progression globale et par employé ; l'employé ne voit que les siens, la progression bouge après une relance tracée, rien du global ; arabe).

## 48. Clôture de caisse : 2 comptages du liquide par jour (décision D55)
Deux comptages par jour d'Alger : **16 h** et **fermeture** (`settings/general.heureFermeture`, défaut `20:00`, réglable dans Réglages › Passation). L'employé (ou l'admin) saisit le **LIQUIDE compté** ; le CRM le compare au **théorique de la caisse liquide à l'instant du comptage** ; un écart ≠ 0 devient une ligne d'alerte pour l'admin. **Aucune correction automatique** : ni `caisses.depuis`, ni solde, ni mouvement n'est écrit par ce lot.

### Théorique à un instant (`src/core/cloture-caisse.js`)
`ouverture liquide (settings.caisses.liquideDzd)` + Σ (entrée − sortie) des lignes du **livre de caisse existant** (`core/ledger.lignesCaisse` : encaissements, dépenses, achats USD côté DA, transferts, ajustements, remboursements ; importés et lignes avant `caisses.depuis` déjà exclus) **de la caisse `liquide` seulement**, dont la date est ≤ le jour du comptage **et** créées au plus tard à l'instant du comptage (une ligne sans heure de création est comptée ; une ligne datée d'un jour futur jamais). Lecture : `chargerCaisses` (la même que Argent › Caisses), faite **au moment de l'enregistrement** (le théorique est donc figé dans le document).

### Document : `comptagesCaisse/{AAAA-MM-JJ}_{16h|fin}`
Champs : `date`, `creneau`, `uid`, `nom`, `montantDzd` (compté, entier ≥ 0 ≤ 10⁹), `theoriqueDzd` (entier relatif), `ecartDzd` (= compté − théorique), `note` (≤ 140), `creeLe` (horodatage serveur), `corrige` (false), `corrigeLe` (null), `montantInitialDzd` (null).
- **Création** : équipe ET admin, `uid` = leur uid, **jour = jour d'Alger de `request.time`**, id déterministe (un seul comptage par jour et par créneau), jamais avant `caisses.depuis` (verrou habituel), écart = compté − théorique vérifié, drapeaux de correction vierges. **Pas de suppression**, pour personne.
- **UNE correction de saisie** (« erreur de frappe ») : par l'auteur, **dans les 10 minutes** après `creeLe`, une seule fois (`corrige` false → true) ; seuls `montantDzd`, `ecartDzd`, `note`, `corrige`, `corrigeLe` (= `request.time`) et `montantInitialDzd` (= ancien montant) changent ; **le théorique et l'heure du comptage ne changent jamais**. L'admin voit « corrigé (montant initial X) ». Limite assumée : l'employé qui a vu le théorique APRÈS sa saisie pourrait « ajuster » son chiffre dans les 10 minutes ; la trace du montant initial et de l'heure de correction rend la manœuvre visible à l'admin.
- **Lecture** : admin et assistant (get + liste) ; l'équipe lit (get) **seulement ses propres comptages** (ou un id encore absent). Un collègue voit donc « déjà fait par un collègue » **sans aucun chiffre** (le get est refusé, l'application l'interprète comme « pris »).
- L'**heure** (16 h / fermeture) est vérifiée par l'application, pas par les règles (une règle sur l'heure rendrait les tests dépendants de l'heure réelle). Le comptage de « fin » ne s'ouvre qu'à `heureFermeture`.

### Comptage à l'aveugle et autres caisses
La fenêtre de saisie ne montre aucun montant attendu ; **le théorique n'est calculé et affiché qu'après l'enregistrement** (fenêtre « Comptage enregistré » : compté, attendu, écart, « rien n'a été corrigé dans la caisse »). L'écran n'affiche jamais BaridiMob ni USDT. ⚠ Limite : cette discrétion est celle de **l'interface** ; les règles Firestore laissent déjà l'équipe lire les collections d'argent (`encaissements`, `depenses`…), comme pour « Argent restreint » : un employé techniquement habile pourrait calculer le théorique avant de saisir (accepté, sans serveur ; le comptage reste signé et daté).

### Écrans (Aujourd'hui, `src/ui/cloture-caisse.js`)
- **Bandeau non bloquant** (employé et admin) dès 16:00 : une ligne par créneau échu (« à faire » + bouton **Compter la caisse** ≥ 48 px ; « fait » avec les chiffres pour l'auteur ou l'admin ; « déjà fait par un collègue » sinon ; « à partir de 20:00 » pour la fermeture avant l'heure). Avant 16:00 et avant `caisses.depuis` : rien.
- **Admin** : carte « Écarts de caisse » = comptages des 7 derniers jours avec écart ≠ 0 (employé, créneau, compté / attendu / écart, note, correction) + bouton **« Historique des comptages »** (90 jours, 400 documents au plus, filtres période / créneau / employé / « seulement les écarts », totaux). La « trace » est le document lui-même (daté, signé) ; **aucune écriture dans `alertes`** (aucun droit à ouvrir à l'équipe).
- Réglage : Réglages › Passation › « Heure de fermeture ».

### Index et règles
`firestore.indexes.json` **inchangé** (historique = `date >=`, `date <=`, `orderBy date`, un seul champ). Règle `comptagesCaisse` ≈ 30 expressions (`dateOuverte` = 1 lecture de `settings/general`).

### Tests
Unit `cloture-caisse.test.js` (13 : fenêtres 15:59 / 16:00 / 19:59 / 20:00 et fermeture réglée, jour d'Alger après minuit, théorique à un instant — ouverture, lignes tardives exclues, autres caisses, jour futur, lignes importées / avant verrou —, écart, saisie, document, correction 10 min, écarts / filtres / stats, i18n branché, réglage) ; règles `comptages-caisse.test.mjs` (11 : création équipe / admin, montant entier, écart cohérent, uid = auth, jour du serveur, id, champs exacts, avant `depuis`, correction unique, 10 minutes, pas de suppression, lecture de soi, liste admin / assistant) ; e2e `ui-cloture-caisse.test.mjs` (5, horloge simulée : 15:59 / 16:00 / avant `depuis`, comptage à l'aveugle puis écart, alerte admin + historique filtré, correction unique + collègue sans chiffres, réglage de fermeture).

## 49. Ciblage attendu et demande de vérification d'un sponsor lancé (décisions D56, D57)
*(Numérotation vérifiée : dernier § existant = §48. Éviter les « fausses frappes » : ce que l'employé a saisi dans le CRM est comparé, par l'assistante, à ce qui tourne réellement sur Meta / TikTok.)*

### 49.1 Ciblage attendu (D56)
- Champ **facultatif** `ciblageAttendu` sur `clients/{id}` (fiche client, équipe + admin comme les autres champs de fiche), sur `operations/{id}` et sur `sponsorsOuverts/{id}` : `{ ageMin, ageMax (entiers 13–65 ou null), genre 'tous'|'femmes'|'hommes', placements ⊂ [facebook, instagram, whatsapp, tiktok], note ≤ 200 }`. Module pur `core/ciblage.js` (normalisation, validation, suggestion, alerte). `ageMin ≤ ageMax` et l'absence de doublon sont garantis par l'application ; les règles ne font qu'un contrôle LÉGER (forme, bornes) pour ne pas alourdir le budget d'expressions.
- Saisie simple (`ui/ciblage.js`) : listes courtes d'âges (13, 16, 18, 20, 25 … 65, « Sans limite »), genre, 4 cases ≥ 48 px, note. Fiche client : une ligne dans « Coordonnées » + bouton dans la section « Pages et plateformes ». Création d'un sponsor (date fixe ou ouvert) : **suggestion** pré-remplie (sponsor précédent, sinon fiche du client, jamais devinée), modifiable ; elle est posée **après** la création par une modification légère (comme le lien de campagne, lot 23 : la création d'une opération consomme déjà ~1000 expressions). Détail d'un sponsor : une ligne + « Modifier le ciblage attendu ».
- Règles : `clients` (chemin léger + `clientExtrasValides`), `operations` et `sponsorsOuverts` (chemin léger `ciblageAttendu` seul + updatedAt/By ; interdit dans le chemin complet `opMaj` / `soMaj` ; à la création d'un sponsor ouvert, validé s'il est présent ; une opération ne le porte jamais à la création). Lecture par l'assistante : déjà vraie.
- **Alerte calculée à l'ouverture** « Ciblage attendu manquant : {client} » : clients non archivés avec un sponsor actif (sponsoring `lance`/`verifie`, sponsor ouvert `actif`) et sans ciblage renseigné ; niveau *info*, catégorie *suivi*, id `auto_ciblage_{clientId}`, jamais stockée, jamais bloquante, visible équipe + admin.

### 49.2 Demande de vérification d'un sponsor lancé (D57)
- Collection `demandesVerification/{id}` (modèle : `demandesActualisation`, lot 20, §19). **L'employé demande, seule l'assistante répond** : personne ne peut se déclarer « vérifié » ; la case humaine « revérifié par un collègue » reste un champ distinct (statut `verifie` d'une opération, inchangé).
- Id `ver_{sponsorId}` = la demande ACTIVE (une seule par sponsor) ; après un verdict, la suivante est `ver_{sponsorId}_{n}` (n ≥ 2, consécutif) et n'est créable que si la précédente a son verdict (règle : `get` de la précédente). Aucune donnée écrasée ni supprimée : l'historique des verdicts reste.
- **Demande** (équipe ou admin actif) : `sponsorId, type 'operation'|'sponsorOuvert', clientId, clientNom, plateforme 'meta'|'tiktok', compteId?, pageId?, budgetCrmUsdCents? (INTERNE, jamais montré au client ; sponsoring = budget total, sponsor ouvert = budget par jour), dateDebut, dateFin|null, ciblageAttendu {ageMin, ageMax, genre, placements} (sans note), etat 'en_attente', demandePar == auth.uid, demandeLe, source 'crm'` ; champs de réponse interdits ; sponsor et client doivent exister et correspondre.
- **Réponse** (compte au rôle `assistant` seulement, actif) : `en_attente → en_cours` (+ `priseEnChargeLe`, anti-doublon d'un relais futur), `en_cours → en_attente` (abandon), ou verdict `en_attente|en_cours → verifie | ecart` avec `verifieLe`, `verifiePar == auth.uid`, `criteres {budget {ok, crm, plateforme, ecart}, dates {ok, crm{debut,fin}, plateforme{debut,fin}}, ciblage {ok, attendu, reel, ecarts[≤10 textes]}}`, `verdict 'ok'|'a_corriger'`, `note ≤ 500`. Cohérence imposée par les règles : `verifie` ⇔ verdict `ok` ⇔ les 3 critères `ok` ; `ecart` ⇔ `a_corriger` ⇔ au moins un critère en écart. Un verdict est définitif ; jamais de suppression.
- **Lecture** : l'auteur (équipe : seulement SES demandes → toutes les requêtes filtrent `demandePar == uid`), l'admin et l'assistante.
- **Interface** (`ui/verification-sponsor.js`) : bouton « Demander la vérification » sur chaque sponsoring lancé (`lance`, `verifie`, `termine`, Meta/TikTok) — détail dans la fiche client — et sur chaque sponsor ouvert actif ou arrêté. Fenêtre de confirmation du ciblage (pré-rempli, au moins un critère). Une seule demande active : bouton désactivé + « Déjà demandée : {délai} » (texte réglable `settings/general.delaiVerification`, défaut « l'assistante répond en quelques minutes si son poste est allumé, sinon au prochain passage »). Badges : en attente, « L'assistante vérifie… » (`en_cours`), « Vérifié par l'assistante ✓ » (verdict ok seulement), « À corriger » avec le détail des critères en écart et « Redemander la vérification ».
- **Alerte calculée** « À corriger : {client} ({plateforme}) » : id `auto_verification_{sponsorId}`, niveau *urgent*, visible de l'employé qui a demandé et de l'admin, disparaît quand une nouvelle demande est faite (la dernière demande du sponsor décide). Lecture bornée : 200 demandes (admin : les plus récentes ; équipe : les siennes), jamais bloquante.
- L'ancien bouton « Vérifié par » (Aujourd'hui / Équipe › À vérifier, statut `verifie` d'une opération, exécutant ≠ vérificateur) est **conservé** : c'est la vérification humaine par un collègue, qui alimente des statistiques existantes ; il n'est pas remplacé. Les anciens sponsors déjà « vérifiés » gardent leur état.
- Aide de l'assistante : `core/verification.evaluerVerification(demande, reel)` (comparaison CRM ↔ plateforme, aucune écriture) ; guide `schema-saisie-assistant.md`. Le relais local n'est pas dans ce lot.

### Index et règles
`firestore.indexes.json` **inchangé** (requêtes à égalités ou à `orderBy demandeLe` sur un seul champ). `firestore.rules` **modifié (à republier)** : fonctions `ciblageValide`, bloc `demandesVerification`, 3 chemins légers `ciblageAttendu`.

### Tests
Unit `ciblage.test.js` (9), `verification.test.js` (10) ; règles `ciblage.test.mjs`, `verification.test.mjs` (création / anti-doublon / suites numérotées / réponse assistante seule / verdict cohérent / champs figés / lecture auteur-admin-assistante / pas de suppression) ; e2e `ui-verification.test.mjs` (10 : alerte ciblage manquant, saisie fiche, refus d'âges inversés, demande → badge → désactivé, en_cours puis vérifié, écart → alerte « À corriger » + redemande, sponsor ouvert, ciblage d'un sponsoring, création avec suggestion, arabe).

### Limites connues
- Une demande d'un collègue n'est pas lisible par l'équipe : si deux employés demandent en même temps pour le même sponsor, le second reçoit « déjà demandée » (écriture refusée proprement).
- Les ids `ver_x_2` (2e demande du sponsor `x`) et `ver_x_2` (1re demande d'un sponsor nommé `x_2`) seraient ambigus : les ids de sponsors réels (`ope_…`, `so_…`) ne le permettent pas.
- Le texte des écarts écrit par l'assistante est borné (≤ 10 lignes, affichées à 120 caractères) mais pas chaque ligne côté règles.

## 50. Création automatique de l'entrée de contrôle au lancement d'un sponsor (décision D58)
*(Numérotation vérifiée : dernier § existant = §49, dernière décision = D57.)* Complète §49.2 : au lieu d'attendre un clic, **chaque lancement crée la demande de vérification** que l'assistante traitera.

### Quand
- Sponsoring à date fixe **lancé** sur Meta ou TikTok : `enregistrerOperation` avec `lanceMaintenant`, et `changerStatut(…, 'lance')` (Aujourd'hui › Lancer, fiche client, reprise depuis « problème »).
- Sponsor ouvert **activé** (Meta/TikTok) : création (`creerSponsorOuvert`) et reprise après arrêt (`reprendre`).
- Autres plateformes (Google, etc.) : aucune demande. Les opérations importées ne passent pas par ces fonctions : rien n'est créé pour elles.

### Quoi
`demandesVerification/ver_{sponsorId}` en `en_attente`, `source: 'crm'`, `demandePar` = auteur du lancement, plus deux champs **facultatifs** : `controleur` (`'assistant'` par défaut, ou l'uid d'un contrôleur humain) et `executant` (uid de l'auteur du lancement). Le ciblage recopié est la suggestion habituelle (sponsor puis fiche client) ; **s'il n'y en a pas, un ciblage vide** (`âges null, genre tous, aucun placement`) : rien n'est inventé, l'assistante signalera l'écart ou le complétera. Budget (interne), dates (début, fin = début + durée − 1 ; sponsor ouvert : fin null), compte pub et page : repris du sponsor. Module pur : `core/verification.preparerVerificationAuto` (+ `sponsorDeOperation`, `sponsorDeSponsorOuvert`, `controleurExecutantOk`) ; écriture : `data/verifications.creerVerificationAuto`, `verificationAutoOperation`, `verificationAutoSponsorOuvert`.

### Non bloquant (règle absolue)
La demande est écrite **après** la transaction du sponsor, dans un `try/catch` global : si la lecture ou l'écriture échoue (règles, réseau), le sponsor **reste enregistré**, aucune alerte, aucune exception ; seule une trace `console.warn('[verification auto] …')`. Jamais l'inverse (une demande sans sponsor est impossible : la règle exige que le sponsor existe). **Anti-doublon** : si une demande est déjà ACTIVE (`en_attente`/`en_cours`), rien n'est écrit ; si la précédente est jugée, la suivante prend le numéro `_n+1` (même mécanique que §49.2). Limite connue (déjà dans §49) : la demande d'un collègue n'est pas lisible par l'équipe → l'écriture est refusée, donc ignorée silencieusement.

### Règles Firestore (modifiées, à republier)
Bloc `demandesVerification` : `controleur` et `executant` acceptés **à la création seulement**, facultatifs (la demande manuelle d'avant reste valide), textes de 1 à 128 caractères ; **un contrôleur humain ne peut pas être l'exécutant** (`controleur == 'assistant' || controleur != executant`). Champs figés ensuite (la réponse de l'assistante ne peut pas les modifier). ~4 expressions de plus ; aucun index.

### Interface
Aucun nouvel écran : le badge « En attente de l'assistante » apparaît tout seul dans le détail du sponsor ; le bouton manuel « Demander la vérification » reste (désactivé tant qu'une demande est active) et sert à **redemander après correction** (verdict « À corriger »). La demande manuelle porte aussi `controleur: 'assistant'` et `executant` = son auteur.

### Tests
Unit `verification.test.js` (+5 : éligibilité, document valide, ciblage vide/fiche, anti-doublon, contrôleur ≠ exécutant) ; règles `verification.test.mjs` (+3 : facultatifs, contrôleur = exécutant refusé, champs figés) ; e2e `ui-verification-auto.test.mjs` (4 : lancement employé → demande créée sans clic, panne simulée → sponsor quand même lancé + trace console sans alerte, anti-doublon + autre plateforme, sponsor ouvert admin).

## 51. Fusion de doublons clients non destructive et « Nouveau client » en ligne du studio (décisions D59, D60)
*(Numérotation vérifiée : dernier § existant = §50, dernière décision = D58.)*

### 51.1 Fusion de doublons (D59) — admin seul, AUCUNE suppression, réversible
- **Principe** : « Fusionner A dans B » = **archiver A** avec deux champs facultatifs `fusionneDans: idB` et `fusionneLe` (instant). Les opérations, encaissements, ventes, relances, réclamations de A gardent `clientId: A` : **rien n'est réécrit, aucun solde stocké ne change**. B affiche le solde et l'historique de A grâce au **résolveur d'alias** (`core/fusion-clients.js` : `construireAliases`, `resoudreClientId`, `sourcesDe`, `rattacher`). Les chaînes A→B→C sont suivies (≤ 10 sauts) ; un cycle, une auto-référence ou une chaîne trop longue ne crée **aucun** alias (rien ne disparaît).
- **Soldes** : les caches `soldeDzd` stockés ne bougent jamais (Réglages › Contrôle et « Réparer » restent exacts : ils lisent les clients bruts). Seul l'**affichage** additionne : `appliquerFusions(clients)` donne à la cible `soldeDzd = propre + Σ sources` (et `detteDepuis` = la plus ancienne dette parmi les soldes > 0, `null` si le cumul est ≤ 0), à la source `soldeDzd = 0` ; `soldesAvecFusion` / `replierSoldes` font de même sur un calcul brut. **Invariant testé** : la somme des soldes de tous les clients est identique à l'unité près avant / après fusion (dont toutes les combinaisons dette / avance / zéro) ; une source dont la cible n'est pas dans la liste lue garde son solde (rien ne se perd). La dette d'un client fusionné (archivé) compte donc bien dans « reste à encaisser » et « à relancer » au nom de la cible.
- **Où le résolveur est appliqué** : accueil (`chargerAccueil`), liste complète des clients (`chargerClients` : recherche, Dettes, listes déroulantes), `chargerClientsNonSoldes` (Dettes, « Qui me doit ? » : la cible à solde 0 est lue en plus), fiche de la cible (solde cumulé ; historique, sponsors, paiements, réclamations, relances et « Reçus et relevé » mêlent les flux de B et de ses sources par date via `fusionnerFlux` ; total encaissé cumulé), recherche par nom (`autresNoms` : l'ancien nom retrouve la cible). Fiche d'un client fusionné : bandeau « Client fusionné » + lien vers la fiche conservée + « Défusionner » (admin) ; « Réactiver » est remplacé par la défusion.
- **Détection** (`detecterDoublons`) : clients non archivés et non fusionnés ; même **nom normalisé** (sans accents, casse, espaces ni ponctuation) **ou** même **téléphone** (9 chiffres nationaux), liaison transitive ; cible suggérée = la fiche la plus ancienne (`createdAt`). Rien n'est décidé automatiquement.
- **Écran Clients › Doublons** (`ui/clients-doublons.js`, bouton « Doublons » réservé à l'admin, écran refusé à l'équipe) : un groupe par doublon probable, choix de la fiche à garder, bouton ≥ 48 px « Fusionner « A » dans « B » » + confirmation qui annonce les soldes avant / après ; section « Fusions faites » (défusionner). Écritures : `metier.fusionnerClients(A, B)` / `metier.defusionnerClient(A)` — transaction sur A seul, validation `validerFusion` (identique, A déjà fusionné, B déjà fusionné, cycle), **trace dans le journal** (`client.fusionner`, `client.defusionner`).
- **Défusion** : `archive: false`, `fusionneDans: null`, `fusionneLe: null` ; l'état revient exactement à celui d'avant (testé), rien à recalculer.
- **Règles Firestore (modifiées, à republier)** : champs `fusionneDans` / `fusionneLe` facultatifs validés dans `clientExtrasValides` ; **chemin d'update léger ADMIN SEUL** (`changes().hasOnly(['archive','fusionneDans','fusionneLe','updatedAt','updatedBy'])`, cible ≠ soi, `fusionneLe` obligatoire avec un alias, alias retiré = date retirée) ; l'équipe ne peut **ni poser ni retirer** l'alias (chemin « fiche » et chemin complet l'interdisent) et la création d'un client avec alias est refusée ; suppression inchangée. Index : aucun (la requête `fusionneDans ==` est à un seul champ, automatique).
- **Limites connues** : (1) la liste paginée « Tous » de Clients affiche le solde **propre** de la cible (le cumul est visible dans la fiche, Dettes, l'accueil) ; (2) les 3 chiffres de la fiche (total dépensé, nombre de sponsors, réclamations) ne comptent que la cible ; (3) les lignes d'un sponsor ouvert d'un client fusionné restent dans son solde cumulé mais pas dans l'historique de la cible ; (4) les alertes calculées côté `data/alertes.js` lisent les clients bruts ; (5) un nouvel encaissement / sponsoring se saisit sur la fiche conservée (B), jamais sur A.

### 51.2 « Nouveau client » en ligne dans les formulaires du studio (D60)
Dans le formulaire de **rendez-vous** et de **shooting** (Clients › Studio) : bouton « Nouveau client » (≥ 48 px, placé AU-DESSUS du champ « Client » pour ne pas être déplacé par la liste déroulante) qui ouvre nom + téléphone sans quitter le formulaire ; « Créer et choisir » appelle la création de client existante (`metier.creerClient`, `studio: true`, mêmes validations, mêmes règles), ajoute le client à la liste, le **choisit** dans le champ et pré-remplit le téléphone du formulaire s'il est vide. Entrée dans un champ = créer (sans envoyer le formulaire). Annuler n'écrit rien. Composant `ui/client-inline.js` (+ `champClient.ajouter`). Aucune règle ni index touchés.

### Tests
Unit `fusion-clients.test.js` (17 : alias, cycles, chaînes, soldes avant / après dont l'exhaustif des signes, défusion exacte, dettes / relances via la cible, recherche, détection, validation, flux fusionnés) ; règles `fusion-clients.test.mjs` (6) ; e2e `ui-fusion-clients.test.mjs` (6 : accès équipe, détection + fusion sans rien réécrire + fiche / dettes / défusion, groupe téléphone + « Fusions faites », RDV et shooting avec « Nouveau client », arabe).

## 52. Compteurs d'activité légers, tableau de bord du dirigeant, relais PC de vérification (décision D62)

### 52.1 Compteurs d'activité
- `activiteJour/{uid}_{AAAA-MM-JJ}` : `{uid, jour, premiereLe, derniereLe (horodatages serveur), actifMin, saisies}`. **Aucun nom, aucune page, aucune frappe.** Rôle `equipe` seulement (ni admin ni assistante). Modules `core/activite.js`, `data/activite.js`.
- Temps actif = intervalles ≤ 5 min entre deux clics / touches ; écriture au premier geste puis au plus toutes les 5 min (le reste est perdu si l'onglet se ferme). « Saisies » = actions écrites au journal (hors génération / clôture automatiques des sponsors ouverts) ; les écritures non journalisées (relances, comptages, vérifications) ne comptent pas.
- Règles : l'employé crée / augmente seulement ses compteurs du jour (pas ≤ 6 min et ≤ 200 saisies, jamais à la baisse) ; lecture soi (get), admin, assistante ; jamais de suppression. ⚠ Ce sont des compteurs **indicatifs** envoyés par le navigateur, pas une pointeuse.

### 52.2 Tableau de bord du dirigeant (`#/tableau`, admin, bouton sur l'accueil)
Lecture seule : sponsors à contrôler (écart de l'assistante, demande sans réponse depuis 2 h, sponsor lancé non vérifié), dossiers en retard (« problème », en attente depuis plus de 24 h), clôture de caisse du jour + écarts sur 7 jours, activité de l'équipe du jour. `core/tableau-dirigeant.js`.

### 52.3 Relais PC
`outils/relais-assistant/` (voir son README) : répond aux demandes du §49.2 depuis le PC du dirigeant (compte assistant, `claude -p`, outils Meta / TikTok en lecture seule). Aucune donnée lisible → aucun verdict. Il ne compte pas comme écart un âge « sans limite » ni l'absence de placements cochés. Une demande confiée à un contrôleur humain (`controleur`, D58) n'est pas prise.

## 53. Remboursements et paiements par l'équipe (décision D61)
*(Numérotation : §44 / D51 = « Rendre l'avance » réservé à l'admin ; ce § en étend les droits à l'équipe. D61 est réservé à cette décision ; D58-D60 et D62 sont pris par §50-§52.)* Décision du dirigeant : un employé peut **rendre l'avance d'un client** (et donc payer de SA caisse), avec un **motif obligatoire**, l'admin étant **prévenu à chaque fois**. Le modèle d'argent du §44 ne change pas (écriture append-only, la caisse qui paie diminue, le solde du client remonte, id d'annulation `ann_<id>`).

### 53.1 Règles Firestore (bloc `remboursements/{id}`, texte seulement)
- **Lecture** : équipe (admin compris), assistante, et comptable en lecture seule (§54). Avant D61 : admin et assistante seulement.
- **Création d'un remboursement** (`type == 'remboursement'`) : **admin, ou équipe** avec `createdBy` = uid connecté (imposé par `metaCreation`), `source == 'app'`, champs exacts (`clientId`, `clientNom`, `type`, `date`, `caisse`, `montantDzd`, `motif`, `annuleId`, `source` + méta), **motif obligatoire ≤ 200 pour l'équipe** (facultatif pour l'admin), **`montantDzd` ≤ avance du client** (un seul `get` du client : `soldeDzd <= -montantDzd`), **caisse `liquide` ou `baridimob`**, **date ≥ `caisses.depuis`** (et dans un mois ouvert, §54 : `dateOuverte`).
- **Annulation** (`type == 'annulation'`, écriture inverse) : **admin seul**, id imposé `ann_<id du remboursement>` (une seule par remboursement), motif obligatoire, même client / caisse / montant que l'original (3 `get` ; budget d'expressions tenu).
- **`update` et `delete` : refusés pour tous** (inchangé).
- **Solde du client** : `clients/{id}.soldeDzd` reste mis à jour dans la **même transaction** que le remboursement par l'application ; **les règles ne le garantissent pas** (voir limites).

### 53.2 Écrans et calculs
- `src/ui/remboursement.js` : **« Rendre l'avance »** visible pour l'admin ET l'équipe, seulement si le client est en avance (solde < 0). Équipe : motif obligatoire (`motifRequis` dans `core/remboursements.js : validerRemboursement`), et **jamais le solde théorique des caisses** (comptage à l'aveugle, D55). **Annuler** reste réservé à l'admin.
- **Alerte admin automatique** `ctl_remboursement_equipe_<id du remboursement>` (`core/controle-interne.js : controlerRemboursement`, source `controle`, gravité « à vérifier », visibilité admin) : une alerte par remboursement saisi par un compte non admin (l'admin et les annulations ne donnent rien), avec employé, montant, caisse, date, motif. Jamais bloquant, rien n'est modifié.
- **Rapport de fin de service** (§ services, `core/services.js`) : champ facultatif `rendusClients` = `{ nb, totalDzd, liquideDzd, baridimobDzd }` calculé par `rendusParCompte(remboursements, { uid, jour })` (remboursements du jour saisis par ce compte, hors annulés) ; une ligne « rendus aux clients » apparaît dans Équipe › services seulement si `nb > 0`.

### 53.3 Bugs corrigés dans le même lot
- **Clôture de caisse (D55)** : un faux écart apparaissait quand une source d'argent (dont les remboursements, désormais lisibles par l'équipe) ne se lisait pas ; maintenant la lecture des caisses qui échoue **refuse le comptage** (`raison: 'lecture_caisses'`, message à l'écran) au lieu de comparer à un théorique faux.
- **Fiche client côté équipe** : les remboursements du client sont lus aussi pour l'équipe ; un échec de lecture **n'est plus avalé** (avertissement `rb.avert_lecture`, pas de reçu ni de relevé imprimé avec un solde faux).
- **Créances de fin de période** (`resultat.creancesFinPeriode`) : les remboursements postérieurs à la fin de période sont retirés comme les autres mouvements (remboursement +, annulation −).
- **« Mon encaissé » (Argent, employé)** : les remboursements que CE compte a payés sont **déduits** (totaux nets, lignes marquées « rendu », total rendu en détail) ; un échec de lecture est signalé, jamais masqué.
- **Clients fusionnés (D59)** : historique, relevé et reçus de la fiche principale reprennent aussi les remboursements des clients absorbés (`core/fusion-clients.js : ficheUnifiee`, rattachement en mémoire seulement). Studio : une lecture en retard d'une autre période est ignorée (plus d'affichage d'une mauvaise période).

### 53.4 Limites connues
- **« Rendre l'avance » sur une fiche fusionnée (corrigé)** : l'avance disponible est la somme des avances PROPRES de chaque client (principal + absorbés ; un absorbé débiteur ne compte pas, car le plafond des règles est par client). Le montant est réparti sur le principal d'abord puis sur les absorbés : un remboursement par client d'origine (ids `id`, `id_2`, …), chacun ≤ son avance, dans une seule transaction (`enregistrerRemboursementFusion`, `core/remboursements.js` `avanceFusionDzd`/`repartirAvance`) ; chaque absorbé est relu et sa chaîne `fusionneDans` doit mener au principal ; 20 sources au plus. Limite : un absorbé débiteur ne réduit pas l'avance proposée. Aucune règle modifiée.
- **L'alerte admin est créée à l'ouverture des Alertes** (le contrôle interne de l'admin tourne à ce moment-là), pas à l'instant du remboursement : un remboursement n'est signalé qu'à la prochaine ouverture.
- **Le solde du client est garanti par l'application, pas par les règles** : une écriture directe hors application pourrait créer un remboursement ≤ avance sans mettre `soldeDzd` à jour ; les règles n'imposent que le plafond contre le solde en cache.
- Aucun index ajouté ; `firestore.rules` modifié (à republier).

### 53.5 Tests
Unit `remboursements.test.js` (motif requis pour l'équipe, `rendusParCompte`), `controle-interne.test.js`, `mon-encaisse.test.js`, `fusion-clients.test.js` ; règles `remboursements.test.mjs` (équipe crée avec motif, sans motif / plafond / caisse / `createdBy` refusés, annulation admin seule, update / delete refusés, lecture équipe + assistante) ; e2e `ui-remboursement-equipe.test.mjs` (parcours employé, alerte admin, rapport, Mon encaissé net, clients fusionnés), `ui-remboursement.test.mjs`, `ui-objectifs-semaine.test.mjs`.

## 54. Clôture mensuelle figée et rôle « comptable » en lecture seule (lot 4, décision D63)
*(Numérotation : D63 = décision de ce § ; D64 = §55 ; D65 = §56. Note d'intégration d'origine `docs/integration-lot4.md`, supprimée de l'arbre mais présente dans l'historique git, commit `59d1b82`.)* Le dirigeant peut **figer un mois terminé** (totaux inscrits, mois verrouillé) ; une erreur dans un mois clos se corrige par une **écriture inverse**, jamais en modifiant. Un nouveau rôle **`comptable`** lit les totaux figés et les écritures du mois, sans rien pouvoir écrire.

### 54.1 Données
- `cloturesMois/{AAAA-MM}` : totaux **sans paie ni soldes** (`caDzd`, `coutPubDzd`, `margeBruteDzd`, `encaisseDzd`, `depensesHorsPaieDzd`, `achatsUsdDzd`, `achatsUsdCents`, `rembourseDzd`, `annuleRembourseDzd`, `rembourseNetDzd`, `creancesDzd`, 5 compteurs `nb…`, `ouvertDepuis`, `mois`, méta). Lecture : admin, assistante, **comptable**.
- `cloturesMoisPrive/{AAAA-MM}` : partie du dirigeant (`paieDzd`, `depensesDzd`, `resultatDzd`, soldes des caisses liquide / BaridiMob / USDT). Lecture : admin et assistante seulement.
- `settings/general.verrouCompta` = **premier jour encore ouvert** (`AAAA-MM-01`).
- Les trois sont écrits **dans le même lot atomique** (règles : `existsAfter` / `getAfter`), **jamais modifiés ni supprimés**, et le verrou ne recule jamais. Les mois sont **terminés et consécutifs** (le mois clos est celui de la veille du verrou ; une seule clôture par mois). Les totaux sont **calculés par l'application de l'admin** : les règles vérifient la forme (champs exacts, entiers bornés), le verrou et l'enchaînement, pas les sommes.

### 54.2 Effets d'un mois clos
- Plus de **création, modification ni suppression** d'un encaissement, d'une vente, d'une dépense, d'un achat $, d'un mouvement de caisse, d'un remboursement (**import compris**) dont la date est dans un mois clos (`moisOuvert` / `dateOuverte` / `figeable` dans `firestore.rules`) ; un sponsoring exécuté dans le mois clos : montant, dates, client et « problème » bloqués.
- **Correction** (admin) : **écriture inverse** — mêmes champs, montants opposés, **datée d'un mois ouvert**, **motif obligatoire** (note ≤ 300), id imposé `inv_<id>` (`inv_op_<id>` pour un sponsoring exécuté, qui devient une vente négative), **une seule fois**, figée (pas d'inverse d'un inverse) : `core/cloture-mois.js : contrepassation`. Remboursement : l'annulation du §53 existante ; mouvement de caisse : le mouvement opposé.
- `core/ledger.js` : un montant négatif n'est compté que s'il porte `inverseDe`. `core/sponsors-ouverts.js : recapCloture({verrou})` : le récapitulatif d'un sponsor ouvert dont la fin tombe dans un mois clos est daté d'aujourd'hui (rien n'est perdu).

### 54.3 Écrans et rôle
- **Clôture** (admin, route `#/cloture`, bouton « Clôture du mois » sur Argent) : `src/ui/cloture-mois.js` (aperçu des totaux du mois à clôturer — le précédent la première fois, puis celui qui suit le verrou ; jamais le mois en cours —, confirmation, liste des mois clos, écriture inverse) ; `src/data/cloture-mois.js`, noyau pur `src/core/cloture-mois.js` (`moisACloturer`, `totauxMois`, `depuisEcriture`, `contrepassation`). Textes `fr/ar.compta.js`.
- **Rôle `comptable`** (`ROLES_COMPTES`, `ROLES_SANS_MEMBRE` dans `core/constants.js` : jamais de fiche membre) : écran unique `src/ui/comptable.js` (`afficherComptable`, route de rôle dans `ui/app.js`, ni réglages ni CRM), **lecture seule** de `cloturesMois`, encaissements, ventes, dépenses **hors paie** (règle sur `categorie`), achats $, mouvements de caisse, remboursements. **Aucune écriture, pas même sa langue.** Rien sur la paie, les salaires, l'équipe, les clients, les réglages, ni le détail des sponsorings (`operations` porte le suivi des employés : il n'a que le total figé). Compte créé dans Réglages › Utilisateurs (rôle « Comptable »).

### 54.4 Limites et mise en ligne
- La **première clôture** porte sur le mois précédent et verrouille aussi **tout ce qui est plus ancien** (sans totaux figés).
- Un sponsoring **non exécuté** et les lignes de sponsors ouverts d'un mois clos restent modifiables (ils touchent les dettes actuelles, pas les totaux figés).
- `firestore.rules` modifié (⚠ à republier) et `firestore.indexes.json` : index `depenses (categorie, date)` — **publier les index AVANT** d'utiliser le compte comptable.

### 54.5 Tests
Unit `cloture-mois.test.js` (mois à clôturer, `depuisEcriture`, totaux dont remboursements, écritures inverses et caisses, récapitulatif de sponsor ouvert) ; règles `cloture-comptable.test.mjs` (clôture atomique et consécutive, verrou jamais reculé, mois clos en lecture, inverses, comptable en lecture seule) ; e2e `ui-cloture-comptable.test.mjs` (admin clôture puis annule un encaissement par écriture inverse ; comptable : totaux et écritures hors paie, aucun bouton d'écriture).

## 55. Journal des modifications : qui a changé quoi (lot 5, décision D64)
*(Numérotation : D64 = décision de ce §.)* La collection existante `journal` (traces, ajout seul) consigne désormais **les montants et les statuts modifiés** : qui, quand, quel document, valeur avant → après. Lecture seule dans **Réglages › Données › Journal des modifications** (admin).

### 55.1 Données et règles
- `journal/{id}` (id `jrn_…`) : `ts`, `uid`, `action` (`valeurs`), `col`, `refId`, `details` (`op` : creation / modification / suppression, `nom` ≤ 80 si connu) et **`changements`** : liste de `{champ, avant, apres}`, **au plus 30** (`MAX_CHANGEMENTS`, même borne dans les règles ; 7 champs au plus par entrée, les règles en admettent 8).
- **Règles** (bloc `journal`, marqué LOT 5) : lecture admin et assistante ; **création par tout compte équipe** (auteur = soi, `ts` valide, `action` ≤ 60, `changements` liste ≤ 30) ; **ni modification ni suppression, pour personne**. Aucun index.
- **Ce qui est consigné** (`core/journal-modifs.js : natureDe`) : champs dont le nom ressemble à un **montant** (`…Dzd`, `…Usd`, `…Cents`, `montant`, `solde`, `prix`, `taux`, `budget`, `total`, `salaire`, `prime`, `seuil`, `objectif`, `reste`, `net`, `ecart`) ou à un **statut** (`statut…`, `actif`, `archive`, `justifiee`, `ecartTraite`, `role`). Horodatages ignorés ; un booléen n'est pas un montant (`stockUsd`) mais reste un statut ; à la création ou suppression les zéros, « faux » et valeurs nulles ne sont pas du bruit ; descend dans les objets et listes (réglages, paliers). Jamais consignés : `journal`, `auditAssistant`, `compteursAssistant`.

### 55.2 Branchement
- `src/data/journal-modifs.js` : `transactionSuivie(corps, options)` (même transaction, **observée** : relève l'avant lu et l'après écrit de chaque document, notes remises à zéro à chaque rejeu) et `ecritureSuivie(col, id, patch, ecriture, { creation })` (écriture directe ; l'avant n'est lu, avec un délai de 2 s, que si le patch touche un montant ou un statut). Utilisés par `data/metier.js`, `repo.js`, `reglages.js`, `studio.js`, `propositions.js`, `comptages-caisse.js`.
- **Jamais bloquant** : l'écriture métier passe D'ABORD, le journal est écrit ensuite à part ; un échec, un refus ou un hors ligne est ignoré (attente maximale `DELAI_MS` = 4 s). Une mise à jour sans lecture préalable marque l'avant « inconnu » (jamais inventé).

### 55.3 Écran
`src/ui/journal-modifs.js` (`ecranJournal`, sous-écran de Réglages, admin) : période (30 derniers jours par défaut, filtre `ts` en requête), auteur, type de document (une vingtaine de collections), nature (montant / statut) et recherche texte filtrés en mémoire ; lecture par lots de 200 + « Voir plus anciens » ; chaque entrée = type · nom, date, heure, auteur, opération et lignes « champ : avant → après » (montants formatés DA / $ isolés pour le RTL). `textContent` partout, textes fr + ar (`journal.*`).

### 55.4 Limites
- Seuls les chemins passés par `transactionSuivie` / `ecritureSuivie` sont suivis ; une écriture directe ailleurs ne l'est pas. Le journal est **best effort** : en cas d'échec, une modification peut ne pas être consignée (volontaire : il ne bloque jamais l'enregistrement).
- La valeur « avant » peut être « inconnue » (mise à jour sans lecture).
- `firestore.rules` modifié (⚠ à republier).

### 55.5 Tests
Unit `journal-modifs.test.js` (12 : filtres montant / statut, création et suppression, zéros, oui/non, objets et listes, borne, relevé sans altérer les écritures, avant inconnu, écriture refusée ou muette, filtres de l'écran) ; règles `journal-modifs.test.mjs` (création par l'équipe en son nom, 30 changements au plus, ni modification ni suppression, lecture admin oui / équipe non) ; e2e `journal-modifs.test.mjs` (création et modification tracées, réglages et charges fixes, journal refusé sans effet sur l'enregistrement, liste et filtres admin, réservé à l'admin).

## 56. Contrôle de 100 % des sponsors lancés (lot 7, décision D65)
*(Numérotation : D65 = décision de ce §. Note d'origine `docs/integration-lot7.md`, supprimée de l'arbre, présente dans l'historique git. S'appuie sur §49 (D56-D57) et §50 (D58).)* Chaque sponsor lancé crée déjà une entrée de contrôle (§50) ; le lot 7 y ajoute un **contrôleur désigné différent de l'exécutant**, **5 points** à vérifier un par un, et un cycle **anomalie → correction → revérification**.

### 56.1 Données (sur `demandesVerification`, D57)
- Deux champs : **`controleur`** (`'assistant'` ou l'uid d'un compte admin / équipe actif) et **`executant`** (uid de celui qui a lancé). Une demande **sans `controleur`** garde exactement le comportement D57 (aucune action du lot 7).
- **Sept états** : `en_attente`, `en_cours` (prise en charge, `priseEnChargeLe`), `verifie` (final), `ecart`, `correction_demandee` (`consigne` ≤ 500, `correctionDemandeeLe`), `a_reverifier` (`corrigeLe`), `valide_apres_correction` (final). Verdict : `criteres` (5 points : **statut, budget, dates [= durée], ciblage, plateforme**, chacun `ok` booléen), `verdict` (`ok` / `a_corriger`), `note` ≤ 500, `verifieLe`, `verifiePar`. Une anomalie exige les 5 points et une note.
- **Contrôleur à la création** : `controleurPourCreation` (premier contrôleur du jour ≠ exécutant) ; en attendant le planning (`core/planning.js`, pas encore sur la branche principale), **toujours `'assistant'`** : la création automatique pose `controleur: 'assistant'`, `executant: uid`.

### 56.2 Règles (`ctlCriteres`, `ctlVerdict`, `ctlMaj` dans `firestore.rules`)
- Le contrôleur **n'est jamais l'exécutant ni le demandeur**, même désigné. Contrôleur `'assistant'` : seul le rôle assistant juge ; contrôleur humain : seul ce compte (admin ou équipe actif).
- Transitions permises : prendre / abandonner (`en_attente` ⇄ `en_cours`), **juger** (de `en_attente`, `en_cours`, `a_reverifier` : verdict cohérent avec les 5 points, `valide_apres_correction` si on revérifie), **demander la correction** (de `ecart`, consigne obligatoire), **signaler corrigé** (par l'exécutant ou le demandeur, `correction_demandee` → `a_reverifier`), **réaffecter** (admin seul, jamais à l'exécutant ni au demandeur, jamais après un état final, compte cible actif admin / équipe). Aucun saut d'état, champs figés, aucune suppression.
- **Lecture** : admin, assistante, demandeur, et **contrôleur désigné** (un autre collègue ne lit pas). L'assistante garde aussi sa réponse D57 à 3 critères sur les entrées qui lui sont confiées ; les 5 points sont acceptés.

### 56.3 Noyau et écran
- `src/core/controle-sponsor.js` (miroir pur des règles : `ETATS`, `POINTS`, `actionsPossibles`, `preparerAction`, `controleurPourCreation`) ; `core/verification.js` : « correction demandée » et « à revérifier » comptent comme actifs (bloquent une nouvelle demande), « validé après correction » est jugé, badges, détail, alerte ; `src/data/controle-sponsors.js` (admin : les plus récentes ; équipe : celles qu'elle contrôle ou qu'elle a demandées).
- **Écran « Contrôle des sponsors »** (`#/controle`, `src/ui/controle-sponsors.js`, bouton sur l'accueil ; textes `fr/ar.controle.js`) : à contrôler, à corriger, suivi ; chaque point se répond un par un (« Conforme » / « Faux », **rien de coché d'avance**, valeur attendue affichée : budget CRM, dates, ciblage, plateforme) ; note obligatoire en cas d'écart ; l'exécutant voit la consigne et signale « corrigé ». Aide intégrée : 5 visites et 9 questions fr/ar (`tuto.js`, `{fr,ar}.tuto.js`, `{fr,ar}.faq.js`).

### 56.4 Limites
- Les règles imposent **contrôleur ≠ exécutant**, pas « le contrôleur de la semaine » (calculé par l'application, planning à venir). Tant que le planning n'est pas là, le contrôleur humain est à réaffecter par l'admin ; par défaut l'assistante contrôle.
- `firestore.rules` modifié (⚠ à republier) ; aucun index.

### 56.5 Tests
Unit `controle-sponsor.test.js` (9 : états et 5 points, contrôleur à la création, parcours conforme, anomalie → correction → revérification, jamais l'exécutant, entrée de l'assistante, D57 inchangé, états actifs) ; règles `controle-sponsor.test.mjs` (7 : parcours complet par un collègue, 5 points de l'assistante et réponse D57, exécutant jamais contrôleur, refus de verdict incohérent / note absente / champ figé / saut d'état / compte désactivé, demande sans contrôleur, réaffectation, lecture) ; e2e `ui-controle-sponsors.test.mjs` (contrôleur trouve une anomalie puis demande la correction, l'exécutant ne peut pas juger, correction signalée puis validée).

## 57. Prolonger et mettre en pause un sponsor à date fixe (lot 11, décision D66)

- **Prolongation = paiement.** Tous les employés. C'est une LIGNE `operations/pro_{origine}_{…}` (saisie par le formulaire habituel : offre ou personnalisée, paiement ou dette), reconnue à son identifiant ; aucun nouveau champ à la création (le budget d'expressions de la règle de création est épuisé).
- **Même sponsor** : l'origine porte un seul champ `suite` = `{jours, dzd, usd, derniere, pause, pauseLe, pausePar}`, écrit dans le même lot que la ligne. La fin recule, le lien de suivi est le même (durée et budget cumulés) ; la ligne n'apparaît ni comme campagne, ni au renouvellement, ni au suivi client.
- **Pause** : `suite.pause` seulement ; ni la date de fin ni le prix ne changent. La page de suivi client affiche « En pause » (republiée dès la pause ou la reprise).
- **Règles** : l'équipe ne change `suite` que par la pause ou par un cumul égal à la ligne créée (jours, prix, budget, même client) ; elle n'annule pas une ligne `pro_` ; l'admin corrige ou supprime (le cumul suit ; un sponsor prolongé ne se supprime qu'après ses prolongations). Une ligne `pro_` écrite sans cumul (hors application) reste facturée mais n'apparaît pas comme campagne.
- **Limites** : sponsors ouverts non concernés (ils ont arrêter / reprendre) ; une prolongation compte comme un sponsor de plus dans les statistiques de la fiche.

## 58. Gamification : « Bravooo <prénom> ! », effets, sons et badges

Demande du dirigeant. Aucun calcul modifié. Une seule règle ajoutée : la collection `badges` (décision du chef de projet, pour que les badges suivent le compte).

- Déclencheurs (accueil) : tâche marquée « Fait » (fin de journée), relance ou issue notée depuis « Mon tableau du jour », lancer / vérifier / clôturer depuis « À faire » ; **journée bouclée** (toutes les tâches « Fait », ou tableau vidé après y avoir travaillé) ; **objectif de la semaine** atteint (calculé avec ce que l'accueil lit déjà).
- Hors de l'accueil aussi (même carte discrète, `feter` après l'écriture réussie) : sponsoring créé, encaissement et vente, dépense de sponsor ouvert confirmée, client créé, relance, vérification, service envoyé, réclamation ou problème résolu, ligne de fiche du jour, rendez-vous / shooting avancé, clôture de caisse, paiement pub, propositions validées. Ni réglages, ni annulations, ni suppressions.
- « Tester les sons » : `#/sons` (`ui/sons.js`), lien dans « Mes badges ».
- Logique pure : `core/fete.js`. Affichage : `ui/fete.js` + `ui/fete-effets.js`, `ui/fete-sons.js` (Web Audio, aucun fichier son), `ui/fete-badges.js` (SVG), `assets/fete.css`.
- Une tâche n'est fêtée qu'une fois par jour. Rien ne bloque la saisie ; fermeture seule, par bouton ou Échap ; bouton couper le son ; `prefers-reduced-motion` : carte fixe.
- **Confidentialité** : aucun score, courbe, classement ni montant. « Mes badges » ne montre que les badges du compte, gardés sur l'appareil (`localStorage`) et **au compte** (`badges/{uid}` : lu et écrit par son seul titulaire, pas même par l'admin ni l'assistante ; ni retrait ni suppression). Coût : une lecture par jour et par appareil, une écriture par nouveau badge. ⚠ Hors sauvegarde (l'admin ne peut pas la lire) ; vidée par la remise à zéro, puis recréée depuis les appareils qui les ont encore.

## 59. Détecteur d'anomalies : les erreurs de l'application remontent à l'admin

Demande du dirigeant : pouvoir repérer les bugs sans attendre qu'un employé les signale.

- **Écoute** (`src/data/anomalies.js`, lancée au démarrage de `ui/app.js`, jamais bloquante) : `window.error` et `unhandledrejection`. Chaque erreur devient au plus UN document `anomalies/{AAAA-MM-JJ_empreinte}` (la même erreur, le même jour, ne s'écrit qu'une fois, tous appareils confondus ; création seule, jamais de modification ni de suppression).
- **Données écrites** : type (`js` ou `promesse`), message (≤ 200), nom du fichier et ligne, pile réduite (≤ 600, sans dossier ni adresse), écran (`clients`, jamais un identifiant ni un lien secret), navigateur et système en clair, rôle, uid, heure du serveur. **Aucune donnée personnelle** : e-mails, numéros, longues suites de chiffres et identifiants sont remplacés (`[mail]`, `[n]`, `[id]`) avant l'envoi (`src/core/anomalies.js`, pur, testé).
- **Gratuit (Spark)** : 5 envois au plus par session d'un appareil, aucun service extérieur, aucune clé, aucune fonction serveur. Les erreurs de bruit connu (ResizeObserver, « Script error. », extensions du navigateur) sont ignorées.
- **Qui écrit, qui lit** : écrivent l'admin et l'équipe ; lisent l'admin et l'assistante (règles `anomalies`, ⚠ à republier). Comptable et assistante n'écrivent pas.
- **Où le voir** : Alertes › Supervision, bloc « Anomalies détectées » (compteur 24 h / 7 jours, liste en pages numérotées, la plus récente d'abord). Si la lecture échoue, le bloc le dit et le reste de l'écran fonctionne.
- **Sauvegarde et remise à zéro** : `anomalies` est dans la sauvegarde complète et dans la liste vidée par la remise à zéro du CRM de test.
- **Limites** : une erreur qui empêche l'application de démarrer avant la connexion n'est envoyée qu'une fois la session ouverte (au plus 5 en attente) ; un téléphone hors ligne ne remonte rien ; une erreur dont le message change à chaque fois compte comme plusieurs.
- **Tests** : unit `anomalies.test.js` (9), règles `anomalies.test.mjs` (3), e2e `ui-anomalies.test.mjs` (3 : vraie erreur sur le navigateur d'un employé, absence de doublon, bruit ignoré, écran admin à 390 px, état vide).

## 60. Paie pro : salaire déclaré, fiche de paie A4, « Mon salaire, ma prime »

- **Salaire déclaré (admin, Équipe › RH › dossier)** : champs facultatifs `matricule`, `numSs`, `declare` (salarié déclaré CNAS), `brutDzd`, `cnasDzd`, `irgDzd`, `netDeclareDzd` (entiers ≥ 0). La CNAS (9 % du brut) est seulement **proposée** et modifiable ; l'IRG est saisi ; **le net n'est jamais recalculé** : une alerte signale seulement brut − CNAS − IRG ≠ net (`core/paie-pro.js`, `controleSalaireDeclare`). Règles `dossiersRh` : champs ajoutés à la liste blanche (⚠ à republier).
- **Fiche de paie A4 professionnelle (Équipe › Paie › Bulletin, admin)** : blocs Employeur (raison sociale, adresse, RC, NIF, NIS, article d'imposition, n° employeur CNAS — Réglages › Informations légales, champ `entreprise.cnas`), Salarié (nom, poste, matricule, n° sécu, contrat, date d'entrée), Salaire déclaré (brut, CNAS, IRG, net, charges patronales **estimées** à 26 % du brut, indicatif), Congés de l'année, net en lettres, signatures. Seuls les champs remplis s'impriment. Sans dossier déclaré, rien n'est inventé.
- **Mon salaire, ma prime (accueil de l'employé)** : collection `paieEmploye/{employeId}` {employeId, mois, netDzd, primeDzd, primeMinDzd, primeMaxDzd, publieLe, publiePar}, écrite par l'**admin seul** (bouton « Publier aux employés », écran Paie). Un employé ne lit **que son propre document** (compte actif, rôle équipe, `users/{uid}.membre == employeId`) : jamais celui d'un autre, jamais en liste ; l'assistante lit (lecture seule), comme `contratsPaie`. Jauge du minimum au maximum de la prime et emoji de plus en plus souriant (5 niveaux), sans classement ni score.
- **Limite — pas de serveur** : la prime affichée à l'employé est celle de la **dernière publication** par l'admin ; elle ne se met pas à jour toute seule (pas de Cloud Functions, offre gratuite). L'admin republie après avoir validé les primes du mois.
- **Sauvegarde et remise à zéro** : `paieEmploye` est dans la sauvegarde complète et la liste vidée par la remise à zéro du CRM de test.
- **Tests** : unit `paie-pro.test.js`, règles `paie-employe.test.mjs` (3) + `rh.test.mjs` (champs RH), e2e `ui-paie-pro.test.mjs` (3).
- **Cachet de l'entreprise** : collection `cachets/entreprise` {image (data URL png/jpeg/webp ≤ 200 000 caractères), majLe, majPar}, **lue, écrite et retirée par l'admin seul** (règles testées : `cachets.test.mjs`). Importé dans Réglages › Infos légales (photo réduite à 400 px dans le navigateur), jamais dans le dépôt public. Imprimé à côté de la signature de la direction sur la fiche de paie, le reçu de salaire et le bon de paiement.
- **Bon de paiement A4 (admin)** : numéro `BP-AAAAMMJJ-XXXX` (dérivé du paiement), date, bénéficiaire (employé, sinon libellé), montant en chiffres et en lettres, motif, mode (caisse), période, signatures, cachet. Bouton « Bon de paiement » sur le reçu de salaire et sur chaque ligne de Argent › Frais (tout paiement sortant).
