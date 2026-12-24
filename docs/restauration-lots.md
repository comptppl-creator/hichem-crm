# Restaurer le planning, les problèmes, les rapports, les passations et les fiches

La sauvegarde (Réglages › Sauvegarde) contient ces six collections. Leur restauration est prête et testée, mais **pas
encore branchée à l'écran d'import** (`src/import` n'est pas modifiable avant le 27/12).

- Fonction : `restaurerLots(fichierJSON)` dans `src/data/restauration-lots.js` (admin seulement).
- Un document déjà présent n'est **jamais écrasé** : on peut relancer sans risque.
- `majLe` (et `majPar` pour le planning) sont réécrits au moment de la restauration ; le reste est identique.
- Retour : `{ecrits, presents, refuses:["collection/id"]}`. `refuses` doit être vide.

## Branchement après le 27/12

Dans le parcours « Importer mes anciennes données », après l'écriture des autres collections d'un fichier
`hichem-crm` : appeler `restaurerLots(json)`, afficher `ecrits` / `refuses`, et retirer ces six noms de la liste
« non repris ». Aucun changement de règles à prévoir.

## Tests

`tests/unit/restauration-lots.test.js`, `tests/rules/lots-9-10-planning.test.mjs` (bloc « restauration ») et
`tests/e2e/ui-lots-9-10-planning.test.mjs` (effacement puis restauration sur émulateur).
