# Relais de vérification des sponsors (sur ton PC Windows)

**À quoi ça sert :** un employé clique « Demander la vérification » dans le CRM. Ce programme, ouvert sur ton PC, lit la
campagne sur Meta ou TikTok avec Claude (**il lit seulement, il ne modifie rien**) et répond dans le CRM :
« Vérifié » ou « À corriger ».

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

## Pour les développeurs
`npm test` (sans réseau) ; `npm run test:emulateur` (émulateur Firebase et faux claude, `npm install` à la racine avant).
