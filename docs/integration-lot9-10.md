# Intégration des lots 9, 10 et du planning (pour le codeur qui publie sur main)

Livré sur `claude/qualite-planning`. Rien sur `main`, `firestore.rules` et `src/i18n/index.js` non modifiés.

## Fichiers nouveaux (à reprendre tels quels)

| Fichier | Contenu |
|---|---|
| `src/core/planning.js` | Semaine dimanche → samedi, rotation 3 semaines à partir du 03/01/2027, repos, réaffectations |
| `src/core/problemes.js` | Registre : Urgent / Normal ; Nouveau, En cours, En attente, Résolu ; retard après 1 h / 24 h |
| `src/core/passation-soir.js` | Rapport de 15:00 et passation jour → soir (aucune somme d'argent) |
| `src/core/fiche-jour.js` | Les 10 blocs validés par profil + fin de journée (jour : 16:00 / CRM / 16:30 ; soir : 23:00) |
| `src/data/organisation.js` | Lecture et écriture des collections ci-dessous |
| `src/ui/journee.js`, `problemes.js`, `planning.js`, `organisation-textes.js` | Écrans `#/journee`, `#/problemes`, `#/planning` (libellés fr/ar) |
| `tests/unit/*`, `tests/rules/lots-9-10-planning.test.mjs`, `tests/rules/composer.mjs`, `tests/e2e/ui-lots-9-10-planning.test.mjs` | Tests |

## Ajouts aux fichiers partagés

1. `firestore.rules` : coller `docs/regles-lots-9-10-planning.rules` juste avant « Tout le reste est interdit ».
   Ensuite `tests/rules/composer.mjs` n'est plus utile (les tests lisent `firestore.rules`).
2. `src/ui/app.js` : bloc « lots 9, 10 et planning » dans `ROUTES` (fait sur la branche).
3. `src/ui/aujourdhui.js` : un import et le bloc « lots 9, 10 » (fiche du jour + 3 liens ; fait sur la branche).
4. Fait sur la branche : sauvegarde (`src/data/sauvegarde.js`, bloc délimité ; `nonLues` dit ce qui est refusé),
   libellés dans `src/ui/reglages.js`, liste de `.github/workflows/remise-a-zero.yml`.
5. Reste à faire : **restauration** (`src/import/index.js`, `COLLECTIONS_N` et `ORDRE_COLLECTIONS`, interdit avant le 27/12 ;
   `majLe` est un horodatage serveur à réécrire, et les règles n'acceptent que des heures récentes : prévoir une
   branche « import admin » dans le bloc de règles) ; `docs/ARCHITECTURE.md`.

**Publier les règles en même temps que les écrans** : sans elles, ces écrans affichent « refusé ».

## Format du planning (lot 7)

- `planningSemaines/{dimanche}` : `{du, rotation:[uid,uid,uid], production, soir:[uid], reaffectations:{"AAAA-MM-JJ_uid": poste}, controleurUid, majLe, majPar}`.
  Un document par semaine = historique. `poste` : `relation_client | controle | production | repos`.
- `planningFeries/{jour}` : `{jour, travaille:['jour'|'soir'], majLe, majPar}`.
- `posteDe(docSemaine, feries, jour, uid)` → `{equipe, poste, repos}` ou `null` ; `reaffectationsDe(docSemaine)`.

## À valider par le dirigeant

- « En retard » se compte depuis la création du problème, même « en attente ». Un problème résolu ne se rouvre pas.
- Avant le 03/01/2027 la rotation n'a pas de poste : pas de fiche (sauf production, équipe du soir ou réaffectation).
- La fiche est déclarative ; l'admin la lit dans « Journée de l'équipe ».
