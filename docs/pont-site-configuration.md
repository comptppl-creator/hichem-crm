# Relier le site de réservation au CRM : les étapes

À faire une seule fois, sur ordinateur, par l'admin (environ 10 minutes). Le CRM lit le site, il ne le modifie jamais.

## Étapes
1. **Publier les règles du CRM** (si ce n'est pas déjà fait) : voir « Mise en route » §1 du `README.md`. Sans elles, l'acompte du site ne s'enregistre pas.
2. **Copier les 4 valeurs du site** : [console Firebase](https://console.firebase.google.com) → projet du **SITE** (pas celui du CRM) → ⚙ Paramètres du projet → « Vos applications » → application web : `apiKey`, `authDomain`, `projectId`, `appId`.
3. **Autoriser l'adresse du CRM** : toujours dans le projet du SITE → Authentication → Paramètres → Domaines autorisés → ajouter le domaine du CRM (ce qui s'affiche dans la barre d'adresse, sans `https://` ni `/…`). Vérifier aussi que la connexion **Google** est activée (Authentication → Mode de connexion).
4. **Vérifier l'équipe** : dans « Studio équipe » du site, chaque personne qui utilisera le pont doit être un membre actif, avec son compte Google.
5. **Dans le CRM** : Réglages → **Site de réservation** → coller les 4 valeurs, choisir la **caisse de l'acompte** (BaridiMob / CCP ou liquide), ajouter si voulu l'adresse de « Studio équipe », puis **Enregistrer**.
6. **Se connecter** : Clients → Studio → bouton de connexion → compte Google de l'équipe (autoriser la fenêtre pop-up). À refaire sur chaque appareil.

## Vérifier que ça marche
1. Faire une réservation d'essai sur le site, puis confirmer son acompte dans « Studio équipe ».
2. Dans le CRM : la ligne **SITE** apparaît dans le planning et l'acompte est dans la caisse choisie (Argent → Reçu).
3. Si le client n'est pas reconnu à son téléphone : toucher la ligne → **Relier** ou **Créer le client**.
4. Après l'essai, sur le compte admin : annuler l'acompte (et la vente si elle existe) dans la fiche client, puis annuler la réservation sur le site. Le CRM ne les recrée pas.

## Au quotidien
- Encaisser le solde d'une réservation du site **depuis sa ligne SITE** (« Encaisser le reste »), pas depuis la fiche client : sinon la ligne continue d'afficher un reste.
- Client qui n'est pas venu, créneau passé : la vente est créée automatiquement ; l'admin l'annule dans la fiche client (elle n'est pas recréée).
- Une réservation confirmée **sans acompte** ou « sur devis » n'écrit rien dans le CRM.
- L'acompte et la vente s'enregistrent quand quelqu'un a le CRM ouvert et connecté au site.
- Les réservations du site ne figurent pas dans la ligne « Studio » de l'accueil : regarder le planning.

## Si le message dit…
| Message | Geste |
|---|---|
| « Ce domaine n'est pas autorisé » | Étape 3 |
| « …n'est pas un membre actif » | Étape 4 |
| « La fenêtre de connexion a été bloquée » | Autoriser les pop-up pour le CRM |
| « Lecture des réservations impossible » | Vérifier les 4 valeurs (étape 5), se reconnecter |
