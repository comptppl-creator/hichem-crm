# Intégration des lots 9, 10 et du planning (pour le codeur qui publie sur main)

Les règles sont dans le bloc « lots 9, 10 et planning » de `firestore.rules`. Écrans : `#/journee`, `#/problemes`,
`#/planning` ; fiche du jour sur Aujourd'hui. Données : `src/data/organisation.js` ; logique : `src/core/planning.js`,
`problemes.js`, `passation-soir.js`, `fiche-jour.js`.

**Reste à faire : la restauration** (`src/import/index.js`, `COLLECTIONS_N` et `ORDRE_COLLECTIONS`, après le 27/12 ;
`majLe` est un horodatage serveur à réécrire, et les règles n'acceptent que des heures récentes : prévoir une branche
« import admin » dans le bloc de règles) et la section correspondante de `docs/ARCHITECTURE.md`.

## Format du planning (lot 7)

- `planningSemaines/{dimanche}` : `{du, rotation:[uid,uid,uid], production, soir:[uid], reaffectations:{"AAAA-MM-JJ_uid": poste}, controleurUid, majLe, majPar}`.
  Un document par semaine = historique. `poste` : `relation_client | controle | production | repos`.
- `planningFeries/{jour}` : `{jour, travaille:['jour'|'soir'], majLe, majPar}`.
- `posteDe(docSemaine, feries, jour, uid)` → `{equipe, poste, repos}` ou `null` ; `reaffectationsDe(docSemaine)`.

## À valider par le dirigeant

- « En retard » se compte depuis la création du problème, même « en attente ». Un problème résolu ne se rouvre pas.
- Avant le 03/01/2027 la rotation n'a pas de poste : pas de fiche (sauf production, équipe du soir ou réaffectation).
- La fiche est déclarative ; l'admin la lit dans « Journée de l'équipe ».
