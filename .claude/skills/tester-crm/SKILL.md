---
name: tester-crm
description: Lancer les 3 suites de tests du CRM (unitaires, règles Firestore, e2e) sans conflit d'émulateurs. À utiliser avant tout commit ou push.
---
# Tester le CRM

1. `npm test` : unitaires, sans émulateur, peut tourner en parallèle.
2. `flock /tmp/emulateurs.lock npm run test:rules` : règles Firestore (émulateur).
3. `flock /tmp/emulateurs.lock npm run test:e2e` : navigateur + émulateurs.

Règles :
- Ports 8080 et 9099 obligatoires (la CSP de `index.html` n'autorise que ceux-là). Ne jamais lancer deux émulateurs en même temps : toujours `flock /tmp/emulateurs.lock`.
- Un seul fichier e2e : `flock /tmp/emulateurs.lock npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/<fichier>.test.mjs"`.
- « port taken » : attendre 60 s, réessayer (5 fois max).
- Les hôtes Firebase réels sont bloqués dans le conteneur : émulateurs seulement.
- Ne jamais écrire « testé » sans avoir lancé : citer les compteurs réels.

## Économiser
- En cours de travail: seulement le fichier de test touché (`node --test tests/unit/<x>.test.js`, ou un seul e2e avec le verrou).
- Avant commit: `npm test`. Les suites règles + e2e complètes une seule fois avant un push.
- Ne pas relancer ce qui vient de passer sans changement de code.
