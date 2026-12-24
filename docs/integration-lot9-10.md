# Intégration des lots 9 et 10 (pour le codeur qui publie sur main)

Livré sur `claude/qualite-planning` : **logique pure et tests seulement**. Ni écran, ni couche data, ni règles.

| Fichier | Contenu |
|---|---|
| `src/core/problemes.js` | Registre commun : Urgent / Normal ; Nouveau, En cours, En attente, Résolu ; retard après 1 h / 24 h |
| `src/core/passation-soir.js` | Rapport de mi-journée (15:00) ; passation jour → soir avec les problèmes non résolus |
| `src/core/fiche-jour.js` | Fiche du jour par profil (relation client, contrôle, production), sans gamification |
| `src/core/planning.js` | Planning (lot de janvier), donne le profil du jour |

La passation de ce lot est distincte de la passation 16h-16h30 des services (`core/services.js`, caisse) : aucune somme d'argent ici.

## À ajouter aux fichiers partagés

### `firestore.rules` (tous les comptes actifs « admin » ou « equipe » ; assistant en lecture ; jamais de suppression)

- `problemes/{id}` : lecture équipe. Création : `creeParUid == request.auth.uid`, `etat == 'nouveau'`, urgence dans la liste,
  titre 1-120, détail ≤ 500, `creeLe` = heure serveur. Modification : seulement `etat`, `responsableUid`, `resoluLe`,
  `historique` ; un problème `resolu` est figé ; jamais de retour à `nouveau`. `historique` : une règle ne parcourt pas une
  liste, contrôler sa taille (+1 exactement) et sa dernière entrée (uid du compte). Borner la liste (ex. 30).
- `rapportsMidi/{jour}_{uid}` : création par `uid` pour le jour d'Alger de `request.time`, `fait` 1-500, `reste` ≤ 500.
  Lecture : auteur et admin.
- `passationsSoir/{jour}_{deUid}` : création par `deUid`, `versUid != deUid`, `confirmeeLe == null`. Modification :
  seulement `confirmeeLe`, par `versUid`, une fois. Lecture : les deux intéressés et l'admin.
- `fichesJour/{jour}_{uid}` : écriture par `uid` pour le jour même ; lecture : auteur et admin.
- Attention à la limite de 1000 expressions : ne pas revalider à chaque mise à jour ce qui ne change pas.

### Autres

- `src/data/repo.js` (`NOMS`, `PREFIXES`), sauvegarde, restauration, liste de la remise à zéro : ajouter les 4 collections.
- `docs/ARCHITECTURE.md` : une section par lot.
- `src/i18n/index.js` : dictionnaires `fr` / `ar` avec `fiche_jour.<cle>` (clés dans `LIGNES_PAR_PROFIL`), urgences et états.

## À valider par le dirigeant

- Les lignes de la fiche du jour (`LIGNES_PAR_PROFIL`) sont une proposition.
- « En retard » se compte depuis la création du problème, même « en attente ».
- Un problème résolu ne se rouvre pas : on en crée un nouveau.
