# Restaurer le planning, les problèmes, les rapports, les passations et les fiches

La sauvegarde (Réglages › Sauvegarde) contient ces six collections. L'écran « Importer mes anciennes données » les
recrée désormais à partir d'un fichier de ce CRM : elles sont comptées à l'aperçu, et le rapport signale ce qui est refusé.

- Fonction : `restaurerLots(fichierJSON)` dans `src/data/restauration-lots.js` (admin seulement).
- Un document déjà présent n'est **jamais écrasé** : on peut relancer sans risque.
- `majLe` (et `majPar` pour le planning) sont réécrits au moment de la restauration ; le reste est identique.
- Retour : `{ecrits, presents, refuses:["collection/id"]}`. `refuses` doit être vide.

## Tests

`tests/unit/restauration-lots.test.js`, `tests/rules/lots-9-10-planning.test.mjs` (bloc « restauration ») et
`tests/e2e/ui-lots-9-10-planning.test.mjs` (effacement puis restauration, par la fonction et par l'écran) et
`tests/e2e/data-restauration.test.mjs` (sauvegarde puis import sur base vide, comparés document par document).
