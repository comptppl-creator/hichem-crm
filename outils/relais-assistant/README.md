# Relais de vérification des sponsors (sur ton PC Windows)

**À quoi ça sert :** un employé clique « Demander la vérification » dans le CRM. Ce programme, ouvert sur ton PC, voit la
demande, lit la campagne sur Meta ou TikTok avec Claude (**lecture seulement**), et répond dans le CRM :
« Vérifié » ou « À corriger ».

Il utilise ton abonnement Claude. Aucune clé API, aucun service en plus. Si le PC est éteint, les demandes attendent.

## Installation (une seule fois)

**1. Installer les programmes**
- Node.js : https://nodejs.org (bouton « LTS »), puis Suivant, Suivant.
- Git : https://git-scm.com/download/win, puis Suivant, Suivant.
- Claude Code : ouvre **PowerShell** et tape `irm https://claude.ai/install.ps1 | iex`

**2. Connecter Claude**
- Dans PowerShell, tape `claude`, puis `/login`, avec ton compte Claude.
- Sur https://claude.ai → Réglages → Connecteurs, vérifie que Meta et TikTok sont connectés.

**3. Noter le nom des connexions**
- Dans `claude`, tape `/mcp`. Choisis la connexion Meta et regarde le nom complet d'un outil, par exemple
  `mcp__claude_ai_Meta_Ads__ads_get_ad_entities`.
- Le nom à noter est la partie **entre les deux `__`** : ici `claude_ai_Meta_Ads`.
- Fais pareil pour TikTok. Puis ferme `claude` (`/exit`).

**4. Télécharger le programme.** Dans PowerShell :
```
cd $HOME
git clone https://github.com/comptppl-creator/hichem-crm
cd hichem-crm
git switch claude/relais-pc
cd outils\relais-assistant
npm install
```
(Si le relais est déjà dans la version principale, saute la ligne `git switch`.)

**5. Remplir tes réglages**
```
copy .env.exemple .env
notepad .env
```
Écris après chaque `=` : l'e-mail et le mot de passe du **compte assistant** du CRM (pas le tien), puis les deux noms de
l'étape 3. Enregistre. **Ne donne ce fichier à personne**, ne le copie nulle part, ne l'envoie pas à Claude.

## Tous les jours

Double-clique sur **`demarrer.bat`** (dans `hichem-crm\outils\relais-assistant`). La fenêtre affiche `relais prêt`.
Laisse-la ouverte. Pour arrêter : ferme la fenêtre.

Pour qu'il démarre tout seul avec Windows : touches `Windows + R`, tape `shell:startup`, puis mets dans ce dossier un
**raccourci** vers `demarrer.bat`.

Le PC ne doit pas se mettre en veille, et son heure doit être réglée en automatique.

## Lire le journal

Dossier `journal`, un fichier par jour. Exemples :

| Ligne | Ce que ça veut dire |
|---|---|
| `verifie` | conforme |
| `ecart` | à corriger (l'employé voit le détail dans le CRM) |
| `sans verdict : campagne_introuvable` | Claude n'a pas trouvé la campagne |
| `sans verdict : plusieurs_candidates` | plusieurs campagnes possibles : lier la campagne dans le CRM |
| `sans verdict : devise_non_usd` | le compte pub n'est pas en dollars |
| `sans verdict : aucune_lecture` | Claude n'a rien pu lire : vérifie les noms de l'étape 3 |
| `sans verdict : claude_introuvable` | écris le chemin de `claude.exe` dans `RELAIS_CLAUDE` |
| `sans verdict : claude_erreur` | Claude n'est plus connecté, ou limite d'utilisation atteinte |
| `laissée en attente : à vérifier à la main` | 3 essais sans succès : vérifie toi-même (ou avec l'assistante) |

« Sans verdict » : rien n'est écrit, la demande reste en attente. Le relais ne devine jamais.

## Mettre à jour

Ferme la fenêtre, puis dans PowerShell :
```
cd $HOME\hichem-crm
git pull
cd outils\relais-assistant
npm install
```

## Sécurité
- Claude ne reçoit **que** des outils de lecture, listés un par un dans `lib/outils.mjs`. Pas de terminal, pas de fichiers.
- Ton mot de passe n'est jamais transmis à Claude et n'apparaît pas dans le journal.

## Pour les développeurs
`npm test` (sans réseau) ; `npm run test:emulateur` (émulateur Firebase et faux claude, `npm install` à la racine avant).
