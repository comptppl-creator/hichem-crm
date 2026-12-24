# Intégration du lot 5 : journal des modifications

Écran **Réglages › Journal des modifications** (`#/reglages/journal`, admin) : qui a changé quel montant ou statut,
quand, avant → après. Filtres : période, auteur, type, montants ou statuts, nom ou identifiant.

## Fonctionnement

- Réutilise la collection `journal` (déjà en ajout seul : `allow update, delete: if false`). Entrées `action: 'valeurs'`
  avec `changements: [{champ, avant, apres}]` (30 au plus) et `details: {op, nom}`.
- L'écriture métier passe d'abord ; le journal est écrit ensuite, à part. Un refus, une erreur ou le hors ligne sont
  ignorés (attente de 4 s au plus). L'enregistrement métier ne dépend donc jamais de ces entrées.
- Couvert d'office : toute écriture passant par `transaction()` (metier, sponsors ouverts), la transaction du studio,
  les réglages, les décisions de propositions, `repos.*.create/update/remove`, les comptages de caisse et
  « Réparer les soldes ». Un autre lot qui écrit par ces chemins est journalisé sans rien ajouter.

## Fichiers propres au lot

`src/core/journal-modifs.js`, `src/data/journal-modifs.js`, `src/ui/journal-modifs.js`, `src/i18n/fr.journal.js`,
`src/i18n/ar.journal.js`, `tests/{unit,rules,e2e}/journal-modifs.*`.

## Ajouts dans les fichiers partagés (repère « LOT 5 »)

| Fichier | Ajout |
|---|---|
| `firestore.rules` | bloc `journal` : `changements` = liste de 30 au plus |
| `src/data/metier.js` | import ; `transaction()` appelle `transactionSuivie` ; journal après « Réparer les soldes » |
| `src/data/studio.js`, `reglages.js`, `propositions.js` | import ; `S.runTransaction` remplacé par `transactionSuivie` |
| `src/data/repo.js`, `comptages-caisse.js` | import ; écritures passées par `ecritureSuivie` |
| `src/ui/argent.js` | le « journal des opérations » ignore les entrées `valeurs` (lit 80, garde 25) |
| `src/ui/reglages.js` | import, route `journal`, lien dans le groupe « Données » |
| `src/ui/app.js` | `reglages/journal` dans `SOUS_ROUTES_ADMIN` |
| `src/i18n/index.js` | fusion des deux fichiers de textes |
| `tests/unit/i18n.test.js` | `fr.journal` / `ar.journal` dans les deux listes |
| `tests/e2e/ui-reglages.test.mjs` | 19 liens sur l’accueil des réglages (au lieu de 18) |

Publication : la règle ajoutée est facultative pour que l'application fonctionne (les anciennes règles acceptent déjà
ces entrées). Aucun index, rien de payant.

## Limites

- Le journal est écrit par le navigateur : une page fermée entre les deux écritures perd l'entrée, et un compte équipe
  qui écrirait hors de l'application n'en laisserait pas. Une garantie côté serveur demanderait Cloud Functions (payant).
- Lecture : admin, et le compte « assistant » comme avant (décision « tout lire »). L'équipe ne lit pas.
- Non couverts : import (`src/import` non touché), alertes, relances, objectifs, suivi public, vérifications.
- Les anciennes lignes `journal` (action + détails) restent écrites dans la transaction métier, comme avant.
- Aucun historique avant la mise en ligne : les valeurs « avant » ne sont pas reconstituables.
