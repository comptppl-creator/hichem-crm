# Lot 3 : sauvegarde complète et restauration — à intégrer

## Fichiers communs touchés
- `src/data/sdk.js` : 2 exports ajoutés (`getDocsFromServer`, `getDocFromServer`), marqués « lot 3 ».
- `src/i18n/fr.reglages.js`, `ar.reglages.js` : bloc « LOT 3 » (noms de collections) et clé `reglages.sauvegarde.restaurer` modifiée.
- `.gitignore` : fichiers de sauvegarde et de clé ignorés.
- `firestore.rules`, `src/i18n/index.js`, routes, `src/import` : **aucun changement**.

## Nouveautés
`src/core/sauvegarde.js`, `src/data/sauvegarde.js` (réécrit), `tools/restaurer-sauvegarde.mjs`,
`docs/sauvegarde-restauration.md` (notice), 3 fichiers de tests.

## À savoir
- Toute nouvelle collection dans `firestore.rules` doit être ajoutée à `COLLECTIONS_SAUVEGARDE` (un test échoue sinon).
  Si l'admin ne peut pas la lister, la lire par identifiant dans `src/data/sauvegarde.js`.
- `docs/ARCHITECTURE.md` §8.9 est périmé (non modifié par ce lot).
- Ajout demandé ensuite : la remise à zéro (`.github/workflows/remise-a-zero.yml`) vide aussi `remboursements`,
  `comptagesCaisse`, `demandesVerification`, `objectifsSemaine`, `cloturesMois`, `cloturesMoisPrive` (tests ajoutés).
- Conflit à prévoir avec `claude/qualite-planning`, qui modifie aussi `src/data/sauvegarde.js` et la remise à zéro :
  garder la version du lot 3 de `sauvegarde.js` et ajouter leurs nouvelles collections à `COLLECTIONS_SAUVEGARDE`.
