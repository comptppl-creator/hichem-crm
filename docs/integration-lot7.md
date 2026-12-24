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

## Fait après la publication du lot « création auto » (main 0133c80 fusionné)
- `core/verification.js` : correction demandée / à revérifier = actifs ; validé après correction = jugé ; badges, détail, alerte.
- L'assistante garde sa réponse D57 (3 critères) sur les entrées confiées à 'assistant' ; les 5 points sont aussi acceptés.

## Reste à faire quand le planning sera sur main
- Choisir un contrôleur humain à la création (`controleurPourCreation` avec `posteDe`, `core/planning.js`). En attendant :
  toujours 'assistant'.

## Limite
Les règles imposent contrôleur ≠ exécutant, pas « le contrôleur de la semaine » (calculé par l'application).

## Aide intégrée (24/12)
Ajouts à la fin de `src/core/tuto.js` (5 visites), `src/i18n/{fr,ar}.tuto.js`, `{fr,ar}.faq.js` (9 questions) et 1 test dans `tests/e2e/ui-tuto.test.mjs`. Aucune règle modifiée.
