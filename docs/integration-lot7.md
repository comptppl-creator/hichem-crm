# Intégration du lot 7 — contrôle de 100 % des sponsors lancés (branche `claude/lot7-controle`)

Le contrôle porte sur les `demandesVerification` (D57) qui ont `controleur` ('assistant' ou uid) et `executant` (uid).
Ces deux champs et la création automatique sont du lot « création auto » ; sans `controleur`, rien ne change.

## Propre au lot
`src/core/controle-sponsor.js`, `tests/unit/controle-sponsor.test.js`, `tests/rules/controle-sponsor.test.mjs`, `src/data/controle-sponsors.js`,
`src/ui/controle-sponsors.js`, `tests/e2e/ui-controle-sponsors.test.mjs`.

## Ajouts dans des fichiers partagés
- Écran `#/controle` : route dans `ui/app.js`, bouton dans `ui/aujourdhui.js`, textes `fr/ar.controle.js` (`i18n/index.js`, `i18n.test.js`).
- `firestore.rules` (à republier) : fonctions `ctlCriteres`, `ctlVerdict`, `ctlMaj` ; mise à jour = `verMaj` (sans `controleur`)
  ou `ctlMaj` ; lecture aussi par le contrôleur désigné ; `valide_apres_correction` compte comme verdict rendu.

## Reste à faire après la publication du lot « création auto »
- `verCreation` accepte `executant` et `controleur` (≠ exécutant) ; `controleur` = `controleurPourCreation`, contrôleurs du jour lus
  avec `posteDe` (`core/planning.js`).
- `core/verification.js` : les états `correction_demandee` et `a_reverifier` sont actifs ; badges et alertes des 7 états.

## Limite
Les règles imposent contrôleur ≠ exécutant, pas « le contrôleur de la semaine » (calculé par l'application).
L'assistante doit écrire les 5 points (statut, budget, dates, ciblage, plateforme) sur les demandes qui ont `controleur`.
