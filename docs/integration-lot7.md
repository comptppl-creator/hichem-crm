# Intégration du lot 7 — contrôle de 100 % des sponsors lancés (branche `claude/lot7-controle`)

## Propre au lot
`src/core/controle-sponsor.js`, `tests/unit/controle-sponsor.test.js`, `tests/rules/controle-sponsor.test.mjs`.

## Ajouts dans des fichiers partagés (déjà faits sur la branche)
- `firestore.rules` : bloc `controlesSponsors` (avant `bilansJour`). À republier.
- `tests/rules/assistant-lecture.test.mjs` et `matrice.test.mjs` : la collection `controlesSponsors`.

## Schéma `controlesSponsors/ctl_{sponsorId}` (créé au lancement par `creerControle`)
`sponsorId, type 'operation'|'sponsorOuvert', plateforme, clientId, clientNom, executantUid (= enregistrePar du sponsor),
executantMembre (= executePar), controleurUid, etat 'en_attente', points null, note '', creeLe, majLe, majPar, historique[1]`.

## Choix du contrôleur
`controleursDuJour(planningSemaine(...), jour)` puis `choisirControleur({executants, controleurs, assistanteUid})`.
`executants` = le compte qui a saisi + le compte dont `membre` = `executePar`.

## Limite
Les règles imposent contrôleur ≠ exécutant, pas « le contrôleur de la semaine » (calculé par l'application).
