---
name: nouveau-lot-crm
description: Conventions pour ajouter une fonctionnalité au CRM (fichiers, i18n fr+ar, règles Firestore, tests, docs, listes de 7).
---
# Ajouter un lot au CRM

- Test qui échoue d'abord, puis le code, puis les 3 suites (skill tester-crm).
- Logique pure dans `src/core/`, Firestore dans `src/data/`, écrans dans `src/ui/`. Nouveaux fichiers de préférence ; retouches minimes dans les fichiers partagés (une ligne de route dans `app.js`).
- Menu fixe à 6 entrées : un nouvel écran est un sous-écran avec un bouton clair. 5 chiffres max à l'accueil.
- Textes : fr + ar, mêmes clés (testé dans `tests/unit/i18n.test.js`). Phrases courtes, sans jargon.
- Boutons ≥ 48 px. Argent en entiers (DA, cents USD), fuseau Africa/Algiers.
- Listes : `listePaginee` (7 à la fois, « Voir plus ») + filtres ; choix d'un client : `champClient`.
- Jamais destructif : champs nouveaux facultatifs, « supprimer » = archiver.
- Règles Firestore : bloc ajouté + tests autorisé ET refusé ; signaler si `firestore.rules` ou `firestore.indexes.json` changent (à republier à la main).
- Documenter : section dans `docs/ARCHITECTURE.md`, ligne dans l'« État du projet » du README.
- Ne pousser que du code et de la documentation du CRM : pas de notes de travail, données personnelles ni secrets.
