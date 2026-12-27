# Relais de l'assistante : vérification des sponsors et discussion (sur ton PC Windows)

**À quoi ça sert :** un employé clique « Demander la vérification » dans le CRM. Ce programme, ouvert sur ton PC, lit la
campagne sur Meta ou TikTok avec Claude (**il lit seulement, il ne modifie rien**) et répond dans le CRM :
« Vérifié » ou « À corriger ».

Le même programme répond aussi aux questions posées à l'assistante dans le CRM (« combien de sponsors actifs ? »).
Pour répondre, Claude n'a **aucun outil et aucun connecteur** : il lit seulement l'extrait envoyé avec la question.

Il utilise ton abonnement Claude : rien de plus à payer. PC éteint = les demandes attendent.

## Installation (une seule fois)

Pour ouvrir **PowerShell** : touche Windows, tape `powershell`, Entrée. Pour y coller une ligne : clic droit, puis Entrée.

**1. Installer trois programmes**
- Node.js : https://nodejs.org (bouton « LTS »), puis Suivant jusqu'à la fin.
- Git : https://git-scm.com/download/win, puis Suivant jusqu'à la fin.
- Claude Code : dans PowerShell, colle `irm https://claude.ai/install.ps1 | iex`

Ensuite **ferme PowerShell et rouvre-le**.

**2. Connecter Claude**
- Sur https://claude.ai → Réglages → Connecteurs, vérifie que Meta et TikTok sont connectés.
- Dans PowerShell, tape `claude`, puis `/login`, avec ton compte Claude.
- Si PowerShell ne connaît pas `claude`, tape `& "$HOME\.local\bin\claude.exe"`.

**3. Noter le nom des connexions** (toujours dans `claude`)
- Tape `/mcp`, choisis la connexion Meta et regarde le nom d'un de ses outils, par exemple
  `mcp__claude_ai_Meta_Ads__ads_get_ad_entities`.
- Note la partie **entre les deux `__`** : ici `claude_ai_Meta_Ads`.
- Fais pareil pour TikTok. Puis tape `/exit`.

**4. Télécharger le programme.** Dans PowerShell, une ligne à la fois :
```
cd $HOME
git clone https://github.com/comptppl-creator/hichem-crm
cd hichem-crm\outils\relais-assistant
npm.cmd ci
```

**5. Remplir tes réglages** (dans la même fenêtre)
```
copy .env.exemple .env
notepad .env
```
Écris après chaque `=`, sans rien changer d'autre : l'e-mail et le mot de passe du **compte assistant** du CRM (pas le
tien), puis les deux noms de l'étape 3. Enregistre (Ctrl+S) et ferme.
**Ce fichier contient un mot de passe : ne le donne à personne, ne l'envoie pas, même à Claude.**

## Tous les jours

Ouvre le dossier : touches `Windows + R`, colle `%USERPROFILE%\hichem-crm\outils\relais-assistant`, Entrée.
Double-clique sur **`demarrer`** (`demarrer.bat`). Quand la fenêtre affiche **`relais prêt`**, c'est bon.
Laisse-la ouverte (tu peux la réduire). Pour arrêter : ferme-la.

**Démarrage automatique avec Windows** (conseillé) :
1. Dans ce dossier, clic droit sur `demarrer.bat` → « Créer un raccourci » (Windows 11 : « Afficher plus d'options »).
2. Touches `Windows + R`, tape `shell:startup`, Entrée : glisse le raccourci dans le dossier qui s'ouvre.

Règle Windows pour que le PC **ne se mette pas en veille** (Paramètres → Système → Alimentation) et garde l'heure en
automatique.

**Après une coupure** (courant, internet) : rien à faire. Si le démarrage automatique n'est pas réglé, double-clique sur
`demarrer.bat`. La demande interrompue est reprise.

## Essayer la discussion

1. **Ferme la fenêtre** du relais.
2. Dans PowerShell, une ligne à la fois :
```
cd $HOME\hichem-crm
git pull
cd outils\relais-assistant
npm.cmd ci
```
3. Double-clique sur **`demarrer`**. Attends **`relais prêt`** et **`discussion prête`**.
4. Ouvre le CRM et clique sur **« Demander à l'assistante »**.
5. Pose la question : `combien de sponsors actifs ?`. La réponse arrive en général en moins d'une minute.
6. Puis, avec le nom d'un vrai client : `quelle est la dette de … ?`, `quel est le nom et le numéro de la page de … ?`,
   `quand … a payé pour la dernière fois ?`. Compare avec sa fiche.

- Les connecteurs Meta et TikTok (étapes 2 et 3) **ne servent pas** à la discussion. Il faut seulement Claude connecté
  (`/login`). Mais le programme refuse de démarrer si les lignes `RELAIS_MCP_META` et `RELAIS_MCP_TIKTOK` du fichier
  `.env` sont vides : laisse-les remplies (pour la discussion seule, n'importe quel nom sans espace convient).
- Pour tester Claude sans le CRM, dans ce dossier : `npm.cmd run essai` (données inventées ; la réponse attendue est 4). Autre essai :
  `npm.cmd run essai -- "quelle est la dette de Boutique Essai ?"` (réponse attendue : 12 000 DA).
- 20 questions par jour et par compte, 200 appels de Claude par jour au total. Les questions de plus de 24 h ne sont
  plus traitées.
- PC éteint ou fenêtre fermée : la question attend.

### L'essai ne marche pas ? (Windows)

**Pendant la préparation, dans PowerShell** :

| Ce que tu vois | Remède |
|---|---|
| `git`, `node` ou `npm` « n'est pas reconnu » | ferme PowerShell et rouvre-le ; sinon refais l'étape 1 |
| `l'exécution de scripts est désactivée` | tape `npm.cmd` et non `npm` |
| `destination path 'hichem-crm' already exists` | le programme est déjà téléchargé : utilise les commandes `git pull` ci-dessus |
| `git pull` : `local changes would be overwritten` | un fichier du programme a été modifié : tape `git stash`, puis `git pull` |
| `npm.cmd ci` : `EPERM` ou `EBUSY` | ferme la fenêtre du relais, puis recommence |

Ne retape pas `copy .env.exemple .env` si ton `.env` est déjà rempli : la commande **l'effacerait sans demander**.

**Fenêtre du relais** :

| Ce que tu vois | Remède |
|---|---|
| Le titre commence par « Sélection » et plus rien ne bouge | un clic dans la fenêtre l'a mise en pause : appuie sur Entrée |
| `Programme pas encore installé` | dans PowerShell, dans ce dossier : `npm.cmd ci` |
| `Le relais est déjà lancé` | une autre fenêtre tourne (ou le démarrage automatique) : garde-en une seule |
| `relais prêt` mais jamais `discussion prête` | attends une minute, vérifie internet, ferme et relance |
| `discussion indisponible : accès refusé` | vérifie que le compte assistant du CRM est actif, puis relance |
| `claude_erreur` (ou `Échec` à l'essai) | `claude update`, puis `claude` et `/login` ; sinon limite d'utilisation : attends |
| `claude_introuvable` | refais l'étape 1, ou écris le chemin de `claude.exe` dans `RELAIS_CLAUDE` (fichier `.env`) |
| `outil_non_autorise` | la réponse est jetée par sécurité : `claude update`, sinon préviens le développeur |
| `limite_jour` | 200 appels aujourd'hui : reprise demain |

**Dans le CRM** :

| Ce que tu vois | Remède |
|---|---|
| « Le PC semble éteint » | ouvre `demarrer`, attends `discussion prête` ; la question envoyée sera traitée |
| « Je n'ai pas cette information » | écris le nom complet du client dans la question, ou choisis-le dans « Client » |
| Ancienne version de l'écran | recharge la page (Ctrl+F5) |

## Si quelque chose ne va pas

La fenêtre (et le dossier `journal`, un fichier par jour) l'écrit en français.

| Message | Quoi faire |
|---|---|
| `verifie` | rien, c'est conforme |
| `ecart` | à corriger : l'employé voit le détail dans le CRM |
| `Fichier .env absent` | refais l'étape 5 |
| `Réglage manquant` | complète la ligne indiquée dans `.env` |
| `e-mail ou mot de passe refusé` | corrige `.env`, puis relance `demarrer.bat` |
| `pas un compte assistant actif` | mets dans `.env` le compte assistant |
| `Claude Code ne se lance pas` | refais l'étape 1 |
| `Claude est déconnecté ou la limite…` | tape `claude` dans PowerShell, puis `/login` ; ou attends |
| `Claude n'a rien pu lire` | vérifie les noms de l'étape 3 et les connecteurs |
| `plusieurs campagnes possibles` | lie la campagne dans le CRM |
| `pas d'internet` | vérifie la connexion, le relais réessaie seul |
| `laissée en attente : à vérifier à la main` | 3 essais ratés : vérifie toi-même. Pour réessayer : ferme et relance |

« Sans verdict » : rien n'est écrit dans le CRM. Le relais ne devine jamais.

## Mettre à jour

Ferme la fenêtre du relais, puis dans PowerShell :
```
cd $HOME\hichem-crm
git pull
cd outils\relais-assistant
npm.cmd ci
```

## Sécurité
- Claude ne reçoit **que** des outils de lecture, listés un par un dans `lib/outils.mjs`. Pas de terminal, pas de fichiers.
- Ton mot de passe n'est jamais transmis à Claude, ni écrit dans le journal ou à l'écran.
- Discussion : aucun outil, aucun connecteur, dossier vide ; la réponse est jetée si Claude en annonce un. Les questions
  et les réponses restent dans le CRM, pas dans le journal.

## Pour les développeurs
`npm test` (sans réseau) ; `npm run test:emulateur` (émulateur Firebase et faux claude, `npm install` à la racine avant).
