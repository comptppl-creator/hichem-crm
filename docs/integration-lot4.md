# Lot 4 — clôture mensuelle et rôle « comptable » : note d'intégration

Branche `claude/lot4-cloture-comptable`. Rien n'est publié ni déployé par ce lot.

## Ce que fait le lot
- **Clôture** (admin, `#/cloture`, bouton sur l'écran Argent) : mois terminés, consécutifs. Un lot atomique écrit
  `cloturesMois/{AAAA-MM}` (totaux, remboursements compris), `cloturesMoisPrive/{AAAA-MM}` (paie, résultat, soldes) et
  `settings/general.verrouCompta` (premier jour ouvert). Aucun des trois ne peut être modifié, supprimé ou reculé.
- **Mois clos** : plus de création, modification ni suppression d'encaissement, vente, dépense, achat $, mouvement de
  caisse, remboursement (import compris) ; sponsoring exécuté dans le mois : montant, dates, client et « problème » bloqués.
- **Correction** : écriture inverse (montants opposés, datée d'un mois ouvert, motif obligatoire, id `inv_…` / `inv_op_…`,
  une seule fois, figée). Remboursement : l'annulation existante. Mouvement de caisse : le mouvement opposé.
- **Comptable** : lecture seule de `cloturesMois`, encaissements, ventes, dépenses hors paie, achats $, mouvements de caisse,
  remboursements. Aucune écriture, pas même sa langue. Rien sur la paie, les salaires, l'équipe, les clients, les réglages.

## Fichiers neufs
`src/core/cloture-mois.js`, `src/data/cloture-mois.js`, `src/ui/cloture-mois.js`, `src/ui/comptable.js`,
`src/ui/comptable-commun.js`, `src/i18n/fr.compta.js`, `src/i18n/ar.compta.js`, `tests/rules/cloture-comptable.test.mjs`,
`tests/unit/cloture-mois.test.js`, `tests/e2e/ui-cloture-comptable.test.mjs`.

## Ajouts aux fichiers partagés (à reporter en cas de conflit)
| Fichier | Ajout |
|---|---|
| `firestore.rules` | blocs `LOT4 début/fin` (fonctions, `dateOuverte`, comptable, inverses, clôtures) ; lignes marquées `// LOT4` ; `'comptable'` dans `userValide` ; `figeable(anc())` / `sansInverse(nouv())` sur les `allow` d'argent |
| `firestore.indexes.json` | index `depenses (categorie, date)` |
| `src/core/constants.js` | `ROLES_COMPTES` + `'comptable'`, `ROLES_SANS_MEMBRE` |
| `src/core/validation.js` | membre interdit pour `ROLES_SANS_MEMBRE` |
| `src/core/ledger.js` | montants négatifs comptés seulement si `inverseDe` |
| `src/core/sponsors-ouverts.js` | `recapCloture({verrou})` : récapitulatif daté d'aujourd'hui si la fin est dans un mois clos |
| `src/data/metier.js` | les validations de date utilisent `depuisEcriture` (les soldes gardent `depuisDe`) |
| `src/data/sponsors-ouverts.js` | passe `verrou` à `recapCloture` |
| `src/data/repo.js` | `cloturesMois`, `cloturesMoisPrive` |
| `src/ui/app.js` | route `cloture` (admin) et écran du rôle `comptable` |
| `src/ui/argent.js` | lien « Clôture du mois » ; livre de caisse : signe du net |
| `src/ui/reglages.js` | pas de membre pour `ROLES_SANS_MEMBRE` |
| `src/i18n/index.js` | dictionnaires `compta` |
| `tests/unit/i18n.test.js`, `tests/rules/assistant-lecture.test.mjs` | listes complétées |

README, ARCHITECTURE et `src/import` : non touchés.

## À la publication
Publier les **index avant** d'utiliser le compte comptable. Créer le compte dans Réglages › Utilisateurs (rôle « Comptable »).

## Limites
- La première clôture porte sur le mois précédent et verrouille aussi **tout ce qui est plus ancien** (sans totaux figés).
- Les totaux sont calculés par l'application de l'admin : les règles vérifient la forme et le verrou, pas les sommes.
- Le comptable ne voit pas le détail des sponsorings (`operations` porte le suivi des employés) : il a le total figé.
- Un sponsoring non exécuté et les lignes de sponsors ouverts d'un mois clos restent modifiables : ils touchent les dettes
  actuelles, pas les totaux figés.
