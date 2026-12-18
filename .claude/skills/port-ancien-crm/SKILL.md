---
name: port-ancien-crm
description: Reprendre un comportement de l'ancien CRM (dépôt séparé, lecture seule) dans le nouveau, sans copier son code.
---
# Porter une fonction de l'ancien CRM

- L'ancien dépôt est en LECTURE SEULE : ne jamais y écrire.
- Lire le fichier de l'ancien CRM en entier, noter le comportement et les libellés.
- Ne pas copier-coller : il dépend de variables globales et d'un autre modèle de données. Réécrire en fonctions pures (`src/core`) + données (`src/data`) + écran (`src/ui`), en gardant mêmes règles, mêmes libellés, mêmes calculs.
- Écrire des tests qui fixent le comportement observé, puis le code.
- Documenter les écarts volontaires dans `docs/ARCHITECTURE.md`.
