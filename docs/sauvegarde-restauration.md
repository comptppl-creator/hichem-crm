# Sauvegarde et restauration : notice

## Sauvegarder (1 minute, chaque soir)

1. Ouvrir le CRM avec le compte responsable, avec Internet, quand plus personne ne saisit.
2. **Réglages › Sauvegarde › Télécharger la sauvegarde**.
3. Ranger le fichier `hichem-crm-sauvegarde-AAAA-MM-JJ.json` dans un endroit privé (clé USB, disque).

Ce fichier contient les clients et l'argent : ne jamais l'envoyer à n'importe qui, ne jamais le mettre sur GitHub.
Chaque sauvegarde relit toute la base (une « lecture » par document, sur le quota gratuit de 50 000 par jour).

## Restaurer (sur un ordinateur, par la personne qui fait l'informatique)

Ne **pas** utiliser « Importer mes anciennes données » : ce bouton sert à l'ancien CRM et ne remet pas tout
(il recrée le planning, les problèmes, les rapports, les passations et les fiches, voir `docs/restauration-lots.md`,
mais pas les remboursements, les services, les sponsors ouverts, le suivi, etc.). Seul l'outil ci-dessous remet tout.

Il faut : Node.js, le dossier du CRM, le fichier de sauvegarde, et une clé du projet Firebase
(console Firebase › Paramètres du projet › Comptes de service › Générer une nouvelle clé privée), rangée dans `cle.json`.

1. **Faire d'abord une sauvegarde de la base actuelle** (étapes ci-dessus).
2. Simulation, rien n'est écrit :
   `node tools/restaurer-sauvegarde.mjs sauvegarde.json --projet new-crm-2027 --cle cle.json`
3. Lire le tableau (à créer, à remplacer, en trop). Si c'est bien ce qu'on attend :
   `node tools/restaurer-sauvegarde.mjs sauvegarde.json --projet new-crm-2027 --cle cle.json --ecrire --confirmer "RESTAURER new-crm-2027"`
4. Attendre **RESTAURATION VÉRIFIÉE**. Sinon, relancer la même commande (les documents déjà bons ne sont pas réécrits).
5. Supprimer `cle.json` et la clé dans la console.

Les documents modifiés **après** la sauvegarde reprennent leur ancienne valeur.
Les documents créés après restent ; pour les supprimer aussi, ajouter `--effacer-en-trop` (vérifier la simulation avant).
Quota gratuit : 20 000 écritures par jour. Une grosse restauration peut se finir le lendemain, avec la même commande.

## Ce que la sauvegarde ne contient pas

- Les comptes de connexion (e-mails et mots de passe, Firebase Authentication). Restaurer dans le **même** projet.
- Les anciens liens de suivi déjà révoqués (ils sont morts).
- Les règles, les index et le programme : ils sont sur GitHub.

- **Badges de gamification** (`badges/{uid}`) : chaque compte ne lit que les siens, l'admin ne peut donc pas les sauvegarder. Ils ne sont pas restaurés ; chaque appareil qui les a encore les renvoie au compte.

## Essai sans risque (émulateur)

`npx firebase emulators:exec --only firestore,auth --project demo-crm "node --test tests/e2e/data-restauration.test.mjs"`

La partie « vraie base » (connexion avec la clé) n'a **jamais** été essayée contre Google : seule la signature de la demande est testée.
